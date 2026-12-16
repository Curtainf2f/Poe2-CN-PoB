using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

class Launcher {
    [DllImport("user32.dll")]
    static extern uint GetClipboardSequenceNumber();
    static int WatchGear() {
        // No initial read. Only new, single CN item cards leave this process.
        var header = new Regex(@"^物品类别[ \t]*[:：].+\r?\n[ \t]*稀有度[ \t]*[:：].+\r?\n[^\r\n]+\r?\n(?:[^\r\n]+\r?\n)?-{4,}\s*($|\r?\n)");
        var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        // Tie lifetime to the server even if it crashes before sending a stop.
        var input = Console.OpenStandardInput();
        new Thread(() => { input.ReadByte(); Environment.Exit(0); }) { IsBackground = true }.Start();
        uint seen = GetClipboardSequenceNumber();
        string previous = null;
        int ticks = 0;
        output.WriteLine();
        while (true) {
            Thread.Sleep(250);
            // Keep the streaming connection alive when the clipboard is idle.
            if (++ticks % 20 == 0) output.WriteLine();
            uint current = GetClipboardSequenceNumber();
            if (current == seen) continue;
            string value;
            try { value = Clipboard.GetText().Trim(); }
            catch (ExternalException) { continue; }
            if (current != GetClipboardSequenceNumber()) continue;
            seen = current;
            if (value.Length > 32768 || value == previous || !header.IsMatch(value)
                || value.IndexOf("\n物品类别", StringComparison.Ordinal) >= 0) continue;
            previous = value;
            output.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(value)));
        }
    }
    int port = 18742;
    string Url { get { return "http://127.0.0.1:" + port + "/"; } }
    bool Ready() {
        var req = WebRequest.CreateHttp(Url+"health");
        req.Proxy = null;
        req.Timeout = 500;
        req.ReadWriteTimeout = 500;
        req.AllowAutoRedirect = false;
        try {
            using (var res = req.GetResponse())
            using (var reader = new StreamReader(res.GetResponseStream()))
                return res.ContentLength == 11 && reader.ReadToEnd() == "poe2-cn-pob";
        } catch (WebException) { return false; }
    }
    static readonly string LogPath = Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData), "Poe2CN", "launcher.log");
    static readonly object LogLock = new object();
    static void Log(string message) {
        lock (LogLock) {
            try {
                Directory.CreateDirectory(Path.GetDirectoryName(LogPath));
                if (File.Exists(LogPath) && new FileInfo(LogPath).Length > 1024*1024) {
                    File.Delete(LogPath+".old");
                    File.Move(LogPath, LogPath+".old");
                }
                File.AppendAllText(LogPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") +
                    message + Environment.NewLine, Encoding.UTF8);
            } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }

    [DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr icon);
    static Icon GearIcon() {
        using (var bitmap = new Bitmap(32,32))
        using (var g = Graphics.FromImage(bitmap)) {
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.FillEllipse(Brushes.MidnightBlue, 0,0,31,31);
            g.FillPolygon(Brushes.Gold, new Point[]{new Point(16,2), new Point(27,14),
                new Point(16,30), new Point(5,14)});
            g.FillPolygon(Brushes.DarkSlateBlue, new Point[]{new Point(16,8), new Point(22,14),
                new Point(16,23), new Point(10,14)});
            var handle = bitmap.GetHicon();
            try { return (Icon)Icon.FromHandle(handle).Clone(); }
            finally { DestroyIcon(handle); }
        }
    }
    readonly NotifyIcon tray = new NotifyIcon();
    readonly ContextMenuStrip menu = new ContextMenuStrip();
    Process server;

    void Status(string status, bool notify) {
        tray.Text = "装备解析器 · " + status;
        Log(status);
        if (notify) tray.ShowBalloonTip(3000, "装备解析器", status, ToolTipIcon.Info);
    }
    void Run(Action action) {
        try { action(); }
        catch (Exception ex) {
            Log(ex.ToString());
            MessageBox.Show(ex.Message, "装备解析器", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
    void StopServer() {
        if (server == null) return;
        if (!server.HasExited) {
            server.StandardInput.Close();
            if (!server.WaitForExit(2000)) {
                server.Kill();
                server.WaitForExit();
            }
        }
        Log("服务已停止 PID " + server.Id + "，退出码 " + server.ExitCode);
        server.Dispose();
        server = null;
        tray.Text = "装备解析器 · 服务已停止";
    }
    async Task StartServer(bool interactive) {
        if (server != null) {
            if (!server.HasExited) {
                if (await Task.Run((Func<bool>)Ready).ConfigureAwait(interactive)) return;
                throw new Exception("服务没有响应，请右键托盘图标重启服务。");
            }
            StopServer();
        }
        if (await Task.Run((Func<bool>)Ready).ConfigureAwait(interactive)) {
            Status("正在使用外部服务", false);
            return;
        }
        Status("服务启动中", false);
        var root = AppDomain.CurrentDomain.BaseDirectory;
        var runtime = Path.Combine(root, "runtime");
        bool portable = Directory.Exists(runtime);
        var directory = portable ? runtime : root;
        var node = Path.Combine(directory, "node.exe");
        if (!File.Exists(Path.Combine(directory, "server.mjs")) ||
            !File.Exists(Path.Combine(root, "装备解析器.html")) || (portable && !File.Exists(node)))
            throw new Exception("缺少运行文件，请完整解压 Windows 免安装包，保留 runtime 文件夹和装备解析器.html。");
        if (!portable && !File.Exists(node)) node = "node.exe";
        var args = "server.mjs --tray --port=" + port + (portable ? " --portable" : "");
        var child = new Process { StartInfo = new ProcessStartInfo(node, args) {
            WorkingDirectory = directory,
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        }};
        if (portable) {
            child.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
            child.StartInfo.EnvironmentVariables.Remove("NODE_PATH");
        }
        child.OutputDataReceived += (s,e) => { if (e.Data != null) Log(e.Data); };
        child.ErrorDataReceived += (s,e) => { if (e.Data != null) Log("[stderr] " + e.Data); };
        try {
            try { child.Start(); }
            catch (System.ComponentModel.Win32Exception ex) {
                if (ex.NativeErrorCode != 2) throw;
                throw new Exception("找不到 Node.js。请完整解压 Windows 免安装包。使用源码时请安装 Node.js 24 和项目依赖。", ex);
            }
            server = child;
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
            Log("启动服务 PID " + child.Id + "，运行环境 " + node);
            var elapsed = Stopwatch.StartNew();
            while (elapsed.ElapsedMilliseconds < 30000 && !child.HasExited) {
                if (await Task.Run((Func<bool>)Ready).ConfigureAwait(interactive) && !child.HasExited) {
                    Status("服务运行中", false);
                    return;
                }
                await Task.Delay(150).ConfigureAwait(interactive);
            }
            if (child.HasExited)
                throw new Exception("本机服务已退出，退出码 0x" + child.ExitCode.ToString("X8") + "。请查看日志。");
            throw new Exception(portable ? "服务启动失败，请检查解压是否完整、端口 18742 是否被占用，或查看托盘日志。"
                : "服务启动失败，请查看托盘日志，检查 Node.js 24、项目依赖和端口 18742。");
        } catch {
            if (server != null) StopServer(); else child.Dispose();
            Status("启动失败", false);
            throw;
        }
    }
    // 用和托盘相同的启动流程自检。测试端关闭管道时退出，不复用已运行的服务。
    static int CheckPackage(int testPort) {
        if (testPort < 1024 || testPort > 65535 || testPort == 18742) return 1;
        var check = new Launcher { port = testPort };
        try {
            check.StartServer(false).GetAwaiter().GetResult();
            if (check.server == null) return 1;
            using (var output = Console.OpenStandardOutput()) output.WriteByte(1);
            Console.OpenStandardInput().ReadByte();
            return 0;
        } finally { check.StopServer(); }
    }
    bool busy;
    readonly Form window = new Form { Text = "装备解析器", ClientSize = new Size(440, 152),
        StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog,
        MaximizeBox = false };
    readonly Label message = new Label { Left = 16, Top = 16, Width = 408, Height = 50 };
    readonly TextBox address = new TextBox { Left = 16, Top = 68, Width = 408, ReadOnly = true };
    readonly Button launch = new Button { Left = 220, Top = 108, Width = 100, Height = 28, Text = "打开网页" };
    readonly System.Windows.Forms.Timer hide = new System.Windows.Forms.Timer { Interval = 12000 };
    void ViewLog() { Process.Start("notepad.exe", "\"" + LogPath + "\""); }
    async void Open(bool show, bool restart) {
        if (show) { window.Show(); window.Activate(); }
        if (busy) return;
        busy = true;
        hide.Stop();
        launch.Enabled = false;
        address.Text = "";
        message.Text = "正在启动本机服务，请稍候…";
        bool ready = false;
        try {
            if (restart) {
                if (server == null && Ready())
                    throw new Exception("当前服务由其他程序启动，请先关闭外部服务，再重启。");
                StopServer();
            }
            await StartServer(true);
            ready = true;
            address.Text = Url;
            message.Text = "服务已启动。若浏览器没有打开，请复制下方地址到浏览器。\r\n关闭此窗口后，服务仍在系统托盘运行。";
            if (show) {
                Log("请求默认浏览器打开 " + Url);
                Process.Start(new ProcessStartInfo(Url) { UseShellExecute = true });
            } else if (restart) Status("服务已重启", true);
            hide.Start();
        } catch (Exception ex) {
            Log(ex.ToString());
            message.Text = ready ? "服务已启动，但无法打开默认浏览器。请复制下方地址到浏览器。"
                : "启动失败：" + ex.Message;
            window.Show();
            window.Activate();
        } finally {
            launch.Text = ready ? "打开网页" : "重新启动";
            launch.Enabled = true;
            busy = false;
        }
    }
    void MainLoop(EventWaitHandle open, bool show) {
        using (var icon = GearIcon())
        using (tray)
        using (menu)
        using (var timer = new System.Windows.Forms.Timer { Interval = 500 }) {
            var logs = new Button { Left = 16, Top = 108, Width = 90, Height = 28, Text = "查看日志" };
            var close = new Button { Left = 330, Top = 108, Width = 94, Height = 28, Text = "隐藏" };
            window.Icon = icon;
            window.Controls.AddRange(new Control[] { message, address, launch, logs, close });
            window.FormClosing += (s,e) => {
                if (e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; window.Hide(); }
            };
            hide.Tick += (s,e) => { hide.Stop(); window.Hide(); };
            address.MouseDown += (s,e) => hide.Stop();
            close.Click += (s,e) => window.Hide();
            logs.Click += (s,e) => Run(ViewLog);
            launch.Click += (s,e) => Open(true, false);
            menu.Items.Add("打开解析器", null, (s,e) => Open(true, false));
            menu.Items.Add("查看日志", null, (s,e) => Run(ViewLog));
            menu.Items.Add("重启服务", null, (s,e) => Open(false, true));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出程序", null, (s,e) => Application.ExitThread());
            tray.ContextMenuStrip = menu;
            tray.Icon = icon;
            tray.DoubleClick += (s,e) => Open(true, false);
            tray.Visible = true;
            timer.Tick += (s,e) => {
                if (!busy && server != null && server.HasExited) {
                    hide.Stop();
                    address.Text = "";
                    message.Text = "本机服务已退出，请查看日志或重新启动。";
                    launch.Text = "重新启动";
                    StopServer();
                    Status("服务已退出，请右键重启", true);
                }
                if (open.WaitOne(0)) Open(true, false);
            };
            try {
                Log("托盘启动");
                Open(show, false);
                timer.Start();
                Application.Run();
            } finally {
                tray.Visible = false;
                hide.Dispose();
                window.Dispose();
                StopServer();
                Log("托盘退出");
            }
        }
    }
    [STAThread]
    static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "--watch-gear") return WatchGear();
            if (args.Length == 2 && args[0] == "--check-port") return CheckPackage(int.Parse(args[1]));
            Log("进入启动器，PID " + Process.GetCurrentProcess().Id + "，目录 " + AppDomain.CurrentDomain.BaseDirectory);
            bool first;
            using (var open = new EventWaitHandle(false, EventResetMode.AutoReset,
                @"Local\Poe2CN.Gear.Open.18742", out first)) {
                if (first) {
                    Application.EnableVisualStyles();
                    new Launcher().MainLoop(open, args.Length == 0);
                }
                else if (args.Length == 0) {
                    Log("已通知现有托盘进程打开网页");
                    open.Set();
                }
            }
            return 0;
        } catch (Exception ex) {
            Log(ex.ToString());
            if (args.Length==0) MessageBox.Show(ex.Message,"装备解析器",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
