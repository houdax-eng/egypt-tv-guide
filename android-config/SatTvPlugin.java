package com.mahmoud.tvguide;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.content.SharedPreferences;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Reads the Sat.tv guide from the phone's own connection.
 *
 * sat.tv answers GitHub runners, Cloudflare's own egress and other datacenters with a
 * Cloudflare block page, so the only place this fetch can happen is a real browser on an
 * ordinary connection. This is that browser: a WebView on the phone running the same
 * request the Sat.tv guide page makes, with the page visible underneath a progress sheet
 * so a Cloudflare check can still be tapped if one appears.
 *
 * It reads only. The upload and the commit happen in the app and in the worker, and no
 * credential lives in here.
 */
@CapacitorPlugin(name = "SatTv")
public class SatTvPlugin extends Plugin {

    private static final String SITE = "https://www.sat.tv/tv-channels";
    private static final String ENDPOINT = "/wp-content/themes/twentytwenty-child/ajax_chaines.php";
    private static final String LINEUP = "38";
    private static final String SATELLITE = "1";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/131.0.0.0 Mobile Safari/537.36";

    private static final long DAY_GAP_MS = 12000;
    private static final long RETRY_GAP_MS = 15000;
    private static final int MAX_ATTEMPTS = 3;
    private static final long OVERALL_TIMEOUT_MS = 180000;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<String> dates = new ArrayList<>();
    private final JSONArray collected = new JSONArray();

    private FrameLayout root;
    private WebView web;
    private volatile String progressMain = "";
    private volatile String progressSub = "";
    private int dayIndex = 0;
    private int attempt = 0;
    private boolean done = false;
    private PluginCall pending;

    private static final String PREFS = "nowon.sattv";
    private static final String KEY_RUNNING = "running";
    private static final String KEY_AT = "runAt";
    private static final String KEY_WHY = "why";

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @PluginMethod
    public void run(final PluginCall call) {
        if (pending != null) {
            call.reject("busy", "BUSY");
            return;
        }
        pending = call;
        done = false;
        dayIndex = 0;
        attempt = 0;
        while (collected.length() > 0) collected.remove(0);
        dates.clear();

        Integer want = call.getInt("days");
        int days = want == null ? 4 : want;
        if (days < 1) days = 1;
        if (days > 5) days = 5;
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("Africa/Cairo"));
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Africa/Cairo"));
        for (int i = 0; i < days; i++) {
            dates.add(fmt.format(cal.getTime()));
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }

        markRunning();
        try {
            buildUi();
        } catch (Throwable e) {
            finishError("UI", "مش قادر أفتح نافذة sat.tv. (" + e + ")");
            return;
        }

        setStatus("بفتح sat.tv…", "من الشبكة اللي إنت عليها");
        ui.postDelayed(() -> {
            if (done) return;
            finishError("TIMEOUT", "sat.tv خد وقت أكتر من المسموح. جرّب تاني.");
        }, OVERALL_TIMEOUT_MS);

        try {
            web.loadUrl(SITE);
        } catch (Throwable e) {
            finishError("UI", "مش قادر أفتح sat.tv. (" + e + ")");
        }
    }

    /**
     * A WebView whose renderer process dies takes the whole app down with it unless this
     * is handled: on Android 8+ that is the one way this screen can close the app without
     * any exception to catch. Returning true keeps the process alive and reports it.
     */
    @Override
    public void handleOnDestroy() {
        try {
            teardown();
        } catch (Throwable ignored) {
        }
        super.handleOnDestroy();
    }

    private void markRunning() {
        try {
            SharedPreferences p = getContext().getSharedPreferences(PREFS, 0);
            p.edit().putBoolean(KEY_RUNNING, true)
                    .putLong(KEY_AT, System.currentTimeMillis())
                    .remove(KEY_WHY).apply();
        } catch (Throwable ignored) {
        }
    }

    private void markStopped(String why) {
        try {
            SharedPreferences p = getContext().getSharedPreferences(PREFS, 0);
            p.edit().putBoolean(KEY_RUNNING, false).putString(KEY_WHY, why == null ? "" : why).apply();
        } catch (Throwable ignored) {
        }
    }

    /**
     * What the last run left behind. If it says running, the process died mid-fetch and
     * the app can say so next launch instead of the tap being a silent disappearance.
     */
    @PluginMethod
    public void lastCrash(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            SharedPreferences p = getContext().getSharedPreferences(PREFS, 0);
            ret.put("crashed", p.getBoolean(KEY_RUNNING, false));
            ret.put("at", p.getLong(KEY_AT, 0));
            ret.put("why", p.getString(KEY_WHY, ""));
        } catch (Throwable e) {
            ret.put("crashed", false);
            ret.put("at", 0);
            ret.put("why", "");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void clearCrash(PluginCall call) {
        markStopped("seen");
        call.resolve(new JSObject());
    }

    private void buildUi() {
        android.app.Activity activity = getActivity();
        if (activity == null) throw new IllegalStateException("no activity");
        root = new FrameLayout(activity);

        web = new WebView(activity);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUserAgentString(UA);
        web.setBackgroundColor(Color.parseColor("#0b0e13"));
        web.addJavascriptInterface(new Bridge(), "nowonSatTv");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (done) return;
                ui.postDelayed(() -> safe(SatTvPlugin.this::startDay), 2500);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // A failed subresource is not fatal; the day fetches report their own state.
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The renderer died (usually memory on a heavy page). The app survives only
                // because this returns true, and the row reports it instead of vanishing.
                try {
                    finishError("RENDERER", "صفحة sat.tv وقعت على الموبايل. جرّب تاني.");
                } catch (Throwable ignored) {
                }
                return true;
            }
        });

        // One pixel and fully transparent, but still attached to the window: attached keeps
        // the renderer from being throttled the way a detached or background page would be,
        // and at one pixel behind everything he never sees a page at all.
        root.addView(web, new FrameLayout.LayoutParams(1, 1));
        root.setAlpha(0f);
        root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        activity.addContentView(root, new FrameLayout.LayoutParams(1, 1));
    }

    /** Nothing that happens inside the sat.tv fetch may reach the main thread uncaught. */
    private void safe(Runnable r) {
        try {
            r.run();
        } catch (Throwable e) {
            try {
                finishError("INTERNAL", "حصل خطأ في تحديث القنوات. (" + e + ")");
            } catch (Throwable ignored) {
            }
        }
    }

    private void setStatus(String main, String sub) {
        progressMain = main == null ? "" : main;
        progressSub = sub == null ? "" : sub;
    }

    /** What the fetch is doing right now, polled by the app so the row can show it. */
    @PluginMethod
    public void progress(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("text", progressMain);
        ret.put("detail", progressSub);
        call.resolve(ret);
    }

    private void startDay() {
        if (done) return;
        try {
            startDayInner();
        } catch (Throwable e) {
            finishError("INTERNAL", "حصل خطأ في تحديث القنوات. (" + e + ")");
        }
    }

    private void startDayInner() {
        if (done) return;
        if (dayIndex >= dates.size()) {
            finishOk();
            return;
        }
        setStatus("بجيب يوم " + human(dates.get(dayIndex)),
                attempt > 0
                        ? "المحاولة " + (attempt + 1) + " من " + MAX_ATTEMPTS
                        : (dayIndex + 1) + " من " + dates.size() + " أيام");
        if (web == null) {
            finishError("INTERNAL", "الصفحة اتقفلت قبل ما تخلص. جرّب تاني.");
            return;
        }
        web.evaluateJavascript(harvestJs(dayIndex, dates.get(dayIndex)), null);
    }

    /** Runs inside the sat.tv page: the same POST its own guide makes, parsed in the DOM. */
    private String harvestJs(int index, String date) {
        return "(function(){"
                + "var p=new URLSearchParams();"
                + "p.append('dateFiltre','" + date + "');"
                + "p.append('satLineup','" + LINEUP + "');"
                + "p.append('satSatellite','" + SATELLITE + "');"
                + "p.append('userDateTime',String(Date.now()));"
                + "p.append('userTimezone','Africa/Cairo');"
                + "fetch('" + ENDPOINT + "',{method:'POST',credentials:'same-origin',"
                + "headers:{'X-Requested-With':'XMLHttpRequest'},body:p})"
                + ".then(function(r){return r.text().then(function(t){return [r.status,t];});})"
                + ".then(function(a){"
                + "var st=a[0],text=a[1],rows=[];"
                + "if(st===200&&text.indexOf('Attention Required')<0){"
                + "var doc=new DOMParser().parseFromString(text,'text/html');"
                + "var els=doc.querySelectorAll('.container-channel-events');"
                + "for(var i=0;i<els.length;i++){"
                + "var te=els[i].querySelector('.channel-title');if(!te)continue;"
                + "var nm=te.textContent.trim();"
                + "var evs=els[i].querySelectorAll('.container-event');"
                + "for(var j=0;j<evs.length;j++){"
                + "var d=evs[j].querySelector('.event-data-date');"
                + "var t=evs[j].querySelector('.event-data-title');"
                + "var n=evs[j].querySelector('.event-data-info');"
                + "rows.push([nm,d?d.textContent.trim():'',t?t.textContent.trim():'',n?n.textContent.trim():''].join('\\t'));"
                + "}}}"
                + "window.nowonSatTv.done(" + index + ",st,JSON.stringify(rows));"
                + "}).catch(function(){window.nowonSatTv.done(" + index + ",-1,'[]');});"
                + "})();";
    }

    private final class Bridge {
        @JavascriptInterface
        public void done(int index, int status, String rowsJson) {
            ui.post(() -> safe(() -> onDayResult(index, status, rowsJson)));
        }
    }

    private void onDayResult(int index, int status, String rowsJson) {
        if (done || index != dayIndex) return;
        int n = 0;
        try {
            JSONArray arr = new JSONArray(rowsJson == null ? "[]" : rowsJson);
            n = arr.length();
            for (int i = 0; i < n; i++) collected.put(arr.get(i));
        } catch (Exception ignored) {
            n = 0;
        }

        if (n > 0) {
            setStatus("جمعت " + n + " برنامج ليوم " + human(dates.get(dayIndex)),
                    (dayIndex + 1) + " من " + dates.size() + " أيام");
            dayIndex++;
            attempt = 0;
            ui.postDelayed(() -> safe(this::startDay), DAY_GAP_MS);
            return;
        }

        attempt++;
        if (attempt < MAX_ATTEMPTS) {
            setStatus("sat.tv مردّش على يوم " + human(dates.get(dayIndex)),
                    "بحاول تاني، المحاولة " + (attempt + 1) + " من " + MAX_ATTEMPTS
                            + (status == 403 ? " · رسالة حماية من Cloudflare" : ""));
            ui.postDelayed(() -> safe(this::startDay), RETRY_GAP_MS);
            return;
        }

        // Out of attempts on this day: keep the days that did answer.
        setStatus("فات يوم " + human(dates.get(dayIndex)) + " من غير بيانات", "بكمل على باقي الأيام");
        dayIndex++;
        attempt = 0;
        if (dayIndex >= dates.size()) {
            if (collected.length() == 0) {
                finishError(status == 403 ? "BLOCKED" : "EMPTY",
                        status == 403
                                ? "sat.tv رفض الاتصال من الشبكة دي. جرّب الواي فاي بدل الداتا، أو بعد شوية."
                                : "sat.tv مردّش بأي برامج. جرّب تاني بعد شوية.");
                return;
            }
            finishOk();
            return;
        }
        ui.postDelayed(() -> safe(this::startDay), DAY_GAP_MS);
    }

    private void finishOk() {
        if (done) return;
        done = true;
        markStopped("ok");
        setStatus("جمعت " + collected.length() + " برنامج", "بجهّز الرفع…");
        // JSON strings rather than JSArray/JSONArray: the app parses them, and this
        // avoids depending on which constructors Capacitor's wrapper happens to expose.
        StringBuilder dayList = new StringBuilder("[");
        for (int i = 0; i < dates.size(); i++) {
            if (i > 0) dayList.append(',');
            dayList.append('"').append(dates.get(i)).append('"');
        }
        dayList.append(']');
        JSObject ret = new JSObject();
        ret.put("rowsJson", collected.toString());
        ret.put("daysJson", dayList.toString());
        ui.postDelayed(() -> safe(() -> {
            teardown();
            if (pending != null) {
                PluginCall c = pending;
                pending = null;
                c.resolve(ret);
            }
        }), 600);
    }

    private void finishError(String code, String message) {
        if (done) return;
        done = true;
        markStopped(code);
        setStatus(message, "");
        ui.postDelayed(() -> safe(() -> {
            teardown();
            if (pending != null) {
                PluginCall c = pending;
                pending = null;
                c.reject(message, code);
            }
        }), 400);
    }

    private void teardown() {
        try {
            if (web != null) {
                web.stopLoading();
                web.removeJavascriptInterface("nowonSatTv");
                web.destroy();
                web = null;
            }
            if (root != null && root.getParent() instanceof ViewGroup) {
                ((ViewGroup) root.getParent()).removeView(root);
            }
            root = null;
            progressMain = "";
            progressSub = "";
        } catch (Exception ignored) {
        }
    }

    private static final String[] MONTHS = {
            "", "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
            "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"};

    /** "2026-12-13" -> "13 ديسمبر", so progress reads like a date and not a slug. */
    private static String human(String iso) {
        try {
            int day = Integer.parseInt(iso.substring(8, 10));
            int month = Integer.parseInt(iso.substring(5, 7));
            return day + " " + MONTHS[month];
        } catch (Exception e) {
            return iso;
        }
    }
}
