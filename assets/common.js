/* 寶漾行政系統：共用工具（API、登入狀態、格式化） */
var BM = (function () {
  var KEY = window.BM_PREFIX || 'bellamed.'; // 測試頁用另一組前綴，不會動到正式登入

  function store(k, v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(KEY + k) || 'null');
      if (v === null) localStorage.removeItem(KEY + k);
      else localStorage.setItem(KEY + k, JSON.stringify(v));
    } catch (e) { return null; }
  }

  async function api(action, data) {
    if (runBtn && READS.indexOf(action) >= 0) btnText(runBtn, '讀取中…'); // 只是讀資料，不是送出
    var r = await (BM.mock ? BM.mock(action, data || {}) : realApi(action, data)); // 測試頁：所有動作都在瀏覽器裡模擬
    if (BM.onDone) BM.onDone(action);
    return r;
  }
  async function realApi(action, data) {
    var url = window.BELLAMED_CONFIG && window.BELLAMED_CONFIG.apiUrl;
    if (!url || url.indexOf('http') !== 0) throw new Error('尚未設定系統網址（assets/config.js）');
    var body = Object.assign({ action: action }, data || {});
    var res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    } catch (e) {
      throw new Error('連線失敗，請檢查網路後再試一次');
    }
    var j = await res.json();
    if (!j.ok) {
      var msg = j.error === 'AUTH' ? '登入已失效，請重新登入' : j.error === 'PWCHANGE' ? '請先修改管理密碼' :
        j.error === 'REAUTH' ? '請再輸入一次密碼' : j.error;
      var err = new Error(msg);
      err.auth = j.error === 'AUTH';
      err.reauth = j.error === 'REAUTH';
      err.pwchange = j.error === 'PWCHANGE';
      throw err;
    }
    return j.data;
  }

  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  function parse(d) { var p = d.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmtDate(d, withYear) {
    if (!d) return '';
    var x = parse(d);
    var s = (withYear === false ? '' : d.slice(0, 4) + '/') + d.slice(5, 7) + '/' + d.slice(8, 10);
    return s + '（' + WD[x.getDay()] + '）';
  }
  function fmtRange(dates) {
    if (!dates || !dates.length) return '日期待定';
    var a = dates[0], b = dates[dates.length - 1];
    // 和後端推播格式一致：2026/12/05-06（同月只寫日）、2026/05/30-06/02
    if (a === b) return a.replace(/-/g, '/');
    if (a.slice(0, 7) === b.slice(0, 7)) return a.replace(/-/g, '/') + '-' + b.slice(8);
    if (a.slice(0, 4) === b.slice(0, 4)) return a.replace(/-/g, '/') + '-' + b.slice(5).replace('-', '/');
    return a.replace(/-/g, '/') + '-' + b.replace(/-/g, '/');
  }
  function today() {
    var d = new Date();
    var t = new Date(d.getTime() + (d.getTimezoneOffset() + 480) * 60000); // 台北時間
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sess(s) { return s === 'AM' ? '上午' : '下午'; }
  function img(id, w) { return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + (w || 1000); }
  function fileUrl(id) { return 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'; }
  function linkify(s) {
    return esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');
  }

  function toast(msg, bad) {
    var t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('show'); }, 10);
    setTimeout(function () { t.classList.remove('show'); setTimeout(function () { t.remove(); }, 300); }, 2800);
  }
  var busyCount = 0, quietCount = 0;
  function busy(on) {
    busyCount += on ? 1 : -1;
    var el = document.getElementById('busy');
    if (el) el.hidden = busyCount <= 0;
  }
  // 沒有按鈕可轉圈時（例如選檔案、切下拉選單）：頂端細進度條，不擋畫面
  function quiet(on) {
    quietCount += on ? 1 : -1;
    var bar = document.getElementById('quietBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'quietBar'; document.body.appendChild(bar); }
    bar.classList.toggle('on', quietCount > 0);
  }
  // ---- 按鈕轉圈：只有按下的那顆按鈕顯示「送出中…」（讀資料、開附件是「讀取中…」），不蓋住整個畫面 ----
  // 只讀取的動作（和後端 Code.gs 的 READ_ONLY 對應；新增讀取動作時兩邊都要加）
  var READS = ['events', 'records', 'adminData', 'portalAdmin', 'eventRegs', 'adminRecords', 'previewPush', 'previewYearEnd', 'portal', 'attToday', 'attMonth', 'attMyReqs', 'attReview', 'attCalendar', 'attBalances', 'attBalancesAll', 'attReq', 'attTodos', 'attFile', 'eventHistory', 'eventFile', 'newsList', 'newsFile', 'newsPopups', 'rulesList', 'ruleDoc', 'ruleFile', 'rulePeople', 'readers', 'feedbackFile', 'meInfo', 'mySignature', 'caseList', 'caseGet', 'caseFile', 'caseSig', 'caseOcr', 'remindGet', 'repairForm', 'repairList', 'repairGet', 'repairFile', 'repairRolesGet', 'repairMdtList', 'repairQuoteGet', 'contactsList', 'noticeList'];
  var runBtn = null; // 正在執行 run(fn) 的那顆按鈕（只在 fn 開始的那一刻有值，api() 才知道要改哪顆的字）
  var lastBtn = null, lastAt = 0, askAt = 0;
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('is-busy')) { e.preventDefault(); e.stopImmediatePropagation(); return; } // 送出中：不能重複按
    if (b.closest('.ask-btns') || b.classList.contains('modal-x')) return; // 確認視窗的按鈕不算，轉圈還是在原本那顆
    lastBtn = b; lastAt = Date.now();
  }, true);
  function pickBtn() {
    var now = Date.now();
    if (!lastBtn || !lastBtn.isConnected || lastBtn.classList.contains('is-busy')) return null;
    return now - lastAt < 1500 || now - askAt < 1500 ? lastBtn : null;
  }
  function btnText(b, text) {
    if (b.classList.contains('link-btn') || b.innerHTML !== b._bmSet || b._bmSet === b._bmHtml) return;
    b.innerHTML = '<span class="btn-spin"></span>' + text;
    b._bmSet = b.innerHTML;
  }
  function btnBusy(b, on) {
    if (on) {
      b.classList.add('is-busy'); b.setAttribute('aria-busy', 'true');
      b._bmHtml = b.innerHTML; b._bmMin = b.style.minWidth;
      b.style.minWidth = b.offsetWidth + 'px';
      if (!b.classList.contains('link-btn') && b.textContent.trim().length > 1) b.innerHTML = '<span class="btn-spin"></span>送出中…';
      b._bmSet = b.innerHTML;
    } else {
      b.classList.remove('is-busy'); b.removeAttribute('aria-busy');
      if (b.innerHTML === b._bmSet) b.innerHTML = b._bmHtml; // 中途被程式改過文字就不還原
      b.style.minWidth = b._bmMin || '';
    }
  }
  // opts.silent：背景抓資料（完全不顯示、失敗也不跳錯誤，除非登入失效；opts.report 時失敗要講）；opts.read：按鈕寫「讀取中…」
  async function run(fn, opts) {
    var silent = opts && opts.silent, btn = silent ? null : pickBtn();
    var on = function (v) { if (silent) return; if (btn) { btnBusy(btn, v); if (v && opts && opts.read) btnText(btn, '讀取中…'); } else quiet(v); };
    var go = function () { var old = runBtn; runBtn = btn; try { return fn(); } finally { runBtn = old; } };
    on(true);
    try { return await go(); }
    catch (e) {
      // 管理功能超過 7 天沒輸入密碼：請使用者再輸入一次，成功後自動重試
      if (e.reauth && BM.onReauth) {
        on(false);
        var again = await BM.onReauth();
        on(true);
        if (again) return await go();
      }
      if (e.pwchange && BM.onPwChange) BM.onPwChange();
      else if (!silent || e.auth || (opts && opts.report)) toast(e.message, true);
      if (e.auth && BM.onAuthFail) BM.onAuthFail();
      throw e;
    }
    finally { on(false); }
  }

  // ---- 先生效、背景送出（樂觀更新） ----
  // o.apply()：馬上改畫面／暫存，回傳還原用的函式；o.send()：真正送出（回傳 Promise）；
  // o.done(結果)：後端回來後用真正的資料安靜更新；o.what：失敗時告訴使用者是哪一筆；o.ok：toast 文字（false 不顯示）
  var saving = 0, saveChain = {};
  function save(o) {
    var undo = null;
    try { undo = o.apply ? o.apply() : null; } catch (e) { console.error(e); }
    if (o.ok !== false) toast(o.ok || '已儲存');
    saving++;
    var g = gen, prev = (o.key && saveChain[o.key]) || Promise.resolve();
    var p = prev.catch(function () { }).then(function () { return o.send(); }).catch(function (e) {
      if (!e.reauth || !BM.onReauth) throw e;
      return BM.onReauth().then(function (ok) { if (!ok) throw new Error('沒有輸入密碼'); return o.send(); });
    });
    if (o.key) saveChain[o.key] = p;
    return p.then(function (r) {
      saving--;
      if (g === gen && o.done) { try { o.done(r); } catch (e) { console.error(e); } }
      return r;
    }, function (e) {
      saving--;
      if (g !== gen) return;
      if (typeof undo === 'function') { try { undo(); } catch (x) { console.error(x); } }
      failBar(o, e);
      if (e.pwchange && BM.onPwChange) BM.onPwChange();
      if (e.auth && BM.onAuthFail) BM.onAuthFail();
    });
  }
  // 送出失敗：不會自己消失的提示，可以再試一次
  function failBar(o, e) {
    var box = document.getElementById('failBox');
    if (!box) { box = document.createElement('div'); box.id = 'failBox'; document.body.appendChild(box); }
    var d = document.createElement('div');
    d.className = 'fail-bar'; d.setAttribute('role', 'alert');
    d.innerHTML = '<div class="fb-msg"><b>' + esc(o.what || '剛才的修改') + '沒有存成功，已還原</b><span>' + esc(e && e.message || '') + '</span></div>' +
      (e && (e.auth || e.pwchange) ? '' : '<button type="button" class="btn small" data-re>再試一次</button>') +
      '<button type="button" class="btn small ghost" data-x>知道了</button>';
    box.appendChild(d);
    var re = d.querySelector('[data-re]');
    if (re) re.onclick = function () { d.remove(); save(o); };
    d.querySelector('[data-x]').onclick = function () { d.remove(); };
  }
  window.addEventListener('beforeunload', function (e) { if (saving > 0) { e.preventDefault(); e.returnValue = ''; } });

  // ---- 安靜更新：背景抓回新資料時不打擾正在看的畫面 ----
  // 1. 使用者正在打字、有視窗或選單開著 → 先不套用，等關掉再套；已經離開那頁就不套（暫存已是新的，下次進來直接用）
  // 2. 套用時保留捲動位置、展開狀態、焦點、還沒存的輸入；清單上方插入新項目時畫面不跳
  var later = {}, laterT = 0;
  function userBusy() {
    if (document.querySelector('.modal-wrap, .fv, .tp-wrap, .sig-wrap, .more-pop:not([hidden]), .split-menu:not([hidden])')) return true;
    var a = document.activeElement;
    if (!a || a === document.body) return false;
    if (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable) return true;
    return a.tagName === 'INPUT' && !/^(button|checkbox|radio|submit|reset|file|range|color)$/i.test(a.type);
  }
  function quietApply(fn, key) {
    var route = location.hash;
    var go = function () {
      if (location.hash !== route) return true;
      if (userBusy()) return false;
      keepView(fn);
      return true;
    };
    key = key || ('q' + Math.random());
    delete later[key];
    if (go()) return;
    later[key] = go;
    if (!laterT) laterT = setInterval(function () {
      Object.keys(later).forEach(function (k) { if (later[k]()) delete later[k]; });
      if (!Object.keys(later).length) { clearInterval(laterT); laterT = 0; }
    }, 400);
  }
  function keyOf(el) {
    if (el.id) return el.tagName + '#' + el.id;
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (a.name.indexOf('data-') === 0) return el.tagName + '[' + a.name + '=' + a.value + ']';
    }
    return el.tagName;
  }
  function pathOf(el, root) {
    var p = [];
    while (el && el !== root) {
      var k = keyOf(el), n = 0, s = el;
      while ((s = s.previousElementSibling)) if (keyOf(s) === k) n++;
      p.unshift(k + '\u0001' + n);
      el = el.parentElement;
    }
    return el === root ? p.join('\u0002') : null;
  }
  function byPath(root, path) {
    if (path === '') return root;
    var el = root, parts = path.split('\u0002');
    for (var i = 0; i < parts.length && el; i++) {
      var q = parts[i].split('\u0001'), n = +q[1], hit = null;
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (keyOf(c) === q[0] && n-- === 0) { hit = c; break; }
      el = hit;
    }
    return el;
  }
  function keepView(fn) {
    var root = document.getElementById('content') || document.body;
    var all = root.getElementsByTagName('*'), anchor = null, aTop = 0, scrolls = [], opens = [], dirty = [], focus = null;
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!anchor && keyOf(el) !== el.tagName) {
        var r = el.getBoundingClientRect();
        if (r.top >= 0 && r.height > 0) { anchor = pathOf(el, root); aTop = r.top; }
      }
      if (el.scrollTop || el.scrollLeft) scrolls.push([pathOf(el, root), el.scrollTop, el.scrollLeft]);
      if (el.tagName === 'DETAILS' || el.classList.contains('open') || el.classList.contains('folded')) opens.push([pathOf(el, root), el.tagName === 'DETAILS' ? el.open : null, el.classList.contains('open'), el.classList.contains('folded')]);
      if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.type !== 'file' && (el.value !== el.defaultValue || el.checked !== el.defaultChecked)) dirty.push([pathOf(el, root), el.value, el.checked]);
    }
    var a = document.activeElement;
    if (a && a !== document.body && root.contains(a)) focus = pathOf(a, root);
    var y = window.scrollY;
    try { fn(); } catch (e) { console.error(e); return; }
    scrolls.forEach(function (s) { var el = byPath(root, s[0]); if (el) { el.scrollTop = s[1]; el.scrollLeft = s[2]; } });
    opens.forEach(function (s) {
      var el = byPath(root, s[0]); if (!el) return;
      if (s[1] !== null && el.tagName === 'DETAILS') el.open = s[1];
      el.classList.toggle('open', s[2]); el.classList.toggle('folded', s[3]);
    });
    dirty.forEach(function (s) { var el = byPath(root, s[0]); if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) { el.value = s[1]; el.checked = s[2]; } });
    if (focus) { var f = byPath(root, focus); if (f && f.focus) try { f.focus({ preventScroll: true }); } catch (e) { } }
    var an = anchor !== null && byPath(root, anchor);
    if (an) window.scrollTo(0, y + an.getBoundingClientRect().top - aTop);
    else window.scrollTo(0, y);
  }
  // 骨架：還沒有資料時先畫出版面（灰色條），不顯示「讀取中」
  // 小書籤分頁（和設備維修進度查詢一樣）：list＝[[值, 名稱], ...]，按鈕帶 data-<attr>＝值，選中的加 on
  function tabs(list, cur, attr, cls) {
    return '<div class="bk-bar' + (cls ? ' ' + cls : '') + '"><div class="bk-tabs">' + list.map(function (t) {
      return '<button type="button" data-' + attr + '="' + esc(t[0]) + '" class="' + (String(t[0]) === String(cur) ? 'on' : '') + '">' + esc(t[1]) + '</button>';
    }).join('') + '</div></div>';
  }
  function skel(n) {
    var h = '';
    for (var i = 0; i < (n || 3); i++) h += '<div class="sk-row"><i></i><i></i></div>';
    return '<div class="card sk" aria-busy="true">' + h + '</div>';
  }

  // ---- 本機暫存：先顯示上次的資料，再背景更新 ----
  function cache(k, v) {
    var key = 'c.' + k;
    if (v === undefined) return store(key);
    store(key, v === null ? null : { t: Date.now(), v: v });
  }
  function cached(k) { var c = cache(k); return c ? c.v : null; }
  // 機密資料（申請與通報）只放記憶體：換頁時瞬間顯示，關掉網頁或登出就沒了，不會留在手機裡
  var mem = {}, gen = 0;
  function memGet(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? JSON.parse(mem[k]) : null; }
  function memSet(k, v) { if (v === null) delete mem[k]; else mem[k] = JSON.stringify(v); }
  function oldOf(k, o) { return o && o.mem ? memGet(k) : cached(k); }
  function putOf(k, v, o) { if (o && o.mem) memSet(k, v); else cache(k, v); }
  function clearCache() {
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY + 'c.') === 0) localStorage.removeItem(k); });
    } catch (e) { }
    mem = {}; gen++; warmQ = []; inflight = {};
    clearFiles();
  }
  // 有暫存就馬上 render，同時背景取得最新資料；資料有變才重畫
  // opts.mem：只存在記憶體（見上面）
  async function swr(key, fetcher, render, opts) {
    var old = oldOf(key, opts), g = gen;
    if (old !== null) render(old, true);
    var fresh;
    try { fresh = await run(function () { return inflight[key] || fetcher(); }, { silent: true, report: old === null }); }
    catch (e) { return old; }
    if (g !== gen) return fresh; // 中途登出：不要再存
    if (old !== null && saving > 0) return fresh; // 還有修改在背景送出：這份可能是送出前的舊資料，不要蓋掉畫面（送完會再更新）
    putOf(key, fresh, opts);
    if (old === null) render(fresh, false);
    else if (JSON.stringify(old) !== JSON.stringify(fresh)) quietApply(function () { render(fresh, false); }, 'swr:' + key); // 和畫面一樣就什麼都不做
    return fresh;
  }
  // 存檔後：用後端回傳的資料更新暫存（不清掉暫存，回到那頁還是瞬間顯示）；fetcher 有給就在背景重抓
  function refresh(key, fetcher, opts) {
    var g = gen;
    var p = inflight[key] = Promise.resolve().then(fetcher);
    p.then(function (v) { if (g === gen) putOf(key, v, opts); }, function () { })
      .then(function () { if (inflight[key] === p) delete inflight[key]; });
    return p;
  }
  // 預先載入：在背景一個一個抓（不同時發一堆），已經有暫存的跳過；失敗不跳錯誤
  var warmQ = [], warming = false, inflight = {};
  function warm(key, fetcher, opts) {
    warmQ.push([key, fetcher, opts]);
    if (!warming) nextWarm();
  }
  function nextWarm() {
    var t = warmQ.shift();
    if (!t) { warming = false; return; }
    warming = true;
    if (oldOf(t[0], t[2]) !== null) return nextWarm();
    var g = gen, k = t[0];
    var p = inflight[k] = Promise.resolve().then(t[1]);
    p.then(function (v) { if (g === gen) putOf(k, v, t[2]); }, function (e) { if (e && e.auth) warmQ = []; })
      .then(function () { if (inflight[k] === p) delete inflight[k]; setTimeout(nextWarm, 200); });
  }

  // ---- 附件記憶體快取：同一次開網頁內，同一個檔案只抓一次（不存進手機；總量超過 30 MB 丟掉最舊的） ----
  var files = new Map(), fileBytes = 0, FILE_MAX = 30 * 1024 * 1024, fileUrls = [];
  function fileGet(key, load) {
    var e = files.get(key);
    if (e) { files.delete(key); files.set(key, e); return e.p; } // 最近用過的排到最後
    e = { size: 0, done: false, url: null };
    e.p = Promise.resolve().then(load).then(function (x) {
      e.done = true;
      if (files.get(key) === e) { e.size = String(x.base64 || '').length; fileBytes += e.size; trimFiles(); }
      return x;
    }, function (err) { if (files.get(key) === e) files.delete(key); throw err; });
    files.set(key, e);
    return e.p;
  }
  function trimFiles() {
    var it = files.keys();
    while (fileBytes > FILE_MAX && files.size > 1) {
      var k = it.next().value, e = files.get(k);
      files.delete(k); fileBytes -= e.size;
    }
  }
  // 縮圖用：回傳 Promise<網址>，同一個檔案共用同一個網址（BM.fileUrl 是另一個：Google Drive 連結）
  function fileSrc(key, load) {
    return fileGet(key, load).then(function (x) {
      var e = files.get(key);
      if (e && e.url) return e.url;
      var u = URL.createObjectURL(b64Blob(x));
      fileUrls.push(u);
      if (e) e.url = u;
      return u;
    });
  }
  function fileReady(key) { var e = files.get(key); return !!(e && e.done); }
  function clearFiles() {
    fileUrls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) { } });
    files = new Map(); fileBytes = 0; fileUrls = [];
  }

  function modal(html, opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' +
      (opts.locked ? '' : '<button class="modal-x" aria-label="關閉">×</button>') + html + '</div>';
    document.body.appendChild(wrap);
    document.body.classList.add('noscroll');
    var close = function () { wrap.remove(); if (!document.querySelector('.modal-wrap')) document.body.classList.remove('noscroll'); if (opts.onClose) opts.onClose(); };
    if (!opts.locked) {
      wrap.querySelector('.modal-x').onclick = close;
      wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    }
    return { el: wrap.querySelector('.modal'), close: close };
  }

  // 網站自己的確認視窗（取代瀏覽器內建的 confirm，標題不會出現網址）
  // msg 第一行當標題、其餘當說明；opts：{ title, ok, cancel, danger }。回傳 Promise<true/false>
  function ask(msg, opts) {
    opts = opts || {};
    var lines = String(msg || '').split('\n');
    var title = opts.title || lines.shift();
    var body = (opts.title ? lines : lines).join('\n').trim();
    var danger = opts.danger !== undefined ? opts.danger : /刪除|移除/.test(title);
    return new Promise(function (resolve) {
      var done = false;
      var m = modal('<h2 class="ask-title">' + esc(title) + '</h2>' + (body ? '<p class="ask-body">' + esc(body).replace(/\n/g, '<br>') + '</p>' : '') +
        '<div class="btn-row ask-btns"><button class="btn ghost" data-no>' + esc(opts.cancel || '取消') + '</button>' +
        '<button class="btn' + (danger ? ' danger-fill' : '') + '" data-yes>' + esc(opts.ok || '確定') + '</button></div>',
        { onClose: function () { if (!done) resolve(false); } });
      var finish = function (v) { done = true; if (v) askAt = Date.now(); m.close(); resolve(v); };
      m.el.querySelector('[data-yes]').onclick = function () { finish(true); };
      m.el.querySelector('[data-no]').onclick = function () { finish(false); };
      m.el.querySelector('[data-yes]').focus();
    });
  }
  // 只有一個「知道了」按鈕的通知視窗；opts：{ tone: 'ok' | 'warn' }
  function notice(title, body, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var m = modal('<div class="notice ' + (opts.tone || 'ok') + '"><h2 class="ask-title">' + esc(title) + '</h2>' +
        (body ? '<p class="ask-body">' + esc(body).replace(/\n/g, '<br>') + '</p>' : '') +
        '<div class="btn-row ask-btns"><button class="btn" data-yes>知道了</button></div></div>', { onClose: function () { resolve(); } });
      m.el.querySelector('[data-yes]').onclick = function () { m.close(); };
      m.el.querySelector('[data-yes]').focus();
    });
  }

  function meetTimesHtml(ev, myRegion) {
    var dates = ev.dates || [];
    if (!dates.length) return '';
    var rows = dates.map(function (d) {
      var m = (ev.meetTimes || {})[d];
      var label = dates.length > 1 ? '<span class="mt-date">' + fmtDate(d, false) + '</span>' : '';
      if (!m) return '<div class="mt-row">' + label + '<span class="muted">待補</span></div>';
      if (m.mode === 'all') return '<div class="mt-row">' + label + '<span class="mt-chip mine">全區 ' + esc(m.all || '待補') + '</span></div>';
      return '<div class="mt-row">' + label + ['北', '中', '南'].map(function (r) {
        return '<span class="mt-chip' + (r === myRegion ? ' mine' : '') + '">' + r + '區 ' + esc(m[r] || '待補') + '</span>';
      }).join('') + '</div>';
    });
    return rows.join('');
  }

  // ---- 版本與問題回報 ----
  var VERSION = '2.36.1'; // 與後端 gas/Code.gs 的 BACKEND_VERSION 一律相同
  var UPDATED = '2027/01/02';

  function footer(pageName, whoFn) {
    var f = document.createElement('footer');
    f.className = 'site-foot';
    f.innerHTML = '<span>版本 v' + VERSION + '・更新日期 ' + UPDATED + '</span>' +
      '<button type="button" class="link-btn">回報問題</button>';
    document.body.appendChild(f);
    f.querySelector('button').onclick = function () {
      var who = (whoFn && whoFn()) || '';
      var m = modal('<h2>回報問題</h2>' +
        '<label class="f" for="rpWho">姓名</label><input class="input" id="rpWho" value="' + esc(who) + '" maxlength="40">' +
        '<label class="f" for="rpType">問題類型</label><select class="input" id="rpType">' +
        ['畫面問題', '數據問題', '優化建議', '其他'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>' +
        '<label class="f" for="rpMsg">內容</label><textarea class="input" id="rpMsg" maxlength="1000"></textarea>' +
        '<label class="f">附件</label><div class="att-files" id="rpFile"><label class="file-add">＋ 截圖或照片<input type="file" id="rpPick" accept="' + UploadCore.accept('feedback') + '" hidden></label></div>' +
        '<div class="btn-row"><button class="btn block" id="rpSend">送出</button></div>');
      var shot = null;
      m.el.querySelector('#rpPick').onchange = async function () {
        var file = this.files[0];
        if (!file) return;
        try { await checkFile(file, 'feedback'); } catch (e) { this.value = ''; return; }
        var r = new FileReader();
        r.onload = function () {
          shot = { name: file.name, mime: mimeOf(file), base64: String(r.result).split(',')[1] };
          m.el.querySelector('#rpFile').innerHTML = '<span class="file-chip"><button type="button" class="fc-name" id="rpPv">' + esc(file.name) + '</button><button type="button" id="rpRm" aria-label="移除">×</button></span>';
          m.el.querySelector('#rpPv').onclick = function () { previewFile(file); };
          m.el.querySelector('#rpRm').onclick = function () { shot = null; m.el.querySelector('#rpFile').innerHTML = '<span class="small muted">已移除</span>'; };
        };
        r.readAsDataURL(file);
      };
      m.el.querySelector('#rpSend').onclick = async function () {
        var msg = m.el.querySelector('#rpMsg').value.trim();
        if (!msg) return toast('請填寫內容', true);
        await run(function () {
          return api('reportIssue', { token: store('staffToken') || '', who: m.el.querySelector('#rpWho').value.trim(), page: pageName, message: msg, type: m.el.querySelector('#rpType').value,
            fileName: shot ? shot.name : '', mimeType: shot ? shot.mime : '', base64: shot ? shot.base64 : '',
            version: VERSION, userAgent: navigator.userAgent });
        });
        toast('已送出，謝謝你的回報');
        m.close();
      };
    };
  }

  // 年度按鈕列（2023～明年），點一下就切換
  function yearChips(current, opts) {
    opts = opts || {};
    var y = Number(today().slice(0, 4));
    var html = '';
    for (var i = y + (opts.noNext ? 0 : 1); i >= 2023; i--) {
      var on = String(i) === String(current);
      html += '<button type="button" class="btn small ' + (on ? '' : 'ghost') + '" data-year="' + i + '"' + (on ? ' aria-pressed="true"' : '') + '>' +
        (opts.label ? opts.label(String(i)) : i) + '</button>';
    }
    return '<div class="year-chips">' + html + '</div>';
  }

  // 參加紀錄的年度下拉選單（2023～明年，預設今年）
  function yearSelect(current, id) {
    var y = Number(today().slice(0, 4));
    var opts = '';
    for (var i = y + 1; i >= 2023; i--) opts += '<option value="' + i + '"' + (String(i) === String(current) ? ' selected' : '') + '>' + i + ' 年</option>';
    return '<select class="input" id="' + id + '" aria-label="年度" style="max-width:180px">' + opts + '</select>';
  }
  // 參加紀錄上方的說明：更新時間＋（匯入說明）
  function recordsHead(rec) {
    return '<p class="small muted" style="margin:8px 4px 0">每次活動結束後隔日更新' + (rec.updatedAt ? '，上次更新：' + esc(rec.updatedAt) : '') +
      (rec.locked ? '　<span class="badge gray">🔒 已結算鎖定</span>' : '') + '</p>' +
      '<div style="height:10px"></div>';
  }

  // ---- 全員參加紀錄表（報名頁的主管/管理員、管理頁共用）----
  // 欄位：員工｜參加場次（日期＋活動）｜次數；點「員工」「次數」表頭排序，再點一次反向
  var recSort = { key: 'total', dir: -1 };
  function recordsTable(box, rec) {
    function draw() {
      var people = rec.people.slice().sort(function (a, b) {
        var byName = String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });
        if (recSort.key === 'name') return byName * recSort.dir;
        return (a.total - b.total) * recSort.dir || byName;
      });
      var th = function (key, label) {
        var on = recSort.key === key;
        var arrow = on ? (recSort.dir > 0 ? ' ▲' : ' ▼') : ' <span class="sort-hint">▲▼</span>';
        return '<th class="sortable' + (on ? ' on' : '') + '" data-sort="' + key + '" role="button" tabindex="0" aria-sort="' +
          (on ? (recSort.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + label + arrow + '</th>';
      };
      box.innerHTML = '<div class="scroll-x card" style="padding:0"><table class="grid rec-table"><thead><tr>' +
        th('name', '員工') + '<th>參加場次</th>' + th('total', '次數') + '</tr></thead><tbody>' +
        (people.length ? people.map(function (p) {
          return '<tr><td style="white-space:nowrap"><b>' + esc(p.name) + '</b></td><td>' +
            (p.items.map(function (i) { return '<div>' + esc(i.date.slice(5).replace('-', '/') + ' ' + i.name) + '</div>'; }).join('') || '<span class="muted">—</span>') +
            '</td><td class="num"><b>' + p.total + '</b></td></tr>';
        }).join('') : '<tr><td colspan="3" class="muted">尚無資料</td></tr>') + '</tbody></table></div>';
      box.querySelectorAll('[data-sort]').forEach(function (h) {
        var go = function () {
          var k = h.dataset.sort;
          if (recSort.key === k) recSort.dir = -recSort.dir;
          else recSort = { key: k, dir: k === 'name' ? 1 : -1 };
          draw();
        };
        h.onclick = go;
        h.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
      });
    }
    draw();
  }

  // 流程圖 O——O——O：圓圈上面是「日期＋動作」（例：11/27申訴），下面是人名（例：Liz）
  // steps：[{ date, who, act, state: done|cur|todo|bad, opt }]；mini＝清單裡的小尺寸
  function steps(list, mini) {
    return '<div class="steps' + (mini ? ' mini' : '') + '">' + (list || []).map(function (s) {
      return '<div class="st ' + (s.state || 'todo') + (s.opt ? ' opt' : '') + '"><em><span>' + esc(s.date || '') + '</span>' + esc(s.act || '') + '</em><i></i><b>' + esc(s.who || '') + '</b></div>';
    }).join('') + '</div>';
  }

  // ---------------- 附件（休假申請、公告、申請與通報共用） ----------------
  // 點附件都開全畫面閱讀（見下面 showFile），看完再決定要不要下載
  // 選檔時先檢查一次（規則在 upload-core.js，後端會再檢查）：不行就跳出原因並丟出 e.shown；place 是哪個上傳口
  async function checkFile(file, place) {
    var r = UploadCore.pre(place, file.name, file.size);
    if (r.ok) {
      var buf;
      try { buf = await (UploadCore.headOnly(r.ext) ? file.slice(0, 4096) : file).arrayBuffer(); }
      catch (e) { r = { ok: false, msg: '檔案讀不出來，請重新選一次' }; }
      if (buf) r = UploadCore.check(place, file.name, file.size, new Uint8Array(buf));
    }
    if (r.ok) return r;
    toast(r.msg, true);
    var err = new Error(r.msg); err.shown = true; throw err;
  }
  var FILE_ACCEPT = UploadCore.accept('att');
  var EXT_MIME = {
    pdf: 'application/pdf', doc: 'application/msword', xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', txt: 'text/plain'
  };
  function mimeOf(file) {
    var ext = String(file.name || '').split('.').pop().toLowerCase();
    return file.type || EXT_MIME[ext] || 'application/octet-stream';
  }
  function fileKind(f) {
    var m = String(f.mime || ''), n = String(f.name || '').toLowerCase();
    if (/^image\//.test(m)) return { k: 'img', tag: '', name: '照片' };
    if (/pdf/.test(m) || /\.pdf$/.test(n)) return { k: 'pdf', tag: 'PDF', name: 'PDF' };
    if (/word|msword/.test(m) || /\.docx?$/.test(n)) return { k: 'word', tag: 'W', name: 'Word' };
    if (/excel|spreadsheet/.test(m) || /\.xlsx?$/.test(n)) return { k: 'excel', tag: 'X', name: 'Excel' };
    if (/^audio\//.test(m) || /\.(m4a|mp3)$/.test(n)) return { k: 'file', tag: '錄音', name: '錄音' };
    if (/^text\/plain/.test(m) || /\.txt$/.test(n)) return { k: 'file', tag: 'TXT', name: '文字檔' };
    return { k: 'file', tag: '檔案', name: '檔案' };
  }
  // 縮圖按鈕（attr 例如 'data-fid="..."'）
  function fileThumb(f, attr) {
    var t = fileKind(f);
    return '<button type="button" class="att-th k-' + t.k + (t.k === 'img' ? ' img' : '') + '" ' + attr + '>' +
      (t.tag ? '<i>' + t.tag + '</i>' : '') + '<small>' + esc(f.name) + '</small></button>';
  }
  function txtDecode(buf) {
    var u = new TextDecoder('utf-8').decode(buf);
    if (u.indexOf('\uFFFD') >= 0) { try { return new TextDecoder('big5').decode(buf); } catch (e) { } }
    return u.replace(/^\uFEFF/, '');
  }
  function b64Blob(x) {
    var bin = atob(x.base64), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: x.mime });
  }
  function isPhone() { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); }
  function saveBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name || 'file';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  // ---- 附件預覽視窗：上方檔名、中間預覽、下方「下載」「關閉」 ----
  // 照片直接顯示；PDF、Word（.docx）、Excel（.xlsx）第一次開時才載入 assets/preview.js（再由它載入 assets/vendor/ 的工具）
  // 舊版 Excel（.xls）第一次開時另外載入 SheetJS；舊版 Word（.doc）和其他格式：顯示「格式無法預覽」，可以下載
  var pvLoad = null;
  function loadPreview() {
    return pvLoad || (pvLoad = new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = 'assets/preview.js?v=' + VERSION;
      s.onload = function () { window.BMPreview ? ok(window.BMPreview) : no(new Error('preview')); };
      s.onerror = function () { pvLoad = null; s.remove(); no(new Error('preview')); };
      document.head.appendChild(s);
    }));
  }
  function pvType(name, mime) {
    var n = String(name || '').toLowerCase(), m = String(mime || '');
    if (/^image\//.test(m)) return 'img';
    if (/\.pdf$/.test(n) || /pdf/.test(m)) return 'pdf';
    if (/\.docx$/.test(n) || /wordprocessingml/.test(m)) return 'docx';
    if (/\.xlsx$/.test(n) || /spreadsheetml/.test(m)) return 'xlsx';
    if (/\.xls$/.test(n) || /vnd\.ms-excel/.test(m)) return 'xls';
    if (/^audio\//.test(m) || /\.(m4a|mp3)$/.test(n)) return 'audio';
    if (/^text\/plain/.test(m) || /\.txt$/.test(n)) return 'txt';
    return '';
  }
  // ---- 分割按鈕（全站共用）：主動作在左，按右邊 ▲ 展開其他動作 ----
  // main：主按鈕的 HTML（自己帶 id／class）；items：選單裡每一項的 HTML（button、label、a 都可以，危險動作加 class="d"）
  // 選單開關、點外面關掉由下面統一處理；各項的動作照平常用 id 綁
  function split(main, items) {
    if (!items || !items.length) return main;
    return '<span class="split' + (/class="[^"]*\bghost\b/.test(main) ? ' ghost' : '') + '">' + main +
      '<button type="button" class="btn split-arr" aria-label="更多" aria-haspopup="true" aria-expanded="false">▲</button>' +
      '<div class="split-menu" role="menu" hidden>' + items.join('') + '</div></span>';
  }
  function splitClose(except) {
    document.querySelectorAll('.split-menu:not([hidden])').forEach(function (m) {
      if (m === except) return;
      m.hidden = true; m.classList.remove('down', 'left');
      var a = m.parentElement.querySelector('.split-arr'); if (a) a.setAttribute('aria-expanded', 'false');
    });
  }
  document.addEventListener('click', function (e) {
    var arr = e.target.closest && e.target.closest('.split-arr');
    if (arr) {
      var m = arr.parentElement.querySelector('.split-menu');
      splitClose(m);
      m.hidden = !m.hidden; m.classList.remove('down', 'left');
      arr.setAttribute('aria-expanded', String(!m.hidden));
      if (!m.hidden && m.getBoundingClientRect().top < 8) m.classList.add('down'); // 上面放不下：改往下開
      if (!m.hidden && m.getBoundingClientRect().left < 8) m.classList.add('left'); // 左邊超出畫面：改靠左對齊
      return;
    }
    // 點選單裡的項目（選檔案的 label 除外，等選完檔案）或點外面：關掉選單
    if (e.target.closest && e.target.closest('.split-menu label')) return;
    splitClose();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') splitClose(); });
  document.addEventListener('change', function (e) { if (e.target.closest && e.target.closest('.split-menu')) splitClose(); }, true);
  // ---- 圖示按鈕（下載、列印、編輯、刪除）：一般常見圖示，滑鼠停著會顯示文字 ----
  // kind：'download' | 'print' | 'edit' | 'delete' | 'stamp' | 'erase' | 'close' | 'ok'；attr：其他屬性（id、data-…）；cls：額外 class（例如 'small'）
  var IBTN = {
    download: ['下載', '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'],
    print: ['列印', '<path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7z"/>'],
    edit: ['編輯', '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>'],
    'delete': ['刪除', '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'],
    stamp: ['數位簽章', '<path d="M10 14c0-2.2-2-3.4-2-6a4 4 0 0 1 8 0c0 2.6-2 3.8-2 6M5 14h14v3.5H5zM6 21h12"/>'],
    erase: ['清除', '<path d="M8.5 19.5l-4.6-4.6a1.5 1.5 0 0 1 0-2.1l8.7-8.7a1.5 1.5 0 0 1 2.1 0l5.2 5.2a1.5 1.5 0 0 1 0 2.1l-8.1 8.100zM8.300 8.500l7.300 7.300M8.500 19.500H20"/>'],
    close: ['取消', '<path d="M6 6l12 12M18 6L6 18"/>'],
    ok: ['完成', '<path d="M5 12.500l4.500 4.500L19 7.500"/>'] // 主要按鈕：實心
  };
  function ibtn(kind, attr, cls, label) {
    var k = IBTN[kind], t = label || k[0];
    return '<button type="button" class="btn ibtn' + (kind === 'delete' ? ' danger' : kind === 'ok' ? '' : ' ghost') + (cls ? ' ' + cls : '') + '" aria-label="' + t + '" title="' + t + '" ' + (attr || '') + '>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + k[1] + '</svg></button>';
  }
  // ---- 全畫面閱讀（附件、影片共用）：上方 ‹、檔名、下載；按 ‹、手機返回鍵、Esc、瀏覽器上一頁都會關，回到打開前的畫面 ----
  // html：中間的內容；opts.dark：黑底（照片、影片、錄音）；opts.onDownload：有給才顯示「下載」；opts.onClose：關掉時
  var fvOpen = [];
  function viewer(name, html, opts) {
    opts = opts || {};
    var id = 'fv' + Date.now() + Math.random(), done = false;
    var el = document.createElement('div');
    el.className = 'fv' + (opts.dark ? ' dark' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="fv-bar"><button type="button" class="fv-back" aria-label="返回">‹</button><b class="fv-name">' + esc(name) + '</b>' +
      (opts.onDownload ? ibtn('download', '', 'fv-dl') : '') + '</div><div class="fv-body">' + html + '</div>';
    document.body.appendChild(el);
    document.body.classList.add('noscroll');
    var v = { el: el, body: el.querySelector('.fv-body'), id: id };
    // shut：真的關掉；close：先退回上一筆瀏覽紀錄（打開時多推了一筆，手機返回鍵才會是關掉而不是離開這頁）
    v.shut = function () {
      if (done) return; done = true;
      el.remove(); fvOpen.splice(fvOpen.indexOf(v), 1);
      window.removeEventListener('hashchange', v.shut);
      if (!document.querySelector('.modal-wrap, .fv')) document.body.classList.remove('noscroll');
      if (opts.onClose) { try { opts.onClose(); } catch (e) { console.error(e); } }
    };
    v.close = function () { if (done) return; if (history.state && history.state.fv === id) history.back(); else v.shut(); };
    history.pushState({ fv: id }, '');
    fvOpen.push(v);
    window.addEventListener('hashchange', v.shut);
    el.querySelector('.fv-back').onclick = v.close;
    if (opts.onDownload) el.querySelector('.fv-dl').onclick = opts.onDownload;
    return v;
  }
  window.addEventListener('popstate', function (e) {
    var top = fvOpen[fvOpen.length - 1];
    if (top && !(e.state && e.state.fv === top.id)) top.shut();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fvOpen.length) { e.preventDefault(); fvOpen[fvOpen.length - 1].close(); }
  });
  // blob：檔案內容；opts.noDownload：不顯示「下載」（例如還沒送出的本機檔案）
  function showFile(blob, name, opts) {
    opts = opts || {};
    var t = pvType(name, blob.type), url = t === 'img' || t === 'audio' ? URL.createObjectURL(blob) : null, stop = null, closed = false;
    var direct = t === 'img' || t === 'audio' || t === 'txt';
    var NONE = '<div class="pv-none">格式無法預覽</div>';
    var v = viewer(name, '<div class="pv-body' + (t && !direct ? ' pv-' + (t === 'xls' ? 'xlsx' : t) : '') + (t === 'img' ? ' pv-img' : '') + '">' +
      (t === 'img' ? '<img src="' + url + '" alt="">' : t === 'audio' ? '<audio controls preload="metadata" src="' + url + '"></audio>' :
        t === 'txt' ? '<pre class="pv-txt"></pre>' : t ? '<div class="pv-wait"></div>' : NONE) + '</div>',
      {
        dark: t === 'img' || t === 'audio',
        onDownload: opts.noDownload ? null : function () { saveBlob(blob, name); },
        onClose: function () { closed = true; if (url) URL.revokeObjectURL(url); if (stop) { try { stop(); } catch (e) { } } }
      });
    var body = v.body.querySelector('.pv-body');
    // 逐字稿（.txt）：UTF-8 讀不出來（亂碼）時改用 Big5
    if (t === 'txt') blob.arrayBuffer().then(function (buf) { if (!closed) body.querySelector('.pv-txt').textContent = txtDecode(buf); });
    if (t && !direct) loadPreview().then(function (P) {
      if (closed) return;
      return P.render(t, blob, body).then(function (s) { if (closed) { if (s) s(); } else stop = s; });
    }).catch(function () { if (!closed) { body.className = 'pv-body'; body.innerHTML = NONE; } });
    return v;
  }
  // load()：回傳 Promise<{ name, mime, base64 }>（從後端讀，不公開）
  // key：檔案的代號（例如 'newsFile|檔案ID'），有給就用記憶體快取，第二次開不用再等
  async function openFile(f, load, key) {
    var x = !key ? await run(load, { read: true }) : fileReady(key) ? await fileGet(key, load) : await run(function () { return fileGet(key, load); }, { read: true });
    var name = x.name || f.name;
    return showFile(b64Blob({ base64: x.base64, mime: x.mime || f.mime || mimeOf({ name: name }) }), name);
  }
  // 剛選好、還沒送出的附件（本機 File）：同樣全畫面，不顯示「下載」
  function previewFile(file) { return showFile(file, file.name, { noDownload: true }); }
  // 上傳清單的小標籤：記住本機檔案（keepLocal），點檔名就先預覽（bindChips）
  var localFiles = new WeakMap();
  function keepLocal(obj, file) { if (obj && typeof obj === 'object' && file) localFiles.set(obj, file); return obj; }
  function fileChip(f, i) {
    return '<span class="file-chip">' + (localFiles.has(f) ? '<button type="button" class="fc-name" data-pv="' + i + '">' + esc(f.name) + '</button>' : esc(f.name)) +
      '<button type="button" data-rm="' + i + '" aria-label="移除">×</button></span>';
  }
  function bindChips(box, files) {
    if (box) box.querySelectorAll('[data-pv]').forEach(function (b) { b.onclick = function () { var f = localFiles.get(files[+b.dataset.pv]); if (f) previewFile(f); }; });
  }
  // ---------------- 「我的」：健檢下次建議日、電話顯示 ----------------
  // 勞工健康保護規則第 17 條：未滿 40 歲每 5 年、40～64 歲每 3 年、65 歲以上每年。
  // 依上次健檢時的年齡算；下次之前跨過 40 或 65 歲，從跨過那天起改用新的頻率（取比較早的日期）。born、last：YYYY-MM-DD
  function addYears(d, n) {
    var p = d.split('-').map(Number);
    var x = new Date(Date.UTC(p[0] + n, p[1] - 1, p[2]));
    return x.toISOString().slice(0, 10);
  }
  function ageAt(born, d) {
    var a = Number(d.slice(0, 4)) - Number(born.slice(0, 4));
    return d.slice(5) < born.slice(5) ? a - 1 : a;
  }
  function healthGap(age) { return age >= 65 ? 1 : age >= 40 ? 3 : 5; }
  function healthNext(born, last) {
    var ok = /^\d{4}-\d{2}-\d{2}$/;
    if (!ok.test(born || '') || !ok.test(last || '')) return '';
    var next = addYears(last, healthGap(ageAt(born, last)));
    [40, 65].forEach(function (t) {
      var cross = addYears(born, t);
      if (cross > last && cross < next) {
        var alt = addYears(last, healthGap(t));
        if (alt < cross) alt = cross;
        if (alt < next) next = alt;
      }
    });
    return next;
  }
  function fmtPhone(v) {
    var d = String(v || '');
    return /^09\d{8}$/.test(d) ? d.slice(0, 4) + '-' + d.slice(4, 7) + '-' + d.slice(7) : d;
  }
  // ---------------- 公告、規章：讀過的人（標題右邊最多 3 個頭像，超過顯示 +N；點了看全部） ----------------
  function readStack(el, kind, id, token) {
    if (!el || !BM.avatars) return;
    var face = function (p, size) { return BM.avatars.html(p, size) || '<span class="ava-def sm">' + (BM.icon ? BM.icon('me') : '') + '</span>'; };
    api('readers', { token: token, kind: kind, id: id }).then(function (list) {
      if (!list || !list.length || !document.body.contains(el)) return;
      var extra = list.length - 3;
      el.innerHTML = '<button type="button" class="rd-stack" aria-label="已讀 ' + list.length + ' 人">' +
        list.slice(0, 3).map(function (p) { return '<span class="rd-face">' + face(p, 26) + '</span>'; }).join('') +
        (extra > 0 ? '<span class="rd-more">+' + extra + '</span>' : '') + '</button>';
      el.firstChild.onclick = function () {
        modal('<h2>已讀（' + list.length + '）</h2><div class="rd-list">' + list.map(function (p) {
          return '<div class="rd-who">' + face(p, 32) + '<span>' + esc(p.en) + '</span></div>';
        }).join('') + '</div>');
      };
    }).catch(function () { });
  }
  // ---------------- 時間欄位 ----------------
  // 手機、平板（手指操作）：點了從下方跳出滑動選單；中間的數字點一下可直接輸入
  // 電腦（滑鼠操作）：間隔 30 分鐘以上用下拉選單，其他直接打字（0850、8:50 都會變成 08:50）
  // o.step 分鐘間隔、o.min／o.max 範圍（HH:MM）、o.clear 可清空
  function useWheel() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
  function timeInput(attrs, value, o) {
    o = o || {};
    var step = o.step || 1, mn = o.min || '00:00', mx = o.max || '23:59';
    var rng = ' data-min="' + mn + '" data-max="' + mx + '"' + (o.clear ? ' data-clear="1"' : '');
    if (useWheel()) return '<input class="input tp" type="text" readonly ' + (attrs || '') + ' value="' + esc(value || '') + '" placeholder="--:--" data-step="' + step + '"' + rng + '>';
    if (step >= 30) {
      var toM = function (s) { var a = String(s).split(':'); return (+a[0]) * 60 + (+a[1] || 0); };
      var list = [];
      for (var t = toM(mn); t <= toM(mx); t += step) list.push(p2(Math.floor(t / 60)) + ':' + p2(t % 60));
      if (value && list.indexOf(value) < 0) { list.push(value); list.sort(); }
      return '<select class="input tp-sel" ' + (attrs || '') + '>' + (o.clear || !value ? '<option value="">--:--</option>' : '') +
        list.map(function (v) { return '<option' + (v === value ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select>';
    }
    return '<input class="input tp-type" type="text" inputmode="numeric" maxlength="5" autocomplete="off" ' + (attrs || '') + ' value="' + esc(value || '') + '" placeholder="--:--"' + rng + '>';
  }
  // 打字的時間欄位：離開欄位時整理成 HH:MM；格式不對或超出範圍就紅框＋說明，存檔按鈕先擋下
  function typedTime(s) {
    s = String(s || '').trim().replace(/[：.]/g, ':');
    var m = /^(\d{1,2}):(\d{1,2})$/.exec(s) || /^(\d{1,2})(\d{2})$/.exec(s) || /^(\d{1,2})()$/.exec(s);
    if (!m) return null;
    var h = +m[1], mi = +(m[2] || 0);
    return h > 23 || mi > 59 ? null : p2(h) + ':' + p2(mi);
  }
  function checkTyped(inp) {
    var raw = inp.value.trim(), msg = '';
    if (raw) {
      var v = typedTime(raw);
      if (!v) msg = '時間格式不對';
      else if (v < inp.dataset.min || v > inp.dataset.max) { inp.value = v; msg = '時間要在 ' + inp.dataset.min + '–' + inp.dataset.max; }
      else if (v !== raw) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    inp.classList.toggle('bad', !!msg);
    var e = inp.nextElementSibling && inp.nextElementSibling.classList.contains('tp-err') ? inp.nextElementSibling : null;
    if (msg && !e) { e = document.createElement('div'); e.className = 'tp-err'; inp.insertAdjacentElement('afterend', e); }
    if (e) { if (msg) e.textContent = msg; else e.remove(); }
    return !msg;
  }
  document.addEventListener('focusout', function (e) { if (e.target.classList && e.target.classList.contains('tp-type')) checkTyped(e.target); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button.btn');
    if (!b || b.classList.contains('ghost')) return;
    var scope = b.closest('.modal, .content, main') || document;
    var bad = scope.querySelector('input.tp-type.bad:not(:disabled)');
    if (!bad) return;
    e.preventDefault(); e.stopImmediatePropagation();
    bad.focus();
  }, true);
  var TP_H = 52;
  function p2(n) { return ('0' + n).slice(-2); }
  function openTime(inp) {
    if (document.querySelector('.tp-wrap')) return;
    var step = Math.max(1, +inp.dataset.step || 1);
    var toM = function (s) { var a = String(s).split(':'); return (+a[0]) * 60 + (+a[1] || 0); };
    var mn = toM(inp.dataset.min || '00:00'), mx = toM(inp.dataset.max || '23:59');
    var cur = /^\d{2}:\d{2}$/.test(inp.value) ? toM(inp.value) : Math.min(mx, Math.max(mn, Math.round((new Date().getHours() * 60 + new Date().getMinutes()) / step) * step));
    var val = { h: Math.floor(cur / 60), m: cur % 60 };
    var lists = { h: [], m: [] }, sync = {};
    for (var h = Math.floor(mn / 60); h <= Math.floor(mx / 60); h++) lists.h.push(h);
    for (var m = 0; m < 60; m += step) lists.m.push(m);
    var lb = inp.id && document.querySelector('label[for="' + inp.id + '"]');
    var title = (lb && lb.textContent) || inp.getAttribute('aria-label') || (inp.previousElementSibling && inp.previousElementSibling.tagName === 'LABEL' && inp.previousElementSibling.textContent) || '時間';
    var wrap = document.createElement('div');
    wrap.className = 'tp-wrap';
    wrap.innerHTML = '<div class="tp-sheet" role="dialog" aria-modal="true"><div class="tp-head"><b>' + esc(title) + '</b>' +
      (inp.dataset.clear ? '<button type="button" class="btn small ghost" data-clr>清除</button>' : '') + '<button type="button" class="btn small" data-ok>確定</button></div>' +
      '<div class="tp-body"><div class="tp-line"></div><div class="tp-col" data-c="h"></div><span class="tp-colon">:</span><div class="tp-col" data-c="m"></div></div></div>';
    document.body.appendChild(wrap);
    var sheet = wrap.firstChild;
    var close = function () { wrap.remove(); try { inp.blur(); } catch (e) { } };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    function build(c) {
      var col = sheet.querySelector('[data-c="' + c + '"]');
      if (lists[c].indexOf(val[c]) < 0) { lists[c].push(val[c]); lists[c].sort(function (a, b) { return a - b; }); } // 手動輸入的數字也放進去
      col.innerHTML = '<div class="tp-list">' + lists[c].map(function (n) { return '<div class="tp-it" data-n="' + n + '">' + p2(n) + '</div>'; }).join('') + '</div>' +
        '<input class="tp-in" inputmode="numeric" maxlength="2" aria-label="' + (c === 'h' ? '時' : '分') + '">';
      var list = col.firstChild, edit = col.lastChild, t = 0;
      var mark = function () { Array.prototype.forEach.call(list.children, function (x) { x.classList.toggle('on', +x.dataset.n === val[c]); }); };
      var user = false;
      ['touchstart', 'pointerdown', 'wheel', 'keydown'].forEach(function (ev) { list.addEventListener(ev, function () { user = true; }, { passive: true }); });
      sync[c] = function () { if (user && !edit.classList.contains('on')) val[c] = lists[c][Math.max(0, Math.min(lists[c].length - 1, Math.round(list.scrollTop / TP_H)))]; };
      var go = function (smooth) { user = false; var i = lists[c].indexOf(val[c]); list.scrollTo({ top: i * TP_H, behavior: smooth ? 'smooth' : 'auto' }); mark(); };
      list.addEventListener('scroll', function () {
        clearTimeout(t);
        t = setTimeout(function () { var i = Math.max(0, Math.min(lists[c].length - 1, Math.round(list.scrollTop / TP_H))); val[c] = lists[c][i]; mark(); }, 90);
      });
      list.addEventListener('click', function (e) {
        var it = e.target.closest('.tp-it'); if (!it) return;
        if (+it.dataset.n !== val[c]) { val[c] = +it.dataset.n; return go(true); }
        // 點中間的數字：直接打字
        edit.value = p2(val[c]); edit.classList.add('on'); edit.focus(); edit.select();
      });
      var commit = function () {
        if (!edit.classList.contains('on')) return;
        edit.classList.remove('on');
        var n = parseInt(edit.value, 10);
        if (isNaN(n)) return;
        n = c === 'h' ? Math.max(lists.h[0], Math.min(lists.h[lists.h.length - 1], n)) : Math.max(0, Math.min(59, n));
        val[c] = n;
        build(c);
      };
      edit.addEventListener('input', function () { edit.value = edit.value.replace(/\D/g, ''); if (edit.value.length === 2) { commit(); var nx = c === 'h' && sheet.querySelector('[data-c="m"] .tp-it.on'); if (nx) nx.click(); } });
      edit.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      edit.addEventListener('blur', commit);
      go(false); setTimeout(function () { go(false); }, 0);
    }
    build('h'); build('m');
    var ok = sheet.querySelector('[data-ok]');
    ok.onclick = function () {
      Array.prototype.forEach.call(sheet.querySelectorAll('.tp-in.on'), function (x) { x.blur(); });
      sync.h(); sync.m();
      var v = Math.min(mx, Math.max(mn, val.h * 60 + val.m));
      set(p2(Math.floor(v / 60)) + ':' + p2(v % 60));
    };
    var clr = sheet.querySelector('[data-clr]');
    if (clr) clr.onclick = function () { set(''); };
    function set(v) {
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      close();
    }
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('input.tp');
    if (t && !t.disabled) openTime(t);
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('tp') && !t.disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTime(t); }
  });

  return {
    timeInput: timeInput, useWheel: useWheel,
    steps: steps, FILE_ACCEPT: FILE_ACCEPT, checkFile: checkFile, mimeOf: mimeOf, fileKind: fileKind, fileThumb: fileThumb, openFile: openFile, previewFile: previewFile, viewer: viewer, split: split, ibtn: ibtn, txtDecode: txtDecode, keepLocal: keepLocal, fileChip: fileChip, bindChips: bindChips, b64Blob: b64Blob,
    healthNext: healthNext, fmtPhone: fmtPhone, readStack: readStack,
    fileGet: fileGet, fileSrc: fileSrc, memCache: memSet, memCached: memGet, warm: warm, refresh: refresh,
    save: save, savingNow: function () { return saving > 0; }, quietApply: quietApply, skel: skel, tabs: tabs, userBusy: userBusy,
    VERSION: VERSION, UPDATED: UPDATED, footer: footer, cache: cache, cached: cached, clearCache: clearCache, swr: swr,
    recordsTable: recordsTable, yearChips: yearChips, yearSelect: yearSelect, recordsHead: recordsHead, realApi: realApi, mock: null,
    store: store, api: api, fmtDate: fmtDate, fmtRange: fmtRange, today: today, esc: esc, sess: sess,
    img: img, fileUrl: fileUrl, linkify: linkify, toast: toast, busy: busy, run: run, modal: modal, ask: ask, notice: notice,
    meetTimesHtml: meetTimesHtml, onAuthFail: null, onPwChange: null, onReauth: null
  };
})();
