// Offline tests. The only sources of authorization state and notification text
// here are local delegates. No real notification listener is instantiated.
using System;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace PetNotifications {
    static class NotificationFixtures {
        static void Check(bool ok, string reason) {
            if (!ok) throw new Exception(reason);
        }

        static void CheckAction(string action, string permission, string expected, string expectedCalls) {
            var calls = "";
            var result = Notifications.Run(action,
                () => { calls += "status "; return permission; },
                () => { calls += "authorize "; return permission; },
                () => { calls += "scan "; return new[] { new Notifications.Row { from = "测试", text = "样本" } }; });
            Check(calls.Trim() == expectedCalls, "wrong API calls for " + action + " / " + permission);
            var json = new JavaScriptSerializer();
            var values = json.Deserialize<Dictionary<string, object>>(json.Serialize(result));
            Check((string)values["access"] == expected, "wrong access status");
            Check(values.ContainsKey("rows") == (expectedCalls == "status scan"), "unexpected rows");
            Check(values.ContainsKey("error") == (expected != "allowed"), "wrong access error");
        }

        static Notifications.Row WeChat(params string[] lines) {
            return Notifications.Preview(@"D:\Program Files\Tencent\Weixin\Weixin.exe", null,
                25, 1700000000123L, () => lines);
        }

        static void Ignore(string id, string name) {
            bool read = false;
            var result = Notifications.Preview(id, name, 1, 1, () => { read = true; return null; });
            Check(!read && result == null, "unrelated source " + id + " / " + name);
        }

        public static void Main() {
            CheckAction("unknown", "allowed", "unavailable", "");
            CheckAction("scan", "denied", "denied", "status");
            CheckAction("scan", "unspecified", "unspecified", "status");
            CheckAction("scan", "unsupported", "unavailable", "status");
            CheckAction("scan", "allowed", "allowed", "status scan");
            CheckAction("status", "allowed", "allowed", "status");
            CheckAction("authorize", "allowed", "allowed", "authorize");
            CheckAction("authorize", "denied", "denied", "authorize");

            Ignore("Tencent.WeCom", "企业微信");
            Ignore("Mozilla.Firefox", "微信");
            Ignore("Tencent.WeChat.Other", "WeChat");
            Ignore(@"C:\Tools\Tencent\Weixin\Weixin.exe.fake", null);
            Ignore(@"C:\Program Files\Tencent\WeCom\WeCom.exe", "WeCom");
            Ignore(null, "微信助手");
            Ignore("", null);
            Check(Notifications.IsWeChat(null, " 微信 "), "app display name");
            Check(Notifications.IsWeChat("tencent.wechatpc", null), "legacy app id");
            Check(Notifications.IsWeChat(@"C:\Tencent\WeChat\WeChat.exe", null), "legacy path");

            var normal = WeChat(" 小明 ", "明天\r\n见！", "🤝");
            Check(normal.id == "25-1700000000123" && normal.at == 1700000000123L, "stable identity");
            Check(normal.from == "小明" && normal.text == "明天 见！ 🤝", "preview");
            var hidden = WeChat("微信", "你收到了一条新消息。");
            Check(hidden.from == "微信" && hidden.text == "", "private preview");
            Check(WeChat("小明", "2 new messages").text == "", "hidden English preview");
            Check(WeChat("你有一条新消息").text == "", "title-only toast");
            Check(WeChat("小\u200B明", "\u202E测试").from == "小 明", "zero-width controls");
            Check(WeChat("小明", new string('A', 1999) + "🤝").text == "", "overlong preview");
            Check(WeChat("小明", new string('A', 2000)).text.Length == 2000, "exact preview limit");
            Check(WeChat(new string('A', 120), "ok").from == "微信", "overlong sender");
            Check(WeChat("小明", "1", "2", "3", "4").text == "", "too many fields");
            var unavailable = Notifications.Preview("Tencent.Weixin", "", 1, 1,
                () => { throw new Exception("sensitive preview"); });
            Check(unavailable.from == "微信" && unavailable.text == "", "unavailable toast");
            Console.WriteLine("Windows notification fixtures passed (offline).");
        }
    }
}
