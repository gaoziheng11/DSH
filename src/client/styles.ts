import { desktopPetStyles } from './desktop-pet-styles'

export const styles = `
.dvp {
  --paper: #f4f5fb; --card: #fff; --inset: #f0f2fc; --ink: #1e2440;
  --muted: #5a6380; --line: #dfe3f0; --teal: #4b46b8; --primary: #5751d6;
  --primary-ink: #fff; --tag: #ebeaff; --alert: #a82c38; --alert-bg: #fcebed;
  --glow: #d5d6ff; --focus: #665add; --ok:#147766; --ok-bg:#e1f6ef; --amber:#965409; --warn-bg:#fff3d9;
  --syn-keyword: #cf222e; --syn-string: #0a3069; --syn-number: #0550ae;
  --syn-function: #8250df; --syn-comment: #6e7781; --syn-property: #116329;
  --syn-tag: #116329; --syn-attr: #0550ae; --syn-operator: #0550ae;
  color: var(--ink); background: radial-gradient(ellipse at 0% 5%, var(--tag), transparent 55%), var(--paper);
  width: 100%; height: 100%; min-height: 0; overflow: auto; box-sizing: border-box;
  font-family: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif; color-scheme: light;
  container-type: inline-size; container-name: pet;
}
@media (prefers-color-scheme: dark) { .dvp { --paper:#141526; --card:#1d1f33; --inset:#292d48; --ink:#f1f2ff;
  --muted:#b1b8d1; --line:#373b57; --teal:#c1baff; --primary:#afa5ff; --primary-ink:#1a153e; --tag:#34305d;
  --alert:#ffb9b2; --alert-bg:#492630; --glow:#4c488c; --focus:#b8aaff; color-scheme:dark;
  --ok:#8ee8c8; --ok-bg:#173f3c; --amber:#ffd287; --warn-bg:#483520;
  --syn-keyword:#ff7b72; --syn-string:#a5d6ff; --syn-number:#79c0ff;
  --syn-function:#d2a8ff; --syn-comment:#8b949e; --syn-property:#7ee787;
  --syn-tag:#7ee787; --syn-attr:#79c0ff; --syn-operator:#79c0ff; } }
.dvp, .dvp * { box-sizing: border-box; }
.dvp h1, .dvp h2, .dvp p { margin: 0; }
.dvp-shell { max-width: 1070px; margin: 0 auto; padding: 40px clamp(18px, 5vw, 56px); }
.dvp-hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
  gap: 14px; margin-bottom: 25px; }
.dvp-hero h1 { font-size: clamp(29px, 3.6vw, 43px); font-weight: 770; letter-spacing: -.045em; line-height: 1.13; }
.dvp-hero p { margin-top: 9px; color: var(--muted); line-height: 1.65; font-size: 14px; }
.dvp-route { display: flex; gap: 6px; flex-wrap: wrap; }
.dvp-tag { background: var(--tag); border-radius: 30px; padding: 7px 11px; color: var(--teal); font-size: 12px; font-weight: 650; }
.dvp-layout { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(275px, 1fr); gap: 18px; align-items: start; }
.dvp-card { min-width: 0; background: var(--card); border: 1px solid var(--line); border-radius: 20px;
  box-shadow: 0 3px 22px rgba(18, 45, 35, .045); padding: 20px; }
.dvp-card h2 { font-size: 15px; font-weight: 720; }
.dvp-studio { display: grid; justify-items: center; gap: 12px; padding: 26px 10px 20px;
  border-radius: 15px; background: linear-gradient(145deg, var(--inset), var(--card)); text-align: center; }
.dvp-status { min-height: 23px; color: var(--muted); font-size: 13px; line-height: 1.5; }
.dvp-mic { width: 72px; height: 72px; display: grid; place-items: center; border-radius: 24px;
  color: var(--teal); background: var(--card); border: 1px solid var(--line); font-size: 36px;
  box-shadow: 0 8px 24px rgba(24, 81, 65, .09); }
.dvp-mic svg { width: 35px; height: 35px; fill: none; stroke: currentColor; stroke-width: 1.6; }
.dvp-studio[data-phase="recording"] .dvp-mic, .dvp-studio[data-phase="speaking"] .dvp-mic {
  animation: dvp-pulse 1.8s ease-in-out infinite;
}
@keyframes dvp-pulse { 50% { box-shadow: 0 0 0 8px var(--glow); } }
.dvp-studio[data-phase="listening"] .dvp-mic { color: var(--teal); background: var(--tag); }
.dvp-toggle { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.dvp .dvp-toggle input { width: 16px; height: 16px; min-height: 0; margin: 0; accent-color: var(--teal); }
.dvp-actions, .dvp-small-actions { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; }
.dvp-text-row { display: flex; gap: 8px; width: 100%; max-width: 520px; }
.dvp-text-row .dvp-text-input { flex: 1; min-width: 0; }
.dvp-text-row button { flex: none; }
.dvp-small-actions { justify-content: flex-start; margin-top: 8px; }
.dvp button, .dvp select, .dvp input, .dvp textarea { font: inherit; color: var(--ink); border: 1px solid var(--line);
  border-radius: 9px; background: var(--card); padding: 8px 10px; font-size: 13px; }
.dvp button { font-weight: 650; cursor: pointer; }
.dvp button:not(:disabled):hover { border-color: var(--teal); }
.dvp :is(button,input,select,summary,textarea):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.dvp button:disabled, .dvp select:disabled, .dvp input:disabled, .dvp textarea:disabled { opacity: .55; cursor: default; }
.dvp button.dvp-primary { background: var(--primary); border-color: var(--primary); color: var(--primary-ink);
  padding: 12px 23px; font-size: 14px; min-width: 128px; }
.dvp button.dvp-primary:not(:disabled):hover { filter: brightness(1.12); }
.dvp-chat-heading { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:17px; }
.dvp-utterances { display: grid; gap: 10px; padding-top: 9px; max-height: 340px; overflow: auto; }
.dvp textarea { width: 100%; resize: vertical; min-height: 92px; line-height: 1.5; }
.dvp-message small { display: block; margin-top: 4px; }
.dvp-message { border: 1px solid var(--line); border-radius: 13px; padding: 11px 13px; overflow-wrap: anywhere; }
.dvp-message[data-side="pet"] { background: var(--inset); }
.dvp-message strong { font-size: 12px; color: var(--teal); }
.dvp-message p { margin-top: 4px; font-size: 14px; line-height: 1.65; white-space: pre-wrap; }
.dvp-settings { display: grid; gap: 12px; }
.dvp-settings-title { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.dvp-field-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }
.dvp-field, .dvp-field-grid label { min-width: 0; display: grid; gap: 5px; font-size: 12px; font-weight: 640; }
.dvp select, .dvp input { display: block; width: 100%; min-width: 0; font-weight: 500; min-height: 37px; }
.dvp-cloud-note { display: grid; gap: 2px; background: var(--inset); padding: 9px 10px; border-radius: 9px;
  font-size: 12px; color: var(--muted); line-height: 1.55; }
.dvp-key { border-top: 1px solid var(--line); padding-top: 9px; }
.dvp summary { cursor: pointer; font-size: 13px; font-weight: 680; color: var(--teal); }
.dvp-key summary span { font-weight: 500; color: var(--muted); display: block; padding: 3px 0 0 14px; }
.dvp-key form { margin-top: 10px; }
.dvp-muted { font-size: 12px; color: var(--muted); line-height: 1.55; }
.dvp-error { color: var(--alert); background: var(--alert-bg); padding: 9px 11px; border-radius: 9px;
  font-size: 13px; line-height: 1.5; }
.dvp-key p { margin-top: 7px; }
.dvp-diagnostics { margin-top: 16px; }
.dvp-diagnostics ul { display: flex; flex-wrap: wrap; gap: 12px; margin: 12px 0 0; padding: 0; list-style: none; }
.dvp-diagnostics li { display: grid; gap: 5px; max-width: 240px; }
@media (max-width: 900px) { .dvp-layout { grid-template-columns: minmax(0, 1.15fr) minmax(250px, 1fr); } .dvp-card { padding: 15px; } }
@media (max-width: 720px) { .dvp-layout { grid-template-columns: minmax(0, 1fr); } .dvp-shell { padding-top: 22px; } }
@media (prefers-reduced-motion: reduce) { .dvp-mic { animation: none !important; } }

.dvp-workspace { margin: 12px 0 18px; }
.dvp-workspace-top { display: flex; gap: 20px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.dvp-workspace-top > label { flex: 1; min-width: 180px; }
.dvp-window { flex: 2; display: grid; gap: 5px; font-size: 12px; min-width: 200px; }
.dvp-window progress { width: 100%; accent-color: var(--teal); }
.dvp-workspace-tabs, .dvp-workspace-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.dvp-workspace-row input { flex: 1; min-width: 160px; }
.dvp-workspace form { display: grid; gap: 10px; margin: 12px 0; }
.dvp-workspace textarea { width: 100%; box-sizing: border-box; }
.dvp-workspace button[aria-pressed="true"] { background: var(--primary); color: var(--primary-ink); }
.dvp-library-mounts { display: flex; flex-wrap: wrap; gap: 12px; }
.dvp-file-list > div { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--line); }
.dvp-file-list span { flex: 1; font-size: 12px; }
.dvp-memory { display: grid; gap: 8px; margin: 12px 0; padding: 12px; border: 1px solid var(--line); border-radius: 10px; }
.dvp-memory-summary { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.dvp-memory-summary strong { font-size: 13px; font-weight: 700; overflow-wrap: anywhere; }
.dvp-memory-summary .dvp-tag { padding: 3px 8px; font-size: 11px; flex: none; }
.dvp-profile-list { list-style: none; padding: 0; margin: 6px 0 10px; display: grid; gap: 6px; }
.dvp-profile-list li { display: flex; align-items: center; justify-content: space-between; gap: 8px;
  border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
.dvp-profile-list span { overflow-wrap: anywhere; }
.dvp-profile-list button { padding: 4px 9px; font-size: 12px; flex: none; }
.dvp-summary { white-space: pre-wrap; word-break: break-word; max-height: 250px; overflow: auto; font-size: 12px; }
.dvp-workspace .dvp-small-actions select { width: auto; max-width: 220px; }

/* 微信式对话布局 */
.dvp { overflow: hidden; }
.dvp-shell { display: flex; flex-direction: column; height: 100%; min-height: 0; max-width:1380px; padding: 20px clamp(12px, 2.5cqw, 36px); }
.dvp-chat-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.dvp-chat-head h1 { font-size: 21px; font-weight: 740; letter-spacing: .02em; }
.dvp-chat-head p { margin-top: 3px; font-size: 12px; }
.dvp-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dvp-chat { flex: 1; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--line);
  border-radius: 18px; background: var(--card); overflow: hidden; }
.dvp-team { font-size:13px; border-bottom:1px solid var(--line); overflow:auto; flex:none; max-height:52%; }
.dvp-team-line { display:flex; gap:8px; align-items:center; flex-wrap:wrap; overflow-wrap:anywhere; }
.dvp-team > .dvp-team-line { padding:12px 18px; background:var(--card); position:sticky; top:0; z-index:1; }
.dvp-team-line > span { flex:1; min-width:110px; }
.dvp-team-line button { padding:6px 10px; }
.dvp-team-line button[data-attention="true"] { background:var(--primary); color:var(--primary-ink); }
.dvp-team-who { color:var(--teal); font-size:13px; }
.dvp-team-body:not([hidden]) { display:grid; gap:14px; padding:16px; grid-template-columns:minmax(0,1fr); align-content:start; background:var(--paper); }
.dvp-wechat { display:grid; gap:7px; border-top:1px solid var(--line); padding-top:10px; overflow-wrap:anywhere; min-width:0; }
.dvp-team-body button { max-width:100%; overflow-wrap:anywhere; white-space:normal; }
.dvp-team-job { display:grid; grid-template-columns:minmax(0,1fr); gap:6px; padding:13px; overflow-wrap:anywhere; min-width:0; }
.dvp-team-job .dvp-work { max-height:none; }
.dvp-team-review { padding:12px; background:var(--inset); border-radius:10px; display:grid; gap:6px; }
.dvp-team .dvp-team-plain, .dvp-bubble.dvp-team-plain { white-space:pre-wrap; overflow-wrap:anywhere; }
.dvp-team-editor { font-size:13px; }
.dvp-team-editor textarea { min-height:64px; }
.dvp-work { max-height: 42%; overflow: auto; overflow-wrap: anywhere; display: grid; gap: 7px; padding: 12px 16px; background: var(--inset); border-bottom: 1px solid var(--line); font-size: 13px; }
.dvp-work .dvp-composer-row { align-items: center; flex-wrap: wrap; }
.dvp-approval { flex-shrink: 0; border-top: 1px solid var(--line); }
.dvp-approval pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
.dvp-approval label { display: block; padding: 4px; }
.dvp-work select { flex: 1; min-width: 110px; max-width: 100%; }
.dvp-work small, .dvp-work-path { color: var(--muted); overflow-wrap: anywhere; }
.dvp-transcript { flex: 1; min-height: 0; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 13px; }
.dvp-chat-empty { text-align: center; margin-top: 24px; }
.dvp-bubble { max-width: 78%; padding: 9px 12px; border-radius: 13px; font-size: 14px; line-height: 1.65;
  white-space: normal; overflow-wrap: anywhere; }
.dvp-bubble p { margin: 0; }
.dvp-bubble[data-side="me"] { align-self: flex-end; background: var(--primary); color: var(--primary-ink); border-bottom-right-radius: 4px; }
.dvp-bubble[data-side="pet"] { align-self: flex-start; background: var(--inset); border-bottom-left-radius: 4px; }
.dvp-bubble small { display: block; margin-top: 4px; font-size: 11px; opacity: .86; }
.dvp-md { display: block; overflow-wrap: anywhere; }
.dvp-md > :first-child { margin-top: 0; }
.dvp-md > :last-child { margin-bottom: 0; }
.dvp-md p { margin: 0 0 .5em; }
.dvp-md h1, .dvp-md h2, .dvp-md h3, .dvp-md h4, .dvp-md h5, .dvp-md h6 {
  margin: .65em 0 .35em; line-height: 1.3; font-weight: 720; }
.dvp-md h1 { font-size: 1.3em; }
.dvp-md h2 { font-size: 1.2em; }
.dvp-md h3 { font-size: 1.1em; }
.dvp-md ul, .dvp-md ol { margin: .3em 0 .6em; padding-left: 1.4em; }
.dvp-md li { margin: .15em 0; }
.dvp-md blockquote { margin: .5em 0; padding: .1em 0 .1em .8em; border-left: 3px solid var(--line); color: var(--muted); }
.dvp-md code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9em;
  background: color-mix(in srgb, var(--muted) 15%, transparent); border-radius: 5px; padding: .1em .35em; }
.dvp-md pre { margin: .5em 0; padding: 10px 12px; background: color-mix(in srgb, var(--muted) 16%, transparent);
  border: 1px solid var(--line); border-radius: 10px; overflow-x: auto; }
.dvp-md pre code { background: transparent; padding: 0; font-size: .88em; }
.dvp-md .tok-comment { color: var(--syn-comment); font-style: italic; }
.dvp-md .tok-keyword { color: var(--syn-keyword); font-weight: 600; }
.dvp-md .tok-string { color: var(--syn-string); }
.dvp-md .tok-number { color: var(--syn-number); }
.dvp-md .tok-function { color: var(--syn-function); }
.dvp-md .tok-class { color: var(--syn-function); font-weight: 600; }
.dvp-md .tok-property { color: var(--syn-property); }
.dvp-md .tok-tag { color: var(--syn-tag); }
.dvp-md .tok-attr { color: var(--syn-attr); }
.dvp-md .tok-operator { color: var(--syn-operator); }
.dvp-md .tok-add { color: var(--syn-property); }
.dvp-md .tok-del { color: var(--syn-keyword); }
.dvp-md .tok-hunk { color: var(--syn-function); }
.dvp-md-path { color: var(--teal); text-decoration: underline dotted; text-underline-offset: 3px; cursor: pointer; }
.dvp-md-path:hover { opacity: .8; }
.dvp-md-math { display: inline-block; vertical-align: middle; }
.dvp-md-math-block { display: block; margin: .6em 0; text-align: center; overflow-x: auto; }
.dvp-md-math math { font-size: 1.02em; }
.dvp-md-note { margin-top: 4px; font-size: 11px; color: var(--alert); }
.dvp-turn-divider { align-self: stretch; height: 1px; background: var(--line); margin: 7px 0; opacity: .85; }
.dvp-md a { color: var(--teal); text-decoration: underline; text-underline-offset: 2px; }
.dvp-md a:hover { opacity: .82; }
.dvp-md-table { display: block; width: 100%; overflow-x: auto; margin: .5em auto; }
/* 有表格时让气泡撑开到对话区宽度，表格才能铺满并居中。 */
.dvp-bubble:has(.dvp-md-table) { width: min(78%, 100%); }
.dvp-md table { width: 100%; border-collapse: collapse; font-size: .95em; }
.dvp-md th, .dvp-md td { border: 1px solid var(--line); padding: 5px 9px; text-align: left; vertical-align: top; }
.dvp-md th { background: color-mix(in srgb, var(--muted) 12%, transparent); font-weight: 650; }
.dvp-md hr { border: 0; border-top: 1px solid var(--line); margin: .8em 0; }
.dvp-md del { opacity: .7; }
.dvp-bubble[data-side="me"] .dvp-md code { background: rgba(255, 255, 255, .16); }
.dvp-bubble[data-side="me"] .dvp-md pre { background: rgba(255, 255, 255, .14); border-color: rgba(255, 255, 255, .26); }
.dvp-bubble[data-side="me"] .dvp-md th { background: rgba(255, 255, 255, .12); }
.dvp-bubble[data-side="me"] .dvp-md a, .dvp-bubble[data-side="me"] .dvp-md-path { color: inherit; }
.dvp-bubble[data-side="me"] .dvp-md .tok-comment { color: rgba(255, 255, 255, .78); }
.dvp-bubble[data-side="me"] .dvp-md .tok-keyword { color: inherit; font-weight: 700; }
.dvp-bubble[data-side="me"] .dvp-md [class^="tok-"] { color: inherit; }
.dvp-sources { align-self: stretch; font-size: 12px; color: var(--muted); }
.dvp-composer-area { padding: 12px 18px 18px; background: var(--card); }
.dvp-composer { display: grid; gap: 12px; border:1px solid var(--line); border-radius:16px; padding:12px; box-shadow:0 4px 20px #202a620b; }
.dvp-composer-row { display: flex; gap: 8px; }
.dvp-composer-row .dvp-text-input { flex: 1; min-width: 0; }
.dvp-composer-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.dvp-voice-bar { display: flex; align-items: center; gap: 10px; }
.dvp-voice-bar button { flex: none; }
.dvp-mic-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--muted); flex: none; }
.dvp-mic-dot[data-live="true"] { background: var(--primary); box-shadow: 0 0 0 4px var(--glow); }
.dvp-meter { flex: 1; height: 10px; border-radius: 6px; background: var(--inset); overflow: hidden; min-width: 80px; }
.dvp-meter span { display: block; height: 100%; background: linear-gradient(90deg, var(--glow), var(--primary)); transition: width .08s linear; }

/* 设置抽屉 */
.dvp-drawer { position: fixed; inset: 0; z-index: 60; display: flex; justify-content: flex-end; }
.dvp-drawer-mask { position: absolute; inset: 0; background: rgba(8, 18, 14, .38); }
.dvp-drawer-panel { position: relative; width: min(780px, 96vw); height: 100%; background: var(--card);
  border-left: 1px solid var(--line); display: flex; flex-direction: column; box-shadow: -14px 0 44px rgba(8, 18, 14, .22); }
.dvp-drawer-head { display: flex; justify-content: space-between; align-items: center; gap: 10px;
  padding: 14px 16px; border-bottom: 1px solid var(--line); }
.dvp-drawer-head h2 { font-size: 16px; font-weight: 720; }
.dvp-drawer-body { flex: 1; min-height: 0; display: flex; }
.dvp-vtabs { width: 152px; flex: none; border-right: 1px solid var(--line); padding: 10px 8px;
  display: flex; flex-direction: column; gap: 4px; overflow: auto; }
.dvp-vtabs button { text-align: left; border: 1px solid transparent; background: transparent; padding: 9px 10px; border-radius: 8px; }
.dvp-vtabs button[aria-pressed="true"] { background: var(--inset); color: var(--teal); font-weight: 700; }
.dvp-vtab-content { flex: 1; min-width: 0; overflow: auto; padding: 16px; display: grid; gap: 10px; align-content: start; }
.dvp-vtab-content h3 { font-size: 14px; font-weight: 720; }
.dvp-bot, .dvp-bot-box, .dvp-bot form { min-width:0; display:grid; grid-template-columns:minmax(0,1fr); gap:10px;
  overflow-wrap:anywhere; font-size:13px; line-height:1.65; }
.dvp-bot h3 { margin:0; }
.dvp-bot b { border-radius:15px; font-size:12px; color:var(--muted); background:var(--inset); padding:3px 10px; }
.dvp-bot b[data-online=true] { background:var(--ok-bg); color:var(--ok); }
.dvp-bot-box { border:1px solid var(--line); padding:14px; border-radius:14px; background:var(--paper); }
.dvp-bot-box button { justify-self:start; max-width:100%; }
.dvp .dvp-bot-box button.dvp-primary { min-width:0; padding:9px 18px; }
.dvp-bot-box img { justify-self:center; max-width:100%; image-rendering:pixelated; border-radius:8px; }
.dvp-bot-toggle { display:flex; gap:8px; font-weight:700; align-items:center; cursor:pointer; }
.dvp .dvp-bot-toggle input { width:17px; height:17px; min-height:0; margin:0; accent-color:var(--primary); }
.dvp-bot dl { display:grid; grid-template-columns:auto minmax(0,1fr); margin:0; gap:6px 12px; }
.dvp-bot dt { color:var(--teal); font-weight:600; }
.dvp-bot dd { margin:0; }
@media (max-width:440px) { .dvp-vtabs { max-width:104px; } .dvp-vtab-content { padding:10px; } .dvp-bot-box { padding:9px; } }
.dvp-checks { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.dvp-checks li { display: flex; gap: 10px; align-items: center; }
@media (max-width: 640px) { .dvp-drawer-panel { width: 100%; } .dvp-vtabs { width: 120px; } }
@media (max-width: 540px) {
  .dvp-chat-head { align-items:center; }
  .dvp-chat-head h1 { white-space:nowrap; font-size:19px; }
  .dvp-head-actions { justify-content:flex-end; }
  .dvp-head-actions .dvp-tag { display:none; }
  .dvp-team > .dvp-team-line { gap:5px; padding:7px 10px; }
  .dvp-team > .dvp-team-line > [role=status] { flex-basis:100%; order:5; }
  .dvp-team-who { margin-right:auto; }
  .dvp-bubble { max-width:94%; }
  .dvp-team-line button { font-size:12px; padding:5px 7px; }
  .dvp-field-grid { grid-template-columns:minmax(0,1fr); }
  .dvp-team-job .dvp-primary { min-width:0; padding:8px 12px; }
}

/* The panel may be docked in a narrow DSH column on a wide display. */
.dvp-icon { vertical-align:-3px; margin-right:6px; flex:none; }
.dvp-logo { width:51px; flex:none; }
.dvp-brand { display:flex; align-items:center; gap:11px; flex-shrink:0; }
.dvp-brand p::before,.dvp-members button::before {
  content:""; display:inline-block; width:7px; height:7px; margin-right:6px; border-radius:50%; background:var(--muted);
}
.dvp-brand p[data-ready=true]::before,.dvp-members button::before { background:#25b695; }
.dvp-members button[data-busy=true]::before { background:#e5a349; }
.dvp-chat-head { align-items:center; margin-bottom:16px; }
.dvp-head-actions { justify-content:flex-end; }
.dvp-head-actions button { max-width:190px; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; }
.dvp-head-actions .dvp-tag { background:transparent; color:var(--muted); padding-inline:6px; font-weight:500; }
.dvp-chat { box-shadow:0 5px 24px #24255008; }
.dvp-chat-main { display:flex; flex:1; min-width:0; min-height:0; flex-direction:column; }
.dvp-team-line > .dvp-avatar { display:grid; place-items:center; min-width:0; width:30px; height:30px;
  flex:none; color:var(--teal); background:var(--tag); border-radius:11px; font-weight:bold; }
.dvp-team-line [role=status] { min-width:0; }
.dvp-team > .dvp-team-line > [role=status] { text-overflow:ellipsis; overflow:hidden; white-space:nowrap; }
.dvp-team-who { margin-right:4px; }
.dvp .dvp-team button[aria-expanded=true],.dvp button[aria-pressed=true]:not(.dvp-workspace button) {
  background:var(--tag); color:var(--teal); border-color:var(--glow);
}
.dvp .dvp-team button[data-attention=true] { color:var(--amber); background:var(--warn-bg); border-color:transparent; }
.dvp-panel-title strong { font-size:16px; }
.dvp-panel-title small,.dvp-team-job small { color:var(--muted); font-size:12px; }
.dvp-members { margin:0; gap:6px; }
.dvp-members button { font-size:12px; font-weight:550; }
.dvp-wechat { border-top:0; padding:0; }
.dvp-wechat .dvp-team-line strong { color:var(--ok); }
.dvp-wechat .dvp-team-line > span { flex:1 0 100%; order:3; }
.dvp-wechat .dvp-team-line button { margin-left:auto; }
.dvp-tray-settings { display:grid; gap:9px; background:var(--inset); border-radius:12px; padding:14px; }
.dvp-tray-settings .dvp-muted { margin:0 0 4px 23px; line-height:1.6; }
.dvp-receivers { display:flex; flex-wrap:wrap; gap:6px; font-size:11px; color:var(--muted); }
.dvp-receivers span { padding:4px 7px; border-radius:6px; background:var(--inset); }
.dvp-receivers [data-ready=true] { color:var(--ok); background:var(--ok-bg); }
.dvp-receive-actions { margin:3px 0; }
.dvp .dvp-receive-actions button { font-size:12px; padding:6px 9px; color:var(--teal); }
.dvp-job-title { line-height:1.55; }
.dvp-team-job,.dvp-batch,.dvp-plan,.dvp-wechat,.dvp-notes {
  border:1px solid var(--line); background:var(--card); border-radius:14px; padding:13px; overflow-wrap:anywhere;
}
.dvp-team-job .dvp-team-line:empty { display:none; }
.dvp-team-job .dvp-team-line button { color:var(--teal); font-size:12px; }
.dvp-team-job .dvp-team-line button.dvp-primary { color:var(--primary-ink); }
.dvp-state { color:var(--teal); background:var(--tag); margin-left:auto; border-radius:6px; font-size:11px; padding:4px 8px; }
.dvp-team-job:is([data-status=review],[data-status=waiting]) { border-color:color-mix(in srgb,var(--amber) 40%, var(--line)); }
.dvp-team-job:is([data-status=review],[data-status=waiting]) .dvp-state,.dvp-warning { color:var(--amber); background:var(--warn-bg); }
.dvp-team-job:is([data-status=done],[data-status=submitted]) .dvp-state { color:var(--ok); background:var(--ok-bg); }
.dvp-team-job:is([data-status=blocked],[data-status=failed],[data-status=uncertain]) .dvp-state { color:var(--alert); background:var(--alert-bg); }
.dvp-team-review { margin-top:5px; grid-template-columns:minmax(0,1fr); }
.dvp-team-review .dvp-team-plain { padding:10px 12px; background:var(--card); border-radius:10px; line-height:1.6; }
.dvp-team-review .dvp-team-line > span { flex-basis:100%; }
.dvp-team-review .dvp-team-line strong { flex:1; }
.dvp .dvp-team-review .dvp-team-line > button:not(.dvp-primary) { padding:4px 7px; font-size:11px; }
.dvp .dvp-team-review .dvp-primary { padding:9px; width:100%; }
.dvp-filters { display:flex; gap:4px; }
.dvp-filters button { background:transparent; color:var(--muted); font-size:12px; border:0; padding:6px 10px; }
.dvp-batch,.dvp-plan,.dvp-plan-step,.dvp-notes { display:grid; gap:10px; grid-template-columns:minmax(0,1fr); }
.dvp-batch progress { width:100%; accent-color:var(--primary); height:7px; }
.dvp-batch .dvp-team-job { border:0; border-top:1px solid var(--line); border-radius:0; padding:12px 0 0; }
.dvp-goal { line-height:1.6; font-weight:600; }
.dvp-warning { font-size:12px; padding:9px; border-radius:8px; }
.dvp-plan-step { gap:8px; border-top:1px solid var(--line); padding-top:12px; }
.dvp-plan-step select { flex:1; font-size:12px; padding:5px; min-height:32px; }
.dvp-index { display:grid; place-items:center; width:24px; height:24px; color:var(--teal); background:var(--tag); border-radius:8px; font-size:12px; }
.dvp-plan-step textarea { min-height:68px; padding:8px; }
.dvp-deps,.dvp-deps label { display:flex; flex-wrap:wrap; align-items:center; gap:8px; color:var(--muted); font-size:12px; }
.dvp-deps label { gap:4px; cursor:pointer; }
.dvp-deps input { width:14px; height:14px; min-height:0; margin:0; accent-color:var(--teal); }
.dvp .dvp-add-step { color:var(--teal); border-style:dashed; }
.dvp-notes { background:var(--paper); }
.dvp-team-editor h3 { border-top:1px solid var(--line); padding-top:16px; }
.dvp-team-editor form { gap:14px; }
.dvp-welcome { display:grid; justify-items:center; gap:12px; margin:auto; text-align:center; padding:16px 0 36px; }
.dvp-pet { width:clamp(142px,21cqw,222px); color:var(--primary); }
.dvp-welcome h2 { font-size:clamp(19px,2.35cqw,27px); font-weight:720; letter-spacing:.015em; }
.dvp-welcome p { font-size:14px; color:var(--muted); line-height:1.75; }
.dvp-welcome > div { display:flex; gap:10px; margin-top:8px; flex-wrap:wrap; justify-content:center; }
.dvp-welcome button { padding:10px 16px; color:var(--teal); }
.dvp-bubble { border-radius:16px; padding:11px 16px; line-height:1.75; }
.dvp-bubble[data-side=pet] { border-top-left-radius:4px; }
.dvp .dvp-turn-divider { display:none; }
.dvp-composer:focus-within,.dvp-composer[data-plan=true] { border-color:var(--focus); box-shadow:0 0 0 3px var(--tag); }
.dvp-composer .dvp-text-input { border:0; outline:0 !important; font-size:15px; padding:8px; }
.dvp .dvp-composer .dvp-primary { min-width:auto; padding:10px 18px; }
.dvp-composer-actions button { background:transparent; font-size:12px; font-weight:550; color:var(--muted); padding:7px 10px; }
.dvp-native-hint { margin-left:auto; }
.dvp-voice-bar { flex-wrap:wrap; }
.dvp .dvp-voice-bar { padding:10px; background:var(--inset); border-radius:14px; }
@container pet (min-width: 900px) {
  .dvp-chat:has(.dvp-team[data-open=true]) { display:grid; grid-template-columns:minmax(0,1fr) clamp(345px,35cqw,432px); grid-template-rows:auto minmax(0,1fr); }
  .dvp-team[data-open=true] { display:contents; }
  .dvp-team[data-open=true] > .dvp-team-line { grid-column:1; border-bottom:1px solid var(--line); }
  .dvp-team-body { grid-column:2; grid-row:1 / 3; overflow:auto; border-left:1px solid var(--line); min-height:0; }
  .dvp-chat-main { grid-column:1; }
}
@container pet (max-width:899px) {
  .dvp-team-body:not([hidden]) { border-top:1px solid var(--line); }
  .dvp-shell { padding:12px; }
  .dvp-head-actions .dvp-tag { display:none; }
  .dvp-team > .dvp-team-line { padding:10px 12px; }
}
@container pet (max-width:620px) {
  .dvp-shell { padding:8px; }
  .dvp-chat-head { gap:6px; margin:0 2px 8px; }
  .dvp-brand { gap:5px; flex-shrink:1; }
  .dvp-brand h1 { font-size:16px; white-space:nowrap; }
  .dvp-brand p { font-size:11px; }
  .dvp-logo { width:34px; }
  .dvp-head-actions button { padding:6px 8px; font-size:12px; max-width:110px; }
  .dvp-team > .dvp-team-line { gap:5px; }
  .dvp-team > .dvp-team-line > [role=status] { flex-basis:100%; order:5; }
  .dvp-team-who { margin-right:auto; }
  .dvp-team-line > .dvp-avatar { width:24px; height:24px; border-radius:8px; }
  .dvp-team-body:not([hidden]),.dvp-transcript { padding:11px; gap:9px; }
  .dvp-composer-area { padding:9px; }
  .dvp .dvp-composer { padding:8px; gap:8px; }
  .dvp .dvp-composer-actions { gap:5px; }
  .dvp-composer-actions button { padding:6px; }
  .dvp .dvp-primary { padding:9px 12px; min-width:0; }
  .dvp .dvp-native-hint { font-size:11px; margin:0; }
  .dvp-field-grid { grid-template-columns:minmax(0,1fr); }
}
@container pet (max-width:455px) {
  .dvp-head-actions .dvp-icon,.dvp-team > .dvp-team-line button .dvp-icon { display:none; }
  .dvp-bubble { max-width:96%; }
  .dvp-team-line button { font-size:12px; padding:5px 7px; }
}
@container pet (max-width:366px) {
  .dvp-composer-actions .dvp-icon,.dvp-logo { display:none; }
}
${desktopPetStyles}
`
