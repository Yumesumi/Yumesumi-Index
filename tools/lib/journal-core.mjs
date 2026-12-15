/* =========================================================
   tools/lib/journal-core.mjs — journal/*.txt 的解析、补全与合并
   纯逻辑模块，供 CLI 与测试共同使用。
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import {
  validateRecord, normalizeRecord, isValidDateString, sortRecords,
} from '../../src/lib/data.js';
import { DEFAULT_BASE_VALUE } from '../../src/lib/config.js';

export const DATE_FILE_RE = /^(\d{4}-\d{2}-\d{2})\.txt$/;

/**
 * 解析一篇日记文件。
 * 格式：可选的 --- 包裹的头部字段（仅 title/open/close/date），之后是纯文本正文。
 */
export function parseJournalFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8').replace(/\r\n?/g, '\n');
  const fileName = path.basename(filePath);
  const match = fileName.match(DATE_FILE_RE);
  if (!match) return null;

  const date = match[1];
  const errors = [];
  if (!isValidDateString(date)) {
    errors.push(`文件名日期不存在：${date}`);
  }

  let title = '';
  let body = raw;
  const rawPrices = {};

  const lines = raw.split('\n');
  let i = 0;
  if (lines[0]?.trim() === '---') {
    i = 1;
    while (i < lines.length && lines[i].trim() !== '---') {
      const line = lines[i];
      i += 1;
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const sep = line.indexOf(':');
      if (sep === -1) {
        errors.push(`头部第 ${i} 行不是 key: value 格式：${line.trim()}`);
        continue;
      }
      const key = line.slice(0, sep).trim().toLowerCase();
      const value = line.slice(sep + 1).trim();

      switch (key) {
        case 'title': title = value; break;
        case 'date': {
          if (value && value !== date) {
            errors.push(`头部 date (${value}) 与文件名日期 (${date}) 不一致，以文件名为准`);
          }
          break;
        }
        case 'open': case 'close': {
          if (value === '') break;
          const n = Number(value);
          if (!Number.isFinite(n)) errors.push(`${key} 不是数字：${value}`);
          else rawPrices[key] = n;
          break;
        }
        default:
          errors.push(`未知字段：${key}`);
      }
    }
    if (lines[i]?.trim() !== '---') {
      errors.push('头部缺少结束的 ---');
      i = lines.length;
    }
    body = lines.slice(i + 1).join('\n');
  }

  const record = {
    date,
    title,
    body: body.replace(/^\n+/, '').replace(/\s+$/, ''),
    open: rawPrices.open,
    close: rawPrices.close,
  };

  return { file: filePath, fileName, record, errors };
}

/** 读取 journal/ 下全部日记文件，按日期排序 */
export function readJournalFiles(journalDir) {
  if (!fs.existsSync(journalDir)) return [];
  return fs.readdirSync(journalDir)
    .filter((f) => DATE_FILE_RE.test(f))
    .sort()
    .map((f) => parseJournalFile(path.join(journalDir, f)))
    .filter(Boolean);
}

/**
 * 把日记记录补全为合法记录：
 *   close 必填（无法推导）
 *   open 缺省取时间线上一条有效记录的收盘价
 */
export function resolveRecord(entry, prevClose) {
  const r = entry.record;
  const open = Number.isFinite(r.open) ? r.open : prevClose;
  const candidate = normalizeRecord({
    date: r.date,
    title: r.title,
    body: r.body,
    open,
    close: r.close,
  });
  const errors = [...entry.errors, ...validateRecord(candidate)];
  return { candidate, errors };
}

/** writeRecords 实际写出的字段，用于判断一条记录是否真的发生了变化 */
export function recordPayload(r) {
  return {
    date: r.date,
    title: r.title,
    body: r.body,
    open: r.open,
    close: r.close,
  };
}

export function sameRecord(a, b) {
  return JSON.stringify(recordPayload(a)) === JSON.stringify(recordPayload(b));
}

function latestBefore(sortedRecords, date) {
  let lo = 0;
  let hi = sortedRecords.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedRecords[mid].date < date) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 ? sortedRecords[lo - 1] : null;
}

/**
 * 把日记合并进现有记录。
 * 规则：
 *   · 同日期 → 更新（不新增）
 *   · 新日期 → 追加
 *   · records.json 里没有日记文件的记录 → 原样保留，绝不删除
 *   · 缺省 open 从完整时间线取前收：同时考虑已有记录与本次更早的日记，
 *     因此只提交单日时也不会错误地退回基准值。
 */
export function mergeRecords(existing, journalEntries, baseValue = DEFAULT_BASE_VALUE) {
  const existingSorted = sortRecords(existing);
  const byDate = new Map(existingSorted.map((r) => [r.date, { ...r }]));
  const added = [];
  const updated = [];
  const errors = [];
  let lastResolved = null;

  for (const entry of sortRecords(journalEntries.map((e) => ({ ...e.record, __entry: e }))).map((x) => x.__entry)) {
    const existingBefore = latestBefore(existingSorted, entry.record.date);
    let prevRecord = existingBefore;
    if (lastResolved && (!prevRecord || lastResolved.date > prevRecord.date)) prevRecord = lastResolved;
    const prevClose = prevRecord ? prevRecord.close : baseValue;

    const { candidate, errors: entryErrors } = resolveRecord(entry, prevClose);
    if (entryErrors.length) {
      errors.push({ fileName: entry.fileName, date: entry.record.date, errors: entryErrors });
      continue;
    }
    if (byDate.has(candidate.date)) {
      if (!sameRecord(byDate.get(candidate.date), candidate)) updated.push(candidate.date);
    } else {
      added.push(candidate.date);
    }
    byDate.set(candidate.date, candidate);
    lastResolved = candidate;
  }

  return {
    records: sortRecords([...byDate.values()]),
    added,
    updated,
    errors,
  };
}
