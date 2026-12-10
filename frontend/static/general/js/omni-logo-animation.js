/* =====================================================================
   OMNI LOGO ANIMATION  –  ONE FILE, NO DEPENDENCIES, RUNS BY ITSELF
   =====================================================================

   WHAT IT DOES
   1. Finds the big circle on the right side of the hero section and
      puts our spinning logo inside it (slow spin, soft glow, tiny
      mouse-follow movement, speeds up when you hover the circle).
   2. Makes the browser TAB icon (favicon) spin too.

   HOW TO INSTALL  (takes about 1 minute)
   1. Copy this file into the project's static / js folder.
   2. Add this ONE line at the very bottom of the page, just before </body>:

        <script src="omni-logo-animation.js" defer></script>

      (If the project is Flask, put the file in the /static folder and use:
        <script src="{{ url_for('static', filename='omni-logo-animation.js') }}" defer></script> )

   3. Refresh the page. That's it. Nothing else to edit.

   IF THE LOGO DOES NOT APPEAR INSIDE THE CIRCLE
   Open the browser console (F12 -> Console). This script prints one line
   starting with "[omni-logo]" that says what it found. If it picked the
   wrong element, do ONE of these:
     a) Add  id="omni-logo"  to the circle's HTML element, or
     b) Put the circle's CSS selector in CONFIG.circleSelector below
        (example: '.hero-circle').

   HOW TO TURN THINGS OFF / TUNE THEM
   Change the values in CONFIG just below. Nothing else needs touching.

   WHAT WE DELIBERATELY DO NOT TOUCH
   - Your existing HTML, CSS and JS are never edited. We only ADD one
     element inside the circle (id="omni-logo-root") and one <style> tag.
   - To remove the animation completely: delete the <script> line above.
   ===================================================================== */

(function () {
  'use strict';

  // Safety: if the file gets included twice, only run once.
  if (window.__omniLogoLoaded) return;
  window.__omniLogoLoaded = true;

  /* ------------------------------------------------------------------
     SETTINGS  (safe to change)
     ------------------------------------------------------------------ */
  var CONFIG = {
    circleSelector: '',   // optional: CSS selector of the circle, e.g. '.hero-circle'. Empty = auto-detect.
    logoSize: 0.68,       // logo width as a fraction of the circle (0.68 = 68%)
    secondsPerTurn: 30,   // seconds for one full rotation (bigger = slower, calmer)
    introSpin: true,      // quick "spin-up" when the page loads, then slows to normal
    hoverBoost: 4,        // how many times faster it spins while the mouse is over the circle
    parallax: true,       // logo drifts a few pixels toward the mouse
    glow: true,           // soft orange glow that gently "breathes" behind the logo
    spinTabIcon: true,    // the browser-tab icon spins too (set false for a still tab icon)
    tabIconFps: 10,       // tab icon frames per second (lower = lighter on the browser)
    debug: true           // print the "[omni-logo] ..." message in the console
  };

  // Optional: a teammate can override settings WITHOUT editing this file by
  // adding this BEFORE the script tag:  <script>window.OMNI_LOGO_CONFIG = { spinTabIcon: false };</script>
  if (window.OMNI_LOGO_CONFIG) {
    for (var key in window.OMNI_LOGO_CONFIG) CONFIG[key] = window.OMNI_LOGO_CONFIG[key];
  }

  // Respect visitors who turned on "reduce motion" in their system settings.
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function log() {
    if (CONFIG.debug && window.console) console.info.apply(console, ['[omni-logo]'].concat([].slice.call(arguments)));
  }

  /* ------------------------------------------------------------------
     STEP 1 – FIND THE BIG CIRCLE
     Order of attempts:
       a) CONFIG.circleSelector     (if you set it)
       b) an element with id="omni-logo" or data-omni-logo
       c) auto-detect: a big, round, roughly-square element on the right
          side of the top of the page
       d) last resort: create our own circle inside the first big section
     ------------------------------------------------------------------ */
  function looksLikeBigCircle(el) {
    if (el.id === 'omni-logo-root' || (el.closest && el.closest('#omni-logo-root'))) return false;

    var r = el.getBoundingClientRect();
    var w = r.width, h = r.height;
    if (w < 140 || w > 700 || Math.abs(w - h) > 4) return false;      // must be big and square-ish
    if (r.left + w / 2 < window.innerWidth * 0.45) return false;      // must sit on the right half
    if (r.top + window.scrollY > 1200) return false;                  // must be near the top (hero area)

    var cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;

    // An <svg> drawing that contains a <circle> counts as a circle.
    if (typeof SVGElement !== 'undefined' && el instanceof SVGElement) {
      return el.tagName.toLowerCase() === 'svg' && !!el.querySelector('circle');
    }

    // A normal HTML element counts if its corners are fully rounded (border-radius: 50%).
    var br = cs.borderTopLeftRadius;
    var n = parseFloat(br);
    return br.indexOf('%') > -1 ? n >= 40 : n >= w / 2 - 2;
  }

  function findCircle() {
    var el = null;

    if (CONFIG.circleSelector) {
      el = document.querySelector(CONFIG.circleSelector);
      if (el) { log('using your selector:', CONFIG.circleSelector); return el; }
    }

    el = document.querySelector('#omni-logo, [data-omni-logo]');
    if (el) { log('using the element you marked with id/data-omni-logo'); return el; }

    var all = document.body.querySelectorAll('div, span, section, aside, figure, svg');
    for (var i = 0; i < all.length; i++) {
      if (looksLikeBigCircle(all[i])) { log('auto-detected the circle:', all[i]); return all[i]; }
    }
    return null;
  }

  // Last resort: build our own circle (same look as the page's thin ring) on the
  // right side of the first big section. Hidden on small phones.
  function createFallbackCircle() {
    var section = document.querySelector('.hero, [class*="hero"], main section, section, header + div');
    if (!section) return null;
    if (window.getComputedStyle(section).position === 'static') section.style.position = 'relative';

    var ring = document.createElement('div');
    ring.id = 'omni-logo';
    ring.style.cssText =
      'position:absolute;right:max(24px,6%);top:50%;transform:translateY(-50%);' +
      'width:clamp(200px,22vw,300px);aspect-ratio:1/1;border-radius:50%;' +
      'border:1px solid rgba(198,97,58,.28);';
    ring.className = 'omni-fallback-ring';
    section.appendChild(ring);
    log('could not find a circle, created our own inside:', section);
    return ring;
  }

  /* ------------------------------------------------------------------
     STEP 2 – ADD OUR STYLES (only affect elements that start with "omni-")
     ------------------------------------------------------------------ */
  function injectStyles() {
    var css =
      '#omni-logo-root{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
        'pointer-events:none;z-index:0;opacity:0;transform:scale(.85);' +
        'transition:opacity 1.2s ease,transform 1.4s cubic-bezier(.2,.8,.2,1);}' +
      '#omni-logo-root.omni-on{opacity:1;transform:scale(1);}' +
      '.omni-halo{position:absolute;width:80%;height:80%;border-radius:50%;' +
        'background:radial-gradient(circle,rgba(198,97,58,.16) 0%,rgba(198,97,58,0) 68%);' +
        'animation:omni-breathe 6s ease-in-out infinite;}' +
      '@keyframes omni-breathe{0%,100%{transform:scale(.92);opacity:.7}50%{transform:scale(1.07);opacity:1}}' +
      '.omni-logo{position:relative;display:block;object-fit:contain;will-change:transform;' +
        '-webkit-user-select:none;user-select:none;}' +
      '@media (prefers-reduced-motion:reduce){.omni-halo{animation:none}#omni-logo-root{transition:none}}' +
      '@media (max-width:640px){.omni-fallback-ring{display:none}}';
    var style = document.createElement('style');
    style.id = 'omni-logo-style';
    style.appendChild(document.createTextNode(css));
    document.head.appendChild(style);
  }

  /* ------------------------------------------------------------------
     STEP 3 – PUT THE LOGO INSIDE THE CIRCLE AND ANIMATE IT
     ------------------------------------------------------------------ */
  function mount(target) {
    var isSvg = typeof SVGElement !== 'undefined' && target instanceof SVGElement;
    var host = isSvg ? target.parentElement : target;     // we can't put a <div> inside an <svg>
    if (window.getComputedStyle(host).position === 'static') host.style.position = 'relative';

    var root = document.createElement('div');
    root.id = 'omni-logo-root';
    root.setAttribute('aria-hidden', 'true');             // decorative: screen readers skip it

    if (CONFIG.glow) {
      var halo = document.createElement('div');
      halo.className = 'omni-halo';
      root.appendChild(halo);
    }

    var img = document.createElement('img');
    img.className = 'omni-logo';
    img.alt = '';
    img.draggable = false;
    img.src = LOGO_SRC;
    img.style.width = img.style.height = (CONFIG.logoSize * 100) + '%';
    root.appendChild(img);

    host.insertBefore(root, host.firstChild);             // first child = sits BEHIND the page's own dots

    // For <svg> circles the overlay must be moved/resized to match the svg.
    function place() {
      if (!isSvg) return;
      var hr = host.getBoundingClientRect(), tr = target.getBoundingClientRect();
      root.style.inset = 'auto';
      root.style.left = (tr.left - hr.left) + 'px';
      root.style.top = (tr.top - hr.top) + 'px';
      root.style.width = tr.width + 'px';
      root.style.height = tr.height + 'px';
    }
    place();
    if (window.ResizeObserver) new ResizeObserver(place).observe(host);
    window.addEventListener('resize', place);

    // Fade in on the next frame so the transition plays.
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.add('omni-on'); }); });

    /* ---- the animation loop ---- */
    var baseSpeed = 360 / CONFIG.secondsPerTurn;          // degrees per second
    var targetSpeed = baseSpeed;
    var speed = (CONFIG.introSpin && !reduceMotion) ? 420 : baseSpeed;   // start fast, ease down
    var angle = 0, last = 0, onScreen = true;
    var mx = 0, my = 0, px = 0, py = 0;                   // mouse offset target / current

    if (reduceMotion) { return; }                         // visitors who asked for no motion get a still logo

    // Speed up while hovering the circle.
    target.addEventListener('mouseenter', function () { targetSpeed = baseSpeed * CONFIG.hoverBoost; });
    target.addEventListener('mouseleave', function () { targetSpeed = baseSpeed; });

    // Drift a few pixels toward the mouse.
    if (CONFIG.parallax) {
      document.addEventListener('mousemove', function (e) {
        var r = root.getBoundingClientRect();
        var dx = (e.clientX - (r.left + r.width / 2)) / window.innerWidth;
        var dy = (e.clientY - (r.top + r.height / 2)) / window.innerHeight;
        mx = Math.max(-1, Math.min(1, dx * 2)) * 8;       // max 8 pixels
        my = Math.max(-1, Math.min(1, dy * 2)) * 8;
      }, { passive: true });
    }

    // Stop working while the circle is scrolled out of view (saves battery).
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (entries) { onScreen = entries[0].isIntersecting; }).observe(root);
    }

    function frame(t) {
      requestAnimationFrame(frame);
      if (!last) last = t;
      var dt = Math.min((t - last) / 1000, 0.1);          // seconds since last frame
      last = t;
      if (!onScreen) return;

      speed += (targetSpeed - speed) * Math.min(1, dt * 1.8);   // smooth speed changes
      angle = (angle + speed * dt) % 360;
      px += (mx - px) * Math.min(1, dt * 5);
      py += (my - py) * Math.min(1, dt * 5);
      img.style.transform = 'translate(' + px.toFixed(2) + 'px,' + py.toFixed(2) + 'px) rotate(' + angle.toFixed(2) + 'deg)';
    }
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------
     STEP 4 – SPINNING BROWSER-TAB ICON (favicon)
     The logo repeats itself every 45 degrees, so we only need to draw
     one eighth of a turn and loop it – it looks like a perfect endless spin.
     ------------------------------------------------------------------ */
  function startTabIcon() {
    var SIZE = 64, FRAMES = 24;

    // Use the page's existing icon link, or create one.
    var links = document.querySelectorAll('link[rel~="icon"]');
    var link = links[0];
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/png';
    link.removeAttribute('sizes');
    // Browsers get confused by several icon links while one is animating, so drop the extras.
    for (var i = 1; i < links.length; i++) links[i].parentNode.removeChild(links[i]);

    var image = new Image();
    image.onload = function () {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      var ctx = canvas.getContext('2d');
      var frames = [];
      for (var f = 0; f < FRAMES; f++) {
        ctx.clearRect(0, 0, SIZE, SIZE);
        ctx.save();
        ctx.translate(SIZE / 2, SIZE / 2);
        ctx.rotate((f / FRAMES) * (Math.PI / 4));
        // 1.12 = draw the logo a little bigger so the thin lines stay readable at tiny size
        ctx.drawImage(image, -SIZE * 0.56, -SIZE * 0.56, SIZE * 1.12, SIZE * 1.12);
        ctx.restore();
        frames.push(canvas.toDataURL('image/png'));
      }
      link.href = frames[0];
      if (reduceMotion) return;

      var n = 0;
      setInterval(function () {
        if (document.hidden) return;                      // don't animate a tab nobody is looking at
        n = (n + 1) % FRAMES;
        link.href = frames[n];
      }, 1000 / CONFIG.tabIconFps);
    };
    image.src = LOGO_SRC;
  }

  /* ------------------------------------------------------------------
     START – wait until the page is ready, then try a few times
     (in case the page builds the circle with JavaScript a moment later)
     ------------------------------------------------------------------ */
  function start() {
    injectStyles();
    if (CONFIG.spinTabIcon) startTabIcon();

    var delays = [0, 300, 900, 2000];                     // milliseconds
    var done = false;
    function attempt(i) {
      if (done) return;
      var circle = findCircle();
      if (circle) { done = true; mount(circle); return; }
      if (i < delays.length - 1) { setTimeout(function () { attempt(i + 1); }, delays[i + 1]); return; }
      circle = createFallbackCircle();
      if (circle) { done = true; mount(circle); }
      else log('no place found to show the logo. See "IF THE LOGO DOES NOT APPEAR" at the top of this file.');
    }
    attempt(0);
  }

  /* ------------------------------------------------------------------
     THE LOGO ITSELF  (embedded image, so no extra file is needed)
     Do not edit the line below.
     ------------------------------------------------------------------ */
  var LOGO_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAYAAAAGACAYAAACkx7W/AACT4klEQVR42u2dd7hcVdXGfzNzU4AQEkILvfeONBFEKQoqWEBARbEgiIKKig0LNj5UUASxUVRAwEITFVERQUCkd+m9QyAhIW3K98da65l9DzNn7zP1nJu9nmeeJDf3zp1zztrrXetdrXTNB19LlChRokRZ9KQcb0GUKFGiRACIEiVKlCgRAKJEiRIlSgSAKFGiRIkSASBKlChRokQAiBIlSpQoEQCiRIkSJUoEgChRokSJEgEgSpQoUaJEAIgSJUqUKBEAokSJEiVKXmQk3oIoY0xKCeem5PxfI/Fnq59r9/2NNj8XJUoEgChRhmTsS46xr+sLoNaniNn9XREUokQAiBJlgGJGuKFGvuEYfdPpZYGVgBWBVfXfy+hrMWAiME7fpwYs1Nds4CXgWeB54FHgSeBx4Dn9nnrK56lHQIgSASBKlP4Y/VrCyx8PrAVsBmwJbKz/XhGY1MPfPwd4CngIuBu4BbgVuB+YlQCFSiJCiBIlAkCUKB0a/WrC6K8D7Ay8EXgNsCatixnaeeSllN/Z6nvLwBLA2vrazfn/pxQMrgCuAm4C5kcwiBIBIEqU7GIGt5Ew+lsAbwP2UE9/fOLnjAoqJV6VHn2uBq9OBI8A0/W1h37tfuBy4GIFhFmJs1aLQBAlAkCUKK0Nf41m8nZtYB99bdXC4NMHQ5/2+UqeKKPiRAkfBZ4ALgHOUTCoOlFBMm8RJcpwDl5cCRllyIa/kjCObwIO1j8Xc7636gBFKafXY1GLWy0Eki/4FXAuQhtFIIiSC4mNYFGGafgbatiXBA5FOPQ/AW9X4191DOSI/kwp5+dphCaNVdU/NwNOAG4DfghsSDOhXYnnMEoEgCiLipjhr6nh/ySSSP0JsKkaRePKRwqsoyX9/CXnmpbR670ZOEOBwQWCUlSPKBEAooxVXTOefxxwiBrCHyKVPGYIyz0whg3H6FadV43WlEu77686YNTo8trdiGc8cBBwPfALYF3n91SiqkSJABBlLMkITX58L+A64KdIzX63VIgZbzPYVg1kRnfEebX7He2+36WdSg5AdFrNY1FBwwHCjwA3AsdphFDj1TmEKFH6djCjROmng2Fe73rAscA79P9qdF7B49bVVxg9DgLgZaR79yHgYaQi5wlgJtLpOxvp6jWPewKwODBZX9OB5ZCGsrWQbuLlW3xWN+lbyhC1uDmQOtK0dhRwAHA08GvnfFajGkWJABCliLpllTufAb6GcP6dGv5GG+94IdKd+1/gBuB2NfzP0LsKm8nAasD6SE/Ctki+YpnEZ6lm9N5dIKgBqyDVQvsBn9XrcmcPRYnSU4lloFF6rlM0uf5NgJOBnRyvP6vhrzmevskTSG3934B/A/e2+dlkLqHdNNBSm7+nzfeZBmwO7KqvrRI/WyV7LsN+X0WjmKOBHznXUovqFSUCQJS8imukPo7w2kt0YAxdQ2jyLPBn4HzgX4zusnWjWbe2vlddt8kO43oLj3wT4C3AO4GtEwBWIhun7wLlJcAngEeI3cRRIgBEyakY5bMs8GNg3w68/laG/wqEE78YeKGFdz+sscxuU1qSp98OqfJ5F0ITdQIERguNIHTWIcBFCRCKEqUriZUGUXpp/F8H/EeNv1XkhBp/NzewADgTeC3wBqRm/gX9PzP8VpEzrEFrDecz2FmyKOQ/SGPbJjS5fKtAqgUa75Lj8S8PXAh8W/+vTiwXjRIBIMqwI0iaoxw+ggxCW1P/bU1QPnFn6VSB05Apn+8HrnV+hxn9vFIg9QQYVICngeORAXYfRDqBDQiqgddRoUk5fQnplJ7mRAdRokQAiDI03akh5Z2/oFnvH2KY3KqeEjI07TUKJLc7hrJB8XjvuhPRjADzgF8iuYGPAg84AFkLvNcGGnsAVwIbOEAbJUoEgCgD1Rsz9GcCX0h4vz5x6Z7/ALsA70GGpmWlSvIs1gPhUlu/QCqGvg3MpZk4DwE4o9o2RBLhO0cQiBIBIMowjP+SwB+B9yG1+CGUj3nzFaQh6wgkb3D5GDP87a7bIoKZSInnNkhlUyVDNGB5gWWBS5Fx2REEokQAiDIw4z8N+CsysnkhMtIghBYxT/hipUNOopnQHIuGPy0iGAHuQEpHP4TsIHZHY6eJ5QUmAL9D8gsRBKJEAIjSN6kkjP/2anRCjL91yM4BPgbsjWzPcufiLErSYHTX8BkKiJc596QecHbt+04HDosgECUCQJR+6UkNmKq0w1aBxqbhfN8tSFnnTxmd1FyUxap7RpCZRW9CqCH3nqeJO6Tux0iCORSUo0SJABAlSEfqSEfvX5BKnVDjbzP9f4Vw/bcxejJolNERUhlJDu8BPEkYJeSO3vgZcCDNnEyUKBEAonQsltQdD1yADEELMf51xzs9EumKnUM4x72oRwN/BXZAKqRCJoKWHKD+FbJRLdJBUSIAROnK+JtROQvYLdCoWG3/LDVEPyBblUuMBuR+PYx0QZ+TAQRMzgF2jCAQJQJAlE7FKnN+hIx2CKEVrMTzaWRC5sXEAWadiIHoPKQ/4geB99ESwxOR0RHrOYASJUoEgChBYh7np4DDCSv1NOP/ENKgdD1xoUk34pbNHgl8nWYllg8EasDSCsDTaC6tiRIlAkAUr+dfBd6qnmfIzBkz/veo8b8nGv+eiJV5jgDHAJ8jrHPYnuG6CB0E2TaWRVlUDvuHt1gl3oViizunvsyrZ9eXEoe/5HEI6sA6SLnnhABHwYz/fQjt8xhxeUk/gGAEWX4zD9idJk2U9iwX6rOcinQcWwVWNzoUokdRIgBE6bGRtzLBinNISXiCDc8raSAqzvuaMVkcaUhaFf/YYTP+j6nxfyQa/76JRQJX6b/fSLN81BcJbK/P5iakoqvUhQ759CgCRIEkVgjk16N3d8H6eN/FkMXiS6jXPuK8V009wfnAK8hC9Pm0r8U/GZlj76sgMXB4HqlbfzAa/76L0XHHINz+4QHPyfIGpwA3IpNWW+ncRNUf06FxifetIcPs5iIlvXM8emS/u0T6as0oEQCi0Wf0eOXkKIDFkaXkqwBrIdMgpwPLIRunlkAWly+uB7fUwnAsUAB4GSnRfFqN92PAowhvvwlSs+/j/Rv6O+YjKxDvJHL+g6KC7Nkcoc9/P9K3rpkBXgz4DfBVYA1gddWh5VWHJjkAMK5NZNFQCmqOOhIvqh49jYy4fgAZ8fEo8FwLZ8CihGFtcYuSVI64EnJo4h6GeuLr6yLjFrYGNkbK+VZkMEn7RkD4blUl+wG/VVphQXykAxOjXMYD/1Q98a3eDHmuvZKZwOPIsLsbkYqw24AZLRzQGB3ECGCR8/QbCcM/Hen83AUZmbBBm8OcBIt2SblS4uDT4t9JD6yc+DONhqggZYm/1a8tiAd6oA6DbUZbiOwdvhkp+0wz8u2omBAdaqVLrfTI9HspfW2kTgIaEdyE7DG4DJkNVU3YojgiJEYAY/rwugq/KlLN8Q41+pNbGNoGrSswhk1DgFBGtwB/RzZU3Re9u77pTbLscwUksbsLslNgE4TDz4skk8blFo7FncjIi4uAaxi9UKgU9SYCwFg5wO4IhEnA29QreiOyVCVp8MsUr2Z7oYb6f0UGxt0YvbueG/0NkXEcu6vxn1qw63KdgZEWYPB7ZLfBnc7XQxrfokQAyOUhxjF46yBLzt+LJOBco+8CRZHEPZiVFgf6UvXurnXAwDpb42iIV9Mz5YROmNHfS1+vYXQ3di3Fuy6K/lglmen+AnUgTkX6FuqOAxF1JgJA4Tz+bZAFKO9GKnSKbvRDvLtK4rruRObS/B6hjFzvLmTxyVg3/MkJqasAe6rO7Jgw+lVeXcM/FsSdhGpyI1K6eg5SehojgggAuffgzLhvD3wGKZEsOYe3196am4BrlaBLfsaktzlI764OXI2UIv4BSQq6n2dROthJR2EEoQTfi0xQnTwEo1/PqEOt/uyVI+Hq6D3IQMIzEkAQ+00iAORCXGXcBPgCMsHRDdW7PbyNhLdcJC+wlXf3LLJQ/nQkAcgiEuono56VgAOADyDlvhQ0SqwndLMXRQtuRGlA8D3glzQr0Rb1CDICwJC9OFPUpYHPI52ZizmK2ekYXpdSSYsa5gEvII05LwAvIc1ZCxldRWSdnVOQpp+VkYS0rza8kQCwbkGs7hhCk38Bv9CoYJ4DBGMlaZyMDkEW63wI2Ed1h8Tz7tbou41WoaXe96v+PK86NF+jD9OREaTvYJLq0FJIInpKynv2Ik+RBILrkWa2Sx1diQ2IEQAGKq7SvRf4FtJZCf6GHJ+xLbX4+Vl6QO8E/gfcTbPb8nk1nKHGcklkHMBqZB8T3KvEY8O5TyXHwztNPbzn2njMRTb8JSSZexhSyePe025puTSD7wN5ew77KAiHyngFgWU0klkDSVqvj/SxrNLimrqhs5JA8FvgS0j3sTknMRqIAND3Q22Kti5wPDI22ZS7klGxW3GeIOMabgSuQIZ/3YW024d8tlIK/bBAD823PUBlFMzTSI3/1goYlR4e6CTdYe/9jILAz5DdAkUDgqThH680zyeQSh73uju9b41ElJl8j0cU5F9QeikNBEwP7ga2cD63+zONNpFcO1lMAWFLJJH9OgWHpO504kjUnQj8JY0GTorRQASAfovL9R8KHKvhbyceXNKbAXgCqaP/M1I6+WSbz1CidfI3ZFPU8hpBTHaMVZpR2Avh6ifqgd4KeD2wkwJgK0PeqVFL3pOXkf22JwH3Otef52SxqyMTNTr8FE1+v9Vzz+ostPLyn0ByKVcie4TvpJkw/RNSVZQG+PZ/hyPDAEOSrKU2jkcr6q4CbIYkuvcEXktz1HinYOhez9/0s99DrBSKANBHymcFPSDv6pDuSYLFiwiXeR4y02VW4oBV6E03rR3o45HtUmkTJO2a/qC0QKs5P+PUqO0IvAkZY7FUj8DAHXgGMsDudKQS5D7neeQpWewanQlIz8enlQrpluZplURvICW1f1Gn4WYFzOQzqiHDA2/Vz9UuQrQo9Bn9zLPoblhbcqJt0itfF3gL0hC5bSIqyBJFu7oyU3X7dEf3IiUUAaBn4fwuCEe9WgeKmvRwbgLORHjMJxOGhB57MOb9r6JU0mIphsAO/SvIHJfHnIjDnWOU9A6na5i/t96nFXoQ6ieBYDaSLD4BGTQGwy8HTDb87Q98Edi0S8NvoO/qTBVJgP4JuESNeqvo0M0H2P35P6RIISQK+DoybrqXdEopcZZc3d4O+DDS9zC5QyBwr+sMpdteIZaLRgDo8nDbwf4M8F2a83xCKyvqCUPxT+CHSqs0+mj0W3n/PwM+6vn89n9mBNodIPdAJ0P+KUiS8z3I6ILFU4xaJ0DwvEYDJyEc8DCAINnAtQeSW3ldl4a/FUVkYxLORyZqJiPTtAjRntMkfZ+VaCbx24H/ywhf/xT9S6y2GnexGnCwvpbrgBpy9eQGpd/uJeYFIgB0YTTHAz9BSvaSxjzEg7OD/C+kUujvicPbbxrDPPa11XiMD6ABHlMDMDcDDdBulMEa6tkdgHDA3UQFSSB4BDhOo4JqC298EIZ/C+AryEC/Tg1/q0KAGerl/wrh9ZOjNLKUyJouf1DpkbQowByAHyqFNQhgTTbFLY90zx8GLNvCw/eJXcPzwIEIxRpBIAJAZuO/rHpeO2UMSV1lvU0N/+9aUEqDvJafAocQxv1/APh1F4cmOfLaDvlOaoTe7oT6nRpMFwhu1Ht8oXPN/YimKgkj9UU1VOPpLLmbvA4QLv80JP/ydMJZ6LQvwo3WblB6Ki0KAOkr2QBJLg+qvDIJrisqCB2O5C+yOGA1Rw8+BvycmBxurdRxJ/CrQuqaesyXIWV7C2m9ZatdCF1RauJoDWdvS3hug1JAM8Kr6QEYSQmn7cDchGya6vbQu2OAzXA+rEb6HKQ8cXVkrWHJMW7lQEPhAsxKCPf+GqSU8SnHYDd6aJjMWB8KnK30VsW5d+UM98b9mYV6Xz6NdJH/F8l3VBJRTaNLXagpqOyfcq/NE5+ov+8y514PQiwSsqTu35CBgtMVkEoOLeS7Xnuvt+mf/6TzxswYASwixr+qVMWf1QMJ5ftdr/88PcgPt/AchxHJnKDGJcT73xOpLOn1Z25FES0B7Kse2jZtqLNQo2GHfj5wIpL0fLEHtJAbBb0eyQNt41ANnVasoJ/vTKWw7hgANWj34joFy3a0iv3eWcgmumcZTpNVMiLYBxkFsTrhuQH3np+IlOSWiesoX6UU0fiLor0G4elXxL8XN2k8n0PK//ZX4z/CaG5z0IenrjTWQR56wj7/v9X494OisoNoB3dEaYZfIlUgeyHljG7pay2DDttnngAcpVTHu2ldQhn6niXVieWRqZT/VONvxnmEbMlJ82yfRhLsmwOfVONfdsCk2ifjZF7xNwN0p4aU9R6aQhf1Wxo0czsVhI7dBjjLuVchvQoGIp9ECiE6KUSIALAIGP+t1AgtQ1jSyfVW/4x0y57phO79Osih3n8D4dynOgao3SEB+Ebi3/0M86sJY/9H4M3AG/TvLmVWy3jNVWBNjcTOR3YxVAnLNZiRNsrlYKXFPuZ89lCvv5G4zseQSqFNkSqrRx1dqdP/ggAzpn9E8iZpUZ55yYcgo0NqQzSY9YSTdaC+ZvLqUdppz7SKVMGdRm8GNEYAGANiCrSper9LBxp/t2rjGKSp5REnfB9mA4p5RosFeHB2EK5C+NZBJqhdL98M4RUaDezsRCOVDPfUNeA1pDrnBqXASk40UPIAyKZ6P37uRINZktWux/8sMq5gM6R7/LlEdFgfsG40AqIAA6XpStN12r3cS3HnZJ2FdBPf7Jy5EEdvIVLRdzKdz+yKADCGrr2GcIp/VrokRCnMaL6MdAR/ndY7f4cJag1kF8EapCdXzRD+34C8/7R7WneA4F9IPmIPZIdAhdZNRGnP1oBjMpIHuUKjvGrCoJUcIzJRn+d/gF2d31fJcB32DGYhZaqbq8F90TH8w4oOTXcvVmD0AX5DqZO8NFS5nP5dSGXZ2YRvmRunIPBxZB5Wlp6esekBL6JVQBbiTkU4/7UCjb8pzINqoP5JPmfYNxC+c+WUCMCMwc1Il2gepim6lVQlZPTD6ciMlw0QPj60EsR9zjUFw4P0vW1N5TgHfN6A8Mz7OV8PpXvcBTg1pRkORMp/ZzO6YSsPDkJdAendKfph924FpBfhQXpXWdULWqiCJP3Pp9mpb/pTCoj6X6/34FonaowRwCIg7vCqc5GRB9UMxv8G9Tws/MxTg4kd7m2R5KrPey0h1RH1nOmCGxHYc9oa+KxSKlkSxa6HP149/H8jCcWFSJfsd4HLlaapZvD63X0JFaR5azuEa34wBx5/GpVyMTIYMG1mjn39Yzk8xy4l9C0F9xJhM4AMBE5EpvkuspHAoggA5qX9EBlZsDDg4ZuC/FOpgScIS0ANSw72ePRm8B9Wr3dY1Uohh9yM8VxkmN1WGt1AtgXzLse/tYLAD5D8x+ccDz20usc1QPcg1V9vUwchD4UAaaBlo8FPppkXSLtnewCrZoi8hkEJ/QrJH70SAAJuL8lvkM736qJoDxe1CzaP/SCkw9BogBDjfymS7J1JPodMmRGfhvD/pHixlsQ+lebQrDzXRbtJ1ceR5PaOSk2ElgS60UBdn/unEI4+S5LXrUqZDXxNQek8Rpek1gtwP60pr93zt/u6OPC+HNsMO8eXINTsywEgYP+/JELVTXKuOQLAGPX8q3rgTyEb5/9XZITBXAZbKZP1+tDPmVb6aR7gy8jkxKJsUkqWVV6N8LiHIN2/WWbklJ33y9J45taln6+RxDeQnoasM3ryEAXMUBCA9JJQkOFqI+R3uqZF8v9SWmdOgG6bTdgQmfnVzRrXCAA5FjOEi2nIt1gA2ltoeZV61PPJ94xx8+rfH+j9XYyMoi7a3PTknuKfI5unTiNbNZZFA6Fev9FDjyKJ4nchHPowG/66vY/ofUszfKYfGwLbk4+SUF8kcCXSOWz0YCOAFXifMgNVFiEQWFQAwCib7yPVJL6HbNHBnepRh/CKw36OdWQf62s9h9Se+c8LHu6627GeBj6CcNVmlBs9/D0GLD9Vuue3CbAp4lgBA9FbkBLZNBAzvX9fAa7LZnddilRihczgsu/5ETIHLG9FEREAekD97I6MmPVl/M0behpJ6s1wFCTvz9EXppti36aRDRR/YYZLC12qtMwPaL3PthMvuYzsJt4TqYZ5vmB0T4je/CzgDKHO0BSG2xmcBQTOReZy+XJ2lghfUh2jBotILmCsA4A92EkI7++ba2Lh4kIN8R8i37wnjuc2DunaTHuuZgxPz3ko3yktVNFo7UhkWuccOh/8Zcb9AmSF4V8KTPekRQHotT2V4ujYNS+nQFgqgO5YTuA4ZOaUr2TbHMU3IEUGi0SncHkRuD4bgLVWQGhnD/0TyJLtIiySsITmtmqo2l2jW055fsLIjSXAryPrLz9C+gKckPcCGQuxdyLaGCviFgT80aMTBqT7UJxpmnaeP4bMdPI5cwaAxyJjxsc8FTSWL87Cvq2RGfe+Gmajhk7XMHAcxdgiZAZpX88BNh70cmQwWd5prax6bHz8m5Aa//0Ir+lPu69rIb0SJ9JcTDIWm4bO8dgEK7fdVSOBWgHshwHVPKRPY1YiEm7HGExBek7GPBU0lgHAHt4PnesspRhHmy9yOPlu8koqbFUN01sDnql11ZbGkGK7fPxXkTyANS2VenB/jV46Aikx3MhxFsbCPbT7dA0yeqPsoYGWRCa3FsV+2Nm+TyN7Xz7A/n8/pYPGNBU0VgHAjMK7kaqYtIfo8v4fQDhkChLi2vPbBhmB7KN/XkT43izz9vMsFtKvgDQBHcPouTwhxsH3nN2Z8tsis2MOcByE8hg5LwuQfAeeyLCB5MeKckbc6P5MpGEvNK93As0muTEZCYxFADCvbSLC/fsenhmLbyFt/HlP+raiKfbyHFyrh/4L6Z2fRXrGZpR3UqP8FsKXzSd7CUKosBHHA/4Nsp2qxNhoHjJd+B3+EuKS3vNp5L8aKHkGyhoFPON57hYFbI6Uko7ZBrGxCADm/R+ELANJS+RYZHAb8B3yOeLBp9S2yjHteRrl8/sxQP+4g+A+DfyD5prAEG6+7gDIdUhZZ2jzmPu7P4vkU9bI8LvzTgPdBNyeYhyNBpoCvNG5J0UBuZI+78/i33VsjuRXkVEY9bEYBYw1AHBnl3w+MHSrq1dQLVhYawq8IdIA1vDQP8+rwSoy/WNe+FLIUpATHMAPMURVx9h/DZncuRMy/3+EsNp+N/p4vUYfezrvXVQjYffxT55ospGIOosUSZrDdBaSz/FtRasrwH9orEYBYw0AzEM7UL3CEO//XKQpqmjevxmbXUmfT2Rfv5zmILsi0j9WkrsZUuXzXsJ5eJv7M4JM7twZmeFTBu5WQ34co4e5hYLR8mo0v0Izp1BEQ2E68UfCOsl3VkerSDSQK59G8n5p01Dt/z5T8GtdJADAvP8JSCNQmvdv//cK8GWPEuRVzNjs5lx/u/tCgekft8Rzf2TOy8aEV+K4k0TPQ+bZXO14/GUkAfoFZJREllHfbgXSN4ALaa4VLRolZPfpBqRiph0NZJ7xykjxQdHsiD2bm2nOj6p7ooDVkcT/WGqeHHMAYJTIXqQ3RJkSlJF6/4cp3kA0O5zTlMbAQ//M0pC3UbDrdA3ssUit+uQMBtZmPs1FaL79kUoo18DXHYC4VO/nXwnf4uUC1N4KLltRzFLRinrFf/XQQPb1XTzOR56dpxJS+PEy6fkAcw6PKCBLsEgBgD3Awz3evBnFl5BduEX0/s0LeSPpo5/toF6LbNIqEtAZxbIcsrP5CxkolkbC03sd8GPa7w5oOGDxOFLn/jXnjIRSQlUkH3MlMjjNOofLBTtDl3jsg+nabo5DVTQAKGu09zPSx3sYOGyq521MRQFjBQDMU9wUqfsn5SGZsfwlUg5WNO/flV1Jb8u3r/+tQM+75BjTbZEGpT0IT7K6VT6nqvF3xwA0PPSAefTfUCB4MgMlZLTS4kjN+bFk60vIg2EE+C9SLtzOMzY92gwZu9EooC1xG0VnkZ4bM8fjI4wxGSsAYEbhIE+Y5s7D+VFBvf+SQy/s5PEwTan/7gnp86SPdn0fRMYUr5WR8ikjuZ2D9fUK2Tq73dn/lyE5gysDAcT1GGsatVxEcfICZshfQiqj2umMecwTgR0KakvcKOAsTxRgkeMewHTGUDJ4LACAGYzFkUFVaddlD+58ZNJnEb1/U7z1kFxHu+s1T/h+ZK8BOQc7l+//PjKTaWKg9+xW+dyJrIs8lWzrIluBSQVZALOLfqbQ93NLRfdC8gKbUozl46ZLf/XojH19pwLbDosCfoQUAlRSnqc1Ab7dwzBEABjSNbxew9G05K99/aQCI7hdw+tIb2AyYPuXY3jyCgDmXS+NlCF+xvG2fTpad97jLIQCDKV8fGKUUA1ZHH8AzVLaUErIzQvs7QBLXvXP7uflnqjFnssO5HdNamgUcA/SUBgC7vsXJJpepCggkGmYaVUbdpivQzjOos51bziAFxIp/CPn12NGchOkH+OtGYykO5HyC0j/xyx6O8zPBZhz1eDdQfiocLd57UKkC7WW4/NnkeP/1DCm0UAgjYhrUcw8gF1HCdn2RorOGZ26PWNoa1jRL8CM+CRkDHAaH26G84yCK6v1OoSUf84nncsd9rWYoX6HesgbZqBJDCSeRpK1x3VJ+WShmF6nYGBJX1+UUXGck+8h5cf2s3mkEiyPdo0HACxC2LbA9sSixL/iLwm3xUtvp1jVXWMWANwwdEXSp2GOaPh+YYFDOPNO1kZGHqeNfwDpcn2U8IFng3xuZkA+jeRkphCWKHWN8TVK+VzWI8onFHRmKh30lcS1hHiaVSQ5/RdgGfKdHL7S4xU3nPNXVDHbMB9plkyzDXYf9qR4PTVjNgIAqUf20T8gvOYzFHcZij2vrTzXYF+/IYdeZtnxmn+EzPMJLZV0F8H/CknOPtSGjikFvsrOq933JHXJopdvIaORXw6kndwS110QymsD8pccNv25DmkM842F2I7i5gFcIPudhx2wr78GGUFe+AFxRQcA44Df4AnJ7CH9gbGxDGW7hOK2u96rc0gt1NXbvwhp2gttlmo4hvoLSMlvFVn72EgYcfv+kFfdebX7HloARgmpUjofmYvzP8IT7W5y+N/A7uSrc9iqYx7QVxoNBFKRtiLFnZtvhvxmwpfi7OTodASAIX32BrAaMhumXahqfPgrwD8LHrqZh7WlJzQ3Q3tDDuiukuP51pDpilcAb8tg9MyoPqh0w3EOJbNA39c14vZ7xyPlwUshYzOWU89tuhqsFZHdr/b3FYBlkWqkJfXnywlAqevvqyKrBkGqjjZAmr9qZNsvsDTS6XxoAgyHaUgbjkd/swcA6sBiSJlrUW2K2YiFyDiQtDNj+rULY0CKPMPcUHp7Pajttn4ZtXAD0tWZNz48iyFtILzx+imHzfIgD9Ks4mj04bOUWvydFsay4Rjr7dRjnt4B7bEA+DUymGtnNeyT1fhM1tckJEE+TnVigvMaRzNJXHLuZylx7+oOsLyify5Q47AAaSKcpbTPXAWB2ciojb8pPbABYVUiFef7fqLg+PkWep52j2nxZ6+eMUie5QCP91zW6/5zgaNru3d/Qeb++GggK3+tUsyG0sIDgMmOHuW3r//dOXTVAl6neWQbqEfbLty2A3krTf62lvHQt+K/k0Y9VOGXUAO8O9KctQTZE5/mzX99DEbXbufwUUiC/0jgOQWgesbf2e65ZQUJ+74bPFSH/a5tcxBtdksDgeQ9Zmhk1uqMuYUYqyE5qAgAQ6RDtvYcOPv6v/vkDQ8yAgBZU0eAEb2hhVFPM+71DEZiSQWhpZRWcemVqUqrLKPft4x660snIrJOI6Ca5/6Qcmg79Qpb3ZNGm8/Q6bUZUL8TKWt9QV8vq0F6Sv98Dil9fdH5c6a+6oG/K5kraQUU9l736OeY5jGIm2g0NregBtForxeBW5DBb6101S3F3twBgEgBDYkOWTvlkNtDnaEecZE9lEbC0/J5nrfq8y0zOqmVdjDHq1FfRg/8yggnvjpN7nw5NeZT9RCUMn7+cpfPfWTAejZIMRBYXF+rBPzMfGR2zwyloZ7QPx9VgHhMDfhzChILAyJCN9E9Cxkn0g4A7HmuqHpyd4E9Yjsn19Cc/Jmmy1sCF0QAGB4dsk4AHVJRpZxR5FCNZo5jsxRDaoA3RyOeJNU1RQ+yJUHXUsO+mhr26fo9UzKGzklKqF3UESUMBHz8vluRNAHZSrY8Qg+2kxkKAE8qQDykAPGg/vm4er+zePVqzOvV8WiX1zDd3FDPWlEn7No9/q/HWTFd3qzgTmWhIwBoVv+0o0Psgd7mHK5qAa/VjMIqCno+73QO8B6lYlZCmsamq5FYCkmIhhyGehvDU2rhAUbp7TPPGlk12gCxefJL62sNTyTxlEYRj2gUcZ9j4HwNYVsj5b0WyRSRBjJ7MQ8p802jvdajWdJbSOey6Eng9QO/7/aCHXx7uVUpqKc+IcUTM8VcjuZskxCvvZWn3imfHWU4zlApA0jAq/sb3Ehi85ToJO0zrK+6Wm2hQ1mLB4YJAE8g1Nk6HgBYRe/XExEAhvOg1vIofyURATRyeHjNS2u08ZrGA2vq4fpgRsqo0cZzH2teeyPga40Ong0p+lUkSqsTkGhkcARMn7YHPgTcpZHDCy0i7rKj73nryTEKtYo09q1D+2R/A0l6r+IAQKSABiTWjr+K52Ha4veHHC8kjwbfDbFXRyoqtkJqq9dXCmckI+1SRO+9keKxtqNISkM00PWAz5n2Z9FAwvezyyGL1lHjf586X9cjRQn/Q6qa6omfdYflDdtJs/zF3UizYtqWsIqezf9EABisojaQpp8VUwyiAcBTwPNDVqh2Bn9xJHG3DTLUbEv19iemgN5Y8N7dck6Xp+7GCM2n2bBV1T/nI1zufJrdu63ApZQAzhF9WSex20g2Tp9PpctnUU8Af2WMPFejJ6fpazvgo/r/T2l0cJ2+blaqpdrivAybMrov0FlZu8gPrMgAMI30apWGo3QLGBxH53r5tcRBH48krnfS11bqQbSjb1zqppKTA96th20GopXuzUUSkXPUU3yWZo37C0gly2yate+z1bi/4rwMBGoOEHT63Mtq8Mc5oDBBnY/FlQKwURNTkb6HSUhl1TT9uyVfF9d/L8no8lz3mVd68GxKQz6blQQYNBxgna4vG6MwB9mt8G9kTMt/kXLVeotIdlDRgf2OhwOj7ZUjAAxHlnY85TSlf8J5kLU+Kr67z9b18ldF5sfvhnCk67X4+arzGYdl7Bsp1Euv5tPY+IcZwIl6yF7UCO0lNegvqSGv9eEZdeLNztdXt797ogKAja1YVimT5ZEu6d1pDjcsdXl99RY0Cz2IsjoFA1qAQgnpCt9WX59RXbgBGalxhUYI1QGDges41p3ovV0ieKUWzlEEgD4rFupxuR5luwf5fB8V3ry4aoLS2AxZUPNmpDRuiRaG0I0UBvEcWk24dA9qaOnhUxrJtGsM8hn//yG7m+8MvL/tPlerLt1GALh1CxqlgL+7n8WM1Vx9PdfiPY8HvousnUzT6bSo6mEFlEktoot2P9Nq2mk/ASIJCi4glPVM76YvVFeuQNaE/hvpUeg3GNh7vaCOyCTP90+LADAcmRp445/uo9F359hvjawzfAuvLqNz99v22+C3OtjlAAM/z6FZnlFD/zRSD/600jGPq+d6Js3RDiEHyvo0/gK8T3/HONIbnvJQIdII/FoWIGnljdeROUD3AKeQPtyw3fP+AzIldVWaXdvTlaJYTv+clgAJ3/vWW4BDL4EhDRBGkAKI9ZFJqU8pGFyIzPWa0WcwmKm/Y5InAliSZsl24UpBixwBLB14IJ/rIcXTSByMrZH1cG9DKndaefnlAVM67Q72yxoNPU6zzvlh/fMpNfozEF62nWwE/BbpRwjx/hvOYT4Z+KQDmAtZdKThARAbcXEaknw8l/CJqZYwtejhqJTvHafnZhrNJsE19Hm6zYJTA6OIfkcIdScamo5MJT1AdfXvqotXJCKDkRYUWCcyT8+MTybrfV0QI4DByqTA73ulxxTPGsgO230QTj9p9Mv0dmZNg/Adxg312B9Qb/I+pATWjP6MQEV1D/+IHoY364FbMpCiqDv34kjgB8771oiSfG5m7K9EckbnI1RiKAjUFARWRpbl1BldTVNX0H1GX3e1eJ8KUlixgoLD2khZ8kYKEmsiie9e6myoHroR4fLAe/X1uEaW5+q9S+bTskYFDceTXxDgiFqVWASAAcvEwEhhXoeKZ1P/bOHFm4AD1RAu3sLo94LaSfL0yS1XPmP7qB7WVwKuLbk5y/27eVBm/PcFzlJqIsT4G30xT43ReTRn3zeI0k7M2D+I7Dw4j9HbwtLExpwcoCC9n+qBOw683UTYhkPV2RTSO5Fdy658Ezg64PO47+1WtHVTSNCqwqikgHewvu4Aztb79lDCznUymmJhAMtQocAlvEWuKQ+96QsCqSJTMPOaaur9fBVpZrkAGdW7OE3+35Sr0/toilxtQRnZ+76sBqERQDE86Bx6K1usJIy+u9GqSvttWjbj5BD1/McFGn9bnP6MGq/zGMzC9rEEAhWkGmoP4BcZ7p89s7cim62mMTqX0GqrmasDpRY6aP0Q0Oyo980EeozmKsmKo4clR9+70Qf3rFr01EBKrI9FRr/8Tp21svP/Wc9qPdCGFtaOFjkCyFJ94nsfC6HNU9oOSTy9U70pGF2t0M19c0PZCqObu4zCuQ24FimDux2Zsvg3/BVP9zuHuNrl4aoipXnfd4xDiPEfUXrhHcC9tF7YHsUfQZlx+yiSo/kq/qFsLgjsCFyuYPAYYYuB2lVTGYA84nEcLdl/KfBx1duNkY727TQ6XTLx8/WEfpU60NeRxHstgVC0+yDrOk9TimiGcz0hRQZZ9itEACgYUCQNfxnYSz3eN7eheLqhderO+7ge2f1Iq/xV+nqgBW31pgTV004e6NLLLjke07eALxNem27G/yoFzuej8e9K6g4Yf03v548C9cDu+6YKAnuonnX6PMwQPoEUCSxBemXMBkqf3Kqvs/Xr05EKuR2RlYqbIjmHZENcp4bV7bq3+7elvr6sQHAqQpVmAYKQ8x0BYAihcqdUUcUx/OMR3vQImsvWXYM90qFSuOVsrjI/A1ytHv01yMyRhS0+nx3+BUpFhYDc3YF0V7v3sLzHiXo/qs5nCTH+f0DyJHMp7urNPIlbQnsSUo77ayT/5SsTNWO/NtJlu6dGk92A8rP6GdbyAMCKCGVYc/S+ppHMU0jSFiSZuxXwen1txujcXj3hOGWNYt3IfUXgK6rXv0LKbe/xAEHI76xT4KKGIgPA3MDvm5hQCntg45AqgiNplnCasnSS2ElSOxXHON6KJNT+AdyI8LutDH6dV689tD0APs+n4YTonU6+rAOnI1NHQ4y/a6B+AhzmfJ5Y6dNbZ2cE4bWfQWrhpwaCQA1JlF6O9Kj8twMQMOpzIVI6vBbpw++WQ7bKPUX7npSaXsuf9YW+704a8b4OqUQqdwkG5YSuLqUgcDDwS+CHCFWJYx+y2MdakXW9yEngOQFKC1Ki5ZYfNpCqlv8AZ6jxrznKldXwW1Kr5Bj+uWrsj9D3fw3wJf3aS05k4R6GKq+ukjFlXDmFzjJPbDbNprdGBzpQ0lD9g3rQRwKMv1UKfUuNv1t6F6U/IHAlsq7wkcAoy6LdZdQJ2YGwqqJ2evJQio6Zvtg8pKTONhg9lM/OjOnaA3om90fyB3sAP0aKG9wzUyd7EtlyBZY0Xgz4GJIjOBEpc3UbNm1HQtq5M0d0QVGVqogA4LZqE0BPTFaFWYC0mP8LqWrZ0jH8WSc7upUHppgL1MAfhiS7dtWw/X+ON5GshEgriyw5oLRSgCI+y+juyNDnbxHPb5EtYgvxbwxrOD/3GQ2tRyg4H1ogELhFPeWbA71582yXUvrlDR2CAA5tkuYRowbVZ2OSgFB2zsksJJn8CSSRvDuy5Ogxx1FzS7U7AYIaks84Qu/l15GchC19nxzwfi/SnBVVON0vcgQwIxAAJiLt5BeqB7RTF4bfPI+S47XciiSYNlWj/xP1kkqMLjvrtPRtSWT8gg8AHlPjXQ78HeZJjUO4+3cFGv+68/MHAycQyzwHDQIVJJG5qzo0ISBgz3tJ4BKNIrKAQHJKpq8UdNUOrs0tEXWjg7lIzuxj6lztozo7i9HloFl00N1DUFVK7WsaERykEcISAefu5SLb0iJHAC97FNGonI8hVTZ7OwY8i+FvJELDinrbP1cw2QL4jnpGbpjaYHS/QFax61qGsLHXj2R4pvb5Jigw7pXB+FuV0AFIRcUIo+fsR+m/mA7PUJrkzxlBYHFkwNpuHUQCjwXq2Zo9OOcWHbj06stq/PfRyOBTer7doYZZzl2SGlpDaairaE4bSHMyXwp0RCMA9CECSJvzX3IUcRLNioRKBgWsJhTrOvV6N0LKRa9idINJvUuj3+rzr0BzcFqakj2akfYZh4wb2CPQ+Nv9m6OAcS6xzHPYIFBW73hvZEBfVhC4KAMdZGfsSf2dvnO3Sg9pEQMDNzIoKxidiCxU2gmpkJrlnMcs9JABgSWbNyJ92oA7NjoCwBAigBmEDWtyK3uyGn47UL/TcHs79XqfdzySrB5HVgBYMUG9tJMHAt/T7sXvkNLAaqDxdz3OS6Pxz4XUHUP3foR+zAICi2kksHMACLjj1V8I+GwrB+ptp2BQZ3QT2FXAB5Cii68iNGyysz/UJpYzfO5ni6xARY4AZjuK2PBcYymDYplSzdIDtRXwbiTBC6OTT4PgvVf1XKM9wyc83+duFvu9evEhnl/Nob1204MWjX++QMD08jCaOZlqwLmwrtk/qgedpg8Wgc51vN56iuOyDEIxZtkZ0QkYVJ3rt9zIN5Gc3IeRsmuL/LNMCQ21jY8WWXmKGgEYD/18D8LMJNXzAvB/qkCHIWMZ3Lr+QSc71wq4F3VkKiKkL1GvA+coZZDF+D+KJA1visY/t2fCiho+gyyXCUnMm+5MQhLD23n0wm1m9EWuy5Geu+q1uB39I+ogno6MbH8nslCm3AE15LOdT/TABkUAyChmjO/p8ua7Hv9LyEKNzYEv0qyzTs4JGuShdimgNC9qVko0VHIO+plI8mxhBuP/IMIT3xmNfyFAYAT4PNJ3kgUElkSSyVulgIDpYEgvwOIKAj7d7UdE5Dp0DWSQ447I7o5rEue60eG9Nif0Luf3RAAYkPG3pOXyHSqYu8lrAdIWvgXwBfWkO0ki9Su0XyYAJJ5H6pFpY/xryFTJ95GN838AWeD9IHG0Q1FAwDqzj1V9tsSmDwRqSCnkXxAevUr7vNmTAbpbpnUz2KDvhdmMEpL03gHpd7mD0Tm8TgF3Pbrb5RwBIIOYR7Mawsnv6RjyLHSPhYIXIAupP47UN/czqZtFLFk7LtCLes7xety2e+sC/RHwkUDPv+p4/rs59yWOdigOCJgHfxyyJCZkF4M942UVBNal/aiJRz06ab+nUwetH/RQwznf5yg1dDiSzxhxvi/0fKLn82Kk1LxaRJtapA9r9MPOGsbtyOhhU1nontuRMbnvRLoquw0J+yVTSG8CM5B6vMXzNI/9m6rooaWeI+r570qzkiIa/+KJgcD3kbxAFhBYSUFgZV69T8CNAHwAMD1n98QFgnnImtItkFLSmnP9ITbABYFT9L3KGR3SCACBN9qM2UeRjsAVCV+ajfPQ5yBjC7YD/pQw/PWcXbN5UEsFeFFPt1DKKjLoLmSDk0v7PBiN/5gDgROATwcaOPueNZFy32UYvZ/AACD5tVayQk7vi+sMPoM0k70WqXALmX6bPKc1ZRH+zKuX8EQA6MHnqyGc5s8cTyaL8a8rZbQ9MrjMXZWXx8FlpljTCBuu9rjz93Hq7X8EOJ6wqZ6msI8hM1ci7TP2QOCHNHMCISBQRZqh/ogkdN1yzhmMXsTeTn99JczDlGS/z3+RkdRHIQUVoXOtXAd1d2RJ/TpONB0BoIvPZs0ev1TlrWX83Ka0C5DRBbergSzl3LiVEiG0TxGtGWVEjf+7kKRvLYPxfxoZw/uAYySijB0QGIfkBI4JBAGjXLdDBgW6U2NfIqwHx+jLPE+HTeYFv4esMc1qI+x+bawgsDWdD9xb5AHAjP8EZO7HBwhfTpI0pNbx+BrnfYtSsrWc55CVnZC8jPCab0DGOrs7XtuJRVIvIFvQ7iaWeo71SODrwLcDQd504S3IEpWa4+0+m6Kbbhf7CP1tBuuVuBMDNk9cRxYQqOl1/x2poMs1CJRz+pmsOeWPSO3uwi5uonkfr3WMYlFk5cDn96Je22uQyqYJAc/X7sVs4G3IVNNo/MeuuCWiRwM/CHze9j3vRZKl5i0/FRDBLk1zp3bexZzFaTQXRHViH42inozkGd+aZxAo5/DzuCNrdyOsbj2ETnldAcJREl7V9IDvqSFleasqYC6Ff2esGf8qUgl1bTT+ixwIHIl0yhpt6AOBhcjc/C+p/rwUQAFNVoPaiTc9LFu4hdqfbpxFl8G4QJ3YXIJAngDAatjtpr2e8CmFtYBr3FyVsQhRQJY66qeRqYV/QqoufKWxDee1H1JVFY3/ogcCFaRQ4HyaVWMhkcC3kVEitwSc5XFIc1kRAMA+3+sDHMWQRfJuSejvEBotdyBQztHNt67VPyDcWQjt466V84V2U5CmrzxGPq089FAAKCHD3TbGX37mHv4PKtCGHP4oYw8EzBHan7Dpru5ohbORYYKk6Jvp8AoFuSe1BAD4zlzIxFB3457ZtVyBQB4Mobus/VeKlKHLSUrIOrYrPeGoPajdC+CN2GebSLMHIO37VkS4/5DSWDf8/zXNktEoiyYIoAZpX5rL4msBjtoSCD2bdpbs/ZcrwJkzQ72qUkDtbKPbB3EHzXlAIe9tzIbNWqrk5cKHLVZVcAKSaMqynGQWMp/+QA8a23XuSnHq2yfTnKYYspzd9yzN8/gWzQRgNP6LtriFAHsB9waejxAKhAQA5Flsjs/rkYrBWpszZ/flT8hModDR6NZsuiQyOmINsk0xGLMAYDfvE0inYpZBZU+rQf+n/v1u2jdNGQqvD2xIc5pfniOAKYRVUJQyGP8f01zgHuv8o+BEjs9o9P2ME5F3o3MmqxQkGmogs8XSmAQ7m/9Q53N3ZK5QCAgYsK6IDKWbnIfIaJhG0Dz/XRk9iyPE+D+hP3e9UiULgMsTdE+7n31bjqKfNCWb5gBXN0pixv88Bdos806iLBpi1OD9ej5mE9aBHiLTPEY1D+fNvPNdHNvUCiRsnMyVNOnn9yCzgEJBoIqUmZ7pgO/QQKA8xN9rUz1/Q5NbDOlYfRzhH+9M0BiXeq7J3vttiXAur7KMB9CyGP/LEZqsaI1wUQYnpivXIzmBOuHjENLO27I5BwAzwG/Qz9qO/rFzeC3SA+Fu2Ps4cBLZSmr3QiqqhpoPGAYA2I0bQRaLL0tY3bqFqcmOVXswVyMdre0GVFkFw1bIqNu80kBuE003B8e8uluRWv9qzg9ilHyAwDh1pj7SZbRY6qEjMwj6590ewLOv/8Wxne5ekSMQijWkqs6+50vO2RxKZdAwDKAp1XdprqCreIx/CZiJcJTJzVQWms1EZnCk9QXU9Oa/Pec0EDRLQDsRU8onNeKZ2cOQPsrYFivC+CWyXL3bfNFkhKaF/FUCGf0zVR3LtJJys1t/TQCau47zEzSb60ISw3XgNGTta3UY9mjQv9A4sD1pJn1HAtC5hgw4u7HNzbWo4kIPlWRfP4AmDZV3CqgT4w/CVe6NTPj0JfWiRGlFB30TGSrYSaOgG8lOyTH9g9qjaaRX/5SQ/eB3tXCmXBD4MNJc57tnxlRMQfIBFfw0eKEBwLoDpwE/D6Bg3KalDyOZ93Y31cLUy5DsfMVDA22G1M43yO/c7qldhLMlpMv3BmLFT5TO9MjO3iHInPtOu8UXR+Z65TECMCN+YILmaUf/XJBiMxqOTXsfYX0V5hBvj8xnGnhp6CB/mXmhJyIbh3wXaxz2d2g2LVVTHlAFmVD4jwAaqIT0HORRKRuJCCDL57ND+zGkVjmOeIjSjR6aLu6PjH7I4kyUnHO5dA6vzyiYNZH6/0YA/XN+AjhaAUoJmItw+08GRN/23kcj+cmBgsCgfpEh3d5qeH3Ujxn/S4AvBxoyC5/O9YRSds3vUs+kmjMQMA8+66Gx0RnHIYtzovGP0gsPuQS8jFStPEE2OjHLSJNhAICB28QA+ufGNvRPOyfsCSSxvJD05LL9zhFlRkYGSQUNAgDME5iMLCf3UT/Gpd0PvJ/w0kWjgf6qkUA7Gsi4/5VoNn7kiQYyZVkiw89Y9cbvGb31KUqUXoCAbYt7O7JND7JVBi1Gs9s2D2LJ33FqY9JsoV3neYRTxubAXo1UB/m6q81B3hLZ3zywKGAQv8Q8hq8gszbqnpvdoLnB60XCq1fcaqCLnQeR9lA/5AnphuGVGFhOJ6xU1ZTtOgcwY6NXlF6K6dgNCL8dqmP2/5uTrym8dqZ2BtZLsUkNve656lxlsRXGcvxUwSMkH2B2cnXCxrvkHgBMUTZUJAzh/StIfWw3Ccxfea7PthS9ERkPMZCbHeCV2OscpGXcd2jccs93qqJm9c6iRMli0C5wosyQzte6erW7091ip35E2Yd5jLqB3F+QnRtZq+nMrnwMeIT0CaIlJ/L/HgPaotZvo2cX9T1gvPO1NC/jX8gy806Mv/F11yANUGmlnhYCfsTzuQYlFiaeiFBTIaOd0WhpH8ISTlGi9CISOA4pXRxH2PTQ8UjH/zoMfxKmOxdsTw+tY5//lx3+LnPgXkQqGUse58xswD5IZ3Kt3/eqnwBgF/PGAINmN2UOcHACpTulnH7t8Ybt2g9EanGHGaK6Q/EODzwkRg8dQnOjV+T9o/Tbc7ZzfLA6Wj5+2/j2aRo9TBlyxG0AcIgCU9rohwrwAFJe3mkjpYHmP5QOCp1GfCztpxoUAgDMQH0nECkryKji+7o0ZvaQzlVAGSE9GbwcUjM/rJ4ASwC9Afgh4UPxynqNvyQudYkyWBAAGYT2IY1AfYbKdHwjhN50vetBigtG7/OcebMjv9JrrdDdWJYyQp096aGCDCC2RaomQ/Z85A4AzAvfSy8kzajZzbkD2QnQ7bx+lxf/o/M70uTwgHC2X/e/hswHP49mpUQp8BD+ZxBeQpQobaiNp5DdwCGG3KLcNyP7KPpOb7SxSw2kWGKZFO/fnfz5qwQgdAqaNs7mMwFUkP3M0V0Cz9AAwG7gVwI/fAnZUrXAQ9tklZ96rtPAZiNkzpBl/QfljYD0IpxP2FC8pLxE5PyjDC8SmKtGLfTMGgh8EkmMVgd83mpIzf/hpFfYGTBcSGfJ33bvWdGo/QqPo2u/b0tklle9X/epHwBgH343vYCGx/uvIK3mf6N327rsAV6FNHCUAt73KAY3MM1dg3k6UiaXJTlWcgCgl4AZJUoWj3YhMnoliw7aGT8JyQ8OKilsnvQ7NeJOc7bs66fQH5rqqJToI3mfP99Pu1Tuk3IAfBb/eNUSzbGopT488DrSfFYK+L7tER6+PgCFNE70K8js9azlcfbcXoi2KMqQxM7UjA5+zjaKnYvsBOl341PJOdef84CVfZZ/I0nuEOcxaxRwPdJXUPZEAQ1kYvJO/bJLvb7pbujyhgDvvwz8AX/JZjdRwO/w1+CaQnxxAB61hcHvAL7RYRgcI4AoeQGAZzrQQTuLywK/VVqmn0lh+3170WxK8xnTE/tkI83x/QZCeZfwD6H7FH28Mf2Qj3kMrhsKfqdPD97AZy6yqCEtjDLg2hXYsY9RgHn+GyDJpU5WwrlVGC9HOxRlyADwfJdnYRtkdlU/k8JmC77mASqjhe5B9vYaQ9FLsd9xlzq/IVHAHsjOgJ5HSuUeK0RNUf1dzgW0EhvAdhEyY7tfs/ktCjhd6ZJKANp+pY8HxsY8/AHZQdpNt98ssvOvUaL0Wp7v4mctGn4/Uh3Tj6TwiBrddyJj4NOcOzuPP0Ro2X4CUglpqKt57FINmAAc1A+nvZdvZjdrX2SWfdqUTfu9x/dZOQ35X1Avo4Q/874bMh621x6Jvf9pGgF0mvxym+bmRPsTpcAA4DIB39Oz1+uksFXQfDXQ+38COIvecv+tflcJob59TWZmK9+rQBCSPB4KANjNeo/Hs7Uw5lokydLvzVx2s09WyiQkCjiWsFrdrJ7OUUibdy88ndn0vmw2SpSsMrMHkbHZirPpbVLYnK79gI093r/ZiZP0bFX6fK7suk90/t3ORteRyqWd6fEu83IP36eBTNbb1kP/mPyiHyFNCrI/BZwaEAXUkIqgXnXhGde5iwJLt5GFKeVLHsWJEqXf0TU0achSl/bDksLn0JuZ+ObATXC8/1KKjagAz6ld6qf37/5OgMuRnENaztTG4e/X6w9R7vH7vI30MQ4N50afn4gc+q2sJaTTeDb+7tkGkqUfR3c8vUU3qzN6UU0pQDF80ouDFyVKt/JioC3xzfZy1yP+sAeOknn/HwXWJb3u37z/HyJlrYPorjdbuBB/t7EViuyB5A57RgP1CgDsg+/lMUpm7H+voWOFwdAX9vAfR7qDfZn3OrAJknjpdHCVGfoR9WqWCXiveuBBgmYFUASAKEWIAEI8eqNKP44khjulSo1Tn4L0GKU5ce462VMYXDOoazd/h9C57eyhfaYVFCB7ZrvLPXqPOrLsZRvP+9rXzx2C4TIl+J6ifBr4lJwoYGqHUYDRST9Cmjl8yS0z/g8iJZ4+mRkBIEoO5BXSc1H2tYf1e0MigRpStLE5nSWFzSZ9RY1mLcD7/zZCqw7KKXV/9/3IXK9SAA30tl6e+3IP32Mn0rPUroG7Ti9mkHNs6g7SW3dwzaNAKyAT/LJGAebJHETYzBNT0JuAQwOVcEa0PVFyEAG8QnMRUZqXezUy7tzHr5vtmIgMSJyc0QGzs7sOsvDFl/gtKzidSv8LUtoBHjQp8bTx9SWkV6ln+77LPVSEN3ouwBThr+rhjjD46hUDpx8hHYxpQ55MkY4gfW1cq5+rApsCP8HPZbqLt9+F5ChC7s3MaIOi5CQCeCXg+1YGzkD2dPgMmOUD1lXDnKUYw6L3/1MQ8dE/JeAYvYbSEGyS2Z9LaY6EaTe+vqHAtn6v7HcvAMA2a/m4Kfv6P4bstVSQxNV3PA/c/m8ikjwO8ULs/5dU7yWkxd2A5f3qiazkAVKTudH2RMmBzCNsFamdhUOBW/Dv/DCQ2BeZKxaSDzD6aBek8StkDP3tSN2/b3JBv2mge/WzQPqKygqwQ14AwH5+NWDthBFMGt4ywrFd4VzMMMQe/M+RbT8hyxn2RBLcPm/eIopTFaV99cym1N9ERs+WCU96xSawKHmQhaTnrNyx5yUFi/3UFoQskqmpN78T6fmAkgMcx6fYouTPfIlm0+qw+mmM8v1boPP3+sDv6zsA2A3e0kH0UkqYcwvSlTvMJSbmyc+jOYW0ERBSngAsnqJYbgXDu/Enr2xV3KVInfJ4vU+Lex6u/e44ByjKMMWNiGcHfP9ieh7K6u0eSDMfkKbrNjr9N8j2vnZUrPH3hyEjH9KcL3Pk/gZcQu/G0HdzL3GcYx+LsnmvPnMvASDNaNnX/91D6qnbKKCCTCK80nMzLUJYC0kIt1Is4yy3VaAI4f0rwEPIajoXUJYIvOeze+UFRInS5fl/OUAXJzhOzjg1vF8PoILMsK+ELKK3r5VanNFVkMo9X77OgOcLObmP5iDfiJTVtnOQ7ZrXoEkVd2VLyz364Jt5Qi77Pdfk0GgdQTMh1fAo4VHI9jAXBOxhTVEvZTzpvL+VwS0A9ncionogAEQKKEreAGBOwPdM1Jcb/R6DLIMKTQrvrj+TjK4tSv8+sBRho2hOQ6ruhu39u9HUc8hqXNe2Ju9lXe/jhh6b23cAsA8zHqmSafdhjP+f61xcHgDAvPRbVRnSFKHkeDE/ToSnZrzPANZU5SwH/N5PA/9t4QFNDvz8C6L9iZITCU0CT0w4jyXgA8jaxRH84+NtidJeDgjYuX0bQr2mRd/2O2cgo6HztE/bPvMtnntp92iTPAAAwHR9pQEAyFKWJ3MWARg4fbWFJ97qAdWQBMxH9e/jVRE/A7wdf6WC/f+ZSNdhK89nUuB9jwAQJS8RQEgZ6IQWAFBGpokegCST05rEXGfrdGS8Ss05Myfir9Sz834M8DSD7foNlVsCv2/dXvyyXgDAavpg6x4AuAf/7OtBi33mZxE+0OcRmAIep9c9H6lOOA4/729h7x00m71aRRyLBYSKjUCvK0qUQcisADsx0kK37UxcAxwZQMfY+ZyGTA4dr9//Lfx7fu183qLOVy8WvffaGcVhSXzVTmunUEUDBYC1PB/EBYCuQ5Y+UkGnId2KPirI+P7va+TzG5rDmkqeezBXvZ1XWhhv+/viAZ95IVLFFCVKniggn3GbkBIVn4z0zoTmA16LJJG3Bj5J+AjpT+PP+Q3LGQWhw9Ka0szGrIok0+vd2NReVOOsHvh9D+RciRuOIqUph0Uw70J2GqyEf0a3gcwRivBplQ9LBABlNVJAUXIkoc7IxDa6bcb7o+oohjSJ1YHPIwtVzJaVUs5LBWn4uoJ8JH7byXOk71m2a5ymjujQKCCTlQJ/x2M5pizMQN+IjIT1KYh5+6vh5x3Nw/k10iDWzsPJEgHUiMtgohQvAlgs5f9LCJW0P2H0ZllfUzwOk9FCM5CO4lJOz4zdgwUeADBZEli+W1al3OUHBlnikPYh7Hc8kXODZYryNaQ+P4Qj9IVfto7ubqRBLGTY1GIBn3WhvqJEKRIALO5xakYQjv4TGbz0RuC5/qIa1mGNfMhij5/0OJ92TUsPEwDqCQBIeziv0FwckVcxBJ6jVE2Ip1D2vF8DSRS/F2ncSntP+/q4wHtfi3YnSk4k1BmZ6DFYFi2fTnNonE/PSwGgciWy6auS83Nj1/KsB9waAba3rwDgGrKlAh7EbJqVAnmmLExhLqGZ3K118V5W739zoDJDs4zURytFAIiSF/Hlo7I4N5YPOEwj506rdex3zkdGsvv2EORJngu8tmnDjADMWE0I+KBzKU7VioVXn1Yk7qRW2IDkXGQkdMj87pBD0nA8rggAUfIGAD5DND5jJP4+fe9OjLc5YMcCd+FvNCsSAJgs3u0v6hYAxgU+1HkUh7N2ewOOJHu3oDvn5xDCeP+S8+dI4IGrRrsTJScSqouhM/3NgboJ+FwHkbj9/G3IJNG8Uz9JCR30ODEPADAukLKoF+gBmPdwNrLAppOE1AcQ2itL1UHI3lSIlT9R8uc0hep3FlAZQZY3XUQ4heo2S36Y5qjqIp2ZUGd5fLe/qBf7ACqBD6VoxssU6aOEj7B2Kw6uyqC0nQBABIEoeTorvQYAc8TKwIeQVbIhFTx2Br8J3NDBGcxTROW7XyPd/qLygB5+kY1Vjex0y5wu7mU07FEWdaBoZdSz7AWGYlOk/Yio+gIAY9lgWRj5c6ThIqTl2jyUE4Ct8C+F6fR+RpCIkrez0g8AsAqg05GRMyHjHuwMHgO8poMzmAcJtctDXwjjesdpD3e887tKBXgAxvm/F1kHWQtUInfw1a9J3yDW7oDUB/DcokTppYxksBdZzmAVKQd9RwZDXnKihZ8RlqPMm4wLBMyuo5xuDcnCwA8xnh7wVQNE3wbSZPEDsg9bKus92RA4KRA8GhnDv3IEgSgFBIB6hjNUQ2beH5/BAUuCx5bIqPasPz9sCa3u6bq0vlsjsoCwhdCLEzbiIC/hbF0Vb1n8g97aHYgqkrz6QMYwNLRZLAJAlLzIhECPtR54/kr6nmfi7x72RfFfRRZWVQt0ZpYJ/L7Z3f6iTm+IW2oV0uG7FP6hTXkQU5rdkKXV3XgOxl+erAro4y9LibAubRLgBMK6KqNEyYPHWnIYg9AzeDyyarZTDt9+52J6BvNue1xZIfDauh6v04t9AM8FfM9EYGoBPP+GRisnE7ZdqB7wfpNoLq8IKfMMOSTjKA6lFmXRiQB84qvJN+rmfcjwRN+GPd8ZNDDZVSPxvFNBdl+WC7S9IVND+wYA9rMzPB/CKI0Vc47CVj3wFWTdWj3AY/f1BphCbwV8z6OAdl9CeL1KjACiFAgATLfnes5fDcmd/ZRmRz1dnkGjdL+HULq+cz1MMTBbOcVWNpxrfmGYAGDyRCCqrZpjADBPYUtkZriPrmmop/4//J2+lg84AtkG5vNqQvarjtDsAixF+xNlyBJKAc3x/P9iyPysJTwRuHn+84GHPWfQLeo4nuz9BINmIMYFOsuzkL3GQweARwO/b92cK3EJqdrxTeOs6f+dBmyHLLrxDYyzfMDPaCakKm0OweyAhzouQ9gdJUq/JXQo2VzP+TgJqfzx8f7moH0J2Bn/wDhz8A4EXk++qaBlkVWzaREAyKyyl3pBe3Qq9kEe8rxXKQEAeZsJZMrxIWTPaJpyWPj4FFJdMFO9+oUeBTR0X1I9nFaVDaUMEUAEgCh5kkmBEUCrTV8WIX9YX74I2Qa9XYQ0XD6C7Ab2DV20z3Ai+ewNMPu5igJqwwMAj6ndyTqssucA8KCDyGmVK+s4SJ+XG2+GeSrwrYDPZg/lM0jyewKySP6z+AfGWT5gc2REdDugmRvweUtkbzKLEqXXErLpy76nyqtLxt0cWUjPjDtp9yDV/QrwXZpzf+optq6GVBZ9gvAl8oO0RQAbOEDXjeM9MAB4jPQNNnZhqym65cloWeL360jpVVqCyJTzr8A5+vcFNCcW/h7/3H/7/4OAQ9t4O6Hr9WIEECUvsljAuZ7nRLduInNp4Lf6HmlVchZhW5XQS85ZrSFVQzVPJG7n/asB531YskXg993by7CjUwAoI4md+zwAUFODtVGOAMCikU2RjUFp3kfDUeJPOZ54w1Gij2g05Fs8YZHCicC2vJrvDG3umBjtTpScRAAhuviKAwAlxxifAayJv1HLzufngWtoTvm0r/8XqR5K2yBm53aKRvx5SgjbZ97cYyPtHt2WYnMHAgDuz9/o+TD29W1zFgE0NHz0cYIWep6AVP64Y2mNNppJs3nMlw8oIVU85/Hq0rRZgYduyWh/ouRElgjQ13k0S5yN+vkKsBd+3t/+/w96BpORtp2fryAL1dPGRhtAfFCppzwkhK2IZGlg4xTbbE73K3kBAPvl//EYUPv6Dg6aD9v7rwFv0ldI4vdh4DttlMsSU9cguwB8+QDjI1dDdg+7MjPwGibnDEyjLHpSz6CL85AcQAVJXu4BfAN/xU9dz9b9SJK41fkzw/gicBT+0mz7/v/LyX0sO97/0rTPRdo13Y8UokCXRTW9AoCb9KFW2tx4+z1b6AUOM/Qy5RgJVAD7rEchdFc75TIQ+B7NDUZVDwhVkS7F45B8QplmDqDkueeTov2JMmSv1f4MmfM1W3W3BqyOzPlp6Dnw8f4LkWq7mbQvuTYg+Q1SmJHmhLkdwm/JQRRg17+Tx6jb1292bFhPkKdbD+Bh4IGUkMQe2lRgR+chDMv7r6tCbe55+PZ//wJ+51EqNx9gG4x8+QADic8hrep1wtfBLRZtUJQcyDjScwANBwBsyNu5wDT8VXd2/j5N+HavBrLLux5AkTQ0qh8ZslNq17R7YFT/716HHt0a1CqShAlBr7cOGWnrajy/ir/bsKQG+ZMByoSj0DOA/TTk9S15cZvENlQwDVGCydH2RMmBTCSsCuhlPQen0rr4oZVHP6KRwo8DImoXMP4L/Ir0hLBbBHIgw6sIsmqoNZBJBGl22Wzt1b2gf3oFAPbQ/+FRAvtdb1KFqQ4Bce2hfwRYG3/ZZ1kV6VaPMrWigm5Q4PDlA9wJnxcAK9Fs8EiTKdH2RMmBTCIsCfygnrv3qX6HNHvdgZRL+5q8WjluX3EoI1+D5ldJb77qNwCA5EQmpNhFcy7v1VeJnACAfYh/0UzytMsD1JFegB1ploIN2vufjJSS+bz/snotx+BPKrXzXn6GlLn5vBfzAtZFStlCflcEgCjDFHd+z0SP0wXwRqRfpo5/wmdJKaP9kIqXLOfPnLongO+TXhFk/7c6cDBhA+h6LfbZ3ulxoO37rqKHOYteAUAZacm+IZAG2pfB77U1D/5w9bLTOgHtmr4HPJ7B+28Vjh6GJMl9/KUB1Ao0B735PC+I+4GjDFeWIH1+ln1tIwWLMn7e3/pq7iKM9293fn+IzCpLAwEDl6OQ0uraAKMA+1xrAK/z2GT7+h97ee7LPbwQgIs9H85Qay/1YAd1s60ZbRrSyNUIMP6PIyshy3RWtmrc/zwFvOc9iuhGAiGe11IRAKLkIAKY6nH6kuchJHL+AdIjE8L7+6KIo/FPC60hEzgPo7MNgN3azX099I99pmeAKwPv90ABoO6g00LSZ97XkIUHb0+AQr+9/wYyA2QZ0rl/U57v0KxcaHRxX0YQ/vNAx8tvBBysXh28KFH6KVMDHRHfMiTj/f+BzNrqxPNvFUn8BriF9FycOV5HqmM6qHllxhK832OPrbn0UoSWruQtArAbdrdDA/ke3qEDMmAGOlMdhC95vP/7gNMDPPYQMa/mUuALPVBskyWd5xebwaIMKwKY3INI1Lj3R5HybAIcpSxn/+gAO2iO6SE0+xP67ZSCjKfeyOOUGm12Tq/Pe7kPF3SOx2s2Pn0bhPfq9802tDxEH3CI9/8NJKFdpjdIayBwHDL4qtPQ1pXFib0AUYYv3Y4kcZu99kem7PbC8XKjgD8hydOQKOAIBpcLaOAvMTd79ShwRaBzPRQAsA91HlJ+NeK5qJKGXP3ksM0DmKw3OsT7vxNpVCn3wEi3UsYPIeVtnUYCrucV5wFFGbYs3SMa5HDg2h5GyMnz8lWP92ygsyIyrbefjqn9ro2Q8k9fThKEyprvsatDBQC7Yc8CF3qQyi7ibcjwo36VX5n3/378418NHL5Ff3oU7KHNAfZBhr51k19YwgGASAFFKSIAWGR8ClIy3YvIuJ3jdYW+0oo67Dx+Gilt7VcUYL/ni0gnddrvsbHzv0wAQu4AwJWf4c+mW9LnC32KAsz7n0iz8qfkUZLbkJEPnVb++MSA7h71Muz3NDJelz27GAFEGbYs1YVhHlFq5gj8DZO9iAK+GRgFrIH0IPQjCrDfsSFS/ZPm/Bow/F1tRq+osb4BgBnSa/XBlkgfyFTXG71pH6IA8/7fCqyFv9W7hIyG7vemIFP8C5BFNJ14PaYEy8UIIMqQxHRw+Q500M76kwjv7xuh3iu79E9kYq/PwbNcQD8cQfP+j0b6fdIcU/v6Sf065/0wdPYhjye99MudyvmdPjx8U9AjPO9twHCvev8l+j+u2kLfY5BNYuMygoBd29QIAFGGJHampnTwc7bZaz8FgU4aLTs1vN8NdBy3RBbO9zIKsChnC+Ddgd7/rcDf+sVK9AMADG3/rB/eFwXUkJGsu9K7FmdTqK3xVxoZAv8Q4dp6VmMbYMTLyGKK2+ks+bVUtENRhiBmTMtk30thZ/xQZKplr5O+aeethFQE3emhU+zrhyfArldybKCdKSHjLPrGSpT7qCBV4NsZFOP7+DdzZZXDSB+aZEb4aeDsAXn/SSWbDbwLmSCaleObTP52mkZZdEBgHNnyUG6n72n0J+mbFnnYNM2TSC/AsCKVPYF16M2kUHN230H4Eqp7kbLxfuUk+2Y8DLH+gMzBCVnOsBnSAdhtFGBGfLoa1obnRpeQpPWsAXr/7u8fQRrP9nPC49DPsD6D61qMEiUZASyHdNaHTNE04/83etPp26ldsoaqp0mnnmoIR/+RHthKdxfxiQH3y51GYIui+mKXyn1WkjoyljXkc9SQWt318M8K9yEtCMeW1tBhwDBHvZGejFftQOxg/B2pVgqphrBFMweqR+EbrxslSi/PtXn/v0bKkX0GreY4Or3s9O00CpiFjHmH9EmhAO9FBi92UxpuQHMsMg3ZN4a+gkxUOJve9yMNDADcXMDlHsPmjpb9uaNkpS5+70EeOsmA4SLgMfpQYtUBCJwE/CTQOyrp9/1ao6duQDNKlKxUxilIktTHT7tG9x3AC0M+axYxn4p/fH0NmRz8Jv2ZSof3qwq8Acl7hDIcX2AAO1P6zR/bhz/KMWgNz43aCVmR2IlBs4e5DbLuMS3LbmHVyTmhUEwxPg5cRtgimZp6JxdoOF4j5gSi9E+Msz9KqZGFnjOa3Ol755ConyQAlJHF6n8kPe9nn/+DNFe+ZrWvDSRXd1pgpFRRp/Qf9Lc3YiAAYBd0o94AX7mXXfA31Yh36tV+0BPemaG8AelZYMhK6SpbA9ma9Bx+7s/u1xoKAuO7iJyiRAkx/vshM60sag2Jxr+vTEDWcud+O6c/9dhBW1i/C7I0Jmsy2CKdH+sZ9U0iAJgLfJbupgTkBgDswsrAl9WopXHtZrzGA2cpcobO53Y94rcFXt9pzoPOg1h4+hyyjyBECSxyei3SLl5zFDdKlF7RPlVkl+8ZTmQdOrr8evqYyOzQMQXZYng37Skpq2aciIxvyWIzDTBtDabPmbVz+22NTgZCkw0CAMyoPY8MfwtZilJDyq9OzYC6ppC7IRVA7egQ4yRfQqqU8uD9twLB2QnPIETZDtDoKeYDovTSRtSAlYHzCVsAn5R5DCfpGwJqZ3vYArvOfTLYCnvvbRCK2cf7W5L8dmQL4SAa4wYGAC66naVK5OMB7Qbui7RMV2n2CPgolHeTXkppv/ciBaVKzhTTvP6XOgzRj1avIyREjxIlxD5MRLrkVyRbnsmM3tMZnJlBRtsgk3/TpmyafdgKmd7pYyTc3QK/RTZ9pdGyDefPQ5Gyz4Hdq0EmDC0Bciiy2swXCRgIfFM927RSR6N/lsafsbdr/nVOD12pi0NjOYGfAW+OIBClB5FoHTgT2C5jZGl6uwBpcsybGLPwADK3LC0KMA/9XR67aWd3vLILqwUApjnH/4fMKRpokrw8hBv+HHAw/rr7kmPQzkCqg9oZNKN/3oDMx2nXHOVWAPw7h/SPKy92cWhL6n1sGemgKB3qkZ29Hyn90akz8bK+8hYBuPbv7ECnbG/aVw2VHKf2LGQETQjvPwJch/RA9b3qZ5gA4F7wH5HZO75WcDNmE5Q62qiNIhrl83bSy7Xs6xeqZ5Jn7/j5Lp5pA2mCu9jxQiIIRAkVO5efQ+bhdGL8G44jMyun12nG9i+kTwKwr2+GjHFO0kAuYP4Coa5998wYkZeRfSVV+jsRNRcA4IY8nwsMeQxVpyF7dddN3Fy3+mcXD/1jX78gpx6JK08lvI+sz9WaWC7RqCj2CEQJNf62nvG7PYggX6TZ0JS382aG/BmkWTWNETC79eaE7TR7U1UaJzT/Zufxo8jMn4ElfocNAO442AOQDWKhlUErI01SLgjYNWyNVP+k0T8lpB39BoY3+iGL59SNmFJurNHT+C4AJcqi5fm/HhmVEFrumabHz+Vc72zh+vmez2lf3yNhT2xUwzHA5wONv33Pd5Ek9NCa44blEZpiPaogYLRNSNPTaorWRgdZddBugfTPxQx27HOn8lwPnpEd6J2RRF7dUfgoUVo5DJsjFXLdOgx2tmYM2daE2KIGMotrDumjIUCS4e562Roy4+erGY3/nxQwhtoZPcyHYvmAy5EhaCE3ouJQG/9A6mzn6c/uSnq5VdkBgDzTP/a5nu9R6Gwg8G4koRcbxaK0O1erIpThUvSOMnw659duhvwpmoUh7ZrCasjwu9c5NuxkmnN7QmifEWQkxnvpbCXsmAEAFw1PAk4gbD64KevyyGjZnZCO4c1Srske8pNK/5BT+scFgFk0qyd83++7FruvhyNrKGN5aBTXBlgJ9Z/UufIVDWSZi/NEQe4Bev1pzqF9fRf9md8hs7tCzpOxHs8g1UQz8+CI5iEsM1T8DFKOZUkoHwjU1fD/CZkgmhaymrL+C3ilAPQPqiAzApTELT8LCfG/BnxC7/E4oizqxr+BdPdegOSLQpK+pQy248UC3Ac7O//0gF/FAYDLCC+PtXzBHDX+DzCkpG8eAaDhhJvvR0pExwWAgCnvJJoNGj65LAUk8hQBlPT6ZwZECs8iVQQ+EHBL1U6i2VwXQWDRlJJj1P5Aep9NK2N5q8c5MdvyVB483cBr+p+epVIKDQQypmYXmgudQt67qnbqOoY/ETVXAGDKYa99kYRMCAiUHABJe+8RJPGbxvHl8XCGdAPPQUrT7sW/Os6NFn6NrLyLy2QWTeNvRu5spLIlRA+qqj+fRAYPgn/Hx/MFAABo0qRXBdgI12kN8fxBpqj+lcGuwSwMALie73ykoctAoBqgzD6+EuAe4EHyW/7Z6rk8F3B4VkSoorfQnG3kiwTM8/s9zY7FCAKLjvE3J+B0pDggJBI0gPgFUkywUcBZXkD2mVbDlqsCWIKQ5TB1x0HdH6HYcmX88wYAdtPK6tXu5SDmwi7fE6TprE6xOmKfDDDk45FZ5ffrPZsTAHIu93sJzd0LEQTGvvF3acAPZjD+44DzkMalMrLf1iezCMtj5YkGupFmHqDRxXtZf8C+SLI4d8Y/jwDg3ry5atAuortFEmYor6Z4nbBPBkZNS+m1XasKVws4dOYFLoUk0jeLILBIGP8q0oD0CcKm7Nr3/BWZa296Mz3FUza9e4nmWPO8i33mR2lWLnUCADXHid2b5vTjah4vOs/NGWX1PN6JdCVa4qSR8aEaEv+L9l3CeZVnPeGoGXpbND0RmWtyoHNQfSBQA5bRn1s/gsCYN/5fp7lyNbRp6b9IxYvpWwUZd+wDgGfI7xiIVvdoRA33TR0CgFVQPYM0pv4lz8Y/zwDghmQNZMH7tx36pp7hodqf30MaXRaSrYxtmN7I0x4AMFk+cWDPBT7mhPshHdbTkSqptYkTRMeq8T8aKQPO0rR0N/BW9eTdqHFqgG4+XwA7Y4a/TnM8zdaEbyJMguVdyCiNa/Nu/PP+YFxDWFHlPZjRLdihD7iMJLtuAA6h2cgyktOIwG2jN0VMM+KrtgjZf4rsFg2JnAwEVlEQiBNEx57x/zLh2+Ls2T+CVAg9x2hOfCl9+fT3iUAHZlhi11TV6PcC4DdIM1zobu2GA5aXIeW09xTB+BcBAJI3+FSkdPEFss3OtjbuZdUw/h3YnuYI1rwBgTtIK2SU7vTEz1nFxvF66LN0WK+BdFivHkFgTNE+33KMfynA+D+jxv8RRzfs55ZVJ6Phea+8joGoONc6Vc/IDUj1YRaa2XVQf5GwTdUiKEmRkqJVB2V3QLL1WbrpKg6Y7IL0BPxEvee8AsGLNDsp0wZUraJ/1luE8F9FyvZC+irsoK+TAIGYEyiu8T8mQfuk6bdVyb2ElBXfTeumpekt9K2VPJmz+1JxnMEy8CGE7z8amfGTZU5Ww7FLRyDVUVnZiQgAHYLAPQjP9g/ab+hJOxjmzRwK3Kwe0rI5AgK3jvrZFADA8chGEh5Zw1HoT2r0FFJNZfdnbY2U1iQmhotq/L9Bc0plSN16GeH636IOVjJyNN1ayaOT9n156QKuMHrw2t4IR3+aOjl27rOuu1yIVCqe5JyPepGUpYgLQqpI7fscpPa9kwoD1xNYWj2kW4AvIRUxrkKUh/xsnvMcdgOApdsoqnl1ByPdv6GzlmrAWgqy60UQKIzxt6q3Y4GvBNI+ZvxfUYN2Dem04aqBFEtII2O/gdDOeR2ZGPwPZCPgNs7XO3H47F7/z2EiGkVTmKJuiLLSsvUShrATz8A85RWRSqPb1GtawVGQCoPnwu2aHg84RJMVBFrdi4ZzwD8AnJORDlpdD83GEQQKYfxrSO7nCxloH7cD/58pxt90cPUA73i+E70O+j6MOOe6gZRk/hmhNd+o11zvwsErOcCxIaPzIxEABvCALcya1iUAuJ6CVQNMR3jT24Dj1AuuOQ950LP0Hwu4FyVkW1q7e2FzlspIM8/vM9JBtn9hqwgCuT0T0JxPfyTZplRWkX6bv3k8fzt3K3p0zeifZwYYAZQT57iigPY3JG+4B6Nn+HRr++xeTO+BDYoA0IFMSvF6Wxm/LJ5DVd/7KGTq4a+QmTmuVzEoeuhhzzWaIq7s+T73PuyPTIDMUh20nB6mODsov2f4l2SbT28OxL7qIac5BUa1jmh07AOAF5BlTf0EgJJzDus0K/0+BlyPlHXu6pzbkBk+ZPzMq4wV5SmaTCG9FtlVkqyJYhcIlkDGVF+FVA4dRHPJuhnfkT7cy6y11KtneM860hdhbeqhdNBUpLvxzREEcnN+62q4z0covizGv6Z6cBHhM7eWJr0L2OQZR3f6YfRd+raOjDL5AXA7cAqwhQMKWQ1/FkpnuQgAwwl3pyHDzHyeyJPqiViiJksXcZJL3AE4A7gDKa3cXr+3SpNn7xUY2Od/nOYY3jSvZM1Az8WdUrgfzVlLoUt4JiFrNUOXYUTpj9jzWBIZ6Pf2Doz/voTPqik5lMfkgHP3aA+pETPg7nmsqQ04UCmeG5HVsss7oFDOaPirzu96ynMm7LpWHCDNFQHAufGTPTfePP5fIBn/y2hyf7WMQOBWE1jC+HCkWuI6pON2HZrt5L0AA7cZ7MWA+7F6ghIKNQL7KB0UkhMwj3ME+C1SRx2SaIzSe+Nva1EvQ5KcocbfqoTehVTDhHas2vNdNTCifqgPRr8KTAB213N9B1LZthvN0tes9Kzr8Y/oefscsC3NQXYNT0QUAWAIMjXQ4L2oYeGb1Njd6ihIlWx1u27oaYdmG2TO0K1KjxyMjFKoJ95/hGwJZFOol0nvBXA9kQn4uzPb0QC/CaQBys5nOU3BzyKUCAL9F2vMWgO4HNguo/Gfp9HCxWQbV2DPdg2PwbPve7hDezSSoHes7Pt1SvHchkwm/QjNSj2L0Ecyni+XHnoFOBHYEvg+0sU8K+DcTcrgeOVSmYoaAUwJRN4ZjmL9AVk5+SFF+TWdaCHLgLgSoxs/6kpHvVlfryDjp/+kyvq/xEEzILDa4YbH434KWcCRpojLIT0MWZZw151rfq8a/xAe2a06+Z6C8ZcT4BClP+e1CmyqerxqRuM/h+aypU5n1awd6CA8FKALJcdxqDGaol1Cwe0tSAXP+onr6bQ8u5H42YXAmarH/0vc55fUmUuTacgU3nkUY+pp4QHAZMlAoHiZZjKognTX/lQ93g8jVRNrdQgEOLRSw1HexTUstdD8Jj10l+nfX24RWbQCBAOAhz2eSEN/58oKAFna0evONR+k9+fgQBCwKOpLehAOTXzuKL03/m9EFowsTdiYDtP7l4G3IWPROzH+jUQE0I7/LyG7PFp1AbsGv+6cS5z33lGj9R0SxjdZwlnu4PO7hr+GTM39PtIEauew7kQU8wMigIkIfTovRgCDlfGBADAvcRhMCWdpSPkLpDb+MGCThLJkoTXcSoOGY8xHlCbaRg3lkxodXIZUFd3TwlibgptCPhpgxCsa0VzXARXjAs5H1VP8FP4u0pJjTA5REHifHpwsw/qihBn/fYCzlOoL2W5nxn+GGn9fh2+abtt7hQDAc8go6DKj82fJ/d1TlXJ5gwLbZurItDP6ndgrO4dm+OcizZAnJQy/+9nMoZsT8P7DaBKNAJDhs1c93N9sjQhOR5phDgde6zzUagceRxIMXO9jRaT6Yl9973uQmuWrkcUbD6ji1Z3P7kuomQHfoIv76U42/LTel6OdA1gKNFDL6p/PU5CRuDkWN8o6RPU0Sd35jP+TyDz/m7t4HhZlLut45WkVQE84jpcbCa6o9NX2+tqMV5dR1hLXPtKhLtcdfUZB8CykRPSeNoY/6Ty+EsgARAAYgnSbwHbLvspKfZyrr92VzniLE2m43kEp4+FxaSVXOUcQbn8jpV9AOn9vR8bT3ogkl58MvOZ16S4R6+5J+IqCwP85nzcEBF6vNMPbgfsiCHRl/M1z/joyr6pOGEVp9N29qsP3d/kc7LOsQjPpmQYADyM9OhtrVP0apC5/XefnXQ/dva5ujGnd0V97n3uRQYhnObRUO8OflIWBdigCwBAkNNlSDngflxqqKz1zGTLn4/3IlqDk0pVO28nbRQf2PFbR154OhfUM6RuK3AoNN9ooMTqnENIV7e5fOA7hjn+coMV8ILChgsA+XdAOi7K4OZSfKS0XEom5xv821aEnCJ9PX0oY/JLzeWoO/dMuP2R6/Sb1spdPMdIlOufzWzkt7vvVkQqp05BS13kZDX8WJ7NBgYseilwGWg94MOBfep00fG4d8V3IUK1NgPcg7fLzadb3WxTRacLTDXNHHGWuOe87UcPuUsBzXFXDdPc93OqKBqPrq0eca3UPfMM55KfotdcIS+5ameJ0JPG9L7FXIIu4DV4Xq/EPmejpGuarEE7djH+tRTTq6oCrz0kdrGp0XEFmQYUAyNJq/BvOe9QdJyZrSXS7s+pSuWWNdI5D8gq7aTQ/z9G90P4fsx3jA7+3sAUPRY4A5gd+32IB9EVSXLrHEsbn6Gs9jQjeqcAwklDKbjyaVmvoGvj3k9rPrKCU0WNILuFODYEfUhrpBb1vtQBQcqscztFI4Ld6P32RgBmxxfRnPgOcQCwTDTmPVWT43oVKnYR2W9v3/Q1p8pqDJItrvHpccVrZ8VTVo9WQ6rj1kCbH1Wk2G/o+T8PRpV7ZmCSvb9HGC3rNZyMDC+c612LVRp1Gn5MCbUW1yApXVHklUAmX6DLKcMPLhoa2X0fWyG0PvEND7fUT97Pawpj2ChTSZLq+tkl8fTaSmH0SWfP3MFJd9CgybuI5JFGWBAhT7ksQfv9PGmX4Gs5cj/J4pET1yBYUR5TRxn9LpF9l9QzG33jvczRaa+ckVdTAT9PnsZLSOquqwV8JScpO7YHO9irKrzO6Kg5gJjK2+vcaZT6TuI/1LvUraTvSKp7maYQUAWDAMitQ2ab2yPtIRgVVpIzz38AXkaaVvRD+c+PEvU1WNvRTGglvz37nJH2tjlQ50QIgrHzvcaT7+FE9XE8iHdWPIY1iZ9McxFcKMARVpLJoVf35OUrN1RMHzuehFllKnj+rSKnmWciYk9BVnGYgz1M93ELpl+XVk19F/74i0ii4rD67csD71hNOSFZnpBvdrSSi6eeRSrmLkObKJxPARpfevvucrHw7xHl8OQMbEQGgR0oCzfk4PoVcvse/PxkV2OrGK/V1FLA50hH8JvXEJ7YI10t9AoR2kw8biVfy+w0g1gC2Trn2Z/R6snZN2/yZVZAhdA8H/Fxa9NRo8feG5/t65c2WWvxfKfCet/s8H0dq0422CK0sseewvVJ+S2TQ40bCUUgmfgfprCS9fDTa/jeSe7tSQYAWFE8/+k0m0Zw2kFbxNJPRAxYjAAxIQgFguT4qb62FsbLO35uA7yDNWTsgpaWv1X+PtAAEV6n74WX53jfNUJWda5zeJcWxjXpyNm/lBQWVmRrVzVGPqtHDg13KQE00WtyTXoBKWY3zZDUuxrVPUv04lLBKq3ayauIz19s8/1ICOAbpuLmvSgtn5QWkX+EKpXiuZ3QpZifDHDuNAJakOXAyTV5wPlvhGh+LHAE8r4ai3QA0+/fKjsfTz8/UqtKiBjyorzPVc94EaXffScP1VVs8BzfKGEToTeDvaGQwpO30ra50xAmJ/5uv4fQcfT2PzGKZrX8+6wDES87f5+mfc/W1QF9VNR61Lqklt1pmAlIZshjSsWov8xaXcoz88mrkJ+ufU/T/ltKfKbV45t1EhI0W+jfMM+q+2m3SewEpV71Gjf7NjkFtRe/UGVzuaFk9rw38TW9Q0Aq3IgPADPUal/N4fdMZvUZyUMpfT3gtDTVW1+vrBDUEGyDVHlsjCcB11KAkD3AtBwe7F0peZnTvhV3TBH0t0+E9X6AgUnVAYK5+bYEDBjVevcA7WR5prwktXuMUBMbTm6a7pKEb5rPpFaXTytgvVEfoVucM3JmgdZLnpV/0Tsh9XMUBnrRn8wQFliJTQLOVQljOEwFMV6/rpSHxdK2SaabgryDdvjciDT8glRgbIy3z2+jf11DjM1akVXlgw/Nnu2jF/j5hCPcopMmuRPucQYWxJXZNVaRg4B7gP2r070DKkWsegz9ILz8NANb1RI3djL2OANDlobPmlsfUUPoWNqw4RABIiw6SgFBTj+IJpNLBPMPVkXrsDyCz+0NnwSQpm3bGKC/Go9PP5ePpG11+pnafq8TYaW5rB2YhQGUO2NNILuMupIKsVXWM26GeB4PfTjYKiGTRqAYKWrlW1AigFHDz3QmGG6pSlnJ66OoJxSo5h6SGNHU9oBHDuwPf23dokwev1AYoiqQPeaNE8qRnrr61qgLr5pkbTXI9UqbZyrtv0NvEfr/EPt8GKXpkgDef5qTeCABDkLsDFX9TpGmkCEah3iasbiD1+QsRHroV7WWRwQNI9+2qNBt9VkYSk8vQzDFkqQVPAkVeI4lF2bAnDVE5w7Oag1TWPaNG7TGlN+5D8lNfdRyqdp/jDkYvWsmrd5/mSDSUNVgn4em3AoAnNOqJADAkxb875SG5Cr9FG+NalGs1OucRhEddl/S8xzTg0hYh+ESkGmUZhBZbDcmRrIwkvabTbBRagvBa8Hobz7IVYEQJjwxbGXWXNgwF4flq3J9HJmI+oQb+MZqUo1tllZRtPUbOfv8NNJP7RTSIVrm3LlK55asAehApMChsZ3vRAeB+pNJjsTYPy4zX5vo9cwuqnA3Hq7pNFbRVHsCubQrSGPRvmkm5OlKF9LS+7mjzuxanOS5gWSQpPV2jiOUUOJamWdo4IQNIRCAIu0+h40MWIKWzLyA5rqeQbm4z6k+qR/+Cfn12oBfs9n1UkT6FNDrEdOz2Ajta7vVt49BBIyn25xbHzkQAGPAhKamCP4BUyrTziBtqxNZH6oyL6p3Ytd2EjFluJ6a0myG11fY1n1dukcYr+nrC81kma6QwBWlomkpzDtEyNKuvltX/WyYRPnf63Ott7kva33vlcLSiXnp5poximYnQfTPVsD+JlD0/5/z9WTXs1ieRZcRxcvJrMtowL76qkeD6HgAoaTTxSJHpEOdzvzbDWSy0FH0hTE2N+sa0r4wxg7iDfm9R0brhhNkEeN1bp7yHb1F3u2Sw27o/U1+PalTSTsZrVPEeZK+Am5zv5JkPow9iEFGLDX77F3CgGvpaxs9YbvG8ks+8nuH9GggXvgLtJ9K6/L+NjS7iKlDTy4kaPaedMbvGWwoe8RQaAEzRr9UD4/u+XYGTx4B3crt6fZM8tNcWTgif9fc0Au99WtWQgYU1ZZ2iXu2vNTKoZtA/+0wnIbTfGuqZTnIikcWQ5PgE/bt17Y5jdJVLuc3hdssS7e/WTTwP4dHnOddjnvds/fcc9dAPQkp2QyMddwvbmcj8/3kpRr2dYe91hY05Sps70UAaHXL9AMGynw6ldee3AzxzNO9HEuRFjngKDQCGuv+hyUO2e7AAr1Mq4sWC0kBGez2NzPjfktZdinYA10b6Bx7sQ9STZbRCyfGaLkZGYPwOyWNUM+rgbmokT/YcZDP87tIbd7qkW/rYcLy/5AId+5p1EvvA9McKTqHzfOz7KsAxyJhx1/jmoWxyh8Dne2PBjaFdx+4J5qDdM7uO5qKeWkGveUyshLwTKVdrd/BsDMQ0ZJ79RRR0cBPNZNuNCgBp/Q/j1ZvpBwB08pzcVYWvA36jUVnItiv7vw2VArMFM+6mJ7enYp7jRffLUJQUZObr5/oNkncJ9fyNBpunXv+ZNBe35IFSsOVG26TQIeZ4vUKTBiwqAJg92MMTydjXLy94xJPKcRUFACo0RzGnrWazr+/N2Jg1f22g0d0hZ5/bjP1zetBOcpwQn9ErOV7x8cii77J65mVajzUuJaif0Fcp5eX+nvnIyO8r1PhXAw2C3YengF3U+I8wunt72HahoVTIeimGzj7rvUjRwCBnbvXjetdD1l42PIC3AKmwg4IvNioyALhK+WfSSwyNJtkT4YtrBUVuU7brSR9SVUoAQJ6inZoTgR0BfMLRxVqgvlaBDyPboFZLUEmNNq96hlcj5eWO7fi06t6yhC9wsc96oz6fa2iOys6bXdia5lrJUoo+/pd0GrYodvDtDhCnXe8dGlkXFfDGDACYwbgCqUipeGiR5RQEijqIy/W4Hk5RQHuumyBNXt2UXvYTyEYQ3vytSJNSJcAQugtmdtRoaDfCF6d3IzbOenHgDKWhQhe4NByQ+ANCRz4UeM3Dkh09tI7d66vGgB0pAft77KLdhz8WHPDGDADYQ3hWQSAkafYhD11UhOtdoF5XuxDUAG8xJwqo5PBazBv+M80y3VBv2Dy16cjgvC86FEqvr9UFnQ0QyvEgRi/y8QGeOR3fRvo45pDfXJQZxNd7rs/A67oC0yGmK9sjFU8N/OWf548F+mcsAAAO9fOHABqoAexMs3GsUtDrBdmYFBIt7JLz6zEQuFefzQWE8+EV5xB+B0nELpmBjslyRqrIIL5rEJ7YPrcv4jDKay7wfuBoRq8zzKNNaCCb69IawOpONPpAwQ1iA/hYglVoB4o3IwnvwtM/YwUAzFD8CemQrKQYDjMMh1LcZLAp3b89hs6e7U6Op5bXvIfRN7OAdwLHOnROPVCHq8AByLrJzXpECVUc7/3/kMXrU8jG91eQZrk30kz21nOsf3Y/d0AqyaoeALiKZh9DEe1fHckjvcPjFNrzOi+nEfUiCwD20GbQHEVb80QB70ESd3WKlwx28wD3p3he5smtoxEPOb9Wd+PZl4D3IeWFITSJS9FsouD4Ycc56ETPXYrpUuDzGSgml966Uo3pf8hfsjdNv3btUSSad/vXAA5DGgvbJX/tmc9FeljGBP0zVgDAlVM912Ue5VQnCigakjccQ3K1RxmNfnhjQZ632xV7NsJB3094otS860mqCz9BErZZPFR3q9UuarizJJnrzjP6uf7s4+Q72eteu+WOdk7RGTs38xBKrIgG0RyLZYGDPbbAHJC/IfOOKhEA8uc9lvWw3ugocjslbwAfVyAoakkoSBlkmmef7G4sitKa93wD0jT2d8LzAm6Z5qFKUWxEGGdfcX72S8BlSC18KOVjelhCmtUOoTkuuFYge7AVMh68XUez6dHtCm5F5MNNTw4PsAP2TH82xhzmMRUBGJ/3Y88ht+9bHvhkQaMAO2xXILNo2uU97Pluj5TAFonyMo/7GaTZ6geE5wVcL35LjZQO0n+3e94GMMsBFyLVOqElnu7nfRYpNT4hw+fNUwQAzW7Yuocm+ktBz4/r/X8iwPsvIRsFL/M4lxEAhhwFlJAkzeOkjz+w//sUMt++VrB7YZ7ZUzRnsKSVgy6ldErR+h9qjqd2JPBBpR1Ch9yNONd/hlIySyQ8+rLzfrsgJY17E17i6fL9VyvYXkq+Onuz3u+3eCJL06HLEoBQNO//C+r9+xyjEtK1XmWMJH/HIgC4c0l+RPrAN/u/pYBvkb9GqSzP7i+eQ2gdrHsTNukzr9HOCPBLhJu+j2YeJKRU1GidgxHOemvnMFv371cQjnd1wks83c/2CyTX8iDFSPa2u0+bIon0dl6xGctHPc5H3r3/9RAaOG1wn/3f40hOakx5/2MNANwo4GfI1My0KMCaOj4AbEfnM+qHbRgvxT8NtYQkIydTzJyH62Vfp8/rD/rvkKY+lxLaFMkLHKn3YjWkkewbzn0NLfG0yOETyEC3hXQ2gjtP9M/epOcsLMn9T43GKgVzKsz5+z4y5iLN+bP/+wGyea1o17rIAYAZwlnA9wgb+1xGxguPeMLevALAncD/SB8LUUe47Z0YPRO/aGJe+wykm/bLDoUT4plZldAEZKDcpUjJ6O4dUj4PAm9A8k6VAnrDrZynt3vOgTVb/rlg58V1+vZFxo+kOX3m/T+JVJSNOe9/LAKAKXIZ4XsfDYwCtgI+V8AowKiGP3uMj3lt7xgDHozbL/AdJGH5FOFllmUnangTMiuploHysRLPixC+/2qKyfe3uieb6qtdROk6WP90nkeRPP9pwIn4eX/z/r+j1zvmvP+xCgD24GYjpXy+KMC8x6+p8hcp0WPXdYnneVo1yltojkooFfwZG1VzKbAtwt+bhx9CCdlzD63ycUs8v6ye8rMUo74/1A680xNNGchdjoz0LpJRtHzPSUhzX1qDoD3ru2iOHR9z3v9YBQD3AZ6DDE1L29pjIe0E4Ff6Z1FCWzN013miHQtfl1e6o6jTUNtRQo+pN/9/GSmhSuAZsN/zBPBm9QrLY4gWsMh3X49dcOduFYn+sUj5Pci4kBAnrwR8Ftn5UMQNgos0ANgDrCPJvpD7UEWmAf6Q3g4T67cnPIK0qP+J9ISoVQC9h2JWA/nAHmQi6F5qqHvpnbqRxmXkf55PVs+4gSTWN6B9VYzRPy9rtFUU+scitHWQvdS+iM/A8CKkwq7QKx8XZQCwB3k1UqLne5DmJRyKzJFZWCAQgOY0VB8NtDvF7H0IiYRGkFntr0P2D3fDyxuYvoTs693TAZbqGDon5sUfkLiXre5xA/gX0pxXBPrHrm0x4Fyk7Duk6mcO0iM0Zj3/RQEAcLyZo5Qm8O3GNZA4BRnglXVp+TCN39XIkpg0GqiKzMl51xh8/mawx+l9+ByyJIgOD7Hpzj+QZe0Nfe/6GLpnphNLIVVVeLzjEjIMrVQQ+sfO86lIR7iP+jGn6GuesxQBoEBGoaRe3Cfwt+WbYo9Xj3oN8p8UNhpoHk1utu7xiD7E2EpslRxaZiEy3+V6pOKDDo2VebjvQnIsW+t7j4lNUAlj/xYkP+Sbhvm8RlaNAujOOD27X0doT58zZ7TvtQgNPGYGvi3KAOA+2IvVE/B1aZphXB7hAacUgC4xD/ccj4Eypd4ceO0YMWZmqC2H8zekE3wy3Xd4GwWwjUZYxyDTRY1eLPr5MQN3aMAZQs/QSwWgf0YUrD+q3rzP+Nu1zEHGjRh1OKbpn0UFAHAO7KeBu2nWbftCx02Q9W8T6Xyu/KCurwzcpJ5vWnWKHfpDxoDuGlgviSyR+Q8yx75G78Z72L0cB3wVqSqzJiIrRS1iSa0Z8dcgORNfNznIKI68X6t5/u8EfkpYb49rH+5xoskxL4sKABiSz9ZwcF7i6+0OSBXp9PyDoxTlHD/Lhh7SkIP/DppNUEXSA5fuqet1XI8M9prgHOYQQ1ULPOhulLERkmg+CxkjUS1wJNVQ7z/NYTD9uIPm7P+80j/j1PN/M5L0NactTRcsOjgTKRYp4hynCAAZqKBbkCFQIeVdpgx7OpFAPaeH3a7l954w3Q77EsgcpCLpwYhjiDdE9gefjwz2ymKI685zDM2FJIHnvRpxfdYBnnJB7qXpwHRkz3HIKsRfke9OeTP+b6O5VxqP8TebcKtGxGO24SsCwGi0Px2Z3xKC9vY9b0U6bieTzz4BO8TPIfPs0zw1ixYORkrk8t4ZXHGe3zLAd9Xrf7tjkEOpmKpjqM9HKEEDy3rgmTFDsTQyc+o6pRySwJL3+/kB0jvDrcBgDpJfIofUiAHzQgWzUMrWovkZSKJ/bgArEAFgjEQCFWQZzN8zgsAuSFngKuS7RPTnnufrLsPeN8cUhuuhV9RLuwkp8Vw8o9ftAsWjwH568LenuUSoTNiI6SQttBlCE16CVAvlOT9g3v9EJEnqG4kAUgxhPRD1nNkvK2U9DNkFUsFP1TYcwN8PeIBFpOonAsDoh/9uZK2dLynsgsBrkAmS2xI+N36Q4GarMf+Lf1RBA0l85fFgu7N69lYv+6cO+IaCViPh9Z+qz/C3+vMzkRLh3RCee4TwEQ9JWugtSBnhqUjnadXxovOiIwZc+yBlznWPowDSF5NH58Du+3EK4vUAu9ZIOBR/Dzz/EQDGkNgkwBcRztCWdoeAQA3ZE/tP4EDCxwgP8pk21FiWAg7Q5shEzTzkNsqJg70zMnrhQmRiay2jQa05RvpOJDl4MM1BZvb/FTUE2yCrIBc4/98I/NxupPJhZFnKcQjPnhcgKDmRyVGkV0rZvfkvkvzNEz9u53CK6sZRzucttTD4yesaAY4GTmMRS/pGABgNAhXgESTJ+3wgCJiBWgz4NdI0MkL4IpFBRAElJBn8pAMIaXJUm8MyaKqnrp9/G4TL/ad65i63Xgp8tmaMFyDD27ZBFr9UEh6+6xHOVcPwWv3dFYdiCL0OewZL6n29BalFXyYHQGC6+w6kxNlHldgqxLyUQJuDUEWotmtpru8M0Q2L2L+vQL9IG/9FHQBwDv7t6gXPCASBsmM4PoksZ98wQTUMk+KyoV0/9tAZZhB2RPIbg4wCSgljXEf4+N8qhfUO5x6H3lOX7qmowd8eGd/8iserd6OFG5H1jh9Fdg2Ebh5L0ixVZBHP14Hb9HMsl6CwBqkr9ny/5AF7A4bHaM6YGrb3P+IA+xHITKL18efirJnPZnudguSQFlnaJwJA65DwBvU2nwkEAXfN4GvVaH2M7FUp/YwCfqE0V1rnpn396AFFASVG7+ltKNVzgVIN+zoGJ8vYateAPwK8Xymfm1p4/SEAYvfvNfqnu0OgEXidI851Tkf2T9+uEclqDvCVBwC8ZkDfpbRfGtgbRfozjYqG2fnrJnrXUMrnRI3AQ6Juu//jNJr5eEZ6LwLAIiDmRdyknvAjhE99HHFC/lOQscEbDznct5D9OaTBxRcF1NQI797HKKCcMPwjSOnk35VuebtjyMnwGVx6aL6G91vqdZczGm33Pe3ZPamRwM4KUC4tFAoEyYjgi0jt+Y+RCqK6c9390Bfj/scBX8E/EbOC9JL8bIjev5sPspLl65XyqQXSUu7ioOM0cnDfc5GXCACvBoE7kd25Vh0UAgKuYXsTkjj7hoLCsDpF7ZD/iPDl3d+gtyNwS45BMyM3DSnZu0HphV0YPVyskuH6XMrtz8hM+885VF7IdjCfTpgB/5dSZYcgJZFZqoWSEYFN4DxM6aYLNFopJfQlNOcRcs6t5HFj0rl/i6R+SjMv1hiwTao4+rKdOgg/V90J7fSuO8/us0ineDT+SaW85oOvjXehtUe8NNL8YgvDs4wXMCN2n4b7ZyYM3KCU0K7ll0jTTxpfap/73cjI304TZO5OAtc4bgm8D9hf6RDX084Cjm4EAcKtH4Mkjd2IrNGnewmwrBqVjyMd1Y0OIqfkdaBgcBaSwH+8BX1T7/B52ITb24G1HOeglHAW3JEp6wFP45+g22uqx+7xWsDnkcm1du/LGc/gfGS42znR+EcA6MRjqiB848dp9g+EJiNdg3Aj0r36O0cBuznUWa6jgSTLbiU96Wge0/3IbuQFhE9EbGf0V0A2dB0AvN45vDXSl9eEGMyn9J7+RA962bmOQYAqel+/rMDm/u6s11VP3I+ZyIa3M5HGw4UtwCD02RiQfwr4Aa3HOTSc6GMEOAH4DP3fhlVydNTu3epIX8bBSNc9ZBtBUXWouwOAK4nVPhEAujCeDQWAHzqKFFrumfRwr0d439/SbD0vO15Wo48G6yxkfk1IFHCkGou0g1NmdDWUyZIIX74vUl47LXE4O6E1XAMwEzhZqa1nWxjlgZwbRtfF74gk0XfvAuDaRUR3K0V0gdJmSePeSNEd+/3LINTm0ikRl4HQbAW2p/ro/ZvuuLq1KZJrObBDw+86XdcgQx8ficY/AkCvDvpOyAyhtTKGo608w/uQ4VrnIm3orrGGbCWHoUC2ttIl42m/0ckA70WkrPU5xwiUnZ9LHqil1Qi+FcmBrJIw3mS8X62iqHlKZX0XeKjPdE+ntMXeGhFs3SUQtIoKLJL8EzKN9KaEjpQT3nTDAcafIFM/kwa14eh5P73/EqOreUzGI5V3H1bdGefctyz64l7XKerAzGeM7/ONADA4MS9iGlJKdkAHHkorD28ussDkPKTj9fnEoak4RrmbBRV2EE7WaCYkCjgD4V/HKx2UlPXU6O+m9M7yLa4zq9FvZfirwG+QKo67cmL4W91f95rfg4zY2DLFs8+iM63KHe9UeuivyJiMFxL/b3Pxt1GPuNGG+nHlZWQxfLfev2vwW20P2xQpR323Rht0aPhdXXkB6ck52wHEejRdEQB6TaWAJFS/r6F1J7xvq0P9HNJQdgnCWz7c5jOUEt46Lf5sRwVMV0phknNQ24FAWamcK/XvqyDjGHZSw7+J47G519RpI1yS439FI6QfIfkLyDa1c9g6UlEa7FPI3CjXYHUCjGlg8LxGB/8CrkJmGr2k/3c90suQ5qyYQ3As0iTmo01KiT/LCd1J6uHiwBZKkb1ZI6RSl86Cez2XICWeDxGTvREABkQJra50xL7OIcrKb7vGzD2cc5GKjf8gqwhvVkBYGPD52s1DMc71y0hDUppBMCP1ADL4bkulkBZrcQjpwqC18o5fVHrsFKXKimD404DAqKFPIsuF6EJfCATcZ5F8wRya015Lnmf9uIL6zMT3llpQhD7jOgVYVw39ThqFrN4CdDpxFlxa7VkFrNPa3PcoEQD6SgmhYeyxwJodhrE+MLDD8pBSIHerYX5MD+2L6u3NDTiYZaWxbkMqdLJuOKslvLVOjVcrT/gRJMfyS2RccxENfztnweSNSsHt5XjxneYJWt3PRgtQ8a3GNEfgi8DxNPsUfHq0OJL7WQbp0F1D6aMN1FlYtk2E16nuJB2FM5CmticYXAVYBIAor6JV6urxHKnh/pJdAkHyQPvGIcxWAHgZmKX/np84MOP0c01B5sCvoH9m8TK7MfhpFMZ/kfHJ5+nnL7rhbxcRuLTEpkji8z1qQHtBD4U6E+3kBY0Y5mgUMFsjTjfKMz2ailTqTGkRFSYNfqlLgEvqzDXIbuZ/RK8/AkDewv21keaVD9B5RUO7w5QMv4uyfrDVJM+ZSCXLL52DbJHVWJ7RkgS2FZSi+QCSX3G9cnoEBiG61e3vcJ9ZqUefO+nx34UUAvy6DahGiQCQm3B/U2QU8H6O59KvSaGtksFpn5MBAEdaGeNvkIa4xxYhw98qeiy1oIcORPZTTBsgGLhdwFn0KJkI7pfe3I9U3v0cKQVuRa1FiQCQy4O9OdLVuC/N5pZuSiSL4OknQe5R4GKleK52jEslYeAWVcchOXRweaQmfl+kvHbikCKDYeiOSw3egvQv/Aaho5LRdpQIAIUBgtWRcQHv5dV1z0U90GmJxyeRKZ/nA5cj+QnX2+/3CIwiSitAXBPppt4L2WswKQBwi2b0Xd2Zj/Q1nIFQhMOYnxUBIErfgGAC0jj1XqRjdmoCDHpRYTMseVCN/h+RWvSZLYxbPMThUUESJFcBdtXo4LVI/mCsOAz/Q2jBc5AqN6LhjwAw1oAgOftkBaQp5u0a6k9J/IwBQon29f3DPMwvIL0JlwF/QerO50Wj3xe9SYLBVKS57C3ADsgC+kk5M/buq1WUcg/SBX+BOgwLE05T1JsIAGPSu2s1NXN5pGFmNz3Q69J6VEPSELRLxqUtxm7XPRxarmd148cjI5GJRn+gYJAcrTAZaRRcA/+02laD40J1KE2PQiqAnkd4/Ss1UryR0SNGIjUYASCG+nqA1kFa57fWP9dFxjgMgusNKQusazSzD0L5TKA5PjrKYMDAJoGej9BCvqa+XpR7hspspLHvLo0M/4t0tifnFfmmmUaJALBIRwYmSyAc8KrIELa1gJWAFZGSwcWVAlhCD1W5xeGvIfN1XkaafV5A9h8/jVTqPIgkqL+Of8idGZM5yLygG4hjdwftOFSRXcUfCXheBg4PIU1UK6ouLafR57KqO5NUl8a3AZOkHs1GZlg9ofpzD3CvGv+nWhj1VhNLowxRRuItyIW4YX2Siqmrof2fvi5rYRAm6uGdhDSgjXN+3lr7FzgHd25KqL0u0qGaNjHUONolNAJ4vR78WKY3OON/rBp/334Ko2gWIsUH17b5vokOAExUHTJnwqLUhQk9esVjxC3Z23DeI1I8EQCiBBzYVlx/co2feVFz9fVcB1FHKWHUP4o0sm3s8SytGWcFJAm8M9LcFUGgv+d1ITIA7QuELSeyCatHqPEf7+iWq0PzGJ3E71SP3ORv1IOcS1wKXxxQsCXZVX21qhIqe17u9zYS77dQvzYHGXA3C/9MeDP2a2pksjLZdyRECTOyZvyPBL5Nc5pomhhAnIFMVx1RDz6pQ2TQIZ8e1SK9EwEgyuAjhmSY3erlG+drjTl3I41rZfzjfw0E1kfm+qzBq5edR+nO+FsJ8VFI9VUN/yhpewbXINvAfJFZqA6F6FGUCABRCipmOP6IDLZLjipIA4F1kc7fDci2OzlK+/NpjYTfQYahhQwXNCB/DBkpsSAa7CgRAKKEihnv7wI/RRKCvmU0BgKrI5vNdogg0JW4JcKnIPP6q4HGv4QkafdCxnLYe0WJEgEgSnAkUAE+hrTpj8sQCSyH5ATeTfebrxZFsemoSwAX6jMwME27jw0HBPZBGq/svaJEiQAQJVjcBSXvRfj9kFp/8zYXRyaAfoFmsjEmh9Ol5NzjtTWS2jswkko+r8uIvRlRIgBE6RIEUCPyTuC6QKPiNvscC5yNjCyIyWH/WawiOwGuQZa5ZzH+FeBgBd5o/KNEAIjStRinPAvYA7g+0Li41SvvQXYBbEP/FuMUWUYc7/1YZH/CsoGA6Rr/w5H1miF0XZQo8RBGCQaBMrKA/k3I9MZQD9O+b2NkENhnGb0ApLSIn7+S3h+roPoCr16HmGb87fuOAE6m2S8QJUoEgCh9AYE9Cc8JuB7uBOB7yBjgjfVnF8XcQMm5Jw3g48jAtJ0Iq/Sx52Fn+GBkbWKkfaJEAIjSdxCYjUygvNAxOo0AXbOu0V2RfMKXFBSstn2s66MZfpvPtKUC6cnAUoTnSOx+LUQqrU6Nxj9KBIAogwSBecC7kL2tI4Q1GtkwsxpSJfRtBQIbZ2xc9ljTy6ThX1YjoWuRZfBZqqSsrHaGRmK/i8Y/SgSAKIMGAaMoDgM+x6vXX6ZJxTGGmyFdxxci+w9qDsgUvX8gafgXRxK1NyG5kPGEjXVwjf8IMnZ5Z7LRcFGiRACI0jMxj38E+D7NAXIhoyNc42ie/97Af4Bzge1oDr+z31EUXbUoxwW5yUgz183Aj2gOzQv1+u1ejCBL03dCFqxE4x8lAkCUoYKAeaW/A17H6O7TRqAO2mjpMrCfUiOXIDtvDVDyHBVYyat5+zV9rQJ8GbgVGeewbsLwh1xHzbnu7yGluM9mANooUdorbtwIFqVHYt7oEkhFygcdAxZa5ePWtJvcCpwJ/B7ZNJUEDnc65TCMfilhiEvqob8faZ6b4tyHkJ3Lre7F00il0Pk0xzDH2T5RIgBEyV1EaYbpwwg1NIWwCZatPF/XYM5Gykd/j3DfzyS+390+1etxxcktbcnopoTkMvYG3qF/N+mk8c0FzYuQvMFjGSOrKFEiAEQZGh1SQ+bZnIhUq5gxzDoKolVT1Ayks/jvSHPZXcjI41aAVEoAT8Pz2ZNeeLuk9jLAVkhJ6+7IFrWk954V9NxrfQmhj05xAC4OdYsSASBKIcRNUH4U+AaygLwVzZOFEqHFz94H3IiMqbhF//1MG1DoRJZClqhvBGwBbAtsAiyd+L5Ox1wY0Bg4XohUVt3P6N3QUaJEAIhSGHGN10rAMQg1ZDRHFk68FRg02kQUrwBPIbTJQwoGTyE7k19B1l7Odz7DOGAxfU0BVkRq9VdG9husov9u5bHX6byJLQmGj6jXf3YLEI0SJQJAlEKKS1+8QaOB1/UACJKGGPrbUezuYfbRO42U/08a/llIN/DxCL0Vvf4oA/XQokTpp5iRrwD/BHZEZtbfRrPzt0bnHLeVYFq/gBlYd1l51fkdyb229ZTvd7+3or8jpISz1MbwV517MR/4ObC5ev4zGL0JLEqUCABRxoQYz23G8zdI5++HkaamZPNUN5Uu5qFXHGAYcX6HmxwuOVFDq+9vlUjuJEIxEBxRw38qMu//EISmsvsSE71RIgBEGdPRgHnTC4DTkWqa/ZGKHjOSJcdjL2LZY90BMgOXZ4AT1OM/GLgjEQHF8s4oA5W4nSnKMIHAvO+FyBar8xB66IPIVqxlnO+vEsa9D9vou0lhc7BuAH4J/BZJRONEO9HjjxIBIMoiKY0EENSRZTNXIYvl90JmDO2ADFJLRhG9oGe6NfjuTCTX6D+GNHH9Vq+HaPij5E1iFVCUvEnFMfImawJv1qhge6Quv5XnTSJC6AUwNJw/3e7iVs7Tfcgi94v1z9kJZyvSPFEiAESJEqKbtK6IWRGZFvoGBYP1gEkBHnq730Gb/0+Of2gljyMTPq/U1y2Mbj5rBWZRouRGIgUUJa9i1UDm1RtF9CQyFO18/b+VaHbobgKsjzRuTUUavHohL+nvfQS4E6lauh24F2kqS54ptww1SpQIAFGidCFuFJCcwvmEvi5zvn8y0rk7nWZH7xSEOpqKdPyOdyKMGlKaOROpxZ+JjFx+CpnE+TTwQptIITmVNHbuRokAECVKHyODWsIAG11jnvcsfT3Q49/tJnnrjG4iixIlAkCUKEOIDpLiNnlB6ymftPm55Pe5OYRo7KNEAIgSpQBRQqy2iRIlIKSNEiVKlCgRAKJEiRIlSgSAKFGiRIkSASBKlChRokQAiBIlSpQoEQCiRIkSJUoEgChRokSJEgEgSpQoUaJEAIgSJUqUKBEAokSJEiVKBIAoUaJEiZIL+X+/g3BvATOHjAAAAABJRU5ErkJggg==';

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
