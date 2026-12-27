// Local adaptation of the Nously scene. One small vertex buffer, no network library or GPU setup.
// Each record holds normalized X/Y/Z (three unsigned 16-bit little endian values), radius and ink.
(() => {
  'use strict';
  const scene = document.querySelector('.story');
  const canvas = scene.querySelector('canvas');
  const stage = scene.querySelector('.sky');
  const control = scene.querySelector('.motion');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = matchMedia('(max-width: 800px)');
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  const pi = Math.PI, tau = pi * 2;
  const clamp = a => Math.max(0, Math.min(1, a));
  const ease = a => (a = clamp(a), a * a * (3 - 2 * a));
  // Fixed jitter keeps the static and moving views aligned.
  let seed = 5632;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // Cache wire pyramids at several rotations and sizes instead of stroking 10,000 paths per frame.
  function makeAtlas() {
    const image = document.createElement('canvas');
    image.width = 16 * 64;
    image.height = 4 * 64;
    const pen = image.getContext('2d');
    ['#ffba24', '#ac73ff', '#38e1ca', '#f4ebff'].forEach((ink, row) => {
      for (let i = 0; i < 16; i++) {
        pen.save();
        pen.translate(i * 64 + 32, row * 64 + 32);
        pen.rotate(tau * i / 16);
        const halo = pen.createRadialGradient(0, 0, 0, 0, 0, 31);
        halo.addColorStop(0, ink + '55');
        halo.addColorStop(0.55, ink + '18');
        halo.addColorStop(1, ink + '00');
        pen.fillStyle = halo;
        pen.fillRect(-32, -32, 64, 64);
        pen.strokeStyle = ink;
        pen.fillStyle = ink + '44';
        pen.lineWidth = 2.7;
        pen.lineJoin = 'round';
        pen.beginPath();
        pen.moveTo(0, -19);
        pen.lineTo(17, 11);
        pen.lineTo(-15, 14);
        pen.closePath();
        pen.fill();
        pen.stroke();
        pen.lineWidth = 1.8;
        pen.beginPath();
        pen.moveTo(0, -19);
        pen.lineTo(-4, 4);
        pen.lineTo(17, 11);
        pen.moveTo(-4, 4);
        pen.lineTo(-15, 14);
        pen.stroke();
        pen.restore();
      }
    });
    return image;
  }

  let cloud, atlas, running = false, visible = true;
  let paused = reduce.matches, frame = 0, last = 0, elapsed = 0, yaw = 0, pitch = 0;
  let w, h, pixelRatio, mobile, range, progress = 0, target = 0;
  const mouse = { x: -2000, y: -2000, active: false };
  function resize() {
    mobile = narrow.matches;
    w = stage.clientWidth;
    h = stage.clientHeight;
    range = scene.querySelector('.hero').offsetHeight;
    pixelRatio = Math.min(devicePixelRatio || 1, mobile ? 1.6 : 1.5);
    canvas.width = Math.round(w * pixelRatio);
    canvas.height = Math.round(h * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    scroll();
    progress = paused ? 0 : target;
    if (cloud) draw();
  }
  function scroll() {
    const offset = -scene.getBoundingClientRect().top;
    target = clamp(offset / Math.max(1, range)) + clamp((offset - range) / h);
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const turn = mobile ? 0 : ease(progress);
    const burst = mobile ? 0 : ease((progress - 1.02) / .74);
    const reveal = paused ? 1 : ease(elapsed / 1.45);
    const t = elapsed;
    const rx = .065 + pitch;
    const ry = .055 + yaw + Math.sin(t * .37) * .064 - turn * 1.36 - (1 - reveal) * .53;
    const ca = Math.cos(ry), sa = Math.sin(ry), cb = Math.cos(rx), sb = Math.sin(rx);
    const scale = mobile ? Math.min(w * .84, h * .91) : Math.min(w * .435, h * .77) * (1 - turn * .12);
    const cx = w * (mobile ? .5 : .728 - turn * .464);
    const cy = h * (mobile ? .53 : .535) + Math.sin(t * .8) * scale * .007;
    // Perspective projection with an eased entrance, depth-dependent light and local pointer repulsion.
    const count = mobile ? 7000 : cloud.length;
    for (let i = 0; i < count; i++) {
      const p = cloud[i];
      const x = p.x * ca - p.z * sa;
      const z0 = p.x * sa + p.z * ca;
      const y = p.y * cb - z0 * sb;
      const z = p.y * sb + z0 * cb;
      const depth = 1 / (1 - z * .62);
      const scatter = (1 - reveal) * p.delay * .33 + burst * 1.35;
      const wave = Math.sin(t * 1.7 + p.angle + p.y * 8);
      let u = cx + (x * depth + p.sx * scatter + wave * .002) * scale;
      let v = cy - (y * depth + p.sy * scatter + wave * .003) * scale;
      let push = 0;
      if (mouse.active && !paused) {
        const dx = u - mouse.x, dy = v - mouse.y;
        push = Math.max(0, 1 - (dx * dx + dy * dy) / (scale * scale * .023));
        push *= push;
        u += dx * push * 1.5;
        v += dy * push * 1.5;
      }
      const size = (.005 + p.size * .019) * depth * scale * (1 + push * 1.35 + burst * p.delay);
      const alpha = clamp((.32 + z * 1.39) * (.89 + .14 * wave) + push * .41);
      if (alpha < .02 || u < -size || v < -size || u > w + size || v > h + size) continue;
      ctx.globalAlpha = alpha * (.5 + reveal * .5) * (1 - burst * .88);
      const angle = (p.spin + Math.floor((wave + 1) * .7 + turn * 5)) % 16;
      ctx.drawImage(atlas, angle * 64, p.color * 64, 64, 64, u - size / 2, v - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }
  function animate(now) {
    if (!running) return;
    frame = requestAnimationFrame(animate);
    if (now - last < (mobile ? 40 : 30)) return;
    elapsed += Math.min(.09, (now - last) / 1000);
    last = now;
    yaw += ((mouse.active ? (mouse.x / w - .5) * .38 : 0) - yaw) * .075;
    pitch += ((mouse.active ? (mouse.y / h - .5) * .17 : 0) - pitch) * .075;
    progress += (target - progress) * .15;
    draw();
  }
  function play() {
    const active = visible && !paused && !document.hidden && !!cloud;
    if (active === running) return;
    running = active;
    cancelAnimationFrame(frame);
    if (running) {
      last = performance.now();
      frame = requestAnimationFrame(animate);
    }
  }
  function setPaused(value) {
    paused = value;
    control.dataset.paused = String(value);
    control.setAttribute('aria-label', value ? control.dataset.play : control.dataset.stop);
    stage.classList.toggle('still', value);
    elapsed = Math.max(elapsed, paused ? 1.5 : 0);
    yaw = pitch = 0;
    progress = paused ? 0 : target;
    draw();
    play();
  }

  async function init() {
    const response = await fetch('img/insights.bin');
    if (!response.ok) return;
    const vertices = new DataView(await response.arrayBuffer());
    if (vertices.byteLength !== 80000) return;
    cloud = Array.from({ length: 10000 }, (_, i) => {
      const k = i * 8;
      return {
        x: vertices.getUint16(k, true) / 65535 - .5,
        y: vertices.getUint16(k + 2, true) / 65535 - .5,
        z: vertices.getUint16(k + 4, true) / 65535 - .5,
        size: vertices.getUint8(k + 6) / 126,
        color: vertices.getUint8(k + 7),
        delay: random(), angle: random() * tau, spin: Math.floor(random() * 16),
        sx: random() * 2 - 1, sy: random() * 2 - 1
      };
    });
    atlas = makeAtlas();
    if (!('IntersectionObserver' in window)) return;
    resize();
    control.hidden = false;
    control.addEventListener('click', () => setPaused(!paused));
    reduce.addEventListener('change', () => setPaused(reduce.matches));
    scene.addEventListener('pointermove', e => {
      if (mobile || paused || e.pointerType === 'touch') return;
      const rect = canvas.getBoundingClientRect();
      Object.assign(mouse, { x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
    });
    scene.addEventListener('pointerleave', () => { mouse.active = false; });
    addEventListener('resize', resize);
    addEventListener('scroll', scroll, { passive: true });
    document.addEventListener('visibilitychange', play);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      play();
    }).observe(stage);
    stage.classList.add('ready');
    setPaused(paused);
  }
  init().catch(() => { /* The pre-rendered poster remains visible offline. */ });
})();
