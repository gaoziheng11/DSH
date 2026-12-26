// This test executable has no Win32 or WeChat window code linked into it.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Linq;
using System.Web.Script.Serialization;

namespace PetWechat {
    sealed class Fixture : IWindow {
        public string Key { get { return "local-fixture"; } }
        public string Version { get { return "offline"; } }
        public IControls Controls { get { return null; } }
        public string Name = "测试同事", Message = "明天下午三点开会", Title = "测试同事";
        public string Input = "", Sent = "", SendLabel = "发送";
        public Action<Fixture> AfterCapture;
        public bool Connected = true, Badge = true, Open = false, Duplicate, Dark, Mismatch, Unconfirmed, GrayAvatar, RedAvatar;
        public bool Compact, Dot;
        public int Clicks, Typed, Sends, Shift, ListWidth = 240;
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

        [MTAThread]
        static int Main(string[] args) {
            if (args.Length == 0) {
                Bridge.ProcessRequest(() => new Fixture());
                return 0;
            }
            Console.OutputEncoding = new System.Text.UTF8Encoding(false);
            try { Run(); return 0; } catch (Exception ex) { Console.WriteLine(ex.Message); return 1; }
        }
        static void Run() {
            var timer = Stopwatch.StartNew();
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
