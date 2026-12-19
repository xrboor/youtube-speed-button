(function () {
  'use strict';

  let state = normalizeSettings({});
  let saveTimer = null;

  const listEl = document.getElementById('speed-list');
  const previewEl = document.getElementById('preview');
  const previewBar = document.getElementById('preview-bar');
  const previewSpeeds = document.getElementById('preview-speeds');
  const addForm = document.getElementById('add-form');
  const addInput = document.getElementById('add-input');
  const addBtn = document.getElementById('add-btn');
  const addMeasure = document.getElementById('add-measure');
  const addSuffix = document.getElementById('add-suffix');
  const segButtons = [...document.querySelectorAll('[data-persist]')];
  const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];
  const langButtons = [...document.querySelectorAll('[data-lang]')];
  const prefsBtn = document.getElementById('prefs-btn');
  const prefsDialog = document.getElementById('prefs');
  const confirmDialog = document.getElementById('confirm');
  const resetBtn = document.getElementById('reset-btn');
  const resetOk = document.getElementById('reset-ok');
  const orderBtn = document.getElementById('order-btn');
  const orderMenu = document.getElementById('order-menu');
  const orderItems = [...orderMenu.querySelectorAll('[data-order]')];

  // ---------- 文言 ----------

  let appliedLang = null;

  function applyTexts() {
    document.documentElement.lang = resolveLang(state.lang);
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = msg(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = msg(el.dataset.i18nPlaceholder);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', msg(el.dataset.i18nAria));
    });
    document.title = msg('optionsTitle');
  }

  // 言語が変わったときだけ文言を読み直してから描く
  function renderWithTexts(done) {
    if (state.lang === appliedLang) {
      render();
      if (done) done();
      return;
    }
    const lang = state.lang;
    loadMessages(lang, () => {
      appliedLang = lang;
      applyTexts();
      render();
      if (done) done();
    });
  }

  // ---------- 保存（変更のたびに自動） ----------

  function commit() {
    state = normalizeSettings(state);
    renderWithTexts();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveSettings(state);
    }, 400);
  }

  function isPinned(speed) {
    return state.pinned.some((p) => sameSpeed(p, speed));
  }

  // ---------- 描画 ----------

  function svg(tag, attrs, children = []) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    children.forEach((c) => el.appendChild(c));
    return el;
  }

  function renderList() {
    listEl.textContent = '';
    state.speeds.forEach((speed) => {
      const li = document.createElement('li');
      li.className = 'row';
      li.dataset.speed = String(speed);

      // 並べ替えのつまみ（ドラッグ、または上下キー）
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'grip';
      grip.setAttribute('aria-label', msg('dragAria', [formatLabel(speed)]));
      grip.appendChild(dots());
      grip.addEventListener('pointerdown', (e) => startDrag(e, li));
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        moveBy(speed, e.key === 'ArrowUp' ? -1 : 1);
      });

      // 行全体がトグル（押せる面積を広く）
      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'row-main';
      main.setAttribute('role', 'switch');
      main.setAttribute('aria-checked', String(isPinned(speed)));
      // 見出しは置かず、上の見本がその場で変わることで意味を示す。読み上げ用にだけ名前を付ける
      main.setAttribute('aria-label', `${formatLabel(speed)} ${msg('pinnedColumn')}`);

      const label = document.createElement('span');
      label.className = 'row-speed';
      label.textContent = formatLabel(speed);

      const sw = document.createElement('span');
      sw.className = 'switch';

      main.append(label, sw);
      main.addEventListener('click', () => {
        state.pinned = isPinned(speed)
          ? state.pinned.filter((p) => !sameSpeed(p, speed))
          : state.pinned.concat(speed);
        commit();
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.disabled = state.speeds.length <= 1;
      remove.setAttribute('aria-label', msg('removeAria', [formatLabel(speed)]));
      remove.appendChild(
        svg('svg', { viewBox: '0 0 16 16', fill: 'none' }, [svg('path', { d: 'M4 4l8 8M12 4l-8 8' })])
      );
      remove.addEventListener('click', () => {
        state.speeds = state.speeds.filter((s) => !sameSpeed(s, speed));
        state.pinned = state.pinned.filter((p) => !sameSpeed(p, speed));
        commit();
      });

      li.append(grip, main, remove);
      listEl.appendChild(li);
    });
  }

  function dots() {
    const circles = [];
    [3, 8, 13].forEach((y) => [3, 7].forEach((x) => circles.push(svg('circle', { cx: x, cy: y, r: 1.3 }))));
    return svg('svg', { viewBox: '0 0 10 16' }, circles);
  }

  // ---------- 並べ替え ----------

  function moveBy(speed, delta) {
    const i = state.speeds.findIndex((s) => sameSpeed(s, speed));
    const j = i + delta;
    if (i < 0 || j < 0 || j >= state.speeds.length) return;
    const next = state.speeds.slice();
    [next[i], next[j]] = [next[j], next[i]];
    state.speeds = next;
    state.order = 'custom';
    commit();
    listEl.querySelector(`.row[data-speed="${speed}"] .grip`).focus();
  }

  // 行の位置が変わるときに、元の位置からすべらせる
  // 並び順の切り替えでは行が描き直されるので、要素ではなく速度で前後を対応させる
  function animateRows(mutate) {
    const before = new Map([...listEl.children].map((r) => [r.dataset.speed, r.getBoundingClientRect().top]));
    mutate();
    [...listEl.children].forEach((r) => {
      if (r.classList.contains('dragging') || !before.has(r.dataset.speed)) return;
      const dy = before.get(r.dataset.speed) - r.getBoundingClientRect().top;
      if (!dy) return;
      r.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
        duration: 160,
        easing: 'ease-out',
      });
    });
  }

  function startDrag(e, li) {
    if (e.button !== 0) return;
    e.preventDefault();
    li.classList.add('dragging');

    // 行をDOM上で動かすとポインターの捕捉が外れるので、window で受ける
    const onMove = (ev) => {
      const y = ev.clientY;
      animateRows(() => {
        for (;;) {
          const prev = li.previousElementSibling;
          const next = li.nextElementSibling;
          if (prev && y < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
            listEl.insertBefore(li, prev);
          } else if (next && y > next.getBoundingClientRect().top + next.offsetHeight / 2) {
            listEl.insertBefore(next, li);
          } else {
            break;
          }
        }
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      li.classList.remove('dragging');
      const order = [...listEl.children].map((r) => Number(r.dataset.speed));
      if (order.some((s, i) => !sameSpeed(s, state.speeds[i]))) {
        state.speeds = order;
        state.order = 'custom';
        commit();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // ---------- 見本（本物のバーと同じ動き。ここで選んだ速度は保存しない） ----------

  let previewRate = 1;
  let previewMenu = null;

  function chevron() {
    return svg('svg', { viewBox: '0 0 24 24' }, [svg('path', { d: 'M7 14.5l5-5 5 5' })]);
  }

  function previewButton(className, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(b);
    });
    return b;
  }

  function buildPreview(compact) {
    previewSpeeds.textContent = '';
    const pinned = compact ? [] : state.pinned;
    const inPinned = pinned.some((p) => sameSpeed(p, previewRate));

    pinned.forEach((speed) => {
      const b = previewButton('preview-chip', () => setPreviewRate(speed));
      b.textContent = formatLabel(speed);
      b.classList.toggle('on', sameSpeed(speed, previewRate));
      previewSpeeds.appendChild(b);
    });

    const rest = compact ? state.speeds : state.speeds.filter((s) => !isPinned(s));
    if (rest.length > 0) {
      const more = previewButton('preview-chip more', (b) => (previewMenu ? closePreviewMenu() : openPreviewMenu(b, rest)));
      more.setAttribute('aria-haspopup', 'true');
      if (compact || !inPinned) more.textContent = formatLabel(previewRate);
      else more.appendChild(chevron());
      more.classList.toggle('on', !compact && !inPinned);
      previewSpeeds.appendChild(more);
    }
  }

  // 入りきらないときは、本物と同じく今の速度のボタン1つにまとめる
  function renderPreview() {
    closePreviewMenu();
    buildPreview(false);
    if (previewBar.scrollWidth > previewBar.clientWidth + 1) buildPreview(true);
  }

  function setPreviewRate(speed) {
    previewRate = speed;
    closePreviewMenu();
    renderPreview();
  }

  function openPreviewMenu(anchor, speeds) {
    previewMenu = document.createElement('div');
    previewMenu.className = 'preview-menu';
    previewMenu.setAttribute('role', 'menu');
    speeds.forEach((speed) => {
      const item = previewButton('preview-item', () => setPreviewRate(speed));
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(sameSpeed(speed, previewRate)));
      item.textContent = formatLabel(speed);
      previewMenu.appendChild(item);
    });
    previewEl.appendChild(previewMenu);

    const p = previewEl.getBoundingClientRect();
    const b = anchor.getBoundingClientRect();
    const gap = 10;
    previewMenu.style.maxHeight = `${b.top - p.top - gap * 2}px`;
    previewMenu.style.bottom = `${p.bottom - b.top + gap}px`;
    const center = b.left - p.left + b.width / 2 - previewMenu.offsetWidth / 2;
    previewMenu.style.left = `${Math.min(Math.max(center, gap), p.width - previewMenu.offsetWidth - gap)}px`;
    anchor.setAttribute('aria-expanded', 'true');
  }

  function closePreviewMenu() {
    if (!previewMenu) return;
    previewMenu.remove();
    previewMenu = null;
    previewEl.querySelectorAll('[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  document.addEventListener('pointerdown', (e) => {
    if (previewMenu && !previewMenu.contains(e.target) && !e.target.closest('.preview-chip.more')) closePreviewMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && previewMenu) closePreviewMenu();
  });

  function renderStart() {
    segButtons.forEach((b) => {
      b.setAttribute('aria-checked', String(String(state.persist) === b.dataset.persist));
    });
  }

  function renderTheme() {
    themeButtons.forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.themeChoice === state.theme));
    });
    const root = document.documentElement;
    if (state.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = state.theme;
    localStorage.setItem('theme', state.theme);
  }

  function renderLang() {
    langButtons.forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.lang === state.lang));
    });
  }

  function render() {
    renderTheme();
    renderLang();
    renderOrder();
    renderList();
    renderPreview();
    renderStart();
  }

  function flashRow(speed) {
    const row = listEl.querySelector(`.row[data-speed="${speed}"]`);
    if (!row) return;
    row.classList.remove('flash');
    void row.offsetWidth;
    row.classList.add('flash');
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ---------- 操作 ----------

  // 入力した数字のすぐ後ろに「x」を添える（xは打たなくてよい、と分かるように）
  function updateSuffix() {
    const text = addInput.value;
    addBtn.disabled = text.trim() === '';
    addSuffix.hidden = text.trim() === '' || /[x×ｘ]\s*$/i.test(text);
    addMeasure.textContent = text;
    addSuffix.style.left = `${addInput.offsetLeft + 16 + addMeasure.offsetWidth - addInput.scrollLeft + 3}px`;
  }

  addInput.addEventListener('input', updateSuffix);
  addInput.addEventListener('scroll', updateSuffix);

  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = parseSpeed(addInput.value);
    if (v === null) {
      addInput.classList.remove('invalid');
      void addInput.offsetWidth;
      addInput.classList.add('invalid');
      return;
    }
    if (!state.speeds.some((s) => sameSpeed(s, v))) {
      state.speeds = insertSpeed(state.speeds, v);
      commit();
    }
    addInput.value = '';
    updateSuffix();
    flashRow(v);
  });

  segButtons.forEach((b) => {
    b.addEventListener('click', () => {
      state.persist = b.dataset.persist === 'true';
      commit();
    });
  });

  themeButtons.forEach((b) => {
    b.addEventListener('click', () => {
      state.theme = b.dataset.themeChoice;
      commit();
    });
  });

  langButtons.forEach((b) => {
    b.addEventListener('click', () => {
      state.lang = b.dataset.lang;
      commit();
    });
  });

  // ---------- 並び順（⇅） ----------

  function renderOrder() {
    orderItems.forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.order === state.order));
    });
    // まだ自分で並べたことがなければ、カスタムは選べない
    orderMenu.querySelector('[data-order="custom"]').disabled =
      state.order !== 'custom' && state.customOrder.length === 0;
  }

  function closeOrderMenu() {
    orderMenu.hidden = true;
    orderBtn.setAttribute('aria-expanded', 'false');
  }

  orderBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!orderMenu.hidden) return closeOrderMenu();
    orderMenu.hidden = false;
    orderBtn.setAttribute('aria-expanded', 'true');
  });

  orderItems.forEach((b) => {
    b.addEventListener('click', () => {
      closeOrderMenu();
      const next = b.dataset.order;
      if (next === state.order) return;
      animateRows(() => {
        if (next === 'custom') state.speeds = restoreCustomOrder(state.speeds, state.customOrder);
        state.order = next;
        commit();
      });
    });
  });

  document.addEventListener('pointerdown', (e) => {
    if (!orderMenu.hidden && !e.target.closest('.order')) closeOrderMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !orderMenu.hidden) closeOrderMenu();
  });

  // ---------- 設定（歯車）と初期化の確認 ----------

  prefsBtn.addEventListener('click', () => prefsDialog.showModal());

  [prefsDialog, confirmDialog].forEach((d) => {
    d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
    // 外側（背景）を押したら閉じる
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });
  });

  resetBtn.addEventListener('click', () => confirmDialog.showModal());

  resetOk.addEventListener('click', () => {
    confirmDialog.close();
    prefsDialog.close();
    state = normalizeSettings({});
    previewRate = 1;
    commit();
  });

  // 別のウィンドウで設定が変わったら追従
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || saveTimer) return;
    loadSettings((s) => {
      if (JSON.stringify(s) === JSON.stringify(state)) return;
      state = s;
      renderWithTexts();
    });
  });

  loadSettings((loaded) => {
    state = loaded;
    renderWithTexts(() => document.documentElement.classList.remove('booting'));
  });

  // 幅が変わったら見本の収まりを測り直す
  new ResizeObserver(() => renderPreview()).observe(previewEl);
})();
