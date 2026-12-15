/* =========================================================
   config.js — 跨模块共享的常量与默认值（唯一来源）
   ========================================================= */

/** 基准点位的兜底值；正常以 data/index.json 的 base_value 为准 */
export const DEFAULT_BASE_VALUE = 0;

/** 默认时间窗口（概览页） */
export const DEFAULT_RANGE = '90';

/** 均线周期 */
export const MA_PERIODS = [7, 25, 99];

/** 日记列表每批加载数量 */
export const JOURNAL_PAGE_SIZE = 24;

/** 详细历史表每批加载数量 */
export const HISTORY_PAGE_SIZE = 120;

/** 搜索输入防抖时间（毫秒） */
export const SEARCH_DEBOUNCE_MS = 150;
