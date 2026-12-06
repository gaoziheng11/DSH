# 开发手册

## 当前阶段

工程暂以 Windows 桌面版 DSH `0.2.2-rc.5`（安装程序文件版本 `0.2.2.0`）为兼容目标。桌宠的控制界面运行在 DSH 客户端，Host 插件处理本地接口。当前路由为 `GET /voice-pet/v1/health`，返回固定的插件名和就绪状态。该接口仅代表 Host 已加载。

「检查麦克风」请求系统权限，拿到有效轨道后立即释放，当前不会录制、保存或发送声音。「播放测试音」通过系统默认输出播放短提示音。按钮显示成功后，仍要以自己实际听到的声音判断输出设备。

## 本地开发与自动检查

在 PowerShell 中操作。Node.js 负责执行构建脚本，npm 安装开发依赖，TypeScript 检查类型，esbuild 从 `src` 生成 DSH 可加载的两份 JavaScript。

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm ci
npm run check
~~~

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按已提交的 `package-lock.json` 安装开发依赖 |
| `npm run typecheck` | 检查 TypeScript，定位到源码文件和行 |
| `npm run build` | 生成 `dist/host.js` 与 `dist/client.js` |
| `npm run smoke` | 用真实 Node HTTP 验证 Host 路由，用模拟 DSH 载入器验证浏览器入口、侧栏点击和 React 静态渲染，需要先构建 |
| `npm run check` | 依次完成类型检查、构建和冒烟检查 |
| `npm pack` | 自动重建并生成本地插件包 |

## 已验证的基线

本机通过类型检查、构建、自动冒烟和 tarball 检查。用当前 DSH 安装包的 CLI 在临时用户目录安装 tarball，启动隔离的 Web profile，再在 Chrome 无界面窗口验证侧栏、面板和 Host 请求。浏览器音频测试使用模拟麦克风和静音输出。桌面 profile、物理设备和最小化行为按下节继续验收。

## 安装到 DSH 桌面版联调

自动检查覆盖构建和主要接口。真实 DSH 的装载、麦克风权限和 Windows 音频输出需要在桌面客户端按下列步骤验收。首次使用应先打开过 DSH 初始化桌面 profile，然后从菜单或托盘完全退出程序。

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm run check
npm pack
$dshCli = 'F:\DeepseekHarnessWindows\resources\runtime\cli\bin\dsh.cmd'
$pluginPackage = (Resolve-Path -LiteralPath '.\dsh-voice-pet-0.1.0.tgz').Path
& $dshCli plugin --profile desktop add $pluginPackage
~~~

上面的 `dsh.cmd` 路径按当前机器填写。换电脑时修改为实际安装位置。随桌面版附带的 CLI 可管理 `desktop` profile。

1. 重新打开 DSH，确认侧栏出现「语音桌宠」。如果侧栏只显示常用入口，到侧栏的「更多」里找。
2. 打开面板，点击「检查 Host」，预期显示「插件 Host 已连接」。
3. 点击「检查麦克风」，允许访问，预期显示已打开并释放设备。再检查主动拒绝、没有麦克风或系统禁止访问时的提示。
4. 点击「播放测试音」，确认听到短音。测试内置扬声器和耳机时，先把 Windows 默认输出设备切到对应设备。
5. 切换到其他面板再返回，确认页面能正常打开。播音中切换面板，确认短音及时停止。退出或停用之后核对麦克风未被持续占用。
6. 升级时重新运行检查与打包。更改包版本后修改命令中的 tarball 文件名，再用 DSH 的插件管理页或对应 CLI 更新。

完全退出 DSH 后，可用 `& $dshCli plugin --profile desktop remove dsh-voice-pet` 卸载测试包。安装与管理流程见 DSH 官方说明。 [打包与安装插件](https://deepseek-harness.github.io/deepseek-harness/develop/basic/publish) · [桌面 CLI 及 profile 管理](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)

## 调试顺序

| 现象 | 先看哪里 |
| --- | --- |
| DSH 找不到插件 | 检查插件是否装进 `desktop` profile，是否重开过 DSH，再核对 `package.json` 和 `cordis.patch.yml` |
| 插件有记录但没有侧栏入口 | 在 DSH 开发者工具查看客户端错误，核对 `src/client/index.ts` 的槽位和 `scripts/build.mjs` 的客户端包格式 |
| 侧栏正常，检查 Host 失败 | 在开发者工具查看 `/voice-pet/v1/health` 的状态码和内容，核对 `src/host/index.ts` 的路由注册 |
| 麦克风失败或听不到测试音 | 查看结果文本，再检查 Windows 隐私权限、默认输入与输出设备，以及 `src/client/audio-check.ts` |
| 改了源码，DSH 看起来还是旧版 | 先确认重新构建和打包，检查已安装版本，然后完全退出并重开 DSH |

## 下一阶段从哪里改

优先在真实 DSH 通过上述检查。之后从 `src/client/audio-check.ts` 验证过的音频入口扩展 PCM 采集和播放模块，在 `src/host/index.ts` 注册会话接口，添加独立的会话与模型模块。先用固定音频闭环验证结束、取消和重复提交，再接本机 ASR/TTS 和 DSH LLM。人设、音色与浮窗延续同一会话接口。

本机原方案见相邻项目目录。 [DSH 纯软件语音桌宠技术实现路线](../../工程文档/06-DSH纯软件语音桌宠技术实现路线.md)
