package com.mahmoud.tvguide;

import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.CookieHandler;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/**
 * Reads the Sat.tv guide over plain HTTP from the phone's own connection.
 *
 * There is no WebView here on purpose. A WebView can lose its renderer and take the whole
 * app down with it, which is what used to happen when the channel button was tapped. This
 * does one GET to collect sat.tv's cookies and then one POST per day, the same two
 * requests the page itself makes, and it can only ever return a status code or an error.
 *
 * sat.tv answers datacenter addresses with a Cloudflare block page, which is why this runs
 * on the phone and not on a runner.
 */
@CapacitorPlugin(name = "SatTv")
public class SatTvPlugin extends Plugin {

    private static final String SITE = "https://www.sat.tv/tv-channels";
    private static final String ENDPOINT =
            "https://www.sat.tv/wp-content/themes/twentytwenty-child/ajax_chaines.php";
    private static final String LINEUP = "38";
    private static final String SATELLITE = "1";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final String PREFS = "nowon.sattv";
    private static final String KEY_RUNNING = "running";
    private static final String KEY_AT = "runAt";
    private static final String KEY_WHY = "why";

    private static boolean warmed = false;

    private void installCookies() {
        try {
            if (!(CookieHandler.getDefault() instanceof CookieManager)) {
                CookieHandler.setDefault(new CookieManager(null, CookiePolicy.ACCEPT_ALL));
            }
        } catch (Throwable ignored) {
        }
    }

    private String drain(InputStream in) throws Exception {
        if (in == null) return "";
        StringBuilder sb = new StringBuilder();
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        String line;
        while ((line = r.readLine()) != null) sb.append(line).append('\n');
        r.close();
        return sb.toString();
    }

    /** One GET for the page, so the cookies Cloudflare sets are there for the POSTs. */
    private int get(String url) throws Exception {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("GET");
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", UA);
            c.setRequestProperty("Accept", "text/html,application/xhtml+xml");
            int code = c.getResponseCode();
            drain(code >= 400 ? c.getErrorStream() : c.getInputStream());
            return code;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** One day of the grid, exactly the POST the sat.tv page makes. */
    @PluginMethod
    public void fetchDay(final PluginCall call) {
        final String date = call.getString("date");
        if (date == null || date.isEmpty()) {
            call.reject("no date");
            return;
        }
        markRunning();
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection c = null;
                try {
                    installCookies();
                    int warmStatus = 0;
                    if (!warmed) {
                        warmStatus = get(SITE);
                        warmed = true;
                    }
                    String body = "dateFiltre=" + URLEncoder.encode(date, "UTF-8")
                            + "&satLineup=" + LINEUP
                            + "&satSatellite=" + SATELLITE
                            + "&userDateTime=" + System.currentTimeMillis()
                            + "&userTimezone=" + URLEncoder.encode("Africa/Cairo", "UTF-8");
                    c = (HttpURLConnection) new URL(ENDPOINT).openConnection();
                    c.setRequestMethod("POST");
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(40000);
                    c.setInstanceFollowRedirects(true);
                    c.setDoOutput(true);
                    c.setRequestProperty("User-Agent", UA);
                    c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
                    c.setRequestProperty("X-Requested-With", "XMLHttpRequest");
                    c.setRequestProperty("Referer", SITE);
                    c.setRequestProperty("Accept", "text/html,*/*");
                    OutputStream out = c.getOutputStream();
                    out.write(body.getBytes("UTF-8"));
                    out.flush();
                    out.close();
                    int code = c.getResponseCode();
                    String text = drain(code >= 400 ? c.getErrorStream() : c.getInputStream());
                    JSObject ret = new JSObject();
                    ret.put("status", code);
                    ret.put("warm", warmStatus);
                    ret.put("retryAfter", c.getHeaderField("Retry-After"));
                    ret.put("body", text);
                    call.resolve(ret);
                } catch (Throwable e) {
                    try {
                        call.reject(String.valueOf(e));
                    } catch (Throwable ignored) {
                    }
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        }).start();
    }

    @PluginMethod
    public void markDone(PluginCall call) {
        markStopped("ok");
        call.resolve(new JSObject());
    }

    /** Whether the last run died before it finished, so the app can say so next launch. */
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
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void clearCrash(PluginCall call) {
        markStopped("seen");
        call.resolve(new JSObject());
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
}
