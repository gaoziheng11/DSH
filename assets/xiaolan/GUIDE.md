# 小澜 · 鲸鱼娘桌宠素材

解压后打开 `index.html` 即可离线浏览。可选浅色、深色、网格背景，点击图片看大图并保存单张 PNG。左右方向键翻页，Esc 返回。若只想看总览，打开 `preview.png`。

- `sprites/` 中有 24 张独立的 512 × 512 RGBA 透明 PNG。
- `sheets/` 收录四张原始图集。每张 1536 × 1024，按从左到右、从上到下排列六个姿势。每个单图保留对应格子的原始像素及透明度。
- `manifest.json` 中的 `file` 为单图路径，`sheet` 为图集路径。`rect` 标明图集中的区域，`bounds` 记录单图中不透明度大于 8/255 的内容边界。两个区域均以像素表示，依次为左边距、上边距、宽和高。
- `state` 给出建议对应的 DSH 桌宠状态，扩展表情和视角用 null 标记。迈步图为独立姿势，未制作连续步态动画。
- `prompts.md` 收录内置图像生成工具使用的提示词。角色造型以用户提供的四张参考图为准，保留蓝发、鲸尾、发带、蝴蝶结和鲸鱼围裙，不将文案烙进素材。

## 状态对照

| 名称 | 文件 | 用途 |
| --- | --- | --- |
| 待机 | [idle.png](sprites/idle.png) | 挂件状态 `idle` |
| 抱鲸 | [happy.png](sprites/happy.png) | 挂件状态 `happy` |
| 欢呼 | [done.png](sprites/done.png) | 挂件状态 `done` |
| 思考 | [thinking.png](sprites/thinking.png) | 挂件状态 `thinking` |
| 举手抢答 | [smug.png](sprites/smug.png) | 挂件状态 `smug` |
| 转圈眼 | [error.png](sprites/error.png) | 挂件状态 `error` |
| 倾听 | [listening.png](sprites/listening.png) | 挂件状态 `listening` |
| 说话 | [speaking.png](sprites/speaking.png) | 挂件状态 `speaking` |
| 敲键盘 | [working.png](sprites/working.png) | 挂件状态 `working` |
| 专注笔记 | [focus.png](sprites/focus.png) | 挂件状态 `focus` |
| 抱鲸入睡 | [sleep.png](sprites/sleep.png) | 挂件状态 `sleep` |
| 被拎起 | [drag.png](sprites/drag.png) | 挂件状态 `drag` |
| 待确认 | [attention.png](sprites/attention.png) | 挂件状态 `attention` |
| 挥手 | [hello.png](sprites/hello.png) | 互动表情 |
| 点赞 | [praise.png](sprites/praise.png) | 互动表情 |
| 递茶 | [break.png](sprites/break.png) | 互动表情 |
| 鼓脸 | [pout.png](sprites/pout.png) | 互动表情 |
| 害羞 | [shy.png](sprites/shy.png) | 互动表情 |
| 左侧身 | [left.png](sprites/left.png) | 视角与动作 |
| 背身 | [back.png](sprites/back.png) | 视角与动作 |
| 右侧身 | [right.png](sprites/right.png) | 视角与动作 |
| 向左迈步 | [step-left.png](sprites/step-left.png) | 视角与动作 |
| 闭眼 | [eyes-closed.png](sprites/eyes-closed.png) | 视角与动作 |
| 向右迈步 | [step-right.png](sprites/step-right.png) | 视角与动作 |

本资源包可以独立浏览。插件从 0.19.1 起使用这 24 张姿势图，详情见项目根目录 README。
