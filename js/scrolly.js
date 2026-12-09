/* Page test : la séquence d'images avance au rythme du défilement.
   Des images plutôt qu'une <video> : le seek vidéo est saccadé sur Safari/iPhone
   et le webm n'y est pas toujours lu. */
(function () {
  'use strict';

  var section = document.querySelector('[data-scrolly]');
  if (!section) return;

  var stage = section.querySelector('.scrolly__stage');
  var canvas = section.querySelector('.scrolly__canvas');
  var fallback = section.querySelector('.scrolly__fallback');
  var bar = section.querySelector('.scrolly__progress span');
  var ctx = canvas.getContext('2d');
  var chapters = Array.prototype.slice.call(section.querySelectorAll('.scrolly__chapter')).map(function (el) {
    return { el: el, from: parseFloat(el.getAttribute('data-from')), to: parseFloat(el.getAttribute('data-to')) };
  });

  var COUNT = parseInt(section.getAttribute('data-frames'), 10) || 1;
  // Écrans en portrait : images recadrées en carré autour du sujet (plus légères).
  var portrait = window.matchMedia('(max-aspect-ratio: 1/1)').matches;
  var folder = portrait ? 'mobile' : 'desktop';
  var BASE = '#1d221d';
  // Le sujet n'est pas toujours centré : point focal horizontal (0 à 1, repère carré) par image.
  var FOCAL = [[0, 0.5], [20, 0.6], [60, 0.63], [90, 0.55], [110, 0.5], [140, 0.4], [180, 0.47], [220, 0.5], [256, 0.52]];

  function src(i) {
    var n = String(i + 1);
    while (n.length < 3) n = '0' + n;
    return 'scroll-frames/' + folder + '/' + n + '.webp';
  }
  fallback.src = src(0);

  var images = new Array(COUNT);
  var loaded = new Array(COUNT);

  // Ordre de chargement : grossier d'abord (une image sur 16, puis 8, 4, 2, 1)
  // pour que le défilement marche tout de suite, puis on comble les trous.
  var order = [];
  var seen = {};
  [16, 8, 4, 2, 1].forEach(function (step) {
    for (var i = 0; i < COUNT; i += step) if (!seen[i]) { seen[i] = 1; order.push(i); }
  });
  if (!seen[COUNT - 1]) order.splice(1, 0, COUNT - 1);

  var cursor = 0;
  var active = 0;
  var MAX_PARALLEL = 6;
  function pump() {
    while (active < MAX_PARALLEL && cursor < order.length) load(order[cursor++]);
  }
  function load(i) {
    active++;
    var img = new Image();
    img.decoding = 'async';
    img.onload = function () {
      loaded[i] = true;
      images[i] = img;
      active--;
      if (i === 0) { section.classList.add('is-ready'); needsDraw = true; }
      if (Math.abs(i - Math.round(current)) < 3) needsDraw = true;
      pump();
    };
    img.onerror = function () { active--; pump(); };
    img.src = src(i);
  }

  function nearestLoaded(i) {
    if (loaded[i]) return i;
    for (var d = 1; d < COUNT; d++) {
      if (i - d >= 0 && loaded[i - d]) return i - d;
      if (i + d < COUNT && loaded[i + d]) return i + d;
    }
    return -1;
  }

  function focalAt(i) {
    for (var k = 1; k < FOCAL.length; k++) {
      if (i <= FOCAL[k][0]) {
        var a = FOCAL[k - 1], b = FOCAL[k];
        var t = (i - a[0]) / (b[0] - a[0] || 1);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return 0.5;
  }

  var width = 0, height = 0;
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = stage.clientWidth;
    height = stage.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    needsDraw = true;
  }

  var drawn = -1;
  function draw(i) {
    var k = nearestLoaded(i);
    if (k < 0) return;
    var img = images[k];
    var iw = img.naturalWidth, ih = img.naturalHeight;
    // Repère carré (1080 px de haut au centre de la vidéo 1920) → repère de l'image dessinée.
    var f = focalAt(k);
    var fx = portrait ? f : (420 + f * 1080) / 1920;
    var scale, dw, dh, x, y;
    if (portrait) {
      // Sur téléphone, l'image n'occupe que le haut de l'écran (moins zoomée, plus nette) ;
      // le bas devient un fond sombre qui accueille les textes.
      var top = Math.min(80, height * 0.09);
      scale = Math.max(width / iw, (height * 0.74) / ih);
      dw = iw * scale; dh = ih * scale;
      x = Math.min(0, Math.max(width - dw, width / 2 - fx * dw));
      y = top;
      ctx.fillStyle = BASE;
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, x, y, dw, dh);
      var g = ctx.createLinearGradient(0, y + dh * 0.62, 0, y + dh);
      g.addColorStop(0, 'rgba(29, 34, 29, 0)');
      g.addColorStop(1, BASE);
      ctx.fillStyle = g;
      ctx.fillRect(0, y + dh * 0.62 - 1, width, dh * 0.38 + 2);
      if (y > 0) {
        var gt = ctx.createLinearGradient(0, 0, 0, y + 40);
        gt.addColorStop(0, '#e9e2d6');
        gt.addColorStop(1, 'rgba(233, 226, 214, 0)');
        ctx.fillStyle = gt;
        ctx.fillRect(0, 0, width, y + 40);
      }
    } else {
      scale = Math.max(width / iw, height / ih);
      dw = iw * scale; dh = ih * scale;
      x = Math.min(0, Math.max(width - dw, width / 2 - fx * dw));
      y = (height - dh) / 2;
      ctx.drawImage(img, x, y, dw, dh);
    }
    drawn = k;
  }

  function progress() {
    var rect = section.getBoundingClientRect();
    var total = section.offsetHeight - stage.offsetHeight;
    if (total <= 0) return 0;
    return Math.min(1, Math.max(0, -rect.top / total));
  }

  function ease(t) { return t * t * (3 - 2 * t); }

  function updateText(p) {
    var FADE = 0.03;
    chapters.forEach(function (c) {
      var o;
      if (p < c.from - FADE || p > c.to + FADE) o = 0;
      else if (p < c.from) o = ease((p - (c.from - FADE)) / FADE);
      else if (p > c.to) o = 1 - ease((p - c.to) / FADE);
      else o = 1;
      if (c.from <= 0 && p < c.to) o = 1; // le titre est visible dès l'arrivée
      var shift = p < c.from ? (1 - o) * 2 : -(1 - o) * 2;
      c.el.style.opacity = o.toFixed(3);
      c.el.style.transform = 'translate3d(0,' + shift.toFixed(2) + 'rem,0)';
      c.el.classList.toggle('is-active', o > 0.6);
    });
    if (bar) bar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
  }

  var current = 0;
  var target = 0;
  var needsDraw = true;
  var lastP = -1;
  function tick() {
    var p = progress();
    target = p * (COUNT - 1);
    // Lissage : l'image rattrape la position de défilement en douceur.
    var diff = target - current;
    current = Math.abs(diff) < 0.05 ? target : current + diff * 0.22;
    var frame = Math.round(current);
    if (needsDraw || frame !== drawn || nearestLoaded(frame) !== drawn) {
      needsDraw = false;
      draw(frame);
    }
    if (p !== lastP) { updateText(p); lastP = p; }
    requestAnimationFrame(tick);
  }

  window.addEventListener('resize', resize);
  resize();
  current = target = progress() * (COUNT - 1);
  updateText(progress());
  pump();
  requestAnimationFrame(tick);
})();
