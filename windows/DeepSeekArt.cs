using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace DshPet {
    // The desktop process and client use the same list of pose IDs. Only the
    // metadata is embedded. PNGs are loaded relative to the installed executable.
    internal static class Xiaolan {
        sealed class Atlas {
            public Dictionary<string, Sprite> frames { get; set; }
        }
        internal sealed class Sprite {
            public int[] bounds { get; set; }
            internal BitmapSource Image;
        }
        static readonly Dictionary<string, Sprite> frames;
        static Xiaolan() {
            using (var stream = typeof(Xiaolan).Assembly.GetManifestResourceStream("DshPet.Xiaolan.json"))
            using (var reader = new StreamReader(stream))
                frames = new JavaScriptSerializer().Deserialize<Atlas>(reader.ReadToEnd()).frames;
        }
        internal static IEnumerable<string> Names { get { return frames.Keys; } }

        // The WPF dispatcher is the only reader. Release the file handle before
        // drawing; the menu avatar and the main character share the frozen image.
        internal static Sprite Frame(string name) {
            Sprite sprite;
            if (!frames.TryGetValue(name, out sprite)) {
                if (name == "idle") throw new InvalidDataException("Missing idle pose");
                return Frame("idle");
            }
            if (sprite.Image != null) return sprite;
            var path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "assets", "xiaolan", "sprites", name + ".png");
            try {
                var bitmap = new BitmapImage();
                using (var stream = File.OpenRead(path)) {
                    bitmap.BeginInit();
                    bitmap.CacheOption = BitmapCacheOption.OnLoad;
                    bitmap.StreamSource = stream;
                    bitmap.EndInit();
                }
                bitmap.Freeze();
                sprite.Image = bitmap;
            } catch (IOException) { if (name == "idle") throw; return Frame("idle"); }
              catch (FileFormatException) { if (name == "idle") throw; return Frame("idle"); }
            return sprite;
        }

        internal static bool Animated(string mood) {
            switch (mood) {
                case "idle": case "turn": case "hello": case "praise": case "done":
                case "working": case "drag": case "error": case "thinking": case "sleep":
                case "happy": case "speaking": return true;
                default: return false;
            }
        }

        internal static string Pose(string mood, double age, bool calm) {
            if (calm) return mood == "turn" ? "hello" : mood;
            // A short turn in place, with a separate profile and step on each
            // side. Keep the widget and its hit area where the user placed them.
            if (mood == "turn") {
                if (age < .34) return "left";
                if (age < .72) return "step-left";
                if (age < 1.16) return "back";
                if (age < 1.54) return "step-right";
                if (age < 1.88) return "right";
                return "hello";
            }
            if (mood == "idle") {
                double cycle = age % 9.6;
                if ((cycle >= 3.12 && cycle < 3.30) || (cycle >= 7.56 && cycle < 7.76)) return "eyes-closed";
            }
            return mood;
        }
    }

    public sealed partial class PetArt {
        string lastSprite;
        bool XiaolanNeedsFrame(double age) {
            if (mood == "idle") return Xiaolan.Pose(mood, age, calm) != lastSprite;
            if (age > 3 && (mood == "hello" || mood == "done" || mood == "error" || mood == "praise" || mood == "turn")) {
                timer.Stop();
                time.Stop();
            }
            return true;
        }

        void DrawDeepSeek(DrawingContext d, double t, double age) {
            string pose = mood == "game" ? GamePose(age) : Xiaolan.Pose(mood, age, calm);
            lastSprite = pose;
            var frame = Xiaolan.Frame(pose);
            var box = frame.bounds;
            // Normalize each drawing to its own visible center and foot line.
            // Never stretch individual frames or move the underlying window.
            double unit = 220.0 / 512, baseline = 226;
            double dx = 0, lift = 0;
            bool stepping = pose == "step-left" || pose == "step-right";
            if (!calm) {
                if (pose == "done") {
                    double jump = Math.Min(1, age / .65);
                    lift = 6 + 13 * 4 * jump * (1 - jump);
                } else if (pose == "drag") {
                    lift = 9;
                    dx = 2.5 * Sin(age * 5);
                } else if (pose == "error") {
                    dx = 4 * Math.Exp(-age * 2.2) * Sin(age * 24);
                } else if (stepping && mood == "turn") {
                    double phase = (age - (pose == "step-left" ? .34 : 1.16)) / .38;
                    lift = 6 * Sin(phase * Math.PI);
                    dx = (pose == "step-left" ? -6 : 6) * Sin(phase * Math.PI);
                } else if (pose == "hello" || pose == "praise") {
                    lift = 4 * Math.Max(0, Sin(age * 8)) * Math.Exp(-age);
                }
            }
            if (pose != "drag") Oval(d,120,226,69-lift,8,"@5723479B,1B3856A1,003856A1");
            double left = 120 + dx - (box[0] + box[2] / 2.0) * unit;
            double top = baseline - lift - (box[1] + box[3]) * unit;
            d.DrawImage(frame.Image, new Rect(left, top, unit * 512, unit * 512));
            if (pose=="thinking" || pose=="happy" || pose=="speaking") Accents(d,age);
            if (calm) return;
            if (pose == "sleep") {
                double phase = (t * .29) % 1;
                d.PushOpacity(Sin(phase * Math.PI));
                Oval(d,58-phase*10,65-phase*28,3+phase*3,3+phase*3,"C3EFFF,5298DB","F4FBFF",1.4);
                d.Pop();
            }
            if (pose == "working") {
                for (int i=0; i<3; i++)
                    Oval(d,101+i*8,168,2,2,Sin(t*6-i*1.9) > 0 ? "DBF9FF" : "6290CC");
            }
        }
    }
}
