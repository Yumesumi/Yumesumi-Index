/* 端到端页面验证：node tools/e2e.mjs
   自动启动 dist 预览服务器，使用 playwright-core + 本机 Chrome Headless Shell。
   可用 YSI_CHROME 指定浏览器，YSI_BASE 指定已运行的服务地址。 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(REPO, 'tools', 'shots');
const PORT = 8123;
const BASE = process.env.YSI_BASE || `http://127.0.0.1:${PORT}`;

fs.mkdirSync(OUT, { recursive: true });

const records = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'records.json'), 'utf-8'));
const last = records[records.length - 1];
const years = new Set(records.map((r) => r.date.slice(0, 4)));

const { launchChromium } = await import('./lib/browser.mjs');

let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`); }
}

async function waitForServer(url, timeout = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* retry */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

let server = null;
if (!process.env.YSI_BASE) {
  server = spawn(process.execPath, [path.join(REPO, 'tools', 'serve.mjs'), String(PORT), '--dist'], {
    cwd: REPO,
    stdio: 'ignore',
  });
  const ready = await waitForServer(`${BASE}/`);
  if (!ready) {
    console.error('预览服务器启动失败');
    server.kill();
    process.exit(1);
  }
}

const browser = await launchChromium();

function watch(page) {
  const errors = [];
  const failed = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('requestfailed', (req) => failed.push(`${req.url()} ${req.failure()?.errorText}`));
  page.on('response', (res) => { if (res.status() >= 400) failed.push(`${res.status()} ${res.url()}`); });
  return { errors, failed };
}

async function goto(page, hash = '', { wait = 700 } = {}) {
  await page.goto(`${BASE}/${hash}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(wait);
}

/** 逐段滚动触发 IntersectionObserver，再回到顶部截完整页面 */
async function capture(page, file) {
  await page.evaluate(async () => {
    const html = document.documentElement;
    const previous = html.style.scrollBehavior;
    html.style.scrollBehavior = 'auto';
    const step = Math.max(300, Math.round(window.innerHeight * 0.7));
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    window.scrollTo(0, 0);
    html.style.scrollBehavior = previous;
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
}

try {
  /* ================= 桌面 · 概览 ================= */
  console.log('\n[桌面 · 概览]');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const watchPage = watch(page);
  await goto(page);

  check('页面标题正确', (await page.title()).includes('梦澄指数'));
  check('Hero 当前点位与最新收盘一致', (await page.locator('.market-value').innerText()).includes(Number(last.close).toLocaleString('zh-CN', { maximumFractionDigits: 0 })));
  check('侧栏记录数与数据一致', (await page.locator('#side-status-text').innerText()).includes(`${records.length} 条`));
  check('顶栏返回主站按钮可见', await page.locator('.site-return').isVisible());
  check('返回主站地址正确', (await page.locator('.site-return').getAttribute('href')) === 'https://yumesumi.cyou/');
  check('侧栏返回主站按钮可见', await page.locator('.sidebar-return').isVisible());
  check('默认范围为 90 天', (await page.locator('.seg-btn[data-range="90"]').getAttribute('class')).includes('is-active'));
  check('K 线 SVG 已绘制', (await page.locator('#overview-chart svg').count()) === 1);
  check('K 线已渲染', Number(await page.locator('#overview-chart').getAttribute('data-chart-visible')) > 0);
  check('MA7/25/99 已绘制', await page.evaluate(() => ['7', '25', '99'].every((p) => document.querySelector(`#overview-chart .chart-ma-${p}`))));
  check('Y 轴标签固定在图表左侧', (await page.locator('#overview-chart .chart-yaxis-label').count()) >= 3);
  check('MiSans 字体已加载', await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('16px MiSans');
  }));
  check('玻璃面板使用 backdrop-filter', await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector('.market-panel'));
    return /blur/.test(style.backdropFilter || style.webkitBackdropFilter || '');
  }));
  check('桌面端无 JS 错误', watchPage.errors.length === 0, watchPage.errors.join(' | '));
  check('桌面端无资源加载失败', watchPage.failed.length === 0, watchPage.failed.join(' | '));
  await capture(page, 'desktop-overview.png');

  console.log('\n[概览 · 时间窗口与交互]');
  const chartHost = page.locator('#overview-chart');
  const readWindow = async () => ({
    start: new Date(await chartHost.getAttribute('data-chart-start')),
    end: new Date(await chartHost.getAttribute('data-chart-end')),
    visible: Number(await chartHost.getAttribute('data-chart-visible')),
  });
  await page.click('.seg-btn[data-range="all"]');
  await page.waitForTimeout(700);
  await chartHost.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  check('成立来渲染完整记录', Number(await page.locator('#overview-chart').getAttribute('data-chart-visible')) === records.length);
  const allWindow = await readWindow();
  check('成立来窗口覆盖首条记录', allWindow.start.toISOString().slice(0, 10) < records[0].date);
  check('成立来窗口覆盖最新记录', allWindow.end.toISOString().slice(0, 10) > records.at(-1).date);
  const allTicks = await page.locator('#overview-chart .chart-axis-label').allTextContents();
  check('成立来时间轴含年份刻度', allTicks.some((t) => /^20\d\d$/.test(t)), allTicks.join(','));

  const stageBox = async () => { await chartHost.scrollIntoViewIfNeeded(); await page.waitForTimeout(150); return page.locator('#overview-chart .chart-stage').boundingBox(); };
  let box = await stageBox();
  await page.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
  await page.waitForTimeout(200);
  check('K 线悬停提示可见', await page.locator('#overview-chart .chart-tip').isVisible());
  check('悬停提示含 OHLC', (await page.locator('#overview-chart .chart-tip').innerText()).includes('开'));
  await page.mouse.move(0, 0);

  await page.evaluate(() => { window.__heroBeforePreset = document.querySelector('.market-panel'); });
  await page.click('.seg-btn[data-range="7"]');
  await page.waitForTimeout(600);
  check('预设窗口不重建整页', await page.evaluate(() => window.__heroBeforePreset?.isConnected && window.__heroBeforePreset === document.querySelector('.market-panel')));
  check('7 天窗口被选中', (await page.locator('.seg-btn[data-range="7"]').getAttribute('class')).includes('is-active'));
  const weekWindow = await readWindow();
  check('7 天窗口只显示近期记录', weekWindow.visible >= 6 && weekWindow.visible <= 9, String(weekWindow.visible));
  check('7 天窗口跨度约 7 天',
    (weekWindow.end - weekWindow.start) / 86400000 >= 6 && (weekWindow.end - weekWindow.start) / 86400000 <= 8,
    String((weekWindow.end - weekWindow.start) / 86400000));

  const beforeZoom = weekWindow.end - weekWindow.start;
  await page.evaluate(() => {
    window.__heroNode = document.querySelector('.market-panel');
    window.__chartHost = document.querySelector('#overview-chart');
  });
  box = await stageBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(700);
  const zoomedWindow = await readWindow();
  check('滚轮缩放缩小时间窗口', (zoomedWindow.end - zoomedWindow.start) < beforeZoom,
    `${(zoomedWindow.end - zoomedWindow.start) / 86400000}d / ${beforeZoom / 86400000}d`);
  check('缩放后切换为自定义窗口', (await page.locator('.seg-btn.is-active').innerText()).includes('自定义'));
  check('缩放不会重建整页', await page.evaluate(() => window.__heroNode?.isConnected && window.__heroNode === document.querySelector('.market-panel')));
  check('缩放不会重建盘面容器', await page.evaluate(() => window.__chartHost === document.querySelector('#overview-chart')));
  check('窗口摘要同步为自定义', (await page.locator('#overview-range-summary').innerText()).includes('自定义窗口'));

  const beforePan = (await readWindow()).start.getTime();
  box = await stageBox();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  const pannedWindow = await readWindow();
  check('拖拽平移改变时间窗口', pannedWindow.start.getTime() !== beforePan);
  check('平移后保持自定义窗口', (await page.locator('.seg-btn.is-active').innerText()).includes('自定义'));

  await page.click('.seg-btn[data-range="90"]');
  await page.waitForTimeout(500);
  check('90 天档位被选中', (await page.locator('.seg-btn[data-range="90"]').getAttribute('class')).includes('is-active'));
  const visible90 = Number(await page.locator('#overview-chart').getAttribute('data-chart-visible'));
  check('90 天范围只保留近期记录', visible90 >= 85 && visible90 <= 95, String(visible90));
  await page.click('[data-action="toggle-ma"][data-period="7"]');
  await page.waitForTimeout(400);
  check('关闭 MA7 后 MA7 消失', (await page.locator('#overview-chart .chart-ma-7').count()) === 0);
  check('MA25/99 仍然保留', (await page.locator('#overview-chart .chart-ma-25').count()) === 1
    && (await page.locator('#overview-chart .chart-ma-99').count()) === 1);
  await page.click('[data-action="toggle-ma"][data-period="7"]');
  await page.waitForTimeout(300);
  check('MA7 重新出现', (await page.locator('#overview-chart .chart-ma-7').count()) === 1);
  check('MA 切换不重建整页', await page.evaluate(() => window.__heroBeforePreset?.isConnected && window.__heroBeforePreset === document.querySelector('.market-panel')));

  /* ================= 日记 ================= */
  console.log('\n[桌面 · 日记]');
  await goto(page, '#/journal');
  check('日记首屏分批渲染', (await page.locator('.journal-row').count()) === 24);
  check('搜索框铺满工具栏', await page.locator('.search-field').evaluate((el) => el.getBoundingClientRect().width > 500));
  check('年份归档完整', (await page.locator('.chip').count()) === years.size + 1,
    `${await page.locator('.chip').count()} / ${years.size + 1}`);
  await page.fill('#journal-search', '水下');
  await page.waitForTimeout(250);
  const waterEntries = await page.locator('.journal-row').count();
  check('全文搜索命中', waterEntries > 0, String(waterEntries));
  await page.fill('#journal-search', '');
  await page.waitForTimeout(200);
  await page.click('.chip[data-year="2026"]');
  await page.waitForTimeout(250);
  const yearDates = await page.locator('.journal-row time').allTextContents();
  check('年份筛选只显示 2026', yearDates.length > 0 && yearDates.every((d) => d.startsWith('2026')));
  const beforeMore = await page.locator('.journal-row').count();
  const moreBtn = page.locator('.load-more');
  if (await moreBtn.count()) {
    await moreBtn.first().click();
    await page.waitForTimeout(300);
  }
  check('加载更多增加条目', (await page.locator('.journal-row').count()) >= beforeMore);
  await page.click('.chip[data-year="all"]');
  await page.waitForTimeout(250);
  await page.locator('.journal-row').first().click();
  await page.waitForTimeout(350);
  check('阅读弹窗打开', await page.locator('.modal-reading').isVisible());
  check('阅读弹窗含正文', (await page.locator('.journal-body').innerText()).length > 0);
  check('阅读弹窗含行情条', (await page.locator('.quote-strip b').count()) >= 4);
  const quoteText = await page.locator('.quote-strip').innerText();
  check('阅读弹窗行情指标已计算', quoteText.includes('日变化') && !/日变化\s*—/.test(quoteText), quoteText.replace(/\n/g, ' '));
  check('阅读弹窗正文按纯文本展示', !(await page.locator('.journal-body').innerHTML()).includes('<img'));
  await page.screenshot({ path: path.join(OUT, 'desktop-journal-modal.png') });
  await page.locator('.modal-close').click();
  await page.waitForTimeout(250);
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('跳转主内容链接不改变路由', (await page.locator('#page-title').innerText()) === '日记归档');
  await capture(page, 'desktop-journal.png');

  /* ================= 历史 ================= */
  console.log('\n[桌面 · 历史]');
  await goto(page, '#/history');
  await page.click('.seg-btn[data-range="all"]');
  await page.waitForTimeout(600);
  check('概览 K 线已绘制', (await page.locator('#overview-chart svg').count()) === 1);
  check('行情表首屏 120 行', (await page.locator('.data-table tbody tr').count()) === 120,
    String(await page.locator('.data-table tbody tr').count()));
  const firstRow = await page.locator('.data-table tbody tr').first().locator('td').allTextContents();
  check('行情表首行是最新日期', firstRow[0].includes(last.date), firstRow[0]);
  check('行情表首行收盘正确', firstRow[2].replaceAll(',', '').trim() === String(last.close),
    `${firstRow[2]} / ${last.close}`);
  await page.click('[data-action="load-more-table"]');
  await page.waitForTimeout(400);
  check('行情表加载更多', (await page.locator('.data-table tbody tr').count()) === 240);

  const detailChart = page.locator('#overview-chart');
  await detailChart.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.evaluate(() => { window.__historyHead = document.querySelector('.view-head'); });
  const historyBox = await page.locator('#overview-chart .chart-stage').boundingBox();
  await page.mouse.move(historyBox.x + historyBox.width * 0.55, historyBox.y + historyBox.height / 2);
  await page.mouse.wheel(0, -320);
  await page.waitForTimeout(750);
  check('历史缩放切换为自定义窗口', (await page.locator('.seg-btn.is-active').innerText()).includes('自定义'));
  check('历史缩放不会重建整页', await page.evaluate(() => window.__historyHead?.isConnected && window.__historyHead === document.querySelector('.view-head')));
  const historyVisible = Number(await detailChart.getAttribute('data-chart-visible'));
  check('行情表跟随缩放窗口', (await page.locator('.data-table tbody tr').count()) === Math.min(120, historyVisible),
    `${await page.locator('.data-table tbody tr').count()} / ${historyVisible}`);
  await page.click('.seg-btn[data-range="all"]');
  await page.waitForTimeout(600);
  const eventLabels = await page.locator('#overview-chart .chart-event-label').evaluateAll((nodes) => nodes.map((n) => n.textContent));
  check('盘面有梦澄指数IPO事件竖线标签', eventLabels.includes('梦澄指数IPO'), eventLabels.join('、'));
  check('盘面事件竖线存在', (await page.locator('#overview-chart .chart-event-line').count()) >= 1);
  await page.click('[data-action="load-more-table"]');
  await page.waitForTimeout(400);
  await capture(page, 'desktop-detail.png');

  /* ================= 说明 + 导出 ================= */
  console.log('\n[桌面 · 说明与导出]');
  await goto(page, '#/methodology');
  check('说明页含基准规则', (await page.locator('.method-grid').innerText()).includes('基准点位'));
  check('说明页含发布流程', (await page.locator('.method-grid').innerText()).includes('GitHub Actions'));
  check('说明页无清除暂存入口', (await page.locator('.method-grid [data-action="clear-local"]').count()) === 0);
  check('说明页无导入入口', (await page.locator('.method-grid [data-action="import-json"]').count()) === 0);
  await page.click('.topbar [data-action="export-json"]');
  await page.waitForTimeout(300);
  check('导出弹窗打开', await page.locator('.modal').innerText().then((t) => t.includes('导出 JSON')));
  check('导出数量与正式记录一致', (await page.locator('.modal').innerText()).includes(`全部 ${records.length} 条正式记录`));
  await page.locator('.modal-close').click();

  /* ================= 只读边界 ================= */
  console.log('\n[桌面 · 只读边界]');
  check('顶栏与日记页均无新建记录按钮', (await page.locator('[data-action="new"]').count()) === 0);
  check('页面无浏览器暂存提示条', (await page.locator('#pending-bar').count()) === 0);
  await goto(page, '#/journal');
  await page.locator('.journal-row').first().click();
  await page.waitForTimeout(300);
  check('详情弹窗无编辑入口', (await page.locator('.modal [data-action="edit"]').count()) === 0);
  await page.locator('.modal-close').click();
  /* ================= 空数据 ================= */
  console.log('\n[空数据状态]');
  const emptyPage = await context.newPage();
  const watchEmpty = watch(emptyPage);
  await emptyPage.route('**/data/records.json', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json; charset=utf-8',
    body: '[]',
  }));
  await goto(emptyPage);
  check('空数据不崩溃', (await emptyPage.locator('.market-value.is-empty').count()) === 1);
  check('空数据图表显示空状态', (await emptyPage.locator('.chart-empty').count()) === 1);
  check('空数据无假行情', (await emptyPage.locator('.market-value').innerText()).trim() === '—');
  check('空数据无 JS 错误', watchEmpty.errors.length === 0, watchEmpty.errors.join(' | '));
  await emptyPage.close();

  /* ================= 移动端 ================= */
  console.log('\n[移动端 390×844]');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  const watchMobile = watch(mobile);
  await goto(mobile);
  check('移动端无横向溢出', await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    await mobile.evaluate(() => `${document.documentElement.scrollWidth} / ${window.innerWidth}`));
  check('移动端菜单按钮可见', await mobile.locator('.menu-btn').isVisible());
  check('移动端指数概览可见', await mobile.locator('.market-value').isVisible());
  await mobile.locator('#overview-chart').scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(300);
  const mobileHost = mobile.locator('#overview-chart');
  const mobileStart = await mobileHost.getAttribute('data-chart-start');
  const mobileBox = await mobile.locator('#overview-chart .chart-stage').boundingBox();
  const cdp = await mobileContext.newCDPSession(mobile);
  const cx = mobileBox.x + mobileBox.width / 2;
  const cy = mobileBox.y + mobileBox.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 40, y: cy, id: 1 }] });
  for (let i = 1; i <= 6; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 40 + i * 20, y: cy, id: 1 }] });
    await mobile.waitForTimeout(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobile.waitForTimeout(800);
  check('移动端单指拖拽平移', (await mobileHost.getAttribute('data-chart-start')) !== mobileStart);
  check('移动端拖拽后为自定义窗口', (await mobile.locator('.seg-btn.is-active').innerText()).includes('自定义'));

  await mobileHost.scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(250);
  const pinchBefore = Date.parse(await mobileHost.getAttribute('data-chart-end')) - Date.parse(await mobileHost.getAttribute('data-chart-start'));
  const pinchBox = await mobile.locator('#overview-chart .chart-stage').boundingBox();
  const px = pinchBox.x + pinchBox.width / 2;
  const py = pinchBox.y + pinchBox.height / 2;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: px - 35, y: py, id: 1 }, { x: px + 35, y: py, id: 2 }],
  });
  for (let i = 1; i <= 6; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: px - 35 - i * 10, y: py, id: 1 }, { x: px + 35 + i * 10, y: py, id: 2 }],
    });
    await mobile.waitForTimeout(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobile.waitForTimeout(800);
  const pinchAfter = Date.parse(await mobileHost.getAttribute('data-chart-end')) - Date.parse(await mobileHost.getAttribute('data-chart-start'));
  check('移动端双指缩放', pinchAfter < pinchBefore, `${pinchAfter / 86400000}d / ${pinchBefore / 86400000}d`);
  await mobile.locator('.market-value').scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(200);
  await capture(mobile, 'mobile-overview.png');
  await mobile.click('.menu-btn');
  await mobile.waitForTimeout(300);
  check('移动端菜单打开', await mobile.locator('#mobile-nav').isVisible());
  check('移动端菜单返回主站按钮可见', await mobile.locator('.mobile-center-btn').isVisible());
  await mobile.click('.mobile-nav-link[data-nav="journal"]');
  await mobile.waitForTimeout(600);
  check('移动端菜单导航生效', (await mobile.locator('#page-title').innerText()) === '日记归档');
  await mobile.click('.menu-btn');
  await mobile.waitForTimeout(300);
  await mobile.click('.mobile-nav-link[data-nav="journal"]');
  await mobile.waitForTimeout(350);
  check('点击当前页导航链接会关闭移动端菜单', await mobile.locator('#mobile-nav').isHidden());
  check('移动端日记无横向溢出', await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await capture(mobile, 'mobile-journal.png');
  check('移动端无 JS 错误', watchMobile.errors.length === 0, watchMobile.errors.join(' | '));

  /* ================= 平板 ================= */
  console.log('\n[平板 834×1112]');
  const tabletContext = await browser.newContext({ viewport: { width: 834, height: 1112 }, deviceScaleFactor: 1 });
  const tablet = await tabletContext.newPage();
  const watchTablet = watch(tablet);
  await goto(tablet);
  check('平板无横向溢出', await tablet.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    await tablet.evaluate(() => `${document.documentElement.scrollWidth} / ${window.innerWidth}`));
  check('平板使用移动端导航', await tablet.locator('.menu-btn').isVisible());
  check('平板 K 线正常绘制', (await tablet.locator('#overview-chart svg').count()) === 1);
  check('平板盘面与详细历史可见', (await tablet.locator('.market-panel').count()) === 1
    && (await tablet.locator('#detailed-history').count()) === 1);
  check('平板无 JS 错误', watchTablet.errors.length === 0, watchTablet.errors.join(' | '));
  await capture(tablet, 'tablet-overview.png');

  /* ================= 减少动效 ================= */
  console.log('\n[prefers-reduced-motion]');
  const reduceContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const reducePage = await reduceContext.newPage();
  const watchReduce = watch(reducePage);
  await goto(reducePage);
  check('减少动效时内容直接可见', await reducePage.locator('.view-head').evaluate((el) => getComputedStyle(el).opacity === '1'));
  check('减少动效时星点静止', await reducePage.locator('.amb-star').first().evaluate((el) => getComputedStyle(el).animationName === 'none'));
  check('减少动效无 JS 错误', watchReduce.errors.length === 0, watchReduce.errors.join(' | '));

  /* ================= 站内资源 ================= */
  console.log('\n[资源与路由]');
  await goto(page, '#/history');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check('旧 #/history 回退概览', (await page.locator('#overview-chart svg').count()) === 1
    && (await page.locator('#page-title').innerText()) === '指数概览');
  const fontRes = await page.request.get(`${BASE}/fonts/fonts.css`);
  check('字体样式可访问', fontRes.ok());
  const dataRes = await page.request.get(`${BASE}/data/records.json`);
  check('数据文件可访问', dataRes.ok());
  const cnameRes = await page.request.get(`${BASE}/CNAME`);
  check('产物包含 CNAME', cnameRes.ok());

  await context.close();
  await mobileContext.close();
  await tabletContext.close();
  await reduceContext.close();
} finally {
  await browser.close();
  if (server) server.kill();
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
if (fail) process.exit(1);
