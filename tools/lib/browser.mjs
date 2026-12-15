/* 浏览器路径解析与启动：优先 YSI_CHROME，其次 playwright-core 自带路径与常见缓存目录 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function findInDir(dir, depth = 0) {
  if (depth > 3 || !fs.existsSync(dir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const names = ['chrome-headless-shell.exe', 'chrome-headless-shell', 'chrome.exe', 'chrome'];
  for (const entry of entries) {
    if (entry.isFile() && names.includes(entry.name)) return path.join(dir, entry.name);
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findInDir(path.join(dir, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

export function resolveChrome(chromium) {
  const candidates = [];
  if (process.env.YSI_CHROME) candidates.push(process.env.YSI_CHROME);
  try {
    if (chromium?.executablePath) candidates.push(chromium.executablePath());
  } catch { /* playwright 未下载浏览器时忽略 */ }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }

  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const root of cacheRoots) {
    const found = findInDir(root);
    if (found) return found;
  }
  throw new Error('找不到 Chromium。请设置 YSI_CHROME 指向 chrome-headless-shell 或 chrome 可执行文件。');
}

export async function launchChromium({ args = [] } = {}) {
  const pw = await import('playwright-core');
  const { chromium } = pw.default ?? pw;
  const executablePath = resolveChrome(chromium);
  return chromium.launch({ executablePath, args: ['--no-sandbox', ...args] });
}
