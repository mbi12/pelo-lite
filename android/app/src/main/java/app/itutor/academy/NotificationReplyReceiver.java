package app.itutor.academy;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import java.util.UUID;

/** Receives replies only through the explicit app-created notification action. */
public class NotificationReplyReceiver extends BroadcastReceiver {
    static final String REPLY_KEY = "itutor_reply";
    @Override public void onReceive(Context context, Intent intent) {
        Bundle results = RemoteInput.getResultsFromIntent(intent);
        CharSequence value = results == null ? null : results.getCharSequence(REPLY_KEY);
        String text = value == null ? "" : value.toString().trim();
        String room = intent.getStringExtra("room"), user = intent.getStringExtra("user");
        var prefs = context.getSharedPreferences(NativePushPlugin.PREFS, 0);
        if (text.isEmpty() || text.length() > 1000 || room == null || room.length() > 200 || user == null ||
            !prefs.getBoolean(NativePushPlugin.ENABLED, false) || !user.equals(prefs.getString(NativePushPlugin.USER, ""))) return;
        int originalId = intent.getIntExtra("notificationId", 4401);
        String id = "msg-reply-" + UUID.randomUUID();
        int notificationId = id.hashCode();
        Data data = new Data.Builder().putString("text", text).putString("room", room).putString("user", user)
            .putString("id", id).putString("binding", prefs.getString(NativePushPlugin.BINDING, ""))
            .putLong("created", System.currentTimeMillis()).putInt("notificationId", notificationId).build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(NotificationReplyWorker.class)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .addTag("itutor-reply").setInputData(data).build();
        WorkManager.getInstance(context).enqueue(request);
        try {
            NotificationManagerCompat.from(context).cancel(originalId);
            String channel = prefs.getBoolean(NativePushPlugin.SOUND, true) ? ItutorMessagingService.CHANNEL : ItutorMessagingService.SILENT_CHANNEL;
            NotificationManagerCompat.from(context).notify(notificationId, new NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_notification)
                .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.drawable.ic_notification_logo)).setContentTitle("i-tutor")
                .setContentText("Sending reply…").setOnlyAlertOnce(true).setOngoing(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build());
        } catch (SecurityException ignored) { }
    }
}
