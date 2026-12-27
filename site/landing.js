(() => {
  'use strict';
  const menu = document.querySelector('.menu');
  const header = menu.closest('.mast');
  const nav = header.querySelector('nav');
  function open(value) {
    header.classList.toggle('expanded', value);
    menu.setAttribute('aria-expanded', String(value));
    if (value) nav.querySelector('a').focus({ preventScroll: true });
  }
  menu.hidden = false;
  menu.addEventListener('click', () => open(menu.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('click', event => {
    if (!menu.contains(event.target)) open(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('expanded')) {
      open(false);
      menu.focus();
    }
  });
  header.addEventListener('focusout', event => {
    // Safari does not focus tapped links and buttons, so relatedTarget is null. Closing now would cancel that tap.
    if (event.relatedTarget && !header.contains(event.relatedTarget)) open(false);
  });
  function colorHeader() {
    header.classList.toggle('solid', scrollY > 36);
  }
  addEventListener('scroll', colorHeader, { passive: true });
  colorHeader();

  if (document.documentElement.classList.contains('on-phone')) {
    const primary = document.querySelector('.go [data-practice]');
    primary.href = primary.dataset.practice;
    primary.textContent = primary.dataset.label;
  }
  const video = document.querySelector('.film video');
  document.querySelector('.watch').addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Keep a real anchor. A blocked play request leaves the player controls available.
    video.play().catch(() => {});
  });
  if ('IntersectionObserver' in window) new IntersectionObserver(entries => {
    if (!entries.at(-1).isIntersecting && !video.paused) video.pause();
  }).observe(video);

  const list = document.querySelector('.lessons');
  const lang = document.documentElement.lang === 'en' ? 'en' : 'zh';
  for (const entry of window.zotmaxTutorials || []) {
    const lesson = entry?.[lang];
    if (!lesson?.title || !lesson.href) continue;
    let url;
    try { url = new URL(lesson.href, location.href); }
    catch { continue; }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === location.origin)) continue;
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = url.href;
    const title = document.createElement('span');
    title.className = 'lesson-title';
    title.textContent = lesson.title;
    const kind = document.createElement('small');
    kind.textContent = lesson.kind || '';
    link.append(title, kind, list.querySelector('.i-right').cloneNode(true));
    item.append(link);
    list.append(item);
  }
})();
