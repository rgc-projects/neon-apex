using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NeonApexDesktop;

public sealed class MainForm : Form
{
    private const string VirtualHost = "app.neonapex.local";
    private readonly WebView2 _webView;
    private bool _isFullscreen;
    private FormWindowState _prevWindowState = FormWindowState.Normal;
    private Rectangle _prevBounds;

    [DllImport("dwmapi.dll", PreserveSig = true)]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    public MainForm()
    {
        Text = "NEON APEX";
        BackColor = Color.FromArgb(4, 7, 20);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(960, 540);
        KeyPreview = true;

        var wa = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1920, 1080);
        var initW = Math.Min(1440, (int)(wa.Width * 0.88));
        var initH = Math.Min(810, (int)(wa.Height * 0.88));
        ClientSize = new Size(Math.Max(960, initW), Math.Max(540, initH));

        try
        {
            var exeIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            if (exeIcon != null) Icon = exeIcon;
        }
        catch { }

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(4, 7, 20),
        };
        Controls.Add(_webView);

        Load += OnFormLoad;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        // Enable Windows 10/11 dark title bar cleanly
        try
        {
            int dark = 1;
            DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
        }
        catch { }
    }

    private async void OnFormLoad(object? sender, EventArgs e)
    {
        try
        {
            var baseDir = AppContext.BaseDirectory;
            var wwwDir = Path.Combine(baseDir, "www");
            if (!Directory.Exists(wwwDir))
            {
                MessageBox.Show(
                    "未找到游戏资源目录（www），请重新解压或验证游戏文件完整性。",
                    "NEON APEX",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
                return;
            }

            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "NeonApex",
                "WebView2Data"
            );
            Directory.CreateDirectory(userDataDir);

            var envOptions = new CoreWebView2EnvironmentOptions
            {
                AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required --disable-features=msEdgeMouseGestureDefaultEnabled",
            };

            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir, envOptions);
            await _webView.EnsureCoreWebView2Async(env);

            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = true;

            core.SetVirtualHostNameToFolderMapping(
                VirtualHost,
                wwwDir,
                CoreWebView2HostResourceAccessKind.Allow
            );

            // Handle F11 / Alt+Enter fullscreen toggle natively inside WebView2
            core.ContainsFullScreenElementChanged += (_, _) =>
            {
                SetFullscreen(core.ContainsFullScreenElement);
            };

            // Open external HTTPS links (e.g. Privacy Policy) in user's default browser
            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                OpenExternalUrl(args.Uri);
            };

            core.NavigationStarting += (_, args) =>
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                    !uri.Host.Equals(VirtualHost, StringComparison.OrdinalIgnoreCase) &&
                    (uri.Scheme == "https" || uri.Scheme == "http" || uri.Scheme == "mailto"))
                {
                    args.Cancel = true;
                    OpenExternalUrl(args.Uri);
                }
            };

            // Receive messages from web app (e.g. privacy consent decline -> exit app)
            core.WebMessageReceived += (_, args) =>
            {
                var msg = args.TryGetWebMessageAsString();
                if (string.Equals(msg, "exit", StringComparison.OrdinalIgnoreCase))
                {
                    BeginInvoke(Close);
                }
                else if (string.Equals(msg, "toggle-fullscreen", StringComparison.OrdinalIgnoreCase))
                {
                    BeginInvoke(() => SetFullscreen(!_isFullscreen));
                }
            };

            _webView.KeyDown += (_, args) =>
            {
                if (args.KeyCode == Keys.F11 || (args.Alt && args.KeyCode == Keys.Enter))
                {
                    SetFullscreen(!_isFullscreen);
                    args.Handled = true;
                }
            };

            core.Navigate($"https://{VirtualHost}/index.html");
        }
        catch (WebView2RuntimeNotFoundException)
        {
            var res = MessageBox.Show(
                "运行《NEON APEX》需要 Microsoft Edge WebView2 运行时组件（Windows 10/11 通常已内置）。\n\n是否立即打开微软官方下载页面安装？",
                "NEON APEX - 缺少运行组件",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning
            );
            if (res == DialogResult.Yes)
            {
                OpenExternalUrl("https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/");
            }
            Close();
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"启动游戏渲染窗口失败：\n{ex.Message}",
                "NEON APEX",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            Close();
        }
    }

    private void SetFullscreen(bool enable)
    {
        if (_isFullscreen == enable) return;
        _isFullscreen = enable;

        if (enable)
        {
            _prevWindowState = WindowState;
            _prevBounds = Bounds;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Normal;
            Bounds = Screen.FromControl(this).Bounds;
            TopMost = false;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = _prevBounds;
            WindowState = _prevWindowState;
        }
    }

    private static void OpenExternalUrl(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch { }
    }
}
