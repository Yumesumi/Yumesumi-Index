/* =========================================================
   tools/gen-history.mjs — 生成梦澄指数的日频历史序列

   数据规则：
     · 点位只使用整数，不使用小数
     · 2017-11-11 至 2026-10-28 每天一篇
     · 2026-10-29 至 2026-11-04 连续 7 天，每天收盘跌幅超过 10%
     · 2026-11-04 梦澄集团破产，指数收于 -30000
     · 缓慢上涨与持续阴跌阶段的日波动上限约 ±2.5%
     · 大趋势交界处安排数日 ±5% 内的多空博弈
     · 2026-11-05 至 2026-11-23 按事件涨跌幅逐日波动
     · 日记正文为纯文本，头部只含 title/open/close
     · 只记录指数变化，不写生活与情绪

   用法：
     node tools/gen-history.mjs            写入 journal/ 日频文件
     node tools/gen-history.mjs --dry      只打印计划
     node tools/gen-history.mjs --stats    打印统计
     node tools/gen-history.mjs --dump     打印全部日期与收盘
     node tools/gen-history.mjs --force    覆盖已有 journal/*.txt（先备份手写日记）

   曲线构造：以 ANCHORS 为控制点按日线性插值，再叠加带种子的
   日级噪声；噪声在每个区间两端收敛到 0，锚点日期取精确整数。
   固定随机种子，重复运行结果一致。
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const JOURNAL_DIR = path.join(REPO, 'journal');

const START_DATE = '2017-11-11';
const HISTORY_END = '2026-10-28';
const CRASH_START = '2026-10-29';
const CRASH_FACTOR = 1.105;
const EVENT_END = '2026-11-04';
const CRASH_END = EVENT_END;
const EVENT_DAYS = {
  '2026-11-04': {
    close: -30000,
    title: '梦澄集团破产：指数直落 -30000',
    body: '梦澄集团破产的消息冲击市场，指数单日重挫。',
  },
};
const PEAK_CLOSE = 36741;

/* ---------------- 走势控制点 ----------------
   每一段是 [日期, 收盘点位]，中间按日线性插值。
   描述：2017~2019 震荡走高摸到 24000；2020~2022 高位横盘，
   2021.2.24 见顶 36741；22 年底跌回 8000；2023 起阴跌，
   2024.5.1 跌破基准线 0 后一路水下；2025.5.2-5.4 三连暴跌；
   2026.9.10 单日暴跌；2026.10.28 水下 12000。            */
const ANCHORS = [
  ['2017-11-11', 8600],
  ['2018-04-15', 12400],
  ['2018-11-18', 10800],
  ['2019-05-19', 18600],
  ['2019-12-22', 24000],
  ['2020-06-21', 26800],
  ['2020-12-20', 23200],
  ['2021-02-24', 36741],
  ['2021-09-26', 31200],
  ['2022-04-24', 28600],
  ['2022-11-27', 12400],
  ['2022-12-31', 8000],
  ['2023-06-25', 5200],
  ['2023-12-24', 3100],
  ['2024-04-28', 900],
  ['2024-05-01', -260],
  ['2024-11-24', -3400],
  ['2025-04-27', -6100],
  ['2025-05-02', -8400],
  ['2025-05-03', -10200],
  ['2025-05-04', -11900],
  ['2025-06-01', -10600],
  ['2025-11-02', -9600],
  ['2026-04-05', -10400],
  ['2026-09-09', -10900],
  ['2026-09-10', -13400],
  ['2026-09-27', -12100],
  ['2026-10-28', -12000],
];


const OUTLOOK_DAYS = [
  { date: '2026-11-05', pct: -8, title: '破产影响延续：指数下跌 8%', body: '梦澄集团破产的影响继续发酵，指数明显回落。' },
  { date: '2026-11-06', pct: -6, title: '不可抗力灾害：指数下跌 6%', body: '梦澄集团发生不可抗力灾害，市场进一步走弱。' },
  { date: '2026-11-07', pct: 4, title: 'CEO 启动外交行动：指数上涨 4%', body: '梦澄集团 CEO 启动外交行动，市场情绪短暂回暖。' },
  { date: '2026-11-08', pct: 5, title: '外交行动第二日：指数上涨 5%', body: '外交行动进入第二天，指数延续反弹。' },
  { date: '2026-11-09', pct: 7, title: '外交行动收官：指数上涨 7%', body: '外交行动最后一天，市场给出积极反馈。' },
  { date: '2026-11-10', pct: 3, title: '梳理战略方向：指数上涨 3%', body: '梦澄集团开始整理战略方向，指数小幅走高。' },
  { date: '2026-11-11', pct: -1.5, title: '未来预期转弱：指数下跌 1.5%', body: '市场对梦澄集团未来期望尽现颓势。' },
  { date: '2026-11-12', pct: 1, title: '董事会架构调整：指数上涨 1%', body: '梦澄集团董事会进行架构调整，指数微涨。' },
  { date: '2026-11-13', pct: -3, title: '市场信心转弱：指数下跌 3%', body: '市场对梦澄集团逐渐不再抱有信心。' },
  { date: '2026-11-14', pct: -4, title: '集团未作回应：指数下跌 4%', body: '面对市场疑问，梦澄集团没有回应。' },
  { date: '2026-11-15', pct: -2, title: '战略转型未达预期：指数下跌 2%', body: '梦澄集团宣布战略转型，但未达到市场期望。' },
  { date: '2026-11-16', pct: -14, title: '黑天鹅：内部丑闻曝光，指数下跌 14%', body: '梦澄集团内部曝出丑闻，市场出现黑天鹅式抛售。' },
  { date: '2026-11-17', pct: -22, title: '进入紧急状态：指数下跌 22%', body: '梦澄集团宣布进入紧急状态，指数大幅下挫。' },
  { date: '2026-11-18', pct: -17, title: '董事会调整与债务重组：指数下跌 17%', body: '梦澄集团宣布董事会调整与债务重组，市场继续承压。' },
  { date: '2026-11-19', pct: 1, title: 'CEO 称需要时间恢复：指数上涨 1%', body: '梦澄集团 CEO 表示需要一些时间来恢复。' },
  { date: '2026-11-20', pct: -8, title: '海外投资损失：指数下跌 8%', body: '对外投资受国际局势影响造成大量损失。' },
  { date: '2026-11-21', pct: 4, title: '发布 12 个月路线图：指数上涨 4%', body: '梦澄集团发布未来 12 个月开发路线图。' },
  { date: '2026-11-22', pct: 0.5, title: '回撤修复中：指数上涨 0.5%', body: '指数进入回撤修复阶段。' },
  { date: '2026-11-23', pct: 1, title: '持续回撤修复：指数上涨 1%', body: '回撤修复仍在持续。' },
];

const ANCHOR_DATES = new Set(ANCHORS.map(([date]) => date));
const ANCHOR_VALUES = new Map(ANCHORS);

/* 趋势交界：在这些日期前后插入几天的 ±5% 博弈 */
const BATTLE_WINDOWS = [
  { center: '2019-12-22', before: 3, after: 3 },
  { center: '2021-02-24', before: 3, after: 3, reverseAfter: true },
  { center: '2022-12-31', before: 3, after: 3 },
  { center: '2024-04-28', before: 3, after: 0 },
  { center: '2026-10-28', before: 3, after: 0 },
];

/* ---------------- 伪随机（固定种子，保证可复现） ---------------- */

function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashDate(date) {
  return [...date].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
}

/* ---------------- 日期工具 ---------------- */

const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);

function addDays(dateStr, n) {
  const d = toDate(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);

function eachDay(start, end) {
  const dates = [];
  for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/* ---------------- 曲线插值 ---------------- */

/** 在控制点之间做线性插值；波动形态交给噪声包络塑造 */
function baselineValue(date) {
  const t = toDate(date).getTime();
  if (t <= toDate(ANCHORS[0][0]).getTime()) return ANCHORS[0][1];
  const last = ANCHORS[ANCHORS.length - 1];
  if (t >= toDate(last[0]).getTime()) return last[1];

  for (let i = 0; i < ANCHORS.length - 1; i += 1) {
    const [d0, v0] = ANCHORS[i];
    const [d1, v1] = ANCHORS[i + 1];
    const t0 = toDate(d0).getTime();
    const t1 = toDate(d1).getTime();
    if (t < t0 || t > t1) continue;
    return v0 + (v1 - v0) * ((t - t0) / (t1 - t0));
  }
  return last[1];
}

/** 不同阶段的日波动上限 */
function dailyAmplitude(date) {
  const year = Number(date.slice(0, 4));
  if (year <= 2019) return 0.025;
  if (year <= 2022) return 0.012;
  return 0.025;
}

/**
 * 预生成每个博弈日的相对水平（相对交界锚点收盘价的百分比）。
 * 多空双方围绕锚点来回试探，幅度落在 ±5% 内。
 */
const BATTLE_LEVELS = new Map();
{
  const levelClamp = (value) => Math.max(-0.05, Math.min(0.05, value));
  for (const window of BATTLE_WINDOWS) {
    const localRand = makeRandom(hashDate(window.center) + 17);

    let level = 0;
    let sign = window.reverseAfter ? -1 : 1;
    for (let k = 1; k <= window.after; k += 1) {
      level = levelClamp(level + (0.02 + localRand() * 0.03) * sign);
      const date = addDays(window.center, k);
      if (date <= HISTORY_END && !ANCHOR_DATES.has(date)) {
        BATTLE_LEVELS.set(date, { center: window.center, level });
      }
      sign *= -1;
    }

    level = 0;
    sign = -1;
    for (let k = 1; k <= window.before; k += 1) {
      level = levelClamp(level + (0.02 + localRand() * 0.03) * sign);
      const date = addDays(window.center, -k);
      if (date >= START_DATE && !ANCHOR_DATES.has(date)) {
        BATTLE_LEVELS.set(date, { center: window.center, level });
      }
      sign *= -1;
    }
  }
}

/* ---------------- 收盘价序列 ---------------- */

function buildHistorySeries() {
  const dates = eachDay(START_DATE, HISTORY_END);
  const rand = makeRandom(20261103);
  const series = [];
  let prev = null;

  dates.forEach((date, index) => {
    const base = baselineValue(date);
    let close = base;

    if (prev !== null && !ANCHOR_DATES.has(date)) {
      const battle = BATTLE_LEVELS.get(date);
      if (battle) {
        // 博弈日：围绕交界锚点做 ±5% 内的来回试探
        const centerClose = ANCHOR_VALUES.get(battle.center);
        close = centerClose + battle.level * Math.abs(centerClose);
      } else {
        // 常态日：向基线轻微回归，日波动控制在阶段上限内
        const amplitude = dailyAmplitude(date);
        const noise = (rand() * 2 - 1) * amplitude * 0.85
          + Math.sin(index * 0.37) * amplitude * 0.15;
        const limit = Math.abs(prev) * amplitude;
        const delta = Math.max(-limit, Math.min(limit, Math.abs(prev) * noise + (base - prev) * 0.06));
        close = prev + delta;
      }
    }

    close = Math.min(PEAK_CLOSE, Math.round(close));
    if (prev !== null && !ANCHOR_DATES.has(date)) {
      // 取整后再限制一次，保证整数收盘价的日波动仍落在阈值内
      const amplitude = BATTLE_LEVELS.has(date) ? 0.05 : dailyAmplitude(date);
      const limit = Math.floor(Math.abs(prev) * amplitude);
      if (Math.abs(close - prev) > limit) {
        close = prev + Math.sign(close - prev) * limit;
      }
    }
    series.push({ date, close, prevClose: prev });
    prev = close;
  });

  return series;
}

function buildCrashSeries(startClose) {
  const dates = eachDay(CRASH_START, CRASH_END);
  const series = [];
  let prev = startClose;

  dates.forEach((date, index) => {
    const event = EVENT_DAYS[date];
    const close = event ? event.close : Math.floor(prev * CRASH_FACTOR);
    const rate = (close - prev) / Math.abs(prev);
    if (rate > -0.1) {
      throw new Error(`跌幅不足 10%：${date} ${prev} -> ${close}`);
    }
    series.push({
      date,
      close,
      prevClose: prev,
      crashIndex: index + 1,
      event,
    });
    prev = close;
  });

  return series;
}


function closeForPct(prev, pct) {
  const target = pct / 100;
  let close = Math.round(prev + Math.abs(prev) * target);
  const displayed = (value) => Math.round(((value - prev) / Math.abs(prev)) * 10000) / 100;
  for (let i = 0; i < 10 && displayed(close) !== pct; i += 1) {
    const diff = ((close - prev) / Math.abs(prev)) * 100 - pct;
    close += diff > 0 ? -1 : 1;
  }
  return close;
}

function buildOutlookSeries(startClose) {
  const series = [];
  let prev = startClose;
  for (const item of OUTLOOK_DAYS) {
    const close = closeForPct(prev, item.pct);
    series.push({ ...item, close, prevClose: prev });
    prev = close;
  }
  return series;
}

/* ---------------- 开盘/收盘（全部整数） ---------------- */

function buildPrices(entry) {
  const { date, close, prevClose } = entry;
  const prev = prevClose ?? close;
  const seed = hashDate(date);
  const move = close - prev;
  const open = Math.round(prev + move * (0.15 + (seed % 25) / 100));
  return { open, close };
}

function buildCrashPrices(entry) {
  return { open: entry.prevClose, close: entry.close };
}

function buildOutlookPrices(entry) {
  return { open: entry.prevClose, close: entry.close };
}

/* ---------------- 标题与正文 ---------------- */

function makeTitle(date, ohlc, prevClose, index, total, ctx) {
  if (ctx.outlook?.title) return ctx.outlook.title;
  if (ctx.event?.title) return ctx.event.title;
  if (ctx.crash) {
    if (index === total - 1) return '最新一期：连续下跌仍在延续';
    return `连续下跌：第 ${ctx.crashIndex} 日跌幅超 10%`;
  }
  if (index === total - 1) return '最新一期：指数仍在水下徘徊';
  if (date === '2021-02-24') return '历史最高点：阶段顶部';
  if (date === '2024-05-01') return '跌破基准线：转入水下';
  if (date === '2025-05-02' || date === '2025-05-03' || date === '2025-05-04') return '连续暴跌：三日重挫';
  if (date === '2026-09-10') return '单日暴跌：断崖下挫';

  const change = prevClose === null ? 0 : ohlc.close - prevClose;
  const dir = change > 0 ? '涨' : change < 0 ? '跌' : '平';
  const ratio = Math.abs(change) / Math.max(Math.abs(prevClose ?? ohlc.close), 1);
  const close = ohlc.close;

  const year = Number(date.slice(0, 4));
  let phase = '';
  if (year <= 2019) phase = '震荡上行';
  else if (year <= 2022) phase = '高位盘整';
  else phase = '阴跌延续';

  const belowBase = close < 0;
  const fromPeak = ctx.peak > 0 ? Math.abs((ctx.peak - close) / ctx.peak) : 0;
  let waterMark;
  if (belowBase) {
    waterMark = fromPeak > 0.9 ? '深水区' : fromPeak > 0.7 ? '水下' : '浅水区';
  } else {
    waterMark = close > ctx.peak * 0.9 ? '逼近峰值'
      : close > ctx.peak * 0.7 ? '高位'
        : close > ctx.peak * 0.4 ? '半山' : '山脚';
  }

  const streakWord = ctx.streak >= 4 ? '连跌' : ctx.streak >= 3 ? '续跌' : ctx.streak >= 2 ? '延续跌势' : '';

  if (ratio > 0.06) return belowBase ? `${waterMark}·跌幅扩大` : `${phase}·涨势扩大`;
  if (ratio > 0.025) return streakWord ? `${waterMark}·${streakWord}` : `${phase}·${dir}势明显`;
  if (ratio > 0.008) return streakWord ? `${waterMark}·${streakWord}` : `${phase}·小幅${dir}落`;
  return belowBase ? `${waterMark}·盘整` : `${phase}·窄幅整理`;
}

function makeBody(date, ohlc, isCrash, event, outlook) {
  const year = Number(date.slice(0, 4));
  let context;
  if (year <= 2019) context = '区间在震荡中逐步抬高，波动幅度较大。';
  else if (year <= 2021) context = '点位维持在高位区间运行，横向整理明显。';
  else if (year === 2022) context = '高位盘整的形态被打破，指数开始快速回落。';
  else if (year <= 2024) context = '阴跌延续，下行通道清晰，中途短暂跌破基准线。';
  else context = '指数持续运行于基准线下方，反弹力度有限。';

  return [
    `本日记录：${date}。`,
    `开 ${ohlc.open}，收 ${ohlc.close}。`,
    context,
    ...(event?.body ? [event.body] : []),
    ...(outlook?.body ? [outlook.body] : []),
    ...(outlook ? [`当日较前收${outlook.pct >= 0 ? '上涨' : '下跌'} ${Math.abs(outlook.pct).toFixed(2)}%。`] : []),
    ...(isCrash ? ['当日跌幅超过 10%。'] : []),
    '本日仅记录指数变化。',
  ].join('\n');
}

function journalContent(date, ohlc, prevClose, index, total, ctx) {
  const title = makeTitle(date, ohlc, prevClose, index, total, ctx);
  const body = makeBody(date, ohlc, ctx.crash, ctx.event, ctx.outlook);
  return `---\ntitle: ${title}\nopen: ${ohlc.open}\nclose: ${ohlc.close}\n---\n\n${body}\n`;
}

/* ---------------- 入口 ---------------- */

const args = process.argv.slice(2);
const history = buildHistorySeries();
const crash = buildCrashSeries(history[history.length - 1].close);
const outlook = buildOutlookSeries(crash[crash.length - 1].close);

const entries = [
  ...history.map((item) => ({ ...item, crash: false, outlook: false, crashIndex: 0 })),
  ...crash.map((item) => ({ ...item, crash: true, outlook: false })),
  ...outlook.map((item) => ({ ...item, crash: false, outlook: true, crashIndex: 0 })),
].map((item) => ({
  ...item,
  ohlc: item.crash
    ? buildCrashPrices(item)
    : item.outlook
      ? buildOutlookPrices(item)
      : buildPrices(item),
}));

const peak = Math.max(...entries.map((e) => e.close));
let streak = 0;
let lastSign = 0;
entries.forEach((entry, index) => {
  const prev = index > 0 ? entries[index - 1].close : null;
  const change = prev === null ? 0 : entry.close - prev;
  const sign = change > 0 ? 1 : change < 0 ? -1 : 0;
  if (sign !== 0 && sign === lastSign) streak += 1;
  else if (sign !== 0) { streak = 1; lastSign = sign; }
  else streak = 0;
  entry.ctx = {
    peak,
    streak: sign < 0 ? streak : 0,
    crash: entry.crash,
    crashIndex: entry.crashIndex,
    event: entry.event,
    outlook: entry.outlook
      ? { title: entry.title, body: entry.body, pct: entry.pct }
      : null,
  };
});

if (args.includes('--stats') || args.includes('--dry')) {
  console.log(`计划生成 ${entries.length} 篇日频日记（${entries[0].date} ~ ${entries[entries.length - 1].date}）`);
  console.log(`历史 ${history.length} 篇，连续下跌 ${crash.length} 篇，事件波动 ${outlook.length} 篇`);
}
if (args.includes('--stats')) {
  const max = entries.reduce((a, b) => (b.close > a.close ? b : a));
  const min = entries.reduce((a, b) => (b.close < a.close ? b : a));
  console.log(`最高: ${max.close} @ ${max.date}`);
  console.log(`最低: ${min.close} @ ${min.date}`);
  console.log(`当前: ${entries[entries.length - 1].close}`);
  const below = entries.filter((e) => e.close < 0);
  console.log(`水下记录: ${below.length} 条，首次 ${below[0]?.date}`);
  for (const item of [...crash, ...outlook]) {
    const rate = (item.close - item.prevClose) / Math.abs(item.prevClose) * 100;
    console.log(`  ${item.date} ${item.prevClose} -> ${item.close} (${rate.toFixed(2)}%)`);
  }
  const nonInteger = entries.filter((e) => [e.ohlc.open, e.ohlc.close].some((v) => !Number.isInteger(v)));
  console.log(`非整数价格: ${nonInteger.length} 条`);
  process.exit(0);
}
if (args.includes('--dump')) {
  for (const e of entries) console.log(`${e.date} ${e.close}`);
  process.exit(0);
}
if (args.includes('--dry')) process.exit(0);

// 安全护栏：已有日记文件时默认拒绝覆盖，避免误删手写内容
const existingJournal = fs.existsSync(JOURNAL_DIR)
  ? fs.readdirSync(JOURNAL_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.(txt|md)$/.test(f))
  : [];
if (existingJournal.length && !args.includes('--force')) {
  console.error(`✗ journal/ 中已有 ${existingJournal.length} 篇日记文件，拒绝覆盖。`);
  console.error('  如确认要重建生成数据，请先备份手写日记并传入 --force。');
  process.exit(1);
}

// 清理旧日记
if (fs.existsSync(JOURNAL_DIR)) {
  for (const file of fs.readdirSync(JOURNAL_DIR)) {
    if (/^\d{4}-\d{2}-\d{2}\.(txt|md)$/.test(file)) fs.unlinkSync(path.join(JOURNAL_DIR, file));
  }
}

entries.forEach((entry, index) => {
  const content = journalContent(
    entry.date, entry.ohlc, entry.prevClose, index, entries.length, entry.ctx,
  );
  fs.writeFileSync(path.join(JOURNAL_DIR, `${entry.date}.txt`), content, 'utf-8');
});

console.log(`✓ 已生成 ${entries.length} 篇日频日记到 journal/`);
console.log(`  区间 ${entries[0].date} ~ ${entries[entries.length - 1].date}`);
console.log(`  历史 ${history.length} 篇，连续下跌 ${crash.length} 篇`);
console.log(`  最高 ${Math.max(...entries.map((e) => e.close))}，当前 ${entries[entries.length - 1].close}`);
console.log('  下一步：node tools/journal.mjs sync');