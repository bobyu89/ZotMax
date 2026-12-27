// 首頁、逐步頁、圖解課和老師頁共用（在 <head> 載入）：先決定語言，再由頁尾的 zotmaxPage() 收掉另一種語言、換成這台電腦的
// Zotero 下載檔、接上「複製」。沒有 JavaScript 時，兩種語言都看得到，連結也都能用。
(function () {
  // 網址的 ?lang= 優先，再看瀏覽器；瀏覽器不是中文就用英文（和課堂練習頁一樣）
  var asked = /[?&]lang=(zh|en)/i.exec(location.search);
  var lang = asked ? asked[1].toLowerCase() : /^zh/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '') ? 'zh' : 'en';
  var root = document.documentElement;
  root.lang = lang === 'zh' ? 'zh-Hant' : 'en';
  root.className = 'js ' + lang;

  // iPad 的 Safari 自稱是 Mac，但有觸控
  var ua = navigator.userAgent;
  var phone = /Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var os = phone ? null : /Macintosh|Mac OS X/.test(ua) ? ['Mac', 'mac'] : /Linux/.test(ua) ? ['Linux', 'linux-x86_64'] : null;

  function copy(button) {
    var text = document.getElementById(button.dataset.copy);
    var say = function (word) {
      var before = button.textContent;
      if (before === word) return;
      button.textContent = word;
      setTimeout(function () { button.textContent = before; }, 2500);
    };
    new Promise(function (ok) { ok(navigator.clipboard.writeText(text.textContent.trim().replace(/\s+/g, ' '))); }).then(
      function () { say(button.dataset.done); },
      // 瀏覽器不給複製：把整段選起來，按 Ctrl/⌘+C 就好
      function () { getSelection().selectAllChildren(text); say(button.dataset.failed); });
  }

  window.zotmaxPage = function () {
    document.getElementById(lang === 'zh' ? 'en' : 'zh').remove();
    if (lang === 'en') {
      var title = document.querySelector('title');
      title.textContent = title.dataset.en;
      // 外掛和說明連到 #install、#video、#note、#key，兩種語言都一樣
      // 圖解課（lessons.html）的每一堂也一樣：#read
      var ids = ['install', 'video', 'note', 'key'];
      document.querySelectorAll('.lesson').forEach(function (l) { ids.push(l.id.replace(/-en$/, '')); });
      ids.forEach(function (id) {
        var section = document.getElementById(id + '-en');
        if (section) section.insertAdjacentHTML('beforebegin', '<span id="' + id + '"></span>');
      });
    }
    if (phone) root.classList.add('on-phone');
    // 步驟 1 底下那一行怎麼裝，只給這台電腦的（Linux 各家不同，不寫）
    if (!phone && (!os || os[0] === 'Mac')) root.classList.add(os ? 'on-mac' : 'on-win');
    if (os) document.querySelectorAll('[data-zotero]').forEach(function (a) {
      a.href = a.href.replace(/platform=.*/, 'platform=' + os[1]);
      a.querySelector('[data-os]').textContent = os[0];
    });
    document.querySelectorAll('[data-copy]').forEach(function (b) {
      b.hidden = false;
      b.addEventListener('click', function () { copy(b); });
    });
    // 圖解課：勾了「這堂做完了」，課表上也看得到。只記在這個瀏覽器；瀏覽器不給存，就只在關掉這一頁以前有效
    document.querySelectorAll('input[data-lesson]').forEach(function (box) {
      var key = 'zotmax-lesson-' + box.dataset.lesson;
      var mark = document.querySelector('[data-mark="' + box.dataset.lesson + '"]');
      try { box.checked = localStorage.getItem(key) === '1'; } catch (e) { /* 看得到，只是記不住 */ }
      mark.hidden = !box.checked;
      box.closest('label').hidden = false;
      box.addEventListener('change', function () {
        mark.hidden = !box.checked;
        try { if (box.checked) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch (e) { /* 同上 */ }
      });
    });
    // 換語言時停在同一段；另一種語言的 #key-7 是 #key-7-en
    var other = document.querySelector('.mast .lang');
    other.addEventListener('click', function () { if (location.hash.length > 3) other.hash = location.hash; });
    var id = location.hash.slice(1);
    var target = id && (document.getElementById(id) || document.getElementById(id.replace(/-en$/, '')) || document.getElementById(id + '-en'));
    if (target) target.scrollIntoView();
  };
})();
