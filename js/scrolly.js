/* Page test : la séquence d'images avance au rythme du défilement.
   Des images plutôt qu'une <video> : le seek vidéo est saccadé sur Safari/iPhone
   et le webm n'y est pas toujours lu. */
(function () {
  'use strict';

  var bg = document.querySelector('.scrolly-bg');
  var section = document.querySelector('.scrolly');
  if (!bg || !section) return;

  var stage = section.querySelector('.scrolly__stage');
  var canvas = bg.querySelector('.scrolly__canvas');
  var fallback = bg.querySelector('.scrolly__fallback');
  var ctx = canvas.getContext('2d');
  var gaps = Array.prototype.slice.call(document.querySelectorAll('.scrolly-gap__card'));
  var chapters = Array.prototype.slice.call(section.querySelectorAll('.scrolly__chapter')).map(function (el) {
    return { el: el, from: parseFloat(el.getAttribute('data-from')), to: parseFloat(el.getAttribute('data-to')) };
  });

  var COUNT = 384;
  // Écrans en portrait : images recadrées en carré autour du sujet (plus légères).
  var portrait = window.matchMedia('(max-aspect-ratio: 1/1)').matches;
  var folder = portrait ? 'mobile' : 'desktop';
  var BASE = '#1d221d';
  // Le sujet n'est pas toujours centré : point focal horizontal (0 à 1, repère carré) par image.
  var FOCAL = [[0, 0.5], [320, 0.5], [383, 0.6]];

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
      if (i === 0) { bg.classList.add('is-ready'); needsDraw = true; }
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
    width = bg.clientWidth;
    height = bg.clientHeight;
    computeMarkers();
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
    var fx = portrait ? f : (240 + f * 1080) / 1920;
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

  // Repères : à telle position de défilement, la vidéo doit être à telle image.
  // L'intro se termine sur la fin de la 1re vidéo, puis chaque texte entre deux
  // sections est centré sur un moment précis ; entre deux repères on interpole.
  var markers = [];
  function absTop(el) { return el.getBoundingClientRect().top + window.scrollY; }
  function computeMarkers() {
    var vh = window.innerHeight;
    markers = [[0, 0]];
    document.querySelectorAll('[data-frame]').forEach(function (el) {
      var top = absTop(el);
      var y = el.getAttribute('data-anchor') === 'end'
        ? top + el.offsetHeight - vh
        : top + el.offsetHeight / 2 - vh / 2;
      markers.push([Math.max(0, y), parseFloat(el.getAttribute('data-frame'))]);
    });
    markers.sort(function (a, b) { return a[0] - b[0]; });
  }
  function frameAt(y) {
    if (y <= markers[0][0]) return markers[0][1];
    for (var k = 1; k < markers.length; k++) {
      if (y <= markers[k][0]) {
        var a = markers[k - 1], b = markers[k];
        return a[1] + (b[1] - a[1]) * ((y - a[0]) / ((b[0] - a[0]) || 1));
      }
    }
    return markers[markers.length - 1][1];
  }

  function introProgress() {
    var rect = section.getBoundingClientRect();
    var total = section.offsetHeight - stage.offsetHeight;
    if (total <= 0) return 0;
    return Math.min(1, Math.max(0, -rect.top / total));
  }

  function ease(t) { return t * t * (3 - 2 * t); }

  function updateText(p) {
    var FADE = 0.08;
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
    var vh = window.innerHeight;
    gaps.forEach(function (g) {
      var r = g.getBoundingClientRect();
      var d = Math.abs(r.top + r.height / 2 - vh / 2) / (vh * 0.5);
      var o = ease(Math.min(1, Math.max(0, 1.25 - d)));
      g.style.opacity = o.toFixed(3);
      g.style.transform = 'translate3d(0,' + ((1 - o) * 1.5).toFixed(2) + 'rem,0) scale(' + (0.97 + 0.03 * o).toFixed(4) + ')';
    });
  }

  var current = 0;
  var target = 0;
  var needsDraw = true;
  var lastY = -1;
  function tick() {
    var y = window.scrollY;
    target = Math.min(COUNT - 1, Math.max(0, frameAt(y)));
    // Lissage : l'image rattrape la position de défilement en douceur.
    var diff = target - current;
    current = Math.abs(diff) < 0.05 ? target : current + diff * 0.22;
    var frame = Math.round(current);
    if (needsDraw || frame !== drawn || nearestLoaded(frame) !== drawn) {
      needsDraw = false;
      draw(frame);
    }
    if (y !== lastY) { updateText(introProgress()); lastY = y; }
    requestAnimationFrame(tick);
  }

  window.addEventListener('resize', resize);
  resize();
  window.addEventListener('load', function () { computeMarkers(); lastY = -1; });
  // Les images et la carte font bouger la mise en page : on recalcule les repères.
  if (window.ResizeObserver) new ResizeObserver(function () { computeMarkers(); }).observe(document.body);
  current = target = frameAt(window.scrollY);
  updateText(introProgress());
  pump();
  requestAnimationFrame(tick);
})();
