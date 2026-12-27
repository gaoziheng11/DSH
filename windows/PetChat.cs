using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Threading;

namespace DshPet {
    public sealed partial class PetWindow {
        readonly StackPanel messages = new StackPanel();
        readonly TextBox input = new TextBox { MaxLength = 2000, AcceptsReturn = true,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        readonly TextBlock status = new TextBlock { FontSize = 11, Foreground = Ink("#53758A"),
            TextTrimming = TextTrimming.CharacterEllipsis };
        readonly TextBlock placeholder = new TextBlock { Text = "和我说点什么…", IsHitTestVisible = false,
            Foreground = Ink("#728C9E"), VerticalAlignment = VerticalAlignment.Center };
        readonly ScrollViewer history = new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled };
        readonly TextBlock welcome = new TextBlock { Text = "有什么想和我聊的？", FontSize = 15,
            Foreground = Ink("#49738B"), HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center };
        Button send, clear;

        static SolidColorBrush Ink(string hex) {
            var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
            brush.Freeze();
            return brush;
        }

        static DropShadowEffect Shadow() {
            return new DropShadowEffect { Color = Color.FromRgb(22, 64, 97), ShadowDepth = 3,
                Direction = 270, BlurRadius = 14, Opacity = .22 };
        }

        static readonly ControlTemplate Rounded = (ControlTemplate)XamlReader.Parse(
            @"<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation'
                TargetType='Button'>
                <Border CornerRadius='11' Background='{TemplateBinding Background}'>
                  <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
                </Border>
              </ControlTemplate>");

        Button IconButton(string glyph, string label, Action action, bool primary = false) {
            var normal = primary ? Ink(accent) : Brushes.Transparent;
            var hover = Ink(primary ? "#055E91" : "#DDF0FC");
            var button = new Button { Content = glyph, ToolTip = label, FontSize = 15,
                FontFamily = new FontFamily("Segoe MDL2 Assets"), Cursor = Cursors.Hand,
                Width = 34, Height = 34, Template = Rounded, Background = normal,
                Foreground = primary ? Brushes.White : Ink("#37637A") };
            button.MouseEnter += delegate { button.Background = hover; };
            button.MouseLeave += delegate { button.Background = normal; };
            button.Click += delegate { action(); };
            return button;
        }

        Border BuildChat() {
            var frame = new Border { CornerRadius = new CornerRadius(21), Background = Ink("#F4FAFF"),
                BorderBrush = Ink("#CCE5F4"), BorderThickness = new Thickness(1), Effect = Shadow() };
            var panel = new DockPanel();
            frame.Child = panel;
            var header = new DockPanel { Margin = new Thickness(15, 13, 10, 11) };
            DockPanel.SetDock(header, Dock.Top);
            panel.Children.Add(header);
            var close = IconButton("\uE711", "收起聊天 (Esc)", () => SetChat(false));
            clear = IconButton("\uE74D", "清空对话", () => emit(new { type = "clear" }));
            DockPanel.SetDock(close, Dock.Right);
            DockPanel.SetDock(clear, Dock.Right);
            header.Children.Add(close);
            header.Children.Add(clear);
            var avatar = new PetArt(petId) { Width = 40, Height = 40 };
            avatar.FreezeFrame(.47);
            header.Children.Add(new Border { Background = Brushes.White, CornerRadius = new CornerRadius(20),
                Margin = new Thickness(0, 0, 9, 0), Child = avatar });
            var label = new StackPanel();
            label.Children.Add(new TextBlock { Text = petName, Foreground = Ink("#123954"), FontSize = 16,
                FontWeight = FontWeights.SemiBold });
            label.Children.Add(status);
            header.Children.Add(label);
            var bar = new Border { Background = Brushes.White, BorderThickness = new Thickness(1),
                BorderBrush = Ink("#C9DFEC"), CornerRadius = new CornerRadius(16),
                Margin = new Thickness(12, 9, 12, 12), Padding = new Thickness(12, 7, 7, 7) };
            DockPanel.SetDock(bar, Dock.Bottom);
            panel.Children.Add(bar);
            var editor = new DockPanel();
            bar.Child = editor;
            send = IconButton("\uE724", "发送", Submit, true);
            DockPanel.SetDock(send, Dock.Right);
            editor.Children.Add(send);
            var field = new Grid { Margin = new Thickness(0, 0, 8, 0) };
            editor.Children.Add(field);
            input.Background = Brushes.Transparent;
            input.BorderThickness = new Thickness(0);
            input.Foreground = Ink("#183F58");
            input.FontSize = 14;
            input.VerticalContentAlignment = VerticalAlignment.Center;
            input.TextWrapping = TextWrapping.Wrap;
            input.MaxHeight = 88;
            input.GotKeyboardFocus += delegate { bar.BorderBrush = Ink("#3199C8"); };
            input.LostKeyboardFocus += delegate { bar.BorderBrush = Ink("#C9DFEC"); };
            input.TextChanged += delegate {
                placeholder.Visibility = input.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            };
            input.PreviewKeyDown += delegate(object s, KeyEventArgs e) {
                if (e.Key == Key.Enter && Keyboard.Modifiers == ModifierKeys.None) {
                    e.Handled = true;
                    if (!busy) Submit();
                }
            };
            field.Children.Add(input);
            field.Children.Add(placeholder);
            var body = new Grid { Margin = new Thickness(14, 0, 14, 0) };
            body.Children.Add(welcome);
            history.Content = messages;
            body.Children.Add(history);
            panel.Children.Add(body);
            RefreshChat();
            return frame;
        }

        internal void SetChat(bool show) {
            chatting = show;
            replyUntil = 0;
            if (show) Wake();
            Dismiss();
            RefreshChat();
            if (show && IsVisible) {
                Activate();
                Dispatcher.BeginInvoke(DispatcherPriority.Input, new Action(delegate {
                    if (chatting) { input.Focus(); history.ScrollToBottom(); }
                }));
            }
        }

        void Submit() {
            if (busy) { emit(new { type = "cancel" }); return; }
            var text = input.Text.Trim();
            if (text == "") { input.Focus(); return; }
            Wake();
            input.Clear();
            AddMessage(text, true, false);
            busy = true;
            replyUntil = 0;
            RefreshChat();
            emit(new { type = "ask", text });
            input.Focus();
        }

        void AddMessage(string text, bool self, bool error) {
            var line = new TextBox { Text = text, IsReadOnly = true, IsTabStop = false,
                FontSize = 14, TextWrapping = TextWrapping.Wrap, BorderThickness = new Thickness(0),
                Foreground = self ? Brushes.White : Ink(error ? "#A44229" : "#193C54"),
                Background = Brushes.Transparent, Padding = new Thickness(0) };
            TextBlock.SetLineHeight(line, 22);
            var block = new Border { Child = line, Padding = new Thickness(10, 7, 10, 8),
                Margin = new Thickness(0, 5, 0, 5), MaxWidth = 265,
                HorizontalAlignment = self ? HorizontalAlignment.Right : HorizontalAlignment.Left,
                Background = self ? Ink(accent) : Ink(error ? "#FFF0E9" : "#FFFFFF"),
                CornerRadius = self ? new CornerRadius(15, 15, 4, 15) : new CornerRadius(15, 15, 15, 4) };
            messages.Children.Add(block);
            if (messages.Children.Count > 80) messages.Children.RemoveAt(0);
            history.ScrollToBottom();
        }

        void RefreshChat() {
            welcome.Visibility = messages.Children.Count == 0 && !busy ? Visibility.Visible : Visibility.Collapsed;
            clear.IsEnabled = !busy && messages.Children.Count > 0;
            clear.Opacity = clear.IsEnabled ? 1 : .4;
            status.Text = chatting && until > 0 ? hint.Text : busy ? "正在思考…" : (leader.Length == 0 ? "随时在这里" : leader)
                + (model.Length == 0 ? "" : "  ·  " + model);
            status.ToolTip = status.Text;
            send.Content = busy ? "\uE71A" : "\uE724";
            send.ToolTip = busy ? "停止生成" : "发送 (Enter) · 换行 (Shift+Enter)";
        }

        static void AddOption(ContextMenu menu, string title, string glyph, Action action) {
            var item = new MenuItem { Header = title, Padding = new Thickness(8, 7, 14, 7),
                Icon = new TextBlock { Text = glyph, FontFamily = new FontFamily("Segoe MDL2 Assets"),
                    Foreground = Ink("#0A79A4") } };
            item.Click += delegate { action(); };
            menu.Items.Add(item);
        }

        void ShowMenu() {
            pendingTap = 0;
            lastTouch = clock.ElapsedMilliseconds;
            var menu = new ContextMenu { FontFamily = FontFamily, FontSize = 13, Foreground = Ink("#204961"),
                Background = Ink("#F8FCFF"), Padding = new Thickness(5), BorderBrush = Ink("#C3DFEF"),
                Placement = System.Windows.Controls.Primitives.PlacementMode.MousePoint };
            AddOption(menu, chatting ? "收起聊天" : "和" + petName + "聊天", "\uE8BD", () => SetChat(!chatting));
            AddOption(menu, trick, "\uE734", Perform);
            if (!calm && CanRelax(true)) {
                // Opening the menu counts as input, which can stop an automatic
                // round before the click. Keep the command tied to its label.
                bool start = gameUntil == 0;
                AddOption(menu, start ? "玩一局接星星" : "收起接星星", "\uE7C1", () => SetGame(start));
            }
            if (petId == "deepseek") {
                AddOption(menu, "转个身", "\uE7AD", TurnAround);
                AddOption(menu, "递杯茶", "\uE8A3", OfferTea);
            }
            AddOption(menu, focus > 0 ? "结束专注" : "专注 25 分钟", "\uE916",
                () => emit(new { type = "focus", enabled = focus <= 0 }));
            AddOption(menu, sleeping ? "唤醒" + petName : "让" + petName + "休息", "\uE708",
                () => emit(new { type = "sleep", enabled = !sleeping }));
            AddOption(menu, Topmost ? "取消置顶" : "始终置顶", Topmost ? "\uE73E" : "\uE718",
                () => emit(new { type = "topmost", enabled = !Topmost }));
            menu.Items.Add(new Separator());
            AddOption(menu, "唤回 DSH", "\uE80F", delegate {
                if (!PetHost.OpenDsh()) Notice("请从任务栏或托盘打开 DSH。", "attention", 5000);
            });
            AddOption(menu, "隐藏" + petName, "\uE738", () => emit(new { type = "hide" }));
            menu.IsOpen = true;
        }
    }
}
