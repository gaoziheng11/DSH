using System;
using System.Text;
using System.Web.Script.Serialization;

namespace PetWechat {
    sealed class Bridge {
        public sealed class Request {
            public string action { get; set; }
            public Row target { get; set; }
            public string text { get; set; }
        }

        static object Run(Request request, Func<IWindow> locate) {
            if (request == null || (request.action != "scan" && request.action != "send"))
                throw new ChannelException("无效的微信操作。");
            var window = locate();
            var accessible = window.Controls;
            var visual = new Conversation(window);
            if (request.action == "scan") {
                var rows = accessible == null ? null : accessible.ReadUnread();
                string mode = "uia";
                if (rows == null) {
                    mode = "ocr";
                    using (var frame = window.Capture()) rows = visual.ReadUnread(frame);
                }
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

        public static void ProcessRequest(Func<IWindow> locate) {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            var json = new JavaScriptSerializer { MaxJsonLength = 524288 };
            try {
                Console.WriteLine(json.Serialize(Run(json.Deserialize<Request>(Console.In.ReadToEnd()),locate)));
            } catch (ChannelException e) {
                Console.WriteLine(json.Serialize(new { error = e.Message, attempted = false }));
            } catch {
                Console.WriteLine(json.Serialize(new { error = "微信界面暂不可用，请检查登录、窗口大小与系统权限。", attempted = false }));
            }
        }
    }
}
