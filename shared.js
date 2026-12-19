// 設定のデフォルト値と共通処理（content.js と options.js の両方で読み込む）

const DEFAULT_SETTINGS = {
  speeds: [1, 1.5, 2, 2.5],        // 登録済みの速度（並び順どおりに表示。基本は昇順）
  pinned: [1, 1.5, 2],             // コントロールバーに直接並べる速度
  persist: true,                   // true: 前回の速度で始める / false: 新しい動画は1.0x
  theme: 'system',                 // 設定画面の見た目: system / light / dark
  lang: 'auto',                    // 表示言語: auto（Chromeに合わせる）/ ja / en
  order: 'asc',                    // 並び順: asc（昇順）/ desc（降順）/ custom（ドラッグで決めた順）
  customOrder: [],                 // 最後に自分で並べた順。昇順・降順にしても、カスタムに戻せるよう残す
};

const ORDERS = ['asc', 'desc', 'custom'];

const THEMES = ['system', 'light', 'dark'];
const LANGS = ['auto', 'ja', 'en'];

const MIN_SPEED = 0.1;
const MAX_SPEED = 16;

function roundSpeed(v) {
  return Math.round(Number(v) * 100) / 100;
}

function isValidSpeed(v) {
  return Number.isFinite(v) && v >= MIN_SPEED && v <= MAX_SPEED;
}

function sameSpeed(a, b) {
  return Math.abs(a - b) < 0.001;
}

function normalizeSettings(raw) {
  raw = raw || {};
  let speeds = Array.isArray(raw.speeds) ? raw.speeds.map(roundSpeed).filter(isValidSpeed) : [];
  speeds = Array.from(new Set(speeds)); // 並び順はユーザーが決めたまま
  if (speeds.length === 0) speeds = DEFAULT_SETTINGS.speeds.slice();

  let pinned;
  if (Array.isArray(raw.pinned)) {
    pinned = raw.pinned.map(roundSpeed);
  } else if (raw.visibleCount != null && Array.isArray(raw.speeds)) {
    // v2.0（先頭から visibleCount 個を表示）からの移行
    pinned = speeds.slice(0, Math.max(1, Number(raw.visibleCount) || 3));
  } else {
    pinned = DEFAULT_SETTINGS.pinned.slice();
  }
  // 並び順。旧版で昇順でない並びを保存していた人は、カスタムとして引き継ぐ
  let order = ORDERS.includes(raw.order) ? raw.order : isAscending(speeds) ? 'asc' : 'custom';
  let customOrder = Array.isArray(raw.customOrder) ? raw.customOrder.map(roundSpeed).filter(isValidSpeed) : [];
  if (order === 'asc') speeds.sort((a, b) => a - b);
  if (order === 'desc') speeds.sort((a, b) => b - a);
  if (order === 'custom') customOrder = speeds.slice();

  pinned = speeds.filter((s) => pinned.some((p) => sameSpeed(p, s)));

  return {
    speeds,
    pinned,
    persist: typeof raw.persist === 'boolean' ? raw.persist : DEFAULT_SETTINGS.persist,
    theme: THEMES.includes(raw.theme) ? raw.theme : DEFAULT_SETTINGS.theme,
    lang: LANGS.includes(raw.lang) ? raw.lang : DEFAULT_SETTINGS.lang,
    order,
    customOrder,
  };
}

function isAscending(speeds) {
  return speeds.every((s, i) => i === 0 || speeds[i - 1] < s);
}

// カスタムの順に戻す。その後に足した速度は、昇順の位置に差し込む
function restoreCustomOrder(speeds, customOrder) {
  let result = customOrder.filter((c) => speeds.some((s) => sameSpeed(s, c)));
  speeds.forEach((s) => {
    if (!result.some((r) => sameSpeed(r, s))) result = insertSpeed(result, s);
  });
  return result;
}

// 新しい速度は、自分より速いものの手前に入れる（昇順の並びを崩さない）
function insertSpeed(speeds, v) {
  const i = speeds.findIndex((s) => s > v);
  return i === -1 ? speeds.concat(v) : [...speeds.slice(0, i), v, ...speeds.slice(i)];
}

function loadSettings(callback) {
  chrome.storage.sync.get(null, (raw) => {
    if (chrome.runtime.lastError) raw = {}; // 読めなければ初期値で動く
    // 旧版の visibleCount は読み込んだ時点で pinned に移したので、一度だけ消す
    if (raw && raw.visibleCount != null) chrome.storage.sync.remove('visibleCount', () => void chrome.runtime.lastError);
    callback(normalizeSettings(raw));
  });
}

// 同期ストレージは書き込み回数に上限がある（1分に120回）。
// 前回と同じ中身なら書かず、失敗したら（上限など）少し待って1回だけやり直す
let lastSavedJson = null;
let saveSeq = 0;

function saveSettings(settings, callback, retried) {
  const normalized = normalizeSettings(settings);
  const json = JSON.stringify(normalized);
  if (json === lastSavedJson) {
    if (callback) callback(normalized);
    return;
  }
  const seq = ++saveSeq;
  chrome.storage.sync.set(normalized, () => {
    if (chrome.runtime.lastError) {
      // その間に新しい保存が始まっていれば、古い中身ではやり直さない
      if (!retried) setTimeout(() => seq === saveSeq && saveSettings(settings, callback, true), 5000);
      return;
    }
    lastSavedJson = json;
    if (callback) callback(normalized);
  });
}

function formatLabel(speed) {
  // 1 → "1.0x"、1.25 → "1.25x"
  return Number.isInteger(speed * 10) ? `${speed.toFixed(1)}x` : `${speed}x`;
}

// 'auto' のときはChromeの表示言語。日本語以外は英語
function resolveLang(lang) {
  if (lang === 'ja' || lang === 'en') return lang;
  return chrome.i18n.getUILanguage().toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

// 入力欄の文字を速度に。「2.5x」「２．５」「2,5」も受け付ける
function parseSpeed(text) {
  const t = String(text).normalize('NFKC').trim().replace(/[x×]$/i, '').replace(',', '.').trim();
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const v = roundSpeed(t);
  return isValidSpeed(v) ? v : null;
}

// ---------- 文言 ----------
// 既定はChromeの表示言語（chrome.i18n）。設定で言語を選んだときは、その言語の messages.json を読んで使う
let overrideMessages = null;

function loadMessages(lang, callback) {
  if (lang !== 'ja' && lang !== 'en') {
    overrideMessages = null;
    callback();
    return;
  }
  fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`))
    .then((r) => r.json())
    .then((d) => { overrideMessages = d; })
    .catch(() => { overrideMessages = null; })
    .finally(callback);
}

function msg(key, subs) {
  const entry = overrideMessages && overrideMessages[key];
  if (entry) {
    const list = subs === undefined ? [] : [].concat(subs);
    return entry.message.replace(/\$(\d)/g, (_, n) => (list[n - 1] !== undefined ? String(list[n - 1]) : ''));
  }
  // 拡張機能の更新・再読み込みの後、開いたままのタブに残った古いコードからは chrome.* が使えない
  try {
    return chrome.i18n.getMessage(key, subs) || key;
  } catch (e) {
    return '';
  }
}
