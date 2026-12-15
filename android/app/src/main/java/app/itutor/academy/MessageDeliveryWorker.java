package app.itutor.academy;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Acknowledge that this device actually received an FCM data message. */
public class MessageDeliveryWorker extends Worker {
    public MessageDeliveryWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }
    @NonNull @Override public Result doWork() {
        var prefs = getApplicationContext().getSharedPreferences(NativePushPlugin.PREFS, 0);
        String user = getInputData().getString("user"), room = getInputData().getString("room");
        String id = getInputData().getString("id"), binding = getInputData().getString("binding");
        if (user == null || room == null || id == null || binding == null || binding.isEmpty() ||
            !prefs.getBoolean(NativePushPlugin.ENABLED, false) || !user.equals(prefs.getString(NativePushPlugin.USER, "")) ||
            !binding.equals(prefs.getString(NativePushPlugin.BINDING, ""))) return Result.failure();
        String syncUrl = prefs.getString(NativePushPlugin.SYNC_URL, ""), token = prefs.getString(NativePushPlugin.SESSION, "");
        if (token.isEmpty() || !syncUrl.matches("https://[^/]+/api/sync")) return Result.failure();
        HttpURLConnection connection = null;
        try {
            String url = syncUrl.substring(0, syncUrl.length() - "/api/sync".length()) + "/api/message-deliveries";
            byte[] payload = new JSONObject().put("room", room).put("ids", new JSONArray().put(id)).toString().getBytes(StandardCharsets.UTF_8);
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false); connection.setRequestMethod("POST");
            connection.setConnectTimeout(15000); connection.setReadTimeout(15000);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Content-Type", "application/json"); connection.setDoOutput(true);
            try (var output = connection.getOutputStream()) { output.write(payload); }
            int status = connection.getResponseCode();
            if (status >= 200 && status < 300) return Result.success();
            if (status == 408 || status == 429 || status >= 500) return Result.retry();
            return Result.failure();
        } catch (Exception ignored) { return Result.retry(); }
        finally { if (connection != null) connection.disconnect(); }
    }
}
