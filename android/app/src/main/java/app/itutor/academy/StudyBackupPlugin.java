package app.itutor.academy;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "StudyBackup")
public class StudyBackupPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String content = call.getString("content");
        if (content == null || content.getBytes(StandardCharsets.UTF_8).length > 2 * 1024 * 1024) {
            call.reject("Study backup is missing or too large."); return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, "i-tutor-study-backup.json");
        try { startActivityForResult(call, intent, "saveResult"); }
        catch (Exception e) { call.reject("Could not open the file saver.", e); }
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject cancelled = new JSObject(); cancelled.put("saved", false); call.resolve(cancelled); return;
        }
        Uri uri = result.getData().getData();
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new Exception("File could not be opened");
            out.write(call.getString("content").getBytes(StandardCharsets.UTF_8));
            out.flush();
            JSObject saved = new JSObject(); saved.put("saved", true); call.resolve(saved);
        } catch (Exception e) { call.reject("Could not save the study backup.", e); }
    }
}
