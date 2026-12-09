/* 功能：設備維修（申請報修、進度查詢）。資料在 Melissa 的報修試算表「維修流水帳」，由後端讀寫。
 * 同仁看自己填的；HR 看全部、更新進度（寫回試算表）；輪到業務時回報議價結果。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var R = { me: null, form: null, done: false, f: { who: '', hosp: '', q: '' } };
  function token() { return BM.store('staffToken'); }
  function api(action, data, opts) { return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, opts); }
  function alive() { return !!document.getElementById('modRepair'); }
  function title(t) { var h = $('.page-head h2'); if (h) h.innerHTML = t; }
  var CHIP = { report: 'gray', quote: 'gray', reply: 'warn', fix: 'blue', back: 'blue', invoice: 'warn', closed: '' };
  function chip(v) { return '<span class="badge ' + (v.statusLabel === '不維修' ? 'gray' : CHIP[v.status] || '') + '">' + esc(v.statusLabel) + '</span>'; }

  function mount(root, me, sub) {
    R.me = me;
    root.innerHTML = '<div id="modRepair"><div class="card empty">讀取中…</div></div>';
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
    if (f.t === 'pick') {
      return '<label class="f">' + esc(f.k) + '</label><div class="rp-opts" data-k="' + esc(f.k) + '">' + f.o.map(function (o) {
        return '<button type="button" data-v="' + esc(o) + '">' + esc(o) + '</button>';
      }).join('') + (f.other ? '<button type="button" data-v="__other">其他</button><input class="input rp-other" hidden maxlength="60">' : '') + '</div>';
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
  // 影片：在網頁裡播放（照片、其他檔案用共用的預覽視窗）
  function playVideo(blob, name, noDownload) {
    var url = URL.createObjectURL(blob);
    var m = BM.modal('<h2 class="pv-name">' + esc(name) + '</h2><video src="' + url + '" controls playsinline style="width:100%;max-height:70vh;background:#000;border-radius:8px"></video>' +
      '<div class="btn-row pv-btns two">' + (noDownload ? '' : '<button class="btn" data-dl>下載</button>') + '<button class="btn ghost" data-x>關閉</button></div>',
      { wide: true, onClose: function () { URL.revokeObjectURL(url); } });
    var dl = $('[data-dl]', m.el);
    if (dl) dl.onclick = function () { var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
    $('[data-x]', m.el).onclick = m.close;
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
    var html = '';
    ['p', 'd', 't', 's'].forEach(function (s) {
      html += '<div class="rp-sec" data-sec="' + s + '"' + (s === 't' ? ' hidden' : '') + '><div class="rp-sh">' + SEC[s] + '</div><div class="rp-grid">' +
        F.fields.filter(function (f) { return f.s === s; }).map(function (f) { return '<div class="rp-f' + (f.t === 'long' || f.t === 'pick' ? ' wide' : '') + '">' + fieldHtml(f) + '</div>'; }).join('') +
        (s === 'd' ? '<div class="rp-f wide"><label class="f">附件</label><div class="att-files" id="rpFiles"></div></div>' : '') + '</div></div>';
    });
    box.innerHTML = '<div class="card rp-form">' + html + '<div class="btn-row"><button class="btn block" id="rpSend">送出</button></div></div>';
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
    $$('.rp-opts', box).forEach(function (g) {
      $$('button', g).forEach(function (b) {
        b.onclick = function () {
          $$('button', g).forEach(function (x) { x.classList.toggle('on', x === b); });
          var o = $('.rp-other', g);
          if (o) { o.hidden = b.dataset.v !== '__other'; if (!o.hidden) o.focus(); }
          val[g.dataset.k] = b.dataset.v;
          if (g.dataset.k === '是否做測試') {
            $('[data-sec="t"]', box).hidden = b.dataset.v !== '是';
            $('[data-sec="s"]', box).hidden = b.dataset.v === 'Neuro不適用';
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
      await api('repairSubmit', { data: d, files: files.map(function (x) { return { id: x.id }; }) });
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
    list.forEach(function (x) { if (x.reporter && people.indexOf(x.reporter) < 0) people.push(x.reporter); if (x.hospital && hosp.indexOf(x.hospital) < 0) hosp.push(x.hospital); });
    var sel = function (id, label, arr, cur) { return '<select class="input mini" id="' + id + '"><option value="">' + label + '</option>' + arr.sort().map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>'; };
    var draw = function () {
      var q = R.f.q.toLowerCase();
      var show = list.filter(function (x) {
        return (!R.f.who || x.reporter === R.f.who) && (!R.f.hosp || x.hospital === R.f.hosp) &&
          (!q || (x.model + ' ' + x.serial + ' ' + x.hospital + ' ' + (x.mpxr || '')).toLowerCase().indexOf(q) >= 0);
      });
      var href = function (x) { return '#/repair/status/' + encodeURIComponent(x.id); };
      // 電腦：表格；手機：每筆兩行（CSS 依寬度切換）
      $('#rpList', box).innerHTML = show.length ? '<div class="card rp-tbl scroll-x"><table class="grid"><thead><tr><th>報修日期</th><th>型號</th><th>序號</th><th>醫院</th><th>業務</th><th>mPXR</th><th>狀態</th></tr></thead><tbody>' +
        show.map(function (x) {
          return '<tr data-h="' + href(x) + '"><td>' + esc(x.date) + '</td><td>' + esc(x.model) + '</td><td>' + esc(x.serial) + '</td><td>' + esc(x.hospital) + '</td><td>' + esc(x.reporter) +
            '</td><td>' + esc(x.mpxr || '—') + '</td><td>' + chip(x) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="card rp-rows">' + show.map(function (x) {
          return '<a class="req-row" href="' + href(x) + '"><div class="rh"><span class="grow"><b>' + esc(x.model + '・' + x.serial) + '</b>' +
            '<small class="muted" style="display:block">' + esc([String(x.date).slice(5), x.hospital, x.reporter, x.mpxr || '—'].filter(Boolean).join('・')) + '</small></span>' + chip(x) + '</div></a>';
        }).join('') + '</div>' : '<div class="card empty">—</div>';
      $$('tr[data-h]', box).forEach(function (tr) { tr.onclick = function () { location.hash = tr.dataset.h; }; });
    };
    var yearSel = R.done ? '<select class="input mini rp-year" id="rpYear">' + (r.years || [thisYear()]).map(function (y) { return '<option' + (y === r.year ? ' selected' : '') + '>' + esc(y) + '</option>'; }).join('') + '</select>' : '';
    box.innerHTML = '<div class="att-types rp-seg"><button type="button" data-d="0" class="' + (R.done ? '' : 'on') + '">進行</button><button type="button" data-d="1" class="' + (R.done ? 'on' : '') + '">完成</button></div>' +
      (R.done || r.hr ? '<div class="att-month-bar">' + yearSel + (r.hr ? sel('rpWho', '全部業務', people, R.f.who) + sel('rpHosp', '醫院', hosp, R.f.hosp) +
        '<input class="input mini" id="rpQ" placeholder="型號／序號／mPXR" value="' + esc(R.f.q) + '">' : '') + '</div>' : '') +
      '<div id="rpList"></div>';
    $$('[data-d]', box).forEach(function (b) { b.onclick = function () { R.done = b.dataset.d === '1'; box.innerHTML = '<div class="card empty">讀取中…</div>'; renderList(); }; });
    if ($('#rpYear', box)) $('#rpYear', box).onchange = function () { R.year = this.value; box.innerHTML = '<div class="card empty">讀取中…</div>'; renderList(); };
    if ($('#rpWho', box)) {
      $('#rpWho', box).onchange = function () { R.f.who = this.value; draw(); };
      $('#rpHosp', box).onchange = function () { R.f.hosp = this.value; draw(); };
      $('#rpQ', box).oninput = function () { R.f.q = this.value; draw(); };
      if (typing) { var q = $('#rpQ', box); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    }
    draw();
  }

  // ======================= 報修內容 =======================
  async function renderOne(id) {
    drawOne(await api('repairGet', { id: id }));
  }
  // 畫報修內容（更新進度、回報後直接用後端回傳的資料重畫，不再多讀一次）
  async function drawOne(v) {
    if (!alive()) return;
    title('<a class="crumb" href="#/repair/status">進度查詢 ›</a>' + esc(v.model));
    var F = await getForm();
    var box = $('#modRepair');
    // 分區塊顯示（沒填的欄位不顯示；整塊沒資料就不顯示）
    var fv = Object.assign({}, v.fields);
    fv['美敦力報價'] = v.mdtQuoted ? '已報價' : '尚未報價';
    var WIDE = { '損壞情況': 1, '備註': 1, '原主機+舊耗材  測試結果': 1, '原主機+新耗材  測試結果': 1, '新主機+舊耗材  測試結果': 1, '新主機+新耗材  測試結果': 1 };
    var SECS = [
      ['產品', ['申報類別', '型號', '序號/批號', '財產所屬', '保固', 'mPXR 自行申報單號']],
      ['損壞情況', ['使用醫院', '使用醫師', '填寫人', '損壞日期', '損壞時間', '病患損傷或死亡', '損壞情況']],
      ['測試', ['是否做測試', '測試使用儀器型號', '測試使用儀器序號', '測試用耗材型號', '測試用耗材批號', '原主機+舊耗材  測試結果', '原主機+新耗材  測試結果', '新主機+舊耗材  測試結果', '新主機+新耗材  測試結果']],
      ['調度及完修', ['維修文件', '完修寄回', '調度備機', '備機序號']],
      ['報價與維修', ['美敦力報價', 'mPXR', 'MDT報價單', '建議報價', '建議底價', '議價結果', '確認維修', '保固期', '獎金', '完修取件', '取件人', '取件窗口', '寄回日期', '發票號碼', '發票日期', '完成', '備註']]
    ];
    var used = { '時間戳記': 1, '電子郵件地址': 1 };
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
    var detail = sec(SECS[0]) + sec(SECS[1]) + (pair ? '<div class="rp-pair">' + pair + '</div>' : '') + SECS.slice(4).map(sec).join('');    box.innerHTML = '<div class="card rp-head"><div class="rh" style="display:flex;gap:10px;align-items:center"><b style="flex:1;font-size:16px">' + esc(v.model + '・' + v.serial) + '</b>' + chip(v) + '</div>' +
      BM.steps(v.steps) +
      (v.canRecon ? '<div class="rp-opts" id="rpRecon" style="margin-top:10px"><small class="muted">美敦力對帳</small><button type="button" data-on="0" class="' + (v.recon ? '' : 'on') + '">未對帳</button><button type="button" data-on="1" class="' + (v.recon ? 'on' : '') + '">已對帳</button></div>' : '') +
      (v.hr ? '<div class="btn-row"><button class="btn" id="rpEdit">更新</button></div>' : '') + '</div>' +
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
    if ($('#rpEdit', box)) $('#rpEdit', box).onclick = function () { openEdit(v, F); };
    $$('#rpRecon button', box).forEach(function (b) {
      b.onclick = async function () {
        var on = b.dataset.on === '1';
        if (on === !!v.recon) return;
        drawOne(await api('repairMdtSet', { id: v.id, on: on }));
        BM.toast(on ? '已對帳' : '未對帳');
      };
    });
    if (v.canInvoice) $('#rpInvOk', box).onclick = async function () {
      var no = $('#rpInvNo', box).value.trim().toUpperCase(), date = $('#rpInvDate', box).value;
      if (!no) return BM.toast('請填寫發票號碼', true);
      if (!date) return BM.toast('請選擇發票日期', true);
      if (!await BM.ask('回報醫院發票 ' + no + '（' + date.replace(/-/g, '/') + '）？送出後這筆就結案。', { ok: '送出' })) return;
      var nv = await api('repairInvoice', { id: v.id, no: no, date: date });
      BM.toast('已回報，已結案');
      drawOne(nv);
    };
    // 附件：從後端讀（不公開）；照片顯示縮圖，點了預覽；影片在網頁裡播放
    $$('[data-fid]', box).forEach(function (bt) {
      var f = files.filter(function (x) { return x.id === bt.dataset.fid; })[0] || {};
      var fk = 'repairFile|' + v.id + '|' + f.id;
      var load = function () { return BM.api('repairFile', { token: token(), id: v.id, fileId: f.id }); };
      if (bt.classList.contains('img')) BM.fileSrc(fk, load).then(function (u) { bt.style.backgroundImage = 'url("' + u + '")'; }).catch(function () { });
      bt.onclick = function () {
        if (!isVideo(f)) return BM.openFile(f, load, fk).catch(function (e) { BM.toast(e.message, true); });
        BM.run(function () { return BM.fileGet(fk, load); }).then(function (x) { playVideo(BM.b64Blob({ base64: x.base64, mime: x.mime || 'video/mp4' }), x.name || f.name); }).catch(function (e) { BM.toast(e.message, true); });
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
        drawOne(nv);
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
      // 下拉＋其他（取件人、取件窗口）
      if (f.t === 'sel') {
        var opts = f.o.concat(cur && f.o.indexOf(cur) < 0 ? [cur] : []);
        return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><select class="input" id="' + id + '"><option value=""></option>' + opts.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') +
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
    $$('select', m.el).forEach(function (sl) { var o = $('#' + sl.id + '_o', m.el); if (o) sl.onchange = function () { o.hidden = sl.value !== '__other'; if (!o.hidden) o.focus(); }; });
    $('#reSave', m.el).onclick = async function () {
      var x = {};
      F.hrFields.forEach(function (f, i) {
        var e = $('#re_' + i, m.el);
        if (!e) return;
        x[f.k] = e.value === '__other' ? $('#re_' + i + '_o', m.el).value.trim() : e.value.trim();
      });
      var nv = await api('repairUpdate', { id: v.id, values: x });
      m.close();
      BM.toast('已寫入試算表');
      drawOne(nv);
    };
  }

  // ======================= 美敦力維修發票（主管、管理員） =======================
  // 2026 起、已完修的報修，對美敦力報價單對帳。勾選的列在下方加總報價金額；點一列打開報修內容（管理員在那裡切換對帳）
  function money(n) { return Math.round(n).toLocaleString('en-US'); }
  async function renderMdt() {
    var done = !!R.mdtDone, year = R.mdtYear || '';
    var r = await api('repairMdtList', { done: done, year: year }, { silent: true });
    if (!alive() || R.view !== 'mdt' || !!R.mdtDone !== done) return;
    var box = $('#modRepair');
    var list = done ? r.done : r.open;
    var href = function (x) { return '#/repair/status/' + encodeURIComponent(x.id); };
    box.innerHTML = '<div class="att-types rp-seg"><button type="button" data-d="0" class="' + (done ? '' : 'on') + '">未對帳 ' + r.openCount + '</button><button type="button" data-d="1" class="' + (done ? 'on' : '') + '">已對帳</button></div>' +
      (done ? '<div class="att-month-bar"><select class="input mini rp-year" id="mdtYear">' + r.years.map(function (y) { return '<option' + (y === r.year ? ' selected' : '') + '>' + esc(y) + '</option>'; }).join('') + '</select></div>' : '') +
      (list.length ? '<div class="card scroll-x" style="padding:0"><table class="grid rp-mdt"><thead><tr><th style="width:32px"><input type="checkbox" id="mdtAll" aria-label="全選"></th><th>型號</th><th>序號</th><th>報價單號</th><th style="text-align:right">報價金額</th><th>完修取件</th><th>狀態</th></tr></thead><tbody>' +
        list.map(function (x, i) {
          return '<tr data-h="' + href(x) + '" style="cursor:pointer"><td><input type="checkbox" data-i="' + i + '" aria-label="選取"></td><td>' + esc(x.model) + '</td><td>' + esc(x.serial) + '</td><td>' + esc(x.quoteNo || '—') +
            '</td><td style="text-align:right">' + esc(x.quote || '—') + '</td><td>' + esc(x.pickup) + '</td><td><span class="badge ' + (x.done ? '' : 'gray') + '">' + (x.done ? '已對帳' : '未對帳') + '</span></td></tr>';
        }).join('') + '</tbody><tfoot><tr><td colspan="7" style="text-align:right;font-weight:700" id="mdtSum"></td></tr></tfoot></table></div>' : '<div class="card empty">—</div>');
    var boxes = $$('input[data-i]', box);
    var sum = function () {
      var n = 0, t = 0;
      boxes.forEach(function (c) { if (c.checked) { n++; t += list[+c.dataset.i].amount; } });
      if ($('#mdtSum', box)) $('#mdtSum', box).textContent = '已選 ' + n + ' 筆　合計 ' + money(t);
      if ($('#mdtAll', box)) $('#mdtAll', box).checked = n > 0 && n === boxes.length;
    };
    boxes.forEach(function (c) { c.onclick = function (e) { e.stopPropagation(); }; c.onchange = sum; });
    if ($('#mdtAll', box)) $('#mdtAll', box).onchange = function () { var on = this.checked; boxes.forEach(function (c) { c.checked = on; }); sum(); };
    $$('tr[data-h]', box).forEach(function (tr) { tr.onclick = function (e) { if (e.target.closest('td:first-child')) return; location.hash = tr.dataset.h; }; });
    $$('[data-d]', box).forEach(function (b) { b.onclick = function () { R.mdtDone = b.dataset.d === '1'; box.innerHTML = '<div class="card empty">讀取中…</div>'; renderMdt(); }; });
    if ($('#mdtYear', box)) $('#mdtYear', box).onchange = function () { R.mdtYear = this.value; box.innerHTML = '<div class="card empty">讀取中…</div>'; renderMdt(); };
    sum();
  }

  // ======================= 設定（管理員）：角色、業務負責院區、院區清單 =======================
  async function renderSettings() {
    var d = await api('repairRolesGet', {}, { silent: true });
    if (!alive() || R.view !== 'settings') return;
    var box = $('#modRepair');
    var ROLES = ['sales', 'engineer', 'manager', 'office', 'admin'];
    var HAS_HOSP = function (p) { return p.role === 'sales' || p.role === 'engineer'; }; // 業務、工程師有負責院區
    var people = d.people, hosps = d.hosps.slice(), areas = Object.assign({}, d.areas || {}), newArea = '', renames = [];
    var AREAS = d.areaNames || [];
    var ALL = '全部';
    var hospTxt = function (p) { return !p.hosp.length ? '未設定' : p.hosp.join('、'); };
    var draw = function () {
      box.innerHTML = '<div class="card" style="max-width:860px"><table class="grid rp-roles"><thead><tr><th>人員</th><th>角色</th><th>負責院區</th></tr></thead><tbody>' +
        people.map(function (p, i) {
          return '<tr><td style="white-space:nowrap">' + esc(p.name) + '</td><td>' + (p.fixed ? '<span class="muted">' + esc(d.roleNames.admin) + '</span>' :
            '<select class="input mini" data-p="' + i + '">' + ROLES.map(function (k) { return '<option value="' + k + '"' + (p.role === k ? ' selected' : '') + '>' + esc(d.roleNames[k]) + '</option>'; }).join('') + '</select>') +
            '</td><td>' + (HAS_HOSP(p) ? '<button type="button" class="btn ghost small" data-h="' + i + '">' + esc(hospTxt(p)) + '</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<div class="rp-sh" style="margin-top:16px">院區 <span class="muted" style="font-weight:400;font-size:13px">點院區可以改名</span></div>' + AREAS.concat(['其他院區']).map(function (a) {
          var list = hosps.filter(function (h) { return (areas[h] || '其他院區') === a; });
          return list.length ? '<div class="rp-opts" style="align-items:center"><span class="muted" style="min-width:4em">' + esc(a) + '</span>' + list.map(function (h) { return '<button type="button" data-r="' + esc(h) + '">' + esc(h) + '</button>'; }).join('') + '</div>' : '';
        }).join('') +
        // 新增院區：打名稱、選分區（北區／中區／南區）
        '<div class="rp-opts" id="rsArea" style="align-items:center;margin-top:8px"><input class="input mini" id="rsNew" placeholder="新增院區" maxlength="30" style="max-width:160px">' +
        AREAS.map(function (a) { return '<button type="button" data-a="' + esc(a) + '" class="' + (newArea === a ? 'on' : '') + '">' + esc(a) + '</button>'; }).join('') +
        '<button type="button" class="btn ghost small" id="rsAdd">新增</button></div>' +
        '<div class="btn-row"><button class="btn block" id="rsSave">儲存</button></div></div>';
      $$('select[data-p]', box).forEach(function (sl) { sl.onchange = function () { var p = people[+sl.dataset.p]; p.role = sl.value; if (!HAS_HOSP(p)) p.hosp = []; else if (p.role === 'engineer' && !p.hosp.length) p.hosp = ['全部']; draw(); }; });
      $$('[data-h]', box).forEach(function (b) { b.onclick = function () { pickHosp(people[+b.dataset.h]); }; });
      $$('#rsArea [data-a]', box).forEach(function (b) { b.onclick = function () { newArea = b.dataset.a; var v = $('#rsNew', box).value; draw(); $('#rsNew', box).value = v; }; });
      // 院區改名：按儲存才生效；負責院區、分區跟著換成新名
      $$('[data-r]', box).forEach(function (b) {
        b.onclick = function () {
          var old = b.dataset.r;
          var m = BM.modal('<h2>院區改名</h2><input class="input" id="rsRen" maxlength="30" value="' + esc(old) + '"><div class="btn-row"><button class="btn block" id="rsRenOk">確定</button></div>');
          $('#rsRenOk', m.el).onclick = function () {
            var v = $('#rsRen', m.el).value.trim();
            if (!v || v === old) return m.close();
            if (hosps.indexOf(v) >= 0) return BM.toast('「' + v + '」已經有了', true);
            hosps[hosps.indexOf(old)] = v;
            if (areas[old]) { areas[v] = areas[old]; delete areas[old]; }
            people.forEach(function (p) { p.hosp = p.hosp.map(function (h) { return h === old ? v : h; }); });
            renames.push([old, v]);
            m.close();
            draw();
          };
        };
      });
      $('#rsAdd', box).onclick = function () {
        var v = $('#rsNew', box).value.trim();
        if (!v) return;
        if (hosps.indexOf(v) >= 0) return BM.toast('「' + v + '」已經有了', true);
        if (!newArea) return BM.toast('請選北區、中區或南區', true);
        hosps.push(v); areas[v] = newArea; newArea = '';
        draw();
      };
      $('#rsSave', box).onclick = async function () {
        d = await api('repairRolesSave', { people: people.map(function (p) { return { id: p.id, role: p.role, hosp: p.hosp }; }), hosps: hosps, areas: areas, renames: renames });
        people = d.people; hosps = d.hosps.slice(); areas = Object.assign({}, d.areas || {}); renames = [];
        BM.toast('已儲存');
        draw();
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
  }

  BM.modules = BM.modules || {};
  BM.modules.repair = {
    mount: mount,
    // 預先載入（登入後閒置時，由 shell.js 呼叫）
    warm: function (me) { BM.warm(listKey(me, false), function () { return BM.api('repairList', { token: token(), done: false }); }); }
  };
})();
