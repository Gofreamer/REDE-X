// O teclado pode reduzir apenas a área visível, sem redimensionar a página.
(() => {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  let frame = 0;

  function measure() {
    frame = 0;
    if (viewport.scale !== 1) return;
    const height = Math.round(viewport.height);
    root.style.setProperty('--visible-height', height + 'px');
    root.style.setProperty('--visible-top', Math.round(viewport.offsetTop) + 'px');
    root.classList.toggle('short-screen', height < 520);
    root.classList.toggle('tiny-screen', height < 300);
    root.classList.toggle('keyboard-open', innerHeight - height > 110);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(measure);
  }
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('pageshow', schedule);
  measure();
})();
