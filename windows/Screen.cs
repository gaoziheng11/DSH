using System;
using System.Linq;
using System.Text;
using System.Threading;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;
using Point = System.Drawing.Point;

namespace PetWechat {
    sealed class ChannelException : Exception {
        public ChannelException(string message) : base(message) {}
    }

    // Coordinates throughout the detector are physical client pixels. Crops never leave this process.
    sealed class Screen : IDisposable {
        readonly Bitmap image;
        readonly byte[] pixels;
        readonly double scale;
        static OcrEngine engine;
        public readonly int Width, Height;
        public int D(double dp) { return (int)Math.Round(dp * scale); }

        public Screen(Bitmap bitmap, double dpiScale) {
            image = bitmap;
            scale = dpiScale;
            Width = image.Width;
            Height = image.Height;
            pixels = Bytes(image);
        }
        public void Dispose() { image.Dispose(); }

        static byte[] Bytes(Bitmap source) {
            Rectangle bounds = new Rectangle(0, 0, source.Width, source.Height);
            var data = source.LockBits(bounds, ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
            try {
                var raw = new byte[source.Width * source.Height * 4];
                Marshal.Copy(data.Scan0, raw, 0, raw.Length);
                return raw;
            } finally { source.UnlockBits(data); }
        }
        int Light(int x, int y) {
            var i = (y * Width + x) * 4;
            return (pixels[i] + 2 * pixels[i+1] + pixels[i+2]) / 4;
        }
        bool IsRed(int x, int y) {
            var i = (y * Width + x) * 4;
            return pixels[i+2] > 188 && pixels[i+1] < 129 && pixels[i] < 145 && pixels[i+2] - pixels[i+1] > 100;
        }

        // Continuous separators are much longer than edges of unrelated text or avatar images.
        public int Separator(bool vertical, int first, int last, int begin, int end, int expected) {
            int limit = vertical ? Width : Height;
            int gap = D(2);
            int best = -1;
            double max = 0;
            for (int n = Math.Max(first, gap); n < Math.Min(last, limit-gap); n++) {
                int hits = 0, total = 0;
                double contrast = 0;
                for (int t = begin; t < end; t += 4) {
                    int c = vertical ? Light(n,t) : Light(t,n);
                    int a = vertical ? Light(n-gap,t) : Light(t,n-gap);
                    int b = vertical ? Light(n+gap,t) : Light(t,n+gap);
                    int delta = Math.Max(Math.Abs(a-c), Math.Abs(b-c));
                    if (delta >= 5) { hits++; contrast += Math.Min(36, delta); }
                    total++;
                }
                if (hits < total * (vertical ? 0.49 : 0.83)) continue;
                double score = (hits + contrast / 45.0) / (1 + Math.Abs(n-expected) / (scale * 500));
                if (score > max) { max = score; best = n; }
            }
            return best;
        }

        public int ListEnd() {
            if (Width < D(650) || Height < D(390))
                throw new ChannelException("请展开微信聊天页，增大窗口并显示左侧会话列表。");
            int right = Separator(true, D(225), Math.Min(D(620), Width-D(320)), D(12), Height-D(12), D(310));
            if (right < 0) throw new ChannelException("未识别到微信会话栏，请显示聊天页并保持窗口展开。");
            return right;
        }

        // Only inspect the avatar's top-right strip. Red pixels in navigation buttons,
        // message text and broad red areas in an avatar must not become new messages.
        public bool HasRows(int rail) {
            int run = 0, count = 0, last = 0;
            for (int y = D(52); y < Height; y++) {
                int bg = Light(rail + D(6), y);
                int filled = 0;
                for (int i = 18; i < 50; i+=4) if (Math.Abs(Light(rail+D(i),y)-bg) > 18) filled++;
                if (filled >= 4) { run++; continue; }
                if (run >= D(28) && run <= D(55)) {
                    if (count > 0 && y-last >= D(52) && y-last < D(88)) return true;
                    last = y;
                    count++;
                }
                run = 0;
            }
            return false;
        }

        public IEnumerable<Rectangle> Badges(int rail) {
            int x0 = rail + D(29), x1 = rail + D(87);
            int y0 = D(48);
            int width = x1 - x0;
            bool[] visited = new bool[Height * width];
            var points = new Queue<Point>();
            for (int y = y0; y < Height-D(28); y++) {
                for (int x = x0; x < x1; x++) {
                    if (visited[y*width+x-x0] || !IsRed(x,y)) continue;
                    visited[y*width+x-x0] = true;
                    points.Enqueue(new Point(x,y));
                    int l = x, r = x, t = y, b = y, area = 0;
                    while (points.Count > 0) {
                        var p = points.Dequeue();
                        l = Math.Min(l,p.X); r = Math.Max(r,p.X);
                        t = Math.Min(t,p.Y); b = Math.Max(b,p.Y);
                        area++;
                        for (int j = Math.Max(y0,p.Y-1); j <= Math.Min(Height-1,p.Y+1); j++) {
                            for (int i = Math.Max(x0,p.X-1); i <= Math.Min(x1-1,p.X+1); i++) {
                                int k = j*width+i-x0;
                                if (visited[k] || !IsRed(i,j)) continue;
                                visited[k] = true;
                                points.Enqueue(new Point(i,j));
                            }
                        }
                    }
                    int w = r-l+1, h = b-t+1, center = (r+l)/2;
                    if (center < rail+D(43) || center > rail+D(71) || h < D(7) || h > D(24)
                        || w < h*.7 || w > h*2.25 || area < w*h*.36 || area > w*h*.94 || b+D(35) >= Height) continue;
                    yield return new Rectangle(l,t,w,h);
                }
            }
        }

        public string Signature(Rectangle box) {
            // A local change detector for a small area, never used for authentication.
            ulong value = 14695981039346656037UL;
            for (int y = box.Top; y < box.Bottom; y += 2)
                for (int x = box.Left; x < box.Right; x += 2) {
                    int k = (y * Width + x) * 4;
                    for (int c = 0; c < 3; c++) value = unchecked((value ^ (uint)(pixels[k+c] >> 3)) * 1099511628211UL);
                }
            return value.ToString("x16");
        }

        public bool SameRegion(Screen other, Rectangle box, bool tolerateCaret = false) {
            if (other.Width != Width || other.Height != Height || other.scale != scale) return false;
            int l = box.Right, r = box.Left;
            for (int y = box.Top; y < box.Bottom; y++) {
                for (int x = box.Left; x < box.Right; x++) {
                    int k = (y*Width+x)*4;
                    if (pixels[k] == other.pixels[k] && pixels[k+1] == other.pixels[k+1] && pixels[k+2] == other.pixels[k+2]) continue;
                    if (!tolerateCaret) return false;
                    l = Math.Min(x,l); r = Math.Max(x,r);
                    if (r-l > D(2)) return false;
                }
            }
            return true;
        }

        public bool Blank(Rectangle box) {
            int background = Light(box.Right-D(3), box.Bottom-D(3));
            int left = box.Right, right = box.Left;
            for (int y = box.Top; y < box.Bottom; y++) {
                for (int x = box.Left; x < box.Right; x++) {
                    if (Math.Abs(background-Light(x,y)) < 24) continue;
                    left = Math.Min(x,left);
                    right = Math.Max(x,right);
                    if (right-left > D(2)) return false;
                }
            }
            return true; // tolerate the blinking caret
        }

        public sealed class Word {
            public string Text;
            public int X, Y, Left, Right;
        }

        static OcrEngine Engine() {
            if (engine != null) return engine;
            var language = OcrEngine.AvailableRecognizerLanguages.FirstOrDefault(l => l.LanguageTag.StartsWith("zh-Hans"));
            if (language == null) throw new ChannelException("请在 Windows 语言设置中安装简体中文的光学字符识别组件。");
            engine = OcrEngine.TryCreateFromLanguage(language);
            if (engine == null) throw new ChannelException("Windows 中文识别暂不可用。");
            return engine;
        }

        public List<Word> Read(Rectangle region, double zoom = 3.1, bool normalizeBackground = false) {
            if (region.Width < 1 || region.Height < 1 || region.X < 0 || region.Y < 0
                || region.Right > Width || region.Bottom > Height) throw new ChannelException("微信页面布局发生变化，请重新连接。");
            var ocr = Engine();
            double factor = Math.Min(zoom / scale, (OcrEngine.MaxImageDimension-16.0)/Math.Max(region.Width,region.Height));
            int w = Math.Max(1,(int)(region.Width * factor)), h = Math.Max(1,(int)(region.Height * factor));
            const int pad = 8;
            using (var enlarged = new Bitmap(w+2*pad, h+2*pad, PixelFormat.Format32bppRgb)) {
                int background = Light(region.Left + 1, region.Top + 1);
                bool dark = background < 125;
                using (var g = Graphics.FromImage(enlarged)) {
                    g.Clear(dark ? Color.Black : Color.White);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.DrawImage(image, new Rectangle(pad,pad,w,h), region, GraphicsUnit.Pixel);
                }
                var raw = Bytes(enlarged);
                for (int i = 0; i < raw.Length; i+=4) {
                    int lum = (raw[i] + 2*raw[i+1] + raw[i+2])/4;
                    if (dark) lum = 255-lum + (normalizeBackground ? Math.Min(50, background) : 0);
                    byte b = (byte)Math.Max(0, Math.Min(255, (lum-210)*1.55+225));
                    raw[i] = raw[i+1] = raw[i+2] = b;
                }
                using (var writer = new Windows.Storage.Streams.DataWriter()) {
                    writer.WriteBytes(raw);
                    using (var bitmap = SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(), BitmapPixelFormat.Bgra8,
                        enlarged.Width, enlarged.Height, BitmapAlphaMode.Ignore)) {
                        var op = ocr.RecognizeAsync(bitmap);
                        while (op.Status == AsyncStatus.Started) Thread.Sleep(4);
                        var result = op.GetResults();
                        var words = new List<Word>();
                        foreach (var line in result.Lines) foreach (var word in line.Words) {
                            var b = word.BoundingRect;
                            words.Add(new Word { Text = word.Text,
                                Left = region.X + (int)((b.Left-pad)/factor), Right = region.X + (int)((b.Right-pad)/factor),
                                X = region.X + (int)((b.X+b.Width/2-pad)/factor),
                                Y = region.Y + (int)((b.Y+b.Height/2-pad)/factor) });
                        }
                        return words;
                    }
                }
            }
        }

        public static string Join(IEnumerable<Word> words) {
            var sb = new StringBuilder();
            foreach (var word in words) {
                if (sb.Length > 0 && word.Text.Length > 0 && sb[sb.Length-1] < 128 && word.Text[0] < 128
                    && Char.IsLetterOrDigit(sb[sb.Length-1]) && Char.IsLetterOrDigit(word.Text[0])) sb.Append(' ');
                sb.Append(word.Text);
            }
            return sb.ToString().Trim();
        }

        public string Preview(Rectangle region, bool title = false) {
            // Small UI fonts sometimes lose a glyph at one interpolation ratio.
            bool dark = Light(region.Left + 1, region.Top + 1) < 125;
            var scales = title ? new[] { 2.1, 2.7, 1.8, 2.4, 3.1 }
                : scale < 1.15 ? (dark ? new[] { 2.4, 2.0, 3.1, 2.1, 2.7 } : new[] { 1.7, 2.4, 2.1 })
                : new[] { 3.1, 2.7, 3.5, 2.4, 2.1 };
            var readings = new List<string>();
            foreach (double zoom in scales) {
                var value = Join(Read(region,zoom));
                if (readings.Contains(value)) return value;
                readings.Add(value);
            }
            return readings.OrderByDescending(v => v.Length).First();
        }
    }
}
