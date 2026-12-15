/* 内联 SVG 图标：统一 24 视框、细线描边，避免额外图标依赖 */

const PATHS = {
  download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/>',
  table: '<path d="M4 6h16M4 12h16M4 18h16M9 4v16M15 4v16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  arrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
};

export function icon(name, size = 16, className = '') {
  const path = PATHS[name];
  if (!path) return '';
  return `<svg class="icon ${className}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
