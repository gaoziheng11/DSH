using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace DshPet {
    static class PetFixtures {
        internal static void Check(bool ok, string reason) {
            if (!ok) throw new InvalidOperationException(reason);
        }

        internal static void Render(FrameworkElement visual, string name, int scale) {
            // Match WPF's text rasterization density to the exported image.
            VisualTreeHelper.SetRootDpi(visual, new DpiScale(scale, scale));
            var bounds = new Size(visual.Width, visual.Height);
            visual.Measure(bounds);
            visual.Arrange(new Rect(bounds));
            visual.UpdateLayout();
            int width = (int)Math.Ceiling(bounds.Width * scale);
            int height = (int)Math.Ceiling(bounds.Height * scale);
            var bitmap = new RenderTargetBitmap(width, height, 96 * scale, 96 * scale, PixelFormats.Pbgra32);
            bitmap.Render(visual);
            var pixels = new byte[width * height * 4];
            bitmap.CopyPixels(pixels, width * 4, 0);
            int visible = 0;
            for (int i = 3; i < pixels.Length; i += 4) if (pixels[i] > 128) visible++;
            Check(visible > width * height / 12 && pixels[3] == 0, "Empty or opaque image: " + name);
            var png = new PngBitmapEncoder();
            png.Frames.Add(BitmapFrame.Create(bitmap));
            using (var file = File.Create(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, name))) png.Save(file);
        }

        static string Signature(string id) {
            return id == "cat" ? "hiss" : id == "penguin" ? "waddle" : "smug";
        }

        static void CheckFrames(string id) {
            const int n = 100;
            var art = new PetArt(id) { Width = n, Height = n };
            var bounds = new Size(n, n);
            art.Measure(bounds);
            art.Arrange(new Rect(bounds));
            var bitmap = new RenderTargetBitmap(n, n, 96, 96, PixelFormats.Pbgra32);
            var pixels = new byte[n * n * 4];
            var moods = new List<string> { "idle", "happy", "sleep", "focus", "working", "thinking", "listening",
                "speaking", "done", "attention", "error", "drag", Signature(id) };
            if (id == "deepseek") {
                var unique = new HashSet<BitmapSource>();
                foreach (string name in Xiaolan.Names) {
                    var img = Xiaolan.Frame(name).Image;
                    Check(img.IsFrozen && img.PixelWidth == 512 && img.PixelHeight == 512, "Invalid sprite " + name);
                    Check(unique.Add(img) && Xiaolan.Frame(name).Image == img, "Missing or uncached sprite " + name);
                    if (!moods.Contains(name)) moods.Add(name);
                }
                Check(unique.Count == 24 && moods.Count == 24, "Incomplete Xiaolan manifest");
                moods.Add("turn");
                var sequence = new[] { "left", "step-left", "back", "step-right", "right", "hello" };
                for (int i=0; i<sequence.Length; i++)
                    Check(Xiaolan.Pose("turn", i*.38 + .1, false) == sequence[i], "Incorrect turn sequence");
                Check(Xiaolan.Pose("idle", 3.2, false) == "eyes-closed" && Xiaolan.Pose("idle", 3.4, false) == "idle",
                    "Blink missing");
                Check(Xiaolan.Pose("idle", 3.2, true) == "idle" && Xiaolan.Pose("turn", 1.0, true) == "hello",
                    "Reduced motion must suppress automatic pose changes");
            }
            moods.Add("game");
            foreach (var mood in moods) for (int frame = 0; frame < 48; frame++) {
                art.Pose(mood, Math.Sin(frame), Math.Cos(frame), false);
                art.FreezeFrame(frame * (mood == "game" ? .227 : .179));
                art.UpdateLayout();
                bitmap.Clear();
                bitmap.Render(art);
                bitmap.CopyPixels(pixels, n * 4, 0);
                int opaque = 0;
                for (int i = 0; i < n * n; i++) {
                    byte alpha = pixels[i * 4 + 3];
                    if (alpha > 200) opaque++;
                    if (alpha > 8 && (i % n == 0 || i % n == n - 1 || i / n == 0 || i / n == n - 1))
                        throw new Exception(id + " " + mood + " clipped frame " + frame + " at " + (i % n) + "," + (i / n));
                }
                Check(opaque > (mood == "game" ? 760 : 1200), "Missing art on " + id + "/" + mood);
            }
            Console.WriteLine(id + " passed " + moods.Count * 48 + " frames at 100 px.");
        }

        [STAThread]
        static int Main(string[] args) {
            try {
                // Keep previews independent of the current cursor and animation time.
                var ids = new[] { "cat", "penguin", "deepseek" };
                foreach (var id in ids) {
                    var art = new PetArt(id) { Width = 364, Height = 364 };
                    art.Pose(id == "deepseek" ? "hello" : "idle", -.16, -.08, false);
                    art.FreezeFrame(.55);
                    Render(art, "desktop-pet-" + id + ".png", 1);
                    if (args.Length == 1 && args[0] == "--test") {
                        art.Pose("game", 0, 0, false);
                        art.FreezeFrame(5.6);
                        Render(art, "pet-game-" + id + ".png", 1);
                    }
                }
                if (args.Length == 1 && args[0] == "--test") {
                    foreach (var id in ids) CheckFrames(id);
                    var app = new Application();
                    foreach (var id in ids) PetWindow.ExerciseOffline(id);
                    app.Shutdown();
                    Console.WriteLine("Desktop pet WPF fixtures passed (off-screen).");
                }
                return 0;
            } catch (Exception ex) {
                Console.Error.WriteLine(ex);
                return 1;
            }
        }
    }

    // Test-only access to the real controls. This partial is never linked into
    // desktop-pet.exe. All host messages and replies are local fixture data.
    public sealed partial class PetWindow {
        static readonly JavaScriptSerializer codec = new JavaScriptSerializer();

        static Dictionary<string, object> Packet(object data) {
            return codec.Deserialize<Dictionary<string, object>>(codec.Serialize(data));
        }

        internal static void ExerciseOffline(string id) {
            var events = new Queue<Dictionary<string, object>>();
            var pet = new PetWindow(id, data => events.Enqueue(Packet(data)));
            pet.ExerciseControls(events);
            PetFixtures.Check(!pet.IsVisible && new WindowInteropHelper(pet).Handle == IntPtr.Zero,
                "Fixture must not create a desktop window");
        }

        static void Click(Button button) {
            PetFixtures.Check(button.IsEnabled, "Button unexpectedly disabled");
            button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        }

        void ExerciseControls(Queue<Dictionary<string, object>> events) {
            Action<object> receive = data => Receive(Packet(data));
            Func<string, Dictionary<string, object>> expect = type => {
                var item = events.Dequeue();
                PetFixtures.Check((string)item["type"] == type, "Expected " + type);
                return item;
            };
            Action<string, string> turn = (question, reply) => {
                input.Text = " " + question + " ";
                Click(send);
                PetFixtures.Check((string)expect("ask")["text"] == question && input.Text == ""
                    && busy && !clear.IsEnabled, "Question failed to enter generation");
                receive(new { type = "reply", text = reply });
                PetFixtures.Check(!busy && clear.IsEnabled, "Reply failed to finish generation");
            };
            receive(new { type = "state", leader = "主代理", model = "DeepSeek", topmost = false,
                size = 148, sleeping = false, focusSeconds = 0, busy = false, mood = "idle" });
            PetFixtures.Check(AllowsTransparency && !ShowInTaskbar && !Topmost && !ShowActivated
                && WindowStyle == WindowStyle.None, "Unexpected desktop chrome");
            PetFixtures.Check(bubble.Visibility == Visibility.Visible && input.MaxLength == 2000, "Startup state");
            double anchorX = Left + Canvas.GetLeft(handle), anchorY = Top + Canvas.GetTop(handle);
            if (petId == "deepseek") {
                PetFixtures.Check(flash == "hello", "Xiaolan did not wave at startup");
                foreach (var expected in new[] { "happy", "shy", "praise", "pout", "hello" }) {
                    PetHead();
                    PetFixtures.Check(flash == expected, "Unexpected touch reaction");
                }
                TurnAround();
                PetFixtures.Check(flash == "turn", "Turn not wired");
                OfferTea();
                PetFixtures.Check(flash == "break", "Tea not wired");
            }
            Perform();
            PetFixtures.Check(flash == signature && hint.Text == reaction && Title.StartsWith(petName),
                "Wrong character response");
            SetChat(true);
            PetFixtures.Check(chat.Visibility == Visibility.Visible && bubble.Visibility == Visibility.Collapsed
                && Math.Abs(Left + Canvas.GetLeft(handle) - anchorX) < 1
                && Math.Abs(Top + Canvas.GetTop(handle) - anchorY) < 1, "Opening chat moved the art");
            input.Text = "   ";
            Click(send);
            PetFixtures.Check(events.Count == 0 && !busy, "Empty question should be ignored");
            turn("论文写到结果这段，卡住了。", "先挑一张图吧。如果只能说一句，你会怎么描述它？");
            turn("缺陷越深，温差信号出现得越晚。", "这句就能做开头。再挑两个深度，把各自的时间写在旁边。");
            if (petId == "deepseek") PetFixtures.Check(replyMood == "speaking" && replyUntil > 0, "Chat did not animate");
            PetFixtures.Check(messages.Children.Count == 4, "Conversation history dropped a turn");
            art.Pose("happy", 0, 0, false);
            art.FreezeFrame(.62);
            PetFixtures.Render(surface, "pet-chat-" + petId + ".png", 2);

            input.Text = "取消这次测试";
            Click(send);
            expect("ask");
            Click(send);
            expect("cancel");
            SetChat(false);
            const string privateText = "这段回复只能出现在聊天里";
            receive(new { type = "reply", text = privateText, error = true });
            PetFixtures.Check(!busy && chat.Visibility == Visibility.Collapsed
                && bubble.Visibility == Visibility.Visible && !hint.Text.Contains(privateText),
                "A collapsed notification exposed the chat reply");
            SetChat(true);
            input.Text = "未发送的草稿";
            Click(clear);
            expect("clear");
            receive(new { type = "clear" });
            PetFixtures.Check(messages.Children.Count == 0 && input.Text == "" && !clear.IsEnabled, "Clear chat");
            SetChat(false);
            receive(new { type = "state", sleeping = true, topmost = true, calm = true });
            SetChat(true);
            PetFixtures.Check(!(bool)expect("sleep")["enabled"] && !sleeping && Topmost && calm, "Wake on chat");
            SetChat(false);
            receive(new { type = "home" });
            var position = expect("position");
            PetFixtures.Check(Convert.ToDouble(position["x"]) == x && Convert.ToDouble(position["y"]) == y,
                "Home should report the saved screen coordinates");
            receive(new { type = "state", focusSeconds = 1500, calm = false });
            receive(new { type = "bubble", text = "先写这一段吧。到点了，我会提醒你伸伸腰。", mood = "focus" });
            receive(new { type = "state", focusSeconds = 1499 });
            PetFixtures.Check(timerBadge.Visibility == Visibility.Visible && countdown.Text.Contains("24:59")
                && bubble.Visibility == Visibility.Visible, "Focus reminder or timer missing");
            art.Pose("focus", -.24, -.3, false);
            art.FreezeFrame(.53);
            PetFixtures.Render(surface, "pet-focus-" + petId + ".png", 2);
            if (petId == "deepseek")
                PetFixtures.Check(art.ActualHeight + timerBadge.DesiredSize.Height <= size + 1, "Timer overlaps Xiaolan");
            PetFixtures.Check(hint.ActualHeight >= 40 && Canvas.GetLeft(bubble) + bubble.ActualWidth <= surface.Width
                && Canvas.GetTop(bubble) + bubble.ActualHeight <= Canvas.GetTop(handle) + 1, "Wrapped bubble clipped");
            receive(new { type = "state", focusSeconds = 0 });
            PetFixtures.Check(timerBadge.Visibility == Visibility.Collapsed && events.Count == 0, "Focus cleanup");
            Dismiss();
            PetFixtures.Check(idleMode == "keep" && LeisurePose(lastTouch+180001) == "sleep", "Legacy doze changed");
            SetGame(true);
            PetFixtures.Check(LeisurePose(clock.ElapsedMilliseconds) == "game" &&
                LeisurePose(gameUntil) == null, "One-shot game did not finish");
            SetGame(false);
            PetFixtures.Check(gameUntil == 0, "Stopping an expired game restarted it");
            SetGame(true);
            receive(new { type = "state", focusSeconds = 20 });
            PetFixtures.Check(gameUntil == 0 && !CanRelax(), "Focus did not interrupt game");
            receive(new { type = "state", focusSeconds = 0, idleMode = "nap", idleMinutes = 1 });
            PetFixtures.Check(idleMinutes == 1 && AwayPose(60001,true) == "sleep" && !sleeping &&
                AwayPose(60002,false) == null, "Automatic nap did not wake on new input");
            receive(new { type = "state", idleMode = "play" });
            PetFixtures.Check(AwayPose(61000,true) == "game" && AwayPose(61000+PetArt.GameDuration,true) == "idle"
                && AwayPose(nextRound,true) == "game" && AwayPose(nextRound+1,false) == null, "Play/rest cycle");
            receive(new { type = "state", calm = true });
            SetGame(true);
            PetFixtures.Check(AwayPose(61000,true) == null && gameUntil == 0, "Calm mode animated");
            receive(new { type = "state", idleMode = "auto" });
            PetFixtures.Check(AwayPose(62000,true) == "sleep", "Calm auto should nap");
            receive(new { type = "state", calm = false, sleeping = true });
            SetGame(true);
            PetFixtures.Check(sleeping && gameUntil == 0 && !CanRelax(), "Game overrode manual sleep");
            receive(new { type = "state", sleeping = false, mood = "working" });
            PetFixtures.Check(!CanRelax() && events.Count == 0, "Game interrupted work or sent input data");
        }
    }
}
