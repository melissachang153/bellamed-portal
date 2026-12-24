/* 功能：出勤管理（出勤明細＋補登、休假申請、出勤設定）。打卡在首頁。由 shell.js 掛到內容區。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var S = { me: null, tab: 'detail', ym: '', who: '', sort: { key: 'date', dir: -1 }, applyType: 'leave', prefill: null, edit: null, calYm: '' };
  var TABS = [['detail', '出勤明細'], ['apply', '出勤申請'], ['settings', '出勤設定']];
  var STATUS = { pending: ['審核中', 'warn'], approved: ['已核准', ''], rejected: ['已退件', 'bad'], cancelled: ['已取消', 'gray'] };
  var ACT = { submit: '送出', resubmit: '修改後重新送出', edit: '修改', cancel: '取消', cancelReq: '申請取消', withdraw: '撤回修改',
    approve: '核准', reject: '退件', skip: '跳過' };
  var ST_LABEL = { ok: ['正常', ''], abnormal: ['異常', 'bad'], working: ['上班中', 'gray'], none: ['尚未打卡', 'gray'], off: ['休假日', 'gray'], before: ['', 'gray'] };

  function token() { return BM.store('staffToken'); }
  function alive() { return !!document.getElementById('modAtt'); }
  function isHR() { return S.me.admin || S.me.role === 'admin'; }
  function api(action, data, opts) { return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, opts); }
  function key(k) { return 'att_' + String(S.me.name).toLowerCase() + '_' + k; }
  function md(d) { return d.slice(5).replace('-', '/'); }
  function shiftYm(ym, n) { var p = ym.split('-'); var d = new Date(+p[0], +p[1] - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function wd(d) { return '日一二三四五六'.charAt(ATT.weekday(d)); }

  function mount(root, me, tab) {
    S.me = me;
    // 舊網址：打卡、出勤紀錄、補登、請假、加班
    var alias = { punch: 'detail', records: 'detail', team: 'detail', fix: 'apply', leave: 'apply', ot: 'apply', calendar: 'settings' };
    if (alias[tab]) { if (tab === 'leave' || tab === 'ot' || tab === 'fix') S.applyType = tab; tab = alias[tab]; }
    var tabs = TABS.filter(function (t) { return t[0] !== 'settings' || isHR(); });
    var t = tabs.some(function (x) { return x[0] === tab; }) ? tab : 'detail';
    S.tab = t;
    root.innerHTML = '<div id="modAtt"><div class="mod-body" id="attBody"></div></div>';
    var body = $('#attBody');
    if (t === 'detail') return renderDetail(body);
    if (t === 'apply') return renderApply(body);
    if (t === 'settings') return renderSettings(body);
  }

  // ======================= 首頁的打卡卡片 =======================
  // 卡片資料不是今天的（快取停在昨天）：先顯示今天的空卡片、按鈕暫停，等首頁抓到今天的資料再換上
  // WiFi、二階段兩個勾選（那一區沒開「使用 WiFi 打卡」就不顯示 WiFi）：手動勾的先記著（背景更新畫面不會跑掉），打完卡就回到預設
  var PICK = {}, CARD = null;
  var WIFI = '<svg class="wf" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" role="img" aria-label="WiFi"><path d="M2 9a15 15 0 0 1 20 0M5.5 13a10 10 0 0 1 13 0M9 16.8a5 5 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/></svg>';
  var WIFI_OLD = WIFI.replace('class="wf"', 'class="wf old"').replace('aria-label="WiFi"', 'aria-label="自己勾的 WiFi"');
  // 'OK'＝確認過是公司網路；true＝以前自己勾的（灰色）
  var TWO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.4 10.2A8.5 8.5 0 1 0 11 19.5"/><path d="M11 6.5V11l2.6 1.6"/><path d="M15.4 16.2a2.6 2.6 0 0 1 5.1.7c0 1.9-5.1 3-5.1 5.1h5.3"/></svg>';
  function wfIcon(w) { return w === 'OK' ? WIFI : w ? WIFI_OLD : ''; }
  // 問中繼服務現在連的是哪個網路，拿到簽章（內容是亂碼，由後端判斷）；2 秒沒回應或失敗＝查不到，回傳 ''
  async function netToken() {
    if (BM.netToken) return BM.netToken(); // 測試模式
    var url = (window.BELLAMED_CONFIG || {}).netUrl, ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 2000);
    try {
      if (!url) return '';
      var h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('net|' + token())));
      var who = Array.from(h).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
      var r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: who, signal: ctl.signal, cache: 'no-store', credentials: 'omit' });
      return r.ok ? (await r.text()).trim() : '';
    } catch (e) { return ''; } finally { clearTimeout(timer); }
  }
  function hasSeg2(d) { return !!(d.seg2 && (d.seg2.inTime || d.seg2.outTime)); }
  // 過了午夜還沒打下班（或過午夜才下班）：清晨 5:00 前卡片留著那一天的上下班時間，記錄也算那一天；畫面上的日期顯示今天
  function carryOver(d) {
    return d.date === ATT.addDays(BM.today(), -1) && tpeNow() < ATT.RULE.segEnd &&
      (hasSeg2(d) ? !!d.seg2.inTime && (!d.seg2.outTime || !!d.seg2.next) : !!d.inTime && (!d.outTime || !!d.next));
  }
  function todayCard(t, opts) {
    CARD = { t: t, opts: opts };
    var d = t.day, today = BM.today(), carry = carryOver(d), old = d.date !== today && !carry;
    if (old) d = { date: today, inTime: '', outTime: '' };
    if (PICK.date !== d.date) PICK = { date: d.date, wifi: PICK.wifi }; // WiFi 自己勾過或取消過的，留到打完卡
    var s2 = hasSeg2(d) ? d.seg2 : null;
    // 第一段還沒下班不能選二階段；打了二階段上班就固定選著
    var lock = !!s2, can = !!s2 || (!!d.outTime && !d.next);
    var two = can && (lock || !!PICK.two);
    var wifi = PICK.wifi === undefined ? !!(BM.store('remind') || {}).wifiOn : PICK.wifi;
    var next = two ? (s2 && s2.inTime ? 'out' : 'in') : !d.inTime ? 'in' : 'out';
    // 先上班再下班；下班打過就不能再打（打錯用補登改，還要上班就選二階段）
    var over = two ? !!(s2 && s2.outTime) : !!d.outTime;
    var tile = function (label, v, w) {
      return '<div class="' + (v ? 'has' : '') + '"><span>' + label + '</span><b>' + (v || '--:--') + (v ? wfIcon(w) : '') + '</b></div>';
    };
    var tiles = function (x) { return '<div class="pc-tiles">' + tile('上班', x && x.inTime, x && x.inWifi) + tile('下班', x && x.outTime, x && x.outWifi) + '</div>'; };
    var pick = function (k, label, icon, on, dis) {
      return '<label class="' + (on ? 'on' : '') + (dis ? ' dis' : '') + '" title="' + label + '"><input type="checkbox" data-pick="' + k + '" aria-label="' + label + '"' + (on ? ' checked' : '') + (dis ? ' disabled' : '') + '>' + icon + '</label>';
    };
    // 畫面上的日期一律是今天；data-date 是記錄算哪一天（送到後端、防誤打用），data-old＝資料是舊的，正在抓今天的
    return '<div class="hc-title">' + BM.icon('attendance') + '今日出勤<small class="pc-date">' + md(today) + '<i>（' + wd(today) + '）</i></small>' +
      '<span class="pc-picks">' + (t.netOn ? pick('wifi', 'WiFi', WIFI, wifi, old || !!(s2 && s2.outTime)) : '') + pick('two', '二階段', TWO, two, old || lock || !can) + '</span>' +
      (opts && opts.link ? '<a class="small hc-all" href="#/attendance/detail">出勤明細 ›</a>' : '') + '</div>' +
      tiles(d) + (two ? '<div class="pc-seg">二階段</div>' + tiles(s2) : '') +
      '<button type="button" class="pc-btn" data-punch="' + next + '" data-date="' + esc(d.date) + '"' + (carry ? ' data-carry="1"' : '') + (old ? ' data-old="1"' : '') + (old || over ? ' disabled' : '') + '>打卡' + (over ? '' : '<small>' + tpeNow() + '</small>') + '</button>';
  }
  function punchButton() { return ''; }
  var punchAfter = null;
  function bindPunch(root, after) {
    punchAfter = after;
    $$('[data-punch]', root).forEach(function (btn) { btn.onclick = function () { doPunch(btn.dataset.punch, after, btn.dataset.date, root); }; });
    $$('[data-pick]', root).forEach(function (c) {
      c.onchange = function () {
        PICK[c.dataset.pick] = c.checked;
        root.innerHTML = todayCard(Object.assign({}, CARD.t, { now: tpeNow() }), CARD.opts);
        bindPunch(root, after);
      };
    });
    if ($('[data-old]', root)) rollover(); // 暫存是舊的：馬上抓今天的，抓到就能打卡
  }
  // 卡片是舊的（暫存是昨天的，或頁面一直開著過了午夜）：在背景抓今天的資料換上；失敗就等下次計時（10 秒）再試
  var rollBusy = false, rollWait = 0;
  async function rollover() {
    var b = document.querySelector('[data-punch]');
    if (!b || rollBusy || !punchAfter || Date.now() < rollWait) return;
    if (!b.dataset.old && b.dataset.date === BM.today()) return;
    if (b.dataset.carry && tpeNow() < ATT.RULE.segEnd) return; // 跨午夜，5:00 後才換成今天
    rollBusy = true;
    try {
      var who = token(), t = await api('attToday', {}, { silent: true });
      if (who !== token() || !document.querySelector('[data-punch]')) return; // 等資料時換了頁面或登出：不要重畫首頁
      if (t.day.date !== BM.today() && !carryOver(t.day)) rollWait = Date.now() + 60000; // 裝置時間不準：不要一直重抓
      punchAfter(t);
    } catch (e) { /* 下次再試 */ } finally { rollBusy = false; }
  }
  var tickTimer = null;
  function tpeNow() {
    var d = new Date();
    var t = new Date(d.getTime() + (d.getTimezoneOffset() + 480) * 60000);
    return String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  }
  function tick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(function () {
      var b = document.querySelector('[data-punch]'), c = b && $('small', b);
      if (!b) return clearInterval(tickTimer);
      if (c) c.textContent = tpeNow();
      rollover();
    }, 10000);
  }
  // 防誤打：卡片還是昨天（背景還沒更新）就先不打，抓今天的資料更新畫面，請使用者再按一次
  async function doPunch(kind, after, date, root) {
    var stale = function (t) { PICK = { wifi: PICK.wifi }; BM.toast(t.dup || '畫面已更新，請再按一次'); if (after) after(t); };
    var on = function (k) { var c = root && $('[data-pick="' + k + '"]', root); return !!(c && c.checked); };
    var btn = root && $('[data-punch]', root);
    var carry = !!(btn && btn.dataset.carry) && tpeNow() < ATT.RULE.segEnd;
    if (date && date !== BM.today() && !carry) return stale(await api('attToday', {}));
    // 剛打完上班又按到：下班打了就不能重打，先問一次
    var seg = CARD && (on('two') ? CARD.t.day.seg2 : CARD.t.day), last = kind === 'out' && seg && seg.inTime;
    if (last && (ATT.toMin(tpeNow()) - ATT.toMin(last) + 1440) % 1440 < 5 &&
      !await BM.ask('要打下班卡嗎？\n' + last + ' 剛打過上班卡', { ok: '打下班卡' })) return;
    var data = { kind: kind, date: date || '', seg: on('two') ? '2' : '', wifi: on('wifi') };
    // 有勾 WiFi 才查網路，而且是按下打卡才查；後端說不是公司網路或查不到，就沒有打卡
    var netOn = !!(CARD && CARD.t.netOn);
    var send = function (d) {
      return BM.run(async function () {
        var go = async function (net) { return BM.api('attPunch', Object.assign({ token: token() }, d, d.wifi ? { net: net } : {})); };
        var r = await go(!d.wifi ? '' : netOn ? await netToken() : 'skip');
        if (r.needNet) { netOn = true; r = await go(await netToken()); }
        return r;
      });
    };
    var blocked = function (t) {
      PICK.wifi = true; // 不自動取消，由本人自己取消
      return BM.notice('打卡失敗', (t.blocked === 'other' ? '不是公司網路。' : '查不到網路。') + '\n請取消勾選 WiFi 繼續。', { tone: 'warn' });
    };
    var t = await send(data);
    if (t.blocked) return blocked(t);
    if (t.stale) return stale(t);
    PICK = {};
    BM.toast((t.done.label || (t.done.kind === 'in' ? '上班' : '下班')) + '打卡成功 ' + t.done.time);
    if (after) after(t);
    if (t.done.kind === 'out' && !t.done.seg && t.settle) settle(after); // 打卡已經完成，假單在背景判定
  }
  // 背景判定當天審核中的假單（滿 9 小時就通過 HR 這關）；失敗就等下次打開出勤明細再判定
  var settling = false;
  async function settle(after) {
    if (settling) return;
    settling = true;
    try {
      var r = await BM.api('attSettle', { token: token() });
      if (r.passed) { await refreshAfter(); if (after) after(r.today); }
    } catch (e) { /* 下次再判定 */ } finally { settling = false; }
  }

  // ======================= 出勤明細 =======================
  function dayBadge(d, showReasons) {
    if (d.status === 'before') return '';
    var s = ST_LABEL[d.status] || ['', 'gray'];
    var label = d.status === 'off' ? (d.holiday || '休假日') : s[0];
    var rs = showReasons !== false && d.reasons && d.reasons.length && d.status !== 'ok' ? d.reasons : [];
    return '<span class="badge ' + s[1] + '">' + esc(label) + '</span>' + (rs.length ? '<span class="att-reason">' + esc(rs.join('、')) + '</span>' : '');
  }
  function tm(t) { return t || '—'; }
  // 狀態欄：審核中／異常（＋申請補登）／已審核（有核准的假）／已補登；正常、上班中、休假日不標（其他補登到「休假申請 → 補登打卡」）
  function stCell(d, mine) {
    if (d.status === 'before') return '';
    if (d.pendingFix || d.pendingLeave) return '<span class="badge warn">審核中</span>';
    if (d.status === 'abnormal') return (mine ? '<button class="btn small" data-fix="' + esc(JSON.stringify(fixPrefill(d))) + '">補登</button>' : '') + '<span class="badge bad">異常</span>';
    if (d.leaveDone) return '<span class="badge">已審核</span>';
    if (d.inFix || d.outFix) return '<span class="badge fix">已補登</span>';
    return '';
  }  function renderDetail(body) {
    if (!S.ym) S.ym = BM.today().slice(0, 7);
    var k = key('m_' + (S.who || 'me') + '_' + S.ym);
    var draw = function (m) {
      if (!alive() || S.tab !== 'detail' || k !== key('m_' + (S.who || 'me') + '_' + S.ym)) return; // 已經切到別的月份或別人

      var people = m.people || [];
      var mineView = !S.who || S.who === myId(people);
      var bar = '<div class="att-month-bar">' + (isPhone() ? '<input class="input mini att-ym" id="mYm" type="text" readonly aria-label="年月" style="width:118px;cursor:pointer" value="' + ymText(S.ym) + '">' : ymSelects('m', S.ym)) +
        (people.length ? '<select class="input mini att-who" id="mWho"><option value="all"' + (S.who === 'all' ? ' selected' : '') + '>全部</option>' +
          people.map(function (p) { return '<option value="' + esc(p.id) + '"' + ((S.who || myId(people)) === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' : '') +
        '<span class="grow"></span>' +
        (m.canExport || people.length ? '<button class="btn small" id="mXlsx">匯出</button>' : '') + '</div>';
      if (S.who === 'all') body.innerHTML = bar + allTable(m);
      else {
        var mine = !S.who || S.who === myId(people);
        if (mine && m.settle) settle(function () { if (alive() && S.tab === 'detail') renderDetail(body); });
        body.innerHTML = bar +
          (m.days.length ? '<div class="card att-days"><div class="att-day v2 att-hd"><div>日期</div><div>上班</div><div>下班</div><div class="ad-st">狀態</div></div>' + m.days.map(function (d) { return dayRow(d, m.detail, mine); }).join('') + '</div>' : '<div class="card empty">—</div>');
      }
      if ($('#mYm', body)) $('#mYm', body).onclick = function () { openYm(BM.today().slice(0, 7), function (ym) { S.ym = ym; renderDetail(body); }); };
      else bindYm('m', function (ym) { S.ym = ym; renderDetail(body); });
      if ($('#mWho')) $('#mWho').onchange = function () { S.who = this.value === myId(people) ? '' : this.value; renderDetail(body); };
      if ($('#mXlsx')) $('#mXlsx').onclick = function () { openExport(m); };
      $$('[data-fix]', body).forEach(function (b) {
        b.onclick = function () { openFix(JSON.parse(b.dataset.fix), null, function () { renderDetail(body); }); };
      });
      $$('[data-sort]', body).forEach(function (th) {
        th.onclick = function () {
          var kk = th.dataset.sort;
          S.sort = S.sort.key === kk ? { key: kk, dir: -S.sort.dir } : { key: kk, dir: kk === 'date' ? -1 : 1 };
          draw(m);
        };
      });
    };
    if (!BM.cached(k)) body.innerHTML = BM.skel();
    BM.swr(k, function () { return BM.api('attMonth', { token: token(), ym: S.ym, staffId: S.who }); }, draw);
  }
  function myId(people) { var m = people.filter(function (p) { return p.name.split(' ').pop() === S.me.name; })[0]; return m ? m.id : ''; }
  function sumCell(label, n, warn) { return '<div class="' + (warn ? 'warn' : '') + '"><b>' + n + '</b><span>' + label + '</span></div>'; }
  // 異常的那一天：「申請補登」自動帶入缺的部分
  function fixPrefill(d) {
    var p = { date: d.date, inTime: '', outTime: '', useIn: false, useOut: false };
    d.reasons.forEach(function (r) {
      if (r === '缺上班卡') p.useIn = true;
      else if (r === '缺下班卡') p.useOut = true;
      else if (r === '未滿 9 小時') { // 9:30 後才上班＝補上班卡；不然補下班卡，帶入滿 9 小時的時間
        if (d.inTime > '09:30') p.useIn = true; else { p.useOut = true; p.outTime = d.expectedOut; }
      }
      else {
        var g = r.match(/(\d{2}:\d{2})–(\d{2}:\d{2})/);
        if (!g) return;
        if (g[1] === '09:30' || (d.inTime && g[2] === d.inTime)) { p.useIn = true; p.inTime = g[1]; }
        else { p.useOut = true; p.outTime = g[2]; }
      }
    });
    return p;
  }
  function tw(t, w) { return tm(t) + (t ? wfIcon(w) : ''); }
  // 二階段的狀態欄：審核中／異常（＋補登）／已補登
  function st2Cell(d, mine) {
    var x = d.seg2;
    if (x.pendingFix) return '<span class="badge warn">審核中</span>';
    if (x.status === 'abnormal') return (mine ? '<button class="btn small" data-fix="' + esc(JSON.stringify({ date: d.date, seg: '2', segIn: x.inTime, inTime: '', outTime: '', useIn: !x.inTime, useOut: !x.outTime })) + '">補登</button>' : '') + '<span class="badge bad">異常</span>';
    return x.inFix || x.outFix ? '<span class="badge fix">已補登</span>' : '';
  }
  function dayRow(d, detail, mine) {
    var off = !d.workday ? ' off' : '', x = d.seg2;
    return '<div class="att-day v2' + off + (x ? ' s1' : '') + '">' +
      '<div class="ad-date">' + md(d.date) + '（' + wd(d.date) + '）</div>' +
      '<div class="ad-t">' + tw(d.inTime, d.inWifi) + '</div><div class="ad-t">' + tw(d.outTime, d.outWifi) + '</div>' +
      '<div class="ad-st">' + stCell(d, mine) + '</div></div>' +
      (x ? '<div class="att-day v2 s2' + off + '"><div class="ad-date">二階段</div>' +
        '<div class="ad-t">' + tw(x.inTime, x.inWifi) + '</div><div class="ad-t">' + tw(x.outTime, x.outWifi) + '</div>' +
        '<div class="ad-st">' + st2Cell(d, mine) + '</div></div>' : '');
  }
  function allTable(m) {
    var rows = m.rows.slice();
    var sk = S.sort.key, dir = S.sort.dir;
    var val = { date: function (r) { return r.date; }, name: function (r) { return r.staff; }, status: function (r) { return r.status === 'abnormal' || (r.seg2 && r.seg2.status === 'abnormal') ? 0 : r.status === 'ok' ? 2 : 1; } };
    rows.sort(function (a, b) {
      var x = val[sk](a), y = val[sk](b);
      var c = x < y ? -1 : x > y ? 1 : 0;
      return c * dir || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || a.staff.localeCompare(b.staff);
    });
    var th = function (k, label) {
      return '<th data-sort="' + k + '" class="sortable' + (sk === k ? ' on' : '') + '">' + label + '<span class="ar">' + (sk === k ? (dir > 0 ? '▲' : '▼') : '⇅') + '</span></th>';
    };
    return '<div class="card" style="padding:0;overflow:auto"><table class="grid att-all"><thead><tr>' + th('date', '日期') + th('name', '姓名') +
      '<th>上班</th><th>下班</th>' + th('status', '狀態') + '</tr></thead><tbody>' +
      (rows.length ? rows.map(function (r) {
        return '<tr><td>' + md(r.date) + '（' + wd(r.date) + '）</td><td>' + esc(r.staff) + '</td><td>' + tw(r.inTime, r.inWifi) + '</td><td>' + tw(r.outTime, r.outWifi) + '</td>' +
          '<td class="ad-st">' + stCell(r, false) + '</td></tr>' +
          (r.seg2 ? '<tr class="s2"><td>二階段</td><td>' + esc(r.staff) + '</td><td>' + tw(r.seg2.inTime, r.seg2.inWifi) + '</td><td>' + tw(r.seg2.outTime, r.seg2.outWifi) + '</td><td class="ad-st">' + st2Cell(r, false) + '</td></tr>' : '');
      }).join('') : '<tr><td colspan="5" class="muted">—</td></tr>') + '</tbody></table></div>';
  }
  // 匯出 Excel 的備註：只寫「審核中」和國定假日／停班的名稱（週末、正常、異常都不寫）
  function noteText(d) {
    return [d.pendingFix || d.pendingLeave ? '審核中' : '', !d.workday && d.holiday ? d.holiday : ''].filter(Boolean).join('、');
  }
  // 出勤明細的年月：點了從下方跳出滑動選單（和時間欄位同一種），年、月一起選；月份只到這個月
  // 手指操作用滑動選單、滑鼠用下拉選單：用外框共用的 BM.useWheel()（還沒上線時用同一個判斷 pointer: coarse）
  function isPhone() { return BM.useWheel ? BM.useWheel() : window.matchMedia('(pointer: coarse)').matches; }
  function ymText(ym) { return ym.slice(0, 4) + ' 年 ' + Number(ym.slice(5, 7)) + ' 月'; }
  function openYm(ym, cb) {
    if (document.querySelector('.tp-wrap')) return;
    var H = 52, now = BM.today().slice(0, 7), y0 = Number(now.slice(0, 4));
    var lists = { y: [y0 - 2, y0 - 1, y0], m: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };
    var val = { y: Number(ym.slice(0, 4)), m: Number(ym.slice(5, 7)) };
    var wrap = document.createElement('div');
    wrap.className = 'tp-wrap';
    wrap.innerHTML = '<div class="tp-sheet" role="dialog" aria-modal="true"><div class="tp-head"><b>年月</b><button type="button" class="btn small" data-ok>確定</button></div>' +
      '<div class="tp-body" style="gap:10px"><div class="tp-line"></div><div class="tp-col" data-c="y" style="width:120px"></div><span class="tp-colon" style="font-size:20px;margin-right:18px">年</span>' +
      '<div class="tp-col" data-c="m"></div><span class="tp-colon" style="font-size:20px">月</span></div></div>';
    document.body.appendChild(wrap);
    var sheet = wrap.firstChild, cols = {};
    var close = function () { wrap.remove(); };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    ['y', 'm'].forEach(function (c) {
      var col = $('[data-c="' + c + '"]', sheet);
      col.innerHTML = '<div class="tp-list">' + lists[c].map(function (n) { return '<div class="tp-it" data-n="' + n + '">' + n + '</div>'; }).join('') + '</div>';
      var list = col.firstChild, t = 0, user = false;
      ['touchstart', 'pointerdown', 'wheel', 'keydown'].forEach(function (ev) { list.addEventListener(ev, function () { user = true; }, { passive: true }); });
      var pick = function () { return lists[c][Math.max(0, Math.min(lists[c].length - 1, Math.round(list.scrollTop / H)))]; };
      var mark = function () { $$('.tp-it', list).forEach(function (x) { x.classList.toggle('on', +x.dataset.n === val[c]); }); };
      var go = function (smooth) { list.scrollTo({ top: Math.max(0, lists[c].indexOf(val[c])) * H, behavior: smooth ? 'smooth' : 'auto' }); mark(); };
      list.addEventListener('scroll', function () { clearTimeout(t); t = setTimeout(function () { val[c] = pick(); mark(); }, 90); });
      list.addEventListener('click', function (e) { var it = e.target.closest('.tp-it'); if (it) { val[c] = +it.dataset.n; go(true); } });
      cols[c] = { sync: function () { if (user) val[c] = pick(); } };
      go(false); setTimeout(function () { go(false); }, 0);
    });
    $('[data-ok]', sheet).onclick = function () {
      cols.y.sync(); cols.m.sync();
      var v = val.y + '-' + ('0' + val.m).slice(-2);
      close();
      cb(v > now ? now : v);
    };
  }
  // 年、月分開的下拉選單（匯出 Excel 用；月份只到這個月）
  function ymSelects(p, ym, allYear) {
    var now = BM.today().slice(0, 7), y0 = Number(now.slice(0, 4)), y = ym.slice(0, 4), mo = ym.slice(5, 7);
    var years = [y0, y0 - 1, y0 - 2];
    var maxM = y === now.slice(0, 4) ? Number(now.slice(5, 7)) : 12;
    var months = [];
    for (var i = maxM; i >= 1; i--) months.push(('0' + i).slice(-2));
    return '<select class="input mini" id="' + p + 'Y">' + years.map(function (v) { return '<option value="' + v + '"' + (String(v) === y ? ' selected' : '') + '>' + v + ' 年</option>'; }).join('') + '</select>' +
      '<select class="input mini" id="' + p + 'M">' + (allYear ? '<option value="all"' + (mo === 'al' ? ' selected' : '') + '>全年</option>' : '') +
      months.map(function (v) { return '<option value="' + v + '"' + (v === mo ? ' selected' : '') + '>' + Number(v) + ' 月</option>'; }).join('') + '</select>';
  }
  function bindYm(p, cb, root) {
    var ys = $('#' + p + 'Y', root), ms = $('#' + p + 'M', root);
    var fire = function (changedYear) {
      var y = ys.value, now = BM.today().slice(0, 7), m = ms.value;
      if (m !== 'all' && y === now.slice(0, 4) && y + '-' + m > now) m = now.slice(5, 7);
      cb(m === 'all' ? y + '-all' : y + '-' + m, changedYear);
    };
    ys.onchange = function () { fire(true); };
    ms.onchange = function () { fire(false); };
  }
  // 匯出 Excel：先選年、月（可選全年）和人員
  function openExport(m) {
    var people = m.people || [];
    var canAll = !!people.length;
    var ym = S.ym, who = canAll && S.who === 'all' ? 'all' : (S.who || 'me');
    var draw = function () {
      $('#xYm', mm.el).innerHTML = ymSelects('x', ym, true);
      bindYm('x', function (v) { ym = v; draw(); }, mm.el);
    };
    var mm = BM.modal('<h2>匯出 Excel</h2><div class="bar-row" id="xYm"></div>' +
      (canAll ? '<label class="f" for="xWho">人員</label><select class="input" id="xWho"><option value="all">全部</option>' +
        people.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === (S.who || myId(people)) ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' : '') +
      '<div class="btn-row"><button class="btn block" id="xGo">匯出</button></div>');
    if (canAll && who === 'all') $('#xWho', mm.el).value = 'all';
    draw();
    $('#xGo', mm.el).onclick = async function () {
      var sel = canAll ? $('#xWho', mm.el).value : '';
      var staffId = sel === 'all' ? 'all' : (sel && sel !== myId(people) ? sel : '');
      var y = ym.slice(0, 4), now = BM.today().slice(0, 7);
      var months = [];
      if (ym.slice(5) === 'all') { for (var i = 1; i <= 12; i++) { var k = y + '-' + ('0' + i).slice(-2); if (k <= now) months.push(k); } }
      else months.push(ym);
      var head = ['姓名', '日期', '星期', '上班', '下班', 'WiFi', '備註'], list = [], name = '';
      for (var j = 0; j < months.length; j++) {
        var r = await api('attMonth', { ym: months[j], staffId: staffId });
        if (staffId === 'all') list = list.concat(r.rows);
        else { name = r.staff; list = list.concat(r.days.slice().reverse().map(function (d) { return Object.assign({ staff: r.staff }, d); })); }
      }
      // 依姓名、日期排序
      list.sort(function (a, b) { return a.staff.localeCompare(b.staff) || a.date.localeCompare(b.date); });
      var rows = [], own = '（自己勾）'; // WiFi 欄：哪一張卡是 WiFi 打的；沒檢查過的加註「自己勾」
      var wf = function (d) {
        var a = d.inWifi, b = d.outWifi, tag = function (w) { return w === 'OK' ? '' : own; };
        return a && b ? (a === b ? '上、下班' + tag(a) : '上班' + tag(a) + '、下班' + tag(b)) : a ? '上班' + tag(a) : b ? '下班' + tag(b) : '';
      };
      list.forEach(function (x) {
        rows.push([x.staff, x.date, wd(x.date), x.inTime + (x.inFix ? '（補登）' : ''), (x.next ? '翌日 ' : '') + x.outTime + (x.outFix ? '（補登）' : ''), wf(x), noteText(x)]);
        var y = x.seg2;
        if (y) rows.push([x.staff, x.date, wd(x.date), y.inTime + (y.inFix ? '（補登）' : ''), (y.next ? '翌日 ' : '') + y.outTime + (y.outFix ? '（補登）' : ''), wf(y), '二階段' + (y.pendingFix ? '、審核中' : '')]);
      });
      var label = ym.slice(5) === 'all' ? y : ym;
      BM.xlsx('出勤明細_' + label + (staffId === 'all' ? '_全部' : '_' + String(name).split(' ').pop()) + '.xlsx', [{ name: label, rows: [head].concat(rows) }]);
      mm.close();
    };
  }

  // ======================= 補登（從出勤明細的異常那一天） =======================
  function fixParts(x) {
    var o = { date: x.date, inTime: x.inTime || (x.kind === 'in' ? x.time : ''), outTime: x.outTime || (x.kind === 'out' ? x.time : ''), reason: x.reason || '', seg: x.seg || '' };
    o.useIn = !!o.inTime; o.useOut = !!o.outTime; return o;
  }
  // 補登欄位（上班／下班勾選＋時間、原因）；withDate：休假申請頁的「補登打卡」要自己選日期
  function segPick(two) {
    return '<label class="f">時段</label><div class="att-seg"><button type="button" data-two="" class="' + (two ? '' : 'on') + '">一階段</button><button type="button" data-two="2" class="' + (two ? 'on' : '') + '">二階段</button></div>';
  }
  function bindSeg(el, cb) {
    $$('[data-two]', el).forEach(function (b) {
      b.onclick = function () { $$('[data-two]', el).forEach(function (x) { x.classList.toggle('on', x === b); }); cb(b.dataset.two); };
    });
  }
  function fixFields(d, withDate) {
    return (withDate ? segPick(d.seg === '2') : '') + (withDate ? '<label class="f" for="fxDate">日期</label><input class="input" type="date" id="fxDate" max="' + BM.today() + '" value="' + esc(d.date || '') + '">' : '') +
      punchRow('In', '上班', d.useIn, d.inTime) + punchRow('Out', '下班', d.useOut, d.outTime) +
      reasonPick(d.reason) +
      '<div class="btn-row"><button class="btn block" id="fxOk">送出</button></div>';
  }
  // 補登原因：「忘卡」「其他」二選一，預設忘卡；勾其他才出現填寫欄（必填）
  var FORGOT = '忘卡';
  function reasonPick(reason) {
    var other = !!reason && reason !== FORGOT;
    var chip = function (k, label, on) { return '<label class="chk' + (on ? ' on' : '') + '"><input type="checkbox" data-why="' + k + '"' + (on ? ' checked' : '') + '>' + label + '</label>'; };
    return '<label class="f">原因</label><div style="display:flex;gap:10px;flex-wrap:wrap">' + chip('forgot', FORGOT, !other) + chip('other', '其他', other) + '</div>' +
      '<input class="input" id="fxReason" maxlength="200" placeholder="填寫原因" style="margin-top:8px" value="' + esc(other ? reason : '') + '"' + (other ? '' : ' hidden') + '>';
  }
  function bindFix(el, d, edit, done) {
    var seg = d.seg === '2' ? '2' : '';
    // 下班比上班早（或只補下班、填清晨）＝翌日；一階段只到清晨 5:00 前
    var next = function () {
      var a = $('#fxUseIn', el).checked ? $('#fxTimeIn', el).value : d.segIn || '', b = $('#fxUseOut', el).checked ? $('#fxTimeOut', el).value : '';
      $('#fxNext', el).hidden = !(b && (seg ? (a ? b < a : b <= ATT.RULE.segEnd) : b < ATT.RULE.segEnd && (!a || b < a)));
    };
    bindSeg(el, function (v) { seg = v; next(); });
    ['In', 'Out'].forEach(function (k) {
      var c = $('#fxUse' + k, el), t = $('#fxTime' + k, el);
      c.onchange = function () { c.parentElement.classList.toggle('on', c.checked); t.disabled = !c.checked; next(); };
      t.addEventListener('change', next);
    });
    next();
    var why = $$('[data-why]', el);
    why.forEach(function (c) {
      c.onchange = function () {
        why.forEach(function (x) { x.checked = x === c; x.parentElement.classList.toggle('on', x === c); });
        var other = c.dataset.why === 'other';
        $('#fxReason', el).hidden = !other;
        if (other) $('#fxReason', el).focus();
      };
    });
    $('#fxOk', el).onclick = async function () {
      var date = $('#fxDate', el) ? $('#fxDate', el).value : d.date;
      if (!date) return BM.toast('請選擇日期', true);
      var data = { date: date, inTime: $('#fxUseIn', el).checked ? $('#fxTimeIn', el).value : '', outTime: $('#fxUseOut', el).checked ? $('#fxTimeOut', el).value : '', reason: $('[data-why="other"]', el).checked ? $('#fxReason', el).value.trim() : FORGOT, seg: seg };
      if (!data.inTime && !data.outTime) return BM.toast('請勾選上班或下班並填寫時間', true);
      if (!data.reason) return BM.toast('請填寫原因', true);
      var res = await api('attSaveFix', { id: edit ? edit.id : '', data: data });
      BM.toast(res.status === 'approved' ? '已送出並生效' : '已送出');
      refreshAfter(date.slice(0, 7));
      done(res);
    };
  }
  // 出勤明細異常那天的「申請補登」、或修改補登單：跳出視窗
  function openFix(d, edit, after) {
    var m = BM.modal('<h2>申請補登・' + md(d.date) + '（' + wd(d.date) + '）' + (d.seg === '2' ? ' 二階段' : '') + '</h2>' + fixFields(d, false));
    bindFix(m.el, d, edit, function (res) { m.close(); if (after) after(res); });
  }
  // 休假申請 → 補登打卡
  function fixForm(el) {
    var d = { date: '', useIn: false, useOut: false, inTime: '', outTime: '', reason: '' };
    el.innerHTML = fixFields(d, true);
    bindFix(el, d, null, function () { if (alive() && S.tab === 'apply') renderApply($('#attBody')); });
  }  function reqRow(r) {
    return '<a href="#" class="req-row" data-req="' + esc(r.id) + '"><div class="rh"><b>' + esc(r.head || (r.title + '・' + r.summary)) + '</b>' + statusChip(r) + '</div></a>';
  }
  function bindReqRows(box, list, onDone) {
    $$('[data-req]', box).forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); openReq(list.filter(function (r) { return r.id === a.dataset.req; })[0], onDone); };
    });
  }
  // ======================= 申請（補登打卡／請假／加班） =======================
  function statusChip(r) {
    if (r.auto && r.status === 'approved') return '<span class="badge">自動通過</span>';
    var s = STATUS[r.status] || [r.status, 'gray'];
    var txt = r.status === 'pending' ? (r.mode === 'cancel' ? '取消審核中' : r.mode === 'edit' ? '修改審核中' : '審核中') : s[0];
    return '<span class="badge ' + (r.status === 'pending' ? 'warn' : s[1]) + '">' + txt + '</span>';
  }
  function renderApply(body) {
    var types = [['leave', '請假'], ['ot', '加班'], ['fix', '補登打卡']];
    body.innerHTML = BM.tabs(types, S.applyType, 'type') + '<div class="bk-panel att-form"><div id="attForm"></div></div>' +
      '<div class="section-title">' + ({ fix: '補登紀錄', leave: '請假紀錄', ot: '加班紀錄' }[S.applyType]) + '</div><div id="attMine">' + BM.skel() + '</div>';
    $$('[data-type]', body).forEach(function (b) {
      b.onclick = function () { S.applyType = b.dataset.type; S.edit = null; S.prefill = null; renderApply(body); };
    });
    var f = $('#attForm', body);
    if (S.applyType === 'leave') leaveForm(f);
    if (S.applyType === 'ot') otForm(f);
    if (S.applyType === 'fix') fixForm(f);
    loadMine();
  }
  function afterSave(res) {
    BM.toast(res.status === 'approved' ? '已送出並生效' : '已送出');
    S.edit = null; S.prefill = null;
    var mine = BM.cached(key('reqs')); // 先把這一張放進暫存，清單和加班預設時間馬上是新的
    if (mine && res.id) BM.cache(key('reqs'), [res].concat(mine.filter(function (x) { return x.id !== res.id; })));
    refreshAfter(S.ym);
    renderApply($('#attBody'));
  }
  function editNote() { return S.edit ? '<div class="att-editing">修改：' + esc(S.edit.summary) + ' <button type="button" class="link-btn" id="edCancel">放棄</button></div>' : ''; }
  function bindEditCancel(el) { if ($('#edCancel', el)) $('#edCancel', el).onclick = function () { S.edit = null; renderApply($('#attBody')); }; }

  function punchRow(k, label, on, time) {
    return '<div class="att-prow"><label class="chk' + (on ? ' on' : '') + '"><input type="checkbox" id="fxUse' + k + '"' + (on ? ' checked' : '') + '>' + label + '</label>' +
      BM.timeInput('id="fxTime' + k + '" aria-label="' + (k === 'In' ? '上班' : '下班') + '"' + (on ? '' : ' disabled'), time) + (k === 'Out' ? '<span class="att-next" id="fxNext" hidden>翌日</span>' : '') + '</div>';
  }

  // 請假：時間用 30 分鐘一格的選單；選了假別就顯示剩餘
  function leaveTime(id, v) { return BM.timeInput('id="' + id + '" aria-label="' + (id === 'lvFromT' ? '開始' : '結束') + '"', v || '09:00', { step: 30, min: '09:00', max: '18:00' }); }
  async function leaveForm(el) {
    el.innerHTML = BM.skel();
    var b = BM.cached(key('bal'));
    if (S.balP) { try { b = await S.balP; } catch (e) { } S.balP = null; } // 剛送出假單：等新的剩餘時數
    if (!b) { b = await api('attBalances', {}, { silent: true, report: true }); BM.cache(key('bal'), b); }
    if (!alive()) return;
    var d = S.edit ? (S.edit.pendingData || S.edit.data) : { leaveType: '', fromDate: BM.today(), toDate: BM.today(), fromTime: '09:00', toTime: '18:00' };
    var bal = {};
    b.balances.forEach(function (x) { bal[x.key] = x; });
    var files = (d.files || []).slice();
    var types = b.types.types.filter(function (t) { return bal[t.key]; });
    el.innerHTML = editNote() +
      '<div class="row2"><div><label class="f" for="lvType">假別</label><select class="input" id="lvType"><option value="">請選擇</option>' + types.map(function (t) {
        return '<option value="' + t.key + '"' + (t.key === d.leaveType ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div id="lvBalWrap"><label class="f">剩餘</label><div class="att-bal" id="lvBal"></div></div></div>' +
      '<div class="row2" id="lvEvWrap" hidden><div><label class="f" for="lvEv" id="lvEvLbl">日期</label><input class="input" type="date" id="lvEv" value="' + esc(d.eventDate || '') + '"></div>' +
      '<div id="lvRelWrap" hidden><label class="f" for="lvRel">親屬</label><select class="input" id="lvRel"><option value="">請選擇</option>' + b.types.funeral.map(function (f) {
        return '<option value="' + f.key + '"' + (f.key === d.relation ? ' selected' : '') + '>' + esc(f.name) + '（' + f.days + ' 天）</option>';
      }).join('') + '</select></div></div>' +
      '<div class="lv-when"><div><label class="f" for="lvFromD">開始</label><div class="att-dt"><input class="input" type="date" id="lvFromD" value="' + esc(d.fromDate) + '">' + leaveTime('lvFromT', d.fromTime) + '</div></div>' +
      '<div><label class="f" for="lvToD">結束</label><div class="att-dt"><input class="input" type="date" id="lvToD" value="' + esc(d.toDate) + '">' + leaveTime('lvToT', d.toTime) + '</div></div></div>' +
      '<label class="f">共</label><div class="att-total" id="lvTotal"></div>' +
      '<label class="f" for="lvReason">原因</label><input class="input" id="lvReason" maxlength="200" value="' + esc(d.reason || '') + '">' +
      '<label class="f">附件</label><div class="att-files" id="lvFiles"></div>' +
      '<div class="btn-row sub-row"><button class="btn" id="lvOk">送出</button></div>';
    bindEditCancel(el);
    var drawFiles = function () {
      $('#lvFiles', el).innerHTML = files.map(BM.fileChip).join('') + (files.length < 5 ? '<label class="file-add">＋ 上傳檔案或照片<input type="file" id="lvPick" accept="' + BM.FILE_ACCEPT + '" multiple hidden></label>' : '');
      BM.bindChips($('#lvFiles', el), files);
      $$('[data-rm]', el).forEach(function (x) { x.onclick = function () { files.splice(+x.dataset.rm, 1); drawFiles(); }; });
      var pick = $('#lvPick', el);
      if (pick) pick.onchange = async function () {
        var list = Array.prototype.slice.call(pick.files, 0, 5 - files.length);
        for (var i = 0; i < list.length; i++) files.push(BM.keepLocal(await uploadFile(list[i]), list[i]));
        drawFiles();
      };
    };
    drawFiles();
    var upd = function () {
      var t = $('#lvType', el).value, x = bal[t];
      var tt = types.filter(function (y) { return y.key === t; })[0] || {};
      $('#lvEvWrap', el).hidden = !tt.event;
      $('#lvRelWrap', el).hidden = !tt.relation;
      $('#lvEvLbl', el).textContent = tt.event || '日期';
      $('#lvBalWrap', el).style.visibility = t ? '' : 'hidden';
      var rem = x ? x.remaining : null, period = x ? x.period : '';
      if (tt.relation) { var rel = b.types.funeral.filter(function (f) { return f.key === $('#lvRel', el).value; })[0]; rem = rel ? rel.days * 480 : null; }
      if (tt.event) {
        var w = ATT.eventWindow(t, $('#lvEv', el).value);
        period = w ? w.to.replace(/-/g, '/') + ' 前' : '';
      }
      $('#lvBal', el).innerHTML = rem !== null && rem !== undefined ? '<b>' + esc(ATT.fmtDays(rem)) + '</b>' + (period ? '<span>' + esc(period) + '</span>' : '') : '<span class="muted">—</span>';
      var fd = $('#lvFromD', el).value, td = $('#lvToD', el).value;
      if (td < fd) { $('#lvToD', el).value = fd; td = fd; }
      var mins = fd && td ? ATT.leaveMinutes(fd, $('#lvFromT', el).value, td, $('#lvToT', el).value, function (dd) { var w = ATT.weekday(dd); return w !== 0 && w !== 6; }) : 0;
      $('#lvTotal', el).textContent = ATT.fmtDays(mins);
    };
    ['lvType', 'lvEv', 'lvRel', 'lvFromD', 'lvFromT', 'lvToD', 'lvToT'].forEach(function (id) { $('#' + id, el).onchange = upd; });
    upd();
    $('#lvOk', el).onclick = async function () {
      if (!$('#lvType', el).value) return BM.toast('請選擇假別', true);
      var data = { leaveType: $('#lvType', el).value, relation: $('#lvRel', el).value, eventDate: $('#lvEv', el).value, fromDate: $('#lvFromD', el).value, fromTime: $('#lvFromT', el).value,
        toDate: $('#lvToD', el).value, toTime: $('#lvToT', el).value, reason: $('#lvReason', el).value.trim(), files: files };
      afterSave(await api('attSaveLeave', { id: S.edit ? S.edit.id : '', data: data }));
    };
  }
  // 上傳一個附件（照片或 PDF）
  function uploadFile(file) {
    return new Promise(function (resolve, reject) {
      if (file.size > 8 * 1024 * 1024) { BM.toast('檔案太大（上限 8 MB）', true); return reject(new Error('too big')); }
      var r = new FileReader();
      r.onload = function () {
        var b64 = String(r.result).split(',')[1];
        api('attUpload', { name: file.name, mimeType: BM.mimeOf(file), base64: b64 }).then(resolve, reject);
      };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  // 加班預設的時間：上班滿 9 小時之後（休假日、二階段從上班卡）到下班卡，扣掉已經申請過的（審核中也算）；沒有剩就回傳 null
  function otLeft(date, seg, day, reqs, skipId) {
    var p = seg ? (day && day.seg2) || {} : day || {};
    if (!p.inTime || !p.outTime) return null;
    var live = reqs.filter(function (r) { return r.id !== skipId && (r.status === 'approved' || r.status === 'pending'); });
    var of = function (type) { return live.filter(function (r) { return r.type === type; }).map(function (r) { return r.pendingData || r.data; }); };
    var from = ATT.toMin(p.inTime), to = ATT.toMin(p.outTime) + (p.next ? 1440 : 0);
    if (!seg && day.workday) {
      // 當天有請假：照系統算好的應下班時間
      var lv = of('leave').some(function (x) { return x.fromDate <= date && x.toDate >= date; });
      from = Math.max(ATT.toMin(day.expectedOut) + (day.expNext ? 1440 : 0), lv ? 0 : from + ATT.RULE.workSpan);
    }
    // 前一天、隔天的單也要扣（加班可能跨日）
    var near = {}; near[date] = 0; near[ATT.addDays(date, 1)] = 1440; near[ATT.addDays(date, -1)] = -1440;
    of('ot').filter(function (x) { return near[x.date] !== undefined; }).map(function (x) {
      return [ATT.toMin(x.from) + (x.fromNext ? 1440 : 0) + near[x.date], ATT.toMin(x.to) + (x.toNext ? 1440 : 0) + near[x.date]];
    }).sort(function (a, b) { return a[0] - b[0]; }).forEach(function (x) {
      if (x[1] <= from || x[0] >= to) return;
      if (x[0] <= from) from = x[1]; else to = x[0];
    });
    return from < to ? [ATT.fmtMin(from % 1440), ATT.fmtMin(to % 1440)] : null;
  }
  // 加班：選日期後帶出當天打卡和預設時間
  function otForm(el) {
    var d = S.edit ? (S.edit.pendingData || S.edit.data) : { date: BM.today(), comp: true };
    var seg = d.seg === '2' ? '2' : '';
    el.innerHTML = editNote() + segPick(seg) +
      '<div class="row2"><div><label class="f" for="otDate">日期</label><input class="input" id="otDate" type="date" max="' + BM.today() + '" value="' + esc(d.date) + '"></div>' +
      '<div><label class="f">當天打卡</label><div class="input att-ro" id="otPunch">—</div></div></div>' +
      '<div class="row2"><div><label class="f" for="otFrom">開始<span id="otFromN" hidden>（翌日）</span></label>' + BM.timeInput('id="otFrom"', d.from) + '</div>' +
      '<div><label class="f" for="otTo">結束<span id="otToN" hidden>（翌日）</span></label>' + BM.timeInput('id="otTo"', d.to) + '</div></div>' +
      '<div class="row2"><div><label class="f">共</label><div class="att-total" id="otTotal">—</div></div>' +
      '<div><label class="f">換成</label><div class="att-seg"><button type="button" data-comp="1" class="' + (d.comp ? 'on' : '') + '">補休</button><button type="button" data-comp="0" class="' + (d.comp ? '' : 'on') + '">加班費</button></div></div></div>' +
      '<div class="btn-row sub-row"><button class="btn" id="otOk">送出</button></div>';
    bindEditCancel(el);
    var comp = !!d.comp;
    $$('[data-comp]', el).forEach(function (b) {
      b.onclick = function () { comp = b.dataset.comp === '1'; $$('[data-comp]', el).forEach(function (x) { x.classList.toggle('on', x === b); }); };
    });
    var day = null, auto = null, seen = {}; // auto：上次自動帶入的時間（自己改過就不再動）
    var fillTime = function () {
      var t = otLeft($('#otDate', el).value, seg, day, BM.cached(key('reqs')) || [], S.edit ? S.edit.id : '') || ['', ''];
      $('#otFrom', el).value = t[0]; $('#otTo', el).value = t[1];
      auto = t.join();
    };
    var calc = function () {
      var a = ATT.toMin($('#otFrom', el).value), b2 = ATT.toMin($('#otTo', el).value);
      // 比上班卡早的時間＝翌日；一階段要過午夜才下班、而且在清晨 5:00 以前
      var s2 = seg ? day && day.seg2 : day && day.next ? day : null, base = s2 ? ATT.toMin(s2.inTime) : null;
      var isN = function (v) { return base !== null && v !== null && v < base && (!!seg || v <= ATT.toMin(ATT.RULE.segEnd)); };
      var na = isN(a), nb = isN(b2);
      if (na) a += 1440;
      if (nb) b2 += 1440;
      $('#otFromN', el).hidden = !na; $('#otToN', el).hidden = !nb;
      var mins = a !== null && b2 !== null && b2 > a ? b2 - a : 0;
      if (day && !day.workday && mins) mins -= Math.max(0, Math.min(b2, 810) - Math.max(a, 750));
      $('#otTotal', el).textContent = mins ? ATT.fmtDur(mins) : '—';
    };
    var loadDay = async function (fill) {
      var date = $('#otDate', el).value;
      if (!date) return;
      var ym = date.slice(0, 7), k = key('m_me_' + ym);
      var get = function () { return BM.api('attMonth', { token: token(), ym: ym, staffId: '' }); };
      var m = BM.cached(k), old = !!m, mine = BM.cached(key('reqs')) ? null : api('attMyReqs', {}, { silent: true });
      if (!m) { m = await BM.run(get, { silent: true }); BM.cache(k, m); }
      if (mine) BM.cache(key('reqs'), await mine);
      if (!el.isConnected || $('#otDate', el).value !== date) return; // 等資料時又換了日期
      // 先用暫存的打卡，背景抓一次最新的（剛打完下班卡就來申請）
      if (old && !seen[ym]) BM.refresh(k, get).then(function () { if (el.isConnected && $('#otDate', el).value.slice(0, 7) === ym) loadDay(false).then(S.otSync); }, function () { });
      seen[ym] = true;
      day = m.days.filter(function (x) { return x.date === date; })[0] || null;
      var p = seg ? (day && day.seg2) || {} : day || {};
      $('#otPunch', el).textContent = p.inTime || p.outTime ? (p.inTime || '—') + ' → ' + (p.next ? '翌日 ' : '') + (p.outTime || '—') : '—';
      if (fill) fillTime();
      calc();
    };
    // 申請紀錄或打卡更新了：還是自動帶入的時間就重算
    S.otSync = function () {
      if (!el.isConnected || !day || auto === null || [$('#otFrom', el).value, $('#otTo', el).value].join() !== auto) return;
      fillTime(); calc();
    };
    bindSeg(el, function (v) { seg = v; loadDay(true); });
    $('#otDate', el).onchange = function () { loadDay(true); };
    $('#otFrom', el).onchange = calc; $('#otTo', el).onchange = calc;
    loadDay(!S.edit);
    $('#otOk', el).onclick = async function () {
      var data = { date: $('#otDate', el).value, from: $('#otFrom', el).value, to: $('#otTo', el).value, comp: comp, seg: seg };
      afterSave(await api('attSaveOt', { id: S.edit ? S.edit.id : '', data: data }));
    };
  }

  function drawMine(list) {
    var box = $('#attMine');
    if (!box) return;
    if (S.applyType === 'ot' && S.otSync) S.otSync();
    var mine = list.filter(function (r) { return r.type === S.applyType; }).slice(0, 50);
    box.innerHTML = mine.length ? '<div class="card">' + mine.map(reqRow).join('') + '</div>' : '<div class="card empty">—</div>';
    bindReqRows(box, mine);
  }
  function loadMine() {
    BM.swr(key('reqs'), function () { return BM.api('attMyReqs', { token: token() }); }, drawMine);
  }
  // 簽核／退件時寫的備註（流程圖下面）
  function notesHtml(r) {
    var n = (r.history || []).filter(function (h) { return (h.act === 'approve' || h.act === 'reject' || (h.act === 'skip' && /自動通過：/.test(h.note || ''))) && /[：:]/.test(h.note || ''); });
    return n.length ? '<div class="att-hist">' + n.map(function (h) {
      return '<div><span class="muted">' + esc(String(h.t).slice(5, 10).replace('-', '/')) + '</span> ' + esc(h.by) + '：' + esc(String(h.note).replace(/^[^：:]*[：:]/, '')) + '</div>';
    }).join('') + '</div>' : '';
  }
  function historyHtml(r) {
    return '<div class="att-hist">' + (r.history || []).map(function (h) {
      return '<div><span class="muted">' + esc(String(h.t).slice(5, 16).replace('T', ' ').replace('-', '/')) + '</span> ' + esc(h.by) + ' ' +
        esc(ACT[h.act] || h.act) + (h.note ? '：' + esc(h.note) : '') + '</div>';
    }).join('') + '</div>';
  }
  // 申請單內容：自己的可以修改、取消；審核人可以核准、退件
  function openReq(r, onDone) {
    if (!r) return;
    var canEdit = r.mine && r.status !== 'cancelled' && r.mode !== 'cancel';
    var canCancel = r.mine && ['pending', 'approved', 'rejected'].indexOf(r.status) >= 0 && r.mode !== 'cancel';
    var m = BM.modal('<h2>' + esc((r.mine ? '' : r.staff + '・') + r.title) + ' ' + statusChip(r) + '</h2>' +
      '<div class="att-req-main">' + esc(r.summary) + '</div>' +
      ((r.pendingData || r.data || {}).reason ? '<div class="small muted">' + esc((r.pendingData || r.data).reason) + '</div>' : '') +
      (((r.pendingData || r.data || {}).files || []).length ? '<label class="f">附件</label><div class="att-thumbs" id="rqFiles">' + (r.pendingData || r.data).files.map(function (f) { return BM.fileThumb(f, 'data-fid="' + esc(f.id) + '"'); }).join('') + '</div>' : '') +
      (r.auto ? '' : BM.steps(r.steps)) + notesHtml(r) +
      (r.canDecide ? '<label class="f" for="rqNote">備註</label><input class="input" id="rqNote" maxlength="200" value="' + esc(r.hint || '') + '">' +
        '<div class="btn-row"><button class="btn danger" id="rqNo">退件</button><button class="btn" id="rqOk">核准</button></div>' :
        (canEdit || canCancel ? '<div class="btn-row">' + (canCancel ? '<button class="btn ghost" id="rqCancel">' + (r.mode === 'edit' ? '撤回修改' : '取消申請') + '</button>' : '') +
          (canEdit ? '<button class="btn" id="rqEdit">修改</button>' : '') + '</div>' : '')));
    var el = m.el;
    // 附件：從後端讀取（不公開）；照片顯示縮圖；點了照片預覽，其他檔案用 App 開啟或下載
    var rqFiles = (r.pendingData || r.data || {}).files || [];
    $$('[data-fid]', el).forEach(function (bt) {
      // 同一個檔案只抓一次（記憶體快取，縮圖和點開共用）
      var fk = 'attFile|' + r.id + '|' + bt.dataset.fid;
      var load = function () { return BM.api('attFile', { token: token(), id: r.id, fileId: bt.dataset.fid }); };
      var f = rqFiles.filter(function (x) { return x.id === bt.dataset.fid; })[0] || {};
      if (bt.classList.contains('img')) BM.fileSrc(fk, load).then(function (u) { bt.style.backgroundImage = 'url("' + u + '")'; }).catch(function () { });
      bt.onclick = function () { BM.openFile(f, load, fk).catch(function (e) { BM.toast(e.message, true); }); };
    });
    if ($('#rqEdit', el)) $('#rqEdit', el).onclick = function () {
      m.close();
      if (r.type === 'fix') return openFix(fixParts(r.pendingData || r.data), r, function () { if (onDone) onDone(); else if (alive() && S.tab === 'apply') renderApply($('#attBody')); else if (alive() && S.tab === 'detail') renderDetail($('#attBody')); });
      S.edit = r; S.applyType = r.type; S.prefill = null;
      if (S.tab === 'apply' && alive()) renderApply($('#attBody')); else BM.go('attendance/apply');
    };
    // 核准、退件、取消：先在清單上生效、關掉視窗，背景送出；失敗就還原並提示
    var rerender = function (phase) {
      if (onDone) return onDone(r.id, phase);
      if (S.tab !== 'apply' || !alive()) return;
      var d = function () { drawMine(BM.cached(key('reqs')) || []); };
      if (phase === 'done') BM.quietApply(d, 'attMine'); else d();
    };
    var act = function (what, ok, patch, send) {
      m.close();
      BM.save({
        what: what, ok: ok,
        apply: function () { var undo = patchReq(r.id, patch); rerender('apply'); return function () { undo(); rerender('undo'); }; },
        send: send,
        done: function () { refreshAfter().then(function () { rerender('done'); }); }
      });
    };
    if ($('#rqCancel', el)) $('#rqCancel', el).onclick = async function () {
      if (!await BM.ask(r.mode === 'edit' ? '撤回這次修改？' : '取消這張申請？')) return;
      act(r.mode === 'edit' ? '撤回修改' : '取消申請', '已送出', function (x) {
        if (r.mode === 'edit') { x.mode = ''; delete x.pendingData; } else if (x.status === 'approved') { x.status = 'pending'; x.mode = 'cancel'; } else x.status = 'cancelled';
      }, function () { return BM.api('attCancel', { token: token(), id: r.id }); });
    };
    if ($('#rqOk', el)) $('#rqOk', el).onclick = function () {
      var note = $('#rqNote', el).value.trim();
      act('核准 ' + r.staff + ' 的' + r.title, '已核准', null, function () { return BM.api('attDecide', { token: token(), id: r.id, approve: true, note: note }); });
    };
    if ($('#rqNo', el)) $('#rqNo', el).onclick = function () {
      var note = $('#rqNote', el).value.trim();
      if (!note) return BM.toast('請在備註填寫退件原因', true);
      act('退件 ' + r.staff + ' 的' + r.title, '已退件', null, function () { return BM.api('attDecide', { token: token(), id: r.id, approve: false, note: note }); });
    };
  }
  // 先改暫存裡的清單：自己的申請改狀態；審核人待審清單拿掉這一張（核准後的實際狀態等後端回來再更新）。回傳還原用的函式
  function reviewKey() { return 'review_' + String(S.me.name).toLowerCase(); }
  function patchReq(id, patch) {
    var mine = BM.cached(key('reqs')), rev = BM.cached(reviewKey());
    if (patch && mine) BM.cache(key('reqs'), mine.map(function (x) { if (x.id !== id) return x; var y = JSON.parse(JSON.stringify(x)); patch(y); return y; }));
    if (!patch && rev) BM.cache(reviewKey(), Object.assign({}, rev, { todo: rev.todo.filter(function (x) { return x.id !== id; }) }));
    return function () { BM.cache(key('reqs'), mine); BM.cache(reviewKey(), rev); };
  }
  // 送出後：背景重抓相關資料（不清掉暫存，畫面先用舊的，回來再安靜更新）
  function refreshAfter(ym) {
    var ps = [
      BM.refresh(key('reqs'), function () { return BM.api('attMyReqs', { token: token() }); }),
      S.balP = BM.refresh(key('bal'), function () { return BM.api('attBalances', { token: token() }); }),
      BM.refresh(key('m_me_' + (ym || BM.today().slice(0, 7))), function () { return BM.api('attMonth', { token: token(), ym: ym || BM.today().slice(0, 7), staffId: '' }); })
    ];
    if (BM.cached(reviewKey())) ps.push(BM.refresh(reviewKey(), function () { return BM.api('attReview', { token: token() }); }));
    return Promise.all(ps.map(function (p) { return p.catch(function () { }); }));
  }
  // 從首頁或「待我審核」直接打開某一張申請單：清單裡已經有就馬上打開
  async function openReqById(id, onDone) {
    var have = [].concat(BM.cached(key('reqs')) || [], (BM.cached(reviewKey()) || {}).todo || [], (BM.cached(reviewKey()) || {}).done || [])
      .filter(function (x) { return x.id === id; })[0];
    if (have) return openReq(have, onDone);
    var r = await api('attReq', { id: id });
    openReq(r, onDone);
  }

  // ======================= 工作日曆（HR） =======================
  // ======================= 出勤設定（HR）：工作日曆、假別額度 =======================
  function renderSettings(body) {
    S.setSeg = S.setSeg || 'cal';
    body.innerHTML = BM.tabs([['cal', '工作日曆'], ['quota', '休假額度'], ['net', '公司網路']], S.setSeg, 'seg') + '<div id="setBody" class="bk-panel"></div>';
    $$('[data-seg]', body).forEach(function (b) { b.onclick = function () { S.setSeg = b.dataset.seg; renderSettings(body); }; });
    if (S.setSeg === 'quota') return renderQuota($('#setBody', body));
    if (S.setSeg === 'net') return renderNet($('#setBody', body));
    return renderCalendar($('#setBody', body));
  }
  // 公司網路：HR 連上公司 WiFi，按一下就加入；畫面和後端都沒有 IP，只有亂碼
  var NW_REGION = { '北': '北區', '中': '中區', '南': '南區' };
  function nwSeg(cur) {
    return '<div class="att-seg">' + ATT.NET.regions.map(function (r) { return '<button type="button" data-nr="' + r + '" class="' + (r === cur ? 'on' : '') + '">' + NW_REGION[r] + '</button>'; }).join('') + '</div>';
  }
  async function renderNet(el) {
    if (!el.firstChild) el.innerHTML = BM.skel();
    var r = await netApi('attNetGet', {}, { silent: true, report: true });
    if (alive() && el.isConnected) drawNet(el, r);
  }
  function netApi(action, data, opts) {
    return BM.run(async function () { return BM.api(action, Object.assign({ token: token(), net: await netToken() }, data)); }, opts);
  }
  var NW_PEN = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
  var NW_BIN = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg>';
  function drawNet(el, r) {
    var st = S.nwRegion || String(S.me.region || '').charAt(0);
    S.nwRegion = ATT.NET.regions.indexOf(st) >= 0 ? st : '北';
    var chip = r.cur === 'in' ? '<span class="net y">' + WIFI + (r.curName ? esc(r.curName) : '已加入・' + NW_REGION[r.curRegion]) + '</span>' : '<span class="net">' + (r.cur === 'out' ? '還沒加入' : '查不到') + '</span>';
    el.innerHTML = '<div class="card"><div class="nw-now"><b>目前的網路</b>' + chip + '<button type="button" class="btn ghost small" id="nwRe">↻ 讀取</button></div>' +
      (r.cur === 'out' ? '<div class="nw-add">' + nwSeg(S.nwRegion) + '<input class="input" id="nwName" maxlength="20" placeholder="名稱" aria-label="名稱" value="' + esc(S.nwName || '') + '"><button type="button" class="btn" id="nwAdd">加入目前的網路</button></div>' : '') + '</div>' +
      '<div class="card"><p class="nw-h">使用 WiFi 打卡</p>' + ATT.NET.regions.map(function (g) {
        var ns = r.nets.filter(function (n) { return n.region === g; }), on = !!r.on[g];
        return '<div class="nw-reg"><div class="nw-sw"><b>' + NW_REGION[g] + '</b><button type="button" class="sw' + (on ? ' on' : '') + '" data-no="' + g + '" role="switch" aria-checked="' + on + '" aria-label="' + NW_REGION[g] + '使用 WiFi 打卡"' + (ns.length ? '' : ' disabled') + '></button></div>' +
          (ns.map(function (n) {
            return '<div class="nw-row"><div class="grow"><div class="nw-nm"><span>' + esc(n.name || NW_REGION[g]) + '</span><button type="button" class="nw-ic" data-nn="' + esc(n.id) + '" aria-label="改名稱">' + NW_PEN + '</button></div><small>' + md(n.at) + ' 加入，最近打卡 ' + (n.last ? md(n.last) : '—') + '</small></div><button type="button" class="nw-ic" data-nx="' + esc(n.id) + '" aria-label="移除">' + NW_BIN + '</button></div>';
          }).join('') || '<div class="nw-row"><small>還沒加入</small></div>') + '</div>';
      }).join('') + '</div>' +
      (r.seen.length ? '<div class="card"><p class="nw-h">沒認出的網路</p>' + r.seen.map(function (x) {
        return '<div class="nw-row"><div class="grow">' + md(x.at.slice(0, 10)) + ' ' + esc(x.at.slice(11, 16)) + '<small>' + esc(x.who.join('、')) + '</small></div><button type="button" class="btn small" data-ns="' + esc(x.id) + '">加入</button></div>';
      }).join('') + '</div>' : '');
    var act = async function (action, data, ok) {
      var n = await netApi(action, data);
      if (ok) BM.toast(ok);
      if (el.isConnected) drawNet(el, n);
    };
    var regionBind = function (root) {
      $$('[data-nr]', root).forEach(function (b) { b.onclick = function () { S.nwRegion = b.dataset.nr; $$('[data-nr]', root).forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
    };
    regionBind(el);
    $$('[data-no]', el).forEach(function (b) {
      b.onclick = function () { var g = b.dataset.no; return act('attNetOn', { region: g, on: !r.on[g] }, NW_REGION[g] + (r.on[g] ? '已關閉' : '已開啟')); };
    });
    $('#nwRe', el).onclick = function () { return act('attNetGet', {}); };
    if ($('#nwAdd', el)) {
      $('#nwName', el).oninput = function () { S.nwName = this.value; }; // 讀取後重畫，打到一半的名字要留著
      $('#nwAdd', el).onclick = async function () {
        var n = await netApi('attNetAdd', { region: S.nwRegion, name: $('#nwName', el).value });
        S.nwName = '';
        BM.toast('已加入');
        if (el.isConnected) drawNet(el, n);
      };
    }
    $$('[data-nn]', el).forEach(function (b) {
      b.onclick = function () {
        var x = r.nets.filter(function (n) { return n.id === b.dataset.nn; })[0];
        var m = BM.modal('<h2>網路名稱</h2><input class="input" id="nnName" maxlength="20" aria-label="網路名稱" value="' + esc(x.name || '') + '"><div class="btn-row sub-row"><button type="button" class="btn" id="nnOk">儲存</button></div>');
        $('#nnOk', m.el).onclick = async function () { await act('attNetName', { id: x.id, name: $('#nnName', m.el).value }, '已儲存'); m.close(); };
      };
    });
    $$('[data-nx]', el).forEach(function (b) {
      b.onclick = async function () {
        var x = r.nets.filter(function (n) { return n.id === b.dataset.nx; })[0], g = x.region;
        var last = r.nets.filter(function (n) { return n.region === g; }).length === 1;
        var any = ATT.NET.regions.some(function (k) { return r.on[k] && !(last && k === g); });
        if (await BM.ask('移除「' + (x.name || NW_REGION[g]) + '」嗎？' + (last && r.on[g] ? '\n' + NW_REGION[g] + '會關閉 WiFi 打卡' : '') + (any ? '\n連這個網路的人勾 WiFi 會不能打卡' : ''), { ok: '移除' })) await act('attNetRemove', { id: x.id }, '已移除');
      };
    });
    $$('[data-ns]', el).forEach(function (b) {
      b.onclick = function () {
        var m = BM.modal('<h2>加入公司網路</h2><label class="f">地點</label>' + nwSeg(S.nwRegion) + '<label class="f" for="nsName">名稱</label><input class="input" id="nsName" maxlength="20"><div class="btn-row sub-row"><button type="button" class="btn" id="nsOk">加入</button></div>');
        regionBind(m.el);
        $('#nsOk', m.el).onclick = async function () { await act('attNetAdd', { seen: b.dataset.ns, region: S.nwRegion, name: $('#nsName', m.el).value }, '已加入'); m.close(); };
      };
    });
  }
  // 換了 WiFi 再回到這一頁：自動讀取
  document.addEventListener('visibilitychange', function () {
    var el = document.getElementById('setBody');
    if (!document.hidden && el && S.tab === 'settings' && S.setSeg === 'net' && !document.querySelector('.modal-wrap')) renderNet(el).catch(function () { });
  });
  // 假別額度：依人員（一個人的所有假）或依假別（一種假的所有人）
  function renderQuota(el) {
    S.qMode = S.qMode || 'person';
    el.innerHTML = BM.tabs([['person', '依人員'], ['type', '依假別']], S.qMode, 'qm') + '<div id="qBody" class="bk-panel"></div>';
    $$('[data-qm]', el).forEach(function (b) { b.onclick = function () { S.qMode = b.dataset.qm; renderQuota(el); }; });
    return S.qMode === 'type' ? renderQuotaByType($('#qBody', el)) : renderQuotaByPerson($('#qBody', el));
  }
  var hrsOf = function (min) { return min ? String(Math.round(min / 6) / 10) : ''; };
  function quotaText(x) {
    if (x.key === 'funeral') return '依親屬 8／6／3 天';
    if (x.total === null) return '—';
    return (x.unit === 'month' ? '每月 ' : '') + ATT.fmtDays(x.total) + (x.key === 'family' ? '（併入事假）' : '') + (x.unit === 'event' ? '（每次）' : '');
  }
  // 手動調整：先改畫面上的額度和剩餘（實際數字等後端回來再更新）
  function bumpAdj(b, min) {
    var d = min - (b.adjust || 0);
    b.adjust = min;
    if (b.total !== null && b.total !== undefined) b.total += d;
    if (b.remaining !== null && b.remaining !== undefined) b.remaining = Math.max(0, b.remaining + d);
    if (min) b.closed = false;
  }
  function renderQuotaByType(el) {
    S.qYear = S.qYear || BM.today().slice(0, 4);
    S.qType = S.qType || 'annual';
    var k = key('qall_' + S.qYear);
    if (!BM.cached(k)) el.innerHTML = BM.skel();
    BM.swr(k, function () { return BM.api('attBalancesAll', { token: token(), year: S.qYear }); }, function (r) {
      if (alive() && el.isConnected && k === key('qall_' + S.qYear)) drawQuotaByType(el, r, k);
    });
  }
  function drawQuotaByType(el, r, k) {
    var y0 = Number(BM.today().slice(0, 4));
    var types = r.types.filter(function (t) { return ['funeral', 'injury', 'official'].indexOf(t.key) < 0; });
    el.innerHTML = '<div class="bar-row"><select class="input" id="qtType" style="max-width:220px">' + types.map(function (t) {
      return '<option value="' + t.key + '"' + (t.key === S.qType ? ' selected' : '') + '>' + esc(t.name) + '</option>';
    }).join('') + '</select><select class="input" id="qtYear" style="max-width:130px">' + [y0 + 1, y0, y0 - 1].map(function (y) {
      return '<option value="' + y + '"' + (String(y) === S.qYear ? ' selected' : '') + '>' + y + ' 年</option>';
    }).join('') + '</select></div>';
    var rows = r.people.map(function (p) {
      var x = p.balances.filter(function (b) { return b.key === S.qType; })[0];
      return { p: p, x: x };
    });
    el.innerHTML += '<div class="card" style="padding:0;overflow:auto"><table class="grid q-t"><thead><tr><th>人員</th><th>到職日</th><th>額度</th><th>已用</th><th>剩餘</th><th>手動調整（小時）</th></tr></thead><tbody>' +
      rows.map(function (o) {
        var p = o.p, x = o.x;
        if (!x) return '<tr class="na"><td>' + esc(p.staff) + '</td><td>' + esc((p.hireDate || '').replace(/-/g, '/')) + '</td><td colspan="4">—</td></tr>';
        var input = '<input class="input q-in" type="number" step="0.5" data-sid="' + esc(p.staffId) + '" data-old="' + hrsOf(x.adjust) + '" value="' + hrsOf(x.adjust) + '">';
        if (x.closed) return '<tr class="na"><td>' + esc(p.staff) + '</td><td>' + esc((p.hireDate || '').replace(/-/g, '/')) + '</td><td colspan="3">第一次申請時開啟（' + ATT.fmtDays(x.legal * 480) + '）</td><td>' + input + '</td></tr>';
        return '<tr><td>' + esc(p.staff) + '</td><td>' + esc((p.hireDate || '').replace(/-/g, '/')) + '</td><td>' + esc(quotaText(x)) + '</td><td>' + (x.unit === 'month' ? '本月 ' : '') + esc(ATT.fmtDays(x.used)) + '</td>' +
          '<td><b>' + (x.remaining === null ? '—' : esc(ATT.fmtDays(x.remaining))) + '</b></td><td>' + input + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="btn-row" style="justify-content:flex-end"><button class="btn" id="qtSave">儲存</button></div>';
    $('#qtType', el).onchange = function () { S.qType = this.value; renderQuotaByType(el); };
    $('#qtYear', el).onchange = function () { S.qYear = this.value; renderQuotaByType(el); };
    $('#qtSave', el).onclick = function () {
      var changed = $$('[data-sid]', el).filter(function (i) { return String(i.value) !== String(i.dataset.old); });
      if (!changed.length) return BM.toast('沒有變更');
      var list = changed.map(function (i) { return { sid: i.dataset.sid, min: Math.round((Number(i.value) || 0) * 60) }; }), year = S.qYear, type = S.qType, old = BM.cached(k);
      BM.save({
        what: '休假額度調整', ok: '已儲存 ' + list.length + ' 人',
        apply: function () {
          var nx = JSON.parse(JSON.stringify(old));
          list.forEach(function (c) { nx.people.forEach(function (p) { if (p.staffId === c.sid) p.balances.forEach(function (b) { if (b.key === type) bumpAdj(b, c.min); }); }); });
          BM.cache(k, nx); renderQuotaByType(el);
          return function () { BM.cache(k, old); renderQuotaByType(el); };
        },
        send: function () { return list.reduce(function (p, c) { var adj = {}; adj[type] = c.min; return p.then(function () { return BM.api('attAdjust', { token: token(), staffId: c.sid, year: year, adj: adj }); }); }, Promise.resolve()); },
        done: function () { BM.refresh(k, function () { return BM.api('attBalancesAll', { token: token(), year: year }); }).then(function () { if (el.isConnected) BM.quietApply(function () { renderQuotaByType(el); }, 'quota'); }, function () { }); }
      });
    };
  }
  async function renderQuotaByPerson(el) {
    var ym = BM.today().slice(0, 7);
    var m = BM.cached(key('m_me_' + ym));
    if (!m) { el.innerHTML = BM.skel(); m = await api('attMonth', { ym: ym }, { silent: true, report: true }); }
    var people = (m.people || []).filter(function (p) { return p.active !== false; });
    if (!alive() || !el.isConnected) return;
    S.qWho = S.qWho || (people[0] && people[0].id) || '';
    S.qYear = S.qYear || BM.today().slice(0, 4);
    var y0 = Number(BM.today().slice(0, 4));
    el.innerHTML = '<div class="bar-row"><select class="input" id="qWho" style="max-width:220px">' + people.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === S.qWho ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('') + '</select><select class="input" id="qYear" style="max-width:130px">' + [y0 + 1, y0, y0 - 1].map(function (y) {
      return '<option value="' + y + '"' + (String(y) === S.qYear ? ' selected' : '') + '>' + y + ' 年</option>';
    }).join('') + '</select><span class="small muted" id="qInfo"></span></div><div id="qTable">' + BM.skel() + '</div>';
    $('#qWho', el).onchange = function () { S.qWho = this.value; renderQuotaByPerson(el); };
    $('#qYear', el).onchange = function () { S.qYear = this.value; renderQuotaByPerson(el); };
    var k = key('qp_' + S.qWho + '_' + S.qYear), who = S.qWho, year = S.qYear;
    if (BM.cached(k)) $('#qTable', el).innerHTML = '';
    BM.swr(k, function () { return BM.api('attBalances', { token: token(), staffId: who, year: year }); }, function (r) {
      if ($('#qTable', el) && k === key('qp_' + S.qWho + '_' + S.qYear)) drawQuotaByPerson(el, r, k);
    });
  }
  function drawQuotaByPerson(el, r, k) {
    $('#qInfo', el).textContent = [r.hireDate ? '到職 ' + r.hireDate.replace(/-/g, '/') : '', r.gender === 'F' ? '女' : r.gender === 'M' ? '男' : '', r.aboriginal ? '原住民' : ''].filter(Boolean).join('・');
    var hrs = function (min) { return min ? String(Math.round(min / 6) / 10) : ''; };
    var quota = function (x) {
      if (x.key === 'funeral') return '依親屬 8／6／3 天';
      if (x.total === null) return '—';
      return (x.unit === 'month' ? '每月 ' : '') + ATT.fmtDays(x.total) + (x.key === 'family' ? '（併入事假）' : '') + (x.unit === 'event' ? '（每次）' : '');
    };
    $('#qTable', el).innerHTML = '<div class="card" style="padding:0;overflow:auto"><table class="grid q-t"><thead><tr><th>假別</th><th>額度</th><th>已用</th><th>剩餘</th><th>手動調整（小時）</th></tr></thead><tbody>' +
      r.balances.map(function (x) {
        if (x.closed) return '<tr class="na"><td>' + esc(x.name) + '</td><td colspan="3">第一次申請時開啟（' + ATT.fmtDays(x.legal * 480) + '）</td><td><input class="input q-in" type="number" step="0.5" data-adj="' + x.key + '"></td></tr>';
        return '<tr><td>' + esc(x.name) + '</td><td>' + esc(quota(x)) + '</td><td>' + (x.unit === 'month' ? '本月 ' : '') + esc(ATT.fmtDays(x.used)) + '</td>' +
          '<td><b>' + (x.remaining === null ? '—' : esc(ATT.fmtDays(x.remaining))) + '</b></td>' +
          '<td>' + (x.key === 'funeral' || x.key === 'injury' || x.key === 'official' ? '' : '<input class="input q-in" type="number" step="0.5" data-adj="' + x.key + '" value="' + hrs(x.adjust) + '">') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="btn-row" style="justify-content:flex-end"><button class="btn" id="qSave">儲存</button></div>';
    $('#qSave', el).onclick = function () {
      var adj = {}, who = S.qWho, year = S.qYear, old = BM.cached(k);
      $$('[data-adj]', el).forEach(function (i) { adj[i.dataset.adj] = Math.round((Number(i.value) || 0) * 60); });
      BM.save({
        what: '休假額度調整',
        apply: function () {
          var nx = JSON.parse(JSON.stringify(old));
          nx.balances.forEach(function (b) { if (adj[b.key] !== undefined) bumpAdj(b, adj[b.key]); });
          BM.cache(k, nx); renderQuotaByPerson(el);
          return function () { BM.cache(k, old); renderQuotaByPerson(el); };
        },
        send: function () { return BM.api('attAdjust', { token: token(), staffId: who, year: year, adj: adj }); },
        done: function () { BM.refresh(k, function () { return BM.api('attBalances', { token: token(), staffId: who, year: year }); }).then(function () { if (el.isConnected) BM.quietApply(function () { renderQuotaByPerson(el); }, 'quota'); }, function () { }); }
      });
    };
  }

  async function renderCalendar(body) {
    if (!S.calYm) S.calYm = BM.today().slice(0, 7);
    var y = S.calYm.slice(0, 4);
    var k = key('cal_' + y);
    var draw = function (c) {
      if (!alive() || S.tab !== 'settings' || S.setSeg !== 'cal' || !body.isConnected) return;
      // 週一排第一個、週日排最後
      var days = ATT.monthDays(S.calYm), first = (ATT.weekday(days[0]) + 6) % 7;
      var cells = [];
      for (var i = 0; i < first; i++) cells.push('<div class="cal-d empty"></div>');
      days.forEach(function (d) {
        var ov = c.overrides.filter(function (o) { return o.date === d; });
        var g = c.days[d], w = ATT.weekday(d);
        var cls = 'cal-d', label = '';
        if (ov.length) { cls += ov.some(function (o) { return o.off; }) ? ' ty' : ' work'; label = ov.map(function (o) { return o.note + (o.region === '全' ? '' : '（' + o.region + '）'); }).join('、'); }
        else if (g) { cls += g.off ? ' off' : ' work'; label = g.name; }
        else if (w === 0 || w === 6) cls += ' off';
        cells.push('<button type="button" class="' + cls + '" data-day="' + d + '"><b>' + Number(d.slice(8)) + '</b>' + (label ? '<small>' + esc(label) + '</small>' : '') + '</button>');
      });
      body.innerHTML = '<div class="att-month-bar"><button class="btn small ghost" id="cPrev">‹</button><b>' + S.calYm.replace('-', ' 年 ') + ' 月</b>' +
        '<button class="btn small ghost" id="cNext">›</button></div>' +
        '<div class="card"><div class="cal-grid">' + '一二三四五六日'.split('').map(function (x) { return '<div class="cal-h">' + x + '</div>'; }).join('') + cells.join('') + '</div></div>';
      $('#cPrev').onclick = function () { S.calYm = shiftYm(S.calYm, -1); renderCalendar(body); };
      $('#cNext').onclick = function () { S.calYm = shiftYm(S.calYm, 1); renderCalendar(body); };
      $$('[data-day]', body).forEach(function (b) { b.onclick = function () { openDay(b.dataset.day, c, body); }; });
    };
    if (!BM.cached(k)) body.innerHTML = BM.skel();
    BM.swr(k, function () { return BM.api('attCalendar', { token: token(), year: y }); }, draw);
  }
  function openDay(d, c, body) {
    var ov = c.overrides.filter(function (o) { return o.date === d; });
    var m = BM.modal('<h2>' + BM.fmtDate(d) + '</h2>' +
      (c.days[d] ? '<p class="small muted" style="margin:0">' + esc(c.days[d].name) + '</p>' : '') +
      (ov.length ? '<div class="card" style="margin-top:10px">' + ov.map(function (o) {
        return '<div class="att-row"><span class="grow">' + (o.region === '全' ? '全部' : o.region + '區') + '・' + (o.off ? '停班' : '上班') + '・' + esc(o.note) + '</span>' +
          '<button class="btn small danger" data-rm="' + esc(o.id) + '">取消</button></div>';
      }).join('') + '</div>' : '') +
      '<div class="row2"><div><label class="f" for="oRegion">地區</label><select class="input" id="oRegion"><option value="全">全部</option><option value="北">北區</option><option value="中">中區</option><option value="南">南區</option></select></div>' +
      '<div><label class="f">這一天</label><div class="att-seg"><button type="button" class="on" data-off="1">停班</button><button type="button" data-off="0">上班</button></div></div></div>' +
      '<label class="f" for="oNote">說明</label><input class="input" id="oNote" maxlength="30">' +
      '<div class="btn-row"><button class="btn block" id="oSave">儲存</button></div>');
    var el = m.el, off = true;
    $$('[data-off]', el).forEach(function (b) { b.onclick = function () { off = b.dataset.off === '1'; $$('[data-off]', el).forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
    // 先在日曆上生效、關掉視窗，背景送出；失敗就還原
    var ck = key('cal_' + d.slice(0, 4));
    var put = function (what, change, send) {
      m.close();
      var old = BM.cached(ck) || c;
      BM.save({
        what: what,
        apply: function () { var nx = JSON.parse(JSON.stringify(old)); change(nx); BM.cache(ck, nx); renderCalendar(body); return function () { BM.cache(ck, old); renderCalendar(body); }; },
        send: send,
        done: function (res) { BM.cache(ck, res); if (body.isConnected) BM.quietApply(function () { renderCalendar(body); }, 'cal'); }
      });
    };
    $('#oSave', el).onclick = function () {
      var note = $('#oNote', el).value.trim();
      if (!note) return BM.toast('請填寫說明', true);
      var o = { date: d, region: $('#oRegion', el).value, off: off, note: note };
      put(BM.fmtDate(d) + ' 的設定', function (x) { x.overrides.push(Object.assign({ id: 'tmp' + Date.now() }, o)); },
        function () { return BM.api('attCalSave', { token: token(), year: d.slice(0, 4), override: o }); });
    };
    $$('[data-rm]', el).forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.rm;
        put('取消 ' + BM.fmtDate(d) + ' 的設定', function (x) { x.overrides = x.overrides.filter(function (o) { return o.id !== id; }); },
          function () { return BM.api('attCalRemove', { token: token(), year: d.slice(0, 4), id: id }); });
      };
    });
  }

  // ======================= 給首頁和「待我審核」用 =======================
  function reqCard(r, opts) {
    opts = opts || {};
    return '<div class="card att-req" data-id="' + esc(r.id) + '"><div class="rec-head"><b>' + esc((opts.who ? r.staff + '・' : '') + (r.head || r.title)) + '</b>' + statusChip(r) + '</div>' +
      '<div class="att-req-main">' + esc(r.summary) + '</div>' +
      (opts.decide && r.canDecide ? '<div class="btn-row"><button class="btn small" data-ok>核准</button><button class="btn small danger" data-no>退件</button></div>' : '') + '</div>';
  }

  BM.modules = BM.modules || {};
  BM.modules.attendance = {
    mount: mount, init: function (me) { S.me = me; }, tick: tick, todayCard: todayCard, punchButton: punchButton,
    doPunch: doPunch, bindPunch: bindPunch, reqCard: reqCard, historyHtml: historyHtml, openReqById: openReqById, openReq: openReq,
    // 預先載入：本月出勤明細、我的申請、假別餘額（登入後閒置時，由 shell.js 呼叫）
    warm: function (me) {
      var p = 'att_' + String(me.name).toLowerCase() + '_', ym = BM.today().slice(0, 7);
      BM.warm(p + 'm_me_' + ym, function () { return BM.api('attMonth', { token: token(), ym: ym, staffId: '' }); });
      BM.warm(p + 'reqs', function () { return BM.api('attMyReqs', { token: token() }); });
      BM.warm(p + 'bal', function () { return BM.api('attBalances', { token: token() }); });
    }
  };
})();
