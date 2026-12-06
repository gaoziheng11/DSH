# DSH 语音桌宠

运行在 Windows 上的 DeepSeek Harness 插件。当前是 **M0 基础工程**，提供 DSH 侧栏面板、插件 Host 连通检查、麦克风授权检查和系统输出试听。ASR、LLM 对话、TTS、人设、音色与独立浮窗按后续里程碑接入。

## 开发启动

在 PowerShell 中执行。需要 Node.js 22 或更新版本、npm、Git，以及用于联调的 DSH 桌面版。

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm ci
npm run check
npm pack
~~~

`npm run check` 依次执行类型检查、构建和冒烟检查。`npm pack` 生成可交给 DSH 安装的 `dsh-voice-pet-0.1.0.tgz`。

- 第一次看 TypeScript，按 [tree.md](tree.md) 的顺序读五个源码文件。
- 安装插件包、在 DSH 中检查按钮和定位错误，按 [开发手册](docs/development.md) 操作。
