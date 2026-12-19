// 設定画面のテーマを描画前に当てる（前回の選択をこのページの localStorage に控えてある）
// 文言の読み込みが済むまでは隠しておき、英語→日本語のような切り替わりを見せない
(function () {
  const root = document.documentElement;
  const t = localStorage.getItem('theme');
  if (t === 'light' || t === 'dark') root.dataset.theme = t;
  root.classList.add('booting');
  setTimeout(() => root.classList.remove('booting'), 1000);
})();
