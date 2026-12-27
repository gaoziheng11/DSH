using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Media;

namespace DshPet {
    public sealed partial class PetWindow {
        [StructLayout(LayoutKind.Sequential)]
        struct LastInput { public uint size, tick; }
        [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput data);

        // Query elapsed time only. Neither the input nor the timestamp leaves this process.
        static uint ReadIdle() {
            var data = new LastInput { size = (uint)Marshal.SizeOf(typeof(LastInput)) };
            if (!GetLastInputInfo(ref data)) return 0;
            uint elapsed = unchecked((uint)Environment.TickCount - data.tick);
            // A future timestamp can be reported briefly by Windows.
            return elapsed > Int32.MaxValue ? 0 : elapsed;
        }

        string idleMode = "keep";
        int idleMinutes = 3;
        readonly Random leisureRandom = new Random();
        long nextProbe, nextRound, gameUntil;
        bool away, manualGame;

        void ResetLeisure() {
            away = manualGame = false;
            nextProbe = nextRound = gameUntil = 0;
        }

        void SetLeisure(string mode, int minutes) {
            if (idleMode == mode && idleMinutes == minutes) return;
            idleMode = mode;
            idleMinutes = minutes;
            ResetLeisure();
        }

        bool CanRelax(bool allowGreeting = false) {
            return !sleeping && !busy && !chatting && !pressed && !dragging && pendingTap == 0
                && focus == 0 && mood == "idle"
                && (until == 0 || (allowGreeting && (flash == signature || flash == "hello")));
        }

        void SetGame(bool start) {
            if (calm || !CanRelax(true)) return;
            if (until > 0) Dismiss();
            ResetLeisure();
            lastTouch = clock.ElapsedMilliseconds;
            if (start) {
                manualGame = true;
                gameUntil = lastTouch + PetArt.GameDuration;
            }
            Tick();
        }

        string LeisurePose(long now) {
            if (!CanRelax()) { ResetLeisure(); return null; }
            if (manualGame) {
                if (!calm && now < gameUntil) return "game";
                ResetLeisure();
            }
            if (idleMode == "keep") return now - lastTouch > 180000 ? "sleep" : null;
            if (!IsVisible) return null;
            if (now >= nextProbe) {
                away = ReadIdle() >= idleMinutes * 60000;
                nextProbe = now + 500;
            }
            return AwayPose(now, away);
        }

        // Do not write transient naps back to the manual sleep preference or
        // require a click to wake up.
        string AwayPose(long now, bool idle) {
            if (!idle || calm || idleMode == "nap") {
                gameUntil = nextRound = 0;
                return idle && idleMode != "play" ? "sleep" : null;
            }
            if (now >= nextRound) {
                nextRound = now + leisureRandom.Next(45000, 90001);
                if (idleMode == "play" || leisureRandom.Next(2) == 0)
                    gameUntil = now + PetArt.GameDuration;
            }
            if (now < gameUntil) return "game";
            gameUntil = 0;
            return idleMode == "auto" ? "sleep" : "idle";
        }
    }

    public sealed partial class PetArt {
        // Six flights, then a little victory pose. Time-based physics keeps a
        // late WPF frame from changing the score or the next landing point.
        const int Flights = 6, FlightMs = 1600;
        internal const int GameDuration = Flights * FlightMs + 1200;
        static readonly int[] Landings = { 120, 65, 164, 98, 174, 79, 120 };
        string GamePose(double age) {
            int hit = (int)(age * 1000 / FlightMs);
            if (hit >= Flights) return "praise";
            return Landings[hit+1] > Landings[hit] ? "step-right" : "step-left";
        }

        static void DrawStar(DrawingContext d, double x, double y, double angle, double scale) {
            Move(d,x,y); Turn(d,angle); Scale(d,scale,scale);
            Oval(d,0,0,20,20,"@BDFFE694,00FFDA52");
            const string star = "M0,-14 Q2,-14 5,-6 L13,-5 Q16,-4 13,-1 L8,4 L9,12 Q9,15 6,13 L0,10 L-7,13 Q-10,14 -9,10 L-8,4 L-14,-2 Q-16,-5 -12,-5 L-5,-6 Q-2,-14 0,-14 Z";
            Path(d,star,"FFFBE4,FFD046,F58A35","FFFDF0",5);
            Path(d,star,null,"B7632F",1.8);
            Oval(d,-3,-4,2,2,"FFFFFF");
            d.Pop(); d.Pop(); d.Pop();
        }

        void DrawGame(DrawingContext d, double t, double age) {
            double flight = Math.Min(Flights, age * 1000 / FlightMs);
            int score = (int)flight;
            bool won = score == Flights;
            int from = Math.Min(Flights-1,score);
            double u = flight - from;
            double start = Landings[from], distance = Landings[from+1] - start;
            // The pet anticipates the landing, easing into position before contact.
            double chase = Math.Min(1,u*1.24);
            double paddle = start + distance * chase * chase * (3 - 2 * chase);
            double impact = age - score * FlightMs / 1000.0;
            double kick = score == 0 ? 0 : Math.Max(0,1-impact*4);
            double hop = won ? 9*Math.Abs(Sin(impact*5.2)) : 0;
            Move(d,(paddle-120)*.63,3*kick-hop);
            Scale(d,.65,.65,120,236);
            DrawCharacter(d,t,age);
            d.Pop(); d.Pop();

            string edge = petId=="cat" ? "99522A" : petId=="penguin" ? "514678" : "235499";
            string fill = petId=="cat" ? "FFD39E,F2894D" : petId=="penguin" ? "C7BCFF,8574D1" : "9DE9FF,4098EF";
            Move(d,paddle,91+kick*3);
            var bar = new Rect(-36,-7,72,14);
            d.DrawRoundedRectangle(Paint(fill),Line("FAFFFF",6),bar,7,7);
            d.DrawRoundedRectangle(null,Line(edge,2.5),bar,7,7);
            for (int i=0;i<Flights;i++)
                Oval(d,-25+10*i,0,3.4,3.4,i<score ? "FFFFCA,FFD247" : edge,i<score ? "FFFFFF" : null,1.2);
            d.Pop();

            if (!won) {
                for (int i=3;i>0;i--) {
                    double v = Math.Max(0,u-i*.033);
                    Oval(d,start+distance*v,70-188*v*(1-v),6-i,6-i,"DDFFE588","F8FFFFFF",1.5);
                }
                DrawStar(d,start+distance*u,70-188*u*(1-u),age*145,1);
            } else DrawStar(d,120,70-28*Math.Min(1,impact*3),age*145,1+.41*Math.Min(1,impact*3));
            if (kick > 0 || won) {
                double progress = won ? Math.Min(1,impact/.96) : 1-kick;
                for (int i=-3;i<=3;i++) {
                    if (i==0) continue;
                    double a = i*.48;
                    Move(d,Landings[score]+Sin(a)*(17+progress*(won?74:25)),
                        71-Math.Cos(a)*(12+progress*(won?53:29))+progress*progress*15);
                    double scale = (1-progress)*(won?1.65:1);
                    Scale(d,scale,scale);
                    Path(d,"M0,-8 Q1,-1 6,0 Q1,1 0,8 Q-1,1 -6,0 Q-1,-1 0,-8 Z",
                        i%2==0 ? fill : "FFF9C4,FFAA2D","FFFFFF",1.5);
                    d.Pop(); d.Pop();
                }
            }
        }
    }
}
