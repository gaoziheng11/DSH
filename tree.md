# 工程目录与阅读顺序

仓库源码在 `src/`。写的是 TypeScript，构建后 DSH 运行 `dist/` 里的 JavaScript。`.ts` 是普通代码，`.tsx` 可以在函数里写类似 HTML 的 React 界面，`.mjs` 是直接由 Node.js 执行的 JavaScript 模块。

## 先读这五个文件

| 顺序 | 文件 | 阅读时找什么 |
| --- | --- | --- |
| 1 | [src/client/VoicePetPanel.tsx](src/client/VoicePetPanel.tsx) | 从三个按钮出发，找到 `checks` 列表和 `runCheck`。看一次点击如何显示进行中、成功或错误 |
| 2 | [src/client/audio-check.ts](src/client/audio-check.ts) | 看 `checkMicrophone` 和 `playTestTone`。这里最接近以后要实现的收音与播报 |
| 3 | [src/host/index.ts](src/host/index.ts) | 看 `apply` 怎么注册路由，再看 `serveHealth` 怎么回应客户端。以后加会话接口从这个入口接入 |
| 4 | [src/client/index.ts](src/client/index.ts) | 看 `apply` 向 DSH 注册的两个槽位。侧栏进不去、面板打不开时优先查这里 |
| 5 | [src/shared/contract.ts](src/shared/contract.ts) | 看 Host 和客户端共用的面板 ID、路由路径和返回数据类型。理解为什么改路由只需要改一处 |

第一次可以只跟踪「检查 Host」按钮。从 React 的 `onClick` 进入 `runCheck` 与 `checkHost`，再看浏览器如何通过 `fetch` 找到 Host 的 `serveHealth`。返回 JSON 后，面板更新结果文本。麦克风和试听按钮则直接使用客户端的本机音频接口。

## 文件树

~~~text
dsh_plg/
├── .gitattributes
├── .gitignore
├── README.md
├── tree.md
├── package.json
├── package-lock.json
├── tsconfig.json
├── cordis.patch.yml
├── docs/
│   └── development.md
├── scripts/
│   ├── build.mjs
│   └── smoke.mjs
└── src/
    ├── client/
    │   ├── index.ts
    │   ├── VoicePetPanel.tsx
    │   └── audio-check.ts
    ├── host/
    │   └── index.ts
    └── shared/
        └── contract.ts
~~~

## 每个文件做什么

| 文件 | 用途 | 什么时候改 |
| --- | --- | --- |
| [.gitattributes](.gitattributes) | 为 Git 规定文本文件的换行方式 | 仓库需要不同的换行约定时 |
| [.gitignore](.gitignore) | 让 Git 忽略依赖、构建产物、归档与环境变量文件 | 新的工具开始生成临时文件时 |
| [README.md](README.md) | 项目简介和最快的本地检查步骤 | 启动或交付方式变化时 |
| [tree.md](tree.md) | 逐文件说明与建议阅读顺序，就是本页 | 新增、删除或移动文件时 |
| [package.json](package.json) | npm 工程清单。包含包名、版本、脚本、依赖和 DSH 包入口 | 改版本、依赖、脚本或 DSH 装配方式时 |
| [package-lock.json](package-lock.json) | npm 自动记录实际安装的依赖版本，供别人用 `npm ci` 复现 | 通过 npm 更新依赖时随之提交 |
| [tsconfig.json](tsconfig.json) | 定义 TypeScript 检查规则和可用 API | 构建目标或语言规则变化时 |
| [cordis.patch.yml](cordis.patch.yml) | DSH 装配清单，把插件 Host 插入对应 profile 的插件树 | 插件 ID 或宿主装配方式变化时 |
| [docs/development.md](docs/development.md) | 本地开发、真实 DSH 安装联调、故障定位及下一阶段说明 | 联调方式或研发阶段变化时 |
| [scripts/build.mjs](scripts/build.mjs) | 打包 Host 和客户端。前端包在运行时使用 DSH 提供的 React | 源码入口、产物路径或 DSH 客户端加载方式变化时 |
| [scripts/smoke.mjs](scripts/smoke.mjs) | 快速检查 Host 状态路由和卸载、客户端包注册、侧栏点击与面板渲染 | 修改经过这些边界的行为时 |
| [src/client/index.ts](src/client/index.ts) | DSH 客户端入口，注册侧栏控制和主面板 | 增加面板入口或更改侧栏行为时 |
| [src/client/VoicePetPanel.tsx](src/client/VoicePetPanel.tsx) | React 面板，渲染按钮、状态和错误，发出 Host 检查请求 | 改用户能看到和点击的内容时 |
| [src/client/audio-check.ts](src/client/audio-check.ts) | 请求和释放麦克风，使用 Web Audio 播放本机测试音 | 处理权限、音频设备、采集或输出时 |
| [src/host/index.ts](src/host/index.ts) | DSH Host 入口，装配和清理本地 HTTP 路由 | 接会话、模型或其他 Host 功能时 |
| [src/shared/contract.ts](src/shared/contract.ts) | Host 和客户端共享的常量与接口类型 | 修改双方都要使用的路由或数据字段时 |

## 自动生成的内容

| 路径 | 来源与用途 |
| --- | --- |
| `.git/` | `git init` 创建。Git 在这里管理本地提交、分支和索引，通过 Git 命令使用 |
| `node_modules/` | npm 根据锁文件安装的开发依赖 |
| `dist/host.js` | `npm run build` 生成的 Host 插件入口，DSH 的 Node 环境加载它 |
| `dist/client.js` | `npm run build` 生成的客户端入口，DSH 的客户端模块加载器加载它 |
| `dsh-voice-pet-0.1.0.tgz` | `npm pack` 生成的安装归档，改版本后文件名也会变化 |
