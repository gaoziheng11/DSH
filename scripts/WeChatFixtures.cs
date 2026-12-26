// This test executable has no Win32 or WeChat window code linked into it.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Linq;
using System.Web.Script.Serialization;

namespace PetWechat {
    sealed class Fixture : IWeChatWindow {
        public string Key { get { return "local-fixture"; } }
        public string Version { get { return "offline"; } }
        public IControls Controls { get; set; }
        public bool Minimized { get; set; }
        public bool PositionFailed;
        public void ValidateRead(bool background) {
            if (background && PositionFailed) throw new ChannelException("无法移至后台");
        }
        sealed class Preview : IControls {
            public bool Attempted { get { return false; } }
            public bool Typed { get { return false; } }
            public List<Row> ReadUnread() {
                return new List<Row> { new Row { window="local-fixture", channel="uia", from="测试同事",
                    label="测试同事\n[4条] \n明天下午三点开会\n12:30\n" } };
            }
            public void Reply(Row row, string text) { throw new Exception("read-only preview used for sending"); }
        }
        public string Name = "测试同事", Message = "明天下午三点开会", Title = "测试同事";
        public string Input = "", Sent = "", SendLabel = "发送";
        public Action<Fixture> AfterCapture;
        public bool Connected = true, Badge = true, Open = false, Duplicate, Dark, Mismatch, Unconfirmed, GrayAvatar, RedAvatar;
        public bool Compact, Dot;
        public int Clicks, Typed, Sends, Captures, Shift, ListWidth = 240;
        public double Scale = 1.25;
        int D(double dp) { return (int)Math.Round(Scale * dp); }

        public void Wait(int ms) {}
        public void Click(Point p) {
            Clicks++;
            if (p.X < D(67 + ListWidth)) {
                Check(p.Y > D(80+Shift) && p.Y < D(144+Shift), "wrong row");
                Badge = false;
                Open = true;
            } else if (p.Y > D(650) && p.X > D(900)) {
                Sends++;
                if (!Unconfirmed) { Sent = Input; Input = ""; }
            } else Check(p.Y > D(556) && p.Y <= D(635), "wrong input position " + p);
        }
        public void EnterText(string text) {
            Typed++;
            Check(Open && Input == "", "overwriting a draft");
            Input = Mismatch ? "错误文字" : text;
        }

        void Text(Graphics g, string text, int x, int y, int size, Color color) {
            using (var font = new Font("Microsoft YaHei UI",D(size),FontStyle.Regular,GraphicsUnit.Pixel))
            using (var brush = new SolidBrush(color))
                g.DrawString(text, font, brush, D(x),D(y), StringFormat.GenericTypographic);
        }

        public Screen Capture() {
            Captures++;
            var bmp = new Bitmap(D(1024), D(700),PixelFormat.Format32bppRgb);
            int rail = Compact ? 62 : 67, right = rail+ListWidth;
            using (var g = Graphics.FromImage(bmp)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                var bg = Dark ? Color.FromArgb(39,39,39) : Color.FromArgb(246,246,246);
                var ink = Dark ? Color.WhiteSmoke : Color.FromArgb(33,33,33);
                var small = Dark ? Color.LightGray : Color.FromArgb(126,126,126);
                var line = Dark ? Pens.DimGray : Pens.LightGray;
                g.Clear(bg);
                if (Connected) {
                    g.FillRectangle(Dark ? Brushes.Black : Brushes.Gainsboro,0,0,D(rail),D(700));
                    g.DrawLine(line,D(right),0,D(right),D(700));
                    Text(g,"搜索",103,42,15,small);
                    g.FillEllipse(Brushes.Red,D(37),D(76),D(16),D(16));
                    for (int i = 0; i < 6; i++) {
                        int y = 80 + i*(Compact ? 65 : 64) + Shift;
                        int side = Compact ? 36 : 44, left = Compact ? 72 : 79, top = y+(Compact ? 14 : 10);
                        g.FillRectangle(RedAvatar && i == 0 ? Brushes.Red : GrayAvatar ? Brushes.DimGray : Brushes.CadetBlue,D(left),D(top),D(side),D(side));
                        if ((i == 0 || (Duplicate && i == 2)) && Badge) {
                            int size = Dot ? 8 : Compact ? 15 : 18;
                            g.FillEllipse(Brushes.Red,D(left+side-size/2),D(top-size/2+(Compact ? 0 : 1)),D(size),D(size));
                            if (!Dot) Text(g,"2",left+side-3,top-size/2+2,Compact ? 11 : 12,Color.White);
                        }
                        Text(g, i==0 || (Duplicate && i==2) ? Name : "其他会话",Compact ? 118 : 135,y+(Compact ? 15 : 11),14,ink);
                        Text(g, "12:30",right-47,y+12,11,small);
                        Text(g,Message,Compact ? 118 : 135,y+(Compact ? 36 : 34),13,small);
                    }
                    if (Open) {
                        Text(g,Title,right+20,39,17,ink);
                        g.DrawLine(line,D(right),D(76),D(1024),D(76));
                        g.DrawLine(line,D(right),D(508),D(1024),D(508));
                        Text(g,"表情",right+20,518,14,small);
                        Text(g,Input,right+20,560,15,ink);
                        Text(g,SendLabel,930,659,16,ink);
                        Text(g,Sent,700,460,15,ink);
                    }
                }
            }
            if (AfterCapture != null) AfterCapture(this);
            return new Screen(bmp, Scale);
        }

        static void Check(bool result, string detail) {
            if (!result) throw new Exception(detail);
        }
        static Row Scan(Fixture f) {
            var handler = new Conversation(f);
            using (var image = f.Capture()) {
                var rows = handler.ReadUnread(image);
                Check(rows.Count == 1, "unexpected rows " + rows.Count + ", missed " + handler.Missed);
                var row = rows.Single();
                Check(row.from == f.Name && row.preview == f.Message, "wrong fixture OCR: "+row.from+" / "+row.preview);
                var json = new JavaScriptSerializer();
                return json.Deserialize<Row>(json.Serialize(row));
            }
        }

        static void Block(Action<Fixture> change, int clicks, bool uncertain = false) {
            var f = new Fixture();
            var row = Scan(f);
            var agent = new Conversation(f);
            change(f);
            try {
                agent.Reply(row,"明天下午三点见");
                throw new Exception("unsafe submission");
            } catch (ChannelException ex) {
                Console.WriteLine("Stopped: " + ex.Message);
                Check(f.Clicks == clicks && f.Sends == (uncertain ? 1 : 0) && agent.Attempted == uncertain, "unexpected action after stop");
            }
        }

        static void Reject(Action run) {
            try { run(); }
            catch (ChannelException) { return; }
            throw new Exception("expected bridge to reject the operation");
        }
        static void TestOperations() {
            Check(WeChatProfile.IsQt("Qt51514QWindowIcon") && !WeChatProfile.IsQt("Qt51514QWindowToolSaveBits"),"Qt class");
            Check(!WeChatProfile.IsMain("","微信",false,false),"unverified tray helper");
            Check(WeChatProfile.IsMain("mmui::MainWindow","",false,false) &&
                WeChatProfile.IsMain("","微信",false,true),"known tray window");
            Check(!WeChatProfile.IsMain("","测试同事",false,true) &&
                !WeChatProfile.IsMain("mmui::ChatSingleWindow","微信",true,true),"standalone chat window");
            Check(WeChatProfile.IsMain("","WeChat (3)",true,false),"visible WeChat title");
            Check(WeChatProfile.HasUnreadPreview("已置顶\n[4条] \r\n消息内容\n12:00"),"multiline unread");
            Check(WeChatProfile.HasUnreadPreview("1 条未读 消息内容"),"legacy unread");
            Check(WeChatProfile.BadgeOnly("已置顶\n[4条] \r\n") && !WeChatProfile.BadgeOnly("[4条] \n预览"),"hidden preview");
            foreach (string status in new[] { "[4条] \n", "[4条] 普通预览", "[图片]", "0 条未读 旧消息", "2024条" })
                Check(!WeChatProfile.HasUnreadPreview(status),"unexpected unread " + status);

            var f = new Fixture();
            int scans = 0, restores = 0;
            bool allowMinimized = false, toBackground = false;
            Func<bool,IWeChatWindow> locate = allow => { scans++; allowMinimized = allow; return f; };
            Func<string,bool,IWeChatWindow> restore = (key, behind) => { restores++; toBackground = behind; return f; };
            var json = new JavaScriptSerializer();
            Func<Bridge.Request,string> run = request => json.Serialize(Bridge.Run(request,locate,restore));
            var scan = run(new Bridge.Request { action="scan" });
            Check(scans == 1 && restores == 0 && !allowMinimized && scan.Contains(f.Name),"silent scan");
            Check(run(new Bridge.Request { action="restore" }) == scan && restores == 1 && !toBackground,"restore then scan");
            var bg = new Bridge.Request { action="restore", window=f.Key, background=true };
            Check(run(bg).Contains("\"background\":true") && restores == 2 && toBackground,"background confirmation");
            f.PositionFailed = true;
            Reject(() => run(bg));
            Reject(() => run(new Bridge.Request { action="restore",window="different-window" }));
            Reject(() => run(new Bridge.Request { action="restore",text="草稿" }));
            Reject(() => run(new Bridge.Request { action="restore",target=new Row() }));
            Reject(() => run(new Bridge.Request { action="send",background=true }));
            Reject(() => run(new Bridge.Request { action="send",minimized=true }));
            Reject(() => run(new Bridge.Request { action="scan",background=true }));
            Check(restores == 4 && scans == 1,"wrong restore dispatch");
            int captures = f.Captures;
            f.Minimized = true;
            var read = new Bridge.Request { action="scan",minimized=true };
            Reject(() => run(read));
            f.Controls = new Preview();
            var result = run(read);
            Check(allowMinimized && result.Contains("\"minimized\":true") && result.Contains("\"mode\":\"uia\"") &&
                result.Contains(f.Message),"read-only UIA preview");
            Reject(() => run(new Bridge.Request { action="scan" }));
            Reject(() => run(new Bridge.Request { action="send",target=new Row { channel="uia" },text="草稿" }));
            Check(restores == 4 && f.Captures == captures && f.Clicks == 0 && f.Typed == 0 && f.Sends == 0,
                "unexpected input, capture or restore");
            Console.WriteLine("Read-only minimized scan and explicit restore fixtures passed.");
        }

        [MTAThread]
        static int Main(string[] args) {
            if (args.Length == 0) {
                Bridge.ProcessRequest(allow => new Fixture(), (key,background) => new Fixture());
                return 0;
            }
            Console.OutputEncoding = new System.Text.UTF8Encoding(false);
            try { Run(); return 0; } catch (Exception ex) { Console.WriteLine(ex.Message); return 1; }
        }
        static void Run() {
            var timer = Stopwatch.StartNew();
            TestOperations();
            foreach (double scale in new[]{ 1.0, 1.25, 1.5, 2.0 }) foreach (bool dark in new[]{ false,true }) {
                var f = new Fixture { Scale = scale, Dark = dark, ListWidth = scale > 1 ? 285 : 240 };
                Console.WriteLine("Testing DPI scale {0}, dark {1}", scale, dark);
                var row = Scan(f);
                var agent = new Conversation(f);
                f.Shift = 64;
                agent.Reply(row,"明天下午三点见");
                Check(f.Sends == 1 && agent.Attempted && f.Sent == "明天下午三点见", "failed delivery");
            }
            foreach (bool dot in new[]{ false, true }) {
                var f = new Fixture { Compact = true, Dot = dot, Scale = 1 };
                Console.WriteLine("Testing compact 36 dp avatars, dot {0}",dot);
                var row = Scan(f);
                var agent = new Conversation(f);
                f.Shift = 65;
                agent.Reply(row,"明天下午三点见");
                Check(f.Sends == 1 && f.Sent == "明天下午三点见","compact submission failed");
            }
            var quiet = new Fixture { Badge=false, RedAvatar=true };
            using (var frame = quiet.Capture()) Check(new Conversation(quiet).ReadUnread(frame).Count == 0, "false badge");
            Block(f => f.Message="最新消息已经变了",0);
            Block(f => f.Badge=false,0);
            Block(f => f.GrayAvatar=true,0);
            Block(f => f.Duplicate=true,0);
            Block(f => f.Connected=false,0);
            Block(f => f.Title="错误会话",1);
            Block(f => f.Input="保留原稿",1);
            Block(f => f.SendLabel="取消发送",1);
            Block(f => f.Mismatch=true,2);
            Block(f => f.AfterCapture = w => w.Shift=64,0);
            Block(f => f.AfterCapture = w => { if (w.Open) w.Title="会话切换"; },1);
            Block(f => f.AfterCapture = w => { if (w.Typed != 0) w.Input="输入改变"; },2);
            Block(f => f.AfterCapture = w => { if (w.Typed != 0) w.Sent="刚收到新消息"; },2);
            Block(f => f.Unconfirmed=true,3,true);
            Console.WriteLine("Windows OCR fixtures passed in {0} ms, no live windows used.",timer.ElapsedMilliseconds);
        }
    }
}
