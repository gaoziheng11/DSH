using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace PetWechat {
    public sealed class Row {
        public string from, label, preview, avatar, badge, window, channel;
        [ScriptIgnore] public Point point;
        [ScriptIgnore] public Rectangle bounds;
    }

    interface IControls {
        bool Attempted { get; }
        bool Typed { get; }
        List<Row> ReadUnread();
        void Reply(Row row, string content);
    }

    interface IWindow {
        string Key { get; }
        string Version { get; }
        IControls Controls { get; }
        Screen Capture();
        void Click(Point point);
        void EnterText(string text);
        void Wait(int ms);
    }

    sealed class Conversation {
        readonly IWindow window;
        public bool Attempted { get; private set; }
        public bool Typed { get; private set; }
        public int Missed { get; private set; }
        public Conversation(IWindow window) { this.window = window; }

        static string Compact(string value) { return Regex.Replace(value ?? "", @"\s+", ""); }
        static bool Same(string a, string b) {
            return !String.IsNullOrWhiteSpace(a) && String.Equals(a,b,StringComparison.Ordinal);
        }
        static void Require(bool test, string error) {
            if (!test) throw new ChannelException(error);
        }

        public List<Row> ReadUnread(Screen screen) {
            int right = screen.ListEnd();
            int rail = screen.Separator(true,screen.D(46),screen.D(90),screen.D(8),screen.Height-screen.D(10),screen.D(66));
            if (rail < 0) rail = screen.D(66);
            var search = Rectangle.FromLTRB(rail + screen.D(5),screen.D(14),right-screen.D(10),screen.D(76));
            string header = Compact(screen.Preview(search));
            bool searchVisible = Regex.IsMatch(header, @"搜索|搜[索素]|搜寻|Search", RegexOptions.IgnoreCase);
            var badges = screen.Badges(rail).ToList();
            Require(searchVisible || screen.HasRows(rail), "未识别到微信会话列表，请切回聊天页并清空搜索条件。");
            var rows = new List<Row>();
            Missed = 0;
            foreach (var badge in badges.Where(b => b.Top > screen.D(55)).Take(20)) {
                int y = badge.Y + badge.Height/2;
                // Newer compact rows use 36 dp avatars, with the first glyph about
                // 57 dp from the rail. Anchor the crop to the badge, not the time.
                bool compact = badge.Left+badge.Width/2-rail <= screen.D(51);
                int x = rail+screen.D(compact ? 53 : 61);
                if (y+screen.D(46) >= screen.Height || right-screen.D(10) <= x) { Missed++; continue; }
                var nameBox = Rectangle.FromLTRB(Math.Max(x,badge.Right),y-screen.D(3),right-screen.D(6),y+screen.D(21));
                int beforeTime = right-screen.D(55);
                string name = "";
                if (compact && beforeTime > nameBox.Left) {
                    var onlyName = Rectangle.FromLTRB(nameBox.Left,nameBox.Top,beforeTime,nameBox.Bottom);
                    name = screen.Preview(onlyName,true);
                }
                if (name.Length == 0) {
                    var names = screen.Read(nameBox).OrderBy(w => w.X);
                    name = Screen.Join(names.TakeWhile(w => w.Left < beforeTime));
                }
                var strip = Rectangle.FromLTRB(x,y+screen.D(20),right-screen.D(7),y+screen.D(46));
                string preview = screen.Preview(strip);
                if (name.Length == 0 || preview.Length == 0 || name.Length > 100) { Missed++; continue; }
                var avatar = compact
                    ? new Rectangle(rail+screen.D(15), y+screen.D(9), screen.D(22), screen.D(20))
                    : new Rectangle(rail+screen.D(18), y+screen.D(12), screen.D(26), screen.D(22));
                rows.Add(new Row { window = window.Key, channel = "ocr", from = name, preview = preview,
                    avatar = screen.Signature(avatar), badge = screen.Signature(badge),
                    bounds = Rectangle.FromLTRB(rail+screen.D(8), badge.Top, right-screen.D(4), strip.Bottom),
                    point = new Point(x+screen.D(5), y+screen.D(18)) });
            }
            return rows;
        }

        sealed class Chat {
            public Rectangle Input, Header, Recent, Footer;
            public Point Send;
            public string Fingerprint;
        }

        // OCR takes time. Check the relevant pixels again immediately before each action.
        void VerifyFrame(Screen original, Chat chat) {
            using (var now = window.Capture()) {
                Require(original.SameRegion(now, chat.Header) && original.SameRegion(now, chat.Recent)
                    && original.SameRegion(now, chat.Footer) && original.SameRegion(now, chat.Input, true),
                    "核对期间微信窗口有变化，已停止。");
            }
        }

        static Chat Inspect(Screen screen, string expectedName) {
            int left = screen.ListEnd(), w = screen.Width, h = screen.Height;
            var header = Rectangle.FromLTRB(left+screen.D(6), screen.D(17),
                Math.Min(w-screen.D(96), left+screen.D(430)),screen.D(71));
            string name = screen.Preview(header,true);
            Require(Same(name,expectedName), "聊天标题与收件人不一致，已停止。");
            int divider = screen.Separator(false,Math.Max(h-screen.D(420),screen.D(155)), h-screen.D(100),
                left+screen.D(10), w-screen.D(10), h-screen.D(180));
            Require(divider > 0, "未定位到微信输入区，请核对聊天窗口。");
            var footer = Rectangle.FromLTRB(w-screen.D(196),h-screen.D(68),w-screen.D(5),h-screen.D(4));
            var buttonPattern = new Regex(@"^(发送|Send)(\([Ss]\)|（[Ss]）)?$",RegexOptions.IgnoreCase);
            var commands = screen.Read(footer, 2.0);
            foreach (double zoom in new[]{ 3.1, 1.7, 2.4, 2.7, 3.5 }) {
                if (buttonPattern.IsMatch(Compact(Screen.Join(commands)))) break;
                commands = screen.Read(footer,zoom,true);
            }
            var send = commands.Where(v => Regex.IsMatch(v.Text, @"发|送|Send",RegexOptions.IgnoreCase)).ToArray();
            Require(send.Length > 0 && buttonPattern.IsMatch(Compact(Screen.Join(commands))),
                "没有识别到发送按钮，已停止。");
            int buttonY = (int)send.Average(v => v.Y);
            var input = Rectangle.FromLTRB(left+screen.D(8),divider+screen.D(43), w-screen.D(12),buttonY-screen.D(22));
            Require(input.Height >= screen.D(18), "输入区高度不足，请拉高聊天输入框。");
            var recent = Rectangle.FromLTRB(left+screen.D(12),divider-screen.D(65),w-screen.D(20),divider-screen.D(3));
            return new Chat { Input = input, Header = header, Recent = recent, Footer = footer,
                Send = new Point((int)send.Average(v => v.X), buttonY), Fingerprint = screen.Signature(recent) };
        }

        public void Reply(Row original, string text) {
            Require(original != null && original.channel == "ocr" && original.window == window.Key,
                "微信窗口已改变，请重新选择消息。");
            Require(!String.IsNullOrWhiteSpace(text) && text.Length <= 240 && !Regex.IsMatch(text,@"[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]"),
                "窗口识别模式只支持 240 字以内的单行文字，请改写草稿。");
            Require(Compact(original.from).Length >= 2 && !Regex.IsMatch(original.from, @"…|\.\.\."), "名称过短或显示不全，无法安全确认收件人。");
            using (var frame = window.Capture()) {
                var matches = ReadUnread(frame).Where(r => Compact(r.from) == Compact(original.from)).ToArray();
                Require(matches.Length == 1 && Same(matches[0].from,original.from), "未读会话缺失或存在同名，请重新核对。");
                var target = matches[0];
                Require(target.avatar == original.avatar && target.preview == original.preview && target.badge == original.badge,
                    "联系人、未读标记或消息预览发生变化，请先查看最新消息。");
                using (var now = window.Capture())
                    Require(frame.SameRegion(now,target.bounds), "会话位置或内容已变化，请重新选择。");
                window.Click(target.point);
            }

            window.Wait(460);
            Chat chat;
            using (var frame = window.Capture()) {
                chat = Inspect(frame, original.from);
                Require(frame.Blank(chat.Input), "微信输入区已有内容，未覆盖原草稿。");
                VerifyFrame(frame,chat);
                window.Click(new Point(chat.Input.Left+frame.D(25), chat.Input.Top+frame.D(9)));
            }
            window.Wait(130);
            using (var frame = window.Capture()) {
                var focused = Inspect(frame, original.from);
                Require(focused.Input == chat.Input && focused.Fingerprint == chat.Fingerprint && frame.Blank(focused.Input),
                    "聊天内容或输入框发生变化，已停止。");
                VerifyFrame(frame,focused);
            }
            Typed = true;
            window.EnterText(text);
            window.Wait(260);
            using (var frame = window.Capture()) {
                var ready = Inspect(frame, original.from);
                Require(ready.Fingerprint == chat.Fingerprint && ready.Input == chat.Input,
                    "收到新内容或布局已变化，未点击发送。");
                var actual = Screen.Join(frame.Read(ready.Input));
                Require(Same(actual,text), "微信输入内容未通过核对，未点击发送。");
                VerifyFrame(frame,ready);
                Attempted = true;
                window.Click(ready.Send);
            }
            window.Wait(480);
            using (var frame = window.Capture()) {
                var done = Inspect(frame,original.from);
                Require(frame.Blank(done.Input) && done.Fingerprint != chat.Fingerprint, "没有确认到微信接收发送操作，请在微信中核对。");
            }
        }
    }
}
