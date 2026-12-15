# 梦澄指数 · Yumesumi Index

> A Journal, Expressed as an Index.
> 用指数表达日记，用记录留住时间。

一个部署在 GitHub Pages 上的个人静态网站。以日记和主观感受为内核，用模拟股票指数的视觉语言呈现——每日点位、涨跌、日 K 线与历史记录。

它不是一个真实的金融市场。点位只代表记录本身。

- 线上站点：<https://index.yumesumi.cyou/>
- 品牌主站：<https://yumesumi.cyou/>
- 本仓库：<https://github.com/Yumesumi/Yumesumi-Index>

---

## 快速开始

```bash
npm ci            # 安装构建期依赖（Vite、playwright-core）
npm run dev       # 本地开发服务器 http://127.0.0.1:8099/
npm run build     # 构建 dist/，并自动检查源数据与产物
npm run preview   # 在 8099 端口预览 dist/
npm run check     # 单元测试 + 数据/日记/产物检查
npm run test      # 仅运行 node:test 单元测试
```

站点使用 ES Modules 与 `fetch` 读取 JSON，**不能直接双击打开 `index.html`**。请使用 `npm run dev` 或 `npm run preview`。

运行时没有任何第三方依赖：HTML、CSS、原生 SVG、ES Modules。Vite 只负责打包、压缩与资源路径处理。

---

## 架构

```text
/
├── index.html                  # 静态外壳：环境层、侧栏、顶栏、移动端菜单
├── src/
│   ├── main.js                 # 入口：样式 + app
│   ├── app.js                  # 状态、hash 路由、模态框、导出
│   ├── lib/
│   │   ├── config.js           # 共享常量（基准兜底、分页、MA 周期、防抖）
│   │   ├── data.js             # 数据加载、严格校验、指标计算、CSV/JSON
│   │   ├── plaintext.js        # 日记正文的安全纯文本渲染（无 Markdown）
│   │   ├── chart.js            # 原生 SVG 盘面（时间轴、缩放拖拽、MA7/25/99）
│   │   ├── selectors.js        # 时间窗口、搜索、年份归档
│   │   └── ambience.js         # 星场、显现动效、滚动状态
│   ├── components/
│   │   ├── layout.js           # 导航、标题、状态
│   │   ├── ui.js               # 模态框、Toast、下载、空状态
│   │   ├── entry-card.js       # 日记单行条目与详情行情条
│   │   ├── chart-controls.js   # 时间窗口与 MA7/25/99 控件
│   │   └── icons.js            # 内联 SVG 图标
│   ├── views/                  # overview / journal / methodology
│   └── styles/                 # tokens / base / layout / components / views / motion
├── public/
│   ├── brand/logo.svg          # 品牌标记
│   └── fonts/                  # MiSans 分片（woff2 + unicode-range）
├── data/
│   ├── index.json              # 指数元信息
│   ├── events.json             # 图表事件标记（日期 + 标签）
│   └── records.json            # 正式记录（站点唯一数据源）
├── journal/                    # 日记源文件（YYYY-MM-DD.txt，纯文本）
├── tools/                      # 本地工具与校验脚本
├── tests/                      # node:test 单元测试
├── CNAME                       # index.yumesumi.cyou
├── vite.config.js
├── package.json / package-lock.json
└── .github/workflows/deploy.yml
```

### 设计体系

与梦澄中心共用一套视觉语言：

- 近黑紫背景、低饱和薰衣草紫重点色、细描边、克制的环境光。
- MiSans 字体，按 unicode-range 分片加载；拉丁分片预加载。
- 玻璃材质分三级：主要面板（`glass`）、次级卡片（`glass-soft`）、数据面板（`panel-data`）。
- 动效只使用 `transform` / `opacity`；支持 `prefers-reduced-motion`；移动端关闭次级卡片的 `backdrop-filter`。
- 所有颜色、字体、间距、圆角、阴影、动效参数集中在 `src/styles/tokens.css`。

K 线图使用原生 SVG，无图表库：

- 时间轴按真实记录日期排布，缺失日期留出间隔，不补造 K 线。
- 概览页首屏展示当前指数摘要与 K 线；页面底部是「详细历史」行情表，与盘面窗口同步。
- 日记页使用单行归档列表；详情弹窗展示标题、开盘/收盘、涨跌和纯文本正文。
- 时间窗口：7 天 / 30 天 / 90 天 / 180 天 / 1 年 / 3 年 / 成立来；桌面滚轮缩放，移动端双指缩放，拖拽平移。
- MA7 / MA25 / MA99 基于全部真实记录计算；预设窗口、缩放、平移与 MA 切换只更新盘面局部。
- 事件标记来自 `data/events.json`，只有落在当前窗口内才绘制竖线与标签。

---

## 数据规则

### `data/index.json`

```json
{
  "name": "Yumesumi Index",
  "name_zh": "梦澄指数",
  "symbol": "YSI",
  "base_value": 0,
  "base_date": "2017-11-11",
  "frequency": "daily",
  "data_mode": "manual"
}
```

基准点位为 `0`：累计百分比没有可比基数，页面显示「—」；累计涨跌额仍然准确。基准兜底值统一为 `0`（见 `src/lib/config.js`）。

### `data/events.json`

```json
[
  { "date": "2026-07-15", "label": "梦澄指数IPO" }
]
```

每项只包含合法日期 `date` 与非空标签 `label`，由构建检查校验。

### `data/records.json`

按日期升序的数组，每个日期最多一条记录，**只包含以下五个字段**：

```json
[
  {
    "date": "2026-10-27",
    "title": "不急着给今天下结论",
    "body": "在这里写入当天真实的日记。",
    "open": 1074,
    "close": 1086
  }
]
```

- `date`：`YYYY-MM-DD`。
- `title`、`body`：非空字符串；正文是纯文本，不支持 Markdown、图片或多媒体。
- `open`、`close`：JSON 整数，不能是小数、字符串、布尔或 `null`。
- 不再包含 `ohlc` 嵌套结构，也不再有 `mood`、`energy`、`tags`、`cover` 字段。

### 指数规则

```text
日涨跌额  = 当日收盘价 − 上一条有效记录的收盘价
日涨跌幅  = 日涨跌额 ÷ |上一条有效记录收盘价| × 100%
累计变化  = 最新收盘价 − 基准点位
```

- 第一条记录以基准点位作为比较对象。
- 相邻记录可以相隔数天；中间没有记录的日期不会生成 K 线。
- 点位可以是负数；涨跌幅分母取前收绝对值，保证符号与涨跌额一致。前收为 0 时涨跌幅显示「—」。
- 开盘价与收盘价只接受整数；收盘价必填，开盘价缺省取上一条记录的收盘价。

---

## 写日记与发布

`journal/` 是写作源目录，每篇日记一个 `YYYY-MM-DD.txt` 文件；正文为纯文本，不支持 Markdown、图片或其他多媒体。

```bash
node tools/journal.mjs new      # 新建模板（默认今天，可传日期）
node tools/journal.mjs check    # 校验全部日记并对比 records.json
node tools/journal.mjs sync     # 仅合并进 data/records.json
node tools/journal.mjs commit   # 合并 + git commit + push
node tools/journal.mjs prune YYYY-MM-DD --force  # 显式删除记录与对应源文件
```

写完日记后也可以直接说「提交今天的日记」，由 `ysi-journal-commit` skill 代劳。

### 文件格式

```text
---
title: 不急着给今天下结论
open: 1074
close: 1086
---

在这里写正文。支持空行分段，单换行保留为换行；不做 Markdown 解析。
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 标题 |
| `close` | 是 | 收盘价，站点以它计算涨跌 |
| 正文 | 是 | `---` 之后的内容，纯文本 |
| `open` | 否 | 开盘价，缺省取上一条记录的收盘价 |
| `date` | 否 | 冗余字段，与文件名不一致时报错 |

旧字段 `mood`、`energy`、`tags`、`cover` 属于未知字段，会导致校验失败。

### 两个文件的关系

| | 角色 | 谁写 |
|---|---|---|
| `journal/*.txt` | 写作源文件 | 手动编辑 |
| `data/records.json` | 站点数据源 | 由 `journal.mjs` 从 journal/ 合并生成 |

同日期重复提交是更新；缺失日期不补造；价格缺失、非整数或类型错误时整体拒绝且不写入文件；`records.json` 中没有对应日记文件的记录会原样保留（除非显式 `prune`）。

单日 `commit YYYY-MM-DD` 只暂存该日期对应的源文件与 `records.json`。`prune` 会同时删除记录与对应 `.txt` 文件。

### 站点只读

网页端不提供新建、编辑、导入或清除浏览器缓存入口，也不会写入 `localStorage`。导出的 JSON / CSV 只用于备份，不会改动仓库或线上数据。CSV 包含日期、开盘、收盘、日涨跌额、日涨跌幅、相对基准累计、标题与正文。

---

## 历史序列

当前 `journal/` 与 `data/records.json` 共 **3,321 条**（2017-11-11 ~ 2026-12-14）。前 3,300 条由 `tools/gen-history.mjs` 生成，2026-11-24 之后为逐日追加。

生成器端点固定为 2026-11-23，不会随系统日期自动延伸。它会覆盖 `journal/` 下所有日期文件，因此默认检测到已有日记时会拒绝执行；确认要重建生成数据时先备份手写日记，再加 `--force`：

```bash
node tools/gen-history.mjs --stats   # 查看数量、极值与连续跌幅
node tools/gen-history.mjs --dry     # 只打印计划
node tools/gen-history.mjs --force   # 覆盖写入 journal/*.txt
node tools/journal.mjs sync
```

---

## 验证

```bash
npm run check           # node:test 单元测试 + 源数据/日记/产物检查
npm run build           # 构建并检查 dist/ 产物（CNAME、字体、数据、哈希资源）
npm run check:e2e       # 桌面/移动端/空数据/减少动效/只读边界/事件竖线（需 playwright-core）
npm run check:subpath   # 子路径部署验收（自动构建临时产物）
npm run verify:production # 线上检查（默认 https://index.yumesumi.cyou/）
node tools/journal-e2e.mjs # 临时沙箱跑通 new → check → sync → commit → push → prune
```

单元测试位于 `tests/`，使用 Node 内置 `node:test`，不依赖额外测试框架。浏览器测试按需在本地运行，不加入 GitHub Actions；`tools/lib/browser.mjs` 会按 `YSI_CHROME`、`playwright-core` 自带路径与常见缓存目录查找 Chromium，可用 `YSI_CHROME` 指定路径。

`npm run verify:production` 直接访问线上域名，验证 HTML、数据、CNAME、HTTPS 跳转、字体、图表、返回主站按钮、移动端菜单焦点与哈希路由。可用 `YSI_PRODUCTION_URL` 指向其他部署地址；网络需要代理时设置 `YSI_PROXY=http://127.0.0.1:10808`。

---

## 部署（GitHub Actions）

`main` 分支的推送会触发 `.github/workflows/deploy.yml`：

1. 检出代码，按 `.nvmrc` 安装 Node 22，使用 npm 缓存。
2. `npm ci` 安装锁定依赖。
3. `npm run check`：node:test 单元测试与源数据/日记/build-check。
4. `npm run build`：Vite 构建 `dist/`，`postbuild` 再次检查产物完整性。
5. 上传 `dist/` 为 Pages artifact 并部署到 GitHub Pages。

构建或任一步校验失败时不会上传 artifact，也不会发布新版本。

### 自定义域名与子路径

站点部署在自定义域名根路径，`base` 为 `/`，资源与数据都从根路径加载。如需临时部署到 `https://<user>.github.io/<repo>/`：

```bash
YSI_BASE=/Yumesumi-Index/ npm run build
```

Vite 会给 JS/CSS/字体加上子路径前缀，`data.js` 通过 `import.meta.env.BASE_URL` 读取数据。

---

## 代理与网络

`tools/v2ray.mjs` 管理本机 V2rayN，并在代理不可用时自动切换节点。

```bash
node tools/v2ray.mjs status              # 查看状态
node tools/v2ray.mjs nodes               # 列出节点（按延迟排序）
node tools/v2ray.mjs use <序号|名称>     # 切换节点
node tools/v2ray.mjs ensure              # 确保可用，不通则自动换节点
node tools/v2ray.mjs with-proxy <命令...> # 在代理可用时执行命令
```

`tools/journal.mjs` 的 push 已接入该工具：直连失败 → 环境代理 → SOCKS5 → 自动切换 V2rayN 节点重试。git 代理只设置 `http.proxy`。

---

## 隐私提醒

GitHub Pages 上的站点是公开的，仓库里的 `data/records.json` 与 `journal/` 同样公开。

**正式发布前请确认日记内容适合公开阅读，不要把密码、账号信息、密钥或任何不希望公开的细节提交进公开仓库。**

---

## 免责声明

YSI 不是金融资产，不构成任何投资建议。上涨与下跌的颜色只是记账符号，不表示人生价值的高低，也不用于比较任何真实市场的涨跌。
