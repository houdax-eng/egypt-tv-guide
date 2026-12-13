package com.mahmoud.tvguide;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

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
    private TextView status;
    private TextView detail;
    private boolean showingPage = false;
    private int dayIndex = 0;
    private int attempt = 0;
    private boolean done = false;
    private PluginCall pending;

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

        try {
            buildUi();
        } catch (Exception e) {
            finishError("UI", "مش قادر أفتح نافذة sat.tv.");
            return;
        }

        setStatus("بفتح sat.tv…", "من الشبكة اللي إنت عليها");
        ui.postDelayed(() -> {
            if (done) return;
            finishError("TIMEOUT", "sat.tv خد وقت أكتر من المسموح. جرّب تاني.");
        }, OVERALL_TIMEOUT_MS);

        web.loadUrl(SITE);
    }

    private void buildUi() {
        android.app.Activity activity = getActivity();
        root = new FrameLayout(activity);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        root.setBackgroundColor(Color.parseColor("#0b0e13"));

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
                ui.postDelayed(SatTvPlugin.this::startDay, 2500);
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        final LinearLayout sheet = new LinearLayout(activity);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setGravity(Gravity.CENTER);
        sheet.setBackgroundColor(Color.parseColor("#f20b0e13"));
        sheet.setPadding(48, 48, 48, 48);

        TextView title = new TextView(activity);
        title.setText("تحديث دليل Sat.tv");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        sheet.addView(title);

        status = new TextView(activity);
        status.setTextColor(Color.parseColor("#e8e8ea"));
        status.setTextSize(16);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, 28, 0, 8);
        sheet.addView(status);

        detail = new TextView(activity);
        detail.setTextColor(Color.parseColor("#9aa0aa"));
        detail.setTextSize(13);
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, 0, 0, 24);
        sheet.addView(detail);

        Button reveal = new Button(activity);
        reveal.setText("إظهار صفحة sat.tv");
        reveal.setAllCaps(false);
        reveal.setOnClickListener(v -> {
            showingPage = !showingPage;
            sheet.setVisibility(showingPage ? View.GONE : View.VISIBLE);
            if (showingPage) web.bringToFront();
        });
        sheet.addView(reveal);

        Button cancel = new Button(activity);
        cancel.setText("إلغاء");
        cancel.setAllCaps(false);
        cancel.setOnClickListener(v -> finishError("CANCELLED", "اتلغى. مفيش حاجة اترفعت."));
        sheet.addView(cancel);

        root.addView(sheet, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        activity.addContentView(root, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void setStatus(String main, String sub) {
        if (status != null) status.setText(main);
        if (detail != null) detail.setText(sub == null ? "" : sub);
    }

    private void startDay() {
        if (done) return;
        if (dayIndex >= dates.size()) {
            finishOk();
            return;
        }
        setStatus("بجيب يوم " + human(dates.get(dayIndex)),
                attempt > 0
                        ? "المحاولة " + (attempt + 1) + " من " + MAX_ATTEMPTS
                        : (dayIndex + 1) + " من " + dates.size() + " أيام");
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
            ui.post(() -> onDayResult(index, status, rowsJson));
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
            ui.postDelayed(this::startDay, DAY_GAP_MS);
            return;
        }

        attempt++;
        if (attempt < MAX_ATTEMPTS) {
            setStatus("sat.tv مردّش على يوم " + human(dates.get(dayIndex)),
                    "بحاول تاني، المحاولة " + (attempt + 1) + " من " + MAX_ATTEMPTS
                            + (status == 403 ? " · رسالة حماية من Cloudflare" : ""));
            ui.postDelayed(this::startDay, RETRY_GAP_MS);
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
        ui.postDelayed(this::startDay, DAY_GAP_MS);
    }

    private void finishOk() {
        if (done) return;
        done = true;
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
        ui.postDelayed(() -> {
            teardown();
            if (pending != null) {
                PluginCall c = pending;
                pending = null;
                c.resolve(ret);
            }
        }, 600);
    }

    private void finishError(String code, String message) {
        if (done) return;
        done = true;
        setStatus(message, "");
        ui.postDelayed(() -> {
            teardown();
            if (pending != null) {
                PluginCall c = pending;
                pending = null;
                c.reject(message, code);
            }
        }, 400);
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
            status = null;
            detail = null;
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
