using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

namespace DshPet {
    // A private UTF-8 pipe to the plugin is the only command channel.
    static class PetHost {
        [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

        internal static bool OpenDsh() {
            int session;
            using (var self = Process.GetCurrentProcess()) session = self.SessionId;
            foreach (var p in Process.GetProcessesByName("DeepSeek Harness")) {
                using (p) {
                    try {
                        var hwnd = p.MainWindowHandle;
                        if (p.SessionId != session || hwnd == IntPtr.Zero) continue;
                        if (IsIconic(hwnd)) ShowWindowAsync(hwnd, 9);
                        return SetForegroundWindow(hwnd);
                    } catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
            return false;
        }

        static Dictionary<string,object> Read(StreamReader pipe, JavaScriptSerializer json) {
            var line = pipe.ReadLine();
            if (line == null || line.Length > 131072) return null;
            return json.Deserialize<Dictionary<string,object>>(line);
        }

        [STAThread]
        static int Main() {
            try {
                var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                var utf8 = new UTF8Encoding(false);
                var input = new StreamReader(Console.OpenStandardInput(), utf8);
                var output = new StreamWriter(Console.OpenStandardOutput(), utf8) { AutoFlush = true };
                var writer = new JavaScriptSerializer();
                var reader = new JavaScriptSerializer { MaxJsonLength = 131072 };
                var first = Read(input, reader);
                if (first == null || !first.ContainsKey("type") || (string)first["type"] != "state") return 2;
                Action<object> send = data => {
                    try { output.WriteLine(writer.Serialize(data)); }
                    catch (IOException) { app.Shutdown(); }
                };
                object identity;
                if (!first.TryGetValue("petId", out identity)) return 2;
                var pet = new PetWindow((string)identity, send);
                app.MainWindow = pet;
                pet.Receive(first);
                pet.Loaded += delegate { send(new { type = "ready" }); };
                var loop = new Thread(new ThreadStart(delegate {
                    try {
                        while (true) {
                            var data = Read(input, reader);
                            if (data == null || app.Dispatcher.HasShutdownStarted) break;
                            app.Dispatcher.Invoke(new Action(() => pet.Receive(data)));
                        }
                    } catch (Exception) { /* Abort when the parent pipe closes or is malformed. */ }
                    finally {
                        if (!app.Dispatcher.HasShutdownStarted) app.Dispatcher.BeginInvoke(new Action(() => app.Shutdown()));
                    }
                }));
                loop.IsBackground = true;
                loop.Start();
                return app.Run(pet);
            } catch (Exception) { return 1; }
        }
    }
}
