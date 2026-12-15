/* plaintext.js 单元测试：node --test tests/plaintext.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderJournalBody } from '../src/lib/plaintext.js';

test('空行分段，单换行变 <br>，空正文占位', () => {
  const html = renderJournalBody('第一行\n第二行\n\n第二段');
  assert.equal((html.match(/<p>/g) || []).length, 2);
  assert.ok(html.includes('第一行<br>第二行'));
  assert.ok(html.includes('<p>第一行<br>第二行</p>'));
  assert.ok(html.includes('<p>第二段</p>'));
  assert.ok(renderJournalBody('').includes('正文为空'));
});

test('原始 HTML 全部转义', () => {
  const html = renderJournalBody('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('不解析 Markdown、图片与链接，按字面文本输出', () => {
  const html = renderJournalBody('**重点** `code` ![天空](images/journal/sky.webp) [主站](https://example.com)');
  assert.equal(html.includes('<strong>'), false);
  assert.equal(html.includes('<code>'), false);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<a '), false);
  assert.ok(html.includes('**重点**'));
  assert.ok(html.includes('![天空](images/journal/sky.webp)'));
  assert.ok(html.includes('[主站](https://example.com)'));
});

test('引号与 & 被正确转义', () => {
  const html = renderJournalBody('"双引号" & \'单引号\'');
  assert.ok(html.includes('&quot;双引号&quot;'));
  assert.ok(html.includes('&amp;'));
  assert.ok(html.includes('&#39;单引号&#39;'));
});
