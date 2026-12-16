package top.gcrdev.neonapex;

import android.app.Activity;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.taptap.sdk.cloudsave.ArchiveData;
import com.taptap.sdk.cloudsave.ArchiveMetadata;
import com.taptap.sdk.cloudsave.TapTapCloudSave;
import com.taptap.sdk.cloudsave.internal.TapCloudSaveCallback;
import com.taptap.sdk.cloudsave.internal.TapCloudSaveRequestCallback;
import com.taptap.sdk.core.TapTapRegion;
import com.taptap.sdk.core.TapTapSdk;
import com.taptap.sdk.core.TapTapSdkOptions;
import com.taptap.sdk.initializer.api.TapInitCallback;
import com.taptap.sdk.kit.internal.callback.TapTapCallback;
import com.taptap.sdk.kit.internal.exception.TapTapException;
import com.taptap.sdk.login.Scopes;
import com.taptap.sdk.login.TapTapAccount;
import com.taptap.sdk.login.TapTapLogin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "TapSdk")
public class TapSdkPlugin extends Plugin {
    private static final int MAX_BYTES = 512 * 1024;
    private static final long INIT_TIMEOUT_MS = 10_000L;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final int STATE_IDLE = 0;
    private static final int STATE_INITIALIZING = 1;
    private static final int STATE_READY = 2;
    private static int initState = STATE_IDLE;
    private static final List<InitWaiter> WAITERS = new ArrayList<>();
    private static final TapInitCallback INIT_CALLBACK = new TapInitCallback() {
        @Override public void onInitSuccess() {
            MAIN.post(() -> {
                initState = STATE_READY;
                List<InitWaiter> pending = new ArrayList<>(WAITERS);
                WAITERS.clear();
                for (InitWaiter waiter : pending) waiter.succeed();
            });
        }

        @Override public void onInitFail(int code, String message) {
            MAIN.post(() -> {
                initState = STATE_IDLE;
                TapTapSdk.removeInitCallback(this);
                String reason = message == null || message.isEmpty() ? ("TapSDK init failed: " + code) : message;
                List<InitWaiter> pending = new ArrayList<>(WAITERS);
                WAITERS.clear();
                for (InitWaiter waiter : pending) waiter.fail(reason);
            });
        }
    };

    private boolean registered;
    private final TapCloudSaveCallback status = code ->
        notifyListeners("cloudSaveStatus", new JSObject().put("code", code));

    private interface ErrorHandler { void onError(String message); }

    private static final class InitWaiter {
        private final AtomicBoolean done = new AtomicBoolean();
        private final Runnable onReady;
        private final ErrorHandler onFail;
        private final Runnable timeout;

        InitWaiter(Runnable onReady, ErrorHandler onFail) {
            this.onReady = onReady;
            this.onFail = onFail;
            this.timeout = () -> {
                WAITERS.remove(this);
                fail("TapSDK init timed out");
            };
        }

        void succeed() {
            if (!done.compareAndSet(false, true)) return;
            MAIN.removeCallbacks(timeout);
            onReady.run();
        }

        void fail(String reason) {
            if (!done.compareAndSet(false, true)) return;
            MAIN.removeCallbacks(timeout);
            onFail.onError(reason);
        }
    }

    private boolean configured() {
        return !BuildConfig.TAPSDK_CLIENT_ID.isEmpty() && !BuildConfig.TAPSDK_CLIENT_TOKEN.isEmpty();
    }

    private void registerCloudCallbackIfNeeded() {
        if (!registered) {
            TapTapCloudSave.registerCloudSaveCallback(status);
            registered = true;
        }
    }

    private void whenReady(Runnable onReady, ErrorHandler onFail) {
        MAIN.post(() -> {
            if (!configured()) {
                onFail.onError("TapSDK unavailable");
                return;
            }
            if (initState == STATE_READY) {
                registerCloudCallbackIfNeeded();
                onReady.run();
                return;
            }
            InitWaiter waiter = new InitWaiter(() -> {
                registerCloudCallbackIfNeeded();
                onReady.run();
            }, onFail);
            WAITERS.add(waiter);
            MAIN.postDelayed(waiter.timeout, INIT_TIMEOUT_MS);
            if (initState == STATE_IDLE) {
                initState = STATE_INITIALIZING;
                try {
                    TapTapSdk.addInitCallback(INIT_CALLBACK);
                    TapTapSdk.init(getContext().getApplicationContext(), new TapTapSdkOptions(
                        BuildConfig.TAPSDK_CLIENT_ID, BuildConfig.TAPSDK_CLIENT_TOKEN, TapTapRegion.CN));
                } catch (Exception e) {
                    initState = STATE_IDLE;
                    TapTapSdk.removeInitCallback(INIT_CALLBACK);
                    List<InitWaiter> pending = new ArrayList<>(WAITERS);
                    WAITERS.clear();
                    for (InitWaiter item : pending) item.fail("TapSDK init failed");
                }
            }
        });
    }

    @Override protected void handleOnDestroy() {
        MAIN.post(() -> {
            if (registered) TapTapCloudSave.unregisterCloudSaveCallback(status);
            registered = false;
        });
        super.handleOnDestroy();
    }

    @PluginMethod public void isConfigured(PluginCall call) {
        // Probing configuration must not initialize the SDK before privacy consent.
        call.resolve(new JSObject().put("configured", configured()));
    }

    private JSObject account(TapTapAccount value) {
        JSObject result = new JSObject().put("configured", configured()).put("loggedIn", value != null);
        if (value != null) result.put("openId", value.getOpenId()).put("unionId", value.getUnionId())
            .put("name", value.getName()).put("avatar", value.getAvatar());
        return result;
    }

    @PluginMethod public void getCurrentAccount(PluginCall call) {
        if (!configured()) {
            call.resolve(account(null));
            return;
        }
        whenReady(() -> {
            try {
                call.resolve(account(TapTapLogin.getCurrentTapAccount()));
            } catch (Exception e) {
                call.reject("TapTap session unavailable");
            }
        }, err -> call.reject(err));
    }

    @PluginMethod public void login(PluginCall call) {
        AtomicBoolean settled = new AtomicBoolean();
        whenReady(() -> {
            Activity activity = getActivity();
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
                if (settled.compareAndSet(false, true)) call.reject("TapTap login unavailable");
                return;
            }
            try {
                TapTapLogin.loginWithScopes(activity, new String[]{ Scopes.SCOPE_PUBLIC_PROFILE },
                    new TapTapCallback<TapTapAccount>() {
                        @Override public void onSuccess(TapTapAccount value) {
                            if (settled.compareAndSet(false, true)) call.resolve(account(value));
                        }
                        @Override public void onCancel() {
                            if (settled.compareAndSet(false, true)) call.resolve(account(null).put("cancelled", true));
                        }
                        @Override public void onFail(TapTapException error) {
                            if (settled.compareAndSet(false, true)) call.reject("TapTap login failed");
                        }
                    });
            } catch (Exception e) {
                if (settled.compareAndSet(false, true)) call.reject("TapTap login unavailable");
            }
        }, err -> {
            if (settled.compareAndSet(false, true)) call.reject(err);
        });
    }

    @PluginMethod public void logout(PluginCall call) {
        whenReady(() -> {
            try {
                TapTapLogin.logout();
                call.resolve(account(null));
            } catch (Exception e) {
                call.reject("TapTap logout failed");
            }
        }, err -> call.reject(err));
    }

    private static JSObject metadata(ArchiveData a) {
        return new JSObject().put("uuid", a.getUuid()).put("fileId", a.getFileId())
            .put("name", a.getName()).put("summary", a.getSummary()).put("extra", a.getExtra())
            .put("playtime", a.getPlaytime()).put("saveSize", a.getSaveSize())
            .put("createdTime", a.getCreatedTime()).put("modifiedTime", a.getModifiedTime());
    }

    private static class Request implements TapCloudSaveRequestCallback {
        private final PluginCall call;
        private final AtomicBoolean settled = new AtomicBoolean();
        private File upload;

        Request(PluginCall call) { this.call = call; }

        private void finish(JSObject result, String code, String message) {
            if (!settled.compareAndSet(false, true)) return;
            try {
                if (result != null) call.resolve(result);
                else call.reject(message, code);
            } finally {
                if (upload != null) upload.delete();
            }
        }

        @Override public void onArchiveCreated(ArchiveData a) { finish(metadata(a), null, null); }
        @Override public void onArchiveUpdated(ArchiveData a) { finish(metadata(a), null, null); }
        @Override public void onArchiveDeleted(ArchiveData a) { finish(new JSObject(), null, null); }
        @Override public void onArchiveListResult(List<ArchiveData> archives) {
            JSArray rows = new JSArray();
            for (ArchiveData a : archives) rows.put(metadata(a));
            finish(new JSObject().put("archives", rows), null, null);
        }
        @Override public void onArchiveDataResult(byte[] bytes) {
            if (bytes.length > MAX_BYTES) {
                finish(null, "SIZE", "Archive too large");
                return;
            }
            finish(new JSObject().put("dataBase64", Base64.encodeToString(bytes, Base64.NO_WRAP)), null, null);
        }
        @Override public void onArchiveCoverResult(byte[] bytes) { finish(null, "COVER", "Unexpected cover"); }
        @Override public void onRequestError(int code, String message) {
            finish(null, Integer.toString(code), message);
        }
    }

    private interface Operation { void run(Request request) throws IOException; }

    private void request(PluginCall call, Operation op) {
        Request callback = new Request(call);
        whenReady(() -> {
            try {
                if (TapTapLogin.getCurrentTapAccount() == null) callback.onRequestError(300001, "Login required");
                else op.run(callback);
            } catch (Exception e) {
                callback.finish(null, "ARCHIVE", "TapTap archive request failed");
            }
        }, err -> callback.finish(null, "INIT", err));
    }

    private String required(PluginCall call, String field) {
        String value = call.getString(field, "").trim();
        if (value.isEmpty()) throw new IllegalArgumentException(field);
        return value;
    }

    @PluginMethod public void getArchiveList(PluginCall call) {
        request(call, TapTapCloudSave::getArchiveList);
    }

    @PluginMethod public void getArchiveData(PluginCall call) {
        request(call, cb -> TapTapCloudSave.getArchiveData(required(call, "uuid"), required(call, "fileId"), cb));
    }

    @PluginMethod public void deleteArchive(PluginCall call) {
        request(call, cb -> TapTapCloudSave.deleteArchive(required(call, "uuid"), cb));
    }

    @PluginMethod public void saveArchive(PluginCall call) {
        request(call, cb -> {
            String name = call.getString("name", "");
            String encoded = required(call, "dataBase64");
            if (!name.matches("[A-Za-z0-9_-]{1,64}") || encoded.length() > (MAX_BYTES + 2) / 3 * 4)
                throw new IllegalArgumentException();
            byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
            if (bytes.length == 0 || bytes.length > MAX_BYTES) throw new IllegalArgumentException();
            File dir = new File(getContext().getCacheDir(), "tapsdk_cloud");
            if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException();
            cb.upload = new File(dir, name + "_" + System.nanoTime() + ".json");
            File tmp = File.createTempFile("upload", ".tmp", dir);
            try {
                try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(bytes); }
                if (!tmp.renameTo(cb.upload)) throw new IOException();
            } finally {
                tmp.delete();
            }
            ArchiveMetadata meta = new ArchiveMetadata.Builder().setName(name)
                .setSummary(call.getString("summary", "")).setExtra(call.getString("extra", ""))
                .setPlaytime(call.getInt("playtime", 0)).build();
            String uuid = call.getString("uuid", "").trim();
            String path = cb.upload.getAbsolutePath();
            if (uuid.isEmpty()) TapTapCloudSave.createArchive(meta, path, null, cb);
            else TapTapCloudSave.updateArchive(uuid, meta, path, null, cb);
        });
    }

    // WebView cannot download blob URLs. Use the system picker without broad storage permissions.
    @PluginMethod public void exportBackup(PluginCall call) {
        String filename = call.getString("filename", "");
        String code = call.getString("code", "");
        if (!filename.matches("neon-apex-save-[0-9]{8}[.]neonapex") || code.length() > 4194304 || !code.startsWith("NAP")) {
            call.reject("Invalid backup");
            return;
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, picker, "writeBackup");
    }

    @ActivityCallback private void writeBackup(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        execute(() -> {
            try {
                try (OutputStream out = getContext().getContentResolver().openOutputStream(data.getData(), "wt")) {
                    if (out == null) throw new IOException();
                    out.write(required(call, "code").getBytes(StandardCharsets.UTF_8));
                }
                call.resolve(new JSObject().put("saved", true));
            } catch (Exception e) {
                call.reject("Backup export failed");
            }
        });
    }
}
