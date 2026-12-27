using System;
using System.Windows.Media;

namespace DshPet {
    public sealed partial class PetArt {
        const string PenguinInk="282737";

        // The stance leg carries the body while the opposite foot clears the ground.
        // Keep the face nearly level even when the body is swaying.
        void DrawPenguin(DrawingContext d,double t,double age) {
            bool nap=mood=="sleep", parade=mood=="waddle" || mood=="done" || mood=="happy";
            bool drag=mood=="drag", work=mood=="working", alert=mood=="attention";
            double phase=(parade?age*8.35:work?t*6.8:t*4.1);
            double stride=nap || mood=="focus" ? 0 : parade || drag ? 1 : work ? .8 :
                mood=="idle" ? .25+.52*Math.Pow(Math.Max(0,Sin(t*1.06)),2) : .23;
            double sway=Sin(phase)*stride, step=Sin(phase-.24)*stride;
            double lean=6*sway+(drag?Sin(t*8)*9:0);
            double lift=drag?8:nap?0:stride*(1.2+1.2*Sin(phase*2-1))+(parade?4*Math.Abs(sway):0);
            double breath=Sin(t*(nap?1.3:2.3))*1.45;
            if (alert) lift+=Math.Max(0,Sin(age*5))*7;
            if (mood=="error") lean+=Math.Exp(-age*2)*8*Sin(age*22);
            Oval(d,120,219,72-lift,8,"@673D394F,29313A57,00313A57");
            Scale(d,.963,.963,120,163);
            Move(d,5*sway,-lift);
            for(int side=-1;side<=1;side+=2) {
                double raised=Math.Max(0,side*step);
                Move(d,120+side*(26+raised*6),214-10*raised+(drag?6:0));
                Scale(d,side,1);
                Turn(d,drag?26:raised*-20);
                Path(d,"M-11,1 Q-10,-10 3,-10 Q15,-10 20,-1 Q25,6 13,6 Q10,9 3,7 Q-14,9 -11,1Z","F3B14F,EF8B42",PenguinInk,2.5);
                Path(d,"M-4,0 Q5,-6 13,0",null,"FFE696",2.6);
                d.Pop(); d.Pop(); d.Pop();
            }

            Turn(d,lean,120,190);
            Move(d,0,nap?17+breath:breath);
            Scale(d,1,nap?.86:1-breath*.008,120,92);
            const string body="M78,82 Q123,54 162,82 C162,115 193,144 186,184 C180,219 70,226 55,187 C42,155 80,111 78,82Z";
            Path(d,body,"292B3B,393E4E,191E2E",PenguinInk,3.2);
            d.PushClip(Shape(body));
            Path(d,"M67,165 C75,139 89,130 89,100 Q121,92 151,100 C152,125 185,152 177,195 C174,218 70,218 65,189 Q63,178 67,165Z",
                "F1D4C8,FFF8E8,FFF9ED,F2E7DB");
            Path(d,"M46,171 Q71,213 139,202 Q184,197 194,160 L194,228 40,226Z","267C5F78");
            Path(d,"M98,148 Q88,153 85,169 M82,178 L82,181",null,"E8FFFFFF",5);
            d.Pop();
            for(int side=-1;side<=1;side+=2) {
                double flap=(parade?40+25*Sin(phase-.6):work?26+14*Sin(t*9+side):
                    alert || drag ? 61+8*Sin(t*12) : nap?-8 : 6+side*Sin(phase-.6)*12*stride);
                if (mood=="listening" && side==1) flap=83;
                Move(d,120,0); Scale(d,side,1);
                double reach=1-.0028*Math.Max(0,flap);
                Scale(d,reach,reach,42,113);
                Turn(d,-flap,42,113);
                Path(d,"M37,102 C56,107 77,153 74,171 C72,184 49,166 41,152 C33,137 32,125 35,115",
                    "34394A,252836,14182B",PenguinInk,2.8);
                Path(d,"M47,118 Q60,132 65,151",null,"5F73778A",2.8);
                d.Pop(); d.Pop(); d.Pop(); d.Pop();
            }
            d.Pop();
            Move(d,0,nap?11:1.3*Sin(phase*2)*stride);
            Turn(d,-lean*.65+(mood=="thinking"?13:mood=="listening"?-9:nap?8:y*1.8),120,101);
            PenguinHead(d,t,nap,parade);
            d.Pop(); d.Pop(); d.Pop(); d.Pop(); d.Pop(); d.Pop();
            Accents(d,age);
        }

        void PenguinHead(DrawingContext d,double t,bool nap,bool parade) {
            string hair="A5A0AC,817F8D,605D70,504C60";
            // An uneven, windswept fringe and a pair of amber clips.
            Turn(d,Sin(t*3.1)*8,117,32);
            Path(d,"M111,34 Q91,10 77,24 Q78,4 111,23 Q120,9 140,13 Q125,17 121,33Z",hair,PenguinInk,2.2);
            d.Pop();
            Path(d,"M60,100 C46,66 62,25 103,22 C141,12 182,36 181,78 Q183,98 191,106 Q186,109 179,106 L183,118 Q165,115 161,100 L79,103 Q73,117 56,119 L61,105 52,106Z",hair,PenguinInk,3);
            Oval(d,120,79,51,42,"ECC5C6,FFEADD,FFF0DD","433442",2.5);
            double look=mood=="thinking"?-.91:mood=="working"?Math.Round(Sin(t*4))*.83:x;
            Move(d,look*2.3,nap?3:y*1.8);
            for(int side=-1;side<=1;side+=2) {
                Move(d,120+side*23,85);
                Scale(d,side,1);
                Oval(d,6,13,13,6,"@A6EE8975,42F89183,00F18A80");
                Path(d,"M2,11 L0,14 M7,11 L5,14 M12,11 L10,14",null,"A3D37E77",1);
                double openness=nap?0:Blink(t)*(mood=="attention"?1.28:mood=="focus"?.65:1);
                if (openness<.13 || mood=="happy")
                    Path(d,mood=="happy"?"M-9,2 Q0,-7 10,1":"M-9,1 Q1,6 10,0",null,PenguinInk,3.3);
                else {
                    Scale(d,1,openness);
                    Path(d,"M-10,-6 L11,-5 Q11,8 2,9 Q-9,9 -10,-6Z","FFF7F1");
                    Move(d,side*look*2.2,0);
                    Path(d,"M-7,-6 L7,-6 Q8,7 0,8 Q-9,8 -7,-6Z","282334,543643,A66658","3F2F3B",1.3);
                    Oval(d,-side*2.5,-2.5,1.65,1.6,"FFE6DF");
                    Path(d,"M-3,5 Q1,7 4,4",null,"EDB888",1.35);
                    d.Pop();
                    Path(d,"M-10,-5 L11,-6 14,-8",null,PenguinInk,3.9);
                    d.Pop();
                }
                d.Pop(); d.Pop();
            }
            if (mood=="speaking" || parade || mood=="drag" || mood=="attention")
                Oval(d,120,103,4.1,mood=="speaking"?4.4+2.6*Sin(t*15):4,"6A3541,DD7981","452A36",1.9);
            else Path(d,mood=="error"?"M115,105 Q119,100 125,105":"M116,103 L124,103",null,"5D4248",2);
            d.Pop();
            Path(d,"M62,85 C59,46 78,25 117,24 Q176,23 177,87 L164,104 Q164,80 154,62 Q155,74 151,77 Q140,73 133,56 Q132,66 137,74 Q119,69 116,51 Q111,68 91,74 L94,64 Q79,83 77,104 Q65,98 62,85Z",hair);
            Path(d,"M76,102 Q76,80 96,61 L91,74 Q110,69 116,51 Q119,69 137,74 Q132,66 133,56 Q140,73 151,77 Q155,74 154,62 Q164,80 164,104",null,"464151",2);
            Path(d,"M70,57 Q80,35 112,30 Q84,40 78,54Z M119,30 Q147,29 163,52 L149,42 151,46Z","A6E0DDE4");
            Path(d,"M85,48 L94,44 M101,42 L106,41 M148,48 L155,53",null,"8EF8F3EE",3.3);
            Path(d,"M70,68 L82,62 M72,74 L83,68",null,"5D4540",5.7);
            Path(d,"M70,68 L82,62 M72,74 L83,68",null,"FFCD69",3.1);
        }
    }
}
