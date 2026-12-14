package app.itutor.academy;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Lock-screen content is deliberately generic; messages stay inside i-tutor. */
public class ItutorMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL = "itutor_messages";
    @Override
    public void onMessageReceived(RemoteMessage message) {
        if (!getSharedPreferences(NativePushPlugin.PREFS, 0).getBoolean(NativePushPlugin.ENABLED, false)) return;
        if (!"message".equals(message.getData().get("type"))) return;
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "i-tutor messages", NotificationManager.IMPORTANCE_DEFAULT);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationManagerCompat.from(this).notify(4401,
                new NotificationCompat.Builder(this, CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_dialog_email)
                    .setContentTitle("i-tutor")
                    .setContentText("You have a new message. Open i-tutor to read it.")
                    .setContentIntent(open).setAutoCancel(true)
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setPriority(NotificationCompat.PRIORITY_DEFAULT).build());
        } catch (SecurityException ignored) { /* The user may revoke permission at any time. */ }
    }
}
