package top.gcrdev.neonapex;

import android.app.AlertDialog;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.ActionMode;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewRenderProcess;
import android.webkit.WebViewRenderProcessClient;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Arrays;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "NeonApexMain";
    private static final long RECOVERY_LOOP_WINDOW_MS = 15_000L;
    private static long lastRendererRecoveryAtMs = 0L;
    private static int consecutiveRendererRecoveries = 0;

    private AlertDialog unresponsiveDialog = null;
    private boolean renderRecoveryScheduled = false;
    private int lastGestureW = -1;
    private int lastGestureH = -1;
    private float lastGestureDensity = -1f;
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TapSdkPlugin.class);
        super.onCreate(savedInstanceState);

        // Keep phone screen awake during tilt/auto-gas races
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // True edge-to-edge rendering into notch / punch-hole display cutout area
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        applyImmersiveFullscreen();
        setupAntiAssistAndGestureGuards();

        // Allow seamless Web Audio synthwave & engine audio + block OS long-press / screen-assist popups
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            webView.setBackgroundColor(0xFF040714);
            // Guarantee GPU-accelerated compositing layer for 90-120Hz WebGL racing
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

            // Disable WebView long-clickable state WITHOUT attaching an OnLongClickListener
            // (Android's setOnLongClickListener silently resets longClickable=true, causing
            // WebView to trigger 400ms long-press gesture cancellation / dropped touches!)
            webView.setLongClickable(false);
            webView.setHapticFeedbackEnabled(false);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                webView.setImportantForContentCapture(
                    View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS
                );
            }

            setupWebViewRendererRecovery(webView);
        }
    }

    private void setupWebViewRendererRecovery(WebView webView) {
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    boolean didCrash = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && detail != null
                        && detail.didCrash();
                    Log.e(TAG, "WebView render process gone (didCrash=" + didCrash + ")");
                    dismissUnresponsiveDialog();
                    if (view != null) {
                        ViewParent parent = view.getParent();
                        if (parent instanceof ViewGroup) {
                            ((ViewGroup) parent).removeView(view);
                        }
                    }

                    long now = SystemClock.elapsedRealtime();
                    if (now - lastRendererRecoveryAtMs <= RECOVERY_LOOP_WINDOW_MS) {
                        consecutiveRendererRecoveries++;
                    } else {
                        consecutiveRendererRecoveries = 1;
                    }
                    lastRendererRecoveryAtMs = now;

                    if (isFinishing() || isDestroyed()) {
                        return true;
                    }
                    if (consecutiveRendererRecoveries > 2) {
                        runOnUiThread(() -> showRendererCrashFallbackDialog());
                        return true;
                    }
                    if (!renderRecoveryScheduled) {
                        renderRecoveryScheduled = true;
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                recreate();
                            }
                        });
                    }
                    return true;
                }
            });
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            webView.setWebViewRenderProcessClient(new WebViewRenderProcessClient() {
                @Override
                public void onRenderProcessUnresponsive(WebView view, WebViewRenderProcess renderer) {
                    Log.w(TAG, "WebView render process unresponsive");
                    runOnUiThread(() -> showUnresponsiveDialog(renderer));
                }

                @Override
                public void onRenderProcessResponsive(WebView view, WebViewRenderProcess renderer) {
                    Log.i(TAG, "WebView render process responsive again");
                    runOnUiThread(() -> dismissUnresponsiveDialog());
                }
            });
        }
    }

    private boolean isZhLocale() {
        String lang = Locale.getDefault().getLanguage();
        return lang != null && lang.toLowerCase(Locale.ROOT).startsWith("zh");
    }

    private void showUnresponsiveDialog(WebViewRenderProcess renderer) {
        if (isFinishing() || isDestroyed()) return;
        if (unresponsiveDialog != null && unresponsiveDialog.isShowing()) return;

        boolean zh = isZhLocale();
        unresponsiveDialog = new AlertDialog.Builder(this)
            .setTitle(zh ? "画面暂时无响应" : "Renderer Unresponsive")
            .setMessage(zh
                ? "检测到渲染进程长时间未响应。你可以继续等待，或重启游戏画面恢复。"
                : "The graphics renderer stopped responding. You can wait or restart the game view.")
            .setCancelable(true)
            .setNegativeButton(zh ? "继续等待" : "Wait", (d, w) -> d.dismiss())
            .setPositiveButton(zh ? "重启画面" : "Restart", (d, w) -> {
                d.dismiss();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && renderer != null) {
                    boolean terminated = renderer.terminate();
                    if (!terminated && !isFinishing() && !isDestroyed()) {
                        recreate();
                    }
                } else if (!isFinishing() && !isDestroyed()) {
                    recreate();
                }
            })
            .create();
        unresponsiveDialog.show();
    }

    private void showRendererCrashFallbackDialog() {
        if (isFinishing() || isDestroyed()) return;
        dismissUnresponsiveDialog();
        boolean zh = isZhLocale();
        unresponsiveDialog = new AlertDialog.Builder(this)
            .setTitle(zh ? "图形引擎需要重新加载" : "Graphics Engine Recovery")
            .setMessage(zh
                ? "设备图形显存紧张导致渲染进程多次中断，点击下方按钮重新加载游戏。"
                : "The graphics renderer was interrupted repeatedly under memory pressure. Tap Reload to restart.")
            .setCancelable(false)
            .setPositiveButton(zh ? "重新加载" : "Reload", (d, w) -> {
                d.dismiss();
                consecutiveRendererRecoveries = 0;
                if (!isFinishing() && !isDestroyed()) {
                    recreate();
                }
            })
            .create();
        unresponsiveDialog.show();
    }

    private void dismissUnresponsiveDialog() {
        if (unresponsiveDialog != null) {
            try {
                if (unresponsiveDialog.isShowing()) {
                    unresponsiveDialog.dismiss();
                }
            } catch (Throwable ignored) {
                // Ignore window-detached dialog errors
            }
            unresponsiveDialog = null;
        }
    }

    @Override
    public void onDestroy() {
        dismissUnresponsiveDialog();
        super.onDestroy();
    }

    @Override
    public void onActionModeStarted(ActionMode mode) {
        super.onActionModeStarted(mode);
        // Immediately dismiss any OS floating Copy / Translate / Search action bar over gameplay
        if (mode != null) {
            mode.finish();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applyImmersiveFullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    private void setupAntiAssistAndGestureGuards() {
        View decor = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            decor.setImportantForContentCapture(
                View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS
            );
        }
        // Exclude bottom-left and bottom-right thumb zones (<=200dp per edge) from OS back-swipe gestures
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            decor.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
                int w = r - l;
                int h = b - t;
                if (w <= 0 || h <= 0) return;
                float density = getResources().getDisplayMetrics().density;
                if (w == lastGestureW && h == lastGestureH && density == lastGestureDensity) return;
                lastGestureW = w;
                lastGestureH = h;
                lastGestureDensity = density;
                int edgeW = Math.round(72f * density);
                int maxZoneH = Math.min(h, Math.round(196f * density));
                int topY = Math.max(0, h - maxZoneH);
                Rect leftThumb = new Rect(0, topY, edgeW, h);
                Rect rightThumb = new Rect(Math.max(0, w - edgeW), topY, w, h);
                v.setSystemGestureExclusionRects(Arrays.asList(leftThumb, rightThumb));
            });
        }
    }

    private void applyImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.hide(WindowInsetsCompat.Type.systemBars());
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
        }
    }
}
