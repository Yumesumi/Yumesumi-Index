/* 日记：检索、年份归档、分批加载与阅读入口 */

import { refreshEnhancements } from '../lib/ambience.js';
import { JOURNAL_PAGE_SIZE, SEARCH_DEBOUNCE_MS } from '../lib/config.js';
import { escapeHtml } from '../lib/data.js';
import { archiveYears, journalMatches } from '../lib/selectors.js';
import { entryRow } from '../components/entry-card.js';
import { emptyState } from '../components/ui.js';
import { icon } from '../components/icons.js';

export function renderJournal(host, state) {
  const years = archiveYears(state.metrics);
  const totalYears = years.length;

  host.innerHTML = `
    <section class="view-head reveal">
      <p class="eyebrow">JOURNAL · 归档</p>
      <div class="view-head-row">
        <h2>记录与归档。</h2>
        <p class="lede">按日期排序、按年份归档。每条记录保持单行，点开可以阅读完整正文。</p>
      </div>
    </section>

    <section class="panel glass-soft journal-panel">
      <div class="journal-toolbar">
        <label class="search-field">
          ${icon('search', 16)}
          <input class="field-input" type="search" id="journal-search" placeholder="搜索标题或正文" value="${escapeHtml(state.query)}" aria-label="搜索日记">
        </label>
        <label class="sort-field">
          <span class="sr-only">排序方式</span>
          <select id="journal-sort" aria-label="排序方式">
            <option value="desc" ${state.sort === 'desc' ? 'selected' : ''}>最新在前</option>
            <option value="asc" ${state.sort === 'asc' ? 'selected' : ''}>最早在前</option>
          </select>
          ${icon('chevronDown', 14)}
        </label>
      </div>

      <div class="archive-bar" id="archive-bar" aria-label="按年份筛选"></div>

      <div class="journal-list-head">
        <span id="journal-count" class="panel-sub"></span>
        <span class="archive-count">${totalYears} 个年份 · ${state.metrics.length} 条</span>
      </div>

      <div id="journal-list"></div>
      <div class="load-more-wrap" id="load-more-wrap"></div>
    </section>`;

  const list = host.querySelector('#journal-list');
  const archiveBar = host.querySelector('#archive-bar');
  const countEl = host.querySelector('#journal-count');
  const loadWrap = host.querySelector('#load-more-wrap');

  if (!state.journalLimit) state.journalLimit = JOURNAL_PAGE_SIZE;

  const currentRecords = () => {
    let records = state.metrics.filter((record) => journalMatches(record, state.query));
    if (state.year !== 'all') records = records.filter((record) => record.date.startsWith(state.year));
    return state.sort === 'desc' ? [...records].reverse() : records;
  };

  const paintArchives = () => {
    const chips = [
      `<button type="button" class="chip ${state.year === 'all' ? 'is-active' : ''}" data-action="filter-year" data-year="all">全部 <b>${state.metrics.length}</b></button>`,
      ...years.map(({ year, count }) => `<button type="button" class="chip ${state.year === year ? 'is-active' : ''}" data-action="filter-year" data-year="${year}">${year} <b>${count}</b></button>`),
    ];
    archiveBar.innerHTML = chips.join('');
  };

  const paintList = () => {
    const records = currentRecords();
    const visible = records.slice(0, state.journalLimit);
    countEl.textContent = `显示 ${visible.length} / ${records.length} 条`;
    if (!records.length) {
      list.innerHTML = emptyState({
        eyebrow: state.query ? 'NO MATCH' : 'START HERE',
        title: state.query ? '没有匹配的记录' : '还没有任何记录',
        text: state.query ? '换个关键词试试。搜索会覆盖标题、正文、标签和心境。' : '所有记录都来自仓库里的正式数据，最低记录单位是一天。',
        action: '',
      });
    } else {
      list.innerHTML = `<div class="journal-list">${visible.map((record, i) => entryRow(record, i)).join('')}</div>`;
      refreshEnhancements(list);
    }
    const remaining = records.length - visible.length;
    loadWrap.innerHTML = remaining > 0
      ? `<button type="button" class="btn load-more" data-action="load-more">加载更早的 ${Math.min(JOURNAL_PAGE_SIZE, remaining)} 条 <span>还有 ${remaining} 条</span></button>`
      : '';
  };

  paintArchives();
  paintList();

  const searchInput = host.querySelector('#journal-search');
  let searchTimer = 0;
  let composing = false;
  const applySearch = () => {
    clearTimeout(searchTimer);
    state.query = searchInput.value;
    state.journalLimit = JOURNAL_PAGE_SIZE;
    paintList();
  };
  const scheduleSearch = () => {
    if (composing) return;
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(applySearch, SEARCH_DEBOUNCE_MS);
  };
  searchInput.addEventListener('compositionstart', () => { composing = true; });
  searchInput.addEventListener('compositionend', () => { composing = false; scheduleSearch(); });
  searchInput.addEventListener('input', scheduleSearch);

  host.querySelector('#journal-sort').addEventListener('change', (event) => {
    state.sort = event.target.value;
    state.journalLimit = JOURNAL_PAGE_SIZE;
    paintList();
  });

  archiveBar.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action="filter-year"]');
    if (!btn) return;
    state.year = btn.dataset.year;
    state.journalLimit = JOURNAL_PAGE_SIZE;
    paintArchives();
    paintList();
  });

  loadWrap.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="load-more"]')) return;
    state.journalLimit += JOURNAL_PAGE_SIZE;
    paintList();
  });
}
