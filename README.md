# DSH 语音桌宠

运行在 Windows 上的 DeepSeek Harness 插件。支持免按键的连续语音对话、手动录音、人格提示词和本机时间查询。

仓库在 <https://github.com/xixizeze/DSH>。

在 DSH 侧栏打开「语音桌宠」，选择模型，点击「开启连续对话」。桌宠检测到你说完就开始处理并回答，播报完继续听。右侧可设置「说话打断播报」，默认为开启。点击「关闭连续对话」释放麦克风。

也可点击「开始录音」，说完后点击「结束并发送」。两种模式都已移除 15 秒自动提交，较长的录音会分段识别，再合成一轮对话。识别和合成可分别选择本机或 DeepSeek 云端，语音设置中也可以切换回复音色。

选用本机 ASR 或 TTS 时，「本机推理加速」会显示可用设备。Windows x64 上的兼容 NVIDIA 显卡可以安装 CUDA 组件和浮点权重，装好后自动使用。发生驱动、库或显存错误时会回退到 CPU。详情见[开发手册](docs/development.md)。

在「语音设置 → 思考等级」可按模型选择。默认跟随 DSH，日常语音可以试「低」或「关闭」以缩短模型等待。连续对话显示「正在聆听」时也可切换，下一次提交生效。

在右侧展开「人格提示词」并保存。桌宠会参考当前对话最近 6 轮。要换话题可以点「开启新对话」，已保存的人格仍会使用。

## 开发与安装

在 PowerShell 中执行。需要 Node.js 22 或更新版本、npm、Git、支持 `tarfile` 安全过滤的 Python 3.11 或更新版本，以及用于联调的 DSH 桌面版。

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm ci
npm run setup:models
npm run check
npm run smoke -- --speech
npm pack
~~~

`npm pack` 生成 `dsh-voice-pet-0.7.1.tgz`。本机语音模型只需下载一次，单独保存在 DSH 数据目录。两项语音引擎都选云端时只需配置 DeepSeek API Key。

克隆仓库后按上面的命令构建。插件已发布到 npm：<https://www.npmjs.com/package/dsh-voice-pet>。在 DSH 插件管理器里搜「语音桌宠」，或执行 `dsh plugin --profile desktop add dsh-voice-pet@0.7.1`，即可按包名安装。

- 第一次看 TypeScript，按 [tree.md](tree.md) 的顺序读源码。
- 安装插件包、在 DSH 中检查录音和定位错误，按 [开发手册](docs/development.md) 操作。

## 许可证

[MIT](LICENSE)
