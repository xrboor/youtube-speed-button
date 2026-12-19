(function () {
  'use strict';

  // 動画の読み込み直後にYouTube側が速度を上書きしてくる時間帯
  const LOAD_GUARD_MS = 1500;

  let settings = null;
  let desiredRate = 1;     // ユーザーが選んだ速度（表示の正本）
  let player = null;       // #movie_player
  let video = null;        // ratechange 等を監視している video 要素
  let wrapperEl = null;
  let pinnedButtons = [];
  let moreButton = null;
  let menuEl = null;
  let compact = false;
  let guardUntil = 0;
  let wasHandsOff = false;
  let lastVideoId = null;
  let ensureTimer = null;
  let saveRateTimer = null;

  const playerObserver = new MutationObserver(onPlayerClassChange);
  const resizeObserver = new ResizeObserver(onPlayerResize);

  // 拡張機能の更新後、古いcontent scriptから chrome.* を呼ぶと例外になるため確認する
  function extensionAlive() {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }

  // 広告とライブ配信はYouTubeの速度に任せる（選んだ速度は覚えたまま）
  function isHandsOff() {
    if (!player) return false;
    if (player.classList.contains('ad-showing') || player.classList.contains('ytp-live')) return true;
    return Boolean(video && video.duration === Infinity);
  }

  function currentVideoId() {
    if (location.pathname !== '/watch') return null;
    return new URLSearchParams(location.search).get('v');
  }

  // ---------- 速度の適用 ----------

  function pushRateToVideo() {
    if (!video || isHandsOff()) return;
    if (!sameSpeed(video.playbackRate, desiredRate)) {
      video.playbackRate = desiredRate;
    }
  }

  function setDesiredRate(rate, { apply = true } = {}) {
    desiredRate = roundSpeed(rate);
    if (apply) pushRateToVideo();
    syncActiveState();
    if (settings && settings.persist) rememberRate();
  }

  function rememberRate() {
    clearTimeout(saveRateTimer);
    saveRateTimer = setTimeout(() => {
      if (extensionAlive()) chrome.storage.local.set({ lastRate: desiredRate }, () => void chrome.runtime.lastError);
    }, 500);
  }

  function onRateChange() {
    if (isHandsOff()) return;
    const rate = roundSpeed(video.playbackRate);
    if (sameSpeed(rate, desiredRate)) return;
    if (performance.now() < guardUntil) {
      // 読み込み直後のYouTube側の上書き → 選んだ速度に戻す
      pushRateToVideo();
      return;
    }
    // YouTube純正メニューやショートカットで変えられた → それに合わせる
    setDesiredRate(rate, { apply: false });
  }

  function onSourceChange() {
    // 動画・広告の切り替えのたびに、ブラウザが速度を1.0に戻す
    guardUntil = performance.now() + LOAD_GUARD_MS;
  }

  function onSourceReady() {
    pushRateToVideo();
  }

  function attachVideo(next) {
    if (next === video) return;
    if (video) {
      video.removeEventListener('ratechange', onRateChange);
      ['emptied', 'loadstart'].forEach((t) => video.removeEventListener(t, onSourceChange));
      ['loadedmetadata', 'canplay', 'playing'].forEach((t) => video.removeEventListener(t, onSourceReady));
    }
    video = next;
    if (!video) return;
    video.addEventListener('ratechange', onRateChange);
    ['emptied', 'loadstart'].forEach((t) => video.addEventListener(t, onSourceChange));
    ['loadedmetadata', 'canplay', 'playing'].forEach((t) => video.addEventListener(t, onSourceReady));
    pushRateToVideo();
  }

  function onPlayerClassChange() {
    if (menuEl && player.classList.contains('ytp-autohide')) closeMenu();
    const handsOff = isHandsOff();
    if (wasHandsOff && !handsOff) {
      onSourceChange();
      pushRateToVideo();
    }
    wasHandsOff = handsOff;
  }

  let lastWidth = 0;
  function onPlayerResize() {
    if (player.clientWidth === lastWidth) return;
    lastWidth = player.clientWidth;
    rebuild(); // 入るかどうかを測り直す
  }

  // ---------- UI ----------

  function makeButton(className) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    // フォーカスを奪わない（スペースキーで再生/停止できるままにする）
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    return btn;
  }

  function chevronIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'ysb-chevron');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M7 14.5l5-5 5 5');
    svg.appendChild(path);
    return svg;
  }

  function overflowSpeeds() {
    if (compact) return settings.speeds;
    return settings.speeds.filter((s) => !settings.pinned.some((p) => sameSpeed(p, s)));
  }

  function buildControls() {
    const wrapper = document.createElement('div');
    wrapper.className = 'ysb';

    const pinned = compact ? [] : settings.pinned;
    pinnedButtons = pinned.map((speed) => {
      const btn = makeButton('ysb-btn');
      btn.dataset.speed = String(speed);
      btn.textContent = formatLabel(speed);
      btn.setAttribute('aria-label', msg('speedAria', [formatLabel(speed)]));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMenu();
        setDesiredRate(speed);
      });
      wrapper.appendChild(btn);
      return btn;
    });

    moreButton = null;
    if (overflowSpeeds().length > 0) {
      moreButton = makeButton('ysb-btn ysb-more');
      moreButton.setAttribute('aria-haspopup', 'true');
      moreButton.setAttribute('aria-expanded', 'false');
      moreButton.setAttribute('aria-label', msg('moreAria'));
      moreButton.addEventListener('click', (e) => {
        e.stopPropagation();
        if (menuEl) closeMenu();
        else openMenu();
      });
      wrapper.appendChild(moreButton);
    }
    return wrapper;
  }

  function syncActiveState() {
    pinnedButtons.forEach((btn) => {
      const on = sameSpeed(Number(btn.dataset.speed), desiredRate);
      btn.classList.toggle('ysb-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    if (moreButton) {
      const inPinned = pinnedButtons.some((btn) => sameSpeed(Number(btn.dataset.speed), desiredRate));
      moreButton.textContent = '';
      if (compact || !inPinned) {
        moreButton.textContent = formatLabel(desiredRate);
      } else {
        moreButton.appendChild(chevronIcon());
      }
      moreButton.classList.toggle('ysb-active', !compact && !inPinned);
    }

    if (menuEl) {
      menuEl.querySelectorAll('.ysb-item').forEach((item) => {
        const on = sameSpeed(Number(item.dataset.speed), desiredRate);
        item.classList.toggle('ysb-active', on);
        item.setAttribute('aria-checked', String(on));
      });
    }
  }

  function openMenu() {
    closeMenu();
    if (!moreButton || !player) return;

    menuEl = document.createElement('div');
    menuEl.className = 'ysb-menu';
    menuEl.setAttribute('role', 'menu');

    // 設定画面の並び順どおり（基本は上から遅い順）
    overflowSpeeds().forEach((speed) => {
      const item = makeButton('ysb-item');
      item.setAttribute('role', 'menuitemradio');
      item.dataset.speed = String(speed);
      item.textContent = formatLabel(speed);
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        setDesiredRate(speed);
        closeMenu();
      });
      menuEl.appendChild(item);
    });

    // 操作バーの中に置く：全画面でも見え、メニューの上にマウスがある間はバーが自動で隠れない
    const host = player.querySelector('.ytp-chrome-bottom') || player;
    host.appendChild(menuEl);
    const p = player.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const b = moreButton.getBoundingClientRect();
    const gap = 12;
    menuEl.style.maxHeight = `${Math.max(b.top - p.top - gap * 2, 80)}px`;
    menuEl.style.bottom = `${h.bottom - b.top + gap}px`;
    const center = b.left + b.width / 2 - menuEl.offsetWidth / 2;
    const left = Math.min(Math.max(center, p.left + gap), p.right - menuEl.offsetWidth - gap);
    menuEl.style.left = `${left - h.left}px`;

    moreButton.setAttribute('aria-expanded', 'true');
    syncActiveState();
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onMenuKey, true);
  }

  function closeMenu() {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    if (moreButton) moreButton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    document.removeEventListener('keydown', onMenuKey, true);
  }

  function onOutsidePointer(e) {
    if (menuEl && !menuEl.contains(e.target) && !moreButton.contains(e.target)) closeMenu();
  }

  function onMenuKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
    }
  }

  // ---------- 挿入と追従 ----------

  function findAnchor() {
    // 字幕ボタンの手前に置く。無ければ右側のボタン群の先頭
    const sub = player.querySelector('.ytp-right-controls .ytp-subtitles-button');
    if (sub) return { parent: sub.parentElement, before: sub };
    const right = player.querySelector('.ytp-right-controls');
    if (right) return { parent: right, before: right.firstChild };
    return null;
  }

  function ensure() {
    if (!settings) return;
    const nextPlayer = document.getElementById('movie_player');
    if (nextPlayer !== player) {
      playerObserver.disconnect();
      resizeObserver.disconnect();
      player = nextPlayer;
      if (player) {
        wasHandsOff = isHandsOff();
        playerObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
        lastWidth = player.clientWidth;
        resizeObserver.observe(player);
      }
    }
    if (!player) return;

    attachVideo(player.querySelector('video.html5-main-video') || player.querySelector('video'));

    if (wrapperEl && wrapperEl.isConnected && player.contains(wrapperEl)) return;
    const anchor = findAnchor();
    if (!anchor) return;
    closeMenu();
    if (wrapperEl) wrapperEl.remove();
    compact = false;
    wrapperEl = buildControls();
    if (!fitsInBar(wrapperEl, anchor)) {
      // 入りきらなければ、現在の速度を示すボタン1つにまとめる
      compact = true;
      wrapperEl = buildControls();
    }
    anchor.parent.insertBefore(wrapperEl, anchor.before);
    syncActiveState();
  }

  // ボタンを全部並べても、左側（再生・音量・時間）を押しつぶさずに収まるか。実際に置いて測る
  function fitsInBar(candidate, anchor) {
    const bar = player.querySelector('.ytp-chrome-controls');
    const left = player.querySelector('.ytp-left-controls');
    if (!bar || !left || !left.clientWidth) return true;
    anchor.parent.insertBefore(candidate, anchor.before);
    const ok = left.scrollWidth <= left.clientWidth + 1 && bar.scrollWidth <= bar.clientWidth + 1;
    candidate.remove();
    return ok;
  }

  function scheduleEnsure() {
    if (ensureTimer) return;
    ensureTimer = setTimeout(() => {
      ensureTimer = null;
      ensure();
    }, 100);
  }

  function rebuild() {
    closeMenu();
    if (wrapperEl) wrapperEl.remove();
    wrapperEl = null;
    ensure();
  }

  function onNavigate() {
    closeMenu();
    const id = currentVideoId();
    if (id && id !== lastVideoId) {
      if (lastVideoId !== null && settings && !settings.persist) setDesiredRate(1);
      lastVideoId = id;
    }
    ensure();
  }

  // ---------- 起動 ----------

  function init() {
    chrome.storage.sync.get(null, (raw) => {
      settings = normalizeSettings(raw);
      chrome.storage.local.get({ lastRate: 1 }, ({ lastRate }) => {
        const r = roundSpeed(lastRate);
        desiredRate = settings.persist && isValidSpeed(r) ? r : 1;
        lastVideoId = currentVideoId();
        ensure();
        pushRateToVideo();

        // ボタンが消されたら（プレイヤーの作り直し等）付け直す。毎回の確認は isConnected だけ
        new MutationObserver(() => {
          if (!wrapperEl || !wrapperEl.isConnected) scheduleEnsure();
        }).observe(document.documentElement, { childList: true, subtree: true });
      });
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !extensionAlive()) return;
      if (!changes.speeds && !changes.pinned && !changes.persist) return; // テーマ等はプレイヤーに関係ない
      loadSettings((loaded) => {
        settings = loaded;
        if (settings.persist) rememberRate();
        rebuild();
      });
    });

    document.addEventListener('yt-navigate-finish', onNavigate);
  }

  if (extensionAlive()) init();
})();
