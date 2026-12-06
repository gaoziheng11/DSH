# DSH 语音桌宠

运行在 Windows 上的 DeepSeek Harness 插件。当前支持手动多轮语音对话、单一人格提示词、本机时间查询，也保留 Host、麦克风和扬声器检查。

在 DSH 侧栏打开「语音桌宠」，选择模型，点「开始录音」。说完后点「结束并发送」，就能看到识别文字和模型回复，并听到播报。识别和合成可分别选择本机或 DeepSeek 云端，语音设置中也可以切换回复音色。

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

`npm pack` 生成 `dsh-voice-pet-0.4.0.tgz`。本机语音模型只需下载一次，单独保存在 DSH 数据目录。两项语音引擎都选云端时只需配置 DeepSeek API Key。

- 第一次看 TypeScript，按 [tree.md](tree.md) 的顺序读源码。
- 安装插件包、在 DSH 中检查录音和定位错误，按 [开发手册](docs/development.md) 操作。
