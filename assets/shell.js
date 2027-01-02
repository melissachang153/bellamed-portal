/* 寶漾行政系統：外框（登入、選單、首頁、我的、管理中心、網址切換） */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var P = null; // { me, menu, home }
  var TEST = !!window.BM_TEST;

  function token() { return BM.store('staffToken'); }
  function isAdmin() { return !!(P && P.me && P.me.admin); }
  // 會收到審核單的人：管理員（HR）、主管、財務
  function isHR() { return isAdmin() || !!(P && P.me && P.me.role === 'admin'); }
  // 各功能的子分頁（顯示在左側選單，點功能名稱展開）；第三格寫 'gear' 的不放選單，改成第一個子分頁標題旁的齒輪；寫 'in' 的也不放選單，從第四格那個子分頁裡面進去
  function subsOf(key) {
    var S = {
      events: [['events', '活動報名'], ['records', '參加紀錄'], ['history', '歷年活動']].concat(isAdmin() ? [['settings', '設定', 'gear']] : []),
      attendance: [['detail', '出勤明細'], ['apply', '出勤申請'], ['tools', '查詢工具'], ['law', '現行法規', 'in', 'tools'], ['annual', '特休試算', 'in', 'tools']].concat(isHR() ? [['settings', '出勤設定', 'gear']] : []),
      // 申請與通報：表單、案件頁（#/apply/編號）屬於哪一個，由 mod-apply.js 的 subOf 回答
      apply: [['request', '申請'], ['report', '通報']],
      // 設備維修：美敦力維修發票給主管和管理員，設定只給管理員（角色在設備維修的設定頁設定）
      repair: [['apply', '申請報修'], ['status', '進度查詢']].concat(rpRole() === 'admin' || rpRole() === 'manager' ? [['mdt', '美敦力維修發票']] : []).concat(rpRole() === 'admin' ? [['settings', '設定', 'gear']] : []),
      settings: [['staff', '人事卡'], ['perm', '選單與權限'], ['line', 'LINE 與推播'], ['fb', '問題回報']]
    };
    return S[key] || [];
  }
  function rpRole() { return (P && P.me && P.me.repairRole) || (isAdmin() ? 'admin' : ''); }
  BM.subsOf = subsOf;
  // 網址第二段不是子分頁時（申請與通報的表單、案件），問模組它屬於哪個子分頁；還不知道就回空白
  function subKey(key, p) {
    var m = BM.modules && BM.modules[key];
    return p && m && m.subOf && !subsOf(key).some(function (s) { return s[0] === p; }) ? m.subOf(p, P.me) : p;
  }
  function isGear(s) { return s[2] === 'gear'; }
  // 不放選單的頁，要回到（選單也亮）哪個子分頁
  function upOf(subs, s) { return isGear(s) ? subs[0] : s[2] === 'in' ? subs.filter(function (x) { return x[0] === s[3]; })[0] : null; }
  var PH_GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.8l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.8v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';
  var PH_BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  function headIcon(key, s, label, svg, cls) { return '<a class="ph-ic' + (cls || '') + '" href="#/' + key + '/' + s[0] + '" title="' + label + '" aria-label="' + label + '">' + svg + '</a>'; }
  // 子分頁的標題：第一個子分頁右邊放齒輪，不放選單的頁左邊放「‹」回上一頁
  function subHead(key, subs, sub) {
    var g = subs.filter(isGear)[0];
    var up = upOf(subs, sub);
    return (up ? headIcon(key, up, '返回', PH_BACK, ' back') : '') + esc(sub[1]) + (g && sub === subs[0] ? headIcon(key, g, '設定', PH_GEAR) : '');
  }
  function isApprover() { return isAdmin() || !!(P && P.me && ['admin', 'manager', 'finance'].indexOf(P.me.role) >= 0); }

  // ---------------- 登入／登出 ----------------
  BM.go = function (path) {
    var h = '#/' + path;
    if (location.hash === h) route(); else location.hash = h;
  };
  BM.logout = function () {
    BM.store('adminToken', null);
    BM.store('staffToken', null);
    BM.store('staff', null);
    BM.store('remind', null); // 打卡設定是個人的
    BM.clearCache(); // 共用裝置也不會留下別人的資料（也清掉記憶體裡的檔案和預先載入）
    P = null;
    closeNotices();
    warmed = false;
    showLogin();
  };
  BM.onAuthFail = function () { BM.logout(); };
  // 管理功能超過 7 天沒輸入密碼：跳出密碼框，成功就換新的登入憑證
  var reauthWait = null;
  BM.onReauth = function () {
    if (reauthWait) return reauthWait;
    reauthWait = new Promise(function (resolve) {
      var done = false;
      var m = BM.modal('<h2>請再輸入一次密碼</h2>' +
        '<p class="small muted" style="margin:0">管理中心每 7 天需要重新確認一次身分。</p>' +
        '<label class="f" for="raPw">密碼</label><input class="input" id="raPw" type="password" autocomplete="current-password" maxlength="20">' +
        '<div class="btn-row"><button class="btn block" id="raOk">確定</button></div>',
        { onClose: function () { if (!done) resolve(false); reauthWait = null; } });
      var pw = m.el.querySelector('#raPw');
      pw.focus();
      var go = async function () {
        if (!pw.value) return BM.toast('請輸入密碼', true);
        var r;
        try { r = await BM.run(function () { return BM.api('reauth', { token: token(), password: pw.value }); }); }
        catch (e) { pw.value = ''; return; }
        saveAuth(r);
        done = true;
        resolve(true);
        m.close();
      };
      m.el.querySelector('#raOk').onclick = go;
      pw.onkeydown = function (e) { if (e.key === 'Enter') go(); };
    });
    return reauthWait;
  };

  function saveAuth(r) {
    BM.store('staffToken', r.token);
    BM.store('staff', r.staff);
    BM.store('adminToken', r.staff && r.staff.admin ? r.token : null);
  }

  // 載入畫面至少顯示 0.8 秒（有存好的資料時也不會一閃就不見）
  function hideSplash() {
    var s = document.getElementById("splash");
    if (!s || s.dataset.hiding) return;
    s.dataset.hiding = '1';
    var wait = Math.max(0, 800 - (window.performance ? performance.now() : 800));
    setTimeout(function () { s.classList.add("gone"); setTimeout(function () { s.remove(); }, 300); }, wait);
  }
  function showOnly(id) {
    if (id !== "appView") hideSplash();
    ['loginView', 'pwView', 'appView'].forEach(function (v) { $('#' + v).hidden = v !== id; });
    // 版本列：登入後放在內容欄的最下面（不另外撐高頁面），登入前放在頁面最下面
    var f = document.querySelector('.site-foot');
    if (f) (id === 'appView' ? $('.main-col') : document.body).appendChild(f);
  }
  function showLogin() {
    showOnly('loginView');
    var a = $('#loginAcct');
    if (a && !a.value) setTimeout(function () { a.focus(); }, 50);
  }

  async function doLogin() {
    var acct = $('#loginAcct').value.trim(), pw = $('#loginPw').value.trim();
    if (!acct) return BM.toast('請輸入帳號', true);
    if (!pw) return BM.toast('請輸入密碼', true);
    var r = await BM.run(function () { return BM.api('login', { account: acct, password: pw }); });
    $('#loginPw').value = '';
    afterAuth(r);
  }
  function afterAuth(r) {
    if (r.role === 'pwchange') return showPwChange(r);
    saveAuth(r);
    if (r.events && r.staff) BM.cache('ev_' + (r.staff.admin ? 'admin' : String(r.staff.name).toLowerCase()), r.events);
    startApp();
  }

  // 首次登入（或密碼被重設）改密碼
  var pwTicket = null, pwAdmin = false;
  function showPwChange(r) {
    pwTicket = r.token;
    pwAdmin = !!r.staff.admin;
    showOnly('pwView');
    $('#pwHello').textContent = r.staff.name + '，你好';
    $('#pwRules').innerHTML = pwAdmin
      ? '<li>管理員帳號：10–20 碼，需同時包含英文與數字</li><li>不能包含生日</li>'
      : '<li>6–20 碼，英文或數字</li><li>不能包含生日</li>';
    $('#newPw').value = '';
    $('#newPw2').value = '';
    $('#newPw').focus();
  }
  function pwOk(a, b, admin) {
    if (!/^[A-Za-z0-9!@#$%^&*._-]{6,20}$/.test(a)) { BM.toast('密碼需為 6–20 碼的英文或數字', true); return false; }
    if (admin && (a.length < 10 || !/[A-Za-z]/.test(a) || !/\d/.test(a))) { BM.toast('管理員密碼至少 10 碼，需同時有英文與數字', true); return false; }
    if (a !== b) { BM.toast('兩次輸入的密碼不一樣', true); return false; }
    return true;
  }
  async function doPwChange() {
    var a = $('#newPw').value, b = $('#newPw2').value;
    if (!pwOk(a, b, pwAdmin)) return;
    var r;
    try {
      r = await BM.run(function () { return BM.api('changeMyPassword', { token: pwTicket, newPassword: a }); });
    } catch (e) {
      if (e.auth) showLogin();
      return;
    }
    pwTicket = null;
    BM.toast('密碼已更新');
    afterAuth(r);
  }
  function openForgot() {
    var m = BM.modal('<h2>忘記密碼</h2>' +
      '<p class="small muted" style="margin:0">送出後請等待 1–2 日內管理員通知。</p>' +
      '<label class="f" for="fgAcct">帳號</label><input class="input" id="fgAcct" autocapitalize="off" value="' + esc($('#loginAcct').value.trim()) + '">' +
      '<div class="btn-row"><button class="btn block" id="fgSend">送出</button></div>');
    m.el.querySelector('#fgSend').onclick = async function () {
      var acct = m.el.querySelector('#fgAcct').value.trim();
      if (!acct) return BM.toast('請輸入帳號', true);
      var r = await BM.run(function () { return BM.api('forgotPassword', { account: acct }); });
      m.close();
      BM.modal('<h2>已送出</h2><p>' + esc(r.message) + '</p>');
    };
  }

  // ---------------- 啟動：取得「我」、選單、首頁摘要 ----------------
  async function startApp() {
    var saved = BM.store('staff');
    if (!token() || !saved) return showLogin();
    showOnly('appView');
    var first = true;
    // 這台裝置還沒有首頁資料（剛登入）：先出首頁骨架，不停在載入畫面
    if (!BM.cached('portal') && $('#content')) {
      $('#content').innerHTML = '<div class="hello d-only"><h2>' + esc(saved.name || '') + '</h2></div>' + BM.skel(3);
      hideSplash();
    }
    await BM.swr('portal', function () { return BM.api('portal', { token: token() }); }, function (p) {
      P = p;
      BM.store("staff", p.me);
      drawFrame();
      hideSplash();
      // 第一次畫整頁；之後抓到的新資料只安靜更新首頁／我的（不轉圈、不跳、正在打字或開著視窗先不換）
      if (first) { route(); if (BM.modules.news && BM.modules.news.popups) BM.modules.news.popups(); }
      else if (currentRoute() === 'home' || currentRoute() === 'me') BM.quietApply(route, 'portal');
      first = false;
    });
    hideSplash();
    scheduleWarm();
  }

  // ---------------- 預先載入 ----------------
  // 首頁畫好、手機閒下來時，在背景把常用頁的資料先抓好（一次一個；已經有暫存的跳過；失敗不跳錯誤），點進去就馬上出現
  var warmed = false;
  function scheduleWarm() {
    if (warmed || !P) return;
    warmed = true;
    var go = function () {
      if (!P || !token()) return;
      var me = P.me;
      ['attendance', 'news', 'apply', 'events', 'repair', 'rules', 'contacts'].forEach(function (k) {
        var it = moduleOf(k);
        if (!it || !it.ready) return;
        if (k === 'events') return BM.warm('ev_' + (me.admin ? 'admin' : String(me.name).toLowerCase()), function () { return BM.api('events', { token: token() }); });
        var mod = BM.modules[k];
        if (mod && mod.warm) mod.warm(me);
      });
      if (isApprover() && moduleOf('attendance')) BM.warm('review_' + String(me.name).toLowerCase(), function () { return BM.api('attReview', { token: token() }); });
      BM.warm('meInfo', function () { return BM.api('meInfo', { token: token() }); }, { mem: true });
      if (BM.remind && BM.remind.warm && moduleOf('attendance')) BM.remind.warm();
    };
    var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 300); };
    setTimeout(function () { idle(go, { timeout: 4000 }); }, 1200);
  }

  // 功能名稱：出勤管理在選單、頁首、底部列一律叫「出勤」
  function modName(it) { return it.key === 'attendance' ? '出勤' : it.name; }
  // 還沒做好的功能（即將推出）：只有管理員看得到
  function shown(it) { return it.ready || isAdmin(); }
  function roleLabel(me) {
    return me.admin ? '管理員' : me.role === 'manager' ? '主管' : me.role === 'finance' ? '財務' : '員工';
  }

  // 外框：頁首、左側選單、手機下方常用列
  // 單色線條圖示（顏色跟著文字走）
  var ICON_PATHS = {
    home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
    events: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4M9.5 15l2 2 3.5-3.5"/>',
    repair: '<path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L4.5 16.5a1.8 1.8 0 0 0 2.5 2.5l5-5a4 4 0 0 0 5.2-5.2l-2.4 2.4-2.3-.5-.5-2.3z"/>',
    training: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11v4.5c1.4 1.6 3.3 2.5 5.5 2.5s4.1-.9 5.5-2.5V11M21.5 9v5"/>',
    attendance: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    leave: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4M9.5 15h5"/>',
    apply: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 12.5h6M9 16h4"/>',
    assets: '<rect x="3" y="4.5" width="18" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
    news: '<path d="M4 10v4a1 1 0 0 0 1 1h2.5l5.5 4V5L7.5 9H5a1 1 0 0 0-1 1z"/><path d="M16.5 9.2a4 4 0 0 1 0 5.6M19 7a7 7 0 0 1 0 10"/>',
    rules: '<path d="M6 4h10.5A2.5 2.5 0 0 1 19 6.5V20H8.5A2.5 2.5 0 0 1 6 17.5z"/><path d="M6 17.5A2.5 2.5 0 0 1 8.5 15H19M10 8h5"/>',
    me: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
    review: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    admin: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    test: '<path d="M9.5 3.5h5M10.5 3.5v5.2L5.3 18a1.6 1.6 0 0 0 1.4 2.5h10.6a1.6 1.6 0 0 0 1.4-2.5l-5.2-9.3V3.5M7.8 14h8.4"/>',
    logout: '<path d="M14 4.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h7M10.5 12H20M16.5 8.5 20 12l-3.5 3.5"/>',
    contacts: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><circle cx="12" cy="10" r="2.6"/><path d="M8 16.5a4 4 0 0 1 8 0M3 8h2M3 12h2M3 16h2"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.3"/>',
    other: '<rect x="5" y="5" width="14" height="14" rx="3"/>',
    // 手機版用的
    cal: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5V7M15.5 3.5V7"/>',
    m_events: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5V7M15.5 3.5V7M12 12.3v5M9.5 14.8h5"/>',
    m_repair: '<path transform="translate(12 12) scale(1.2) translate(-11.2 -12.3)" d="M14.7 6.3a4 4 0 0 0-5.2 5.2L4.5 16.5a1.8 1.8 0 0 0 2.5 2.5l5-5a4 4 0 0 0 5.2-5.2l-2.400 2.400-2.300-.5-.5-2.300z"/>',
    m_news: '<path d="M8.5 9H6a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h2.5l8.5 4V5z"/><path d="m8.5 15 1.2 4.5h1.9M20 10.5v3"/>',
    m_rules: '<path d="M12 6.700C10 5.200 7 4.700 4 5.100v13.300c3-.4 6 .1 8 1.600 2-1.500 5-2 8-1.600V5.100c-3-.4-6 .1-8 1.600zM12 6.700V20"/>',
    m_contacts: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.5a3.2 3.2 0 0 1 0 6M17.5 14a6 6 0 0 1 3.5 5.5"/>',
    m_settings: '<path d="M4 7.5h9M18.5 7.5H20M4 16.5h1.5M11 16.5h9"/><circle cx="15.8" cy="7.5" r="2.6"/><circle cx="8.2" cy="16.5" r="2.6"/>'
  };
  function icon(key) {
    return '<svg class="nic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICON_PATHS[key] || ICON_PATHS.other) + '</svg>';
  }
  BM.icon = icon;
  // 手機底部列：更多｜首頁｜出勤｜申請｜公告（沒有權限的功能不放；更多＝從下面滑上來的完整選單）
  var MORE_ICON = '<svg class="nic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  function drawBottom() {
    var tabs = [['home', 'home', '首頁']];
    [['attendance', 'attendance/detail', '出勤'], ['apply', 'apply', '申請'], ['news', 'news', '公告']].forEach(function (t) {
      var m = moduleOf(t[0]);
      if (m && m.ready) tabs.push(t);
    });
    $('#bottomNav').innerHTML = '<a href="#" data-more><span>' + MORE_ICON + '</span>更多</a>' + tabs.map(function (t) {
      return '<a href="#/' + t[1] + '" data-r="' + t[0] + '"><span>' + icon(t[0]) + '</span>' + t[2] + '</a>';
    }).join('');
    $('#bottomNav [data-more]').onclick = function (e) { e.preventDefault(); setSide(!document.body.classList.contains('side-open')); };
  }

  function drawFrame() {
    var me = P.me;
    $('#who').textContent = me.name;
    drawBell();
    drawBottom();
    var av = $('#userBtn .avatar');
    if (!av.dataset.def) av.dataset.def = av.innerHTML;
    var pic = BM.avatars ? BM.avatars.html(me, 30) : '';
    av.classList.toggle('pic', !!pic);
    av.innerHTML = pic || av.dataset.def;
    var fold = BM.store('navFold') || {};
    var groups = P.menu.slice();
    if (isAdmin()) groups.push({ name: '後台設定', admin: true, items: [{ key: 'settings', name: '後台設定', ready: true }] });
    $('#sideNav').innerHTML = '<div class="nav-sec nav-home"><a href="#/home" data-r="home" class="nav-item">' + icon('home') + '<span>首頁</span></a></div>' +
      groups.filter(function (g) { return g.items.some(shown); }).map(function (g) {
        return '<div class="nav-sec' + (fold[g.name] ? ' folded' : '') + (g.admin ? ' nav-adm' : '') + '">' +
          '<button type="button" class="nav-group" aria-expanded="' + !fold[g.name] + '"><span>' + esc(g.name) + '</span><span class="chev" aria-hidden="true"></span></button>' +
          '<div class="nav-items">' + g.items.filter(shown).map(function (it) {
            var subs = subsOf(it.key).filter(function (s) { return !s[2]; });
            if (g.admin) return '<button type="button" class="nav-item nav-mod nav-adm-btn" data-mod="settings">' + icon('admin') + '<span>' + esc(it.name) + '</span></button><div class="nav-subs nav-adm-subs" data-subs="settings">' +
              '<div class="nav-fh">' + esc(it.name) + '</div>' + subs.map(function (s) { return '<a href="#/settings/' + s[0] + '" data-r="settings/' + s[0] + '" class="nav-item nav-sub0">' + esc(s[1]) + '</a>'; }).join('') + '</div>';
            if (subs.length && it.ready) {
              return '<button type="button" class="nav-item nav-mod" data-mod="' + it.key + '">' + icon(it.key) + '<span>' + esc(modName(it)) + '</span><span class="car" aria-hidden="true"></span></button>' +
                '<div class="nav-subs" data-subs="' + it.key + '"><div class="nav-fh">' + esc(modName(it)) + '</div>' + subs.map(function (s) {
                  return '<a href="#/' + it.key + '/' + s[0] + '" data-r="' + it.key + '/' + s[0] + '" class="nav-item nav-sub">' + esc(s[1]) + '</a>';
                }).join('') + '</div>';
            }
            return '<a href="#/' + it.key + '" data-r="' + it.key + '" class="nav-item' + (it.ready ? '' : ' nav-soon') + '">' + icon(it.key) + '<span>' + esc(modName(it)) + '</span>' +
              (it.ready ? '' : '<span class="soon">即將推出</span>') + '</a>';
          }).join('') + '</div></div>';
      }).join('');
    $$('#sideNav .nav-mod').forEach(function (b) {
      b.onclick = function () {
        if (railOn()) return railClick(b.dataset.mod);
        // 每個功能各自展開／收起，不影響其他的
        var open = BM.store('navOpen') || {}, k = b.dataset.mod;
        var now = !b.parentNode.querySelector('[data-subs="' + k + '"]').classList.contains('open');
        open[k] = now ? 1 : 0;
        BM.store("navOpen", open);
        // 電腦版：展開時直接打開第一個子選單（例：醫學會 → 活動報名）；已經在這個功能裡就只展開
        // 手機版：只展開／收起，選到明確的分頁才換頁、關掉選單
        var first = !mobile.matches && now && currentRoute().split('/')[0] !== k && b.parentNode.querySelector('[data-subs="' + k + '"] a');
        if (first) { location.hash = first.getAttribute('href'); return; }
        paintNav(); // 只展開／收起子選單，不關掉手機的選單抽屜
      };
    });
    $$('#sideNav .nav-group').forEach(function (b) {
      b.onclick = function () {
        var sec = b.parentNode, name = b.firstChild.textContent, f = BM.store('navFold') || {};
        var folded = sec.classList.toggle('folded');
        b.setAttribute('aria-expanded', String(!folded));
        if (folded) f[name] = 1; else delete f[name];
        BM.store('navFold', f);
      };
    });
    // 選好子選單就收起來（點到目前這一頁不會換頁，所以在這裡收）
    $$('#sideNav .nav-subs a').forEach(function (a) { a.addEventListener('click', function () { setFly(null); }); });
    markNav();
  }
  // 左側選單整個收起／展開（電腦記住設定；手機變成滑出的抽屜）
  var mobile = window.matchMedia('(max-width: 959px)');
  // 電腦版選單樣式：true＝窄的固定選單，子選單浮出來；false＝原本的寬選單（在原地展開、可用 ☰ 收合）。要改回原本的，這裡改成 false 就好
  var NAV_RAIL = true;
  var fly = null, flyKeep = false; // 目前浮出來的是哪個功能；flyKeep：點圖示換頁時先不收
  document.body.classList.toggle('nav-rail', NAV_RAIL);
  function railOn() { return NAV_RAIL && !mobile.matches; }
  function setFly(k) { if (fly === k) return; fly = k; paintNav(); }
  function railClick(k) {
    if (fly === k) return setFly(null);
    setFly(k);
    var a = currentRoute().split('/')[0] !== k && $('#sideNav [data-subs="' + k + '"] a');
    if (a) { flyKeep = true; location.hash = a.getAttribute('href'); }
  }
  // 浮出的子選單對齊圖示，太靠下時往上移，不超出畫面
  function placeFly(b, box) {
    var r = b.getBoundingClientRect();
    box.style.left = (r.right + 10) + 'px';
    box.style.top = Math.max(8, Math.min(r.top, window.innerHeight - box.offsetHeight - 8)) + 'px';
  }
  document.addEventListener('click', function (e) { if (fly && !e.target.closest('#sideNav')) setFly(null); }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setFly(null); });
  $('#sideNav').addEventListener('scroll', function () { setFly(null); });
  window.addEventListener('resize', function () { setFly(null); });
  function setSide(open) {
    if (mobile.matches) document.body.classList.toggle('side-open', open);
    else { document.body.classList.toggle('side-closed', !open); BM.store('sideClosed', open ? null : 1); }
    var b = $('#sideBtn'), t = open ? '收合選單' : '展開選單';
    b.title = t; b.setAttribute('aria-label', t);
    paintBottom();
  }
  if (BM.store('sideClosed')) document.body.classList.add('side-closed');
  $('#sideBtn').onclick = function () {
    setSide(mobile.matches ? !document.body.classList.contains('side-open') : document.body.classList.contains('side-closed'));
  };
  $('#sideMask').onclick = function () { setSide(false); };
  var navMod = null;
  function markNav() {
    document.body.classList.remove("side-open");
    // 換到某個功能時，那個功能的子選單一律展開；其他已展開的維持原樣
    var r = currentRoute().split('/')[0];
    if (r !== navMod) {
      navMod = r;
      var open = BM.store('navOpen') || {};
      if (open[r] === 0) { delete open[r]; BM.store('navOpen', open); }
    }
    paintNav();
  }
  function paintNav() {
    var parts = currentRoute().split('/'), r = parts[0];
    parts[1] = subKey(r, parts[1]);
    var rs = subsOf(r), cur = rs.filter(function (s) { return s[0] === parts[1]; })[0], up = cur && upOf(rs, cur); // 不放選單的頁：選單亮它的上一頁
    var full = r + '/' + ((up ? up[0] : parts[1]) || (parts[1] === '' ? '' : (rs[0] || [''])[0]));
    var open = BM.store('navOpen') || {};
    $$('#sideNav a.nav-item').forEach(function (a) { a.classList.toggle('on', a.dataset.r === r || a.dataset.r === full); });
    $$('#sideNav .nav-mod').forEach(function (b) {
      var k = b.dataset.mod, rail = railOn(), isOpen = rail ? fly === k : open[k] !== undefined ? !!open[k] : k === r;
      b.classList.toggle('open', isOpen);
      b.classList.toggle('cur', k === r);
      b.setAttribute('aria-expanded', String(isOpen));
      var box = b.parentNode.querySelector('[data-subs="' + k + '"]');
      box.classList.toggle('open', isOpen);
      if (rail && isOpen) placeFly(b, box);
    });
    $$('#sideNav .nav-sec').forEach(function (s) { s.classList.toggle('has-on', !!s.querySelector('.nav-item.on')); });
    paintBottom();
  }
  BM.paintNav = paintNav;
  function paintBottom() {
    var r = currentRoute().split('/')[0], open = document.body.classList.contains('side-open');
    var hit = $$('#bottomNav a[data-r]').some(function (a) { return a.dataset.r === r; });
    $$('#bottomNav a').forEach(function (a) {
      var on = a.hasAttribute('data-more') ? open || (!hit && r !== 'me') : !open && a.dataset.r === r;
      a.classList.toggle('on', on);
    });
  }


  // ---------------- 手機版外框：首頁左右兩頁（首頁｜全部功能），內頁左上角「返回」；沒有底部列 ----------------
  var trail = [], tilesOn = false; // trail：走過的頁，返回用；tilesOn：停在「全部功能」那一頁
  var backBtn = document.createElement('button');
  backBtn.type = 'button'; backBtn.className = 'back-btn';
  backBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6"/></svg>返回';
  $('.app-head').insertBefore(backBtn, $('.app-head .brand'));
  // 手機版首頁的問候語放在標誌右邊（電腦版在內容最上面）
  var hiEl = document.createElement('b');
  hiEl.className = 'hi m-only';
  $('.app-head .brand').appendChild(hiEl);
  backBtn.onclick = function () { BM.go(trail.length > 1 ? trail[trail.length - 2] : parentOf(currentRoute())); };
  // 直接打開的內頁（點通知進來）沒有上一頁：回到它的上一層
  function parentOf(r) {
    var p = r.split('/'), subs = subsOf(p[0]), s = subs.filter(function (x) { return x[0] === p[1]; })[0], up = s && upOf(subs, s);
    if (p[0] === 'news') return 'home'; // 單則公告是視窗，底下就是公告清單
    var own = !s && p[1] && subKey(p[0], p[1]);
    if (own && own !== p[1]) return p[0] + '/' + own; // 申請與通報的表單、案件：回「申請」或「通報」
    return up && up !== s ? p[0] + '/' + up[0] : p.length > 1 && !s && moduleOf(p[0]) ? p[0] : 'home';
  }
  function track(r) {
    var n = trail.length, back = trail[n - 2] === r;
    if (trail[n - 1] !== r) {
      if (back) trail.pop(); else trail.push(r);
      if (r === 'home') { if (!back) tilesOn = false; trail = ['home']; }
      if (trail.length > 30) trail.shift();
    }
    document.body.dataset.route = r.split('/')[0];
  }
  // 首頁的兩頁：第一次建好，之後只更新第一頁的內容（停在哪一頁、捲到哪裡都不變）
  function homePages(box) {
    var pg = $('.hp-pager', box);
    if (!pg) {
      box.innerHTML = '<div class="hp-pager"><section class="hp-pg"></section><section class="hp-pg" aria-label="全部功能"></section></div>' +
        '<div class="hp-dots"><button type="button" aria-label="首頁"></button><button type="button" aria-label="全部功能"></button></div>';
      pg = $('.hp-pager', box);
      var t = 0;
      pg.addEventListener('scroll', function () {
        var on = pg.scrollLeft > pg.clientWidth / 2;
        if (on !== tilesOn) { tilesOn = on; paintDots(); }
        clearTimeout(t); t = setTimeout(settle, 150);
      }, { passive: true });
      $$('.hp-dots button', box).forEach(function (b, i) { b.onclick = function () { toTiles(!!i, true); }; });
      // 換分頁、資料載入、轉方向：內容高度一變就重算
      if (window.ResizeObserver) { var ro = new ResizeObserver(fitPage); $$('.hp-pg', pg).forEach(function (x) { ro.observe(x); }); }
      toTiles(tilesOn);
      settle();
    }
    $('.hp-pg + .hp-pg', pg).innerHTML = tilesHtml();
    return $('.hp-pg', pg);
  }
  function toTiles(on, smooth) {
    var pg = $('.hp-pager');
    if (!pg) return;
    pg.scrollTo({ left: on ? pg.clientWidth : 0, behavior: smooth ? 'smooth' : 'auto' });
    if (!smooth) tilesOn = on;
    paintDots();
  }
  // 高度只跟著停住的這一頁：放得下就不能上下捲，不會被另一頁撐出空白（不到一個畫面高時，由樣式補滿）
  // 左右滑的途中不改高度，停下來（settle）才改，不然會干擾滑一點點彈回來
  var fitAt = 0;
  function fitPage() {
    var pg = $('.hp-pager');
    if (pg && Date.now() >= fitAt) pg.style.height = $$('.hp-pg', pg)[+(settled === null ? tilesOn : settled)].offsetHeight + 'px';
  }
  function paintDots() { $$('.hp-dots button').forEach(function (b, i) { b.classList.toggle('on', i === +tilesOn); }); }
  // 停下來後：看不到的那一頁不能用鍵盤點到；捲動位置回到最上面
  var settled = null;
  function settle() {
    $$('.hp-pg').forEach(function (p, i) { p.inert = i !== +tilesOn; });
    var back = settled !== null && settled !== tilesOn && window.scrollY > 0;
    settled = tilesOn;
    if (back) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      fitAt = Date.now() + 450; // 先捲回最上面再縮高度，畫面才不會跳
      setTimeout(fitPage, 460);
    } else fitPage();
  }
  // 全部功能：有子選單的是大磚（子選單直接列在磚上），其他是小磚；排到比較短的那一欄
  function tilesHtml() {
    var big = [], small = [], h = P.home || {}, N = BM.modules.news;
    var cnt = { attendance: (h.todos || []).filter(function (x) { return x.kind === 'abnormal' || x.kind === 'rejected'; }).length };
    (h.news || []).forEach(function (n) { if (newsUnread(n, N)) { var k = n.kind === 'rule' ? 'rules' : 'news'; cnt[k] = (cnt[k] || 0) + 1; } });
    var ic = function (k) { return icon(ICON_PATHS['m_' + k] ? 'm_' + k : k); };
    var head = function (k, name, to) { return '<a class="mt-h" href="#/' + to + '">' + ic(k) + '<b>' + esc(name) + '</b>' + (cnt[k] ? '<i>' + cnt[k] + '</i>' : '') + '</a>'; };
    var add = function (k, name, ready) {
      var subs = ready ? subsOf(k).filter(function (s) { return !s[2]; }) : [];
      if (!subs.length) return small.push([76, '<div class="mt' + (ready ? '' : ' off') + '">' + head(k, name, k) + (ready ? '' : '<small>即將推出</small>') + '</div>']);
      big.push([54 + subs.length * 41, '<div class="mt big">' + head(k, name, k + '/' + subs[0][0]) + subs.map(function (s) { return '<a class="mt-s" href="#/' + k + '/' + s[0] + '">' + esc(s[1]) + '<span class="go"></span></a>'; }).join('') + '</div>']);
    };
    var l = [];
    P.menu.forEach(function (g) { l = l.concat(g.items.filter(shown)); });
    l.sort(function (a, b) { return (b.key === 'attendance') - (a.key === 'attendance'); }); // 出勤最常用，放第一塊
    l.forEach(function (it) { add(it.key, modName(it), it.ready); });
    add('me', '我的', true);
    if (isAdmin()) add('settings', '後台設定', true);
    var col = [[0, ''], [0, '']];
    big.concat(small).forEach(function (x) { var c = col[0][0] <= col[1][0] ? col[0] : col[1]; c[0] += x[0] + 12; c[1] += x[1]; });
    return '<div class="mts"><div>' + col[0][1] + '</div><div>' + col[1][1] + '</div></div>';
  }
  // 後端記的未讀，再扣掉這台裝置剛看過的（不用等重新整理）
  function newsUnread(n, N) { return (n.unread !== undefined ? !!n.unread : n.kind === 'news') && !(N && N.isRead(n.id, n.kind === 'rule' ? 'rule' : 'news')); }
  $('.app-head .brand').addEventListener('click', function () { if (mobile.matches && currentRoute() === 'home') toTiles(false, true); });
  window.addEventListener('resize', function () { if ($('.hp-pager')) toTiles(tilesOn); });
  // 平板轉向、視窗拉寬拉窄：首頁類的頁面換成另一種版面（填到一半的表單不動）
  mobile.addEventListener('change', function () { if (P && /^(home|pending|todo|review|me|attendance\/detail)$/.test(currentRoute())) { $('#content').innerHTML = ''; route(); } });

  // ---------------- 網址切換 ----------------
  function currentRoute() { return (location.hash || '').replace(/^#\/?/, '') || 'home'; }
  function moduleOf(key) {
    var found = null;
    (P ? P.menu : []).forEach(function (g) { g.items.forEach(function (it) { if (it.key === key) found = it; }); });
    return found;
  }
  function route() {
    if (!P) return;
    var r = currentRoute();
    var parts = r.split('/');
    var box = $('#content');
    closeNotices();
    if (parts[0] === 'n') return goNotice(parts[1], parts.slice(2).join('/')); // 點手機通知進來
    track(r);
    // 換頁時關掉上一頁開著的視窗（不然會蓋在新頁面上）
    Array.prototype.forEach.call(document.querySelectorAll('.modal-wrap'), function (w) { w.remove(); });
    document.body.classList.remove('noscroll');
    if (flyKeep) flyKeep = false; else fly = null; // 換頁就收起浮出的子選單
    markNav();
    window.scrollTo(0, 0);
    if (r === 'home') return renderHome(box);
    if (r === 'me') return renderMe(box);
    if (r === 'todo') return renderTodo(box);
    if (r === 'pending') return renderPending(box);
    if (parts[0] === 'review' && isApprover()) return renderReview(box);
    if (parts[0] === 'settings' && isAdmin()) return renderSettings(box, parts[1]);
    var mod = moduleOf(parts[0]);
    if (!mod) return BM.go('home');
    if (mod.ready && BM.modules[mod.key]) {
      var subs = subsOf(mod.key), alias = mod.key === 'attendance' ? { punch: 'detail', records: 'detail', team: 'detail', fix: 'apply', leave: 'apply', ot: 'apply', calendar: 'settings' } : {};
      var own = subKey(mod.key, parts[1]), deep = own !== parts[1]; // deep：申請與通報的表單、案件頁
      var sub = subs.filter(function (s) { return s[0] === (alias[parts[1]] || own); })[0] || (deep ? null : subs[0]);
      box.innerHTML = '<div class="page-head"><h2>' + (sub ? subHead(mod.key, subs, sub) : esc(modName(mod))) + '</h2></div><div id="modRoot"></div>';
      var done = BM.modules[mod.key].mount($('#modRoot'), P.me, sub && !deep && !alias[parts[1]] ? sub[0] : parts[1]);
      if (wantReq) openWant();
      return done;
    }
    renderSoon(box, mod);
  }

  // ---------------- 通知（頁首鈴鐺；和手機通知同一份內容，看過一邊兩邊都算已讀） ----------------
  var ntSeen = {}, wantReq = ''; // ntSeen：這次剛看過的（後端還沒回來前先算已讀）
  function notices() {
    var l = (P && P.notices) || [];
    l.forEach(function (n) { if (ntSeen[n.id]) n.read = true; });
    return l;
  }
  function drawBell() {
    var n = notices().filter(function (x) { return !x.read; }).length, b = $('#ntBtn');
    $('i', b).hidden = !n;
    $('i', b).textContent = n > 9 ? '9+' : n;
    b.setAttribute('aria-label', n ? '通知，' + n + ' 則未讀' : '通知');
    if ($('#ntBox')) drawNotices();
  }
  function setNotices(l) { if (!P || !Array.isArray(l)) return; P.notices = l; drawBell(); BM.cache('portal', P); }
  function pullNotices() {
    if (!P || !token()) return;
    var t = token();
    BM.run(function () { return BM.api('noticeList', { token: t }); }, { silent: true }).then(function (l) { if (t === token()) setNotices(l); }, function () { });
  }
  // id 空白＝全部已讀
  function readNotice(id) {
    var ids = id ? [id] : notices().filter(function (n) { return !n.read; }).map(function (n) { return n.id; });
    if (!ids.length || (id && notices().some(function (n) { return n.id === id && n.read; }))) return;
    ids.forEach(function (x) { ntSeen[x] = 1; });
    setNotices(notices());
    var t = token();
    BM.run(function () { return BM.api('noticeRead', id ? { token: t, id: id } : { token: t, all: true }); }, { silent: true }).then(function (l) { if (t === token()) setNotices(l); }, function () { });
    // 這支手機通知列上的同一則一起收掉
    if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then(function (r) {
      return r && r.getNotifications ? r.getNotifications().then(function (l) { l.forEach(function (x) { if (ids.indexOf(String(x.tag).slice(2)) >= 0) x.close(); }); }) : null;
    }).catch(function () { });
  }
  function goNotice(id, link) {
    readNotice(id);
    var m = /^attendance\/apply\/([\w-]+)$/.exec(link);
    if (m) { wantReq = m[1]; link = 'attendance/apply'; }
    link = '#/' + (link || 'home');
    if (location.hash === link) route(); else location.replace(link);
  }
  // 請假、補登、加班：到休假申請頁，直接打開那一張（抓最新的，不用暫存）
  function openWant() {
    var id = wantReq, h = location.hash;
    wantReq = '';
    BM.run(function () { return BM.api('attReq', { token: token(), id: id }); }).then(function (r) {
      if (location.hash === h) BM.modules.attendance.openReq(r, refreshHome);
    }, function () { });
  }
  function closeNotices() {
    var b = $('#ntBox');
    if (b) b.remove();
    $('#ntBtn').setAttribute('aria-expanded', 'false');
  }
  function drawNotices() {
    var box = $('#ntBox'), l = notices(), d = BM.today();
    var top = $('.nt-list', box), y = top ? top.scrollTop : 0;
    box.innerHTML = '<div class="nt-h"><b>通知</b>' + (l.some(function (n) { return !n.read; }) ? '<button type="button" class="link-btn">全部已讀</button>' : '') + '</div>' +
      '<div class="nt-list">' + (l.map(function (n) {
        return '<button type="button" class="nt-row' + (n.read ? '' : ' un') + '" data-nt="' + esc(n.id) + '"><u></u><span>' + esc(n.text) + '</span><em>' +
          esc(n.at.slice(0, 10) === d ? n.at.slice(11, 16) : n.at.slice(5, 10).replace('-', '/')) + '</em></button>';
      }).join('') || '<div class="nt-none">沒有通知</div>') + '</div>';
    $('.nt-list', box).scrollTop = y;
    if ($('.link-btn', box)) $('.link-btn', box).onclick = function () { readNotice(''); };
    $$('[data-nt]', box).forEach(function (a) {
      a.onclick = function () {
        var n = l.filter(function (x) { return x.id === a.dataset.nt; })[0];
        if (!n.link) return readNotice(n.id);
        closeNotices();
        readNotice(n.id);
        // 用一般換頁，按上一頁回得來
        var m = /^attendance\/apply\/([\w-]+)$/.exec(n.link);
        if (m) wantReq = m[1];
        BM.go(m ? 'attendance/apply' : n.link);
      };
    });
  }
  $('#ntBtn').onclick = function () {
    if (!P) return;
    if ($('#ntBox')) return closeNotices();
    if (mobile.matches) setSide(false); // 手機「更多」選單開著就先收起來
    var b = document.createElement('div');
    b.id = 'ntBox'; b.className = 'nt-box'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', '通知');
    $('#appView').appendChild(b);
    this.setAttribute('aria-expanded', 'true');
    drawNotices();
    pullNotices();
  };
  document.addEventListener('click', function (e) { if ($('#ntBox') && e.target.isConnected && !e.target.closest('#ntBox, #ntBtn')) closeNotices(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('#ntBox')) { closeNotices(); $('#ntBtn').focus(); } });
  // 網站開著時收到手機通知：鈴鐺馬上更新
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.bmNotice) pullNotices(); });

  function renderSoon(box, mod) {
    box.innerHTML = '<div class="page-head"><h2>' + esc(modName(mod)) + '</h2></div><div class="card empty"><b>即將推出</b></div>';
  }

  // ---------------- 首頁 ----------------
  var ST = { pending: ['審核中', 'warn'], approved: ['已核准', ''], rejected: ['已退件', 'bad'], cancelled: ['已取消', 'gray'] };
  function chip(r) { var s = r.auto && r.status === 'approved' ? ['自動通過', ''] : ST[r.status] || [r.status, 'gray']; return '<span class="badge ' + s[1] + '">' + s[0] + '</span>'; }
  // 首頁「待處理」：待辦｜待我審核｜我的申請 用書籤切換（數字在書籤上），每頁最多 5 筆
  var homeTab = '';
  function pendTabs(h) {
    var t = [['todo', '待辦', h.todos || [], '#/todo', function (x, i) {
      return '<a href="#" class="hl-row" data-todo="' + i + '"><span class="dot ' + (x.kind === 'event' ? 'y' : '') + '"></span><span class="grow">' + esc(x.title) + '</span><span class="go">›</span></a>';
    }, true]];
    if (isApprover()) t.push(['rev', '待我審核', h.review || [], '#/review', function (x, i) {
      return '<a href="#" class="hl-row" data-rev="' + i + '"><span class="grow">' + esc(x.title) + '</span><span class="go">›</span></a>';
    }, true]);
    if (moduleOf('attendance')) t.push(['mine', '我的申請', h.mine || [], '#/attendance/apply', function (x) {
      return '<a href="#" class="hl-row" data-mine="' + esc(x.id) + '"><span class="grow">' + esc(x.title) + '</span>' + chip(x) + '<span class="go">›</span></a>';
    }, false]);
    return t;
  }
  // ---- 手機版「待處理」：待辦｜待我審核｜我的申請 三個分頁，一筆一列「日期 事件 人名」 ----
  // 圖示只有四種：月曆（請假、活動）、時鐘（加班、補登、出勤異常＝紅色）、文件（簽核）、扳手（報修）
  function rowIcon(x) {
    var bad = x.kind === 'abnormal' || x.kind === 'rejected';
    var k = x.kind === 'case' ? 'apply' : x.kind === 'repair' ? 'm_repair' : x.kind === 'event' || x.type === 'leave' ? 'cal' : 'attendance';
    return '<i class="ri' + (bad ? ' bad' : '') + '">' + icon(k) + '</i>';
  }
  // 日期早的在前，沒有日期的排後面。i＝原本清單的第幾筆（點了要用）
  function byDate(l) {
    var d = function (x) { return x.due || x.date || '9999'; };
    return l.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return d(a[0]).localeCompare(d(b[0])) || a[1] - b[1]; });
  }
  function pendRow(k, x, i) {
    var dt = x.kind === 'case' && x.due ? x.due.slice(5).replace('-', '/') + ' ' : ''; // 申訴案件的處理期限
    return '<a href="#" class="hl-row" data-' + k + '="' + (k === 'mine' ? esc(x.id) : i) + '">' + rowIcon(x) + '<span class="grow">' + esc(dt + (x.short || x.title.replace('：', ' '))) + '</span>' +
      (k === 'mine' ? '<span class="due">' + (ST[x.status] || [x.status])[0] + '</span>' : '') + '<span class="go">›</span></a>';
  }
  function pendPhone(h, all) {
    var t = pendTabs(h), cur = t.filter(function (x) { return x[0] === homeTab; })[0] || t.filter(function (x) { return x[2].length; })[0] || t[0];
    var more = all && cur[0] !== 'todo' ? '<a class="m-more" href="' + cur[3] + '">' + (cur[0] === 'rev' ? '審核紀錄' : '所有申請') + '</a>' : '';
    return '<div class="m-pend"><div class="bk-bar"><div class="bk-tabs">' + t.map(function (x) {
      return '<button type="button" data-hp="' + x[0] + '" class="' + (x === cur ? 'on' : '') + '">' + x[1] + (x[5] && x[2].length ? '<span class="hp-n">' + x[2].length + '</span>' : '') + '</button>';
    }).join('') + '</div>' + (all ? '' : '<a class="m-all" href="#/pending">全部</a>') + '</div>' +
      '<div class="card">' + (cur[2].length ? byDate(cur[2]).slice(0, all ? 99 : 5).map(function (r) { return pendRow(cur[0], r[0], r[1]); }).join('') : '<div class="hl-empty">—</div>') + '</div>' + more + '</div>';
  }
  function bindPendPhone(box, h, all) {
    var p = $('.m-pend', box);
    bindPendRows(p, h);
    $$('[data-hp]', p).forEach(function (b) { b.onclick = function () { homeTab = b.dataset.hp; p.outerHTML = pendPhone(h, all); bindPendPhone(box, h, all); }; });
  }
  function pendCard(h) {
    var t = pendTabs(h);
    if (!t.some(function (x) { return x[2].length; })) {
      return '<div class="card home-card home-pend-none"><div class="hc-title">' + icon('review') + '待處理<span class="hl-none">—</span></div></div>';
    }
    var cur = t.filter(function (x) { return x[0] === homeTab; })[0] || t.filter(function (x) { return x[2].length; })[0];
    return '<div class="home-pend"><div class="bk-bar"><div class="bk-tabs">' + t.map(function (x) {
      return '<button type="button" data-hp="' + x[0] + '" class="' + (x === cur ? 'on' : '') + '">' + x[1] +
        (x[5] && x[2].length ? '<span class="hp-n">' + x[2].length + '</span>' : '') + '</button>';
    }).join('') + '</div><a class="small hc-all" href="' + cur[3] + '">全部 ›</a></div>' +
      '<div class="bk-panel home-pend-list">' + (cur[2].length ? cur[2].slice(0, 5).map(cur[4]).join('') : '<div class="hl-empty">—</div>') + '</div></div>';
  }
  function todoAction(t) {
    if (t.kind === 'rejected') return BM.modules.attendance.openReqById(t.id, refreshHome);
    if (t.kind === 'case') return BM.go('apply/' + t.id);
    if (t.kind === 'repair') return BM.go('repair/status/' + t.id);
    if (t.kind === 'event') { BM.go('events'); setTimeout(function () { BM.modules.events.openEvent(t.id); }, 500); return; }
    BM.go('attendance/detail');
  }
  // 手機版的問候語：依節日、週末、時段隨機挑一句；每次打開換一句，隔 30 分鐘以上回到首頁也會換。N＝英文名
  var GREET = {
    night: ['夜貓子，你好', '還沒睡嗎，N？', '夜深了，N'],
    morning: ['早安，N', '咖啡時間到了', '準備好了嗎，N？', '今天從哪裡開始？'],
    noon: ['午安，N', '中午想吃什麼？', '先休息一下吧，N'],
    afternoon: ['午安，N', '下午茶時間？', '來杯咖啡吧，N', '進度如何，N？'],
    evening: ['晚安，N', '今天過得如何，N？', '還在忙嗎，N？', '收工了嗎，N？'],
    any: ['又見面了，N', '歡迎回來，N', 'N 回來了！', '今天想先做什麼？'],
    mon: ['新的一週，N', '週一，慢慢來'], fri: ['週五快樂，N', '快週末了，N'],
    sat: ['週末愉快，N', '週六愉快，N', '週末也在忙，N？', '放鬆一下吧，N', '睡飽了嗎，N？'],
    sun: ['週末愉快，N', '週日愉快，N', '週末也在忙，N？', '好好充電，N', '今天慢慢來，N']
  };
  // 節日當天只出節日的句子。照常上班的節日（工作日曆裡沒有）列在這裡：月日；母親節是五月第二個星期日；元宵、七夕看 LUNAR
  var FEST = {
    '0808': ['父親節快樂'], '1031': ['萬聖節快樂，N', '不給糖就搗蛋'],
    '1224': ['平安夜快樂，N'], '1225': ['聖誕快樂，N'], '1231': ['跨年快樂，N', '準備倒數了嗎，N？'],
    mom: ['母親節快樂'], lantern: ['元宵節快樂，N', '吃湯圓了嗎，N？'], qixi: ['七夕快樂，N']
  };
  // 每年的元宵、七夕（月日）；2036 年以後要再補
  var LUNAR = {
    2027: '0220 0808', 2028: '0209 0826', 2029: '0227 0816', 2030: '0217 0805', 2031: '0206 0824',
    2032: '0225 0812', 2033: '0214 0801', 2034: '0305 0820', 2035: '0222 0810', 2036: '0211 0828'
  };
  // 放假日：用工作日曆的假日名稱對（由上往下，第一個對到的算）
  var DAYOFF = [
    [/颱風|停班/, ['注意安全，N']],
    [/除夕/, ['除夕快樂，N', '圍爐了嗎，N？']],
    [/春節/, ['新年快樂，N', '恭喜發財，N', '大吉大利，N']],
    [/和平|清明/, ['好好休息，N']],
    [/補假|彈性/, ['放假愉快，N', '連假愉快，N', '好好休息，N']],
    [/元旦/, ['新年快樂，N', '新的一年，N']],
    [/兒童節/, ['兒童節快樂，N', '今天當個小孩吧']],
    [/勞動節/, ['勞動節快樂，N', '今天好好休息，N']],
    [/端午/, ['端午安康，N', '吃粽子了嗎，N？']],
    [/中秋/, ['中秋快樂，N', '記得抬頭看月亮']],
    [/國慶/, ['國慶快樂，N']],
    [/./, ['放假愉快，N', '好好休息，N']]
  ];
  function festOf(d, day) {
    var m = d.getMonth(), n = d.getDate(), L = (LUNAR[d.getFullYear()] || '').split(' ');
    var k = ('0' + (m + 1)).slice(-2) + ('0' + n).slice(-2);
    var out = (FEST[k] || []).concat(m === 4 && d.getDay() === 0 && n > 7 && n < 15 ? FEST.mom : [], k === L[0] ? FEST.lantern : k === L[1] ? FEST.qixi : []);
    if (!day || day.workday || !day.holiday) return out;
    var off = DAYOFF.filter(function (x) { return x[0].test(day.holiday); })[0];
    if (!out.length) out = off[1];
    return off === DAYOFF[0] ? out : out.concat('今天也上班嗎，N？'); // 放假日都加這句，颱風、停班除外
  }
  // day＝今天的出勤（workday、holiday 來自工作日曆）；沒有就只看星期
  var greetSeed = 0, greetAt = 0;
  function greetList(d, day) {
    var h = d.getHours(), w = d.getDay(), fest = festOf(d, day);
    if (fest.length) return fest;
    if (h >= 5 && w % 6 === 0 && !(day && day.workday)) return GREET[w ? 'sat' : 'sun']; // 補班的週六算上班日
    return GREET[h < 5 ? 'night' : h < 11 ? 'morning' : h < 14 ? 'noon' : h < 18 ? 'afternoon' : 'evening']
      .concat(h < 5 ? [] : GREET.any, h < 5 ? [] : w === 1 ? GREET.mon : w === 5 ? GREET.fri : []);
  }
  function greet(name, d, day) {
    if (d - greetAt > 30 * 60000) greetSeed = Math.random();
    greetAt = +d;
    var list = greetList(d, day);
    return list[Math.floor(greetSeed * list.length)].replace('N', function () { return name; });
  }
  function renderHome(box) {
    var me = P.me, h = P.home || {};
    var hr = new Date().getHours();
    var hi = hr < 11 ? '早安' : hr < 18 ? '午安' : '晚安';
    var A = BM.modules.attendance;
    var ph = mobile.matches;
    hiEl.textContent = greet(me.name, new Date(), h.att && h.att.day && h.att.day.date === BM.today() ? h.att.day : null);
    if (hiEl.scrollWidth > hiEl.clientWidth) hiEl.textContent = hiEl.textContent.split('，')[0]; // 放不下就不帶名字
    var html = '<div class="hello d-only"><h2>' + hi + '，' + esc(me.name) + '</h2></div><div class="home-grid">';
    if (moduleOf('attendance') && h.att && A) html += '<div class="card home-card home-att">' + A.todayCard(h.att) + '</div>';
    html += ph ? pendPhone(h) : pendCard(h);
    if (ph && moduleOf('news') && h.news) {
      html += '<div class="m-news"><div class="m-sec"><h3>最新公告</h3><a class="m-all" href="#/news">全部</a></div><div class="card">' + (h.news.length ? h.news.map(function (n) {
        return '<a class="ann-row' + (newsUnread(n, BM.modules.news) ? ' unread' : '') + '" href="#/' + (n.kind === 'rule' ? 'rules/' : 'news/') + esc(n.id) + '"><i class="ri">' + icon(n.kind === 'rule' ? 'm_rules' : 'm_news') + '</i><span class="grow">' + esc(n.title) + '</span>' +
          (n.pinned ? '<span class="tag pin">置頂</span>' : '') + '<span class="d">' + esc(n.date.slice(5).replace('-', '/')) + '</span><span class="go">›</span></a>';
      }).join('') : '<div class="hl-empty">—</div>') + '</div></div>';
    } else if (moduleOf('news') && h.news) {
      var N = BM.modules.news;
      // 後端記的未讀，再扣掉這台裝置剛看過的（不用等重新整理）
      var isUnread = function (n) { return (n.unread !== undefined ? !!n.unread : n.kind === 'news') && !(N && N.isRead(n.id, n.kind === 'rule' ? 'rule' : 'news')); };
      var unreadN = h.news.filter(isUnread).length;
      html += '<div class="card home-card home-list home-news"><div class="hc-title">' + icon('news') + '最新公告' + (unreadN ? '<span class="cnt">' + unreadN + '</span>' : '') + '<a class="small hc-all" href="#/news">全部 ›</a></div>' +
        (h.news.length ? h.news.map(function (n) {
          var unread = isUnread(n);
          return '<a class="ann-row' + (unread ? ' unread' : '') + '" href="#/' + (n.kind === 'rule' ? 'rules/' : 'news/') + esc(n.id) + '">' +
            (n.pinned ? '<span class="tag pin">置頂</span>' : '<span class="tag' + (n.kind === 'rule' ? ' rule' : '') + '">' + (n.kind === 'rule' ? '規章' : n.eventId ? '活動' : '公告') + '</span>') +
            '<span class="grow">' + esc(n.title) + '</span><span class="d">' + esc(n.date.slice(5).replace('-', '/')) + '</span><span class="new' + (unread ? '' : ' off') + '"></span></a>';
        }).join('') : '<div class="hl-empty">—</div>') + '</div>';
    }
    html += '</div>';
    if (h.events && !ph) {
      // 手機版不顯示（電腦版保留）
      html += '<div class="card home-evs"><div class="he-title">即將舉行的醫學會</div>' + (h.events.length ? h.events.map(function (e) {
        return '<a class="list-item home-ev" href="#/events" data-ev="' + e.id + '"><div class="grow"><b>' + esc(e.name) + '</b>' +
          '<div class="small muted">' + esc(BM.fmtRange(e.dates)) + '・已報名 ' + e.peopleCount + ' 人</div></div>' +
          (e.mine ? '<span class="badge">已報名</span>' : '') + '</a>';
      }).join('') : '<div class="hl-empty">—</div>') + '</div>';
    }
    if (ph) box = homePages(box);
    box.innerHTML = html;
    if ($('.home-att [data-punch]', box)) {
      A.init(me); A.tick();
      A.bindPunch($('.home-att', box), function (t) { P.home.att = t; BM.cache('portal', P); repaintHome(); refreshHome(); });
    }
    if (A) A.init(me);
    var bindRows = function (el) { bindPendRows(el, h); };
    var bindPend = function () {
      var p = $('.home-pend', box);
      if (!p) return;
      bindRows(p);
      $$('[data-hp]', p).forEach(function (b) {
        b.onclick = function () { homeTab = b.dataset.hp; p.outerHTML = pendCard(h); bindPend(); };
      });
    };
    bindPend();
    if (ph) bindPendPhone(box, h);
    $$('[data-ev]', box).forEach(function (a) {
      a.onclick = function () { setTimeout(function () { BM.modules.events.openEvent(a.dataset.ev); }, 400); };
    });
  }
  function bindPendRows(el, h) {
    var A = BM.modules.attendance, todos = h.todos || [], review = h.review || [];
    $$('[data-todo]', el).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); todoAction(todos[+a.dataset.todo]); }; });
    $$('[data-rev]', el).forEach(function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        var r = review[+a.dataset.rev];
        if (r.kind === 'att') A.openReqById(r.id, refreshHome);
        else if (r.kind === 'case') BM.go('apply/' + r.id);
      };
    });
    $$('[data-mine]', el).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); A.openReqById(a.dataset.mine, refreshHome); }; });
  }
  function repaintHome() {
    var r = currentRoute();
    if (r === 'home') renderHome($('#content'));
    else if (r === 'pending') renderPending($('#content'));
  }
  // 首頁打開申請單後：核准／退件／取消先從待辦拿掉，送出完成再安靜更新
  async function refreshHome(id, phase) {
    if (phase === 'apply' && id && P && P.home) {
      refreshHome.undo = JSON.stringify(P.home);
      ['todos', 'review'].forEach(function (k) { if (Array.isArray(P.home[k])) P.home[k] = P.home[k].filter(function (t) { return t.id !== id; }); });
      repaintHome();
      return;
    }
    if (phase === 'undo' && refreshHome.undo && P) { P.home = JSON.parse(refreshHome.undo); repaintHome(); return; }
    await refreshPortal();
    if (currentRoute() === 'home' || currentRoute() === 'pending') BM.quietApply(repaintHome, 'home');
  }

  // ---------------- 待處理（全部，手機首頁按「全部」進來） ----------------
  function renderPending(box) {
    var h = P.home || {};
    box.innerHTML = '<div class="page-head"><h2>待處理</h2></div>' + pendPhone(h, true);
    if (BM.modules.attendance) BM.modules.attendance.init(P.me);
    bindPendPhone(box, h, true);
  }

  // ---------------- 待辦事項（全部） ----------------
  function renderTodo(box) {
    var todos = (P.home && P.home.todos) || [];
    box.innerHTML = '<div class="page-head"><h2>待辦事項</h2></div>' +
      (todos.length ? '<div class="card">' + (mobile.matches ? byDate(todos).map(function (r) { return pendRow('todo', r[0], r[1]); }) : todos.map(function (t, i) {
        return '<a href="#" class="hl-row" data-todo="' + i + '"><span class="dot ' + (t.kind === 'event' ? 'y' : '') + '"></span><span class="grow">' + esc(t.title) + '</span><span class="go">›</span></a>';
      })).join('') + '</div>' : '<div class="card empty">—</div>');
    if (BM.modules.attendance) BM.modules.attendance.init(P.me);
    $$('[data-todo]', box).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); todoAction(todos[+a.dataset.todo]); }; });
  }

  // ---------------- 待我審核 ----------------
  function renderReview(box) {
    var A = BM.modules.attendance;
    A.init(P.me);
    box.innerHTML = '<div class="page-head"><h2>待我審核</h2></div><div id="revRoot">' + BM.skel() + '</div>';
    var key = 'review_' + String(P.me.name).toLowerCase();
    var draw = function (r) {
      var root = $('#revRoot');
      if (!root) return;
      var ph = mobile.matches;
      var row = function (x) { return '<a href="#" class="hl-row" data-r="' + esc(x.id) + '">' + (ph ? rowIcon(x) : '') + '<span class="grow">' + esc(ph && x.short ? x.short + ' ' + x.staff : x.staff + '・' + (x.head || x.title)) + '</span>' + chip(x) + '<span class="go">›</span></a>'; };
      root.innerHTML =
        (r.todo.length ? '<div class="card">' + r.todo.map(row).join('') + '</div>' : '<div class="card empty">—</div>') +
        (r.done.length ? '<div class="section-title">最近審核過的</div><div class="card">' + r.done.map(row).join('') + '</div>' : '');
      $$('[data-r]', root).forEach(function (a) {
        a.onclick = function (e) {
          e.preventDefault();
          var x = r.todo.concat(r.done).filter(function (y) { return y.id === a.dataset.r; })[0];
          // 核准／退件：先從清單拿掉（attendance 已改好暫存），送出完成再安靜更新
          A.openReq(x, function (id, phase) {
            if (phase === 'done') { refreshPortal(); BM.quietApply(function () { draw(BM.cached(key) || r); }, 'review'); }
            else draw(BM.cached(key) || r);
          });
        };
      });
    };
    BM.swr(key, function () { return BM.api('attReview', { token: token() }); }, draw);
  }

  // ---------------- 我的 ----------------
  var PEN = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
  function meAvatar(me, size) {
    return BM.avatars.html(me, size) || '<span class="ava-def">' + icon('me') + '</span>';
  }
  // 基本資訊、健檢：只在這次開網頁的記憶體裡（不存進手機）
  var DASH = '—';
  function ymdSlash(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d.replace(/-/g, '/') : ''; }
  function kv(label, val, edit) {
    return '<div class="me-kv-r"><span class="k">' + label + '</span><span class="v">' +
      (edit ? '<button type="button" class="link-btn" data-ed="' + edit + '">修改</button>' : '') + (val ? esc(val) : DASH) + '</span></div>';
  }
  function drawMeInfo(box, d) {
    var a = $('#meBasic', box), h = $('#meHealth', box);
    if (!a || !h) return;
    a.innerHTML = kv('區域', d.region ? d.region + '區' : '') + kv('到職日', ymdSlash(d.hireDate)) + kv('公務機', BM.fmtPhone(d.phoneWork)) +
      kv('私人手機', BM.fmtPhone(d.phoneMobile), 'phoneMobile') + kv('email', d.email);
    var next = BM.healthNext(d.born, d.healthLast);
    h.innerHTML = d.healthLast ?
      '<div class="me-kv-r"><span class="k">狀態</span><span class="v">' + (d.healthStatus === 'abnormal' ? '<span class="badge bad">異常</span>' : d.healthStatus === 'normal' ? '<span class="badge">正常</span>' : DASH) + '</span></div>' +
      kv('上次健檢', ymdSlash(d.healthLast)) + kv('下次建議', ymdSlash(next)) :
      '<div class="me-kv-r"><span class="k">狀態</span><span class="v">' + DASH + '</span></div>' + kv('上次健檢', '尚無紀錄');
    if (mobile.matches && d.healthLast) { // 手機版：只列下次建議，點了看全部
      var hv = h.innerHTML;
      h.innerHTML = '<button type="button" class="me-kv-r"><span class="k">下次建議</span><span class="v">' + (d.healthStatus === 'abnormal' ? '<span class="badge bad">異常</span>' : '') + (ymdSlash(next) || DASH) + '<span class="go"></span></span></button>';
      $('button', h).onclick = function () { BM.modal('<h2>健檢紀錄</h2><div class="me-kv">' + hv + '</div>'); };
    }
    $$('[data-ed]', a).forEach(function (b) { b.onclick = function () { openContact(box, b.dataset.ed, d); }; });
    var sg = $('#meSigSum', box);
    if (sg) sg.textContent = d.hasSig ? '已建立' : '未建立';
  }
  // 私人手機：必填；「公開」關掉的話，通訊錄上只有管理員看得到
  function openContact(box, field, d) {
    var pub = d.mobilePublic !== false;
    var m = BM.modal('<h2>私人手機</h2>' +
      '<input class="input" id="ctV" type="tel" inputmode="numeric" maxlength="12" autocomplete="tel" value="' + esc(d.phoneMobile) + '"><div class="ct-err" id="ctErr"></div>' +
      '<div class="me-pub"><span>公開</span><button type="button" class="sw' + (pub ? ' on' : '') + '" id="ctPub" role="switch" aria-checked="' + pub + '" aria-label="公開"></button></div>' +
      '<div class="btn-row pv-btns two"><button class="btn ghost" id="ctNo">取消</button><button class="btn" id="ctOk">儲存</button></div>');
    var inp = $('#ctV', m.el), err = $('#ctErr', m.el), sw = $('#ctPub', m.el);
    var bad = function () {
      var v = inp.value.trim();
      if (!v) return '請填私人手機';
      return /^09\d{8}$/.test(v.replace(/[\s\-()]/g, '')) ? '' : '手機號碼格式：09 開頭共 10 碼';
    };
    inp.oninput = function () { if (err.textContent) { err.textContent = bad(); inp.classList.toggle('bad', !!err.textContent); } };
    sw.onclick = function () { var on = !sw.classList.contains('on'); sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on); };
    inp.focus();
    $('#ctNo', m.el).onclick = m.close;
    $('#ctOk', m.el).onclick = async function () {
      var e = bad();
      err.textContent = e;
      inp.classList.toggle('bad', !!e);
      if (e) return;
      var o = { token: token(), phoneMobile: inp.value.trim(), mobilePublic: sw.classList.contains('on') };
      m.close();
      var redraw = function (x) { if (document.body.contains(box)) drawMeInfo(box, x); };
      BM.save({
        what: '私人手機',
        apply: function () {
          var old = BM.memCached('meInfo') || d, nx = Object.assign({}, old, { phoneMobile: o.phoneMobile.replace(/[\s\-()]/g, ''), mobilePublic: o.mobilePublic });
          BM.memCache('meInfo', nx); redraw(nx);
          return function () { BM.memCache('meInfo', old); redraw(old); };
        },
        send: function () { return BM.api('updateMyContact', Object.assign({}, o, { token: token() })); },
        done: function (d2) { BM.memCache('meInfo', d2); BM.quietApply(function () { redraw(d2); }, 'meInfo'); }
      });
    };
  }
  function renderMe(box) {
    var me = P.me;
    var canRemind = moduleOf('attendance') && BM.remind;
    box.innerHTML = '<div class="page-head"><h2>我的</h2></div>' +
      '<div class="card me-card"><button type="button" class="me-ava" id="meAva" aria-label="換頭像">' + meAvatar(me, 64) + '<span class="pen">' + PEN + '</span></button>' +
      '<div class="me-name"><b>' + esc(mobile.matches ? me.name : me.cname || me.name) + '</b>' + (!mobile.matches && me.cname && me.cname !== me.name ? '<span class="en">' + esc(me.name) + '</span>' : '') +
      '<span class="badge gray">' + roleLabel(me) + '</span></div></div>' +
      '<div class="me-sec">基本資訊</div><div class="card me-kv" id="meBasic">' + BM.skel(2) + '</div>' +
      '<div class="me-sec">健檢紀錄</div><div class="card me-kv" id="meHealth"></div>' +
      '<div class="me-sec">設定</div><div class="card me-rows">' +
      (canRemind ? '<button type="button" class="menu-row" id="meRemind">打卡設定<span class="r"><span id="meRemindSum">' + esc(BM.remind.summary(BM.store('remind'))) + '</span> ›</span></button>' : '') +
      '<button type="button" class="menu-row" id="meSig">數位簽章<span class="r"><span id="meSigSum"></span> ›</span></button>' +
      '<button type="button" class="menu-row" id="mePw">修改密碼<span class="r">›</span></button>' +
      (isAdmin() && !TEST ? '<a class="menu-row" href="test.html">測試模式<span class="r">›</span></a>' : '') + '</div>' +
      '<div class="btn-row"><button class="btn danger block" id="mOut">登出</button></div>';
    BM.swr('meInfo', function () { return BM.api('meInfo', { token: token() }); }, function (d) { drawMeInfo(box, d); }, { mem: true });
    $('#meAva').onclick = function () { openAvatar(box); };
    $('#mePw').onclick = openPassword;
    $('#meSig').onclick = function () { openSignature(box); };
    if (canRemind) {
      var sum = function (r) { var e = $('#meRemindSum'); if (e) e.textContent = BM.remind.summary(r); };
      $('#meRemind').onclick = function () { BM.remind.open(sum, !!((P.home || {}).att || {}).locOn); };
      BM.remind.get().then(sum).catch(function () { });
    }
    $('#mOut').onclick = async function () { if (await BM.ask('確定要登出？', { ok: '登出' })) BM.logout(); };
  }
  // ---------------- 數位簽章：本人的手寫簽名；簽在文件上時下方加灰字「日期數位簽章」 ----------------
  // 要輸入四位數密碼，後端才會回傳簽名圖；網頁不留簽名圖也不留密碼，每次使用都重新輸入
  function sigApi(action, data) { return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, { silent: true }); }
  // 密碼鍵盤：數字每次亂數排列；按完第 4 碼就送出，電腦也可以用鍵盤打
  // o.title：標題；o.msg：一開始的提示；o.onPin(密碼)：回傳 Promise，失敗就顯示原因、清空重打；o.onForgot：有給才顯示「忘記密碼？」
  function pinPad(el, o) {
    var pin = '', busy = false;
    el.innerHTML = '<div class="sgp"><div class="sgp-l"><p class="sgp-t">' + esc(o.title) + '</p><div class="sgp-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
      '<div class="sgp-msg" role="status"></div>' + (o.onForgot ? '<button type="button" class="link-btn sgp-fg">忘記密碼？</button>' : '') + '</div><div class="sgp-kp"></div></div>';
    var root = el.firstChild, kp = $('.sgp-kp', root), msg = $('.sgp-msg', root);
    var say = function (t, ok) { msg.textContent = t || ''; msg.classList.toggle('ok', !!ok); };
    var dots = function () { $$('.sgp-dots i', root).forEach(function (d, i) { d.classList.toggle('f', i < pin.length); }); };
    var shuffle = function () {
      var a = '0123456789'.split('');
      for (var i = 9; i > 0; i--) { var j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1), t = a[i]; a[i] = a[j]; a[j] = t; }
      kp.innerHTML = a.map(function (n, i) { return (i === 9 ? '<span></span>' : '') + '<button type="button" data-n="' + n + '">' + n + '</button>'; }).join('') +
        '<button type="button" class="bk" data-n="x" aria-label="刪除一碼">⌫</button>';
    };
    var fail = function (e) {
      if (!root.isConnected) return;
      busy = false; pin = ''; root.classList.remove('busy'); dots(); shuffle();
      if (e && e.auth) return;
      root.classList.add('bad'); say(e && e.message || '沒有成功，請再試一次');
    };
    var press = function (n) {
      if (busy) return;
      root.classList.remove('bad'); say('');
      if (n === 'x') pin = pin.slice(0, -1); else if (pin.length < 4) pin += n;
      dots();
      if (pin.length < 4) return;
      busy = true; root.classList.add('busy');
      if (!o.local) say('確認中…', true);
      Promise.resolve().then(function () { return o.onPin(pin); }).catch(fail);
    };
    kp.onclick = function (e) { var b = e.target.closest('[data-n]'); if (b) press(b.dataset.n); };
    var key = function (e) {
      if (!root.isConnected) return document.removeEventListener('keydown', key, true);
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('x'); else return;
      e.preventDefault(); e.stopPropagation();
    };
    document.addEventListener('keydown', key, true);
    if (o.onForgot) $('.sgp-fg', root).onclick = function () {
      if (busy) return;
      busy = true; root.classList.add('busy'); root.classList.remove('bad'); say('送出中…', true);
      Promise.resolve().then(o.onForgot).catch(fail);
    };
    shuffle(); if (o.msg) { root.classList.add('bad'); say(o.msg); }
  }
  // 設定新密碼：輸入兩次，一樣才算
  function pinSet(el, onPin, msg) {
    pinPad(el, { title: '設定 4 位數密碼', msg: msg, local: true, onPin: function (a) {
      pinPad(el, { title: '再輸入一次', onPin: function (b) {
        if (a !== b) return pinSet(el, onPin, '兩次不一樣，請重新設定');
        return onPin(a);
      } });
    } });
  }
  // 已經有簽章：輸入密碼（以前建立、還沒密碼的先補設）→ onOk(簽名圖, 密碼)
  function pinOpen(el, st, onOk) {
    if (!st.pin) return pinSet(el, function (p) { return sigWait(el.closest('.modal,.sgp-box'), function () { return sigApi('setSigPin', { pin: p }).then(function (r) { return onOk(r.png, p); }); }); });
    pinPad(el, { title: '輸入密碼',
      onPin: function (p) { return sigApi('mySignature', { pin: p }).then(function (r) { return onOk(r.png, p); }); },
      onForgot: function () {
        return sigApi('forgotSigPin').then(function () { el.innerHTML = '<div class="sgp-sent"><b>已通知管理員</b><p>重置後請重新建立數位簽章</p></div>'; });
      } });
  }
  // 存檔時在視窗上蓋轉圈圈，存好或失敗才收掉；這段時間整個視窗（含關閉鈕、外圍）都不能按
  function sigWait(win, fn) {
    var wrap = win.parentNode, w = document.createElement('div');
    var stop = function (e) { e.preventDefault(); e.stopPropagation(); };
    w.className = 'sg-wait'; w.setAttribute('role', 'status'); w.setAttribute('aria-label', '儲存中');
    win.appendChild(w); wrap.addEventListener('click', stop, true);
    return Promise.resolve().then(fn).finally(function () { w.remove(); wrap.removeEventListener('click', stop, true); });
  }
  function loadImg(src) {
    return new Promise(function (ok, no) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = function () { no(new Error('簽名讀不出來')); }; im.src = src; });
  }
  // 手簽板的圖縮到最寬 600、最高 160，存成 PNG（base64）
  function shrinkSig(url) {
    return loadImg(url).then(function (im) {
      var k = Math.min(1, 600 / im.width, 160 / im.height), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/png').split(',')[1];
    });
  }
  // 簽名＋下方灰字（例：2026-12-12數位簽章），回傳 PNG data URL；預覽和簽在文件上都用這一張
  // 圖用 SIG_X 倍畫，小字才不會糊；外框仍照 15 的字留，灰字縮小時簽名的大小和位置不變
  var SIG_X = 3;
  function sigStamp(b64, date) {
    return loadImg('data:image/png;base64,' + b64).then(function (im) {
      var k = Math.min(80 / im.height, 480 / im.width), w = Math.round(im.width * k), h = Math.round(im.height * k);
      var txt = date + '數位簽章', fs = 12, c = document.createElement('canvas'), g = c.getContext('2d');
      g.font = '15px sans-serif';
      var W = Math.max(w, Math.ceil(g.measureText(txt).width)) + 8, H = h + 24;
      c.width = W * SIG_X; c.height = H * SIG_X;
      g = c.getContext('2d'); g.scale(SIG_X, SIG_X); g.imageSmoothingQuality = 'high';
      g.drawImage(im, Math.round((W - w) / 2), 0, w, h);
      g.font = fs + 'px sans-serif'; g.fillStyle = '#5f6663'; g.textAlign = 'center'; g.textBaseline = 'top';
      g.fillText(txt, W / 2, h + 5);
      return c.toDataURL('image/png');
    });
  }
  function setHasSig(on) {
    var d = BM.memCached('meInfo');
    if (d) { d.hasSig = on; BM.memCache('meInfo', d); }
    var e = $('#meSigSum'); if (e) e.textContent = on ? '已建立' : '未建立';
  }
  function openSignature(box) {
    var me = P.me;
    var m = BM.modal('<h2>數位簽章</h2><div id="sgBody">' + BM.skel(2) + '</div>');
    // url：簽名板的圖；空白＝刪除。失敗會跳出原因，視窗維持原樣
    var save = async function (url, pin) {
      var r = await BM.run(async function () {
        return BM.api('saveSignature', { token: token(), png: url ? await shrinkSig(url) : '', pin: pin });
      }, { silent: true, report: true });
      setHasSig(!!r.png);
      return r.png || '';
    };
    // pin 只留在這個視窗：打開時輸入一次，重新簽名、刪除不用再輸入
    var paint = async function (png, pin) {
      var b = $('#sgBody', m.el);
      if (!b) return;
      var im = png ? await loadImg(await sigStamp(png, BM.today())) : null;
      b.innerHTML = png ? '<div class="sg-prev"><img src="' + im.src + '" width="' + im.width / SIG_X + '" alt="數位簽章"></div>' +
        '<div class="btn-row">' + BM.split('<button type="button" class="btn ghost" id="sgNew">重新簽名</button>', ['<button type="button" class="d" id="sgDel">刪除</button>']) + '</div>' :
        '<div class="btn-row"><button type="button" class="btn block" id="sgNew">建立手寫簽名</button></div>';
      $('#sgNew', b).onclick = async function () {
        if (!BM.sigPad) return BM.toast('簽名板讀取失敗，請重新整理', true);
        var url = await BM.sigPad('數位簽章', me.cname || me.name);
        if (!url) return;
        try { await sigWait(m.el, async function () { await paint(await save(url, pin), pin); }); } catch (e) { return; }
        BM.toast('數位簽章已儲存');
      };
      if ($('#sgDel', b)) $('#sgDel', b).onclick = async function () {
        if (!await BM.ask('刪除數位簽章？\n已經簽好的文件不受影響。', { ok: '刪除' })) return;
        try { await sigWait(m.el, function () { return save('', pin); }); } catch (e) { return; }
        BM.toast('已刪除');
        m.close();
      };
    };
    sigApi('mySignature').then(function (st) {
      var b = $('#sgBody', m.el); if (!b) return;
      setHasSig(st.has);
      if (st.has) return pinOpen(b, st, paint);
      // 第一次：設好密碼接著手寫簽名
      pinSet(b, async function (p) { await paint('', p); var n = $('#sgNew', b); if (n) n.click(); });
    }).catch(function (e) {
      if (e.auth) return;
      var b = $('#sgBody', m.el); if (b) b.innerHTML = '<div class="muted small">讀取失敗：' + esc(e.message) + '</div>';
    });
  }
  // 簽名板用（只有本人簽自己的欄位才會呼叫）：state() 有沒有建立；open(放鍵盤的元素, state, onOk)：密碼對了回傳今天的簽章圖（簽名＋灰字）
  BM.digitalStamp = {
    scale: SIG_X, // 圖的像素是顯示大小的幾倍
    state: function () { return sigApi('mySignature'); },
    open: function (el, st, onOk) { pinOpen(el, st, function (png) { return sigStamp(png, BM.today()).then(onOk); }); }
  };
  function showMe(me2, box) {
    P.me = me2; BM.store('staff', me2); BM.cache('portal', P);
    drawFrame();
    if (currentRoute() === 'me' && document.body.contains(box)) renderMe(box);
  }
  function openAvatar(box) {
    var me = P.me;
    var m = BM.modal('<h2>頭像</h2>' +
      '<div class="btn-row pv-btns two ava-top"><button type="button" class="btn" id="avUp">上傳照片</button>' +
      '<button type="button" class="btn ghost" id="avDef"' + (me.avatar ? '' : ' disabled') + '>換回預設</button></div>' +
      '<input type="file" id="avFile" accept="image/*" hidden>' +
      '<div class="ava25" id="avaGrid">' + BM.avatars.list.map(function (a) {
      return '<button type="button" class="ava-pick' + (me.avatar === a.key ? ' on' : '') + '" data-ava="' + a.key + '" title="' + a.name + '">' + BM.avatars.svg(a.key, 48) + '<span>' + a.name + '</span></button>';
    }).join('') + '</div>');
    var file = $('#avFile', m.el);
    $('#avUp', m.el).onclick = function () { file.click(); };
    file.onchange = function () {
      var f = file.files[0];
      file.value = '';
      if (!f) return;
      m.close();
      openCrop(f, box);
    };
    // 畫面先換、背景送出；沒存成功就換回原本的並提示
    var pick = function (want) {
      var old = P.me;
      m.close();
      if (want === old.avatar) return;
      var tmp = Object.assign({}, old, { avatar: want });
      delete tmp.photo;
      showMe(tmp, box);
      BM.save({
        what: '頭像', ok: false,
        apply: function () { return function () { if (P && P.me.avatar === want) showMe(old, box); }; },
        send: function () { return BM.api('setAvatar', { token: token(), avatar: want }); },
        done: function (me2) { if (P && P.me.avatar === want) showMe(me2, box); }
      });
    };
    $('#avDef', m.el).onclick = function () { pick(''); };
    $$('[data-ava]', m.el).forEach(function (b) { b.onclick = function () { pick(b.dataset.ava); }; });
  }
  // 上傳照片：裁成正方形（拖曳移動、滑桿或兩指縮放），存 256×256（< 100 KB）和 128×128 兩張 JPEG
  function openCrop(f, box) {
    var url = URL.createObjectURL(f), img = new Image();
    img.onerror = function () { URL.revokeObjectURL(url); BM.toast('這張照片讀不出來，請換一張', true); };
    img.onload = function () {
      var m = BM.modal('<h2>調整照片</h2><div class="crop-box"><canvas id="cpC"></canvas><i class="crop-ring"></i></div>' +
        '<input type="range" class="crop-zoom" id="cpZ" min="1" max="4" step="0.01" value="1" aria-label="縮放">' +
        '<div class="btn-row pv-btns two"><button type="button" class="btn ghost" id="cpRe">重選</button><button type="button" class="btn" id="cpOk">使用</button></div>' +
        '<input type="file" id="cpFile" accept="image/*" hidden>', { onClose: function () { URL.revokeObjectURL(url); } });
      var c = $('#cpC', m.el), zr = $('#cpZ', m.el);
      var W = c.parentNode.clientWidth, dpr = window.devicePixelRatio || 1;
      var iw = img.naturalWidth, ih = img.naturalHeight, base = W / Math.min(iw, ih);
      var z = 1, x = 0, y = 0;
      c.width = c.height = Math.round(W * dpr);
      var draw = function (ctx, size) {
        var k = size / W, s = base * z * k;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size, size);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, size / 2 + x * k - iw * s / 2, size / 2 + y * k - ih * s / 2, iw * s, ih * s);
      };
      var paint = function () {
        var s = base * z, hx = Math.max(0, iw * s / 2 - W / 2), hy = Math.max(0, ih * s / 2 - W / 2);
        x = Math.max(-hx, Math.min(hx, x)); y = Math.max(-hy, Math.min(hy, y));
        draw(c.getContext('2d'), c.width);
      };
      var zoom = function (v) { z = Math.max(1, Math.min(4, v)); zr.value = z; paint(); };
      paint();
      zr.oninput = function () { zoom(Number(zr.value)); };
      c.addEventListener('wheel', function (e) { e.preventDefault(); zoom(z * Math.exp(-e.deltaY * 0.002)); }, { passive: false });
      var pts = {}, gap = 0;
      var two = function () { var k = Object.keys(pts); return k.length === 2 ? Math.hypot(pts[k[0]].x - pts[k[1]].x, pts[k[0]].y - pts[k[1]].y) : 0; };
      c.onpointerdown = function (e) { c.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; gap = two(); };
      c.onpointermove = function (e) {
        var p = pts[e.pointerId];
        if (!p) return;
        var n = Object.keys(pts).length;
        if (n === 1) { x += e.clientX - p.x; y += e.clientY - p.y; }
        p.x = e.clientX; p.y = e.clientY;
        if (n === 2) { var g = two(); if (gap) zoom(z * g / gap); gap = g; } else paint();
      };
      c.onpointerup = c.onpointercancel = function (e) { delete pts[e.pointerId]; gap = two(); };
      var out = function (size, max) {
        var cv = document.createElement('canvas');
        cv.width = cv.height = size;
        draw(cv.getContext('2d'), size);
        for (var q = 0.85; q > 0.3; q -= 0.1) {
          var d = cv.toDataURL('image/jpeg', q).split(',')[1] || '';
          if (d.length * 3 / 4 < max) return d;
        }
        return '';
      };
      var re = $('#cpFile', m.el);
      $('#cpRe', m.el).onclick = function () { re.click(); };
      re.onchange = function () { var f2 = re.files[0]; if (!f2) return; m.close(); openCrop(f2, box); };
      $('#cpOk', m.el).onclick = async function () {
        var big = out(256, 100 * 1024), small = out(128, 16 * 1024);
        if (!big || !small) return BM.toast('照片處理失敗，請換一張', true);
        var me2 = await BM.run(function () { return BM.api('uploadAvatar', { token: token(), image: big, small: small }); });
        m.close();
        showMe(me2, box);
        BM.toast('頭像已更新');
      };
    };
    img.src = url;
  }
  function openPassword() {
    var me = P.me;
    var m = BM.modal('<h2>修改密碼</h2>' +
      '<label class="f" for="mOld">目前的密碼</label><input class="input" id="mOld" type="password" autocomplete="current-password" maxlength="20">' +
      '<label class="f" for="mNew">新密碼</label><input class="input" id="mNew" type="password" autocomplete="new-password" maxlength="20">' +
      '<label class="f" for="mNew2">再輸入一次</label><input class="input" id="mNew2" type="password" autocomplete="new-password" maxlength="20">' +
      '<div class="btn-row"><button class="btn block" id="mPwBtn">確定</button></div>');
    var el = m.el;
    $('#mPwBtn', el).onclick = async function () {
      var a = $('#mNew', el).value, b = $('#mNew2', el).value;
      if (!$('#mOld', el).value) return BM.toast('請輸入目前的密碼', true);
      if (!pwOk(a, b, me.admin)) return;
      var r = await BM.run(function () { return BM.api('changePassword', { token: token(), oldPassword: $('#mOld', el).value, newPassword: a }); });
      saveAuth(r);
      m.close();
      BM.toast('密碼已修改' + (me.admin ? '。LINE 綁定也請改用新密碼' : ''));
    };
  }

  // ---------------- 系統設定（只有管理員） ----------------
  var SET_TABS = [['staff', '人事卡'], ['perm', '選單與權限'], ['line', 'LINE 與推播'], ['fb', '問題回報']];
  function renderSettings(box, tab) {
    if (!SET_TABS.some(function (t) { return t[0] === tab; })) tab = 'staff';
    var cur = SET_TABS.filter(function (t) { return t[0] === tab; })[0];
    box.innerHTML = '<div class="page-head"><h2>' + cur[1] + '</h2><span id="setAct"></span></div><div class="mod-body" id="setRoot"></div>';
    var root = $('#setRoot');
    if (tab === 'perm') return renderPerm(root);
    if (tab === 'staff') return BM.admin.events.mount(root, ['staff'], 'staff');
    return BM.admin.events.mount(root, ['settings'], 'settings', { setMode: tab });
  }

  // 選單與權限：選單分組 → 功能 → 子分頁。功能依主管／行政／職員勾選誰能用；每個子分頁可設定誰能匯出
  async function renderPerm(root) {
    root.innerHTML = '<div id="permAdm">' + BM.skel() + '</div>';
    var fetchA = function () { return BM.api('portalAdmin', { token: BM.store('adminToken') }); };
    var A = BM.memCached('portalAdmin');
    var hadA = !!A;
    if (!hadA) { A = await BM.run(fetchA, { silent: true, report: true }); BM.memCache('portalAdmin', A); }
    var menu = JSON.parse(JSON.stringify(A.menu));
    var allow = {}, exportOn = {};
    var load = function () {
      allow = {}; exportOn = JSON.parse(JSON.stringify(A.exportOn || {}));
      Object.keys(A.allow).forEach(function (k) { allow[k] = {}; A.allow[k].forEach(function (id) { allow[k][id] = true; }); });
    };
    load();
    var open = null; // 展開中的格子：'key|group' 或 'export:…'
    var shut = {};   // 收起的選單分組
    var showMenu = false;
    var people = function (g) { return A.people.filter(function (p) { return p.group === g; }); };
    var modName = function (k) { var m = A.modules.filter(function (x) { return x.key === k; })[0]; return m ? m.name : k; };
    var ck = function (on, all, attr) { return '<button type="button" class="ck ' + (all && on === all ? 'on' : on ? 'part' : '') + '" ' + attr + ' aria-label="勾選"></button>'; };
    var cnt = function (k, list) { return list.filter(function (p) { return allow[k] && allow[k][p.id]; }).length; };
    var nameOf = function (p) { return esc((p.name ? p.name + ' ' : '') + p.en); };
    function personBox(k, p) {
      var on = !!(allow[k] && allow[k][p.id]);
      return '<label class="chk' + (on ? ' on' : '') + '"><input type="checkbox" data-one="' + k + '|' + p.id + '"' + (on ? ' checked' : '') + '>' + nameOf(p) + '</label>';
    }
    function whoList(k) {
      return A.groups.map(function (g) {
        var ps = people(g[0]);
        if (!ps.length) return '';
        return '<div class="who-row"><span class="who-h">' + ck(cnt(k, ps), ps.length, 'data-gall="' + k + '|' + g[0] + '"') + g[1] + '</span>' +
          '<div class="who">' + ps.map(function (p) { return personBox(k, p); }).join('') + '</div></div>';
      }).join('');
    }
    function modCell(k, g) {
      var ps = people(g), on = cnt(k, ps);
      if (!ps.length) return '<td class="muted">—</td>';
      return '<td><span class="gk' + (open === k + '|' + g ? ' open' : '') + '">' + ck(on, ps.length, 'data-gall="' + k + '|' + g + '"') +
        '<button type="button" class="gk-n" data-open="' + k + '|' + g + '">' + on + '/' + ps.length + ' ' + (open === k + '|' + g ? '▾' : '▸') + '</button></span></td>';
    }
    function expCell(ek) {
      if (!exportOn[ek]) return '<td><span class="gk">' + ck(0, 1, 'data-exp="' + ek + '"') + '<span class="gk-n">不開放</span></span></td>';
      var n = cnt(ek, A.people);
      return '<td><span class="gk' + (open === ek ? ' open' : '') + '">' + ck(1, 1, 'data-exp="' + ek + '"') +
        '<button type="button" class="gk-n" data-open="' + ek + '">' + n + ' 人 ' + (open === ek ? '▾' : '▸') + '</button></span></td>';
    }
    function draw() {
      var el = $('#permAdm');
      if (!el) return;
      var cols = A.groups.length + 2;
      var rows = menu.map(function (g, gi) {
        var r = '<tr class="grp"><td colspan="' + cols + '"><button type="button" class="grp-t" data-shut="' + gi + '">' + (shut[gi] ? '▸ ' : '▾ ') + esc(g.name) + '</button></td></tr>';
        if (shut[gi]) return r;
        g.items.forEach(function (k) {
          r += '<tr class="mod"><td>' + esc(modName(k)) + '</td>' + A.groups.map(function (x) { return modCell(k, x[0]); }).join('') + '<td></td></tr>';
          if (open && open.indexOf(k + '|') === 0) {
            r += '<tr class="drop"><td colspan="' + cols + '"><div class="who">' + people(open.split('|')[1]).map(function (p) { return personBox(k, p); }).join('') + '</div></td></tr>';
          }
          (A.subpages[k] || []).forEach(function (s) {
            var ek = 'export:' + k + '/' + s[0];
            r += '<tr class="subp"><td>' + esc(s[1]) + '</td>' + A.groups.map(function () { return '<td></td>'; }).join('') + expCell(ek) + '</tr>';
            if (open === ek && exportOn[ek]) r += '<tr class="drop"><td colspan="' + cols + '">' + whoList(ek) + '</td></tr>';
          });
        });
        return r;
      }).join('');
      el.innerHTML = '<div class="card" style="padding:0;overflow:auto"><table class="grid perm2"><thead><tr><th>選單</th>' +
        A.groups.map(function (g) { return '<th>' + g[1] + ' <small>' + people(g[0]).length + '</small></th>'; }).join('') + '<th>可匯出</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        (showMenu ? '<div class="card">' + menuEditor() + '</div>' : '') +
        '<div class="btn-row st-send"><button class="btn ghost" id="mToggle">' + (showMenu ? '收起分組設定' : '調整選單分組與順序') + '</button><button class="btn" id="pSave">儲存</button></div>';
      $$('[data-shut]', el).forEach(function (b) { b.onclick = function () { shut[b.dataset.shut] = !shut[b.dataset.shut]; draw(); }; });
      $$('[data-gall]', el).forEach(function (b) {
        b.onclick = function () {
          var p = b.dataset.gall.split('|'), ps = people(p[1]);
          allow[p[0]] = allow[p[0]] || {};
          var all = ps.every(function (x) { return allow[p[0]][x.id]; });
          ps.forEach(function (x) { allow[p[0]][x.id] = !all; });
          draw();
        };
      });
      $$('[data-exp]', el).forEach(function (b) {
        b.onclick = function () {
          var k = b.dataset.exp;
          exportOn[k] = !exportOn[k];
          if (exportOn[k] && !cnt(k, A.people)) { allow[k] = {}; A.people.forEach(function (p) { if (p.group !== 'staff') allow[k][p.id] = true; }); }
          open = exportOn[k] ? k : null;
          draw();
        };
      });
      $$('[data-open]', el).forEach(function (b) { b.onclick = function () { open = open === b.dataset.open ? null : b.dataset.open; draw(); }; });
      $$('[data-one]', el).forEach(function (c) {
        c.onchange = function () { var p = c.dataset.one.split('|'); allow[p[0]] = allow[p[0]] || {}; allow[p[0]][p[1]] = c.checked; draw(); };
      });
      $('#mToggle', el).onclick = function () { showMenu = !showMenu; draw(); };
      if (showMenu) bindMenuEditor(el);
      $('#pSave', el).onclick = async function () {
        if (menu.some(function (g) { return !String(g.name).trim(); })) return BM.toast('分組名稱不能空白', true);
        var out = {};
        Object.keys(allow).forEach(function (k) { out[k] = Object.keys(allow[k]).filter(function (id) { return allow[k][id]; }); });
        var prev = A, sent = { menu: menu, allow: out, exportOn: exportOn };
        BM.save({
          what: '選單與權限',
          apply: function () {
            A = Object.assign({}, A, JSON.parse(JSON.stringify(sent)));
            BM.memCache('portalAdmin', A); menu = JSON.parse(JSON.stringify(A.menu)); load(); draw();
            return function () { A = prev; BM.memCache('portalAdmin', A); menu = JSON.parse(JSON.stringify(A.menu)); load(); draw(); };
          },
          send: function () { return BM.api('saveMenu', Object.assign({ token: BM.store('adminToken') }, sent)); },
          done: function (r) { BM.memCache('portalAdmin', r); if (!dirty()) { A = r; menu = JSON.parse(JSON.stringify(A.menu)); load(); BM.quietApply(draw, 'perm'); } refreshPortal(); }
        });
      };
    }
    function menuEditor() {
      return menu.map(function (g, gi) {
        return '<div class="grp-box"><div class="grp-head"><input class="input" data-gname="' + gi + '" value="' + esc(g.name) + '" maxlength="20">' +
          '<button class="btn small ghost" data-gup="' + gi + '" ' + (gi === 0 ? 'disabled' : '') + '>↑</button>' +
          '<button class="btn small ghost" data-gdown="' + gi + '" ' + (gi === menu.length - 1 ? 'disabled' : '') + '>↓</button>' +
          BM.ibtn('delete', 'data-gdel="' + gi + '" ' + (g.items.length ? 'disabled' : ''), 'small') + '</div>' +
          g.items.map(function (k, ii) {
            return '<div class="grp-item"><span class="grow">' + esc(modName(k)) + '</span>' +
              '<button class="btn small ghost" data-up="' + gi + ',' + ii + '" ' + (ii === 0 ? 'disabled' : '') + '>↑</button>' +
              '<button class="btn small ghost" data-down="' + gi + ',' + ii + '" ' + (ii === g.items.length - 1 ? 'disabled' : '') + '>↓</button>' +
              '<select class="input mini" data-move="' + gi + ',' + ii + '"><option value="">移到…</option>' +
              menu.map(function (g2, gj) { return gj === gi ? '' : '<option value="' + gj + '">' + esc(g2.name) + '</option>'; }).join('') + '</select></div>';
          }).join('') + '</div>';
      }).join('') + '<div class="btn-row"><button class="btn small ghost" id="gAdd">＋ 新增</button></div>';
    }
    function bindMenuEditor(el) {
      var at = function (s) { return s.split(',').map(Number); };
      $$('[data-gname]', el).forEach(function (i) { i.oninput = function () { menu[+i.dataset.gname].name = i.value; }; });
      $$('[data-gup]', el).forEach(function (b) { b.onclick = function () { var i = +b.dataset.gup; menu.splice(i - 1, 0, menu.splice(i, 1)[0]); draw(); }; });
      $$('[data-gdown]', el).forEach(function (b) { b.onclick = function () { var i = +b.dataset.gdown; menu.splice(i + 1, 0, menu.splice(i, 1)[0]); draw(); }; });
      $$('[data-gdel]', el).forEach(function (b) { b.onclick = function () { menu.splice(+b.dataset.gdel, 1); draw(); }; });
      $$('[data-up]', el).forEach(function (b) { b.onclick = function () { var p = at(b.dataset.up), it = menu[p[0]].items; it.splice(p[1] - 1, 0, it.splice(p[1], 1)[0]); draw(); }; });
      $$('[data-down]', el).forEach(function (b) { b.onclick = function () { var p = at(b.dataset.down), it = menu[p[0]].items; it.splice(p[1] + 1, 0, it.splice(p[1], 1)[0]); draw(); }; });
      $$('[data-move]', el).forEach(function (s) {
        s.onchange = function () { if (s.value === '') return; var p = at(s.dataset.move); menu[+s.value].items.push(menu[p[0]].items.splice(p[1], 1)[0]); draw(); };
      });
      $('#gAdd', el).onclick = function () { menu.push({ name: '新分組', items: [] }); draw(); };
    }
    // 有沒有改了還沒存的：有的話背景更新不覆蓋
    function dirty() {
      var out = {};
      Object.keys(allow).forEach(function (k) { out[k] = Object.keys(allow[k]).filter(function (id) { return allow[k][id]; }).sort(); });
      var base = {};
      Object.keys(A.allow).forEach(function (k) { base[k] = A.allow[k].slice().sort(); });
      return JSON.stringify(menu) !== JSON.stringify(A.menu) || JSON.stringify(out) !== JSON.stringify(base) || JSON.stringify(exportOn) !== JSON.stringify(A.exportOn || {});
    }
    draw();
    if (hadA) fetchA().then(function (r) {
      if (JSON.stringify(r) === JSON.stringify(BM.memCached('portalAdmin'))) return;
      BM.memCache('portalAdmin', r);
      if (dirty() || !$('#permAdm')) return;
      A = r; menu = JSON.parse(JSON.stringify(A.menu)); load(); BM.quietApply(draw, 'perm');
    }, function () { });
  }
  async function refreshPortal() {
    try { P = await BM.api('portal', { token: token() }); BM.cache('portal', P); drawFrame(); } catch (e) { }
  }

  // 簽收、回報完：背景更新首頁的待辦，回首頁時那一筆已經不見
  BM.onDone = function (a) { if (P && ['repairReply', 'repairInvoice', 'repairUpdate', 'caseSign', 'caseAct'].indexOf(a) >= 0) refreshPortal();
    if (P && ['attNetRemove', 'attLocOn', 'attLocRemove'].indexOf(a) >= 0) refreshHome(); // 開關辦公室打卡：首頁的圖示跟著變
    // 出勤的補登、請假、加班、取消、審核：首頁的待處理跟著變（連續核准好幾張只抓一次）
    if (P && ['attSaveFix', 'attSaveLeave', 'attSaveOt', 'attCancel', 'attDecide', 'attSettle'].indexOf(a) >= 0) { clearTimeout(homeT); homeT = setTimeout(refreshHome, 300); } };
  var homeT = 0;

  // ---------------- 自動更新 ----------------
  // 網站有新版：回到畫面時、開著時每 5 分鐘檢查，有新版就跳出「已有新版本」，按「更新」原地重新載入
  // （有開著的視窗或正在輸入時先不跳，等換頁或回到畫面；還有修改在背景送出時，按鈕等送完才能按）
  // 資料：離開超過 1 分鐘再回到畫面，重抓目前這頁
  var newVer = '', hiddenAt = 0;
  function uiBusy() {
    var a = document.activeElement;
    return !!(document.querySelector('.modal-wrap, .fv, .tp-sheet, body.side-open') || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)));
  }
  function reloadIfNew() {
    if (!newVer || uiBusy() || document.visibilityState !== 'visible' || $('#updWrap')) return;
    var w = document.createElement('div');
    w.id = 'updWrap'; w.className = 'upd-wrap';
    w.innerHTML = '<div class="upd" role="alertdialog" aria-modal="true" aria-labelledby="updT"><p id="updT">已有新版本</p><button type="button" class="btn"></button></div>';
    document.body.appendChild(w);
    var b = w.querySelector('button');
    (function ready() {
      var busy = BM.savingNow();
      b.disabled = busy; b.textContent = busy ? '儲存中…' : '更新';
      if (busy) setTimeout(ready, 400);
    })();
    b.onclick = function () { if (!BM.savingNow()) location.replace(location.pathname + '?u=' + newVer + location.hash); };
  }
  BM.fakeUpdate = function (v) { newVer = v || 'test'; reloadIfNew(); }; // 本機測試用
  async function checkVersion() {
    if (TEST || BM.mock || newVer) return reloadIfNew();
    try {
      var html = await (await fetch('index.html?x=' + Date.now(), { cache: 'no-store' })).text();
      var m = html.match(/common\.js\?v=([\d.]+)/);
      if (m && m[1] !== BM.VERSION) newVer = m[1];
    } catch (e) { }
    reloadIfNew();
  }
  function refreshView() {
    if (!P || uiBusy()) return;
    if (currentRoute() === 'home') return refreshHome();
    // 回到畫面：背景更新目前這頁，畫面位置、展開、輸入都保留
    refreshPortal().then(function () { BM.quietApply(route, 'view'); });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    checkVersion();
    if (hiddenAt && Date.now() - hiddenAt > 60000) refreshView();
    hiddenAt = 0;
  });
  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    checkVersion();
    if (P && currentRoute() === 'home' && !uiBusy()) refreshHome(); else pullNotices();
  }, 5 * 60000);
  // 有新版但當時在填表：換頁時再載入
  window.addEventListener('hashchange', function () { if (newVer) setTimeout(reloadIfNew, 300); });

  // ---------------- 啟動 ----------------
  window.addEventListener('hashchange', route);
  $('#loginBtn').onclick = doLogin;
  $('#loginPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
  $('#loginAcct').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#loginPw').focus(); });
  $('#forgotBtn').onclick = openForgot;
  $('#newPwBtn').onclick = doPwChange;
  $('#newPw2').addEventListener('keydown', function (e) { if (e.key === 'Enter') doPwChange(); });
  $('#pwCancel').onclick = function () { pwTicket = null; showLogin(); };
  // 頁首右上角頭像：直接到「我的」（登出、測試模式在「我的」頁）
  $('#userBtn').onclick = function () { if (P) BM.go('me'); };
  // 測試模式上方那條橫條的高度要扣掉，不然每一頁都會多捲出一段空白
  var testBar = $('.test-bar');
  if (testBar && window.ResizeObserver) new ResizeObserver(function () { document.documentElement.style.setProperty('--tbar', testBar.offsetHeight + 'px'); }).observe(testBar);
  BM.footer(TEST ? '測試模式' : '入口網站', function () { return P ? P.me.name : ''; });
  startApp();
})();
