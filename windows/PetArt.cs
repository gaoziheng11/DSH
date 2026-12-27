using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;

namespace DshPet {
    // All three characters share a 240 x 240 design space.
    public sealed partial class PetArt : FrameworkElement {
        static readonly Dictionary<string,Geometry> shapes = new Dictionary<string,Geometry>();
        static readonly Dictionary<string,Brush> palette = new Dictionary<string,Brush>();
        static readonly Dictionary<string,Pen> pens = new Dictionary<string,Pen>();
        readonly DispatcherTimer timer;
        readonly Stopwatch time = new Stopwatch();
        string mood = "idle";
        bool calm, frozen;
        double frame, since, x, y, toX, toY;

        readonly string petId;
        public PetArt(string petId) {
            this.petId = petId;
            if (petId=="deepseek") RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.HighQuality);
            timer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher);
            timer.Tick += delegate {
                if (petId=="deepseek" && mood!="game") {
                    // A still pose needs no redraw between sprite changes.
                    if (XiaolanNeedsFrame(time.Elapsed.TotalSeconds-since)) InvalidateVisual();
                    return;
                }
                x += (toX-x)*.23;
                y += (toY-y)*.23;
                InvalidateVisual();
            };
            Loaded += delegate { UpdateClock(); };
            Unloaded += delegate { timer.Stop(); time.Stop(); };
            IsVisibleChanged += delegate { UpdateClock(); };
        }

        void UpdateClock() {
            if (calm || frozen || !IsLoaded || !IsVisible || (petId=="deepseek" && mood!="game" && !Xiaolan.Animated(mood))) {
                timer.Stop(); time.Stop(); return;
            }
            int ms = mood=="sleep" ? 120 : mood=="idle" && petId!="penguin" ? 55 : 40;
            if (petId=="deepseek") ms = mood=="sleep" ? 160 : mood=="idle" ? 80 : 50;
            if (mood=="game") ms = 33;
            if (timer.Interval.TotalMilliseconds != ms) timer.Interval = TimeSpan.FromMilliseconds(ms);
            if (!timer.IsEnabled) { time.Start(); timer.Start(); }
        }
        static double Clamp(double n) { return double.IsNaN(n) ? 0 : Math.Max(-1,Math.Min(n,1)); }
        public void Pose(string mood, double gazeX, double gazeY, bool calm) {
            mood = mood ?? "idle";
            bool still = calm || petId=="deepseek";
            gazeX = still ? 0 : Clamp(gazeX); gazeY = still ? 0 : Clamp(gazeY);
            bool change = this.mood!=mood || this.calm!=calm;
            if (!change && gazeX==toX && gazeY==toY) return;
            if (this.mood!=mood) since = time.Elapsed.TotalSeconds;
            this.mood = mood; this.calm = calm;
            toX = gazeX; toY = gazeY;
            if (calm || frozen) { x=toX; y=toY; }
            if (change) UpdateClock();
            if (change || calm || frozen) InvalidateVisual();
        }
        // Set a deterministic pose for off-screen previews. Negative time resumes playback.
        public void FreezeFrame(double seconds) {
            frozen = seconds>=0 && !double.IsInfinity(seconds);
            frame = frozen ? seconds : 0; x=toX; y=toY;
            UpdateClock(); InvalidateVisual();
        }

        static Geometry Shape(string path) {
            Geometry g;
            if (!shapes.TryGetValue(path,out g)) {
                g = Geometry.Parse(path); g.Freeze(); shapes[path]=g;
            }
            return g;
        }
        static Color Ink(string color) { return (Color)ColorConverter.ConvertFromString("#"+color); }
        // Comma-separated stops run down the surface. @ denotes a soft radial blend.
        static Brush Paint(string key) {
            if (key==null) return null;
            Brush b;
            if (!palette.TryGetValue(key,out b)) {
                var colors = key.TrimStart('@').Split(',');
                if (colors.Length==1) b = new SolidColorBrush(Ink(colors[0]));
                else {
                    GradientBrush grad;
                    if (key[0]=='@') grad = new RadialGradientBrush();
                    else grad = new LinearGradientBrush { StartPoint=new Point(.36,0),EndPoint=new Point(.6,1) };
                    for (int i=0;i<colors.Length;i++) grad.GradientStops.Add(new GradientStop(Ink(colors[i]),(double)i/(colors.Length-1)));
                    b=grad;
                }
                b.Freeze(); palette[key]=b;
            }
            return b;
        }
        static Pen Line(string color,double width) {
            if (color==null) return null;
            string key=color+"-"+width;
            Pen pen;
            if (!pens.TryGetValue(key,out pen)) {
                pen=new Pen(Paint(color),width) { StartLineCap=PenLineCap.Round, EndLineCap=PenLineCap.Round, LineJoin=PenLineJoin.Round };
                pen.Freeze(); pens[key]=pen;
            }
            return pen;
        }
        static void Path(DrawingContext d,string path,string fill,string edge=null,double width=1) {
            d.DrawGeometry(Paint(fill),Line(edge,width),Shape(path));
        }
        static void Oval(DrawingContext d,double cx,double cy,double w,double h,string fill,string edge=null,double width=1) {
            d.DrawEllipse(Paint(fill),Line(edge,width),new Point(cx,cy),w,h);
        }
        static double Sin(double a) { return Math.Sin(a); }
        static void Move(DrawingContext d,double dx,double dy) { d.PushTransform(new TranslateTransform(dx,dy)); }
        static void Scale(DrawingContext d,double sx,double sy,double cx=0,double cy=0) {
            d.PushTransform(new ScaleTransform(sx,sy,cx,cy));
        }
        static void Turn(DrawingContext d,double a,double cx=0,double cy=0) {
            d.PushTransform(new RotateTransform(a,cx,cy));
        }
        protected override void OnRender(DrawingContext d) {
            double size=Math.Min(ActualWidth,ActualHeight);
            if (size<=0) return;
            double now=time.Elapsed.TotalSeconds;
            double t=calm ? .48 : frozen ? frame : now;
            double age=calm ? .48 : frozen ? frame : Math.Max(0,now-since);
            Move(d,(ActualWidth-size)/2,(ActualHeight-size)/2);
            Scale(d,size/240,size/240);
            if (mood=="game") DrawGame(d,t,age);
            else DrawCharacter(d,t,age);
            d.Pop(); d.Pop();
        }

        void DrawCharacter(DrawingContext d, double t, double age) {
            if (petId=="cat") DrawCat(d,t,age);
            else if (petId=="penguin") DrawPenguin(d,t,age);
            else DrawDeepSeek(d,t,age);
        }

        double Blink(double t) {
            double cycle=t%7.4;
            double blink=Math.Min(Math.Abs(cycle-3.2), Math.Min(Math.Abs(cycle-6.5),Math.Abs(cycle-6.85)));
            return Math.Min(1,blink/.107);
        }

        // Keep visual status cues to the edges, out of the face.
        void Accents(DrawingContext d,double t) {
            if (mood=="happy" || mood=="done") {
                for (int i=0;i<3;i++) {
                    double phase=(t*.64+i*.33)%1;
                    Move(d,(i==1?26:i==0?193:214)+Sin(phase*5)*4,(i==2?58:84)-53*phase);
                    double s=(i==0?1.1:.83)*Math.Pow(Math.Max(0,Sin(phase*Math.PI)),.46);
                    Scale(d,s,s);
                    if (mood=="happy") Path(d,"M0,11 C-4,7 -17,0 -11,-8 Q-6,-14 0,-7 Q6,-14 11,-8 C17,0 4,7 0,11 Z","FF9EB1,FF416F","FFF3F9",2.4);
                    else Path(d,"M0,-14 Q2,-2 12,0 Q2,2 0,14 Q-2,2 -12,0 Q-2,-2 0,-14 Z","FFF9A0,FFB729","FFFFFF",2.1);
                    d.Pop(); d.Pop();
                }
            } else if (mood=="sleep") {
                for (int i=0;i<3;i++) {
                    double p=(t*.29+i/3.0)%1;
                    Move(d,170+p*44,67-42*p);
                    d.PushOpacity(Math.Max(0,Sin(p*Math.PI)));
                    Scale(d,.58+.65*p,.58+.65*p);
                    Path(d,"M-7,-7 L7,-7 -7,7 7,7",null,"CEF5FF",6.7);
                    Path(d,"M-7,-7 L7,-7 -7,7 7,7",null,"2962CE",3.3);
                    d.Pop(); d.Pop(); d.Pop();
                }
            } else if (mood=="attention" || mood=="error") {
                Move(d,202,45+Sin(t*5)*3);
                Turn(d,10);
                Oval(d,0,0,13,16,mood=="error"?"FF938A,EC4659":"FFDF66,FF9E22","FFFFFF",2.6);
                Path(d,"M0,-8 L0,1",null,"FFFFFF",4);
                Oval(d,0,7,2.2,2.2,"FFFFFF");
                d.Pop(); d.Pop();
            } else if (mood=="thinking") {
                for (int i=0;i<3;i++) Oval(d,181+i*15,56-i*6-Sin(t*4-i)*3,3+i,3+i,"A9FBFF,3DAEFF","1C60C8",1.5);
            } else if (mood=="listening" || mood=="speaking") {
                for (int i=0;i<4;i++) {
                    double h=3+Math.Abs(Sin(t*6+i*1.1))*8;
                    Move(d,17+7*i,67);
                    Scale(d,1,h*.1);
                    Path(d,"M0,-10 L0,10",null,"D9FFFF",6);
                    Path(d,"M0,-10 L0,10",null,"288DF0",3.9);
                    d.Pop(); d.Pop();
                }
            }
        }
    }
}
