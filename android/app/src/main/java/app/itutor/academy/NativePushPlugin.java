package app.itutor.academy;

import android.Manifest;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

/** Native FCM primitives. Opt-in is not enabled until a backend binds the device. */
@CapacitorPlugin(name = "NativePush", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class NativePushPlugin extends Plugin {
    static final String PREFS = "itutor_native_push";
    static final String ENABLED = "enabled";
    static final String SOUND = "sound";
    static final String USER = "user";
    static final String SESSION = "session";
    static final String SYNC_URL = "sync_url";
    static final String BINDING = "binding";

    @PluginMethod
    public void getToken(PluginCall call) {
        if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled() && Build.VERSION.SDK_INT < 33) {
            call.reject("Allow i-tutor notifications in your phone settings."); return;
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            if (Boolean.TRUE.equals(call.getBoolean("noPrompt", false))) { call.reject("Notification permission is not granted."); return; }
            requestPermissionForAlias("notifications", call, "notificationPermissionResult");
            return;
        }
        obtainToken(call);
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        if (call == null) return;
        if (getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("Notification permission was not granted."); return;
        }
        obtainToken(call);
    }

    private void obtainToken(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) {
            call.reject("Android notifications are not configured in this build."); return;
        }
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful() || task.getResult() == null || task.getResult().isEmpty()) {
                    call.reject("Could not register for notifications. Google Play services may be unavailable.");
                    return;
                }
                JSObject result = new JSObject(); result.put("token", task.getResult()); call.resolve(result);
            });
        } catch (Exception error) { call.reject("Could not register for notifications on this phone.", error); }
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        boolean sound = Boolean.TRUE.equals(call.getBoolean("sound", true));
        String user = call.getString("userId", "");
        String session = call.getString("session", "");
        String syncUrl = call.getString("syncUrl", "");
        if (enabled && (user.isEmpty() || session.isEmpty() || !syncUrl.matches("https://[^/]+/api/sync"))) {
            call.reject("Sign in again to enable notification replies."); return;
        }
        var prefs = getContext().getSharedPreferences(PREFS, 0);
        String binding = enabled && session.equals(prefs.getString(SESSION, "")) && user.equals(prefs.getString(USER, ""))
            ? prefs.getString(BINDING, "") : java.util.UUID.randomUUID().toString();
        prefs.edit().putString(BINDING, enabled ? binding : "").putBoolean(ENABLED, enabled).putBoolean(SOUND, sound)
            .putString(USER, enabled ? user : "").putString(SESSION, enabled ? session : "")
            .putString(SYNC_URL, enabled ? syncUrl : "").apply();
        if (!enabled) {
            WorkManager.getInstance(getContext()).cancelAllWorkByTag("itutor-reply");
            WorkManager.getInstance(getContext()).cancelAllWorkByTag("itutor-delivery");
            NotificationManagerCompat.from(getContext()).cancelAll();
        }
        if (!FirebaseApp.getApps(getContext()).isEmpty()) FirebaseMessaging.getInstance().setAutoInitEnabled(enabled);
        call.resolve();
    }
}
