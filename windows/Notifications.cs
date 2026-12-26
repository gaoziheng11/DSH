using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Foundation;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

namespace PetNotifications {
    sealed class Notifications {
        public sealed class Request {
            public string action { get; set; }
            public long since { get; set; }
        }

        public sealed class Row {
            public string id { get; set; }
            public long at { get; set; }
            public string from { get; set; }
            public string text { get; set; }
        }

        static readonly HashSet<string> KnownIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "Tencent.WeChat", "Tencent.WeChatPC", "Tencent.Weixin", "WeChat", "Weixin"
        };
        static readonly HashSet<string> KnownNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "微信", "WeChat", "Weixin"
        };

        internal static bool IsWeChat(string id, string name) {
            id = (id ?? "").Trim();
            // A display name alone must never override a different app's identity.
            if (id.Length == 0) return KnownNames.Contains((name ?? "").Trim());
            return KnownIds.Contains(id)
                || Regex.IsMatch(id, @"^[a-z]:\\(?:[^\\]+\\)*Tencent\\(WeChat|Weixin)\\\1\.exe$",
                    RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        }

        static string Clean(string line, int limit) {
            string value = Regex.Replace(line ?? "", @"[\p{Cc}\p{Cf}\u2028\u2029]+", " ").Trim();
            // A shortened sender or message could otherwise match another chat.
            return value.Length <= limit ? value : "";
        }

        // Access to the toast visual is lazy. The listener enumerates all sources, but
        // notification content is only read for a personal WeChat source.
        internal static Row Preview(string appId, string name, uint id, long at, Func<string[]> getText) {
            if (!IsWeChat(appId, name)) return null;
            var row = new Row {
                id = id.ToString(CultureInfo.InvariantCulture) + "-" + at.ToString(CultureInfo.InvariantCulture),
                at = at, from = "微信", text = ""
            };
            string[] fields;
            try { fields = getText(); } catch { return row; }
            if (fields == null || fields.Length < 2 || fields.Length > 4) return row;
            var title = Clean(fields[0], 100);
            var body = Clean(String.Join(" ", fields.Skip(1)), 2000);
            if (title.Length > 0 && !KnownNames.Contains(title) && !Hidden(title)) row.from = title;
            if (!Hidden(body)) row.text = body;
            return row;
        }

        static bool Hidden(string value) {
            return Regex.IsMatch(value, @"^(?:你|您)?(?:有|收到|收到了|有了)?\s*(?:[0-9]+|一|多)?\s*(?:条|个)?\s*(?:微信)?新消息[。.!！]?$|^(?:\d+ )?new messages?$",
                RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        }

        // Use IAsyncOperation directly with the in-box split WinMDs. The .NET
        // Framework AsTask extension requires the separate SDK's Windows.winmd.
        static T WaitFor<T>(IAsyncOperation<T> operation, int timeoutMs) {
            var timer = System.Diagnostics.Stopwatch.StartNew();
            try {
                while (operation.Status == AsyncStatus.Started) {
                    if (timer.ElapsedMilliseconds > timeoutMs) {
                        operation.Cancel();
                        throw new TimeoutException();
                    }
                    Thread.Sleep(15);
                }
                return operation.GetResults();
            } finally {
                if (operation.Status != AsyncStatus.Started) operation.Close();
            }
        }

        static IEnumerable<Row> ReadToasts(UserNotificationListener listener, long since) {
            var items = WaitFor(listener.GetNotificationsAsync(NotificationKinds.Toast), 5000);
            var rows = new List<Row>();
            foreach (var item in items) {
                try {
                    long at = item.CreationTime.ToUnixTimeMilliseconds();
                    if (at <= since) continue;
                    var app = item.AppInfo;
                    if (app == null) continue;
                    var id = app.AppUserModelId;
                    string name = String.IsNullOrWhiteSpace(id) ? app.DisplayInfo.DisplayName : null;
                    if (!IsWeChat(id, name)) continue;
                    var row = Preview(id, name, item.Id, at, () => {
                        var binding = item.Notification.Visual.GetBinding(KnownNotificationBindings.ToastGeneric);
                        // Read one extra field to detect overlong toasts instead of
                        // passing an incomplete message to conversation matching.
                        return binding == null ? null : binding.GetTextElements().Select(t => t.Text).Take(5).ToArray();
                    });
                    if (row != null) rows.Add(row);
                } catch {
                    // A removed toast or a source without usable app metadata is skipped.
                }
            }
            return rows.OrderByDescending(r => r.at).ThenByDescending(r => r.id).Take(20).ToArray();
        }

        internal static object Run(string action, Func<string> status, Func<string> authorize, Func<IEnumerable<Row>> scan) {
            if (action != "status" && action != "scan" && action != "authorize")
                return new { access = "unavailable", error = "无效的通知操作。" };
            var access = action == "authorize" ? authorize() : status();
            if (access == "allowed") {
                if (action == "scan") return new { access, rows = scan() };
                return new { access };
            }
            if (access == "unspecified")
                return new { access, error = "请先授权读取 Windows 通知。" };
            if (access == "denied")
                return new { access, error = "Windows 未允许访问通知。请检查系统隐私设置中的通知访问权限。" };
            return new { access = "unavailable", error = "Windows 通知监听不可用，请改用微信窗口模式。" };
        }

        static object Live(string action, long since) {
            return Run(action, () => UserNotificationListener.Current.GetAccessStatus().ToString().ToLowerInvariant(),
                () => WaitFor(UserNotificationListener.Current.RequestAccessAsync(), 60000).ToString().ToLowerInvariant(),
                () => ReadToasts(UserNotificationListener.Current, since));
        }

        [STAThread]
        public static void Main() {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            var json = new JavaScriptSerializer { MaxJsonLength = 524288 };
            try {
                var request = json.Deserialize<Request>(Console.In.ReadToEnd());
                Console.WriteLine(json.Serialize(Live(request == null ? "" : request.action, request == null ? 0 : request.since)));
            } catch (Exception ex) {
                // Never echo exception messages or toast data on an access error.
                string error = "当前 Windows 无法读取通知。请检查通知访问权限，或改用微信窗口模式。";
                if (ex.HResult == unchecked((int)0x80073D54) || ex.HResult == unchecked((int)0x80073D55))
                    error = "系统要求应用包身份，当前未打包的通知助手不可用，请改用微信窗口模式。";
                if (ex.HResult == unchecked((int)0x80070005))
                    error = "系统拒绝读取通知。请检查通知访问权限，或改用微信窗口模式。";
                Console.WriteLine(json.Serialize(new { access = "unavailable", error }));
            }
        }
    }
}
