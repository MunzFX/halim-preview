/* HALIM theme script — shared by Shopify theme and static preview. No dependencies. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------- smooth scrolling (Lenis; native momentum is kept on touch) ---------- */
  let lenis = null;
  if (window.Lenis && !reduced) {
    lenis = new window.Lenis({
      lerp: 0.075,          // lower = longer, softer glide
      wheelMultiplier: 0.9,
      smoothWheel: true,
      autoRaf: true,
      anchors: { offset: -80, duration: 1.4 }
    });
    window.halimLenis = lenis;
  }

  /* ---------- page load ---------- */
  const ready = () => requestAnimationFrame(() => document.body.classList.add('is-loaded'));
  const heroImg = $('.hero__media img');
  if (heroImg && !heroImg.complete) { heroImg.addEventListener('load', ready, { once: true }); setTimeout(ready, 1800); }
  else ready();

  /* ---------- announcement rotation ---------- */
  const msgs = $$('.announce__msg');
  if (msgs.length > 1 && !reduced) {
    let i = 0;
    setInterval(() => {
      msgs[i].setAttribute('aria-hidden', 'true');
      i = (i + 1) % msgs.length;
      msgs[i].setAttribute('aria-hidden', 'false');
    }, 4500);
  }

  /* ---------- header: border, hide on scroll down, show on up ---------- */
  const header = $('[data-header]');
  let lastY = scrollY;
  const onHeader = () => {
    const y = scrollY;
    header.classList.toggle('is-scrolled', y > 8);
    if (!reduced) header.classList.toggle('is-hidden', y > 480 && y > lastY && !document.body.classList.contains('menu-open'));
    lastY = y;
  };

  /* ---------- mobile drawer ---------- */
  const drawer = $('[data-drawer]');
  const openBtn = $('[data-menu-open]');
  if (drawer && openBtn) {
    $$('.drawer__nav a', drawer).forEach((a, i) => a.style.setProperty('--i', i));
    const open = () => {
      drawer.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => drawer.classList.add('is-open')));
      openBtn.setAttribute('aria-expanded', 'true');
      document.body.classList.add('menu-open');
      document.body.style.overflow = 'hidden';
      if (lenis) lenis.stop();
      $('[data-menu-close]', drawer).focus();
    };
    const close = () => {
      drawer.classList.remove('is-open');
      openBtn.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('menu-open');
      document.body.style.overflow = '';
      if (lenis) lenis.start();
      setTimeout(() => { drawer.hidden = true; }, 550);
      openBtn.focus();
    };
    openBtn.addEventListener('click', open);
    $('[data-menu-close]', drawer).addEventListener('click', close);
    drawer.addEventListener('click', e => { if (e.target === drawer) close(); });
    $$('a', drawer).forEach(a => a.addEventListener('click', close));
    addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) close(); });
  }

  /* ---------- split headings into words ---------- */
  $$('[data-split]').forEach(el => {
    let w = 0;
    const walk = node => {
      [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(' '); return; }
            const outer = document.createElement('span'); outer.className = 'split-word';
            const inner = document.createElement('span'); inner.textContent = part;
            inner.style.setProperty('--w', w++);
            outer.append(inner); frag.append(outer);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      });
    };
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    walk(el);
    $$('.split-word', el).forEach(s => s.setAttribute('aria-hidden', 'true'));
  });

  /* ---------- reveal on scroll ---------- */
  const targets = $$('[data-reveal], [data-reveal-img], [data-split], .arabic, .values__list > div, .help__item');
  // stagger siblings that share a parent
  [['.grid', '[data-reveal-img]'], ['.help__grid', '.help__item'], ['.values__list', ':scope > div'], ['.colours__list', 'li']].forEach(([p, c]) => {
    $$(p).forEach(parent => $$(c, parent).forEach((el, i) => el.style.setProperty('--d', `${i * 0.09}s`)));
  });
  if (reduced || !('IntersectionObserver' in window)) targets.forEach(t => t.classList.add('is-in'));
  else {
    // clipped elements report no intersection, so watch their parent instead
    const map = new Map();
    const io = new IntersectionObserver(entries => entries.forEach(en => {
      if (!en.isIntersecting) return;
      (map.get(en.target) || []).forEach(t => t.classList.add('is-in'));
      io.unobserve(en.target);
    }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    targets.forEach(t => {
      const clipped = t.matches('[data-reveal-img], .arabic');
      const node = clipped ? t.parentElement : t;
      if (!map.has(node)) map.set(node, []);
      map.get(node).push(t);
      io.observe(node);
    });
  }

  /* ---------- scroll-linked: hero parallax + image parallax ---------- */
  const heroCopy = $('.hero__copy');
  const para = $$('[data-parallax]').map(el => ({ el, img: $('img', el), k: parseFloat(el.dataset.parallax) || 0.1 }));
  const cards = $$('.collection .grid > .card');
  let ticking = false;
  const onScroll = () => {
    onHeader();
    if (reduced || ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const vh = innerHeight;
      if (heroImg && scrollY < vh * 1.2) {
        heroImg.style.translate = `0 calc(-6% + ${scrollY * 0.3}px)`;
        if (heroCopy && innerWidth > 760) {
          heroCopy.style.translate = `0 ${scrollY * 0.35}px`;
          heroCopy.style.opacity = String(Math.max(0, 1 - scrollY / (vh * 0.75)));
        }
      }
      if (innerWidth > 1080) cards.forEach((c, i) => {
        const r = c.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) return;
        const p = (r.top + r.height / 2 - vh / 2) / vh;
        c.style.translate = `0 ${p * (i % 2 ? 70 : 30)}px`;
      });
      para.forEach(({ el, img, k }) => {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh) return;
        const p = Math.max(-1, Math.min(1, (r.top + r.height / 2 - vh / 2) / vh)); // 1 below → -1 above
        img.style.translate = `0 ${-(1 + p) / 2 * k * 100}%`;
      });
      ticking = false;
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- logo marquee: constant drift, boosted by scroll speed ---------- */
  $$('[data-marquee]').forEach(track => {
    const base = parseFloat(track.dataset.speed) || 50;
    const dir = track.dataset.direction === 'right' ? 1 : -1;
    const group = track.firstElementChild;
    let x = 0, boost = 0, last = performance.now(), prevY = scrollY, visible = true;
    new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(track);
    if (reduced) return;
    const tick = now => {
      const dt = Math.min(64, now - last) / 1000; last = now;
      const dy = scrollY - prevY; prevY = scrollY;
      boost += (Math.min(1200, Math.abs(dy) / Math.max(dt, .001)) * .35 - boost) * .08;
      if (visible) {
        const w = group.offsetWidth;
        const sign = dy < 0 ? -1 : 1;
        x += dir * (base + boost) * dt * (dy === 0 ? 1 : sign);
        if (x <= -w) x += w; else if (x > 0) x -= w;
        track.style.transform = `translate3d(${x}px,0,0)`;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  /* ---------- magnetic primary buttons ---------- */
  if (fine && !reduced) {
    $$('[data-magnetic]').forEach(btn => {
      btn.addEventListener('pointermove', e => {
        const r = btn.getBoundingClientRect();
        const x = (e.clientX - r.left - r.width / 2) / r.width;
        const y = (e.clientY - r.top - r.height / 2) / r.height;
        btn.style.translate = `${x * 8}px ${y * 6}px`;
      });
      btn.addEventListener('pointerleave', () => { btn.style.translate = ''; });
    });
  }

  /* ---------- image swap helper ---------- */
  const swapImg = (img, src, srcset, alt) => {
    if (!img || img.getAttribute('src') === src) return;
    const pre = new Image(); if (srcset) pre.srcset = srcset; pre.sizes = img.sizes || ''; pre.src = src;
    img.style.opacity = '0';
    pre.decode().catch(() => {}).then(() => {
      img.src = src; if (srcset) img.srcset = srcset; if (alt) img.alt = alt;
      requestAnimationFrame(() => { img.style.opacity = ''; });
    });
  };

  /* ---------- product card swatches (hover previews, click selects) ---------- */
  $$('[data-card]').forEach(card => {
    const img = $('[data-card-img]', card) || $('.card__media img:not(.card__alt)', card);
    const sws = $$('.sw', card);
    if (!img || !sws.length) return;
    const set = (sw, commit) => {
      if (commit) sws.forEach(s => s.setAttribute('aria-checked', String(s === sw)));
      swapImg(img, sw.dataset.img, sw.dataset.srcset, sw.dataset.alt);
      const link = sw.dataset.url && $('.card__media', card);
      if (commit && link) { link.href = sw.dataset.url; $$('.card__title a', card).forEach(a => a.href = sw.dataset.url); }
    };
    sws.forEach(sw => {
      sw.addEventListener('click', () => set(sw, true));
      if (fine) sw.addEventListener('pointerenter', () => set(sw, false));
    });
    card.addEventListener('pointerleave', () => { const cur = sws.find(s => s.getAttribute('aria-checked') === 'true'); if (cur) set(cur, false); });
  });

  /* ---------- colour story: wipe between images ---------- */
  $$('[data-colours]').forEach(sec => {
    const frame = $('.colours__media', sec);
    const btns = $$('[data-colour]', sec);
    let busy = false, queued = null;
    const go = btn => {
      btns.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      const base = $('img:not(.is-next)', frame);
      if (base.getAttribute('src') === btn.dataset.img) return;
      if (busy) { queued = btn; return; }
      busy = true;
      const next = document.createElement('img');
      next.className = 'is-next'; next.alt = btn.dataset.alt || ''; next.src = btn.dataset.img;
      if (btn.dataset.srcset) { next.srcset = btn.dataset.srcset; next.sizes = base.sizes; }
      frame.append(next);
      next.decode().catch(() => {}).then(() => {
        requestAnimationFrame(() => next.classList.add('is-on'));
        setTimeout(() => {
          base.remove(); next.classList.remove('is-next', 'is-on');
          busy = false;
          if (queued) { const q = queued; queued = null; go(q); }
        }, reduced ? 0 : 920);
      });
    };
    btns.forEach(btn => {
      btn.addEventListener('click', () => go(btn));
      if (fine) btn.addEventListener('pointerenter', () => go(btn));
      new Image().src = btn.dataset.img; // warm cache
    });
  });

  /* ---------- 3D emblem, loaded when near ---------- */
  const stage = $('[data-emblem]');
  if (stage && stage.dataset.module) {
    const io3 = new IntersectionObserver(([en]) => {
      if (!en.isIntersecting) return;
      io3.disconnect();
      const s = document.createElement('script');
      s.src = stage.dataset.module; s.async = true;
      s.onload = () => {
        const src = $('svg.name__src', stage);
        if (window.HalimEmblem && src) window.HalimEmblem.mount(stage, src.outerHTML);
      };
      document.head.append(s);
    }, { rootMargin: '400px' });
    io3.observe(stage);
  }

  /* ---------- newsletter (static preview only; Shopify posts the form natively) ---------- */
  const form = $('[data-news]') || $('.news__form');
  if (form) {
    const msg = $('[data-news-msg]', form);
    const email = form.querySelector('input[type=email]');
    const consent = form.querySelector('input[type=checkbox]');
    form.addEventListener('submit', e => {
      msg.classList.remove('is-error');
      if (!email.validity.valid) {
        e.preventDefault(); email.setAttribute('aria-invalid', 'true');
        msg.textContent = 'Please enter a valid email address, like name@example.com.';
        msg.classList.add('is-error'); email.focus(); return;
      }
      email.removeAttribute('aria-invalid');
      if (consent && !consent.checked) {
        e.preventDefault();
        msg.textContent = 'Please tick the box to agree to receive emails.';
        msg.classList.add('is-error'); consent.focus(); return;
      }
      if (form.hasAttribute('data-static')) {
        e.preventDefault();
        msg.textContent = 'Thank you. Sign-up opens at launch.';
        form.reset();
      }
    });
  }
})();
