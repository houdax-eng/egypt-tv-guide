package com.mahmoud.tvguide;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads the new APK and hands it to Android's own installer.
 *
 * Two ways in. downloadDirect does the HTTP itself and reports its own progress and
 * its own failure, so a missing DownloadManager id can no longer dead-end the update.
 * download() is the DownloadManager route, kept as the fallback. Nothing here installs
 * anything silently: the system installer asks for the final tap, and on Android 8+ the
 * user has to allow this app to install packages once.
 */
@CapacitorPlugin(name = "SelfUpdate")
public class SelfUpdatePlugin extends Plugin {

    /** The file the last direct download wrote, so installFile can be called without a path. */
    private static String lastPath = null;
    private static volatile int directPct = 0;
    private static volatile boolean directRunning = false;

    private DownloadManager manager() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    // ---- our own download ---------------------------------------------------

    @PluginMethod
    public void downloadDirect(final PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("no url");
            return;
        }
        final Context ctx = getContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                InputStream in = null;
                FileOutputStream out = null;
                File target = null;
                directRunning = true;
                directPct = 0;
                try {
                    target = new File(ctx.getFilesDir(), "nowon-update-" + System.currentTimeMillis() + ".apk");
                    conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "NowOn");
                    int code = conn.getResponseCode();
                    if (code != HttpURLConnection.HTTP_OK) {
                        rejectLater(call, "http " + code);
                        return;
                    }
                    long total = conn.getContentLength();
                    in = conn.getInputStream();
                    out = new FileOutputStream(target);
                    byte[] buf = new byte[16384];
                    long done = 0;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        // A plain field, read by directStatus(). Nothing is pushed across
                        // threads from here: a throw on a worker thread would take the
                        // whole process down with it.
                        directPct = total > 0 ? (int) (done * 100 / total) : 0;
                    }
                    out.flush();
                    if (total > 0 && done != total) {
                        rejectLater(call, "short file " + done + " of " + total);
                        return;
                    }
                    if (done <= 0) {
                        rejectLater(call, "empty file");
                        return;
                    }
                    lastPath = target.getAbsolutePath();
                    JSObject ret = new JSObject();
                    ret.put("path", lastPath);
                    ret.put("bytes", done);
                    call.resolve(ret);
                } catch (Throwable e) {
                    rejectLater(call, "download failed: " + e);
                } finally {
                    directRunning = false;
                    try {
                        if (in != null) in.close();
                    } catch (Exception ignored) {
                    }
                    try {
                        if (out != null) out.close();
                    } catch (Exception ignored) {
                    }
                    if (conn != null) conn.disconnect();
                }
            }
        }).start();
    }

    private void rejectLater(PluginCall call, String why) {
        try {
            call.reject(why);
        } catch (Throwable ignored) {
            // The web view may already be gone; there is nobody left to tell.
        }
    }

    /** How far the direct download has got, without pushing anything across threads. */
    @PluginMethod
    public void directStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", directRunning);
        ret.put("percent", directPct);
        call.resolve(ret);
    }

    /**
     * Checks, without launching anything, whether the installer path can work at all.
     * If it cannot, the menu says why instead of the app dying on a tap.
     */
    @PluginMethod
    public void diagnose(PluginCall call) {
        JSObject ret = new JSObject();
        Context ctx = getContext();
        try {
            File dir = ctx.getFilesDir();
            ret.put("filesDir", dir == null ? "" : dir.getAbsolutePath());
            File probe = new File(dir, "probe.txt");
            try {
                FileOutputStream o = new FileOutputStream(probe);
                o.write(1);
                o.close();
            } catch (Throwable e) {
                ret.put("write", "cannot write: " + e);
            }
            try {
                Uri u = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", probe);
                ret.put("provider", u == null ? "null uri" : u.toString());
            } catch (Throwable e) {
                ret.put("provider", "provider failed: " + e);
            }
            probe.delete();
            boolean allowed = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                allowed = ctx.getPackageManager().canRequestPackageInstalls();
            }
            ret.put("canInstall", allowed);
            ret.put("sdk", Build.VERSION.SDK_INT);
            ret.put("activity", getActivity() != null);
            ret.put("ok", true);
        } catch (Throwable e) {
            ret.put("ok", false);
            ret.put("error", String.valueOf(e));
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void installFile(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !ctx.getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
            } catch (Exception ignored) {
                // Some builds do not expose that screen; the caller is still told.
            }
            call.resolve(ret);
            return;
        }
        String path = call.getString("path");
        if (path == null || path.isEmpty()) path = lastPath;
        if (path == null || path.isEmpty()) {
            call.reject("no apk file");
            return;
        }
        File f = new File(path);
        if (!f.exists() || f.length() == 0) {
            call.reject("the apk file is missing");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (getActivity() != null) {
                getActivity().startActivity(i);
            } else {
                ctx.startActivity(i);
            }
            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
        } catch (Throwable e) {
            call.reject("could not open the installer: " + e);
        }
    }

    // ---- DownloadManager, the fallback --------------------------------------

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("no url");
            return;
        }
        try {
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle("NowOn");
            req.setDescription("تحديث التطبيق");
            req.setMimeType("application/vnd.android.package-archive");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
            // A fixed name makes every retry fail once a first attempt left a file behind.
            String name = "nowon-update-" + System.currentTimeMillis() + ".apk";
            req.setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, name);
            long id = manager().enqueue(req);
            JSObject ret = new JSObject();
            ret.put("id", id);
            ret.put("downloadId", id);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("could not start the download: " + e.getMessage());
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        Long id = call.getLong("id");
        JSObject ret = new JSObject();
        if (id == null) {
            ret.put("state", "failed");
            ret.put("reason", "no download id");
            call.resolve(ret);
            return;
        }
        Cursor c = null;
        try {
            c = manager().query(new DownloadManager.Query().setFilterById(id));
            if (c == null || !c.moveToFirst()) {
                ret.put("state", "failed");
                ret.put("reason", "the download is gone");
                call.resolve(ret);
                return;
            }
            int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            int reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
            if (st == DownloadManager.STATUS_SUCCESSFUL) {
                ret.put("state", "done");
                ret.put("progress", 100);
            } else if (st == DownloadManager.STATUS_FAILED) {
                ret.put("state", "failed");
                ret.put("reason", "download error " + reason);
            } else {
                ret.put("state", "running");
                ret.put("progress", total > 0 ? (int) (done * 100 / total) : 0);
            }
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("state", "failed");
            ret.put("reason", e.getMessage());
            call.resolve(ret);
        } finally {
            if (c != null) c.close();
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            allowed = getContext().getPackageManager().canRequestPackageInstalls();
        }
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !ctx.getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
            } catch (Exception ignored) {
                // Some builds do not expose that screen; the caller still gets told.
            }
            call.resolve(ret);
            return;
        }
        Long id = call.getLong("id");
        if (id == null) {
            call.reject("no download id");
            return;
        }
        Uri apk = manager().getUriForDownloadedFile(id);
        if (apk == null) {
            call.reject("the file is not ready yet");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(apk, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("could not open the installer: " + e.getMessage());
        }
    }
}
