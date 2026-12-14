using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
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
    const string Url = "http://127.0.0.1:18742/";
    static bool Ready() {
        var req = WebRequest.Create(Url+"health");
        req.Proxy = null;
        req.Timeout = 500;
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
    void StartServer() {
        if (server != null) {
            if (!server.HasExited) {
                if (Ready()) return;
                throw new Exception("服务没有响应，请右键托盘图标重启服务。");
            }
            StopServer();
        }
        if (Ready()) {
            Status("正在使用外部服务", false);
            return;
        }
        Status("服务启动中", false);
        var node = Environment.ExpandEnvironmentVariables(@"%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe");
        if (!File.Exists(node)) node = "node.exe";
        var child = new Process { StartInfo = new ProcessStartInfo(node, "server.mjs --tray") {
            WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory,
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        }};
        child.OutputDataReceived += (s,e) => { if (e.Data != null) Log(e.Data); };
        child.ErrorDataReceived += (s,e) => { if (e.Data != null) Log("[stderr] " + e.Data); };
        try {
            child.Start();
            server = child;
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
            Log("启动服务 PID " + child.Id);
            for (int i=0; i<80 && !child.HasExited; i++) {
                if (Ready() && !child.HasExited) {
                    Status("服务运行中", false);
                    return;
                }
                Thread.Sleep(100);
            }
            throw new Exception("服务启动失败，请查看托盘日志，检查 Node.js 24 或端口 18742。");
        } catch {
            if (server != null) StopServer(); else child.Dispose();
            Status("启动失败", false);
            throw;
        }
    }
    void Open() {
        StartServer();
        Process.Start(Url);
    }
    void Restart() {
        if (server == null && Ready())
            throw new Exception("当前服务由其他程序启动，请先关闭外部服务，再重启。");
        StopServer();
        StartServer();
        if (server != null) Status("服务已重启", true);
    }
    void MainLoop(EventWaitHandle open, bool show) {
        using (var icon = GearIcon())
        using (tray)
        using (menu)
        using (var timer = new System.Windows.Forms.Timer { Interval = 500 }) {
            menu.Items.Add("打开解析器", null, (s,e) => Run(Open));
            menu.Items.Add("查看日志", null, (s,e) => Run(() => Process.Start("notepad.exe", "\"" + LogPath + "\"")));
            menu.Items.Add("重启服务", null, (s,e) => Run(Restart));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出程序", null, (s,e) => Application.ExitThread());
            tray.ContextMenuStrip = menu;
            tray.Icon = icon;
            tray.DoubleClick += (s,e) => Run(Open);
            tray.Visible = true;
            timer.Tick += (s,e) => {
                if (server != null && server.HasExited) {
                    StopServer();
                    Status("服务已退出，请右键重启", true);
                }
                if (open.WaitOne(0)) Run(Open);
            };
            try {
                Log("托盘启动");
                if (show) Run(Open); else Run(StartServer);
                timer.Start();
                Application.Run();
            } finally {
                tray.Visible = false;
                StopServer();
                Log("托盘退出");
            }
        }
    }
    [STAThread]
    static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "--watch-gear") return WatchGear();
            bool first;
            using (var open = new EventWaitHandle(false, EventResetMode.AutoReset,
                @"Local\Poe2CN.Gear.Open.18742", out first)) {
                if (first) {
                    Application.EnableVisualStyles();
                    new Launcher().MainLoop(open, args.Length == 0);
                }
                else if (args.Length == 0) open.Set();
            }
            return 0;
        } catch (Exception ex) {
            Log(ex.ToString());
            if (args.Length==0) MessageBox.Show(ex.Message,"装备解析器",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
