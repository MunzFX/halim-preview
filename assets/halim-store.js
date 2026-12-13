/* HALIM store interactions: cart drawer, quick add, search, size finder.
   On Shopify it uses the real AJAX cart and predictive search.
   In the static preview (body[data-store="preview"]) it uses a local demo cart. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const body = document.body;
  const PREVIEW = body.dataset.store === 'preview';
  const CUR = body.dataset.currency || 'CAD';
  const money = cents => cents == null ? '—' : new Intl.NumberFormat('en-CA', { style: 'currency', currency: CUR }).format(cents / 100);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- network: every request has a timeout and one retry for reads ---------- */
  const request = async (url, opts = {}, { timeout = 8000, retries = 0 } = {}) => {
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeout);
      try {
        const r = await fetch(url, { ...opts, signal: ctrl.signal });
        clearTimeout(t);
        if (r.status === 429 && attempt < 2) { await new Promise(res => setTimeout(res, 800 * (attempt + 1))); continue; } // rate limited: back off
        return r;
      } catch (err) {
        clearTimeout(t);
        if (attempt < retries) continue;
        throw new Error(err.name === 'AbortError' ? 'The connection timed out. Please try again.' : 'We could not reach the store. Check your connection and try again.');
      }
    }
  };

  /* ---------- toast ---------- */
  const toastEl = $('[data-toast]');
  let toastT;
  const toast = msg => {
    if (!toastEl) return;
    toastEl.textContent = msg; toastEl.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('is-on'), 3200);
  };
  window.halimToast = toast;

  /* ---------- overlay helper (open/close, focus, escape, smooth-scroll pause) ---------- */
  let lastFocus = null;
  const openLayer = (el, focusSel) => {
    if (!el) return;
    lastFocus = document.activeElement;
    el.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
    document.documentElement.style.overflow = 'hidden';
    window.halimLenis?.stop();
    setTimeout(() => ($(focusSel || '[data-close]', el) || el).focus({ preventScroll: true }), 60);
  };
  const closeLayer = el => {
    if (!el || el.hidden) return;
    el.classList.remove('is-open');
    setTimeout(() => {
      el.hidden = true;
      if (!$('.side.is-open, .qv.is-open, .finder-overlay.is-open')) {
        document.documentElement.style.overflow = '';
        window.halimLenis?.start();
      }
    }, 450);
    lastFocus?.focus?.({ preventScroll: true });
  };
  $$('.side, .qv, .finder-overlay').forEach(layer => {
    layer.addEventListener('click', e => { if (e.target === layer || e.target.closest('[data-close]')) closeLayer(layer); });
  });
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    $$('.side.is-open, .qv.is-open, .finder-overlay.is-open').forEach(closeLayer);
  });

  /* ---------- cart backends ---------- */
  const LS = 'halim-preview-cart';
  const previewCart = {
    read() { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } },
    write(items) { try { localStorage.setItem(LS, JSON.stringify(items)); } catch {} },
    async get() {
      const items = this.read();
      const total = items.reduce((t, i) => t + (i.price || 0) * i.quantity, 0);
      return { items, item_count: items.reduce((t, i) => t + i.quantity, 0), total_price: items.some(i => i.price == null) ? null : total };
    },
    async add(v) {
      const items = this.read();
      const hit = items.find(i => i.key === v.key);
      if (hit) hit.quantity += v.quantity; else items.push(v);
      this.write(items); return this.get();
    },
    async change(key, quantity) {
      let items = this.read();
      items = quantity > 0 ? items.map(i => i.key === key ? { ...i, quantity } : i) : items.filter(i => i.key !== key);
      this.write(items); return this.get();
    }
  };
  const shopifyCart = {
    async get() { return (await request(`${body.dataset.cartUrl}.js`, { headers: { Accept: 'application/json' } }, { retries: 1 })).json(); },
    async add(v) {
      const r = await request(`${body.dataset.cartAddUrl}.js`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ items: [{ id: v.id, quantity: v.quantity }] })
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.description || 'Could not add to bag.'); }
      return this.get();
    },
    async change(key, quantity) {
      const r = await request(`${body.dataset.cartChangeUrl}.js`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: key, quantity })
      });
      if (!r.ok) throw new Error('That change could not be saved. Please try again.');
      return r.json();
    }
  };
  const cart = PREVIEW ? previewCart : shopifyCart;

  /* ---------- cart drawer ---------- */
  const drawer = $('[data-cart-drawer]');
  const itemsEl = $('[data-cart-items]');
  const renderCart = c => {
    $$('[data-cart-count]').forEach(n => { n.textContent = c.item_count; n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); });
    $$('[data-open-cart]').forEach(a => a.setAttribute('aria-label', `Bag, ${c.item_count} item${c.item_count === 1 ? '' : 's'}`));
    const label = $('[data-cart-count-label]'); if (label) label.textContent = c.item_count ? `(${c.item_count})` : '';
    const foot = $('[data-cart-foot]');
    if (!itemsEl) return;
    if (!c.items.length) {
      itemsEl.innerHTML = `<div class="side__empty"><p>Your bag is empty.</p><a class="btn btn--ink" href="${PREVIEW ? '#collection' : '/collections/all'}" data-close>Shop the collection</a></div>`;
      if (foot) foot.hidden = true; return;
    }
    if (foot) foot.hidden = false;
    itemsEl.innerHTML = c.items.map(i => {
      const title = i.product_title || i.title;
      const variant = i.variant_title && i.variant_title !== 'Default Title' ? i.variant_title : '';
      const img = i.image ? (PREVIEW ? i.image : i.image + (i.image.includes('?') ? '&' : '?') + 'width=200') : '';
      const price = PREVIEW ? (i.price == null ? 'Price TBC' : money(i.price * i.quantity)) : money(i.final_line_price);
      return `<div class="cline" data-key="${esc(i.key)}">
        ${img ? `<img src="${esc(img)}" alt="" width="84" height="105" loading="lazy">` : '<span></span>'}
        <div>
          <p class="cline__title">${esc(title)}</p>
          ${variant ? `<p class="cline__meta">${esc(variant)}</p>` : ''}
          <div class="qty" role="group" aria-label="Quantity for ${esc(title)}">
            <button type="button" data-qty="-1" aria-label="Decrease quantity">−</button>
            <span>${i.quantity}</span>
            <button type="button" data-qty="1" aria-label="Increase quantity">+</button>
          </div>
          <div><button type="button" class="cline__remove" data-remove>Remove</button></div>
        </div>
        <p class="cline__price">${esc(price)}</p>
      </div>`;
    }).join('');
    const sub = $('[data-cart-subtotal]');
    if (sub) sub.textContent = c.total_price == null ? 'At checkout' : money(c.total_price);
  };
  const refresh = async () => { try { renderCart(await cart.get()); } catch (err) { if (!PREVIEW) console.warn('[HALIM] cart refresh failed:', err.message); } };
  itemsEl?.addEventListener('click', async e => {
    const line = e.target.closest('.cline'); if (!line) return;
    const key = line.dataset.key;
    const cur = parseInt($('.qty span', line)?.textContent || '1', 10);
    try {
      if (e.target.closest('[data-qty]')) renderCart(await cart.change(key, Math.max(0, cur + parseInt(e.target.closest('[data-qty]').dataset.qty, 10))));
      if (e.target.closest('[data-remove]')) renderCart(await cart.change(key, 0));
    } catch (err) { toast(err.message); }
  });
  $$('[data-open-cart]').forEach(a => a.addEventListener('click', async e => { e.preventDefault(); await refresh(); openLayer(drawer); }));
  $('[data-checkout-form]')?.addEventListener('submit', e => {
    if (PREVIEW) { e.preventDefault(); toast('Checkout opens once the Shopify store is connected.'); }
  });
  $('[data-view-cart]')?.addEventListener('click', e => { if (PREVIEW) { e.preventDefault(); toast('The full bag page comes with the Shopify store.'); } });
  refresh();

  /* ---------- quick view / quick add ---------- */
  const qv = $('[data-quickview]');
  const qvImg = $('[data-qv-img]'), qvTitle = $('[data-qv-title]'), qvPrice = $('[data-qv-price]');
  const qvOpts = $('[data-qv-options]'), qvAdd = $('[data-qv-add]'), qvMsg = $('[data-qv-msg]'), qvLink = $('[data-qv-link]');
  const isColour = n => /^colou?r$/i.test(n);
  let current = null, sel = {};

  const productOf = card => { try { return JSON.parse($('[data-card-json]', card).textContent); } catch { return null; } };
  const variants = p => p.variants || (() => {   // demo: build every combination
    const [a, b] = p.options;
    return a.values.flatMap((av, ai) => (b ? b.values : [null]).map(bv => ({
      id: `${p.title}|${av}|${bv}`, options: b ? [av, bv] : [av], available: true, price: null, image: (p.images || [])[ai] || p.image
    })));
  })();
  const match = () => variants(current).find(v => current.options.every((o, i) => sel[o.name] === v.options[i]));
  const availableFor = (name, value) => variants(current).some(v => v.available && current.options.every((o, i) =>
    o.name === name ? v.options[i] === value : (!sel[o.name] || v.options[i] === sel[o.name])));

  const drawQV = () => {
    const p = current;
    qvOpts.innerHTML = p.options.filter(o => !(o.values.length === 1 && o.values[0] === 'Default Title')).map(o => {
      if (o.values.length === 1) return `<p class="qv__single"><b>${esc(o.name)}</b>${esc(o.values[0])}</p>`;
      return `<fieldset class="qv__opt">
        <legend>${esc(o.name)}<span>${sel[o.name] ? esc(sel[o.name]) : ''}</span></legend>
        <div class="qv__row" role="radiogroup" aria-label="${esc(o.name)}" data-row="${esc(o.name)}">
          ${o.values.map(v => {
            const on = sel[o.name] === v, ok = availableFor(o.name, v);
            if (isColour(o.name)) {
              const sw = $$('.sw', p._card || document).find(s => s.dataset.value === v);
              const c = sw ? sw.style.getPropertyValue('--c') : '#cfc7ba';
              return `<button type="button" class="sw" role="radio" aria-checked="${on}" aria-label="${esc(v)}" style="--c:${c}" data-opt="${esc(o.name)}" data-val="${esc(v)}" ${ok ? '' : 'disabled'}></button>`;
            }
            return `<button type="button" class="chip" role="radio" aria-checked="${on}" data-opt="${esc(o.name)}" data-val="${esc(v)}" ${ok ? '' : 'disabled'}>${esc(v)}</button>`;
          }).join('')}
        </div>
      </fieldset>`;
    }).join('');
    const v = match();
    const needSize = p.options.find(o => !sel[o.name]);
    qvAdd.disabled = !!v && !v.available;
    qvAdd.textContent = !v ? (needSize ? `Select a ${needSize.name.toLowerCase()}` : 'Unavailable') : v.available ? 'Add to bag' : 'Sold out';
    const img = (v && v.image) || (sel.Colour || sel.Color ? variants(p).find(x => x.options.includes(sel.Colour || sel.Color))?.image : null) || p.image;
    if (img && qvImg.getAttribute('src') !== img) { qvImg.style.opacity = '0'; qvImg.onload = () => { qvImg.style.opacity = ''; }; qvImg.src = img; }
    qvImg.alt = `${p.title}${sel.Colour || sel.Color ? ', ' + (sel.Colour || sel.Color) : ''}`;
    qvPrice.textContent = (v && v.price) || p.price || 'Price to be confirmed';
  };
  qvOpts?.addEventListener('click', e => {
    const b = e.target.closest('[data-opt]'); if (!b || b.disabled) return;
    sel[b.dataset.opt] = b.dataset.val; qvMsg.textContent = ''; drawQV();
  });
  const openQV = (card, preset = {}) => {
    const p = productOf(card); if (!p || !qv) return;
    p._card = card; current = p; sel = {};
    p.options.forEach(o => { if (o.values.length === 1) sel[o.name] = o.values[0]; });
    const chosen = $('.sw[aria-checked="true"]', card);
    const colourOpt = p.options.find(o => isColour(o.name));
    if (colourOpt && chosen) sel[colourOpt.name] = chosen.dataset.value || chosen.getAttribute('aria-label');
    Object.assign(sel, preset);
    qvTitle.textContent = p.title;
    if (qvLink) { qvLink.hidden = !p.url; if (p.url) qvLink.href = p.url; }
    qvMsg.textContent = '';
    drawQV(); openLayer(qv, '[data-qv-options] button:not([disabled])');
  };
  qvAdd?.addEventListener('click', async () => {
    const v = match();
    if (!v) {
      const missing = current.options.find(o => !sel[o.name]);
      if (missing) {
        qvMsg.textContent = `Please choose a ${missing.name.toLowerCase()}.`;
        const row = $(`[data-row="${CSS.escape(missing.name)}"]`, qvOpts);
        row?.classList.remove('is-shake'); void row?.offsetWidth; row?.classList.add('is-shake');
        $('button:not([disabled])', row)?.focus();
      }
      return;
    }
    qvAdd.disabled = true; qvAdd.textContent = 'Adding…';
    try {
      const c = await cart.add(PREVIEW
        ? { key: v.id, title: current.title, variant_title: v.options.join(' / '), image: v.image || current.image, price: null, quantity: 1 }
        : { id: v.id, quantity: 1 });
      renderCart(c); closeLayer(qv);
      setTimeout(() => openLayer(drawer), 380);
    } catch (err) { qvMsg.textContent = err.message; drawQV(); }
  });
  $('[data-qv-guide]')?.addEventListener('click', () => closeLayer(qv));

  $$('[data-card]').forEach(card => {
    $('[data-quick-add]', card)?.addEventListener('click', e => { e.preventDefault(); openQV(card); });
    // preview cards have no product page yet: open quick view instead
    $$('[data-demo-link]', card).forEach(a => a.addEventListener('click', e => { e.preventDefault(); openQV(card); }));
  });
  // "Shop the button-front" in the colour story opens that product with the chosen colour
  $$('[data-open-product]').forEach(btn => btn.addEventListener('click', e => {
    const card = $$('[data-card]').find(c => productOf(c)?.title === btn.dataset.openProduct);
    if (!card || (!PREVIEW && productOf(card)?.url)) return;
    e.preventDefault();
    const picked = $('[data-colour][aria-pressed="true"]');
    const p = productOf(card), co = p.options.find(o => isColour(o.name));
    openQV(card, co && picked ? { [co.name]: picked.textContent.trim() } : {});
  }));

  /* ---------- search ---------- */
  const search = $('[data-search]'), sInput = $('[data-search-input]'), sResults = $('[data-search-results]');
  $$('[data-open-search]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); openLayer(search, '[data-search-input]'); }));
  let sT;
  const showResults = list => {
    sResults.innerHTML = list.length ? list.map((r, i) => `<li>${r.card
      ? `<button type="button" data-hit="${i}"><img src="${esc(r.image)}" alt="" loading="lazy"><span><span class="cline__title">${esc(r.title)}</span><span class="cline__meta" style="display:block">${esc(r.price || 'Price to be confirmed')}</span></span></button>`
      : `<a href="${esc(r.url)}"><img src="${esc(r.image || '')}" alt="" loading="lazy"><span><span class="cline__title">${esc(r.title)}</span><span class="cline__meta" style="display:block">${esc(r.price || '')}</span></span></a>`}</li>`).join('')
      : `<li><p>No thobes match “${esc(sInput.value)}”.</p></li>`;
    sResults._hits = list;
  };
  sInput?.addEventListener('input', () => {
    clearTimeout(sT);
    const q = sInput.value.trim();
    if (!q) { sResults.innerHTML = ''; return; }
    sT = setTimeout(async () => {
      if (PREVIEW) {
        const words = q.toLowerCase().split(/\s+/);
        const hits = $$('[data-card]').map(card => ({ card, p: productOf(card) })).filter(x => x.p)
          .filter(({ p }) => words.every(w => [p.title, ...p.options.flatMap(o => o.values)].join(' ').toLowerCase().includes(w)))
          .map(({ card, p }) => ({ card, title: p.title, image: p.image, price: p.price }));
        showResults(hits);
      } else {
        try {
          const r = await request(`${body.dataset.searchUrl}.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=6`);
          const j = await r.json();
          showResults((j.resources?.results?.products || []).map(p => ({ title: p.title, url: p.url, image: p.image, price: p.price ? money(Math.round(parseFloat(p.price) * 100)) : '' })));
        } catch (err) { sResults.innerHTML = `<li><p>${esc(err.message)}</p></li>`; }
      }
    }, 160);
  });
  sResults?.addEventListener('click', e => {
    const b = e.target.closest('[data-hit]'); if (!b) return;
    const hit = sResults._hits[+b.dataset.hit];
    closeLayer(search); setTimeout(() => openQV(hit.card), 300);
  });
  $('[data-search-form]')?.addEventListener('submit', e => {
    if (PREVIEW) { e.preventDefault(); sResults.querySelector('[data-hit]')?.click(); }
  });

  /* ---------- preview-only links ---------- */
  if (PREVIEW) {
    $$('[data-account]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); toast('Customer accounts open when the store launches.'); }));
    $$('a[href="#policies"]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); toast('Store policies are added in the next stage.'); }));
  }

  /* ---------- size guide: units + finder ---------- */
  $$('[data-size-guide]').forEach(sec => {
    const rows = $$('[data-size-row]', sec);
    $$('[data-unit]', sec).forEach(btn => btn.addEventListener('click', () => {
      $$('[data-unit]', sec).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      const inch = btn.dataset.unit === 'in';
      const ul = $('[data-unit-label]', sec); if (ul) ul.textContent = ul.textContent.replace(/\b(cm|in)$/, inch ? 'in' : 'cm');
      $$('[data-cm]', sec).forEach(c => { const v = parseFloat(c.dataset.cm); c.textContent = inch ? (v / 2.54).toFixed(1).replace(/\.0$/, '') : v; });
    }));
    const cmRow = $('[data-height-cm]', sec), ftRow = $('[data-height-ftin]', sec);
    let mode = 'cm';
    $$('[data-height-unit]', sec).forEach(btn => btn.addEventListener('click', () => {
      mode = btn.dataset.heightUnit;
      $$('[data-height-unit]', sec).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      cmRow.hidden = mode !== 'cm'; ftRow.hidden = mode === 'cm';
      $('input', mode === 'cm' ? cmRow : ftRow).focus();
    }));
    const out = $('[data-finder-result]', sec);
    $('[data-finder]', sec)?.addEventListener('submit', e => {
      e.preventDefault();
      let cm;
      if (mode === 'cm') cm = parseFloat($('input', cmRow).value);
      else { const [ft, inch] = $$('input', ftRow).map(i => parseFloat(i.value) || 0); cm = (ft * 12 + inch) * 2.54; }
      rows.forEach(r => r.classList.remove('is-match'));
      if (!cm || cm < 120 || cm > 230) { out.textContent = 'Please enter a height between 120 and 230 cm (4 ft to 7 ft 6 in).'; return; }
      let row = rows.find(r => cm >= +r.dataset.min && cm < +r.dataset.max);
      let note = '';
      if (!row && rows.length) {
        const lo = rows[0], hi = rows[rows.length - 1];
        row = cm < +lo.dataset.min ? lo : hi;
        note = ' This is the closest size we offer, so check the length in the chart.';
      }
      if (!row) return;
      row.classList.add('is-match');
      out.innerHTML = `We recommend size <strong>${esc(row.dataset.label)}</strong>.${note}`;
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  });
})();
