package com.mahmoud.tvguide;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Downloads the new APK and hands it to Android's own installer.
 *
 * Nothing here installs anything silently: the system installer is what asks for the
 * final tap, and on Android 8+ the user has to allow this app to install packages once
 * before that screen will appear. Every step reports back to JS so the app can show an
 * honest state instead of guessing.
 */
@CapacitorPlugin(name = "SelfUpdate")
public class SelfUpdatePlugin extends Plugin {

    private DownloadManager manager() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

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
            req.setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, "nowon-update.apk");
            long id = manager().enqueue(req);
            JSObject ret = new JSObject();
            ret.put("id", id);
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
