using System;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace PetWechat {
    interface IWeChatWindow : IWindow {
        bool Minimized { get; }
        void ValidateRead(bool background);
    }

    static class WeChatProfile {
        public static bool IsQt(string name) { return Regex.IsMatch(name, @"^Qt\d+QWindowIcon$"); }

        // Hidden Qt helpers may share the app's title. Only trust an accessible main window
        // or the exact process, start time and handle from a previous successful scan.
        public static bool IsMain(string uiaClass, string title, bool visibleMain, bool knownWindow) {
            if (uiaClass.StartsWith("mmui::",StringComparison.Ordinal)) return uiaClass == "mmui::MainWindow";
            return (visibleMain || knownWindow) && Regex.IsMatch(title, @"^(微信|WeChat|Weixin)(\s*\(\d+\))?$");
        }

        // In recent clients the unread badge occupies its own line. A bracketed
        // count on the same line as a preview may just be part of a muted chat.
        public static bool HasUnreadPreview(string status) {
            return Regex.IsMatch(status, @"^(?:已置顶\s*)?(?:[1-9]\d*\+?\s*条未读\s+|\[[1-9]\d*\+?条\][ \t]*\r?\n\s*)\S");
        }
        public static bool BadgeOnly(string status) {
            return Regex.IsMatch(status, @"^(?:已置顶\s*)?(?:[1-9]\d*\+?\s*条未读|\[[1-9]\d*\+?条\])\s*$");
        }
    }

    sealed class Bridge {
        public sealed class Request {
            public string action { get; set; }
            public Row target { get; set; }
            public string text { get; set; }
            public string window { get; set; }
            public bool background { get; set; }
            public bool minimized { get; set; }
        }

        internal static object Run(Request request, Func<bool,IWeChatWindow> locate, Func<string,bool,IWeChatWindow> restore) {
            if (request == null || (request.action != "scan" && request.action != "send" && request.action != "restore"))
                throw new ChannelException("无效的微信操作。");
            bool open = request.action == "restore";
            if (request.action != "send" && (request.text != null || request.target != null))
                throw new ChannelException("读取微信时不能同时发送消息。");
            if (!open && request.background) throw new ChannelException("请单独请求将微信放到后台。");
            if (request.minimized && request.action != "scan") throw new ChannelException("最小化时仅可读取微信预览。");
            var window = open ? restore(request.window, request.background) : locate(request.minimized);
            if (window.Minimized && !request.minimized) throw new ChannelException("请还原微信主窗口。");
            if (request.window != null && request.window != window.Key)
                throw new ChannelException("微信主窗口已变化，请重新连接。");
            var accessible = window.Controls;
            var visual = new Conversation(window);
            if (request.action != "send") {
                var rows = accessible == null ? null : accessible.ReadUnread();
                string mode = "uia";
                if (rows == null) {
                    if (window.Minimized) throw new ChannelException("微信最小化时无法读取会话预览，请还原微信主窗口。");
                    mode = "ocr";
                    using (var frame = window.Capture()) rows = visual.ReadUnread(frame);
                }
                window.ValidateRead(request.background);
                if (window.Minimized)
                    return new { rows, mode, version = window.Version, window = window.Key, missed = visual.Missed, minimized = true };
                if (request.background)
                    return new { rows, mode, version = window.Version, window = window.Key, missed = visual.Missed, background = true };
                return new { rows, mode, version = window.Version, window = window.Key, missed = visual.Missed };
            }
            if (request.target == null || String.IsNullOrWhiteSpace(request.text) || request.text.Length > 2000)
                throw new ChannelException("缺少收件人或草稿。");
            try {
                if (request.target.channel == "uia") {
                    if (accessible == null) throw new ChannelException("微信无障碍控件已变化，请重新选择会话。");
                    accessible.Reply(request.target,request.text);
                }
                else visual.Reply(request.target,request.text);
                return new { submitted = true };
            } catch (Exception e) {
                if ((accessible != null && accessible.Attempted) || visual.Attempted)
                    return new { attempted = true, error = "已尝试提交，请在微信中查看，勿重复发送。" };
                string reason = e is ChannelException ? e.Message : "无法核对微信界面。";
                if ((accessible != null && accessible.Typed) || visual.Typed) reason += "请检查微信输入区，可能留有草稿。";
                return new { attempted = false, error = reason };
            }
        }

        public static void ProcessRequest(Func<bool,IWeChatWindow> locate, Func<string,bool,IWeChatWindow> restore) {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            var json = new JavaScriptSerializer { MaxJsonLength = 524288 };
            try {
                Console.WriteLine(json.Serialize(Run(json.Deserialize<Request>(Console.In.ReadToEnd()),locate,restore)));
            } catch (ChannelException e) {
                Console.WriteLine(json.Serialize(new { error = e.Message, attempted = false }));
            } catch {
                Console.WriteLine(json.Serialize(new { error = "微信界面暂不可用，请检查登录、窗口大小与系统权限。", attempted = false }));
            }
        }
    }
}
