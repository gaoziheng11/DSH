using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace DshPet {
    // Round tabby. The foreshortened right cheek and offset muzzle keep this
    // three-quarter view readable even as the eyes follow the cursor.
    public sealed partial class PetArt {
        const string CatHead =
            "M26,115 C20,100 27,68 44,55 Q57,37 81,31 L76,29 Q103,20 127,24 " +
            "Q148,23 170,33 L166,34 Q191,43 204,66 Q217,85 215,110 L218,105 " +
            "Q219,126 205,143 L209,142 Q202,154 188,161 Q167,186 134,190 " +
            "Q113,194 96,186 Q75,183 53,163 Q36,156 26,138 L31,141 Q22,128 21,111 Z";
        static BitmapSource catCoat;

        // Paint the static layer once. Seeded guard hairs follow the
        // bridge of the nose and fan outwards across the cheeks.
        static BitmapSource CatCoat() {
            if (catCoat != null) return catCoat;
            var drawing = new DrawingVisual();
            using (var d = drawing.RenderOpen()) {
                Path(d,CatHead,"F5C288,D89453,C5793D,A8653D","63351E",2.5);
                d.PushClip(Shape(CatHead));
                Oval(d,129,95,115,92,"@FFF2D0,FFE3B2,80FFE4B1,00FFE4B1");
                Oval(d,127,151,94,67,"@FFF5DE,FFF1CC,EDFFEDD2,00FFDEAA");
                Path(d,"M16,85 Q38,140 110,167 Q135,192 182,165 L167,196 H11 Z","00AF4E13,8B75361D");
                Path(d,"M54,70 C75,34 99,38 125,32 Q142,39 147,89 L135,112 Q122,91 96,98 Z",
                    "00FFF0BC,78FFF0BC,00FFF0BC");
                // Broken M marking above the eyes, then the stripes of the ruff.
                Path(d,"M96,18 Q104,24 109,53 Q97,44 89,40 L95,41 L76,24 Z " +
                    "M112,20 Q117,27 120,37 Q124,32 125,17 L136,20 L129,44 L130,39 L122,58 Q118,46 114,43 L116,47 L106,20 Z " +
                    "M144,22 Q141,42 148,51 L149,45 L154,48 Q149,37 161,24 Z M171,26 L163,40 L165,52 Q177,35 187,34 Z",
                    "96572C,B57538,4FAC6E31");
                Path(d,"M51,54 Q71,43 88,58 Q65,53 48,73 L55,62 L46,64 Z M20,72 Q45,61 65,82 L57,79 Q68,93 85,100 " +
                    "Q60,95 47,85 L51,89 L21,86 Z M19,96 Q32,95 43,103 L40,99 Q59,109 83,112 " +
                    "Q66,119 41,113 L45,117 L20,112 Z M17,124 Q43,130 74,124 Q56,137 32,138 L33,142 L22,136 Z",
                    "A75E29,AF6D39,925426");
                Path(d,"M188,54 Q206,51 221,64 L207,80 Q207,63 188,54 Z " +
                    "M219,82 L211,82 Q205,94 192,106 Q204,103 215,91 L222,95 Z " +
                    "M218,106 L210,106 Q202,116 194,118 L202,120 L193,122 Q213,122 222,117 Z M212,135 L192,132 L203,144 Z",
                    "AD6836,985128");
                Path(d,"M36,90 Q64,95 83,106 Q70,107 57,102 L62,106 Z M39,120 Q57,121 81,117 L75,122 L80,122 Q51,128 39,120 Z " +
                    "M193,108 L211,98 L201,111 L192,116 Z","A3FFE5B6");
                Oval(d,98,79,41,32,"@A9663217,00663217");
                Oval(d,170,80,32,29,"@A9663217,00663217");
                var rand = new Random(670);
                var pens = new Pen[]{ Line("40FFF3D0",.62), Line("38FFF3D0",.96),
                    Line("21824319",.6), Line("1C70330D",.88), Line("22FFF8EC",1.46) };
                for (int i=0;i<5600;i++) {
                    double u = rand.NextDouble()*209+18, v = rand.NextDouble()*173+20;
                    double a = Math.Atan2(v-79,u-135)+.65*(rand.NextDouble()-.5);
                    double length = 1.0+rand.NextDouble()*4.5;
                    d.DrawLine(pens[i%pens.Length], new Point(u,v),
                        new Point(u+length*Math.Cos(a),v+length*Sin(a)));
                }
                d.Pop();
                Path(d,CatHead,null,"7A4B2D",1.65);
            }
            var bitmap = new RenderTargetBitmap(720,720,288,288,PixelFormats.Pbgra32);
            bitmap.Render(drawing);
            bitmap.Freeze();
            catCoat = bitmap;
            return catCoat;
        }

        static void CatEar(DrawingContext d, bool right, double tilt) {
            if (right) Scale(d,-1,1,120,0);
            Turn(d,tilt,53,70);
            Path(d,"M24,95 Q10,76 20,62 Q22,53 27,54 L26,46 Q47,42 73,41 L61,74 Z",
                "E7AD6B,C78445,90522F","774328",2);
            Path(d,"M27,89 Q17,66 30,59 L55,55 L32,80 Z","A35932,EBB391");
            Path(d,"M24,81 L28,66 L32,76 L44,59 L37,79 Z","F6DBA1");
            d.Pop();
            if (right) d.Pop();
        }

        void CatEye(DrawingContext d,double cx,double cy,double factor,int side,double open,double gx,double gy) {
            Move(d,cx,cy);
            Scale(d,side*factor,factor);
            Oval(d,1,0,28,24,"@C08B4D23,007B451F");
            Path(d,"M-19,3 Q-14,-28 9,-19 Q23,-14 23,1 Q13,-17 -2,-13 Q-9,-12 -19,3 Z",
                 "C3793F,643418");
            Path(d,"M-19,7 Q-2,28 21,6 Q5,34 -19,7 Z","FFFCD5,F5C184");
            if (open<.14) {
                Path(d,mood=="happy"||mood=="done" ? "M-16,4 Q0,-9 18,4" : "M-17,2 Q1,11 18,1",
                    null,"502514",3.45);
            } else {
                Scale(d,1,open);
                const string rim = "M-18,6 C-15,-18 -8,-20 4,-18 Q19,-15 18,0 C17,15 8,19 -4,16 Q-13,14 -18,6 Z";
                Path(d,rim,"775022,C99855,FFDA86","51280F",2.6);
                d.PushClip(Shape(rim));
                Move(d,gx*side*3.9-1.1,gy*3.6);
                Oval(d,0,0,mood=="hiss"?11.8:15,17.4,"@090603,1F100A,190E08");
                Path(d,"M-14,-6 Q-8,-20 7,-14 Q15,-10 15,-2 Q0,-9 -14,-6 Z","4DFFDFAC,00FFD6B0");
                Oval(d,-side*4,-6,2.85,2.35,"FFFDF3");
                Oval(d,side*5,3,1.3,1.4,"B6FFE4B5");
                d.Pop();
                d.Pop();
                Path(d,"M-20,9 Q-14,-26 7,-18 L17,-14 Q3,-18 -1,-15 Q-13,-12 -16,9 Z","2D1607");
                d.Pop();
            }
            if (mood=="hiss"||mood=="working"||mood=="focus") {
                Path(d,"M-18,-11 Q-9,-22 13,-23",null,"8A4922",3.8);
            } else if (mood=="thinking"||mood=="error"||mood=="drag") {
                Path(d,"M-15,-22 Q-5,-30 8,-25",null,"934D26",3);
            }
            d.Pop();
            d.Pop();
        }

        static void CatWhiskers(DrawingContext d, int side, double angle) {
            Move(d,140,131);
            Scale(d,side<0?-1:.70,1);
            Turn(d,angle,24,0);
            const string whiskers = "M17,-7 Q54,-21 98,-9 M25,-3 Q63,-8 105,13 " +
                "M18,0 Q68,2 95,29 M22,4 Q59,12 76,35 M33,-7 Q58,-27 89,-25";
            Move(d,0,1);
            Path(d,whiskers,null,"58683827",1.3);
            d.Pop();
            Path(d,whiskers,null,"FFF9E7",1.16);
            d.Pop(); d.Pop(); d.Pop();
        }

        void CatMuzzle(DrawingContext d,double gape,double t) {
            // Keep the lip line pinned while the lower jaw, tongue and fangs part.
            Oval(d,138,145,51,42,"@FFF9E4,FFF0D1,00FFEDCD");
            // Two fur pads and a soft bridge under the nose.
            Oval(d,136,102,32,35,"@E1A974,EAB477,00EEBB7A");
            Oval(d,112,121,42,26,"@FFF6DC,FFF1D3,00FFF2D2");
            Oval(d,163,120,34,24,"@FFF4D9,FFEEC9,00FFF2D2");
            if (gape>.04) {
                Scale(d,1,gape,140,131);
                Path(d,"M100,131 Q108,139 112,151 Q122,178 140,175 Q155,174 164,139 L170,128 Z",
                    "AE684F,84402E,D8817B","AC6A4C",1.1);
                Path(d,"M99,128 C117,134 115,164 135,167 Q155,168 167,130 L140,126 Z","220E09,2F110E,79392F");
                Path(d,"M122,159 Q124,151 137,155 Q147,151 150,158 Q138,174 122,159 Z","963D48,EE9690");
                Path(d,"M136,158 L136,162",null,"984445",1.4);
                Path(d,"M116,156 Q116,151 119,151 Q119,156 123,161 Q118,160 116,156 Z M151,161 Q154,156 154,151 Q157,151 157,156 Q156,159 151,161 Z","FFF2D6");
                d.Pop();
                if (gape>.5) {
                    Path(d,"M109,134 L117,135 Q118,142 117,145 Q111,142 109,134 Z M155,132 L163,130 Q161,140 156,143 Z",
                        "E0B47E,FFF6D7");
                }
            }
            Path(d,"M80,129 Q95,104 121,110 Q139,111 140,125 C140,140 119,143 103,135 L107,138 Q88,133 86,121 Z",
                "00F9D997,FFF1CE,FFF9E4");
            Path(d,"M140,124 C144,108 175,106 188,121 Q175,121 169,131 Q168,138 151,138 Q140,135 140,124 Z",
                "00F9D997,FFECCA,FFF9E4");
            Path(d,"M104,135 Q126,146 140,127 Q147,145 168,132",null,"7C4528",1.9);
            for (int s=-1;s<=1;s+=2) {
                for (int i=0;i<8;i++) {
                    double dx = ((i%4)*6+(i/4)*3+16)*(s>0?.79:1);
                    Oval(d,140+s*dx,121+6*(i/4)+Math.Sin(i)*1.2,1.3,1,"AE986239");
                }
                CatWhiskers(d,s,Sin(t*4.75)*1.7-gape*3);
            }
            Path(d,"M139,129 L140,116",null,"884C36",2);
            Path(d,"M121,106 Q125,101 140,103 Q154,101 157,106 Q156,113 149,116 Q145,122 140,121 " +
                "Q136,120 132,116 Q120,112 121,106 Z","F2B58E,E1957C,925241","B6704D",1.35);
            Path(d,"M122,108 Q134,107 136,116 C132,113 127,116 122,108 Z M155,108 Q147,108 146,116 Q154,114 155,108 Z",
                "55251D,562720");
            Path(d,"M128,106 Q131,104 136,105",null,"A4FFF4D1",1.7);
        }

        static void CatPaw(DrawingContext d,double cx,double cy,double angle) {
            Move(d,cx,cy); Turn(d,angle);
            Path(d,"M-20,3 Q-17,-16 -3,-16 Q13,-22 21,0 C24,13 14,19 7,16 Q1,20 -7,17 Q-23,18 -20,3 Z",
                "DA8A48,FFDF9F,FFF2D6","834823",2.2);
            Path(d,"M-14,-9 Q-8,-10 -5,-6 L-10,-3 Z M3,-13 L15,-9 L8,-5 Z","CA773B");
            Path(d,"M-7,16 Q-10,12 -7,7 M7,16 Q9,11 6,7",null,"B67445",1.7);
            d.Pop(); d.Pop();
        }
        void CatSigns(DrawingContext d,double age) {
            if (mood=="hiss" || mood=="attention") {
                Turn(d,Sin(age*12)*6,29,35);
                const string h = "M13,30 L27,40 M30,17 L37,33 M12,47 L21,49";
                Path(d,h,null,"FFF9DD",7.2);
                Path(d,h,null,"F05D27",4);
                d.Pop();
            } else if (mood=="error" || mood=="drag") {
                Move(d,205,61+Sin(age*5)*6);
                Path(d,"M0,-13 C2,-5 10,0 9,6 Q8,14 0,14 C-12,14 -10,0 0,-13 Z",
                    "BBF6FF,269ED7","FFFEFA",2);
                Oval(d,-4,5,1.45,2.55,"FFFFFF");
                d.Pop();
            } else Accents(d,age);
        }
        void DrawCat(DrawingContext d,double t,double age) {
            bool nap=mood=="sleep", happy=mood=="happy"||mood=="done", hiss=mood=="hiss";
            bool busy=mood=="working", focus=mood=="focus", think=mood=="thinking";
            double wave = Sin(t*(nap?1.48:2.47));
            double gx = nap?0:busy?.7*Sin(t*5):think?.7:x;
            double gy = nap?0:busy||focus?.65:think?-.8:y;
            double toss = hiss ? Math.Exp(-age*.97)*Sin(age*43) : 0;
            double up = (nap?1.4:3.1)*wave + (happy?5*Math.Abs(Sin(age*5)):hiss?4:0);
            double tilt = nap?-4:think?-11:focus?1:mood=="listening"?13:hiss?4+toss*4:
                mood=="drag"?7*Sin(age*6):happy?-5:8;
            double gape = nap||happy||think||focus||busy||mood=="error" ? 0 :
                mood=="speaking"?.6+.37*Sin(t*16)*Sin(t*5):
                hiss?1.12+.05*Sin(age*21):mood=="listening"?.23:.88+.07*wave;
            double blink=Math.Min(Math.Abs(t%9.8-3.58),Math.Abs(t%9.8-8.3));
            double open=nap||mood=="done" ? 0 : Math.Min(1,blink/.135)*(focus?.63:busy?.86:1);
            Oval(d,119,219,86,11,"@6F522710,34522710,00522710");
            Path(d,"M40,195 Q54,145 120,149 Q199,149 200,200 C191,226 46,227 40,195 Z",
                "8B5427,A96931,E8A966","875327",2);
            Oval(d,119,197,53,20,"@FFDE9C,FFE8BB,00FFE5AB");
            double step=busy?Math.Sin(t*12):happy?Math.Sin(age*7)*.56:0;
            Move(d,0,nap?13-up:-up);
            Turn(d,tilt+wave*1.2+gx*1.7,120,115);
            Move(d,gx*3+toss*2.6,gy*2);
            double ears=hiss?-16:nap?5:Sin(t*3.8)*2+Math.Pow(Math.Max(0,Sin(t*1.9)),30)*9;
            CatEar(d,false,ears); CatEar(d,true,ears*.75);
            d.DrawImage(CatCoat(),new Rect(0,0,240,240));
            Move(d,gx*3,gy*2);
            if(happy) {
                for(int side=-1;side<=1;side+=2) {
                    double cx=side<0?70:191;
                    Oval(d,cx,110,22,15,"@F2EF7A70,DEF77573,00FF9990");
                    for (int i=-1;i<=1;i++) {
                        Move(d,cx+6*i,109);
                        Path(d,"M-1,2 L2,-3",null,"FFF2D7",1.8); d.Pop();
                    }
                }
            }
            CatEye(d,96,76,1,-1,open,gx,gy);
            CatEye(d,171,79,.91,1,open,gx,gy);
            CatMuzzle(d,gape,t);
            d.Pop(); d.Pop(); d.Pop(); d.Pop();
            if (think) {
                Turn(d,-2+Sin(t*3)*2,59,192);
                Path(d,"M29,184 Q9,111 56,49 L86,55 Q60,109 80,183 C86,224 32,218 29,184 Z",
                    "FBD696,E4A05B,B9703C","814524",2.3);
                Path(d,"M28,116 L54,124 L26,130 Z M26,142 L47,150 L27,157 Z M28,165 L42,173 L30,181 Z","AE6127");
                CatPaw(d,71,48,-145);
                d.Pop();
            } else CatPaw(d,65,202-Math.Max(0,step)*17,-10-step*9);
            CatPaw(d,174,202+Math.Min(0,step)*17,10-step*9);
            CatSigns(d,age);
        }
    }
}
