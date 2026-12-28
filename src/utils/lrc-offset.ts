const KEY = 'lrc-offset-ms';
export const STEP = 500;          // 每次调整 0.5s

export function getOffset() {
  const v = Number(localStorage.getItem(KEY));
  return Number.isFinite(v) ? v : 0;
}

export function setOffset(ms) {
  localStorage.setItem(KEY, String(ms));
  // 通知播放器立刻重算当前行，不用等下一句
  window.dispatchEvent(new CustomEvent('lrc-offset-change', { detail: ms }));
}

export function nudge(dir) {      // dir: +1 提前 / -1 延后
  setOffset(getOffset() + dir * STEP);
}