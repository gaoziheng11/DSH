using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

namespace PetWechat {
    // No desktop capture or system-wide input. Every operation is addressed to one Weixin window.
    sealed class WeChatWindow : IWindow {
        [StructLayout(LayoutKind.Sequential)] struct SizeRect { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int processId);
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out SizeRect r);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
        [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg,
            IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

        readonly int pid, width, height;
        readonly double scale;
        readonly IntPtr handle;
        public string Key { get; private set; }
        public string Version { get; private set; }
        public AutomationElement Root { get; private set; }
        public IControls Controls { get { return Root == null ? null : new Accessible(this); } }

        [MTAThread]
        static void Main() { Bridge.ProcessRequest(Locate); }

        WeChatWindow(Process process, AutomationElement root) {
            pid = process.Id;
            handle = process.MainWindowHandle;
            Root = root;
            Version = process.MainModule.FileVersionInfo.FileVersion;
            Key = pid + "-" + process.StartTime.ToUniversalTime().Ticks + "-" + handle.ToInt64();
            SizeRect r;
            if (!GetClientRect(handle, out r) || r.Right < 480 || r.Bottom < 320 || r.Right > 10000 || r.Bottom > 8000)
                throw new ChannelException("请登录微信并展开主聊天窗口。");
            width = r.Right; height = r.Bottom;
            scale = Math.Max(1, GetDpiForWindow(handle) / 96.0);
            Validate();
        }
        public static WeChatWindow Locate() {
            SetThreadDpiAwarenessContext(new IntPtr(-4));
            var matches = new List<WeChatWindow>();
            var processes = Process.GetProcessesByName("Weixin");
            if (!processes.Any()) throw new ChannelException("请打开 Windows 微信 4.x 并登录。");
            foreach (var process in processes) using (process) {
                IntPtr h = process.MainWindowHandle;
                if (h == IntPtr.Zero || !IsWindowVisible(h)) continue;
                if (IsIconic(h)) throw new ChannelException("请还原微信主窗口。窗口可以被其他程序盖住。");
                var cls = new StringBuilder(256);
                GetClassName(h,cls,cls.Capacity);
                if (!Regex.IsMatch(cls.ToString(), @"^Qt\d+QWindowIcon$")) continue;
                AutomationElement root = null;
                bool main = false;
                try {
                    root = AutomationElement.FromHandle(h);
                    main = root != null && root.Current.ClassName == "mmui::MainWindow";
                } catch (ElementNotAvailableException) { root = null; }
                  catch (COMException) { root = null; }
                if (!main &&
                    !Regex.IsMatch(process.MainWindowTitle, @"^(微信|WeChat|Weixin)(\s*\(\d+\))?$")) continue;
                matches.Add(new WeChatWindow(process,root));
            }
            if (matches.Count != 1) throw new ChannelException("请显示一个已登录的微信主聊天窗口，勿收起到托盘。");
            return matches[0];
        }

        public void Validate() {
            int owner;
            SizeRect r;
            if (GetWindowThreadProcessId(handle,out owner) == 0 || owner != pid || !IsWindowVisible(handle)
                || !IsWindowEnabled(handle) || IsIconic(handle) || !GetClientRect(handle,out r)
                || r.Right != width || r.Bottom != height || Math.Max(1,GetDpiForWindow(handle)/96.0) != scale)
                throw new ChannelException("微信窗口已关闭、缩放或被对话框占用。");
        }

        public Screen Capture() {
            Validate();
            var bitmap = new Bitmap(width,height, PixelFormat.Format32bppRgb);
            try {
                using (var g = Graphics.FromImage(bitmap)) {
                    var dc = g.GetHdc();
                    try {
                        if (!PrintWindow(handle, dc, 3)) throw new ChannelException("微信窗口暂时不可读，请保持聊天页展开。");
                    } finally { g.ReleaseHdc(dc); }
                }
                Validate();
                return new Screen(bitmap,scale);
            } catch { bitmap.Dispose(); throw; }
        }

        void Message(uint type, int value, int point) {
            IntPtr result;
            if (SendMessageTimeout(handle,type,new IntPtr(value),new IntPtr(point),0x22,800,out result) == IntPtr.Zero)
                throw new ChannelException("微信没有响应，请在微信中核对。");
        }
        public void Click(Point point) {
            Validate();
            if (point.X < 0 || point.X >= width || point.Y < 0 || point.Y >= height) throw new ChannelException("目标不在微信窗口内。");
            int pos = (point.Y << 16) | point.X;
            Message(0x201,1,pos);
            Message(0x202,0,pos);
        }
        public void EnterText(string text) {
            Validate();
            foreach (char c in text) Message(0x102,c,0x00000001);
        }
        public void Wait(int ms) { Thread.Sleep(ms); }
    }

    // Use the accessible controls whenever WeChat provides a real conversation list.
    sealed class Accessible : IControls {
        readonly WeChatWindow window;
        public bool Attempted { get; private set; }
        public bool Typed { get; private set; }
        public Accessible(WeChatWindow window) { this.window = window; }

        AutomationElement[] Find(AutomationProperty property, object value) {
            return window.Root.FindAll(TreeScope.Descendants,new PropertyCondition(property,value))
                .Cast<AutomationElement>().Where(e => !e.Current.IsOffscreen).ToArray();
        }
        AutomationElement[] Cells() {
            return Find(AutomationElement.ClassNameProperty,"mmui::ChatSessionCell")
                .Where(e => e.Current.AutomationId.StartsWith("session_item_", StringComparison.Ordinal)).ToArray();
        }
        public List<Row> ReadUnread() {
            try { return ReadCells(); }
            catch (ElementNotAvailableException) { return null; }
            catch (InvalidOperationException) { return null; }
            catch (COMException) { return null; }
        }
        List<Row> ReadCells() {
            var cells = Cells();
            if (cells.Length == 0) return null;
            var rows = new List<Row>();
            bool readable = false;
            foreach (var cell in cells) {
                string name = cell.Current.AutomationId.Substring("session_item_".Length);
                string label = cell.Current.Name;
                if (name.Length == 0 || name.Length > 100 || label.Length > 4000 || !label.StartsWith(name, StringComparison.Ordinal)) continue;
                var status = label.Substring(name.Length).TrimStart();
                if (status.Length > 0) readable = true;
                if (Regex.IsMatch(status, @"^(已置顶\s*)?\d+\+?\s*条未读\s+\S"))
                    rows.Add(new Row { channel="uia", window=window.Key, from=name, label=label });
            }
            return readable ? rows.Take(20).ToList() : null;
        }

        bool Matches(string name) {
            var titles = Find(AutomationElement.ControlTypeProperty, ControlType.Text)
                .Where(e => e.Current.AutomationId.EndsWith("current_chat_name_label",StringComparison.Ordinal)).ToArray();
            return titles.Length == 1 && titles[0].Current.Name == name;
        }
        public void Reply(Row row, string content) {
            var matches = Cells().Where(cell => cell.Current.AutomationId == "session_item_" + row.from).ToArray();
            if (row.window != window.Key || matches.Length != 1 || matches[0].Current.Name != row.label)
                throw new ChannelException("微信账号、会话或未读消息已变化，请重新核对。");
            window.Validate();
            object pattern;
            if (matches[0].TryGetCurrentPattern(SelectionItemPattern.Pattern,out pattern))
                ((SelectionItemPattern)pattern).Select();
            else if (matches[0].TryGetCurrentPattern(InvokePattern.Pattern,out pattern))
                ((InvokePattern)pattern).Invoke();
            else throw new ChannelException("微信不支持定位此会话。请保持窗口展开。");
            window.Wait(380);
            var edits = Find(AutomationElement.ClassNameProperty,"mmui::ChatInputField");
            var buttons = Find(AutomationElement.ControlTypeProperty,ControlType.Button)
                .Where(b => Regex.IsMatch(b.Current.Name,@"^(发送(\(S\))?|Send|傳送)$",RegexOptions.IgnoreCase)).ToArray();
            object button;
            if (!Matches(row.from) || edits.Length != 1 || buttons.Length != 1 ||
                !edits[0].TryGetCurrentPattern(ValuePattern.Pattern,out pattern) ||
                !buttons[0].TryGetCurrentPattern(InvokePattern.Pattern,out button))
                throw new ChannelException("无法核对微信收件人、输入区或发送按钮。");
            var input = (ValuePattern)pattern;
            if (input.Current.IsReadOnly || input.Current.Value.Length != 0) throw new ChannelException("未覆盖微信中已有的输入内容。");
            Typed = true;
            input.SetValue(content);
            window.Wait(160);
            window.Validate();
            if (!Matches(row.from) || input.Current.Value != content || !buttons[0].Current.IsEnabled)
                throw new ChannelException("发送前校验未通过。");
            Attempted = true;
            ((InvokePattern)button).Invoke();
            window.Wait(480);
            if (!Matches(row.from) || input.Current.Value.Length > 0) throw new ChannelException("无法确认提交结果。");
        }
    }
}
