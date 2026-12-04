/* 横向滑动条两端渐隐（规格 D1-4）：还能往哪边滑，哪边就渐隐 */
export function fadeEdges(el: HTMLElement) {
  const upd = () => {
    const max = el.scrollWidth - el.clientWidth;
    el.classList.toggle('fade-l', max > 1 && el.scrollLeft > 1);
    el.classList.toggle('fade-r', max > 1 && el.scrollLeft < max - 1);
  };
  el.addEventListener('scroll', upd, { passive: true });
  requestAnimationFrame(upd);
  return upd;
}
