package top.gcrdev.neonapex;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Pure offline Capacitor bridge for Android local backup export (.neonapex via SAF).
 * Online TapSDK login/cloud save are intentionally disabled for standalone offline builds.
 */
@CapacitorPlugin(name = "TapSdk")
public class TapSdkPlugin extends Plugin {
    @PluginMethod
    public void isConfigured(PluginCall call) {
        call.resolve(new JSObject().put("configured", false));
    }

    // WebView cannot download blob URLs. Use the Android SAF picker without broad storage permissions.
    @PluginMethod
    public void exportBackup(PluginCall call) {
        String filename = call.getString("filename", "");
        String code = call.getString("code", "");
        if (!filename.matches("neon-apex-save-[0-9]{8}[.]neonapex") || code.length() > 4194304 || !code.startsWith("NAP")) {
            call.reject("Invalid backup");
            return;
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, picker, "writeBackup");
    }

    @ActivityCallback
    private void writeBackup(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        String code = call.getString("code", "").trim();
        if (code.isEmpty()) {
            call.reject("Backup export failed");
            return;
        }
        execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(data.getData(), "wt")) {
                if (out == null) throw new IllegalStateException("Null OutputStream");
                out.write(code.getBytes(StandardCharsets.UTF_8));
                call.resolve(new JSObject().put("saved", true));
            } catch (Exception e) {
                call.reject("Backup export failed");
            }
        });
    }
}
