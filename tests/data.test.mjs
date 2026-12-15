/* data.js 单元测试：node --test tests/data.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRecord, normalizeRecord, computeMetrics, computeSummary,
  toCSV, toExportRecords, parseRecordsJSON, movingAverage,
  isValidDateString, daysBetween, formatNumber, formatPct, formatSigned,
  groupByYear, computeChangePct,
} from '../src/lib/data.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const base = {
  date: '2026-10-27', title: 't', body: 'b', open: 100, close: 105,
};

test('日期校验与天数差', () => {
  assert.equal(isValidDateString('2026-10-27'), true);
  assert.equal(isValidDateString('2026-13-01'), false);
  assert.equal(isValidDateString('2026-02-30'), false);
  assert.equal(isValidDateString('2026/10/27'), false);
  assert.equal(isValidDateString('2024-02-29'), true);
  assert.equal(isValidDateString('2026-02-29'), false);
  assert.equal(daysBetween('2026-10-20', '2026-10-27'), 7);
});

test('记录校验接受合法新结构', () => {
  assert.deepEqual(validateRecord(base), []);
  assert.deepEqual(validateRecord({ ...base, open: -200, close: -150 }), []);
});

test('缺失或非法字段被拒绝', () => {
  assert.ok(validateRecord({ date: base.date, title: base.title, body: base.body, ohlc: { open: 100, close: 105 } }).length > 0, '旧 ohlc 结构不再被接受');
  assert.ok(validateRecord({ ...base, open: undefined }).length > 0);
  assert.ok(validateRecord({ ...base, close: undefined }).length > 0);
  assert.ok(validateRecord({ ...base, open: 100.5 }).length > 0);
  assert.ok(validateRecord({ ...base, close: 105.25 }).length > 0);
  assert.ok(validateRecord({ ...base, title: '  ' }).length > 0);
  assert.ok(validateRecord({ ...base, body: '' }).length > 0);
  assert.ok(validateRecord({ ...base, date: '2026-02-30' }).length > 0);
});

test('规范化拒绝 null、空串、空白、布尔与字符串数字', () => {
  for (const bad of [null, '', '   ', true, false, '100', [], {}]) {
    const normalized = normalizeRecord({ ...base, open: bad, close: bad });
    assert.equal(normalized.open, null, `open=${JSON.stringify(bad)}`);
    assert.equal(normalized.close, null, `close=${JSON.stringify(bad)}`);
    assert.ok(validateRecord(normalized).length > 0, `validate 应拒绝 ${JSON.stringify(bad)}`);
  }
  const ok = normalizeRecord({ ...base, open: '100', close: '105' });
  assert.equal(ok.open, null);
  assert.equal(ok.close, null);
});

test('parseRecordsJSON 拒绝非法价格而不是转成 0', () => {
  const bad = JSON.stringify([
    { date: '2026-10-20', title: 't', body: 'b', open: 100, close: null },
  ]);
  assert.equal(parseRecordsJSON(bad).ok, false);
  const boolOpen = JSON.stringify([
    { date: '2026-10-20', title: 't', body: 'b', open: true, close: 100 },
  ]);
  assert.equal(parseRecordsJSON(boolOpen).ok, false);
  const emptyClose = JSON.stringify([
    { date: '2026-10-20', title: 't', body: 'b', open: 100, close: '' },
  ]);
  assert.equal(parseRecordsJSON(emptyClose).ok, false);
});

test('parseRecordsJSON 基本校验与排序', () => {
  assert.equal(parseRecordsJSON('{bad').ok, false);
  assert.equal(parseRecordsJSON('{"a":1}').ok, false);
  assert.equal(parseRecordsJSON('[]').ok, true);
  const text = JSON.stringify([
    { date: '2026-10-21', title: 'b', body: 'b', open: 1, close: 2 },
    { date: '2026-10-20', title: 'a', body: 'a', open: 1, close: 2 },
  ]);
  const result = parseRecordsJSON(text);
  assert.equal(result.ok, true);
  assert.deepEqual(result.records.map((r) => r.date), ['2026-10-20', '2026-10-21']);
  const dup = JSON.stringify([
    { date: '2026-10-20', title: 'a', body: 'a', open: 1, close: 2 },
    { date: '2026-10-20', title: 'b', body: 'b', open: 1, close: 2 },
  ]);
  assert.equal(parseRecordsJSON(dup).ok, false);
});

test('指标计算与跨日比较', () => {
  const recs = [
    { date: '2026-10-20', title: 'a', body: 'a', open: 1000, close: 1005 },
    { date: '2026-10-25', title: 'b', body: 'b', open: 1005, close: 1015 },
  ];
  const m = computeMetrics(recs, 1000);
  assert.ok(near(m[0].prevClose, 1000));
  assert.ok(near(m[0].change, 5));
  assert.ok(near(m[0].changePct, 0.5));
  assert.ok(near(m[0].cumPct, 0.5));
  assert.ok(near(m[1].change, 10));
  assert.ok(near(m[1].changePct, (1015 / 1005 - 1) * 100));
  const summary = computeSummary(m, 1000);
  assert.equal(summary.lastClose, 1015);
  assert.equal(summary.count, 2);
  assert.equal(computeSummary([], 0).empty, true);
});

test('负数点位与前收为 0 的涨跌幅', () => {
  const neg = computeMetrics([
    { date: '2026-10-27', title: 'a', body: 'a', open: 1000, close: -200 },
    { date: '2026-10-28', title: 'b', body: 'b', open: -200, close: -100 },
    { date: '2026-10-29', title: 'c', body: 'c', open: -100, close: -300 },
  ], 1000);
  assert.ok(near(neg[0].change, -1200));
  assert.ok(near(neg[0].changePct, -120));
  assert.ok(near(neg[1].changePct, 50));
  assert.ok(near(neg[2].changePct, -200));
  assert.ok(neg.every((r) => (r.change === 0 && r.changePct === 0)
    || Math.sign(r.change) === Math.sign(r.changePct)));

  const zero = computeMetrics([
    { date: '2026-10-27', title: 'a', body: 'a', open: 0, close: 0 },
    { date: '2026-10-28', title: 'b', body: 'b', open: 0, close: 50 },
  ], 1000);
  assert.equal(zero[1].changePct, null);
  assert.equal(zero[1].change, 50);
  assert.equal(computeChangePct(10, 0), null);
});

test('基准为 0 时累计百分比为空，累计额准确', () => {
  const list = computeMetrics([
    { date: '2026-10-27', title: 'a', body: 'a', open: 100, close: 110 },
    { date: '2026-10-28', title: 'b', body: 'b', open: 110, close: 120 },
  ], 0);
  assert.equal(list[0].cumPct, null);
  assert.equal(list[0].changePct, null);
  assert.ok(near(list[0].cumChange, 110));
  assert.ok(near(list[1].changePct, (10 / 110) * 100));
});

test('均线计算', () => {
  const ma = movingAverage([1, 2, 3, 4, 5, 6, 7, 8], 7);
  assert.ok(ma.slice(0, 6).every((v) => v === null));
  assert.equal(ma[6], 4);
  assert.equal(ma[7], 5);
  assert.ok(movingAverage([1, 2, 3], 7).every((v) => v === null));
});

test('分组、导出与 CSV 转义', () => {
  const recs = [
    { date: '2025-12-31', title: 'a', body: 'b', open: 1, close: 2 },
    { date: '2026-01-01', title: '含"引号",逗号\n和换行', body: '第一行\n第二行', open: -50, close: 3 },
  ];
  const groups = groupByYear(recs);
  assert.deepEqual(groups.map((g) => g.year), ['2026', '2025']);
  const exported = toExportRecords(recs);
  assert.deepEqual(Object.keys(exported[0]), ['date', 'title', 'body', 'open', 'close']);
  assert.equal('ohlc' in exported[0], false);
  assert.equal(parseRecordsJSON(JSON.stringify(exported)).ok, true);

  const csv = toCSV(recs, 0);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes('日期') && csv.includes('收盘') && csv.includes('正文'));
  assert.ok(csv.includes('"含""引号"",逗号\n和换行"'));
  assert.equal(csv.trim().split('\r\n').length, 3);
});

test('格式化', () => {
  assert.equal(formatNumber(1234), '1,234');
  assert.equal(formatPct(1.5), '+1.50%');
  assert.equal(formatSigned(-2), '−2');
  assert.equal(formatSigned(0), '0');
  assert.equal(normalizeRecord(null).date, '');
  assert.equal(normalizeRecord({}).close, null);
});
