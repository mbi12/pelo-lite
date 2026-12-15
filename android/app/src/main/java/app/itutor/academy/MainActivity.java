package app.itutor.academy;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpdatePlugin.class);
        registerPlugin(StudyBackupPlugin.class);
        registerPlugin(NativePushPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
