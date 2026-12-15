package app.itutor.academy;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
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

/** Downloads only official public releases; Android verifies the signing key before updating. */
@CapacitorPlugin(name = "AppUpdate")
public class UpdatePlugin extends Plugin {
    private static final long MAX_APK_BYTES = 150L * 1024 * 1024;

    private void sendProgress(int version, String phase, long downloaded, long total) {
        JSObject progress = new JSObject();
        progress.put("versionCode", version);
        progress.put("phase", phase);
        progress.put("downloadedBytes", downloaded);
        progress.put("totalBytes", total);
        getActivity().runOnUiThread(() -> notifyListeners("downloadProgress", progress));
    }

    @PluginMethod
    public void getVersion(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionCode", Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode);
            result.put("versionName", info.versionName);
            call.resolve(result);
        } catch (Exception e) { call.reject("Could not read the installed app version.", e); }
    }

    @PluginMethod
    public void install(PluginCall call) {
        Integer version = call.getInt("versionCode");
        if (version == null || version <= 0) { call.reject("Invalid update version."); return; }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(settings);
                JSObject result = new JSObject();
                result.put("permissionRequired", true);
                call.resolve(result);
            } catch (Exception e) { call.reject("Open Android settings and allow i-tutor to install updates.", e); }
            return;
        }
        new Thread(() -> {
            File temp = null;
            try {
                PackageInfo installed = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                long installedVersion = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
                if (version <= installedVersion) throw new Exception("This update is not newer than the installed app.");
                String link = "https://github.com/mbi12/pelo-lite/releases/download/itutor-android-v" + version + "/i-tutor.apk";
                HttpURLConnection conn = null;
                // GitHub redirects releases to its CDN. Never forward requests to an arbitrary host.
                for (int redirects = 0; redirects <= 5; redirects++) {
                    URL url = new URL(link);
                    String host = url.getHost().toLowerCase(java.util.Locale.ROOT);
                    if (!url.getProtocol().equals("https") || !(host.equals("github.com") || host.equals("release-assets.githubusercontent.com") || host.equals("objects.githubusercontent.com")))
                        throw new Exception("Untrusted update download location.");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000); conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "i-tutor-android-updater");
                    int code = conn.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String location = conn.getHeaderField("Location");
                        if (location == null) throw new Exception("Update redirect is invalid.");
                        link = new URL(url, location).toString();
                        conn.disconnect(); conn = null;
                        continue;
                    }
                    if (code != 200) throw new Exception("Update download failed (HTTP " + code + ").");
                    break;
                }
                if (conn == null) throw new Exception("Too many update redirects.");
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Could not prepare update storage.");
                temp = new File(dir, "i-tutor-download.tmp");
                long totalBytes = conn.getContentLengthLong();
                long count = 0;
                long lastReport = 0;
                sendProgress(version, "downloading", 0, totalBytes);
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(temp)) {
                    byte[] buffer = new byte[16384]; int n;
                    while ((n = in.read(buffer)) != -1) {
                        count += n;
                        if (count > MAX_APK_BYTES) throw new Exception("Update is too large.");
                        out.write(buffer, 0, n);
                        long now = SystemClock.elapsedRealtime();
                        if (now - lastReport >= 500) {
                            sendProgress(version, "downloading", count, totalBytes);
                            lastReport = now;
                        }
                    }
                    if (count == 0) throw new Exception("Update is empty.");
                    if (totalBytes > 0 && count != totalBytes) throw new Exception("Update download was incomplete.");
                } finally { conn.disconnect(); }
                sendProgress(version, "verifying", count, totalBytes);
                PackageInfo archive = getContext().getPackageManager().getPackageArchiveInfo(temp.getAbsolutePath(), 0);
                long archiveVersion = archive == null ? 0 : (Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode);
                if (archive == null || !getContext().getPackageName().equals(archive.packageName) || archiveVersion != version)
                    throw new Exception("The downloaded update has an unexpected app ID or version.");
                File apk = new File(dir, "i-tutor.apk");
                if (apk.exists() && !apk.delete()) throw new Exception("Could not replace previous download.");
                if (!temp.renameTo(apk)) throw new Exception("Could not save the update.");
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(intent);
                JSObject result = new JSObject(); result.put("installerOpened", true); call.resolve(result);
            } catch (Exception e) {
                if (temp != null) temp.delete();
                call.reject("Could not install the update: " + e.getMessage(), e);
            }
        }).start();
    }
}
