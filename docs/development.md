# 开发手册

## 当前版本

`0.3.0` 支持手动单轮语音对话，本机与 DeepSeek 云端的识别、合成可独立切换。兼容目标为 Windows 桌面版 DSH `0.2.2-rc.5`（程序文件版本 `0.2.2.0`）。基线标签 `v0.1.0` 保留了只有 Host、麦克风和测试音检查的版本。

从 DSH 侧栏打开「语音桌宠」，确认模型后点击「开始录音」。说完点「结束并发送」，最多录 15 秒，到时会自动提交。用户可以取消处理或停止播报，识别文字和模型回答显示在面板。首版每次开启独立单轮会话。

## 一轮对话经过哪些代码

1. 客户端 `VoiceConversation.tsx` 管理按钮、当前录音和结果。它从 DSH 的插件 Host 读取服务商和模型列表。
2. `voice-audio.ts` 用浏览器录音。结束时释放麦克风，把录音解码并重采样为 16 kHz 单声道 PCM，在本机发送给插件 Host。
3. `voice-routes.ts` 收取 PCM，限制时长、请求来源和并发。它用 `speech-process.ts` 启动驻留语音子进程运行本机 ASR，然后通过 `ctx.llm.stream` 调用所选 DSH 模型。
4. 语音子进程合成模型回答并返回 WAV。面板显示识别和回答，然后播放 WAV。TTS 失败时仍可查看已生成的文字。

本机识别时录音只在电脑内传递。选择云端识别会把这一段录音提交给 DeepSeek，选择云端合成会把待播报的回复文字提交给 DeepSeek。所选 DSH 对话模型接收转写和固定短回复提示词。录音、识别和回复使用内存缓冲。取消或退出面板时释放音频设备，插件卸载时停止语音子进程。

## 本地模型和自动检查

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm ci
npm run setup:models
npm run check
npm run smoke -- --speech
~~~

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁文件安装开发依赖和 sherpa-onnx 原生运行时 |
| `npm run setup:models` | 下载约 310 MB 的两个官方模型归档，逐个验证 SHA-256 后解包到 `%USERPROFILE%\.dsh\dsh-voice-pet\models`。执行需要 Python 和 curl，模型安装后可重复运行 |
| `npm run typecheck` | 检查 TypeScript |
| `npm run build` | 生成 `dist/host.js`、`dist/client.js` 和 `dist/speech-worker.js` |
| `npm run smoke` | 检查本机路由、模型目录、凭据状态、云端音频协议模拟、前端加载、侧栏和面板渲染，运行前先构建 |
| `npm run smoke -- --speech` | 再用 SenseVoice 随模型发布的中文样本验证 ASR、模型接口和 Kokoro WAV，模型回答使用固定测试替身 |
| `npm run check` | 依次执行类型检查、构建和基础冒烟 |
| `npm pack` | 自动重建并生成本地安装包 |

本机整句录音使用 SenseVoice int8 离线接口，播报可从已安装的 Kokoro 中文音色中选择。 [SenseVoice 模型发布](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) · [Kokoro 模型文档](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/kokoro.html)

模型目录可用 `DSH_VOICE_PET_MODELS` 覆盖，安装命令与 DSH Host 需采用相同值。模型单独安装，npm 插件归档中包含代码和依赖声明。安装脚本在模型目录记录标准 Node.js 的路径，DSH 用它启动语音子进程，避免 Electron 的原生音频缓冲区限制。Node.js 移动位置后重新运行安装脚本即可刷新路径。

## 切换为 DeepSeek 云端语音

打开语音桌宠右侧的「语音设置」。识别、合成可分别选择「云端 · DeepSeek」。选择云端合成后可以切换 Stella 和 Tide。切换结果保存在当前 DSH 界面中。

插件会读取 DSH 模型设置中的 DeepSeek API Key。有桌宠专用密钥时优先使用它，可在语音设置中配置或移除。密钥交给 DSH 的本机凭据存储管理，浏览器只读配置状态；DeepSeek Account 的聊天登录依旧用于所选的对话模型。云端服务按 API 用量计费。 [DeepSeek ASR](https://api-docs.deepseek.com/api/asr/) · [DeepSeek TTS](https://api-docs.deepseek.com/guides/tts/)

接口由 `deepseek-speech.ts` 调用。ASR 使用 16 kHz WAV 的 multipart 文件上传；TTS 请求 24 kHz PCM，和本机合成一样封装为 WAV，再给前端播放。云端配置或请求失败时，面板会提示错误。本地和云端两条路径都保留显式选择。

## 验证状态

在 Windows DSH 桌面版中确认了识别、合成和音色选择。通过真实的 DeepSeek ASR、DSH 中的对话模型与 DeepSeek TTS 跑通了中文样本，测试用浏览器的模拟麦克风和静音输出完成采播。另用本机语音冒烟测试验证了 SenseVoice 与 Kokoro 路径。

## 安装到 DSH 桌面版

首次使用应先打开过 DSH 初始化桌面 profile。安装或升级前从 DSH 的「应用 → 退出」完全关闭程序。

~~~powershell
Set-Location E:\MyDIY\dsh_plg
npm run setup:models
npm run check
npm pack
$dshCli = 'F:\DeepseekHarnessWindows\resources\runtime\cli\bin\dsh.cmd'
$pluginPackage = (Resolve-Path -LiteralPath '.\dsh-voice-pet-0.3.0.tgz').Path
& $dshCli plugin --profile desktop add $pluginPackage
~~~

上面的 `dsh.cmd` 路径按开发机填写。装好后重新打开 DSH。确认「语音桌宠」出现，模型列表可用，试着说一句短语，核对转写、回答和播报。也可用底部三个设备检查按钮排查 Host、麦克风和扬声器。 [DSH 打包与安装插件](https://deepseek-harness.github.io/deepseek-harness/develop/basic/publish) · [桌面 CLI 及 profile 管理](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)

想回到基线时，完全退出 DSH，再用相同命令安装 `dsh-voice-pet-0.1.0.tgz`。Git 中可用 `git show v0.1.0` 查看基线。

## 调试顺序

| 现象 | 先看哪里 |
| --- | --- |
| 侧栏找不到插件 | 确认已安装到 `desktop` profile 并重启。核对 `package.json`、`cordis.patch.yml` 和 `src/client/index.ts` |
| 模型列表为空 | 先确认 DSH 内已配置并能使用模型。切换服务商后点「刷新」，检查 `/voice-pet/v1/models` |
| 提示本机模型未就绪 | 执行 `npm run setup:models` 后点「刷新」，检查 `src/host/model-files.json` 和模型目录 |
| 录音权限失败或采不到声音 | 使用面板「检查麦克风」，再检查 Windows 输入设备，关注 `src/client/voice-audio.ts` |
| 转写正确，但模型没回复 | 看 DSH 模型是否可用，以及 `src/host/voice-routes.ts` 的模型调用与取消 |
| 云端语音提示无权限或请求过多 | 打开语音设置查看密钥来源，核实是 DeepSeek API Key 并检查所选服务的额度。云端接口实现见 `src/host/deepseek-speech.ts` |
| 已有文字回答，但没有声音 | 试「播放测试音」。设备正常时，关注 `speech-worker.ts` 的本机合成和 `voice-audio.ts` 的播放 |

后续设计可参照相邻项目目录中的 [DSH 纯软件语音桌宠技术实现路线](../../工程文档/06-DSH纯软件语音桌宠技术实现路线.md)。
