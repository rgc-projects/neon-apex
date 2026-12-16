package top.gcrdev.neonapex;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.tapsdk.tapad.AdRequest;
import com.tapsdk.tapad.TapAdConfig;
import com.tapsdk.tapad.TapAdCustomController;
import com.tapsdk.tapad.TapAdManager;
import com.tapsdk.tapad.TapAdNative;
import com.tapsdk.tapad.TapAdSdk;
import com.tapsdk.tapad.TapRewardVideoAd;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "RgcAds")
public class RgcAdsPlugin extends Plugin {
    // Confine bridge calls, SDK callbacks and timeouts to the same thread.
    private final Handler ui = new Handler(Looper.getMainLooper());
    private TapAdNative adNative;
    private TapRewardVideoAd cachedAd;
    private long cachedSpace;
    private Load loading;
    private PluginCall activeShowCall;
    private Playback playback;
    private boolean destroyed;
    private boolean paused;
    private String lastErrorCode = "";
    private String lastErrorMessage = "";

    private static long positiveId(String value) {
        try { return Math.max(0, Long.parseLong(value.trim())); }
        catch (NumberFormatException e) { return 0; }
    }

    private static boolean configured() {
        return positiveId(BuildConfig.TAPADN_MEDIA_ID) > 0 && !BuildConfig.TAPADN_MEDIA_KEY.trim().isEmpty()
            && positiveId(BuildConfig.TAPADN_REWARDED_SPACE_ID) > 0;
    }

    @PluginMethod
    public void isConfigured(PluginCall call) {
        call.resolve(new JSObject().put("configured", configured()).put("spaceId", BuildConfig.TAPADN_REWARDED_SPACE_ID));
    }

    @PluginMethod
    public void getLastError(PluginCall call) {
        ui.post(() -> call.resolve(new JSObject()
            .put("code", lastErrorCode)
            .put("message", lastErrorMessage)));
    }

    // No SDK access during plugin registration or configuration probes. JS gates both entry points on consent.
    private void ensureInitialized(Activity activity) {
        if (!TapAdSdk.isInitialized()) {
            TapAdConfig.Builder builder = new TapAdConfig.Builder()
                .withMediaId(positiveId(BuildConfig.TAPADN_MEDIA_ID))
                .withMediaName(BuildConfig.TAPADN_MEDIA_NAME)
                .withMediaKey(BuildConfig.TAPADN_MEDIA_KEY)
                .enableDebug(BuildConfig.DEBUG)
                .withCustomController(new TapAdCustomController() {
                    @Override public boolean isCanUseLocation() { return false; }
                    @Override public boolean isCanUsePhoneState() { return false; }
                    @Override public boolean isCanUseWifiState() { return true; }
                    @Override public boolean isCanUsePhoneMacAddress() { return false; }
                    @Override public boolean isCanUseBssid() { return false; }
                    @Override public boolean isCanUseSsid() { return false; }
                    @Override public boolean isCanUseSensor() { return false; }
                    @Override public boolean alist() { return false; }
                    @Override public boolean isCanUseWriteExternal() { return false; }
                    @Override public boolean isCanUseAndroidId() { return true; }
                    @Override public boolean isCanUseOaid() { return true; }
                    @Override public boolean isCanCollectOaid() { return true; }
                });
            Log.i("RgcAds", "Initializing TapAdSdk mediaId=" + positiveId(BuildConfig.TAPADN_MEDIA_ID)
                + " mediaName=" + BuildConfig.TAPADN_MEDIA_NAME);
            TapAdSdk.init(activity.getApplicationContext(), builder.build());
        }
        if (adNative == null) adNative = TapAdManager.get().createAdNative(activity);
    }

    @PluginMethod
    public void preloadRewarded(PluginCall call) { ui.post(() -> request(call, false)); }

    @PluginMethod
    public void showRewarded(PluginCall call) { ui.post(() -> request(call, true)); }

    private static void dispose(TapRewardVideoAd ad) {
        if (ad == null) return;
        try { ad.dispose(); } catch (RuntimeException ignored) { }
    }

    private void request(PluginCall call, boolean show) {
        String id = call.getString("adUnitId", "").trim();
        long space = positiveId(id.isEmpty() ? BuildConfig.TAPADN_REWARDED_SPACE_ID : id);
        if (!configured() || space == 0) {
            call.reject("Invalid rewarded video configuration", "NOT_CONFIGURED");
            return;
        }
        Activity activity = getActivity();
        if (destroyed || activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("Activity unavailable", "DESTROYED");
            return;
        }
        if (show && paused) {
            call.reject("Activity not in foreground", "NOT_FOREGROUND");
            return;
        }
        if (activeShowCall != null || (loading != null && loading.space != space)) {
            call.reject("Rewarded video is busy", "BUSY");
            return;
        }
        if (show) activeShowCall = call;
        if (loading != null) {
            // A tap can arrive while the silent preload is still in flight.
            if (!show) loading.waiters.add(call);
            return;
        }
        try {
            if (cachedAd != null && cachedSpace == space && cachedAd.isValid()) {
                if (show) playCached();
                else call.resolve(new JSObject().put("cached", true));
                return;
            }
            dispose(cachedAd);
            cachedAd = null;
            ensureInitialized(activity);
            String rawUser = call.getString("userId", "");
            String user = rawUser == null ? "" : rawUser.trim();
            if (user.isEmpty()) user = "neon_apex_player";
            String rawScene = call.getString("scene", "");
            String scene = rawScene == null ? "" : rawScene.trim();
            String extra1 = scene.isEmpty() ? "{}" : "{\"scene\":\"" + scene.replace("\"", "") + "\"}";
            AdRequest.Builder builder = new AdRequest.Builder()
                .withSpaceId(space)
                .withRewardName(call.getString("rewardName", "CR"))
                .withRewardAmount(call.getInt("rewardAmount", 600))
                .withUserId(user)
                .withExtra1(extra1);
            Log.i("RgcAds", "Loading rewarded video space=" + space + " user=" + user + " extra1=" + extra1);
            loading = new Load(space);
            if (!show) loading.waiters.add(call);
            ui.postDelayed(loading.timeout, 12_000);
            adNative.loadRewardVideoAd(builder.build(), loading);
        } catch (RuntimeException | LinkageError e) {
            String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            if (loading != null) loading.fail("LOAD_ERROR", msg);
            else {
                lastErrorCode = "INIT_ERROR";
                lastErrorMessage = msg;
                activeShowCall = null;
                call.reject(msg, "INIT_ERROR");
            }
        }
    }

    private final class Load implements TapAdNative.RewardVideoAdListener {
        final long space;
        final List<PluginCall> waiters = new ArrayList<>();
        final Runnable timeout = () -> fail("TIMEOUT", "Rewarded video load timed out");
        private TapRewardVideoAd delivered;

        Load(long space) { this.space = space; }

        @Override public void onRewardVideoAdLoad(TapRewardVideoAd ad) { ui.post(() -> accept(ad)); }
        @Override public void onRewardVideoCached(TapRewardVideoAd ad) { ui.post(() -> accept(ad)); }
        @Override public void onError(int code, String message) {
            ui.post(() -> fail(String.valueOf(code), message == null ? "Load failed" : message));
        }

        void accept(TapRewardVideoAd ad) {
            if (loading != this) {
                // The second notification can refer to the very same ad, now on screen.
                if (ad != delivered) dispose(ad);
                return;
            }
            if (ad == null) { fail("NO_FILL", "No rewarded video"); return; }
            ui.removeCallbacks(timeout);
            loading = null;
            cachedSpace = space;
            cachedAd = delivered = ad;
            for (PluginCall waiter : waiters) waiter.resolve(new JSObject().put("cached", true));
            waiters.clear();
            if (activeShowCall != null) playCached();
        }

        void fail(String code, String message) {
            if (loading != this) return;
            ui.removeCallbacks(timeout);
            loading = null;
            lastErrorCode = code == null ? "" : code;
            lastErrorMessage = message == null ? "" : message;
            Log.w("RgcAds", "Rewarded video load failed: " + lastErrorCode + " " + lastErrorMessage);
            for (PluginCall waiter : waiters) waiter.reject(lastErrorMessage, lastErrorCode);
            waiters.clear();
            PluginCall show = activeShowCall;
            activeShowCall = null;
            if (show != null) show.reject(lastErrorMessage, lastErrorCode);
        }
    }

    private void playCached() {
        Playback current = new Playback(cachedAd);
        playback = current;
        cachedAd = null;
        Activity activity = getActivity();
        if (paused || destroyed || activity == null || activity.isFinishing() || activity.isDestroyed()) {
            current.finish("NOT_FOREGROUND");
            return;
        }
        try {
            current.ad.setRewardAdInteractionListener(current);
            // The game-kit 180s watchdog includes up to 12s spent loading.
            ui.postDelayed(current.timeout, 165_000);
            current.ad.showRewardVideoAd(activity);
        } catch (RuntimeException | LinkageError e) {
            current.finish("SHOW_ERROR");
        }
    }

    private final class Playback implements TapRewardVideoAd.RewardAdInteractionListener {
        final TapRewardVideoAd ad;
        final AtomicBoolean rewardVerified = new AtomicBoolean();
        final Runnable timeout = () -> finish("TIMEOUT");
        int code;
        String message = "";

        Playback(TapRewardVideoAd ad) { this.ad = ad; }

        @Override public void onRewardVerify(TapRewardVideoAd source, boolean verified, int amount,
                String name, int status, String msg) {
            ui.post(() -> {
                if (playback != this || source != ad) return;
                if (verified) rewardVerified.set(true);
                code = status;
                message = msg == null ? "" : msg;
            });
        }
        @Override public void onAdClose(TapRewardVideoAd ad) { ui.post(() -> finish(null)); }
        @Override public void onVideoError(TapRewardVideoAd ad) { ui.post(() -> finish("VIDEO_ERROR")); }
        @Override public void onAdShow(TapRewardVideoAd ad) { }
        @Override public void onVideoComplete(TapRewardVideoAd ad) { }
        @Override public void onSkippedVideo(TapRewardVideoAd ad) { }
        @Override public void onAdClick(TapRewardVideoAd ad) { }
        @Override public void onAdValidShow(TapRewardVideoAd ad) { }

        void finish(String error) {
            if (playback != this) return;
            ui.removeCallbacks(timeout);
            playback = null;
            try {
                if (error != null) {
                    lastErrorCode = error;
                    lastErrorMessage = "Playback failed";
                    Log.w("RgcAds", "Rewarded video failed: " + error);
                    activeShowCall.reject("Rewarded video failed", error);
                } else {
                    activeShowCall.resolve(new JSObject().put("rewarded", rewardVerified.get())
                        .put("code", code).put("message", message));
                }
            } finally {
                activeShowCall = null;
                dispose(ad);
            }
        }
    }

    @Override protected void handleOnPause() {
        paused = true;
        // A delayed load must never open a video after the user has left the app.
        if (loading != null && activeShowCall != null) loading.fail("BACKGROUND", "Activity paused");
        super.handleOnPause();
    }

    @Override protected void handleOnResume() {
        super.handleOnResume();
        paused = false;
        // Mirror the controller's resume grace. A missing close is never proof of a reward.
        Playback current = playback;
        if (current != null) {
            ui.postDelayed(() -> {
                if (!paused && playback == current) current.finish("MISSING_CLOSE");
            }, 2_500);
        }
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        if (loading != null) loading.fail("DESTROYED", "Activity destroyed");
        if (playback != null) playback.finish("DESTROYED");
        dispose(cachedAd);
        cachedAd = null;
        try {
            if (adNative != null) adNative.dispose();
        } catch (RuntimeException ignored) {
            // Teardown must still release the Capacitor plugin.
        } finally {
            adNative = null;
            super.handleOnDestroy();
        }
    }
}
