package app.itutor.academy;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;
import androidx.work.Data;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class ItutorMessagingService extends FirebaseMessagingService {
    static final String CHANNEL = "itutor_messages";
    static final String SILENT_CHANNEL = "itutor_messages_silent";

    @Override public void onMessageReceived(RemoteMessage message) {
        var prefs = getSharedPreferences(NativePushPlugin.PREFS, 0);
        if (!prefs.getBoolean(NativePushPlugin.ENABLED, false)) return;
        String type = message.getData().get("type");
        if ("call".equals(type)) {
            // Incoming audio call: a silent-ish high-priority alert that opens the app,
            // where the full-screen call UI takes over (ringing happens in the app).
            String callRecipient = message.getData().get("recipient");
            if (callRecipient == null || !callRecipient.equals(prefs.getString(NativePushPlugin.USER, ""))) return;
            String callRoom = message.getData().get("room");
            if (callRoom == null || callRoom.isEmpty() || callRoom.length() > 200) return;
            if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return;
            String callSender = message.getData().get("sender");
            if (callSender == null || callSender.trim().isEmpty()) callSender = "i-tutor";
            if (Build.VERSION.SDK_INT >= 26 && getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL) == null) {
                NotificationChannel channel = new NotificationChannel(CHANNEL, "i-tutor messages", NotificationManager.IMPORTANCE_DEFAULT);
                getSystemService(NotificationManager.class).createNotificationChannel(channel);
            }
            Intent callIntent = new Intent(this, MainActivity.class);
            callIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent callOpen = PendingIntent.getActivity(this, 0, callIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String callId = message.getData().get("call_id");
            int callNotificationId = (callRoom + ":" + (callId == null ? "" : callId)).hashCode();
            NotificationCompat.Builder callBuilder = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.drawable.ic_notification_logo))
                .setContentTitle(callSender + " is calling")
                .setContentText("Incoming audio call — tap to open i-tutor.")
                .setContentIntent(callOpen).setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPriority(NotificationCompat.PRIORITY_HIGH);
            try { NotificationManagerCompat.from(this).notify(callNotificationId, callBuilder.build()); }
            catch (SecurityException ignored) { /* Permission may be revoked. */ }
            return;
        }
        if (!"message".equals(type)) return;
        String recipient = message.getData().get("recipient");
        String room = message.getData().get("room");
        boolean rich = recipient != null && room != null && !room.isEmpty() && room.length() <= 200;
        // Delayed pushes for a previous account must never reveal their content.
        if (rich && !recipient.equals(prefs.getString(NativePushPlugin.USER, ""))) return;
        String messageId = message.getData().get("message_id");
        if (rich && messageId != null && messageId.matches("[A-Za-z0-9_-]{1,200}")) {
            Data data = new Data.Builder().putString("id", messageId).putString("room", room)
                .putString("user", recipient).putString("binding", prefs.getString(NativePushPlugin.BINDING, "")).build();
            WorkManager.getInstance(this).enqueue(new OneTimeWorkRequest.Builder(MessageDeliveryWorker.class)
                .setInputData(data).addTag("itutor-delivery").build());
        }
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return;
        boolean sound = prefs.getBoolean(NativePushPlugin.SOUND, true);
        String channelId = sound ? CHANNEL : SILENT_CHANNEL;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(channelId, sound ? "i-tutor messages" : "i-tutor silent messages", NotificationManager.IMPORTANCE_DEFAULT);
            if (!sound) channel.setSound(null, null);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        String sender = rich ? message.getData().get("sender") : null;
        String preview = rich ? message.getData().get("preview") : null;
        if (sender == null || sender.trim().isEmpty()) sender = "i-tutor";
        if (preview == null || preview.trim().isEmpty()) preview = "You have a new message. Open i-tutor to read it.";
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int notificationId = rich ? (recipient + ":" + room).hashCode() : 4401;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_notification)
            .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.drawable.ic_notification_logo)).setContentTitle(sender).setContentText(preview)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(preview))
            .setContentIntent(open).setAutoCancel(true).setSilent(!sound)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPriority(NotificationCompat.PRIORITY_DEFAULT);
        if (rich) {
            Intent reply = new Intent(this, NotificationReplyReceiver.class)
                .setData(Uri.parse("itutor-reply://notification/" + Uri.encode(recipient) + "/" + Uri.encode(room)))
                .putExtra("room", room).putExtra("user", recipient).putExtra("notificationId", notificationId);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent replyIntent = PendingIntent.getBroadcast(this, 0, reply, flags);
            RemoteInput input = new RemoteInput.Builder(NotificationReplyReceiver.REPLY_KEY).setLabel("Write a reply").build();
            builder.addAction(new NotificationCompat.Action.Builder(0, "Reply", replyIntent).addRemoteInput(input).build());
        }
        try { NotificationManagerCompat.from(this).notify(notificationId, builder.build()); }
        catch (SecurityException ignored) { /* Permission may be revoked. */ }
    }
}
