/* =========================================================
   tools/journal.mjs — 日记文件 → data/records.json 的同步与发布工具

   用法：
     node tools/journal.mjs new [YYYY-MM-DD]   新建日记模板（默认今天）
     node tools/journal.mjs check              校验全部日记并对比当前数据
     node tools/journal.mjs sync               仅合并进 records.json（不提交）
     node tools/journal.mjs commit [YYYY-MM-DD] 合并 + git commit + push
     node tools/journal.mjs prune YYYY-MM-DD [--force]  删除记录与对应日记文件

   设计约定：
     · journal/YYYY-MM-DD.txt 是写作源文件，data/records.json 是站点数据源。
     · 正文是纯文本，不支持 Markdown、图片或多媒体。
     · 日期以文件名为准；同日期重复出现时更新而非新增。
     · 绝不删除 records.json 中没有对应日记文件的记录（显式 prune 除外）。
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  isValidDateString, sortRecords,
} from '../src/lib/data.js';
import { DEFAULT_BASE_VALUE } from '../src/lib/config.js';
import {
  parseJournalFile, resolveRecord, mergeRecords, readJournalFiles, DATE_FILE_RE,
} from './lib/journal-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const JOURNAL_DIR = path.join(REPO, 'journal');
const RECORDS_FILE = path.join(REPO, 'data', 'records.json');
const INDEX_FILE = path.join(REPO, 'data', 'index.json');

export { parseJournalFile, resolveRecord, mergeRecords, readJournalFiles, DATE_FILE_RE };

/* ---------------- 输出工具 ---------------- */

const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m',
};

const out = (s = '') => process.stdout.write(`${s}\n`);
const ok = (s) => out(`${C.green}✓${C.reset} ${s}`);
const warn = (s) => out(`${C.yellow}!${C.reset} ${s}`);
const fail = (s) => out(`${C.red}✗${C.reset} ${s}`);
const info = (s) => out(`${C.dim}${s}${C.reset}`);
const head = (s) => out(`\n${C.bold}${s}${C.reset}`);

function die(msg, code = 1) {
  fail(msg);
  process.exit(code);
}

/* ---------------- 基础读写 ---------------- */

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw new Error(`无法解析 ${path.relative(REPO, file)}：${err.message}`);
  }
}

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function baseValue() {
  const meta = readJSON(INDEX_FILE, {});
  const raw = meta?.base_value;
  // 基准可以是 0，所以不能把 null/undefined/'' 当成 0
  if (raw === null || raw === undefined || raw === '') return DEFAULT_BASE_VALUE;
  const v = Number(raw);
  return Number.isFinite(v) ? v : DEFAULT_BASE_VALUE;
}

function writeRecords(records) {
  const payload = records.map((r) => ({
    date: r.date,
    title: r.title,
    body: r.body,
    open: r.open,
    close: r.close,
  }));
  fs.writeFileSync(RECORDS_FILE, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
}

/* ---------------- Git ---------------- */

function git(args, opts = {}) {
  return spawnSync('git', args, {
    cwd: REPO,
    encoding: 'utf-8',
    ...opts,
  });
}

function gitOut(args) {
  const r = git(args);
  return (r.stdout || '').trim();
}

function gitRun(args, label) {
  const r = git(args);
  if (r.status !== 0) {
    fail(`${label} 失败`);
    if (r.stderr) out(r.stderr.trim().split('\n').map((l) => `  ${l}`).join('\n'));
    process.exit(1);
  }
  return r;
}

/**
 * 推送到远端。失败时按序尝试若干代理：
 *   1. 环境变量里的代理（HTTPS_PROXY / https_proxy）
 *   2. 本机 SOCKS5 代理 127.0.0.1:10808
 *   3. 交给 tools/v2ray.mjs：自动切换 V2rayN 节点直到有一个能用
 * 全部使用一次性 git 参数或子进程，不写入 git 全局配置。
 */
function pushWithFallback(branch) {
  const direct = git(['push', 'origin', branch]);
  if (direct.status === 0) return { ok: true, viaProxy: false };

  const stderr = `${direct.stderr || ''}${direct.stdout || ''}`;
  const looksLikeNetwork = /CONNECT tunnel failed|502|TLS|SSL|Unable to access|Connection reset|timed out|Could not connect|Failed to connect|Empty reply/i.test(stderr);
  if (!looksLikeNetwork) {
    fail('push 失败（非网络原因）');
    if (direct.stderr) out(direct.stderr.trim());
    return { ok: false, viaProxy: false };
  }

  const candidates = [];
  const envProxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (envProxy && !candidates.includes(envProxy)) candidates.push(envProxy);
  const socks = 'socks5://127.0.0.1:10808';
  if (!candidates.includes(socks)) candidates.push(socks);

  for (const proxy of candidates) {
    info(`直连失败，改用代理 ${proxy} 重试…`);
    // 只设置 http.proxy：git 的 https.proxy 在部分代理下会导致 CONNECT 隧道失败
    const attempt = git(['-c', `http.proxy=${proxy}`, 'push', 'origin', branch]);
    if (attempt.status === 0) return { ok: true, viaProxy: proxy };
    if (attempt.stderr) info(attempt.stderr.trim().split('\n')[0]);
  }

  const v2rayScript = path.join(REPO, 'tools', 'v2ray.mjs');
  if (fs.existsSync(v2rayScript)) {
    info('代理仍不通，尝试自动切换 V2rayN 节点…');
    const viaNode = spawnSync(
      process.execPath,
      ['--no-warnings', v2rayScript, 'with-proxy', 'git', 'push', 'origin', branch],
      { cwd: REPO, encoding: 'utf-8' },
    );
    if (viaNode.status === 0) return { ok: true, viaProxy: 'v2rayN 自动换节点' };
    if (viaNode.stdout) info(viaNode.stdout.trim().split('\n').slice(-3).join('\n'));
  }

  fail('push 失败（所有代理与节点重试后仍失败）');
  return { ok: false, viaProxy: null };
}

/* ---------------- 子命令 ---------------- */

function cmdNew(args) {
  const date = args[0] || todayISO();
  if (!isValidDateString(date)) die(`日期无效：${date}（应为 YYYY-MM-DD）`);

  const file = path.join(JOURNAL_DIR, `${date}.txt`);
  if (fs.existsSync(file)) die(`${date}.txt 已存在，如需重写请直接编辑该文件。`);

  fs.mkdirSync(JOURNAL_DIR, { recursive: true });

  const existing = readJSON(RECORDS_FILE, []);
  const prev = sortRecords(existing).filter((r) => r.date < date).pop();
  const openDefault = prev ? prev.close : baseValue();

  // 模板正文留空，避免占位文字被误当成正文提交；校验会要求填写正文。
  const template = `---\ntitle:\nopen:\nclose:\n---\n\n`;
  fs.writeFileSync(file, template, 'utf-8');
  ok(`已创建 journal/${date}.txt`);
  info(`默认开盘价 ${openDefault}（取自上一条收盘价），可直接填进 open。`);
  info('必填：title、close 与正文；可选 open（留空则取上一条收盘价）。');
  info('所有点位只接受整数；正文为纯文本，不支持 Markdown、图片或多媒体。');
  info('写完后运行：node tools/journal.mjs check && node tools/journal.mjs commit');
}

function cmdCheck() {
  head('检查日记文件');
  const entries = readJournalFiles(JOURNAL_DIR);
  if (!entries.length) {
    warn(`journal/ 下没有日记文件。用 node tools/journal.mjs new ${todayISO()} 创建。`);
  }

  const existing = readJSON(RECORDS_FILE, []);
  const result = mergeRecords(existing, entries, baseValue());

  if (result.errors.length) {
    head('校验未通过');
    for (const e of result.errors) {
      fail(`${e.fileName}：`);
      for (const msg of e.errors) out(`    · ${msg}`);
    }
  } else {
    ok(`${entries.length} 篇日记全部通过校验`);
  }

  head('与当前数据的差异');
  if (!result.added.length && !result.updated.length) {
    info('没有变化，data/records.json 已是最新。');
  } else {
    if (result.added.length) info(`新增 ${result.added.length} 条：${result.added.join('、')}`);
    if (result.updated.length) info(`更新 ${result.updated.length} 条：${result.updated.join('、')}`);
  }

  const journalDates = new Set(entries.map((e) => e.record.date));
  const onlyInJson = existing.filter((r) => !journalDates.has(r.date));
  if (onlyInJson.length) {
    info(`${onlyInJson.length} 条记录仅存在于 data/records.json（将原样保留）：${onlyInJson.map((r) => r.date).join('、')}`);
  }

  return result.errors.length === 0;
}

function cmdSync() {
  const entries = readJournalFiles(JOURNAL_DIR);
  if (!entries.length) die('journal/ 下没有日记文件，无事可做。');

  const existing = readJSON(RECORDS_FILE, []);
  const result = mergeRecords(existing, entries, baseValue());
  if (result.errors.length) {
    head('校验未通过，未写入任何文件');
    for (const e of result.errors) {
      fail(`${e.fileName}：${e.errors.join('；')}`);
    }
    process.exit(1);
  }

  writeRecords(result.records);
  ok(`已合并 ${result.added.length} 条新增、${result.updated.length} 条更新`);
  info(`data/records.json 现有 ${result.records.length} 条记录`);
}

/**
 * 显式删除指定日期的记录与对应日记源文件。
 * 必须指名日期；不传 --force 时只列出将删除的内容。
 */
function cmdPrune(args) {
  const dates = args.filter((a) => !a.startsWith('--'));
  if (!dates.length) die('请指定要删除的日期，例如：node tools/journal.mjs prune 2026-10-27');
  const force = args.includes('--force');

  const existing = readJSON(RECORDS_FILE, []);
  const byDate = new Map(existing.map((r) => [r.date, r]));
  const targets = [];
  for (const d of dates) {
    if (!isValidDateString(d)) die(`日期格式无效：${d}`);
    const file = path.join(JOURNAL_DIR, `${d}.txt`);
    if (!byDate.has(d) && !fs.existsSync(file)) {
      warn(`没有这条记录或日记文件，跳过：${d}`);
      continue;
    }
    targets.push({ date: d, record: byDate.get(d), file });
  }
  if (!targets.length) {
    info('没有需要删除的内容。');
    return;
  }

  head('将要删除的记录与源文件');
  for (const t of targets) {
    const summary = t.record ? `${t.record.title}  收 ${t.record.close}` : '（仅存在 journal 文件）';
    out(`  ${t.date}  ${summary}  [${fs.existsSync(t.file) ? t.file.slice(REPO.length + 1) : '无源文件'}]`);
  }
  if (!force) {
    info('确认无误后加 --force 执行删除。');
    return;
  }

  const remove = new Set(targets.map((t) => t.date));
  const kept = existing.filter((r) => !remove.has(r.date));
  writeRecords(kept);
  for (const t of targets) {
    if (fs.existsSync(t.file)) fs.unlinkSync(t.file);
  }
  ok(`已删除 ${targets.length} 条记录及其源文件`);
  info(`data/records.json 现有 ${kept.length} 条记录`);
}

function cmdCommit(args) {
  const only = args[0];
  const entries = readJournalFiles(JOURNAL_DIR);
  if (!entries.length) die('journal/ 下没有日记文件，无事可提交。');

  const selected = only
    ? entries.filter((e) => e.record.date === only)
    : entries;
  if (only && !selected.length) die(`journal/ 下没有 ${only}.txt`);

  const existing = readJSON(RECORDS_FILE, []);
  const result = mergeRecords(existing, selected, baseValue());
  if (result.errors.length) {
    head('校验未通过，已中止，未修改任何文件');
    for (const e of result.errors) {
      fail(`${e.fileName}：`);
      for (const msg of e.errors) out(`    · ${msg}`);
    }
    process.exit(1);
  }

  head('本次变更');
  if (result.added.length) info(`新增：${result.added.join('、')}`);
  if (result.updated.length) info(`更新：${result.updated.join('、')}`);
  if (!result.added.length && !result.updated.length) {
    warn('内容与 data/records.json 完全一致，无需提交。');
    return;
  }

  writeRecords(result.records);
  ok(`data/records.json 已更新（当前 ${result.records.length} 条）`);

  // 只暂存本次涉及的记录与对应日记文件，避免混入无关改动
  const changedDates = [...result.added, ...result.updated];
  const paths = ['data/records.json', ...changedDates.map((d) => path.join('journal', `${d}.txt`))];
  gitRun(['add', '--', ...paths], 'git add');

  const staged = gitOut(['diff', '--cached', '--name-only']);
  if (!staged) {
    warn('暂存区为空，跳过提交。');
    return;
  }
  info(`已暂存：${staged.split('\n').join('、')}`);

  const branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD']) || 'main';
  const dates = [...result.added, ...result.updated].sort();
  const message = dates.length === 1
    ? `journal: ${dates[0]}`
    : `journal: ${dates.join(', ')}`;

  gitRun(['commit', '-m', message], 'git commit');
  ok(`已提交：${message}`);

  const pushed = pushWithFallback(branch);
  if (!pushed.ok) {
    head('提交已完成，但推送失败');
    info('本地提交是安全的，稍后重试推送即可：');
    info(`  git push origin ${branch}`);
    process.exit(2);
  }
  ok(`已推送到 origin/${branch}${pushed.viaProxy ? `（经由代理 ${pushed.viaProxy}）` : ''}`);
  info('GitHub Pages 会在数分钟后自动重新构建并发布。');
}

/* ---------------- 入口 ---------------- */

const [command, ...args] = process.argv.slice(2);

function runCli() {
  switch (command) {
    case 'new': cmdNew(args); break;
    case 'check': process.exit(cmdCheck() ? 0 : 1); break;
    case 'sync': cmdSync(); break;
    case 'prune': cmdPrune(args); break;
    case 'commit': cmdCommit(args); break;
    default:
      out(`${C.bold}YSI 日记工具${C.reset}

  node tools/journal.mjs new [YYYY-MM-DD]    新建日记模板（默认今天）
  node tools/journal.mjs check               校验全部日记并对比当前数据
  node tools/journal.mjs sync                合并进 data/records.json（不提交）
  node tools/journal.mjs commit [YYYY-MM-DD] 合并 + git commit + push
  node tools/journal.mjs prune YYYY-MM-DD [--force] 删除记录及对应日记文件

  日期以文件名（journal/YYYY-MM-DD.txt）为准。正文为纯文本。`);
      if (command) process.exit(1);
  }
}

// 作为模块被导入时不执行 CLI（便于单元测试）
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
