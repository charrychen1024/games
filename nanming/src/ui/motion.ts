/* 演出强度：尊重系统“减少动态效果”，也可在菜单里改。简化时不震屏、不闪光、不飞镜，翻月与行军从速；数字、地名、结果照常显示。 */
export const reducedSystem = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();
let reduced = (() => { try { const v = localStorage.getItem('nanming:motion'); return v ? v === 'reduced' : reducedSystem; } catch { return reducedSystem; } })();
export const isReduced = () => reduced;
export function setReducedMotion(v: boolean) {
  reduced = v;
  try { localStorage.setItem('nanming:motion', v ? 'reduced' : 'full'); } catch { /* 只在本次有效 */ }
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduced', v);
}
if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduced', reduced);
/* 运行中改系统“减少动态效果”也要跟上；用户在设置里显式选过就不跟随（2026-12-05 UI 专项审查 P1-5） */
if (typeof matchMedia === 'function') {
  try {
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', e => {
      let explicit = false;
      try { explicit = !!localStorage.getItem('nanming:motion'); } catch { /* 读不到就跟随系统 */ }
      if (explicit) return;
      reduced = e.matches;
      if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduced', reduced);
    });
  } catch { /* 老内核没有 addEventListener */ }
}
