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
  var CHIP = { report: 'gray', quote: 'gray', reply: 'warn', fix: 'blue', back: 'blue', closed: '' };
  function chip(v) { return '<span class="badge ' + (v.statusLabel === '不維修' ? 'gray' : CHIP[v.status] || '') + '">' + esc(v.statusLabel) + '</span>'; }

  function mount(root, me, sub) {
    R.me = me;
    root.innerHTML = '<div id="modRepair"><div class="card empty">讀取中…</div></div>';
    var id = (location.hash.split('/')[3] || '');
    R.view = sub === 'apply' ? 'apply' : id ? 'one' : 'list';
    if (sub === 'apply') return renderForm();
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
    if (f.t === 'long') return lab + '<textarea class="input" id="' + id + '" rows="3" maxlength="2000"></textarea>';
    if (f.t === 'date') return lab + '<input class="input" type="date" id="' + id + '" max="' + BM.today() + '" value="' + BM.today() + '">';
    return lab + '<input class="input" id="' + id + '" maxlength="200"' + (PH[f.k] ? ' placeholder="' + esc(PH[f.k]) + '"' : '') + '>';
  }
  var REPAIR_IDX = {};
  async function renderForm() {
    title('申請報修');
    var F = await getForm();
    if (!alive()) return;
    F.fields.forEach(function (f, i) { REPAIR_IDX[f.k] = i; });
    var box = $('#modRepair');
    var html = '';
    ['p', 'd', 't', 's'].forEach(function (s) {
      html += '<div class="rp-sec" data-sec="' + s + '"' + (s === 't' ? ' hidden' : '') + '><div class="rp-sh">' + SEC[s] + '</div><div class="rp-grid">' +
        F.fields.filter(function (f) { return f.s === s; }).map(function (f) { return '<div class="rp-f' + (f.t === 'long' || f.t === 'pick' ? ' wide' : '') + '">' + fieldHtml(f) + '</div>'; }).join('') + '</div></div>';
    });
    box.innerHTML = '<div class="card rp-form">' + html + '<div class="btn-row"><button class="btn block" id="rpSend">送出</button></div></div>';
    var val = {};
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
        } else { var e = $('#rf_' + REPAIR_IDX[f.k], box); d[f.k] = e ? e.value.trim() : ''; }
      });
      var test = d['是否做測試'] === '是', neuro = d['是否做測試'] === 'Neuro不適用';
      var miss = F.fields.filter(function (f) { return !(f.s === 't' && !test) && !(f.s === 's' && neuro) && !d[f.k]; })[0];
      if (miss) return BM.toast('請填寫「' + miss.k + '」', true);
      if (!await BM.ask('送出報修？', { ok: '送出' })) return;
      await api('repairSubmit', { data: d });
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
    var v = await api('repairGet', { id: id });
    if (!alive()) return;
    title('<a class="crumb" href="#/repair/status">進度查詢 ›</a>' + esc(v.model));
    var F = await getForm();
    var box = $('#modRepair');
    // 分區塊顯示（沒填的欄位不顯示；整塊沒資料就不顯示）
    var fv = Object.assign({}, v.fields);
    fv['美敦力報價'] = v.mdtQuoted ? '已報價' : '尚未報價';
    var WIDE = { '損壞情況': 1, '原主機+舊耗材  測試結果': 1, '原主機+新耗材  測試結果': 1, '新主機+舊耗材  測試結果': 1, '新主機+新耗材  測試結果': 1 };
    var SECS = [
      ['產品', ['申報類別', '型號', '序號/批號', '財產所屬', '保固', 'mPXR 自行申報單號']],
      ['損壞情況', ['使用醫院', '使用醫師', '填寫人', '損壞日期', '損壞時間', '病患損傷或死亡', '損壞情況']],
      ['測試', ['是否做測試', '測試使用儀器型號', '測試使用儀器序號', '測試用耗材型號', '測試用耗材批號', '原主機+舊耗材  測試結果', '原主機+新耗材  測試結果', '新主機+舊耗材  測試結果', '新主機+新耗材  測試結果']],
      ['調度及完修', ['維修文件', '完修寄回', '調度備機', '備機序號']],
      ['報價與維修', ['美敦力報價', 'mPXR', 'MDT報價單', '建議報價', '建議底價', '議價結果', '確認維修', '保固期', '獎金', '完修取件', '寄回日期', '發票號碼', '發票日期', '完成']]
    ];
    var used = { '時間戳記': 1, '電子郵件地址': 1 };
    SECS.forEach(function (s) { s[1].forEach(function (k) { used[k] = 1; }); });
    var other = Object.keys(fv).filter(function (k) { return !used[k]; });
    if (other.length) SECS.push(['其他', other]);
    var sec = function (s) {
      var items = s[1].filter(function (k) { return fv[k]; });
      if (!items.length) return '';
      return '<div class="card rp-box"><div class="rp-sh">' + esc(s[0]) + '</div><div class="rp-kv' + (s[0] === '測試' || s[0] === '調度及完修' ? ' two' : '') + '">' + items.map(function (k) {
        return '<div class="' + (WIDE[k] ? 'w' : '') + '"><small>' + esc(k) + '</small><span>' + esc(fv[k]) + '</span></div>';
      }).join('') + '</div></div>';
    };
    var pair = sec(SECS[2]) + sec(SECS[3]);
    var detail = sec(SECS[0]) + sec(SECS[1]) + (pair ? '<div class="rp-pair">' + pair + '</div>' : '') + SECS.slice(4).map(sec).join('');    box.innerHTML = '<div class="card rp-head"><div class="rh" style="display:flex;gap:10px;align-items:center"><b style="flex:1;font-size:16px">' + esc(v.model + '・' + v.serial) + '</b>' + chip(v) + '</div>' +
      BM.steps(v.steps) +
      (v.hr ? '<div class="btn-row"><button class="btn" id="rpEdit">更新</button></div>' : '') + '</div>' +
      (v.canReply ? '<div class="card rp-reply rp-head"><div class="rp-sh">回報議價結果</div>' +
        '<div class="rp-opts" id="rpYes"><button type="button" data-v="1" class="on">維修</button><button type="button" data-v="0">不修</button></div>' +
        '<div id="rpYesBox"><label class="f" for="rpPrice">議價結果（金額）</label><input class="input" id="rpPrice" inputmode="numeric" maxlength="50"></div>' +
        '<div id="rpNoBox" hidden><label class="f">處理方式</label><div class="rp-opts" id="rpNo">' + F.noOptions.map(function (o) { return '<button type="button" data-v="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div></div>' +
        '<div class="btn-row"><button class="btn block" id="rpReplyOk">送出</button></div></div>' : '') +
      '<div class="rp-detail">' + detail + '</div>';
    if ($('#rpEdit', box)) $('#rpEdit', box).onclick = function () { openEdit(v, F); };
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
        await api('repairReply', { id: v.id, repair: yes, price: price, option: opt });
        BM.toast('已回報');
        renderOne(v.id);
      };
    }
  }
  function openEdit(v, F) {
    var inp = function (f) {
      var cur = v.fields[f.k] || '';
      var id = 're_' + F.hrFields.indexOf(f);
      // MDT 報價：只能填，不顯示原本的金額（空白＝不改）
      if (f.k === 'MDT報價') return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><input class="input" id="' + id + '" inputmode="numeric" maxlength="50"' + (v.mdtQuoted ? ' placeholder="已記錄"' : '') + '></div>';
      if (f.t === 'date') return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><input class="input" type="date" id="' + id + '" value="' + esc(cur.replace(/\//g, '-')) + '"></div>';
      if (f.t === 'pick') return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><select class="input" id="' + id + '">' + f.o.map(function (o) { return '<option value="' + esc(o) + '"' + (o === cur ? ' selected' : '') + '>' + esc(o || '—') + '</option>'; }).join('') + '</select></div>';
      return '<div><label class="f" for="' + id + '">' + esc(f.k) + '</label><input class="input" id="' + id + '" value="' + esc(cur) + '" maxlength="300"></div>';
    };
    var main = F.hrFields.filter(function (f) { return f.main; }), more = F.hrFields.filter(function (f) { return !f.main; });
    var m = BM.modal('<h2>更新進度</h2><div class="row2 rp-edit">' + main.map(inp).join('') + '</div>' +
      '<details class="rp-more"><summary>更多欄位</summary><div class="row2 rp-edit">' + more.map(inp).join('') + '</div></details>' +
      '<div class="btn-row"><button class="btn block" id="reSave">儲存</button></div>');
    $('#reSave', m.el).onclick = async function () {
      var x = {};
      F.hrFields.forEach(function (f, i) { var e = $('#re_' + i, m.el); if (e) x[f.k] = e.value.trim(); });
      await api('repairUpdate', { id: v.id, values: x });
      m.close();
      BM.toast('已寫入試算表');
      renderOne(v.id);
    };
  }

  BM.modules = BM.modules || {};
  BM.modules.repair = {
    mount: mount,
    // 預先載入（登入後閒置時，由 shell.js 呼叫）
    warm: function (me) { BM.warm(listKey(me, false), function () { return BM.api('repairList', { token: token(), done: false }); }); }
  };
})();
