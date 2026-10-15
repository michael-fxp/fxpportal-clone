(() => {
  const slides = Array.from(document.querySelectorAll('.login-slide'));
  const dotsRoot = document.querySelector('.login-slide-dots');
  if (slides.length < 2) return;

  let activeIndex = 0;
  let timer = null;

  const dots = slides.map((_, index) => {
    const dot = document.createElement('span');
    dot.className = `login-slide-dot${index === 0 ? ' is-active' : ''}`;
    dotsRoot?.appendChild(dot);
    return dot;
  });

  const showSlide = (nextIndex) => {
    slides[activeIndex].classList.remove('is-active');
    dots[activeIndex]?.classList.remove('is-active');
    activeIndex = nextIndex % slides.length;
    slides[activeIndex].classList.add('is-active');
    dots[activeIndex]?.classList.add('is-active');
  };

  const start = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    timer = window.setInterval(() => showSlide(activeIndex + 1), 6500);
  };

  const stop = () => {
    if (timer) window.clearInterval(timer);
    timer = null;
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (!timer) start();
  });

  start();
})();
