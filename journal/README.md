# journal/ — 日记源文件

这里是手写日记的地方。每个文件是一天的记录，文件名即日期；正文是纯文本，不支持 Markdown、图片或多媒体。

```
journal/
├── TEMPLATE.txt          # 模板
├── 2026-10-27.txt
└── 2026-10-29.txt
```

## 快速开始

```bash
# 1. 新建今天的日记模板（会提示上一条收盘价）
node tools/journal.mjs new

# 2. 编辑 journal/YYYY-MM-DD.txt：填写 title、open/close 和正文

# 3. 校验（不会修改任何文件）
node tools/journal.mjs check

# 4. 合并进 data/records.json 并提交推送
node tools/journal.mjs commit
```

也可以直接说「提交今天的日记」，由 `ysi-journal-commit` skill 代劳。

## 文件格式

```text
---
title: 不急着给今天下结论
open: 1074
close: 1086
---

这里是正文。

空行分段；单换行保留为换行。
```

`---` 包裹的是头部字段，之后是正文。正文按字面文本展示：原始 HTML 会被转义，`**粗体**`、`# 标题`、`![图片](...)` 等 Markdown 语法不会被解析。

### 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 标题 |
| `close` | 是 | 收盘价，站点以它计算涨跌 |
| 正文 | 是 | `---` 之后的内容，纯文本 |
| `open` | 否 | 开盘价，缺省取**上一条**记录的收盘价 |
| `date` | 否 | 冗余字段，与文件名不一致时以文件名为准并报错 |

以下旧字段已移除，写入会导致「未知字段」校验失败：`mood`、`energy`、`tags`、`cover`。

## 规则

- **日期以文件名为准**，文件名必须是 `YYYY-MM-DD.txt`。
- **同日期只有一个文件**。重复保存同一天是**更新**那条记录，不会产生第二条。
- **点位只接受整数**，不能填写小数。
- **收盘价必填**，开盘价缺省取上一条记录的收盘价。
- **缺失日期不补造记录**。
- `data/records.json` 里没有对应日记文件的记录会被**原样保留**，不会被同步脚本删除。
- 需要删除某一天时使用 `node tools/journal.mjs prune YYYY-MM-DD --force`，它会同时删除记录与对应源文件。

## 两个文件的关系

| | 角色 | 谁写 |
|---|---|---|
| `journal/*.txt` | 写作源文件 | 手动编辑 |
| `data/records.json` | 站点数据源 | 由脚本从 journal/ 合并生成 |

网站只读 `data/records.json`。Vite 构建时会把 `data/` 复制进 `dist/`，GitHub Actions 再发布 `dist/`。

## ⚠️ 隐私

这个目录里的内容**会随仓库一起公开**（GitHub Pages 站点是公开的）。写之前确认内容适合公开阅读，不要把密码、账号、密钥或个人秘密写进日记。
