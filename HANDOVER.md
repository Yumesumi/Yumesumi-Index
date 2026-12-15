# 梦澄指数 · 交接文档（给下一个 Agent）

更新时间：2026-12-15  
仓库：<https://github.com/Yumesumi/Yumesumi-Index>  
线上：<https://index.yumesumi.cyou/>

> 本文件是 agent 交接说明。用户向稳定规则以 `README.md` 为准，本文件记录当前状态、数据约定和接手时容易踩的坑。

---

## 0. 当前状态

- 本轮重构已提交并推送到 `main`，GitHub Actions 部署成功；线上站点已更新为新版。
- 本地 `npm run verify:production` 已通过（33 项）；线上数据已是新版扁平结构。
- 本轮主要改动：
  - 数据模型扁平化为 `{ date, title, body, open, close }`，移除了 `ohlc` 嵌套、`mood`、`energy`、`tags`、`cover`。
  - `journal/*.md` 全部迁移为 `journal/*.txt`（3,321 篇），正文改为纯文本；`TEMPLATE.txt` 与 `journal/README.md` 同步更新。
  - 删除 Markdown 渲染器、图片/封面展示、相关样式与 `public/images/`。
  - 新增 `src/lib/config.js`、`src/lib/plaintext.js`、`data/events.json`、`tools/lib/journal-core.mjs`、`tools/lib/browser.mjs`、`tests/`。
  - 日记搜索加防抖、图表重绘加 rAF 节流、移除无效的倾斜监听、修复移动端菜单与 skip link。
  - 测试迁移到 Node 内置 `node:test`；浏览器 e2e/子路径验收/线上验收更新路径探测与动态数据断言（**未**加入 GitHub Actions）。
  - 修复单日 commit 缺省 open 取到基准值、commit 误暂存整个 journal/、prune 不删源文件等问题。
- 最近一次本地验证见第 6 节。

数据现状：

- `data/records.json`：**3,321 条**，`2017-11-11 ~ 2026-12-14`
- `data/events.json`：1 条事件标记（`2026-07-15 梦澄指数IPO`）
- `data/index.json`：`frequency: "daily"`，`base_value: 0`，`base_date: 2017-11-11`

---

## 1. 接手前必须知道的规则

1. **记录只有五个字段：`date`、`title`、`body`、`open`、`close`。**
   - 没有 `ohlc` 嵌套，没有 high/low，也没有 mood/energy/tags/cover。
   - 价格必须是整数；`null`、空串、布尔、字符串数字都会被严格校验拒绝。
   - K 线只画开盘到收盘的实体，没有上下影线。
   - 事件标记在 `data/events.json`，不要在 `chart.js` 里写死。
2. **日记源文件是 `journal/YYYY-MM-DD.txt`，正文为纯文本。**
   - 头部只接受 `title`、`open`、`close`（可选的 `date` 仅做一致性检查）。
   - 不支持 Markdown、图片、链接渲染或任何多媒体；`plaintext.js` 只做转义、分段与换行。
   - 不要在项目中重新引入 richtext / Markdown 渲染器或图片字段。
3. **不要随手运行 `node tools/gen-history.mjs`。**
   - 它会删除并重写所有 `journal/YYYY-MM-DD.txt`。脚本默认在检测到已有日期文件时拒绝执行，必须显式加 `--force`；仍应先备份真实手写日记。
   - 生成器固定端点为 2026-11-23；2026-11-24 之后的 21 条是逐日追加的。
4. **不要恢复独立历史页面。**
   - `#/history` 由 `normalizeHash()` 归一到 `#/overview`，有测试保护。
5. **不要重新引入高/低字段、MA 按钮以外的金融装饰。**
   - 保留 MA7 / MA25 / MA99。
6. **网页端只读。**
   - 网页不提供新建/编辑/导入/清缓存入口，不写 `localStorage`；发布仍需 `journal.mjs` + Git。

---

## 2. 技术栈与结构

- 原生 HTML / CSS / ES Modules；运行时零依赖。
- Vite 7 负责构建、压缩、资源哈希与子路径 base。
- 开发依赖：`vite`、`playwright-core`（仅本地浏览器测试）。
- 单元测试：Node 22 内置 `node:test`（`tests/*.test.mjs`）。
- 部署：GitHub Actions → GitHub Pages。

```text
index.html
src/
  main.js / app.js
  lib/config.js      # 基准兜底、分页、MA 周期、默认窗口、搜索防抖
  lib/data.js        # 加载、严格校验、指标、CSV/JSON、事件加载
  lib/plaintext.js   # 纯文本正文转义与分段
  lib/chart.js       # 原生 SVG 盘面（rAF 节流重绘、事件来自 options.events）
  lib/selectors.js   # 时间窗口、搜索（带缓存）、归档
  lib/ambience.js    # 星场、显现（共享 IntersectionObserver）、滚动状态
  components/        # layout / ui / entry-card / chart-controls / icons
  views/             # overview / journal / methodology
  styles/            # tokens / base / layout / components / views / motion
public/              # brand、fonts（无图片目录）
data/                # index.json、events.json、records.json
journal/             # 3,321 个 YYYY-MM-DD.txt 源文件 + TEMPLATE.txt + README.md
tools/
  journal.mjs        # CLI：new / check / sync / commit / prune（含代理推送回退）
  lib/journal-core.mjs # 解析、补全、合并（可单元测试）
  lib/browser.mjs    # Chromium 路径探测与启动
  gen-history.mjs    # 固定端点生成器（有 --force 护栏）
  build-check.mjs    # 源数据、事件、记录字段、journal 同步、dist 产物检查
  e2e.mjs / acceptance.mjs / verify-production.mjs / journal-e2e.mjs
  serve.mjs / v2ray.mjs
tests/               # data / journal / plaintext 单元测试
```

---

## 3. 页面与交互

- **概览**：当前指数摘要 + K 线；底部「详细历史」行情表跟随盘面窗口。
  - 默认窗口 90 天；7 天 / 30 天 / 90 天 / 180 天 / 1 年 / 3 年 / 成立来。
  - 滚轮缩放、鼠标左键拖拽、移动端单指平移、双指缩放；拖拽/缩放通过 rAF 合并重绘。
  - 详细历史表每批 120 条；日记列表每批 24 条（统一来自 `config.js`）。
- **日记**：单行归档列表（日期 + 标题 + 箭头）；支持标题/正文搜索（150ms 防抖 + 输入法组合输入处理）与年份筛选；详情弹窗展示开盘/收盘、日变化、累计与纯文本正文。不显示封面、心境、标签或能量。
- **说明**：指数规则、开收盘规则、数据与发布、隐私。
- skip link 通过 `data-action="skip-main"` 聚焦主内容，不再改写 hash 路由。
- 移动端菜单关闭定时器会在重新打开时被清理；点击当前页导航链接也会关闭菜单。

---

## 4. 数据与日记流程

### 4.1 记录格式

```json
{
  "date": "2026-12-14",
  "title": "回撤修复",
  "body": "持续修复中",
  "open": -90010,
  "close": -89120
}
```

- 每个日期最多一条；缺失日期不补造；负数允许。
- 涨跌幅 = `(close - prevClose) / |prevClose| × 100`；前收为 0 时显示 `—`。
- `open` 缺省取上一条有效收盘价；单日 `commit` 也会基于完整时间线取前收。
- 导出 JSON 与仓库格式一致；CSV 包含日期、开收盘、涨跌、累计、标题、正文。

### 4.2 日记写作流程

```bash
node tools/journal.mjs new [YYYY-MM-DD]
# 编辑 journal/YYYY-MM-DD.txt（纯文本）
node tools/journal.mjs check
node tools/journal.mjs sync      # 仅合并
node tools/journal.mjs commit    # 合并 + commit + push（只暂存变更日期文件与 records.json）
node tools/journal.mjs prune YYYY-MM-DD --force  # 同时删除记录与对应 .txt
```

- `new` 生成的模板正文留空（避免占位句通过校验），CLI 会提示默认开盘价与字段规则。
- 头部只支持 `title`/`open`/`close`/`date`；`mood` 等旧字段会报未知字段。
- `.txt` 文件名是日期来源；无头部的文件正文即全部（但会因缺标题/收盘价校验失败）。

---

## 5. 构建、部署、网络

```bash
npm ci
npm run dev
npm run build
npm run preview
npm run check
npm run test
npm run check:e2e
npm run check:subpath
npm run verify:production
node tools/journal-e2e.mjs
```

- `vite.config.js`：base 默认 `/`；`YSI_BASE=/Yumesumi-Index/ npm run build` 可构建子路径版本。
- 构建会把 `data/`（含 `events.json`）、`CNAME`、`.nojekyll` 复制到 `dist/`；`public/images/` 已删除。
- GitHub Pages 自定义域名：`index.yumesumi.cyou`；Cloudflare 缓存 HTML 约 10 分钟。
- 浏览器测试不在 CI 中；本地 `tools/lib/browser.mjs` 自动探测 Chromium，可用 `YSI_CHROME` 覆盖。
- `tools/v2ray.mjs` 仍保留，`journal.mjs` 的 push 保留直连 → 环境代理 → SOCKS5 → 自动换节点回退。
- `verify-production.mjs` 已去掉写死的 3300 条与个人 Chrome 路径，改为断言线上记录为新版扁平结构。

---

## 6. 测试现状

- `npm run check`：node:test 单元测试（data/journal/plaintext）+ `build-check`（源数据、事件、字段白名单、journal 同步、每条记录有源文件）。
- `npm run build`：Vite 构建 + dist 产物完整性检查（含 `dist/data/events.json`、无图片目录）。
- `node tools/journal-e2e.mjs`：沙箱完整跑通 new → 空模板校验 → 合法提交 → 更新 → 缺省 open → 单日 commit 回归 → 非法拒绝 → 孤儿保留 → 远端推送 → prune。
- `node tools/e2e.mjs`：浏览器桌面/移动/平板/减少动效/空数据/只读边界/事件竖线/纯文本正文/skip link/移动端菜单。
- `node tools/acceptance.mjs`：子路径构建与路由验收。
- `node tools/verify-production.mjs`：只按 `YSI_PROXY` 启用代理（不继承宿主环境的 `HTTPS_PROXY`）；已对线上部署版本通过 33 项。

---

## 7. 已知注意点

- `tools/gen-history.mjs` 内部构造仍使用 `ohlc` 局部变量，但写出的 journal 与 records 已是新版纯文本/扁平结构；不要因为内部变量名恢复数据字段。
- `data/records.json` 当前 3,321 条，前 3,300 条为生成历史、之后 21 条为追加；不要在文档或测试中再次写死精确条数。
- 浏览器测试截图目录 `tools/shots/` 在 `.gitignore` 中，跑 e2e 会重建。
- `.workbuddy/` 为 agent 记忆目录，已被 `.gitignore` 忽略。
- 隐私：`journal/` 与 `data/records.json` 都会公开到 GitHub，发布前确认内容适合公开。
