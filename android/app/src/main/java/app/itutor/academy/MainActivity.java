package app.itutor.academy;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpdatePlugin.class);
        registerPlugin(StudyBackupPlugin.class);
        registerPlugin(NativePushPlugin.class);
        super.onCreate(savedInstanceState);

        // This is a bundled native app, not a browser tab. Prevent accidental
        // pinch zoom from resizing the whole interface on touch screens.
        if (bridge != null) {
            WebView webView = bridge.getWebView();
            if (webView != null) {
                WebSettings settings = webView.getSettings();
                settings.setSupportZoom(false);
                settings.setBuiltInZoomControls(false);
                settings.setDisplayZoomControls(false);
            }
        }
    }
}
