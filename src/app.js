/* =========================================================
   app.js — 状态、路由、事件与只读数据展示
   站点为只读：日记只在本地 journal/ 写作并经 Git 发布，网页不提供编辑入口。
   ========================================================= */

import {
  loadIndex, loadRecords, loadEvents, computeMetrics, computeSummary,
  toCSV, toExportRecords, formatNumber, escapeHtml,
} from './lib/data.js';
import {
  DEFAULT_BASE_VALUE, DEFAULT_RANGE, HISTORY_PAGE_SIZE, JOURNAL_PAGE_SIZE,
} from './lib/config.js';
import { renderJournalBody } from './lib/plaintext.js';
import {
  initStarField, initScrollState, refreshEnhancements,
} from './lib/ambience.js';
import {
  renderChrome, toggleMobileNav, closeMobileNav, VIEW_META,
} from './components/layout.js';
import { openModal, closeModal, toast, download } from './components/ui.js';
import { entryMetaHtml } from './components/entry-card.js';
import { renderOverview } from './views/overview.js';
import { renderJournal } from './views/journal.js';
import { renderMethodology } from './views/methodology.js';

const VIEWS = Object.keys(VIEW_META);

const state = {
  meta: null,
  published: [],
  invalid: [],
  events: [],
  merged: [],
  metrics: [],
  summary: null,
  view: 'overview',
  range: DEFAULT_RANGE,
  window: null,
  query: '',
  sort: 'desc',
  year: 'all',
  maVisible: { 7: true, 25: true, 99: true },
  journalLimit: JOURNAL_PAGE_SIZE,
  historyLimit: HISTORY_PAGE_SIZE,
  loadError: null,
};

/* ---------------- 数据流 ---------------- */

function recompute() {
  state.merged = state.published;
  state.metrics = computeMetrics(state.merged, state.meta.base_value);
  state.summary = computeSummary(state.metrics, state.meta.base_value);
}

/* ---------------- 路由 ---------------- */

function currentView() {
  const raw = (location.hash || '#/overview').replace(/^#\/?/, '');
  return VIEWS.includes(raw) ? raw : 'overview';
}

function normalizeHash() {
  const raw = (location.hash || '#/overview').replace(/^#\/?/, '');
  if (raw && !VIEWS.includes(raw)) {
    history.replaceState(null, '', '#/overview');
  }
}

const chartHandlers = {
  commitWindow(window) {
    if (!window) return;
    state.window = { ...window };
    state.range = 'custom';
  },
};

function renderView() {
  const host = document.getElementById('view');
  if (state.loadError) {
    host.innerHTML = `
      <div class="panel glass error-panel">
        <p class="eyebrow">DATA ERROR</p>
        <h2>无法读取数据文件</h2>
        <p>${escapeHtml(state.loadError)}</p>
        <p class="muted">页面通过相对路径读取 <code>data/index.json</code> 与 <code>data/records.json</code>。请确认数据文件存在，并通过本地静态服务器或 GitHub Pages 访问。</p>
        <div class="inline-actions">
          <button type="button" class="btn btn-primary" data-action="retry">重新加载</button>
        </div>
      </div>`;
    refreshEnhancements(host);
    return;
  }
  if (state.view === 'overview') renderOverview(host, state, chartHandlers);
  else if (state.view === 'journal') renderJournal(host, state);
  else renderMethodology(host, state);
  refreshEnhancements(host);
}

function render() {
  renderChrome(state);
  renderView();
}

function applyRoute({ scroll = true } = {}) {
  closeModal();
  closeMobileNav();
  normalizeHash();
  state.view = currentView();
  render();
  if (scroll) {
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    window.scrollTo({ top: 0, behavior });
  }
}

/* ---------------- 阅读 ---------------- */

function openDetail(date) {
  const rec = state.metrics.find((r) => r.date === date);
  if (!rec) return;
  openModal({
    title: rec.title,
    subtitle: rec.date,
    className: 'modal-reading',
    body: `
      ${entryMetaHtml(rec)}
      <div class="journal-body">${renderJournalBody(rec.body)}</div>`,
    foot: '<button type="button" class="btn" data-action="close-modal">关闭</button>',
  });
}

/* ---------------- 导出 ---------------- */

function openExportDialog() {
  const records = state.merged;
  if (!records.length) {
    toast('还没有可导出的记录。', 'warn');
    return;
  }
  const rows = records.slice(-8).map((r) => `
    <tr>
      <td class="num">${r.date}</td>
      <td class="num">${formatNumber(r.close)}</td>
      <td>${escapeHtml(r.title)}</td>
      <td><span class="badge">正式</span></td>
    </tr>`).join('');

  const modal = openModal({
    title: '导出 JSON',
    subtitle: 'BACKUP',
    className: 'modal-wide',
    body: `
      <div class="notice">
        导出的是<b>当前展示的全部 ${records.length} 条正式记录</b>，格式与仓库中的 <code>data/records.json</code> 完全一致。
        站点为只读展示，导出仅供备份；网页不会修改仓库或线上数据。
      </div>
      <div class="table-wrap table-wrap--short">
        <table class="data-table">
          <thead><tr><th scope="col">日期</th><th scope="col">收盘</th><th scope="col">标题</th><th scope="col">状态</th></tr></thead>
          <tbody>${rows}${records.length > 8 ? `<tr><td colspan="4" class="muted center">… 以及更早的 ${records.length - 8} 条</td></tr>` : ''}</tbody>
        </table>
      </div>`,
    foot: `
      <button type="button" class="btn" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" id="do-export-json">下载 records.json</button>`,
  });

  modal.querySelector('#do-export-json').addEventListener('click', () => {
    const payload = toExportRecords(records);
    download('records.json', `${JSON.stringify(payload, null, 2)}\n`, 'application/json');
    closeModal();
    toast('已下载 records.json（正式数据备份）。');
  });
}

function exportCSV() {
  if (!state.merged.length) {
    toast('还没有可导出的记录。', 'warn');
    return;
  }
  download('ysi-history.csv', toCSV(state.merged, state.meta.base_value), 'text/csv');
  toast(`已导出 ${state.merged.length} 条记录的 CSV。`);
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]');
    if (!trigger) {
      // 点击当前页面的移动端导航链接时 hash 不变，不会触发 hashchange，需要手动关闭菜单
      if (event.target.closest('.mobile-nav-link')) closeMobileNav();
      return;
    }
    const action = trigger.dataset.action;
    if (action === 'skip-main') {
      event.preventDefault();
      closeMobileNav();
      const main = document.getElementById('view');
      main?.focus({ preventScroll: true });
      main?.scrollIntoView();
      return;
    }
    if (action !== 'toggle-menu' && action !== 'close-menu') closeMobileNav();

    if (action === 'view') { openDetail(trigger.dataset.date); return; }
    if (action === 'close-modal') { closeModal(); return; }
    if (action === 'export-json') { openExportDialog(); return; }
    if (action === 'export-csv') { exportCSV(); return; }
    if (action === 'toggle-menu') { toggleMobileNav(); return; }
    if (action === 'close-menu') { closeMobileNav(); return; }
    if (action === 'retry') { window.location.reload(); return; }

  });

  window.addEventListener('hashchange', () => applyRoute());

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMobileNav();
  });
}

/* ---------------- 启动 ---------------- */

async function init() {
  initStarField();
  initScrollState();
  normalizeHash();
  state.view = currentView();
  bindEvents();
  renderChrome(state);

  try {
    const [meta, loaded, events] = await Promise.all([loadIndex(), loadRecords(), loadEvents()]);
    state.meta = meta;
    state.published = loaded.records;
    state.invalid = loaded.invalid;
    state.events = events;
  } catch (err) {
    state.loadError = err.message || String(err);
    state.meta = state.meta ?? { base_value: DEFAULT_BASE_VALUE, base_date: '', frequency: 'daily' };
    state.summary = computeSummary([], DEFAULT_BASE_VALUE);
    render();
    return;
  }

  recompute();
  render();

  if (state.invalid.length) {
    toast(`data/records.json 中有 ${state.invalid.length} 条记录未通过校验，已跳过。`, 'warn');
  }
}

init();
