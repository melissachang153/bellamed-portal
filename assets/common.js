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
    if (BM.mock) return BM.mock(action, data || {}); // 測試頁：所有動作都在瀏覽器裡模擬
    return realApi(action, data);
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
  // 背景更新：頂端細進度條，不擋畫面
  function quiet(on) {
    quietCount += on ? 1 : -1;
    var bar = document.getElementById('quietBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'quietBar'; document.body.appendChild(bar); }
    bar.classList.toggle('on', quietCount > 0);
  }
  // opts.silent：已有畫面時在背景更新（不轉圈、失敗也不跳錯誤，除非登入失效）
  async function run(fn, opts) {
    var silent = opts && opts.silent;
    silent ? quiet(true) : busy(true);
    try { return await fn(); }
    catch (e) {
      // 管理功能超過 7 天沒輸入密碼：請使用者再輸入一次，成功後自動重試
      if (e.reauth && BM.onReauth) {
        silent ? quiet(false) : busy(false);
        var again = await BM.onReauth();
        silent ? quiet(true) : busy(true);
        if (again) return await fn();
      }
      if (e.pwchange && BM.onPwChange) BM.onPwChange();
      else if (!silent || e.auth) toast(e.message, true);
      if (e.auth && BM.onAuthFail) BM.onAuthFail();
      throw e;
    }
    finally { silent ? quiet(false) : busy(false); }
  }

  // ---- 本機暫存：先顯示上次的資料，再背景更新 ----
  function cache(k, v) {
    var key = 'c.' + k;
    if (v === undefined) return store(key);
    store(key, v === null ? null : { t: Date.now(), v: v });
  }
  function cached(k) { var c = cache(k); return c ? c.v : null; }
  function clearCache() {
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY + 'c.') === 0) localStorage.removeItem(k); });
    } catch (e) { }
  }
  // 有暫存就馬上 render，同時背景取得最新資料；資料有變才重畫
  async function swr(key, fetcher, render) {
    var old = cached(key);
    if (old !== null) render(old, true);
    var fresh;
    try { fresh = await run(fetcher, { silent: old !== null }); }
    catch (e) { return old; }
    cache(key, fresh);
    if (old === null || JSON.stringify(old) !== JSON.stringify(fresh)) render(fresh, false);
    return fresh;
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
      var finish = function (v) { done = true; m.close(); resolve(v); };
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
  var VERSION = '2.9.0'; // 與後端 gas/Code.gs 的 BACKEND_VERSION 一律相同
  var UPDATED = '2026/11/30';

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
        '<label class="f">附件</label><div class="att-files" id="rpFile"><label class="file-add">＋ 截圖或照片<input type="file" id="rpPick" accept="image/*" hidden></label></div>' +
        '<div class="btn-row"><button class="btn block" id="rpSend">送出</button></div>');
      var shot = null;
      m.el.querySelector('#rpPick').onchange = function () {
        var file = this.files[0];
        if (!file) return;
        if (file.size > 8 * 1024 * 1024) return toast('截圖太大（上限 8 MB）', true);
        var r = new FileReader();
        r.onload = function () {
          shot = { name: file.name, mime: file.type, base64: String(r.result).split(',')[1] };
          m.el.querySelector('#rpFile').innerHTML = '<span class="file-chip">' + esc(file.name) + '<button type="button" id="rpRm" aria-label="移除">×</button></span>';
          m.el.querySelector('#rpRm').onclick = function () { shot = null; m.el.querySelector('#rpFile').innerHTML = '<span class="small muted">已移除</span>'; };
        };
        r.readAsDataURL(file);
      };
      m.el.querySelector('#rpSend').onclick = async function () {
        var msg = m.el.querySelector('#rpMsg').value.trim();
        if (!msg) return toast('請填寫內容', true);
        await run(function () {
          return api('reportIssue', { who: m.el.querySelector('#rpWho').value.trim(), page: pageName, message: msg, type: m.el.querySelector('#rpType').value,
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
  // 照片：網頁裡直接看；PDF、Word、Excel：「用 App 開啟」（手機的分享選單）或「下載」；電腦上 PDF 直接在網頁裡看
  var FILE_ACCEPT = 'image/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx';
  var EXT_MIME = {
    pdf: 'application/pdf', doc: 'application/msword', xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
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
    return { k: 'file', tag: '檔案', name: '檔案' };
  }
  // 縮圖按鈕（attr 例如 'data-fid="..."'）
  function fileThumb(f, attr) {
    var t = fileKind(f);
    return '<button type="button" class="att-th k-' + t.k + (t.k === 'img' ? ' img' : '') + '" ' + attr + '>' +
      (t.tag ? '<i>' + t.tag + '</i>' : '') + '<small>' + esc(f.name) + '</small></button>';
  }
  function b64Blob(x) {
    var bin = atob(x.base64), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: x.mime });
  }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function isPhone() { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); }
  function saveBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name || 'file';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  // load()：回傳 Promise<{ name, mime, base64 }>（從後端讀，不公開）
  // Android：「用 App 開啟」＝存到手機，下載完成後按「開啟」由系統選擇程式
  async function openFile(f, load) {
    var x = await run(load);
    var blob = b64Blob(x), name = x.name || f.name, t = fileKind({ mime: x.mime || f.mime, name: name });
    var file = null;
    try { file = new File([blob], name, { type: blob.type }); } catch (e) { }
    var android = /Android/i.test(navigator.userAgent) && t.k !== 'img';
    var canShare = android || !!(file && navigator.canShare && navigator.canShare({ files: [file] }) && isPhone());
    var url = URL.createObjectURL(blob);
    var dl = '<button class="btn ghost block" data-dl>下載</button>';
    var html;
    if (t.k === 'img') {
      html = '<h2 class="pv-name">' + esc(name) + '</h2><div class="pv-body"><img src="' + url + '" alt=""></div><div class="btn-row pv-btns">' + dl + '</div>';
    } else if (t.k === 'pdf' && !isPhone()) {
      html = '<h2 class="pv-name">' + esc(name) + '</h2><div class="pv-body pdf"><iframe src="' + url + '" title="' + esc(name) + '"></iframe></div><div class="btn-row pv-btns">' + dl + '</div>';
    } else {
      html = '<div class="fsheet"><div class="ic k-' + t.k + '">' + esc(t.tag) + '</div><div class="nm">' + esc(name) + '</div><div class="sz">' + t.name + '・' + fmtSize(blob.size) + '</div>' +
        '<div class="btn-row pv-btns">' + (canShare ? '<button class="btn block" data-share>用 App 開啟</button>' : '') + dl.replace('btn ghost', canShare ? 'btn ghost' : 'btn') + '</div></div>';
    }
    var m = modal(html, { wide: t.k === 'img' || t.k === 'pdf', onClose: function () { URL.revokeObjectURL(url); } });
    var d = m.el.querySelector('[data-dl]');
    if (d) d.onclick = function () { saveBlob(blob, name); };
    var s = m.el.querySelector('[data-share]');
    if (s) s.onclick = function () {
      if (!android) return navigator.share({ files: [file], title: name }).catch(function () { });
      saveBlob(blob, name);
    };
  }

  // ---------------- 時間欄位：點了從下方跳出滑動選單；中間的數字點一下可直接輸入 ----------------
  // o.step 分鐘間隔、o.min／o.max 範圍（HH:MM）、o.clear 可清空
  function timeInput(attrs, value, o) {
    o = o || {};
    return '<input class="input tp" type="text" readonly ' + (attrs || '') + ' value="' + esc(value || '') + '" placeholder="--:--" data-step="' + (o.step || 1) + '"' +
      ' data-min="' + (o.min || '00:00') + '" data-max="' + (o.max || '23:59') + '"' + (o.clear ? ' data-clear="1"' : '') + '>';
  }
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
    timeInput: timeInput,
    steps: steps, FILE_ACCEPT: FILE_ACCEPT, mimeOf: mimeOf, fileKind: fileKind, fileThumb: fileThumb, openFile: openFile, b64Blob: b64Blob,
    VERSION: VERSION, UPDATED: UPDATED, footer: footer, cache: cache, cached: cached, clearCache: clearCache, swr: swr,
    recordsTable: recordsTable, yearChips: yearChips, yearSelect: yearSelect, recordsHead: recordsHead, realApi: realApi, mock: null,
    store: store, api: api, fmtDate: fmtDate, fmtRange: fmtRange, today: today, esc: esc, sess: sess,
    img: img, fileUrl: fileUrl, linkify: linkify, toast: toast, busy: busy, run: run, modal: modal, ask: ask, notice: notice,
    meetTimesHtml: meetTimesHtml, onAuthFail: null, onPwChange: null, onReauth: null
  };
})();
