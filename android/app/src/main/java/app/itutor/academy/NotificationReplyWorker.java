package app.itutor.academy;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.BitmapFactory;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public class NotificationReplyWorker extends Worker {
    public NotificationReplyWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }
    @NonNull @Override public Result doWork() {
        Context context = getApplicationContext();
        String user = getInputData().getString("user"), room = getInputData().getString("room");
        String text = getInputData().getString("text"), id = getInputData().getString("id");
        String binding = getInputData().getString("binding");
        int notificationId = getInputData().getInt("notificationId", 4401);
        var prefs = context.getSharedPreferences(NativePushPlugin.PREFS, 0);
        if (user == null || room == null || text == null || id == null || binding == null || binding.isEmpty() ||
            !binding.equals(prefs.getString(NativePushPlugin.BINDING, "")) ||
            !prefs.getBoolean(NativePushPlugin.ENABLED, false) || !user.equals(prefs.getString(NativePushPlugin.USER, ""))) return Result.failure();
        String token = prefs.getString(NativePushPlugin.SESSION, ""), url = prefs.getString(NativePushPlugin.SYNC_URL, "");
        if (token.isEmpty() || !url.matches("https://[^/]+/api/sync")) return failed(text, notificationId);
        HttpURLConnection connection = null;
        try {
            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            JSONObject message = new JSONObject().put("id", id).put("room_id", room).put("sender_id", user)
                .put("body", text).put("attachments", new JSONArray()).put("created_at", iso.format(new Date(getInputData().getLong("created", System.currentTimeMillis()))));
            JSONObject action = new JSONObject().put("type", "SEND_MESSAGE").put("payload", message);
            byte[] body = new JSONObject().put("actions", new JSONArray().put(action)).toString().getBytes(StandardCharsets.UTF_8);
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST"); connection.setConnectTimeout(15000); connection.setReadTimeout(60000);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Content-Type", "application/json"); connection.setDoOutput(true);
            try (var output = connection.getOutputStream()) { output.write(body); }
            int status = connection.getResponseCode();
            if (status >= 200 && status < 300) { NotificationManagerCompat.from(context).cancel(notificationId); return Result.success(); }
            if (status == 408 || status == 429 || status >= 500) return Result.retry();
            return failed(text, notificationId);
        } catch (Exception e) { return Result.retry(); }
        finally { if (connection != null) connection.disconnect(); }
    }
    private Result failed(String text, int notificationId) {
        Context context = getApplicationContext();
        Intent intent = new Intent(context, MainActivity.class);
        PendingIntent open = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationManagerCompat.from(context).notify(notificationId, new NotificationCompat.Builder(context, context.getSharedPreferences(NativePushPlugin.PREFS, 0).getBoolean(NativePushPlugin.SOUND, true) ? ItutorMessagingService.CHANNEL : ItutorMessagingService.SILENT_CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.drawable.ic_notification_logo)).setContentTitle("Reply not sent — open i-tutor")
                .setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(open).setAutoCancel(true).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build());
        } catch (SecurityException ignored) { }
        return Result.failure();
    }
}
