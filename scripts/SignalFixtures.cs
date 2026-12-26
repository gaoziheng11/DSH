using System;
using System.IO;
using System.Text;

namespace PetWechat {
    // Tests route synthetic events through the filter. No shell listener is started.
    static class SignalFixtures {
        static void Check(bool value, string name) {
            if (!value) throw new Exception(name);
        }

        static void Main() {
            var filter = new SignalFilter();
            var window = new IntPtr(123);
            var flash = new IntPtr(0x8006);
            Func<IntPtr, string> unexpected = h => { throw new Exception("unrelated window lookup"); };
            Check(!filter.Accept(new IntPtr(6), window, 0, unexpected), "redraw");
            Check(!filter.Accept(new IntPtr(0x8004), window, 0, unexpected), "activation");
            Check(!filter.Accept(flash, IntPtr.Zero, 0, unexpected), "empty handle");
            foreach (var name in new [] { null, "", "WeChatAppEx.exe", "Weixin.exe.bak", "WXWork.exe", "OtherWeChat.exe" })
                Check(!filter.Accept(flash, window, 0, h => name), "ignored process");
            Func<IntPtr, string> weixin = h => h == window ? "WEIXIN.EXE" : null;
            Check(filter.Accept(flash, window, 0, weixin), "first flash");
            foreach (var pulse in new [] { 310, 620, 1245, 1870, 2495 })
                Check(!filter.Accept(flash, window, pulse, weixin), "repeated pulse");
            Check(!filter.Accept(flash, window, 4800, h => "other.exe"), "different app");
            Check(filter.Accept(flash, window, 5000, h => "WeChat.exe"), "new flash after quiet");
            foreach (var input in new [] { "", "\n", "\r\n", "close\n", "no newline" }) {
                using (var stream = new MemoryStream(Encoding.ASCII.GetBytes(input))) {
                    WeChatSignal.WaitForClose(stream);
                    Check(stream.Position == (input == "\r\n" ? 1 : input.Length), "stdin termination");
                }
            }
            Console.WriteLine("WeChat signal fixtures passed: process filter, flash grouping, stdin close and EOF.");
        }
    }
}
