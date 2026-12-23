/* 功能：設備維修（申請報修、進度查詢）。資料在 Melissa 的報修試算表「維修流水帳」，由後端讀寫。
 * 同仁看自己填的；HR 看全部、更新進度（寫回試算表）；輪到業務時回報議價結果。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var R = { me: null, form: null, done: false, f: { who: '', hosp: '', q: '' }, fOpen: false, mq: '', mOpen: false,
    sList: { k: 'date', d: -1 }, sMdt: { k: 'pickup', d: -1 }, sRole: { k: '', d: 1 }, sQuote: { k: '', d: 1 } };
  function token() { return BM.store('staffToken'); }
  function api(action, data, opts) { return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, opts); }
  function alive() { return !!document.getElementById('modRepair'); }
  function title(t) { var h = $('.page-head h2'); if (h) h.innerHTML = t; }
  var CHIP = { report: 'gray', quote: 'gray', reply: 'warn', fix: 'blue', back: 'blue', invoice: 'warn', closed: '' };
  function chip(v) { return '<span class="badge ' + (v.statusLabel === '不維修' ? 'gray' : CHIP[v.status] || '') + '">' + esc(v.statusLabel) + '</span>'; }
  // ---- 點欄位名稱排序（st＝{ k: 欄位, d: 1 遞增／-1 遞減 }）；欄位名稱旁顯示 ▲▼，目前排序的那個變色 ----
  function numOf(v) { if (typeof v === 'number') return v; var t = String(v === null || v === undefined ? '' : v).replace(/[,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; }
  function sortList(list, st, get) {
    if (!st || !st.k) return list;
    get = get || function (x, k) { return x[k]; };
    return list.slice().sort(function (a, b) {
      var x = get(a, st.k), y = get(b, st.k), nx = numOf(x), ny = numOf(y);
      if (!x && x !== 0) return 1; if (!y && y !== 0) return -1; // 空白排最後
      return (nx !== null && ny !== null ? nx - ny : String(x).localeCompare(String(y), 'zh-Hant')) * st.d;
    });
  }
  function sortTh(label, k, st, attr) {
    var on = st.k === k;
    return '<th data-sort="' + k + '" class="rp-st' + (on ? ' on' : '') + '"' + (attr || '') + '>' + esc(label) +
      '<i class="rp-ar"><b class="' + (on && st.d > 0 ? 'on' : '') + '">▲</b><b class="' + (on && st.d < 0 ? 'on' : '') + '">▼</b></i></th>';
  }
  function bindSort(root, st, redraw) {
    $$('[data-sort]', root).forEach(function (h) {
      h.onclick = function (e) { e.stopPropagation(); var k = h.dataset.sort; if (st.k === k) st.d = -st.d; else { st.k = k; st.d = 1; } redraw(); };
    });
  }
  // ---- 篩選與搜尋收在右邊的放大鏡裡（open＝展開；on＝有設篩選，圖示變色） ----
  var LENS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
  function findBar(seg, panel, open, on) {
    return '<div class="rp-bar">' + seg + '<button type="button" class="rp-lens' + (open ? ' open' : '') + (on ? ' on' : '') + '" id="rpLens" aria-label="篩選與搜尋">' + LENS + '</button></div>' +
      '<div class="rp-find" id="rpFind"' + (open ? '' : ' hidden') + '>' + panel + '</div>';
  }
  // 小書籤分頁（tabs＝[[值, 名稱], ...]）接在下面的表格上緣；放大鏡在同列右邊，篩選列展開在書籤上方，不會隔開書籤和表格
  function tabBar(tabs, cur, panel, open, on) {
    return '<div class="rp-find" id="rpFind"' + (open ? '' : ' hidden') + '>' + panel + '</div>' +
      '<div class="rp-bar tabbed"><div class="rp-tabs">' + tabs.map(function (t) { return '<button type="button" data-d="' + t[0] + '" class="' + (t[0] === cur ? 'on' : '') + '">' + esc(t[1]) + '</button>'; }).join('') + '</div>' +
      '<button type="button" class="rp-lens' + (open ? ' open' : '') + (on ? ' on' : '') + '" id="rpLens" aria-label="篩選與搜尋">' + LENS + '</button></div>';
  }
  function money(n) { return Math.round(n).toLocaleString('en-US'); }
  function moneyTxt(v) { var n = numOf(v); return n === null ? String(v || '') : money(n); }

  function mount(root, me, sub) {
    R.me = me;
    var oe = $('#rpEdit'); if (oe) oe.remove(); // 報修內容放在標題列的「更新」
    root.innerHTML = '<div id="modRepair">' + BM.skel() + '</div>';
    var id = (location.hash.split('/')[3] || '');
    R.view = sub === 'apply' ? 'apply' : sub === 'mdt' ? 'mdt' : sub === 'settings' ? 'settings' : id ? 'one' : 'list';
    if (sub === 'apply') return renderForm();
    if (sub === 'mdt') return renderMdt();
    if (sub === 'settings') return renderSettings();
    if (id) return renderOne(decodeURIComponent(id));
    renderList();
  }
  // 表單欄位：先用上次存的，背景更新
  async function getForm() {
    if (R.form) return R.form;
    var c = BM.cached('rpForm');
    var p = api('repairForm', {}, { silent: true }).then(function (f) { R.form = f; BM.cache('rpForm', f); return f; });
    if (!c) return p;
    R.form = c;
    p.catch(function () { });
    return c;
  }

  // ======================= 申請報修 =======================
  var SEC = { p: '產品', d: '損壞情況', t: '測試', s: '調度及完修' };
  var PH = { 'mPXR 自行申報單號': 'Neuro 填寫，其他寫 NA', '備機序號': '沒有寫 NA', '測試使用儀器序號': '和損壞時使用的儀器不同' };
  function fieldHtml(f) {
    var id = 'rf_' + REPAIR_IDX[f.k];
    var lab = '<label class="f" for="' + id + '">' + esc(f.k) + '</label>';
    // 選項：核取方塊，只能勾一個
    if (f.t === 'pick') {
      var ck = function (v, t) { return '<label class="rp-ck"><input type="checkbox" data-v="' + esc(v) + '">' + esc(t) + '</label>'; };
      return '<label class="f">' + esc(f.k) + '</label><div class="rp-opts rp-cks" data-k="' + esc(f.k) + '">' + f.o.map(function (o) { return ck(o, o); }).join('') +
        (f.other ? ck('__other', '其他') + '<input class="input rp-other" hidden maxlength="60">' : '') + '</div>';
    }
    // 下拉選單＋其他（使用醫院）
    // 有 groups 的（使用醫院）依北區、中區、南區分組
    var opt = function (o) { return '<option>' + esc(o) + '</option>'; };
    if (f.t === 'sel') return lab + '<select class="input" id="' + id + '"><option value=""></option>' + (f.groups && f.groups.length ? f.groups.map(function (g) { return '<optgroup label="' + esc(g[0]) + '">' + g[1].map(opt).join('') + '</optgroup>'; }).join('') : f.o.map(opt).join('')) +
      (f.other ? '<option value="__other">其他</option>' : '') + '</select>' + (f.other ? '<input class="input rp-other" id="' + id + '_o" hidden maxlength="60" placeholder="醫院名稱" style="margin-top:6px">' : '');
    if (f.t === 'long') return lab + '<textarea class="input" id="' + id + '" rows="3" maxlength="2000"></textarea>';
    if (f.t === 'date') return lab + '<input class="input" type="date" id="' + id + '" max="' + BM.today() + '" value="' + BM.today() + '">';
    return lab + '<input class="input" id="' + id + '" maxlength="200"' + (PH[f.k] ? ' placeholder="' + esc(PH[f.k]) + '"' : '') + '>';
  }
  var REPAIR_IDX = {};
  // ---- 附件 ----
  var VIDEO = /\.(mp4|mov|m4v|webm|3gp|avi)$/i;
  function isVideo(f) { return /^video\//.test(f.mime || '') || VIDEO.test(f.name || ''); }
  function uploadFile(file) {
    return new Promise(function (resolve, reject) {
      if (file.size > 20 * 1024 * 1024) { BM.toast('「' + file.name + '」太大（上限 20 MB）', true); return reject(new Error('too big')); }
      var r = new FileReader();
      r.onload = function () { api('repairUpload', { name: file.name, mimeType: BM.mimeOf(file), base64: String(r.result).split(',')[1] }).then(resolve, reject); };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }
  // 影片：全畫面播放（照片、其他檔案用共用的全畫面閱讀）
  function playVideo(blob, name, noDownload) {
    var url = URL.createObjectURL(blob);
    BM.viewer(name, '<video class="fv-video" src="' + url + '" controls playsinline></video>', {
      dark: true,
      onDownload: noDownload ? null : function () { var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); },
      onClose: function () { URL.revokeObjectURL(url); }
    });
  }
  function showLocal(file) { if (isVideo({ mime: file.type, name: file.name })) playVideo(file, file.name, true); else BM.previewFile(file); }
  function thumb(f, attr) {
    if (!f.mime && /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f.name || '')) f = { id: f.id, name: f.name, mime: 'image/*' };
    if (!isVideo(f)) return BM.fileThumb(f, attr);
    return '<button type="button" class="att-th k-file" ' + attr + '><i>▶</i><small>' + esc(f.name) + '</small></button>';
  }
  async function renderForm() {
    title('申請報修');
    var F = await getForm();
    if (!alive()) return;
    F.fields.forEach(function (f, i) { REPAIR_IDX[f.k] = i; });
    var box = $('#modRepair');
    if (F.noHosp) { box.innerHTML = '<div class="card empty">還沒設定負責院區，請找管理員</div>'; return; }
    // 最上方：填寫人（自己，不能改）、業務（下拉，預設自己）
    var me = F.me || (R.me && (R.me.en || R.me.name)) || '';
    var sales = F.sales && F.sales.length ? F.sales : [me];
    var html = '<div class="card rp-who"><div class="rp-grid rp-g4"><div class="rp-f"><label class="f" for="rpWriter">填寫人</label><input class="input" id="rpWriter" value="' + esc(me) + '" disabled></div>' +
      '<div class="rp-f"><label class="f" for="rpSales">業務</label><select class="input" id="rpSales">' + sales.map(function (n) { return '<option' + (n === me ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select></div></div></div>';
    // 每一區一張卡片：文字欄位排一起（電腦版一列三格），選項排一起（電腦版一列兩個）；最後一個選項後面的文字欄位（備機序號）跟著選項
    var cell = function (f) { return '<div class="rp-f' + (f.t === 'long' ? ' wide' : '') + '">' + fieldHtml(f) + '</div>'; };
    ['p', 'd', 't', 's'].forEach(function (s) {
      var list = F.fields.filter(function (f) { return f.s === s; }), last = -1, ins = [], picks = [];
      list.forEach(function (f, i) { if (f.t === 'pick') last = i; });
      list.forEach(function (f, i) { (f.t === 'pick' || (last >= 0 && i > last) ? picks : ins).push(f); });
      html += '<div class="card rp-sec" data-sec="' + s + '"' + (s === 't' ? ' hidden' : '') + '><div class="rp-sh">' + SEC[s] + '</div>' +
        (ins.length ? '<div class="rp-grid rp-g3">' + ins.map(cell).join('') + '</div>' : '') +
        (picks.length ? '<div class="rp-grid rp-g2">' + picks.map(cell).join('') + '</div>' : '') +
        (s === 'd' ? '<div class="rp-f"><label class="f">附件</label><div class="att-files" id="rpFiles"></div></div>' : '') + '</div>';
    });
    box.innerHTML = '<div class="rp-form">' + html + '<div class="rp-send"><button class="btn" id="rpSend">送出</button></div></div>';
    var val = {};
    // 附件：選了就先上傳（照片、影片，每個 20 MB 以內，可以多個）
    var files = [];
    var drawFiles = function () {
      var fb = $('#rpFiles', box);
      fb.innerHTML = files.map(BM.fileChip).join('') + (files.length < 20 ? '<label class="file-add">＋ 照片／影片<input type="file" id="rpPick" accept="image/*,video/*" multiple hidden></label>' : '');
      $$('[data-pv]', fb).forEach(function (b) { b.onclick = function () { var x = files[+b.dataset.pv]; if (x && x.local) showLocal(x.local); }; });
      $$('[data-rm]', fb).forEach(function (x) { x.onclick = function () { files.splice(+x.dataset.rm, 1); drawFiles(); }; });
      var pick = $('#rpPick', fb);
      if (pick) pick.onchange = async function () {
        var list = Array.prototype.slice.call(pick.files, 0, 20 - files.length);
        for (var i = 0; i < list.length; i++) {
          try { var up = await uploadFile(list[i]); up.local = list[i]; files.push(BM.keepLocal(up, list[i])); } catch (e) { }
        }
        drawFiles();
      };
    };
    drawFiles();
    $$('select', box).forEach(function (s) {
      var o = $('#' + s.id + '_o', box);
      if (o) s.onchange = function () { o.hidden = s.value !== '__other'; if (!o.hidden) o.focus(); };
    });
    // 核取方塊只能勾一個：勾了別的就取消原本的；再點一次可以取消
    $$('.rp-cks', box).forEach(function (g) {
      $$('input[type=checkbox]', g).forEach(function (c) {
        c.onchange = function () {
          if (c.checked) $$('input[type=checkbox]', g).forEach(function (x) { if (x !== c) x.checked = false; });
          $$('.rp-ck', g).forEach(function (l) { l.classList.toggle('on', $('input', l).checked); });
          var v = c.checked ? c.dataset.v : '';
          var o = $('.rp-other', g);
          if (o) { o.hidden = v !== '__other'; if (!o.hidden) o.focus(); }
          val[g.dataset.k] = v;
          if (g.dataset.k === '是否做測試') {
            $('[data-sec="t"]', box).hidden = v !== '是';
            $('[data-sec="s"]', box).hidden = v === 'Neuro不適用';
          }
        };
      });
    });
    $('#rpSend', box).onclick = async function () {
      var d = {};
      F.fields.forEach(function (f) {
        if (f.t === 'pick') {
          var v = val[f.k] || '';
          if (v === '__other') { var o = $('.rp-opts[data-k="' + f.k + '"] .rp-other', box); v = o ? o.value.trim() : ''; }
          d[f.k] = v;
        } else {
          var e = $('#rf_' + REPAIR_IDX[f.k], box);
          d[f.k] = e ? e.value.trim() : '';
          if (d[f.k] === '__other') { var oi = $('#rf_' + REPAIR_IDX[f.k] + '_o', box); d[f.k] = oi ? oi.value.trim() : ''; }
        }
      });
      var test = d['是否做測試'] === '是', neuro = d['是否做測試'] === 'Neuro不適用';
      var miss = F.fields.filter(function (f) { return !(f.s === 't' && !test) && !(f.s === 's' && neuro) && !d[f.k]; })[0];
      if (miss) return BM.toast('請填寫「' + miss.k + '」', true);
      if (!await BM.ask('送出報修？', { ok: '送出' })) return;
      await api('repairSubmit', { data: d, sales: $('#rpSales', box).value, files: files.map(function (x) { return { id: x.id }; }) });
      BM.toast('已送出');
      BM.go('repair/status');
    };
  }

  // ======================= 進度查詢 =======================
  // 清單先顯示上次的，背景更新；「完成」預設今年，可選以前的年份
  function thisYear() { return String(new Date().getFullYear()); }
  function listKey(me, done, year) { return 'rp_' + String((me || R.me).name).toLowerCase() + '_' + (done ? year : 0); }
  function renderList() {
    title('進度查詢');
    var done = R.done, year = R.year || thisYear();
    return BM.swr(listKey(null, done, year), function () { return BM.api('repairList', { token: token(), done: done, year: year }); }, function (r) {
      if (R.done === done && (!done || (R.year || thisYear()) === year)) drawList(r);
    });
  }
  function drawList(r) {
    if (!alive() || R.view !== 'list') return;
    var box = $('#modRepair');
    var typing = document.activeElement && document.activeElement.id === 'rpQ'; // 背景更新時正在打字：畫完把游標放回去
    var list = R.done ? r.closed : r.open;
    var people = [], hosp = [];
    list.forEach(function (x) { if (x.sales && people.indexOf(x.sales) < 0) people.push(x.sales); if (x.hospital && hosp.indexOf(x.hospital) < 0) hosp.push(x.hospital); });
    var sel = function (id, label, arr, cur) { return '<select class="input mini" id="' + id + '"><option value="">' + label + '</option>' + arr.sort().map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>'; };
    var st = R.sList;
    var COLS = [['date', '報修日期'], ['model', '型號'], ['serial', '序號'], ['hospital', '醫院'], ['sales', '業務'], ['mpxr', 'mPXR'], ['statusLabel', '狀態']];
    var hurt = function (x) { return x.hurt === '死亡' ? ' rp-dead' : x.hurt === '損傷' ? ' rp-hurt' : ''; }; // 病患死亡紅底、損傷橘底
    var draw = function () {
      var q = R.f.q.toLowerCase();
      var show = sortList(list.filter(function (x) {
        return (!R.f.who || x.sales === R.f.who) && (!R.f.hosp || x.hospital === R.f.hosp) &&
          (!q || (x.model + ' ' + x.serial + ' ' + x.hospital + ' ' + (x.sales || '') + ' ' + (x.mpxr || '')).toLowerCase().indexOf(q) >= 0);
      }), st);
      var href = function (x) { return '#/repair/status/' + encodeURIComponent(x.id); };
      // 電腦：表格；手機：每筆兩行，上面一列欄位名稱（都可以點來排序）
      $('#rpList', box).innerHTML = show.length ? '<div class="card rp-tbl scroll-x"><table class="grid"><thead><tr>' + COLS.map(function (c) { return sortTh(c[1], c[0], st); }).join('') + '</tr></thead><tbody>' +
        show.map(function (x) {
          return '<tr class="' + hurt(x) + '" data-h="' + href(x) + '"><td>' + esc(x.date) + '</td><td>' + esc(x.model) + '</td><td>' + esc(x.serial) + '</td><td>' + esc(x.hospital) + '</td><td>' + esc(x.sales) +
            '</td><td>' + esc(x.mpxr || '—') + '</td><td>' + chip(x) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        // 手機：一筆一列（Melissa 2026/12/12）；不放業務、mPXR（搜尋照樣找得到），點欄位名稱排序，排序中的那欄加箭頭
        '<div class="card rp-rows"><table class="rp-mt"><colgroup><col class="c-d"><col class="c-m"><col class="c-s"><col><col class="c-st"></colgroup><thead><tr>' +
        [['date', '日期'], ['model', '型號'], ['serial', '序號'], ['hospital', '醫院'], ['statusLabel', '狀態']].map(function (c) {
          var on = st.k === c[0];
          return '<th data-sort="' + c[0] + '"' + (on ? ' class="on"' : '') + '>' + esc(c[1]) + (on ? (st.d > 0 ? '↑' : '↓') : '') + '</th>';
        }).join('') + '</tr></thead><tbody>' +
        show.map(function (x) {
          return '<tr class="' + hurt(x) + '" data-h="' + href(x) + '"><td>' + esc(String(x.date).slice(5)) + '</td><td>' + esc(x.model) + '</td><td>' + esc(x.serial) + '</td><td>' + esc(x.hospital) + '</td><td>' + chip(x) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="card empty">—</div>';
      $$('tr[data-h]', box).forEach(function (tr) { tr.onclick = function () { location.hash = tr.dataset.h; }; });
      bindSort($('#rpList', box), st, draw);
    };
    var yearSel = R.done ? '<select class="input mini rp-year" id="rpYear">' + (r.years || [thisYear()]).map(function (y) { return '<option' + (y === r.year ? ' selected' : '') + '>' + esc(y) + '</option>'; }).join('') + '</select>' : '';
    // 篩選與搜尋：年份（完成）、業務、醫院（看得到全部的人）、文字搜尋
    var panel = yearSel + (r.hr ? '<span class="rp-pair2">' + sel('rpWho', '全部業務', people, R.f.who) + sel('rpHosp', '醫院', hosp, R.f.hosp) + '</span>' : '') +
      '<input class="input mini" id="rpQ" placeholder="型號／序號／業務／mPXR" value="' + esc(R.f.q) + '">';
    var on = !!(R.f.who || R.f.hosp || R.f.q || (R.done && R.year && R.year !== thisYear()));
    box.innerHTML = tabBar([['0', '進行'], ['1', '完成']], R.done ? '1' : '0', panel, R.fOpen || typing, on) + '<div id="rpList"></div>';
    $('#rpLens', box).onclick = function () { R.fOpen = !R.fOpen; $('#rpFind', box).hidden = !R.fOpen; this.classList.toggle('open', R.fOpen); if (R.fOpen) $('#rpQ', box).focus(); };
    var mark = function () { $('#rpLens', box).classList.toggle('on', !!(R.f.who || R.f.hosp || R.f.q)); };
    $$('[data-d]', box).forEach(function (b) { b.onclick = function () { R.done = b.dataset.d === '1'; if (!BM.cached(listKey(null, R.done, R.year || thisYear()))) box.innerHTML = BM.skel(); renderList(); }; });
    if ($('#rpYear', box)) $('#rpYear', box).onchange = function () { R.year = this.value; if (!BM.cached(listKey(null, R.done, R.year || thisYear()))) box.innerHTML = BM.skel(); renderList(); };
    if ($('#rpWho', box)) {
      $('#rpWho', box).onchange = function () { R.f.who = this.value; mark(); draw(); };
      $('#rpHosp', box).onchange = function () { R.f.hosp = this.value; mark(); draw(); };
    }
    $('#rpQ', box).oninput = function () { R.f.q = this.value; mark(); draw(); };
    if (typing) { var q = $('#rpQ', box); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    draw();
  }

  // ======================= 報修內容 =======================
  function oneKey(id) { return 'rpv_' + id; }
  function renderOne(id) {
    BM.swr(oneKey(id), function () { return BM.api('repairGet', { token: token(), id: id }); }, function (v) {
      if (R.view === 'one' && decodeURIComponent(location.hash.split('/')[3] || '') === id) drawOne(v);
    });
  }
  // 後端回傳新的報修內容：存進暫存再畫
  function putOne(v) { BM.cache(oneKey(v.id), v); drawOne(v); }
  // 畫報修內容（更新進度、回報後直接用後端回傳的資料重畫，不再多讀一次）
  async function drawOne(v) {
    if (!alive()) return;
    title('<a class="crumb" href="#/repair/status">進度查詢 ›</a>' + esc(v.model + ' / ' + v.serial));
    // 「更新」放在畫面右上（標題列右邊）
    var ph = $('.page-head'), old = $('#rpEdit');
    if (old) old.remove();
    if (ph && v.hr) ph.insertAdjacentHTML('beforeend', '<button class="btn" id="rpEdit">更新</button>');
    var F = await getForm();
    var box = $('#modRepair');
    // 分區塊顯示（沒填的欄位不顯示；整塊沒資料就不顯示）
    var fv = Object.assign({}, v.fields);
    fv['美敦力報價'] = v.mdtQuoted ? '已報價' : '尚未報價';
    var WIDE = { '損壞情況': 1, '備註': 1, '原主機+舊耗材  測試結果': 1, '原主機+新耗材  測試結果': 1, '新主機+舊耗材  測試結果': 1, '新主機+新耗材  測試結果': 1 };
    var SECS = [
      ['產品', ['申報類別', '型號', '序號/批號', '財產所屬', '保固', 'mPXR 自行申報單號']],
      ['損壞情況', ['使用醫院', '使用醫師', '損壞日期', '損壞時間', '病患損傷或死亡', '損壞情況']],
      ['測試', ['是否做測試', '測試使用儀器型號', '測試使用儀器序號', '測試用耗材型號', '測試用耗材批號', '原主機+舊耗材  測試結果', '原主機+新耗材  測試結果', '新主機+舊耗材  測試結果', '新主機+新耗材  測試結果']],
      ['調度及完修', ['維修文件', '完修寄回', '調度備機', '備機序號']],
      ['報價與維修', ['美敦力報價', 'mPXR', 'MDT報價單', '建議報價', '建議底價', '議價結果', '確認維修', '保固期', '獎金', '完修取件', '取件人', '取件窗口', '寄回日期', '發票號碼', '發票日期', '完成', '備註']]
    ];
    var used = { '時間戳記': 1, '電子郵件地址': 1, '填寫人': 1, '業務': 1 }; // 填寫人、業務顯示在流程圖下方
    SECS.forEach(function (s) { s[1].forEach(function (k) { used[k] = 1; }); });
    var other = Object.keys(fv).filter(function (k) { return !used[k]; });
    if (other.length) SECS.push(['其他', other]);
    var files = v.files || [];
    var sec = function (s) {
      var items = s[1].filter(function (k) { return fv[k]; });
      if (!items.length) return '';
      return '<div class="card rp-box"><div class="rp-sh">' + esc(s[0]) + '</div><div class="rp-kv' + (s[0] === '測試' || s[0] === '調度及完修' ? ' two' : '') + '">' + items.map(function (k) {
        return '<div class="' + (WIDE[k] ? 'w' : '') + '"><small>' + esc(k) + '</small><span>' + esc(fv[k]) + '</span></div>';
      }).join('') +
        (s[0] === '損壞情況' && files.length ? '<div class="w"><small>附件</small><div class="att-thumbs">' + files.map(function (f) { return thumb(f, 'data-fid="' + esc(f.id) + '"'); }).join('') + '</div></div>' : '') +
        '</div></div>';
    };
    var pair = sec(SECS[2]) + sec(SECS[3]);
    var detail = sec(SECS[0]) + sec(SECS[1]) + (pair ? '<div class="rp-pair">' + pair + '</div>' : '') + SECS.slice(4).map(sec).join('');
    box.innerHTML = '<div class="card rp-head">' + // 流程圖上方不顯示狀態（Melissa 2026/12/12）；列表的狀態照舊
      BM.steps(v.steps) +
      '<div class="rp-people"><span><small>填寫人</small>' + esc(v.reporter || '—') + '</span><span><small>業務</small>' + esc(v.sales || v.reporter || '—') + '</span></div></div>' +
      // 業務回報醫院發票（開給醫院的發票，和美敦力的報價單無關）
      (v.canInvoice ? '<div class="card rp-reply rp-head"><div class="rp-sh">回報醫院發票</div><div class="rp-grid">' +
        '<div><label class="f" for="rpInvNo">發票號碼</label><input class="input" id="rpInvNo" maxlength="50" autocapitalize="characters"></div>' +
        '<div><label class="f" for="rpInvDate">發票日期</label><input class="input" type="date" id="rpInvDate" max="' + BM.today() + '" value="' + BM.today() + '"></div></div>' +
        '<div class="btn-row"><button class="btn block" id="rpInvOk">送出</button></div></div>' : '') +
      (v.canReply ? '<div class="card rp-reply rp-head"><div class="rp-sh">回報議價結果</div>' +
        '<div class="rp-opts" id="rpYes"><button type="button" data-v="1" class="on">維修</button><button type="button" data-v="0">不修</button></div>' +
        '<div id="rpYesBox"><label class="f" for="rpPrice">議價結果（金額）</label><input class="input" id="rpPrice" inputmode="numeric" maxlength="50"></div>' +
        '<div id="rpNoBox" hidden><label class="f">處理方式</label><div class="rp-opts" id="rpNo">' + F.noOptions.map(function (o) { return '<button type="button" data-v="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div></div>' +
        '<div class="btn-row"><button class="btn block" id="rpReplyOk">送出</button></div></div>' : '') +
      '<div class="rp-detail">' + detail + '</div>';
    if ($('#rpEdit')) $('#rpEdit').onclick = function () { openEdit(v, F); };
    if (v.canInvoice) $('#rpInvOk', box).onclick = async function () {
      var no = $('#rpInvNo', box).value.trim().toUpperCase(), date = $('#rpInvDate', box).value;
      if (!no) return BM.toast('請填寫發票號碼', true);
      if (!date) return BM.toast('請選擇發票日期', true);
      if (!await BM.ask('回報醫院發票 ' + no + '（' + date.replace(/-/g, '/') + '）？送出後這筆就結案。', { ok: '送出' })) return;
      var nv = await api('repairInvoice', { id: v.id, no: no, date: date });
      BM.toast('已回報，已結案');
      putOne(nv);
    };
    // 附件：從後端讀（不公開）；照片顯示縮圖，點了預覽；影片在網頁裡播放
    $$('[data-fid]', box).forEach(function (bt) {
      var f = files.filter(function (x) { return x.id === bt.dataset.fid; })[0] || {};
      var fk = 'repairFile|' + v.id + '|' + f.id;
      var load = function () { return BM.api('repairFile', { token: token(), id: v.id, fileId: f.id }); };
      if (bt.classList.contains('img')) BM.fileSrc(fk, load).then(function (u) { bt.style.backgroundImage = 'url("' + u + '")'; }).catch(function () { });
      bt.onclick = function () {
        if (!isVideo(f)) return BM.openFile(f, load, fk).catch(function (e) { BM.toast(e.message, true); });
        BM.run(function () { return BM.fileGet(fk, load); }, { read: true }).then(function (x) { playVideo(BM.b64Blob({ base64: x.base64, mime: x.mime || 'video/mp4' }), x.name || f.name); }).catch(function (e) { BM.toast(e.message, true); });
      };
    });
    if (v.canReply) {
      var yes = true, opt = '';
      $$('#rpYes button', box).forEach(function (b) {
        b.onclick = function () {
          yes = b.dataset.v === '1';
          $$('#rpYes button', box).forEach(function (x) { x.classList.toggle('on', x === b); });
          $('#rpYesBox', box).hidden = !yes; $('#rpNoBox', box).hidden = yes;
        };
      });
      $$('#rpNo button', box).forEach(function (b) { b.onclick = function () { opt = b.dataset.v; $$('#rpNo button', box).forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
      $('#rpReplyOk', box).onclick = async function () {
        var price = $('#rpPrice', box).value.trim();
        if (yes && !price) return BM.toast('請填寫議價結果', true);
        if (!yes && !opt) return BM.toast('請選擇處理方式', true);
        if (!await BM.ask(yes ? '回報：維修，議價 ' + price + '？' : '回報：不維修（' + opt + '）？', { ok: '送出' })) return;
        var nv = await api('repairReply', { id: v.id, repair: yes, price: price, option: opt });
        BM.toast('已回報');
        putOne(nv);
      };
    }
  }
  function openEdit(v, F) {
    var inp = function (f) {
      var cur = v.fields[f.k] || '';
      var id = 're_' + F.hrFields.indexOf(f);
      // MDT 報價：只能填，不顯示原本的金額（空白＝不改）
      if (f.k === 'MDT報價') return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><input class="input" id="' + id + '" inputmode="numeric" maxlength="50"' + (v.mdtQuoted ? ' placeholder="已記錄"' : '') + '></div>';
      // 日期欄：舊資料不是日期格式（例如 20230419BG）就用文字框，避免存檔時被清掉
      var iso = cur.replace(/\//g, '-');
      if (f.t === 'date' && (!cur || /^\d{4}-\d{2}-\d{2}$/.test(iso))) return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><input class="input" type="date" id="' + id + '" value="' + esc(iso) + '"></div>';
      if (f.t === 'pick') return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><select class="input" id="' + id + '">' + f.o.concat(f.o.indexOf(cur) < 0 ? [cur] : []).map(function (o) { return '<option value="' + esc(o) + '"' + (o === cur ? ' selected' : '') + '>' + esc(o || '—') + '</option>'; }).join('') + '</select></div>';
      // 下拉＋其他（取件人、取件窗口）：空白時預設第一個選項（Melissa、Ian），存檔時只有填了完修取件才寫入
      if (f.t === 'sel') {
        var opts = f.o.concat(cur && f.o.indexOf(cur) < 0 ? [cur] : []), pre = cur || f.o[0];
        return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><select class="input" id="' + id + '"' + (cur ? '' : ' data-def="1"') + '><option value=""></option>' + opts.map(function (o) { return '<option' + (o === pre ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') +
          '<option value="__other">其他</option></select><input class="input" id="' + id + '_o" hidden maxlength="60" style="margin-top:6px"></div>';
      }
      if (f.t === 'long') return '<div class="rp-f wide" style="grid-column:1/-1"><label class="f" for="' + id + '">' + esc(f.k) + '</label><textarea class="input" id="' + id + '" rows="2" maxlength="2000">' + esc(cur) + '</textarea></div>';
      return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><input class="input" id="' + id + '" value="' + esc(cur) + '" maxlength="300"></div>';
    };
    // 照流程分組：申報、報價、確認維修、完修、寄回、醫院發票、備註、完成
    var groups = [];
    F.hrFields.forEach(function (f) { var g = groups.filter(function (x) { return x.n === f.g; })[0]; if (!g) groups.push(g = { n: f.g, f: [] }); g.f.push(f); });
    var m = BM.modal('<h2>更新進度</h2>' + groups.map(function (g) {
      return '<div class="rp-sh" style="margin-top:10px">' + esc(g.n) + '</div><div class="row2 rp-edit">' + g.f.map(inp).join('') + '</div>';
    }).join('') + '<div class="btn-row"><button class="btn block" id="reSave">儲存</button></div>');
    $$('select', m.el).forEach(function (sl) { var o = $('#' + sl.id + '_o', m.el); if (o) sl.onchange = function () { sl.dataset.touched = '1'; o.hidden = sl.value !== '__other'; if (!o.hidden) o.focus(); }; });
    // 已填的欄位反灰不能改（管理員點一下可以解鎖修改）；第一個還沒填的框起來
    var first = null, admin = v.role === 'admin';
    F.hrFields.forEach(function (f, i) {
      var e = $('#re_' + i, m.el);
      if (!e) return;
      var lock = f.k === 'MDT報價' ? !!v.mdtQuoted : !!(v.fields[f.k] || '');
      if (lock) {
        e.disabled = true; e.classList.add('rp-lock');
        if (admin) {
          var w = e.parentNode; w.classList.add('rp-unlock');
          w.onclick = function () { if (!e.disabled) return; e.disabled = false; e.classList.remove('rp-lock'); w.classList.remove('rp-unlock'); e.focus(); };
        }
      } else if (!first && !e.dataset.def) { first = e; e.classList.add('rp-next'); }
    });
    $('#reSave', m.el).onclick = async function () {
      var x = {};
      F.hrFields.forEach(function (f, i) {
        var e = $('#re_' + i, m.el);
        if (!e) return;
        x[f.k] = e.value === '__other' ? $('#re_' + i + '_o', m.el).value.trim() : e.value.trim();
      });
      // 預設的取件人、取件窗口：還沒填完修取件就不寫
      if (!x['完修取件']) F.hrFields.forEach(function (f, i) { var e = $('#re_' + i, m.el); if (e && e.dataset.def && !e.dataset.touched) x[f.k] = ''; });
      m.close();
      // 先把填的內容放上畫面，背景寫入試算表；失敗就還原
      BM.save({
        what: '更新進度', ok: '已寫入試算表', key: 'rp_' + v.id,
        apply: function () {
          var nv = JSON.parse(JSON.stringify(v));
          Object.keys(x).forEach(function (k) { if (k === 'MDT報價') { if (x[k]) nv.mdtQuoted = true; } else nv.fields[k] = x[k]; });
          putOne(nv);
          return function () { putOne(v); };
        },
        send: function () { return BM.api('repairUpdate', { token: token(), id: v.id, values: x }); },
        done: function (nv) { BM.cache(oneKey(nv.id), nv); if (R.view === 'one') BM.quietApply(function () { drawOne(nv); }, 'rpOne'); }
      });
    };
  }

  // ======================= 美敦力維修發票（主管、管理員） =======================
  // 2026 起、已完修、MDT報價單是 Q＋數字的報修，對美敦力報價單對帳。勾選的列在下方加總未稅金額；管理員在合計下方「確認對帳」（選對帳日期）或改回未對帳
  function mdtKey() { return 'rpMdt_' + (R.mdtDone ? 1 : 0) + '_' + (R.mdtYear || ''); }
  async function renderMdt(data) {
    var done = !!R.mdtDone, year = R.mdtYear || '', k = mdtKey();
    var same = function () { return alive() && R.view === 'mdt' && !!R.mdtDone === done && (R.mdtYear || '') === year; };
    if (data) BM.cache(k, data);
    else {
      var c = BM.cached(k);
      var p = api('repairMdtList', { done: done, year: year }, { silent: true, report: !c }).then(function (x) { BM.cache(k, x); return x; });
      if (c) {
        data = c;
        p.then(function (x) { if (JSON.stringify(x) !== JSON.stringify(c) && same()) BM.quietApply(function () { renderMdt(x); }, 'mdt'); }, function () { });
      } else data = await p;
    }
    var r = data;
    if (!same()) return;
    var box = $('#modRepair');
    var all = done ? r.done : r.open, st = R.sMdt;
    var href = function (x) { return '#/repair/status/' + encodeURIComponent(x.id); };
    var COLS = [['model', '型號'], ['serial', '序號'], ['quoteNo', '報價單號'], ['amount', '未稅金額', ' style="text-align:right"'], ['pickup', '完修取件']].concat(done ? [['reconDate', '對帳日期']] : []);
    var panel = (done ? '<select class="input mini rp-year" id="mdtYear">' + r.years.map(function (y) { return '<option' + (y === r.year ? ' selected' : '') + '>' + esc(y) + '</option>'; }).join('') + '</select>' : '') +
      '<input class="input mini" id="mdtQ" placeholder="型號／序號／報價單號" value="' + esc(R.mq) + '">';
    box.innerHTML = tabBar([['0', '未對帳 ' + r.openCount], ['1', '已對帳']], done ? '1' : '0', panel, R.mOpen, !!R.mq || (done && R.mdtYear && R.mdtYear !== r.years[0])) + '<div id="mdtBody"></div>';
    var list = [];
    var draw = function () {
      var q = R.mq.toLowerCase();
      list = sortList(all.filter(function (x) { return !q || (x.model + ' ' + x.serial + ' ' + x.quoteNo).toLowerCase().indexOf(q) >= 0; }), st);
      $('#mdtBody', box).innerHTML = list.length ? '<div class="card" style="padding:0"><div class="scroll-x"><table class="grid rp-mdt"><thead><tr><th style="width:32px"><input type="checkbox" id="mdtAll" aria-label="全選"></th>' +
        COLS.map(function (c) { return sortTh(c[1], c[0], st, c[2]); }).join('') + '</tr></thead><tbody>' +
        list.map(function (x, i) {
          return '<tr data-h="' + href(x) + '" style="cursor:pointer"><td><input type="checkbox" data-i="' + i + '" aria-label="選取"></td><td>' + esc(x.model) + '</td><td>' + esc(x.serial) + '</td><td>' + esc(x.quoteNo || '—') +
            '</td><td style="text-align:right">' + (x.amount ? money(x.amount) : esc(x.quote || '—')) + '</td><td>' + esc(x.pickup) + '</td>' + (done ? '<td>' + esc(x.reconDate || '—') + '</td>' : '') + '</tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="rp-sum" id="mdtSum"></div>' +
        (r.admin ? '<div class="rp-sum-act"><button class="btn' + (done ? ' ghost' : '') + '" id="mdtSet">' + (done ? '改回未對帳' : '確認對帳') + '</button></div>' : '') + '</div>' : '<div class="card empty">—</div>';
      var boxes = $$('input[data-i]', box);
      var picked = function () { return boxes.filter(function (c) { return c.checked; }).map(function (c) { return list[+c.dataset.i]; }); };
      var sum = function () {
        var p = picked(), t = 0;
        p.forEach(function (x) { t += x.amount; });
        if ($('#mdtSum', box)) $('#mdtSum', box).textContent = '已選 ' + p.length + ' 筆　合計 ' + money(t) + ' 未稅';
        if ($('#mdtAll', box)) $('#mdtAll', box).checked = p.length > 0 && p.length === boxes.length;
      };
      boxes.forEach(function (c) { c.onclick = function (e) { e.stopPropagation(); }; c.onchange = sum; });
      if ($('#mdtAll', box)) $('#mdtAll', box).onchange = function () { var on = this.checked; boxes.forEach(function (c) { c.checked = on; }); sum(); };
      $$('tr[data-h]', box).forEach(function (tr) { tr.onclick = function (e) { if (e.target.closest('td:first-child')) return; location.hash = tr.dataset.h; }; });
      bindSort($('#mdtBody', box), st, draw);
      if ($('#mdtSet', box)) $('#mdtSet', box).onclick = async function () {
        var p = picked();
        if (!p.length) return BM.toast('請先勾選要' + (done ? '改回' : '對帳') + '的報修', true);
        var ids = p.map(function (x) { return x.id; }), nr;
        if (done) {
          if (!await BM.ask('把 ' + p.length + ' 筆改回未對帳？', { ok: '改回' })) return;
          mdtSave('改回未對帳', '已改回未對帳', r, ids, '', { ids: ids, date: '', done: true, year: R.mdtYear || '' });
          return;
        } else {
          var dt = await new Promise(function (res) {
            var t = 0; p.forEach(function (x) { t += x.amount; });
            var m = BM.modal('<h2>確認對帳</h2><p class="muted" style="margin:0 0 10px">' + p.length + ' 筆　合計 ' + money(t) + ' 未稅</p>' +
              '<label class="f" for="mdtDate">對帳日期</label><input class="input" type="date" id="mdtDate" value="' + BM.today() + '">' +
              '<div class="btn-row"><button class="btn block" id="mdtOk">確認</button></div>', { onClose: function () { res(''); } });
            $('#mdtOk', m.el).onclick = function () { var v = $('#mdtDate', m.el).value; if (!v) return BM.toast('請選擇對帳日期', true); res(v); m.close(); };
          });
          if (!dt) return;
          mdtSave('確認對帳', '已對帳', r, ids, dt, { ids: ids, date: dt, done: false });
        }
      };
      sum();
    };
    $('#rpLens', box).onclick = function () { R.mOpen = !R.mOpen; $('#rpFind', box).hidden = !R.mOpen; this.classList.toggle('open', R.mOpen); if (R.mOpen) $('#mdtQ', box).focus(); };
    $('#mdtQ', box).oninput = function () { R.mq = this.value; $('#rpLens', box).classList.toggle('on', !!R.mq); draw(); };
    $$('[data-d]', box).forEach(function (b) { b.onclick = function () { R.mdtDone = b.dataset.d === '1'; if (!BM.cached(mdtKey())) box.innerHTML = BM.skel(); renderMdt(); }; });
    if ($('#mdtYear', box)) $('#mdtYear', box).onchange = function () { R.mdtYear = this.value; if (!BM.cached(mdtKey())) box.innerHTML = BM.skel(); renderMdt(); };
    draw();
  }

  // ======================= 設定（管理員）：角色、業務負責院區、院區清單 =======================
  // 子分頁：角色與院區、報價
  function setTabs(box) {
    var t = R.setTab || 'roles';
    box.insertAdjacentHTML('afterbegin', BM.tabs([['roles', '角色與院區'], ['quote', '報價']], t, 't', 'rp-settabs'));
    $$('.rp-settabs [data-t]', box).forEach(function (b) { b.onclick = function () { if (b.dataset.t === t) return; R.setTab = b.dataset.t; if (!BM.cached(R.setTab === 'quote' ? 'rpQuote' : 'rpRoles')) box.innerHTML = BM.skel(); renderSettings(); }; });
  }
  async function renderSettings() {
    if (R.setTab === 'quote') return renderQuote();
    var d = BM.cached('rpRoles'), had = !!d;
    var fetchD = function () { return api('repairRolesGet', {}, { silent: true, report: !had }).then(function (x) { BM.cache('rpRoles', x); return x; }); };
    if (!had) d = await fetchD();
    if (!alive() || R.view !== 'settings' || R.setTab === 'quote') return;
    var box = $('#modRepair'), st = R.sRole;
    var ROLES = ['sales', 'engineer', 'manager', 'office', 'admin'];
    var HAS_HOSP = function (p) { return p.role === 'sales' || p.role === 'engineer'; }; // 業務、工程師有負責院區
    var people, hosps, areas, renames = [], pend = 0; // pend：還在背景送出的筆數，全部送完才換成後端的資料
    var load = function () { people = JSON.parse(JSON.stringify(d.people)); hosps = d.hosps.slice(); areas = Object.assign({}, d.areas || {}); };
    load();
    // 改了還沒存：背景抓回來的新資料不蓋掉
    var rolesDirty = function () { return renames.length || JSON.stringify(people) !== JSON.stringify(d.people) || JSON.stringify(hosps) !== JSON.stringify(d.hosps) || JSON.stringify(areas) !== JSON.stringify(d.areas || {}); };
    var AREAS = d.areaNames || [];
    var ALL = '全部';
    var hospTxt = function (p) { return !p.hosp.length ? '未設定' : p.hosp.join('、'); };
    var draw = function () {
      var rows = sortList(people.map(function (p, i) { return { p: p, i: i }; }), st, function (x, k) { return k === 'name' ? x.p.name : k === 'role' ? d.roleNames[x.p.role] : HAS_HOSP(x.p) ? hospTxt(x.p) : ''; });
      box.innerHTML = '<div class="card" style="max-width:860px"><table class="grid rp-roles"><thead><tr>' + sortTh('人員', 'name', st) + sortTh('角色', 'role', st) + sortTh('負責院區', 'hosp', st) + '</tr></thead><tbody>' +
        rows.map(function (x) {
          var p = x.p, i = x.i;
          return '<tr><td style="white-space:nowrap">' + esc(p.name) + '</td><td>' + (p.fixed ? '<span class="muted">' + esc(d.roleNames.admin) + '</span>' :
            '<select class="input mini" data-p="' + i + '">' + ROLES.map(function (k) { return '<option value="' + k + '"' + (p.role === k ? ' selected' : '') + '>' + esc(d.roleNames[k]) + '</option>'; }).join('') + '</select>') +
            '</td><td>' + (HAS_HOSP(p) ? '<button type="button" class="btn ghost small" data-h="' + i + '">' + esc(hospTxt(p)) + '</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin:16px 0 4px"><div class="rp-sh" style="margin:0">院區</div>' +
        '<button type="button" class="btn small" id="rsAdd" aria-label="新增院區" style="min-width:38px;font-size:18px;line-height:1">＋</button></div>' + AREAS.concat(['其他院區']).map(function (a) {
          var list = hosps.filter(function (h) { return (areas[h] || '其他院區') === a; });
          return list.length ? '<div class="rp-opts" style="align-items:center"><span class="muted" style="min-width:4em">' + esc(a) + '</span>' + list.map(function (h) { return '<button type="button" data-r="' + esc(h) + '">' + esc(h) + '</button>'; }).join('') + '</div>' : '';
        }).join('') +
        '<div class="btn-row"><button class="btn block" id="rsSave">儲存</button></div></div>';
      setTabs(box);
      bindSort($('.rp-roles', box), st, draw);
      $$('select[data-p]', box).forEach(function (sl) { sl.onchange = function () { var p = people[+sl.dataset.p]; p.role = sl.value; if (!HAS_HOSP(p)) p.hosp = []; else if (p.role === 'engineer' && !p.hosp.length) p.hosp = ['全部']; draw(); }; });
      $$('[data-h]', box).forEach(function (b) { b.onclick = function () { pickHosp(people[+b.dataset.h]); }; });
      // 院區改名、改分區：按儲存才生效；負責院區、分區跟著換成新名
      $$('[data-r]', box).forEach(function (b) {
        b.onclick = function () {
          var old = b.dataset.r, area = areas[old] || '';
          var m = BM.modal('<h2>修改院區</h2><input class="input" id="rsRen" maxlength="30" value="' + esc(old) + '">' +
            '<div class="rp-opts" id="rsRenA" style="margin-top:10px">' + AREAS.map(function (a) { return '<button type="button" data-a="' + esc(a) + '" class="' + (area === a ? 'on' : '') + '">' + esc(a) + '</button>'; }).join('') + '</div>' +
            '<div class="btn-row"><button class="btn block" id="rsRenOk">確定</button></div>');
          $$('#rsRenA [data-a]', m.el).forEach(function (x) { x.onclick = function () { area = x.dataset.a; $$('#rsRenA [data-a]', m.el).forEach(function (y) { y.classList.toggle('on', y === x); }); }; });
          $('#rsRenOk', m.el).onclick = function () {
            var v = $('#rsRen', m.el).value.trim();
            if (!v) return BM.toast('請填院區名稱', true);
            if (v !== old && hosps.indexOf(v) >= 0) return BM.toast('「' + v + '」已經有了', true);
            if (v !== old) {
              hosps[hosps.indexOf(old)] = v;
              delete areas[old];
              people.forEach(function (p) { p.hosp = p.hosp.map(function (h) { return h === old ? v : h; }); });
              renames.push([old, v]);
            }
            if (area) areas[v] = area;
            m.close();
            draw();
          };
        };
      });
      $('#rsAdd', box).onclick = addHosp;
      $('#rsSave', box).onclick = function () {
        var q = { people: people.map(function (p) { return { id: p.id, role: p.role, hosp: p.hosp }; }), hosps: hosps.slice(), areas: Object.assign({}, areas), renames: renames.slice() };
        var old = d;
        BM.save({
          what: '角色與院區', key: 'rpRoles',
          apply: function () {
            pend++;
            d = Object.assign({}, old, { people: JSON.parse(JSON.stringify(people)), hosps: q.hosps, areas: q.areas });
            BM.cache('rpRoles', d); renames = [];
            return function () { pend--; d = old; BM.cache('rpRoles', old); load(); if ((box.isConnected && R.view === 'settings' && R.setTab !== 'quote')) draw(); };
          },
          send: function () { return BM.api('repairRolesSave', Object.assign({ token: token() }, q)); },
          done: saved
        });
      };
    };
    var here = function () { return box.isConnected && R.view === 'settings' && R.setTab !== 'quote'; };
    var saved = function (x) { if (--pend) return; BM.cache('rpRoles', x); if (!rolesDirty()) { d = x; load(); if (here()) BM.quietApply(draw, 'rpRoles'); } };
    // 新增院區（＋）：打名稱、選分區，有自己的儲存；只存新院區，畫面上還沒存的角色、負責院區、改名不會一起送出
    var addHosp = function () {
      var area = '';
      var m = BM.modal('<h2>新增院區</h2><input class="input" id="rsNew" maxlength="30" placeholder="院區名稱">' +
        '<div class="rp-opts" id="rsArea" style="margin-top:10px">' + AREAS.map(function (a) { return '<button type="button" data-a="' + esc(a) + '">' + esc(a) + '</button>'; }).join('') + '</div>' +
        '<div class="btn-row"><button class="btn block" id="rsNewOk">儲存</button></div>');
      $$('#rsArea [data-a]', m.el).forEach(function (b) { b.onclick = function () { area = b.dataset.a; $$('#rsArea [data-a]', m.el).forEach(function (y) { y.classList.toggle('on', y === b); }); }; });
      $('#rsNew', m.el).focus();
      $('#rsNewOk', m.el).onclick = function () {
        var v = $('#rsNew', m.el).value.trim();
        if (!v) return BM.toast('請填院區名稱', true);
        if (hosps.indexOf(v) >= 0 || d.hosps.indexOf(v) >= 0) return BM.toast('「' + v + '」已經有了', true);
        if (!area) return BM.toast('請選北區、中區或南區', true);
        m.close();
        var put = function (hs, as) { if (hs.indexOf(v) < 0) hs.push(v); as[v] = area; };
        var cut = function (hs, as) { var i = hs.indexOf(v); if (i >= 0) hs.splice(i, 1); delete as[v]; };
        var edit = function (fn) { // 已存的那份和畫面上的那份都要改
          d = Object.assign({}, d, { hosps: d.hosps.slice(), areas: Object.assign({}, d.areas || {}) });
          fn(d.hosps, d.areas); fn(hosps, areas); BM.cache('rpRoles', d); if (here()) draw();
        };
        BM.save({
          what: '新增院區', key: 'rpRoles',
          apply: function () {
            pend++; edit(put);
            return function () { pend--; people.forEach(function (p) { p.hosp = p.hosp.filter(function (h) { return h !== v; }); }); edit(cut); };
          },
          send: function () { // 送出時才組：用已存的資料＋新院區
            var hs = d.hosps.slice(), as = Object.assign({}, d.areas || {}); put(hs, as);
            return BM.api('repairRolesSave', { token: token(), people: d.people.map(function (p) { return { id: p.id, role: p.role, hosp: p.hosp }; }), hosps: hs, areas: as, renames: [] });
          },
          done: saved
        });
      };
    };
    // 業務的負責院區：點選（可以多個）；「全部」＝所有院區；都不選＝不能新增報修
    var pickHosp = function (p) {
      var sel = p.hosp.slice();
      var m = BM.modal('<h2>' + esc(p.name) + '・負責院區</h2><div class="rp-opts" id="rsH">' + [ALL].concat(hosps).map(function (h) {
        return '<button type="button" data-v="' + esc(h) + '" class="' + (sel.indexOf(h) >= 0 ? 'on' : '') + '">' + esc(h) + '</button>';
      }).join('') + '</div><div class="btn-row"><button class="btn block" id="rsHOk">確定</button></div>');
      $$('#rsH button', m.el).forEach(function (b) {
        b.onclick = function () {
          var v = b.dataset.v, i = sel.indexOf(v);
          if (i >= 0) sel.splice(i, 1); else if (v === ALL) sel = [ALL]; else { sel = sel.filter(function (x) { return x !== ALL; }); sel.push(v); }
          $$('#rsH button', m.el).forEach(function (x) { x.classList.toggle('on', sel.indexOf(x.dataset.v) >= 0); });
        };
      });
      $('#rsHOk', m.el).onclick = function () { p.hosp = sel.indexOf(ALL) >= 0 ? [ALL] : hosps.filter(function (h) { return sel.indexOf(h) >= 0; }); m.close(); draw(); };
    };
    draw();
    if (had) fetchD().then(function (x) {
      if (JSON.stringify(x) === JSON.stringify(d) || rolesDirty() || !(box.isConnected && R.view === 'settings' && R.setTab !== 'quote')) return;
      d = x; load(); BM.quietApply(draw, 'rpRoles');
    }, function () { });
  }

  // 對帳／改回：先把勾選的列移到另一邊，背景送出；失敗就還原
  function mdtSave(what, ok, r, ids, dt, q) {
    var old = r, done = !!R.mdtDone;
    BM.save({
      what: what, ok: ok, key: 'rpMdt',
      apply: function () {
        var nx = JSON.parse(JSON.stringify(old)), from = done ? 'done' : 'open', to = done ? 'open' : 'done';
        var moved = (nx[from] || []).filter(function (x) { return ids.indexOf(x.id) >= 0; });
        nx[from] = (nx[from] || []).filter(function (x) { return ids.indexOf(x.id) < 0; });
        moved.forEach(function (x) { x.reconDate = dt; });
        if (nx[to]) nx[to] = moved.concat(nx[to]);
        renderMdt(nx);
        return function () { renderMdt(old); };
      },
      send: function () { return BM.api('repairMdtSet', Object.assign({ token: token() }, q)); },
      done: function (nr) { if (R.view === 'mdt' && !!R.mdtDone === done) BM.quietApply(function () { renderMdt(nr); }, 'mdt'); }
    });
  }
  // ---- 設定・報價：報修試算表「統一報價」分頁。點一列修改，「新增」加一列；存檔直接寫回試算表 ----
  async function renderQuote(data) {
    var d = data || BM.cached('rpQuote'), had = !data && !!d;
    if (!d) { d = await api('repairQuoteGet', {}, { silent: true, report: true }); BM.cache('rpQuote', d); }
    if (!alive() || R.view !== 'settings' || R.setTab !== 'quote') return;
    var box = $('#modRepair'), st = R.sQuote, q = '';
    var COLS = [['model', '型號'], ['level', 'Level'], ['mdt', 'MDT報價', ' style="text-align:right"'], ['sug', '建議報價', ' style="text-align:right"'], ['low', '建議底價', ' style="text-align:right"']];
    var draw = function () {
      var t = q.toLowerCase();
      var list = sortList(d.rows.filter(function (x) { return !t || (x.model + ' ' + x.level).toLowerCase().indexOf(t) >= 0; }), st);
      $('#rqBody', box).innerHTML = list.length ? '<div class="scroll-x"><table class="grid rp-quote"><thead><tr>' + COLS.map(function (c) { return sortTh(c[1], c[0], st, c[2]); }).join('') + '</tr></thead><tbody>' +
        list.map(function (x) {
          return '<tr data-row="' + x.row + '" style="cursor:pointer"><td>' + esc(x.model) + '</td><td>' + esc(x.level) + '</td><td style="text-align:right">' + esc(moneyTxt(x.mdt)) +
            '</td><td style="text-align:right">' + esc(moneyTxt(x.sug)) + '</td><td style="text-align:right">' + esc(moneyTxt(x.low)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">—</div>';
      bindSort($('#rqBody', box), st, draw);
      $$('tr[data-row]', box).forEach(function (tr) { tr.onclick = function () { edit(d.rows.filter(function (x) { return String(x.row) === tr.dataset.row; })[0]); }; });
    };
    var edit = function (x) {
      x = x || { model: '', level: '', mdt: '', sug: '', low: '' };
      var inp = function (k, label, num) { return '<div><label class="f" for="rq_' + k + '">' + label + '</label><input class="input" id="rq_' + k + '" maxlength="60"' + (num ? ' inputmode="numeric"' : '') + ' value="' + esc(num ? moneyTxt(x[k]) : x[k]) + '"></div>'; };
      var m = BM.modal('<h2>' + (x.row ? '修改報價' : '新增報價') + '</h2><div class="rp-grid">' + inp('model', '型號') + inp('level', 'Level') + inp('mdt', 'MDT報價', 1) + inp('sug', '建議報價', 1) + inp('low', '建議底價', 1) + '</div>' +
        '<div class="btn-row"><button class="btn block" id="rqOk">儲存</button></div>');
      $('#rqOk', m.el).onclick = async function () {
        var v = function (k) { return $('#rq_' + k, m.el).value.trim(); };
        if (!v('model')) return BM.toast('請填寫型號', true);
        var row = { row: x.row, raw: x.raw, model: v('model'), level: v('level'), mdt: v('mdt').replace(/,/g, ''), sug: v('sug').replace(/,/g, ''), low: v('low').replace(/,/g, '') };
        m.close();
        var old = d;
        BM.save({
          what: '報價（' + row.model + '）',
          apply: function () {
            var nx = JSON.parse(JSON.stringify(old)), hit = row.row && nx.rows.filter(function (y) { return String(y.row) === String(row.row); })[0];
            if (hit) Object.assign(hit, row); else nx.rows.push(Object.assign({}, row, { row: 'new' + Date.now() }));
            d = nx; BM.cache('rpQuote', d); if ($('#rqBody', box)) draw();
            return function () { d = old; BM.cache('rpQuote', old); if ($('#rqBody', box)) draw(); };
          },
          send: function () { return BM.api('repairQuoteSave', { token: token(), rows: [row] }); },
          done: function (x) { d = x; BM.cache('rpQuote', x); if ($('#rqBody', box)) BM.quietApply(draw, 'rpQuote'); }
        });
      };
    };
    box.innerHTML = '<div class="card" style="max-width:860px">' + findBar('<button type="button" class="btn ghost small" id="rqAdd">新增</button>', '<input class="input mini" id="rqQ" placeholder="型號">', false, false) + '<div id="rqBody"></div></div>';
    setTabs(box);
    $('#rpLens', box).onclick = function () { var f = $('#rpFind', box); f.hidden = !f.hidden; this.classList.toggle('open', !f.hidden); if (!f.hidden) $('#rqQ', box).focus(); };
    $('#rqQ', box).oninput = function () { q = this.value; $('#rpLens', box).classList.toggle('on', !!q); draw(); };
    $('#rqAdd', box).onclick = function () { edit(null); };
    draw();
    if (had) api('repairQuoteGet', {}, { silent: true }).then(function (x) {
      BM.cache('rpQuote', x);
      if (JSON.stringify(x) === JSON.stringify(d) || !$('#rqBody', box)) return;
      d = x; BM.quietApply(draw, 'rpQuote');
    }, function () { });
  }

  BM.modules = BM.modules || {};
  BM.modules.repair = {
    mount: mount,
    // 預先載入（登入後閒置時，由 shell.js 呼叫）
    warm: function (me) { BM.warm(listKey(me, false), function () { return BM.api('repairList', { token: token(), done: false }); }); }
  };
})();
