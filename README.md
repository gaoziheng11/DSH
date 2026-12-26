# DSH 语音桌宠

运行在 Windows 上的 DeepSeek Harness 插件：免按键连续语音、手动录音转文字、纯文字输入，对话默认由 DSH 原生 Agent 执行，并支持在多智能体工作区里管理人格、记忆和知识库。

仓库在 <https://github.com/xixizeze/DSH>，npm 包是 [`dsh-voice-pet`](https://www.npmjs.com/package/dsh-voice-pet)。

## 主代理、子代理和微信直连（本地版 0.15.1）

打开「管理团队」为当前主代理添加子代理，设置名字、工作职责、人格和音色。说“让小微过来”，听到它应答后直接交代任务。接单后自动回到主代理。随时可以问“回复得怎么样了”，或打开「团队任务」查看结果和处理授权。

登录 Windows 微信 4.x，保持聊天列表展开。在「团队任务」点「连接微信」，桌宠会优先使用无障碍控件，必要时用 Windows 中文 OCR 在本机识别未读预览。问“微信连上了吗”可以查状态，问“说了什么”可以听预览。核对收件人和草稿并点击确认才会尝试提交。已在微信 4.2.1.11 实机验证连接和未读计数，发送仅做过离线模拟。详细步骤、隐私和限制见[代理团队使用说明](docs/team.md)。

## 安装

本地版请先完全退出 DSH，在安装包所在目录用桌面版 CLI 执行以下命令。首次安装需要下载依赖。已安装上一版本并且依赖齐全时可加 `--offline`。

~~~powershell
$pluginPackage = (Resolve-Path -LiteralPath '.\dsh-voice-pet-0.15.1.tgz').Path
dsh plugin --profile desktop add $pluginPackage --ignore-scripts
~~~

下列公共仓库命令用于安装上游版，可能覆盖本地的多代理和微信功能。

~~~powershell
dsh plugin --profile desktop add dsh-voice-pet
# 或从 GitHub
dsh plugin --profile desktop add github:xixizeze/DSH
~~~

首次安装后运行 `npm run setup:models` 下载本机语音模型，然后重启 DSH。

## 语音、录音与文字输入（0.9–0.11）

- **连续会话**：在线 ASR → 流式模型 → 分段 TTS，边说边显示识别文字；「说话打断播报」默认开启，点「停止连续会话」释放麦克风。
- **开始录音**：只做语音转文字，说完点「结束并识别」，转写结果进入输入框，确认后按文字发送。
- **文字输入**：输入框直接打字，完全绕过 ASR；回复照常进入会话记录与记忆。
- **可选关闭**：设置 → 语音设置里，识别和合成都可以选「关闭」；关闭识别后只剩文字输入，关闭合成后回复只显示文字。
- 设置项收在一个「设置」抽屉里，按语音、模型、智能体、记忆、知识库、上下文、存储、设备检查分类。

## 原生 DSH Agent 与工作区（0.10–0.12）

- 有原生服务时，聊天与连续语音直接提交给 DSH Agent：会话历史、工具调用、持久化和压缩由 DSH 负责；缺少服务时回退为「仅聊天」。
- 顶部「DSH 工作区」显示默认目录（`…\dsh-voice-pet\workdir`），可切换已绑定项目。
- 工具范围由 DSH 当前配置、Agent 预设和权限决定，审批卡片直接出现在聊天框里。
- ⚠️ **部分读写和命令可能直接执行**；文件片段可能发给模型。停止播报或取消请求不会撤销已经完成的操作。建议在可信目录中使用。
- 内置文档工具支持文字 PDF（≤500 页）和 DOCX（≤20 MB / 100 万字）；扫描件需要先 OCR。

## 聊天渲染（0.12.1–0.13.1）

桌宠回复和你的输入都按 Markdown 渲染，自带实现，不依赖 DSH 内部组件：

- **基础语法**：标题、列表（含嵌套）、引用、粗体/斜体/删除线、行内代码、表格、分隔线；
- **代码块**：独立代码框 + 语法高亮（js/ts、python、shell、json、sql、css、html、yaml、diff），JSON 键名单独着色；
- **公式**：行内 `$...$` 与块级 `$$...$$`，由 Temml 输出 MathML；
- **链接**：`[文字](url)`、`<url>` 和裸 URL 都可在新标签页打开，只放行 http(s)/mailto；
- **本地路径**：`E:\...`、`\\server\share`、`~/...`、`%USERPROFILE%\...` 会显示成可点的路径标签，点击在资源管理器中定位；允许范围限于用户主目录、桌宠数据目录、知识库目录和当前工作目录，越界会被拒绝；
- 用户消息和桌宠回复之间有分隔线，便于区分。

## 多智能体、记忆与知识库（0.8）

在「设置」抽屉中管理：独立 Agent 与人格、持久化会话、共享知识库挂载、TXT/MD/CSV/JSON/DOCX/PDF 上传与自动索引、可编辑长期记忆、用户画像、手动/自动上下文压缩和窗口占用估算。语音中可直接说「压缩上下文」「沉淀记忆」。

记忆沉淀默认在后台按间隔进行，也可以在记忆页手动触发；会话记忆是对一段对话的 50–200 字概括，用户画像是单独维护、自动去重的长期档案。

## 开发与安装

构建需要 Windows x64、系统 .NET Framework 编译器及 WinMetadata、Node.js 22+ 和 npm。运行微信离线测试需安装 Windows 简体中文 OCR。下载语音模型需要支持 `tarfile` 安全过滤的 Python 3.11+。

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm ci
npm run setup:models
npm run check
npm run smoke:ui
npm pack
~~~

`npm pack` 生成 `dsh-voice-pet-0.15.1.tgz`。本机语音模型只需下载一次，保存在 DSH 数据目录。

- 第一次读 TypeScript，按 [tree.md](tree.md) 的顺序看源码；
- 安装、录音排查和定位错误，按 [开发手册](docs/development.md) 操作；
- 流式链路细节见 [流式说明](docs/streaming.md)；
- 工作区算法与边界见 [工作区说明](docs/agent-workspace.md)；
- 原生 Agent 接入设计见 [接入说明](docs/dsh-agent-integration.md)。

## 版本与变更

本地版本 **0.15.1**。逐版改动见 [开发手册的更新记录](docs/development.md)。

## 许可证

[MIT](LICENSE)
