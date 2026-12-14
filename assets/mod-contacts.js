/* 功能：通訊錄（在職員工＋北中南公司地址）。資料就是人員主檔，由後端回傳。
 * 私人手機不公開的人，後端只回傳給管理員和本人。管理員可以改全部欄位和地址；本人只能改自己的私人手機。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var C = { me: null, data: null, reg: '北' };
  var REG = [['北', '北'], ['中', '中'], ['南', '南']];
  function token() { return BM.store('staffToken'); }
  function api(action, data, opts) { return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, opts); }
  function alive() { return !!document.getElementById('modContacts'); }

  // 電話顯示：手機 0912-345-678；市話 02-1234-5678、07-123-4567；其他照原樣
  function fmt(v) {
    var d = String(v || '');
    if (/^09\d{8}$/.test(d)) return d.slice(0, 4) + '-' + d.slice(4, 7) + '-' + d.slice(7);
    if (/^0[2-8]\d{8}$/.test(d)) return d.slice(0, 2) + '-' + d.slice(2, 6) + '-' + d.slice(6);
    if (/^0[2-8]\d{7}$/.test(d)) return d.slice(0, 2) + '-' + d.slice(2, 5) + '-' + d.slice(5);
    return d;
  }
  var DASH = '<span class="ct-dash">—</span>';
  function tel(v) { return v ? '<a href="tel:' + esc(v) + '">' + esc(fmt(v)) + '</a>' : DASH; }
  function mail(v) { return v ? '<a href="mailto:' + esc(v) + '">' + esc(v) + '</a>' : DASH; }
  function txt(v) { return v ? esc(v) : DASH; }
  var SVG = function (p) { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var I_TEL = SVG('<path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5L16 14l4 1.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>');
  var I_MAIL = SVG('<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>');
  function canEdit(p) { return C.data.admin || p.me; }

  function mount(root, me) {
    C.me = me;
    root.innerHTML = '<div id="modContacts">' + BM.skel() + '</div>';
    BM.swr('contacts', function () { return BM.api('contactsList', { token: token() }); }, function (d) { C.data = d; draw(); });
  }
  function draw() {
    var box = $('#modContacts');
    if (!box) return;
    var d = C.data, admin = d.admin;
    box.innerHTML = '<div class="seg-tabs ct-seg">' + d.offices.map(function (o) {
      return '<button type="button" data-reg="' + o.region + '"' + (o.region === C.reg ? ' class="on"' : '') + '>' + esc(o.name) + '</button>';
    }).join('') + '</div>' + d.offices.map(function (o) {
      var ps = d.people.filter(function (p) { return p.region === o.region; });
      return '<div class="card ct-card' + (o.region === C.reg ? ' cur' : '') + '" data-reg="' + o.region + '">' +
        '<div class="ct-office"><b>' + esc(o.name) + '</b><span class="ct-addr">' + esc(o.addr) + '</span>' +
        '<span class="ct-tel">電話 ' + tel(o.tel) + '</span><span class="ct-tel">傳真 ' + txt(fmt(o.fax)) + '</span>' +
        (admin ? '<button type="button" class="link-btn" data-office="' + o.region + '">修改</button>' : '') + '</div>' +
        // 電腦：表格
        '<div class="scroll-x ct-wide"><table class="grid ct-grid"><thead><tr><th>姓名</th><th>工作手機</th><th>私人手機</th><th>email</th><th></th></tr></thead><tbody>' +
        (ps.length ? ps.map(function (p) {
          return '<tr><td><b>' + esc(p.en) + '</b><span class="ct-zh">' + esc(p.zh) + '</span></td>' +
            '<td>' + tel(p.phoneWork) + '</td><td>' + tel(p.phoneMobile) + (p.phoneMobile && (admin || p.me) && !p.mobilePublic ? ' <span class="badge gray">不公開</span>' : '') + '</td>' +
            '<td>' + mail(p.email) + '</td><td>' + (canEdit(p) ? '<button type="button" class="link-btn" data-ed="' + esc(p.id) + '">修改</button>' : '') + '</td></tr>';
        }).join('') : '<tr><td colspan="5" class="muted">—</td></tr>') + '</tbody></table></div>' +
        // 手機：清單
        '<div class="ct-list">' + ps.map(function (p) {
          var sub = [p.phoneWork ? '工作 ' + tel(p.phoneWork) : '', p.phoneMobile ? '私人 ' + tel(p.phoneMobile) : ''].filter(Boolean).join('・');
          var call = p.phoneWork || p.phoneMobile;
          return '<div class="ct-row"><div class="ct-who"><b>' + esc(p.en) + '</b><span class="ct-zh">' + esc(p.zh) + '</span>' +
            (canEdit(p) ? '<button type="button" class="link-btn" data-ed="' + esc(p.id) + '">修改</button>' : '') +
            '<div class="ct-sub">' + sub + '</div></div>' +
            (call ? '<a class="ct-ic" href="tel:' + esc(call) + '" aria-label="撥號">' + I_TEL + '</a>' : '') +
            (p.email ? '<a class="ct-ic" href="mailto:' + esc(p.email) + '" aria-label="寄信">' + I_MAIL + '</a>' : '') + '</div>';
        }).join('') + '</div></div>';
    }).join('');
    $$('.ct-seg button', box).forEach(function (b) {
      b.onclick = function () {
        C.reg = b.dataset.reg;
        $$('.ct-seg button', box).forEach(function (x) { x.classList.toggle('on', x === b); });
        $$('.ct-card', box).forEach(function (x) { x.classList.toggle('cur', x.dataset.reg === C.reg); });
      };
    });
    $$('[data-office]', box).forEach(function (b) { b.onclick = function () { editOffice(b.dataset.office); }; });
    $$('[data-ed]', box).forEach(function (b) {
      b.onclick = function () {
        var p = d.people.filter(function (x) { return x.id === b.dataset.ed; })[0];
        if (!p) return;
        if (admin) editPerson(p); else editMine(p);
      };
    });
  }
  function put(d) { BM.cache('contacts', d); C.data = d; if (alive()) draw(); }
  var digits = function (v) { return String(v || '').replace(/[\s\-()]/g, ''); };
  // 先在畫面上改好，背景送出；失敗就還原
  function saveC(what, mutate, send) {
    var old = C.data, nx = JSON.parse(JSON.stringify(old));
    mutate(nx);
    BM.save({
      what: what,
      apply: function () { put(nx); return function () { put(old); }; },
      send: send,
      done: function (d) { BM.cache('contacts', d); C.data = d; if (alive()) BM.quietApply(draw, 'contacts'); }
    });
  }
  function person(d, id) { return d.people.filter(function (x) { return x.id === id; })[0] || {}; }
  function pubBox(on) {
    return '<label class="chk' + (on ? ' on' : '') + '" style="margin-top:6px"><input type="checkbox" id="cPub"' + (on ? ' checked' : '') + '>公開</label>';
  }
  // 勾選、按鈕式選項：點了就亮起來
  function bindChk(r) {
    $$('input[type=checkbox],input[type=radio]', r).forEach(function (x) {
      x.onchange = function () {
        var group = x.type === 'radio' ? $$('input[name="' + x.name + '"]', r) : [x];
        group.forEach(function (y) { y.parentElement.classList.toggle('on', y.checked); });
      };
    });
  }
  var mobileOk = function (v) { return /^09\d{8}$/.test(String(v).replace(/[\s\-()]/g, '')); };

  // 本人：只改自己的私人手機（必填）和是否公開
  function editMine(p) {
    var m = BM.modal('<h2>私人手機</h2>' +
      '<input class="input" id="cMob" type="tel" inputmode="numeric" maxlength="12" autocomplete="tel" value="' + esc(p.phoneMobile || '') + '">' + pubBox(p.mobilePublic) +
      '<div class="btn-row pv-btns two"><button class="btn ghost" id="cNo">取消</button><button class="btn" id="cOk">儲存</button></div>');
    var r = m.el;
    bindChk(r);
    $('#cNo', r).onclick = m.close;
    $('#cOk', r).onclick = async function () {
      var v = $('#cMob', r).value.trim();
      if (!v) return BM.toast('請填寫私人手機', true);
      if (!mobileOk(v)) return BM.toast('手機號碼格式：09 開頭共 10 碼', true);
      var pub = $('#cPub', r).checked;
      m.close();
      saveC('私人手機', function (d) { var x = person(d, p.id); x.phoneMobile = digits(v); x.mobilePublic = pub; },
        function () { return BM.api('updateMyContact', { token: token(), phoneMobile: v, mobilePublic: pub }).then(function () { return BM.api('contactsList', { token: token() }); }); });
    };
  }
  // 管理員：改這個人的全部欄位（寫回人員主檔）
  function editPerson(p) {
    var inp = function (id, label, v, attrs) { return '<div><label class="f">' + label + '</label><input class="input" id="' + id + '" value="' + esc(v || '') + '"' + (attrs || '') + '></div>'; };
    var m = BM.modal('<h2>' + esc(p.en) + ' ' + esc(p.zh) + '</h2>' +
      '<div class="row2">' + inp('cZh', '中文名', p.zh) + inp('cEn', '英文名', p.en, ' autocapitalize="off"') + '</div>' +
      '<label class="f">區域</label><div class="choice">' + REG.map(function (g) {
        var on = g[0] === p.region;
        return '<label class="chk' + (on ? ' on' : '') + '"><input type="radio" name="cReg" value="' + g[0] + '"' + (on ? ' checked' : '') + '>' + g[1] + '</label>';
      }).join('') + '</div>' +
      '<div class="row2">' + inp('cWork', '工作手機', fmt(p.phoneWork), ' type="tel" inputmode="tel"') +
      '<div><label class="f">私人手機</label><input class="input" id="cMob" type="tel" inputmode="numeric" maxlength="12" value="' + esc(fmt(p.phoneMobile)) + '">' + pubBox(p.mobilePublic) + '</div></div>' +
      '<label class="f">email</label><input class="input" id="cMail" type="email" autocapitalize="off" maxlength="100" value="' + esc(p.email || '') + '">' +
      '<div class="btn-row pv-btns two"><button class="btn ghost" id="cNo">取消</button><button class="btn" id="cOk">儲存</button></div>');
    var r = m.el;
    bindChk(r);
    $('#cNo', r).onclick = m.close;
    $('#cOk', r).onclick = async function () {
      var x = { id: p.id, zh: $('#cZh', r).value.trim(), en: $('#cEn', r).value.trim(), region: ($('input[name=cReg]:checked', r) || {}).value || '',
        phoneWork: $('#cWork', r).value.trim(),
        phoneMobile: $('#cMob', r).value.trim(), mobilePublic: $('#cPub', r).checked, email: $('#cMail', r).value.trim() };
      if (x.phoneMobile && !mobileOk(x.phoneMobile)) return BM.toast('手機號碼格式：09 開頭共 10 碼', true);
      m.close();
      saveC(x.en + ' 的資料', function (d) { Object.assign(person(d, p.id), x, { phoneWork: digits(x.phoneWork), phoneMobile: digits(x.phoneMobile) }); },
        function () { return BM.api('contactSave', { token: token(), person: x }); });
    };
  }
  // 管理員：改公司地址、電話、傳真
  function editOffice(reg) {
    var o = C.data.offices.filter(function (x) { return x.region === reg; })[0];
    var m = BM.modal('<h2>' + esc(o.name) + '</h2>' +
      '<label class="f">地址</label><input class="input" id="oAddr" maxlength="100" value="' + esc(o.addr) + '">' +
      '<div class="row2"><div><label class="f">電話</label><input class="input" id="oTel" type="tel" inputmode="tel" value="' + esc(fmt(o.tel)) + '"></div>' +
      '<div><label class="f">傳真</label><input class="input" id="oFax" type="tel" inputmode="tel" value="' + esc(fmt(o.fax)) + '"></div></div>' +
      '<div class="btn-row pv-btns two"><button class="btn ghost" id="oNo">取消</button><button class="btn" id="oOk">儲存</button></div>');
    var r = m.el;
    $('#oNo', r).onclick = m.close;
    $('#oOk', r).onclick = async function () {
      var o2 = { region: reg, addr: $('#oAddr', r).value.trim(), tel: $('#oTel', r).value.trim(), fax: $('#oFax', r).value.trim() };
      m.close();
      saveC(o.name + ' 的地址電話', function (d) { Object.assign(d.offices.filter(function (y) { return y.region === reg; })[0] || {}, { addr: o2.addr, tel: digits(o2.tel), fax: digits(o2.fax) }); },
        function () { return BM.api('officeSave', { token: token(), office: o2 }); });
    };
  }

  BM.modules = BM.modules || {};
  BM.modules.contacts = { mount: mount, warm: function () { BM.warm('contacts', function () { return BM.api('contactsList', { token: token() }); }); } };
})();
