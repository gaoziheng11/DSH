using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

namespace PetWechat {
    // A flash is an attention request. It has no sender, message text, or unread count.
    sealed class SignalFilter {
        const int ShellFlash = 0x8006; // HSHELL_REDRAW | HSHELL_HIGHBIT
        const long QuietMs = 2400;
        long last = -QuietMs;

        public bool Accept(IntPtr code, IntPtr window, long now, Func<IntPtr, string> fileName) {
            if (code.ToInt64() != ShellFlash || window == IntPtr.Zero) return false;
            string name = fileName(window);
            if (!String.Equals(name, "Weixin.exe", StringComparison.OrdinalIgnoreCase) &&
                !String.Equals(name, "WeChat.exe", StringComparison.OrdinalIgnoreCase)) return false;
            // One attention request can flash repeatedly. Wait for a quiet gap
            // before treating another pulse as a distinct hint.
            bool fresh = now - last >= QuietMs;
            last = now;
            return fresh;
        }
    }

    // Register a hidden top-level window with the shell. No injection, screenshots,
    // interaction with WeChat or enumeration of user notifications.
    sealed class WeChatSignal : NativeWindow, IDisposable {
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")] static extern bool RegisterShellHookWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool DeregisterShellHookWindow(IntPtr window);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int msg, IntPtr wParam, IntPtr lParam);
        [DllImport("kernel32.dll")] static extern SafeProcessHandle OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(
            SafeProcessHandle process, int flags, StringBuilder path, ref int size);

        const int Stop = 0x8001; // WM_APP + 1
        readonly SignalFilter filter = new SignalFilter();
        readonly Stopwatch clock = Stopwatch.StartNew();
        readonly int shell = RegisterWindowMessage("SHELLHOOK");
        readonly int taskbarCreated = RegisterWindowMessage("TaskbarCreated");

        static string ProcessFileName(IntPtr window) {
            uint pid;
            if (GetWindowThreadProcessId(window, out pid) == 0 || pid == 0) return null;
            using (var process = OpenProcess(0x1000, false, pid)) { // PROCESS_QUERY_LIMITED_INFORMATION
                if (process.IsInvalid) return null;
                var path = new StringBuilder(1024);
                int size = path.Capacity;
                if (!QueryFullProcessImageName(process, 0, path, ref size)) return null;
                return Path.GetFileName(path.ToString());
            }
        }

        protected override void WndProc(ref Message message) {
            if (message.Msg == Stop || message.Msg == 0x0010 /* WM_CLOSE */) {
                Application.ExitThread();
            } else if (message.Msg == shell) {
                if (filter.Accept(message.WParam, message.LParam, clock.ElapsedMilliseconds, ProcessFileName))
                    Console.WriteLine("flash");
            } else if (message.Msg == taskbarCreated) {
                // Explorer restarted. A new shell needs a new registration.
                if (!RegisterShellHookWindow(Handle)) {
                    Console.WriteLine("unavailable");
                    Application.ExitThread();
                }
            } else base.WndProc(ref message);
        }

        internal static void WaitForClose(Stream input) {
            int value;
            do { value = input.ReadByte(); } while (value >= 0 && value != 10 && value != 13);
        }

        void Run() {
            if (shell == 0 || taskbarCreated == 0) throw new InvalidOperationException();
            CreateHandle(new CreateParams { ExStyle = 0x08000080 }); // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
            var window = Handle;
            if (!RegisterShellHookWindow(window)) throw new InvalidOperationException();
            // Node owns the stdin pipe. EOF also stops the helper if the host crashes.
            var closer = new Thread(() => {
                try { WaitForClose(Console.OpenStandardInput()); }
                catch (IOException) {}
                finally {
                    // If the hidden window was destroyed, don't leave an orphaned message pump.
                    if (!PostMessage(window, Stop, IntPtr.Zero, IntPtr.Zero)) Environment.Exit(0);
                }
            }) { IsBackground = true };
            closer.Start();
            Console.WriteLine("ready");
            Application.Run();
        }

        public void Dispose() {
            if (Handle == IntPtr.Zero) return;
            DeregisterShellHookWindow(Handle);
            DestroyHandle();
        }

        [STAThread]
        static void Main() {
            Console.OutputEncoding = new UTF8Encoding(false);
            try {
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                using (var listener = new WeChatSignal()) listener.Run();
            } catch {
                Console.WriteLine("unavailable");
            }
        }
    }
}
