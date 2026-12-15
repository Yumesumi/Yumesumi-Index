/* =========================================================
   plaintext.js — 日记正文的安全纯文本渲染
   不做 Markdown 解析，不生成链接或图片；
   原始文本整体转义，空行分段，单换行保留为 <br>。
   ========================================================= */

import { escapeHtml } from './data.js';

export function renderJournalBody(body) {
  const source = String(body ?? '').replace(/\r\n?/g, '\n').trim();
  if (!source) return '<p class="is-muted">（正文为空）</p>';
  return source
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}
