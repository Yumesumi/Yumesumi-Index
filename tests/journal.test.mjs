/* journal-core.mjs 单元测试：node --test tests/journal.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseJournalFile, resolveRecord, mergeRecords,
} from '../tools/lib/journal-core.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ysi-journal-test-'));
let seq = 0;
function write(content, name) {
  const file = path.join(tmp, name || `2026-10-${String(++seq).padStart(2, '0')}.txt`);
  fs.writeFileSync(file, content, 'utf-8');
  return file;
}

test.after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('解析新格式：仅 title/open/close 与纯文本正文', () => {
  const e = parseJournalFile(write(`---
title: 不急着给今天下结论
open: 1000
close: 1086
---

今天写了一些东西。`));
  assert.deepEqual(e.errors, []);
  assert.equal(e.record.date, '2026-10-01');
  assert.equal(e.record.title, '不急着给今天下结论');
  assert.equal(e.record.open, 1000);
  assert.equal(e.record.close, 1086);
  assert.equal(e.record.body, '今天写了一些东西。');
  assert.equal('mood' in e.record, false);
  assert.equal('ohlc' in e.record, false);
});

test('旧字段 mood/energy/tags/cover 被当作未知字段拒绝', () => {
  for (const key of ['mood', 'energy', 'tags', 'cover']) {
    const e = parseJournalFile(write(`---
title: 旧字段
${key}: 值
close: 1000
---
正文`));
    assert.ok(e.errors.some((x) => x.includes('未知字段')), key);
  }
});

test('无头部：正文即全部', () => {
  const e = parseJournalFile(write('只是一段正文。'));
  assert.deepEqual(e.errors, []);
  assert.equal(e.record.body, '只是一段正文。');
  assert.equal(e.record.title, '');
});

test('价格补全与校验', () => {
  const missingClose = parseJournalFile(write(`---
title: 缺收盘
open: 1000
---
正文`));
  assert.ok(resolveRecord(missingClose, 1000).errors.length > 0);

  const missingOpen = parseJournalFile(write(`---
title: 缺开盘
close: 1010
---
正文`));
  const resolved = resolveRecord(missingOpen, 1000);
  assert.equal(resolved.candidate.open, 1000);
  assert.deepEqual(resolved.errors, []);

  const decimal = parseJournalFile(write(`---
title: 小数
open: 1000
close: 1010.5
---
正文`));
  assert.ok(resolveRecord(decimal, 1000).errors.some((x) => x.includes('整数')));
});

test('文件名日期、头部日期与结束标记', () => {
  const notes = write('x', 'notes.md');
  assert.equal(parseJournalFile(notes), null);
  const badDate = write('x', '2026-13-45.txt');
  assert.ok(parseJournalFile(badDate).errors.some((x) => x.includes('日期不存在')));
  const mismatch = write(`---
title: 日期不一致
date: 2026-01-01
close: 1000
---
正文`, '2026-02-01.txt');
  assert.ok(parseJournalFile(mismatch).errors.some((x) => x.includes('不一致')));
  const noEnd = write(`---
title: 缺结束
close: 1000
正文`);
  assert.ok(parseJournalFile(noEnd).errors.some((x) => x.includes('结束')));
});

test('合并：新增/更新/保留孤儿记录/非法不污染', () => {
  const existing = [
    { date: '2026-10-20', title: '旧标题', body: '旧正文', open: 1000, close: 1005 },
    { date: '2026-10-25', title: '仅在 JSON 里', body: 'x', open: 1005, close: 1015 },
  ];
  const entries = [
    parseJournalFile(write(`---
title: 新标题
close: 1012
---
新正文`, '2026-10-20.txt')),
    parseJournalFile(write(`---
title: 第二篇
close: 1020
---
正文二`, '2026-10-27.txt')),
  ];
  const res = mergeRecords(existing, entries, 1000);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.updated, ['2026-10-20']);
  assert.deepEqual(res.added, ['2026-10-27']);
  assert.equal(res.records.length, 3);
  assert.equal(res.records.find((r) => r.date === '2026-10-20').title, '新标题');
  assert.equal(res.records.find((r) => r.date === '2026-10-25').title, '仅在 JSON 里');
  assert.deepEqual(res.records.map((r) => r.date), ['2026-10-20', '2026-10-25', '2026-10-27']);
  assert.equal(res.records.find((r) => r.date === '2026-10-27').open, 1015, '默认 open 取时间线最近前收');

  const bad = [parseJournalFile(write(`---
title: 坏的
open: 1000
close: 850.5
---
正文`, '2026-11-21.txt'))];
  const failed = mergeRecords(existing, bad, 1000);
  assert.equal(failed.errors.length, 1);
  assert.equal(failed.records.length, 2);
});

test('回归：单日提交且 open 缺失时，仍取已有时间线的上一条收盘', () => {
  const existing = [
    { date: '2026-12-14', title: 't', body: 'b', open: -90010, close: -89120 },
  ];
  const selected = [parseJournalFile(write(`---
title: 新的一天
close: -88000
---
正文`, '2026-12-15.txt'))];
  const res = mergeRecords(existing, selected, 0);
  const next = res.records.find((r) => r.date === '2026-12-15');
  assert.equal(next.open, -89120);
  assert.deepEqual(res.errors, []);
});

test('合并：open 取上一条有效记录的收盘', () => {
  const entries = [
    parseJournalFile(write(`---
title: 一
close: 1020
---
a`, '2026-12-20.txt')),
    parseJournalFile(write(`---
title: 二
close: 1030
---
b`, '2026-12-21.txt')),
  ];
  const res = mergeRecords([], entries, 1000);
  assert.equal(res.records[0].open, 1000);
  assert.equal(res.records[1].open, 1020);
});

test('正文按纯文本完整保留', () => {
  const body = '第一段。\n\n第二段有 , 逗号和 "引号"。\n\n**不是加粗** ![不是图片](x.png)';
  const e = parseJournalFile(write(`---
title: t
close: 1000
---

${body}
`));
  assert.equal(e.record.body, body);
});
