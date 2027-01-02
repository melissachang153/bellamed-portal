/* 功能：出勤管理（出勤明細＋補登、休假申請、出勤設定）。打卡在首頁。由 shell.js 掛到內容區。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var S = { me: null, tab: 'detail', ym: '', who: '', sort: { key: 'date', dir: -1 }, applyType: 'leave', prefill: null, edit: null, calYm: '' };
  var TABS = [['detail', '出勤明細'], ['apply', '出勤申請'], ['tools', '查詢工具'], ['law', '現行法規'], ['annual', '特休試算'], ['settings', '出勤設定']];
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
    if (t === 'tools') return renderTools(body);
    if (t === 'law') return renderLaw(body);
    if (t === 'annual') return renderAnnual(body);
    if (t === 'settings') return renderSettings(body);
  }

  // ======================= 首頁的打卡卡片 =======================
  // 卡片資料不是今天的（快取停在昨天）：先顯示今天的空卡片、按鈕暫停，等首頁抓到今天的資料再換上
  // 多段打卡（加號）、地標（在辦公室打卡）兩個勾選（那一區有開「使用辦公室打卡」，那一區的人都有地標）：手動勾或取消的先記著（背景更新畫面不會跑掉），打完卡就回到預設
  // 地標的預設＝「打卡設定 → 辦公室打卡預設開啟」（remind 的 wifiOn）；PICK.gps 沒有值＝照預設
  var PICK = {}, CARD = null;
  function officeOn() { return PICK.gps === undefined ? !!(BM.store('remind') || {}).wifiOn : PICK.gps; }
  // 預設改了、或剛從後端拿到：重畫卡片；reset＝本人剛改設定，之前手動勾的不算
  function officeDef(reset) {
    if (reset) delete PICK.gps;
    if (punchRoot && punchRoot.isConnected && CARD && $('[data-punch]', punchRoot)) redrawCard(punchRoot, punchAfter);
  }
  // 打卡送出中：首頁背景更新會重畫整張卡片，重畫後按鈕還是轉圈「送出中…」，也不能再按
  var SENDING = false;
  var WIFI = '<svg class="wf" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" role="img" aria-label="WiFi"><path d="M2 9a15 15 0 0 1 20 0M5.5 13a10 10 0 0 1 13 0M9 16.8a5 5 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/></svg>';
  var WIFI_OLD = WIFI.replace('class="wf"', 'class="wf old"').replace('aria-label="WiFi"', 'aria-label="自己勾的 WiFi"');
  // 'OK'＝確認過是公司網路；true＝以前自己勾的（灰色）
  var PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>';
  var FIXI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 10A9 9 0 1 0 10 20.8"/><path d="M12 7v5l2 1.5"/><path d="M14 21l.6-2.8 5-5a1.5 1.5 0 0 1 2.1 2.1l-5 5z"/></svg>';
  var CALI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5V7M15.5 3.5V7"/></svg>';
  // 手機版（寬度 959 以下）：外觀和電腦版不同，兩邊各走各的
  function phone() { return window.matchMedia('(max-width: 959px)').matches; }
  // 'GPS'＝定位和公司網路都確認過，人在辦公室（地圖地標）
  var PIN = '<svg class="wf pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" role="img" aria-label="辦公室"><path d="M12 22.2C8.6 18.2 4.6 14 4.6 9.4a7.4 7.4 0 0 1 14.8 0c0 4.6-4 8.8-7.4 12.8z"/><circle cx="12" cy="9.4" r="2.7"/></svg>';
  function wfIcon(w) { return w === 'GPS' ? PIN : w === 'OK' ? WIFI : w ? WIFI_OLD : ''; }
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
  // 問手機現在的位置：{ lat, lng, acc }；沒允許＝'denied'、查不到＝'unknown'。第一次的位置常常不準，還不夠準就再等幾秒
  // first＝第一個能用的位置（誤差在容許範圍內），打卡先送這個；best＝等到夠準的；stop＝不用再等了
  function where() {
    if (BM.where) { var p = BM.where(); return { first: p, best: p, stop: function () { } }; } // 測試模式
    var geo = navigator.geolocation, no = Promise.resolve('unknown');
    if (!geo) return { first: no, best: no, stop: function () { } };
    var w = {}, early;
    w.first = new Promise(function (ok) { early = ok; });
    w.best = new Promise(function (done) {
      var best = null, id, more, cap, over = false;
      var end = w.stop = function (r) { over = true; clearTimeout(more); clearTimeout(cap); if (id !== undefined) geo.clearWatch(id); early(r); done(r); };
      cap = setTimeout(function () { end(best || 'unknown'); }, 40000); // 一直沒回答要不要允許
      id = geo.watchPosition(function (p) {
        var c = p.coords;
        if (!best || c.accuracy < best.acc) best = { lat: c.latitude, lng: c.longitude, acc: c.accuracy };
        if (best.acc <= 60) return end(best);
        if (best.acc <= ATT.LOC.vague) early(best);
        if (!more) more = setTimeout(function () { end(best); }, 6000);
      }, function (e) { end(e.code === 1 ? 'denied' : best || 'unknown'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
      if (over) geo.clearWatch(id);
    });
    return w;
  }
  // 現在的位置和網路一起問：{ loc, net }；位置問不到＝{ bad }
  async function office() {
    var r = await Promise.all([where().best, netToken()]);
    return typeof r[0] === 'string' ? { bad: r[0] } : { loc: r[0], net: r[1] };
  }
  // 在辦公室打卡沒通過的原因：定位、公司網路其中一個不對就不行
  var LOC_BAD = { net: '不是公司網路。', nonet: '查不到網路。', denied: '沒有允許定位。', vague: '定位不夠準。', unknown: '查不到位置。', far: '不在辦公室範圍。' };
  function onPc() { return !!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches); }
  // 最後一段（第幾段、上下班）；整天還沒打卡＝第一段
  function lastSeg(d) { return ATT.segsOf(d).pop() || { seg: '1', inTime: '', outTime: '' }; }
  // 過了午夜還沒打下班（或過午夜才下班）：清晨 5:00 前卡片留著那一天的上下班時間，記錄也算那一天；畫面上的日期顯示今天
  function carryOver(d) {
    var x = lastSeg(d);
    return d.date === ATT.addDays(BM.today(), -1) && tpeNow() < ATT.RULE.segEnd && !!x.inTime && (!x.outTime || !!x.next);
  }
  function todayCard(t, opts) {
    CARD = { t: t, opts: opts };
    var d = t.day, today = BM.today(), carry = carryOver(d), old = d.date !== today && !carry;
    if (old) d = { date: today, inTime: '', outTime: '' };
    if (PICK.date !== d.date) PICK = { date: d.date, gps: PICK.date && !PICK.gps ? undefined : PICK.gps }; // 點過的地標留到打完卡；取消的只算那一天
    // 一段上下班打滿，加號才能按；按了就多一段（不限段數），前面打滿的縮成一行
    var segs = ATT.segsOf(d), x = lastSeg(d), n = ATT.segNo(x), can = !!x.outTime && !x.next && !old;
    if (can && PICK.plus) { x = { seg: String(++n), inTime: '', outTime: '' }; segs.push(x); }
    var gps = !!t.locOn && officeOn();
    // 先上班再下班；下班打過就不能再打（打錯用補登改，還要上班就按加號）
    var next = x.inTime ? 'out' : 'in', over = !!x.outTime;
    var tile = function (label, v, w) {
      return '<div class="' + (v ? 'has' : '') + '"><span>' + label + '</span><b>' + (v || '--:--') + (v ? wfIcon(w) : '') + '</b></div>';
    };
    var tiles = function (x) { return '<div class="pc-tiles">' + tile('上班', x && x.inTime, x && x.inWifi) + tile('下班', x && x.outTime, x && x.outWifi) + '</div>'; };
    var pick = function (k, label, icon, on, dis) {
      return '<label class="' + (on ? 'on' : '') + (dis ? ' dis' : '') + '" title="' + label + '"><input type="checkbox" data-pick="' + k + '" aria-label="' + label + '"' + (on ? ' checked' : '') + (dis ? ' disabled' : '') + '>' + icon + '</label>';
    };
    // 畫面上的日期一律是今天；data-date 是記錄算哪一天（送到後端、防誤打用），data-old＝資料是舊的，正在抓今天的
    return '<div class="hc-title">' + BM.icon('attendance') + '今日出勤<small class="pc-date">' + md(today) + '<i>（' + wd(today) + '）</i></small>' +
      '<span class="pc-picks">' + pick('plus', '多段打卡', PLUS, can && !!PICK.plus, !can) + (t.locOn ? pick('gps', '辦公室', PIN, gps, old) : '') +
      '<button type="button" class="d-only" data-gofix title="補登打卡" aria-label="補登打卡">' + FIXI + '</button><button type="button" class="m-only" data-godetail title="出勤明細" aria-label="出勤明細">' + CALI + '</button></span>' + '</div>' +
      segs.slice(0, -1).map(function (y) { return '<div class="pc-line"><span>' + ATT.segName(ATT.segNo(y)) + '</span><b>' + (y.inTime || '--:--') + (y.inTime ? wfIcon(y.inWifi) : '') + '</b><i>–</i><b>' + (y.outTime || '--:--') + (y.outTime ? wfIcon(y.outWifi) : '') + '</b></div>'; }).join('') +
      (n > 1 ? '<div class="pc-seg">' + ATT.segName(n) + '</div>' : '') + tiles(x) +
      '<button type="button" class="pc-btn' + (SENDING ? ' is-busy" data-sending="1" aria-busy="true' : '') + '" data-punch="' + next + '" data-date="' + esc(d.date) + '" data-seg="' + (n > 1 ? n : '') + '"' + (carry ? ' data-carry="1"' : '') + (old ? ' data-old="1"' : '') + ((old || over) && !SENDING ? ' disabled' : '') + '>' +
      (SENDING ? '<span class="btn-spin"></span>送出中…' : (over && !old ? '<span class="d-only">打卡</span><span class="m-only">已下班</span>' : '打卡') + (over ? '' : '<small>' + tpeNow() + '</small>')) + '</button>';
  }
  function punchButton() { return ''; }
  var punchAfter = null, punchRoot = null;
  function redrawCard(root, after) {
    root.innerHTML = todayCard(Object.assign({}, CARD.t, { now: tpeNow() }), CARD.opts);
    bindPunch(root, after);
  }
  async function sending(fn) {
    SENDING = true;
    try { return await fn(); }
    finally {
      SENDING = false;
      if (punchRoot && punchRoot.isConnected && $('[data-sending]', punchRoot)) redrawCard(punchRoot, punchAfter); // 送出時重畫過：換回可以按的樣子
    }
  }
  function bindPunch(root, after) {
    punchAfter = after; punchRoot = root;
    $$('[data-punch]', root).forEach(function (btn) { btn.onclick = function () { doPunch(btn.dataset.punch, after, btn.dataset.date, root); }; });
    $$('[data-pick]', root).forEach(function (c) {
      c.onchange = function () {
        if (SENDING) { c.checked = !c.checked; return; } // 送出中不能改
        PICK[c.dataset.pick] = c.checked;
        redrawCard(root, after);
      };
    });
    var gf = $('[data-gofix]', root);
    if (gf) gf.onclick = function () { S.applyType = 'fix'; S.edit = null; BM.go('attendance/apply'); };
    var gd = $('[data-godetail]', root);
    if (gd) gd.onclick = function () { S.who = ''; S.ym = ''; BM.go('attendance/detail'); };
    if (CARD.t.locOn && !BM.store('remind')) BM.remind.get().catch(function () { }); // 剛登入、還不知道預設：背景問，拿到就重畫
    if ($('[data-old]', root)) rollover(); // 暫存是舊的：馬上抓今天的，抓到就能打卡
  }
  // 卡片是舊的（暫存是昨天的，或頁面一直開著過了午夜）：在背景抓今天的資料換上；失敗就等下次計時（10 秒）再試
  var rollBusy = false, rollWait = 0;
  async function rollover() {
    var b = document.querySelector('[data-punch]');
    if (!b || SENDING || rollBusy || !punchAfter || Date.now() < rollWait) return;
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
    if (SENDING) return;
    var stale = function (t) { PICK = { gps: PICK.gps }; BM.toast(t.dup || '畫面已更新，請再按一次'); if (after) after(t); };
    var on = function (k) { var c = root && $('[data-pick="' + k + '"]', root); return !!(c && c.checked); };
    var btn = root && $('[data-punch]', root);
    var carry = !!(btn && btn.dataset.carry) && tpeNow() < ATT.RULE.segEnd;
    if (date && date !== BM.today() && !carry) return stale(await sending(function () { return api('attToday', {}); }));
    // 剛打完上班又按到：下班打了就不能重打，先問一次
    var n = btn && btn.dataset.seg || '', last = kind === 'out' && CARD && lastSeg(CARD.t.day).inTime;
    if (last && (ATT.toMin(tpeNow()) - ATT.toMin(last) + 1440) % 1440 < 5 &&
      !await BM.ask('要打下班卡嗎？\n' + last + ' 剛打過上班卡', { ok: '打下班卡' })) return;
    var data = { kind: kind, date: date || '', seg: n };
    var ask = $('[data-pick="gps"]', root) && PICK.gps === undefined && !BM.store('remind'); // 還不知道預設就按了：先問
    if (on('gps')) data.gps = true;
    // 點了地標才問位置和網路，而且是按下打卡才問；後端說不通過，就沒有打卡
    var send = function (d) {
      return BM.run(async function () {
        if (ask) { try { await BM.remind.get(); } catch (e) { } if (officeOn()) d.gps = true; }
        if (!d.gps) return BM.api('attPunch', Object.assign({ token: token() }, d));
        // 有能用的位置就先送，同時繼續定位；被判定不在範圍或不夠準，才用更準的位置再送一次
        var w = where(), net = netToken(), go = async function (loc) {
          return typeof loc === 'string' ? { blocked: loc } : BM.api('attPunch', Object.assign({ token: token() }, { loc: loc, net: await net }, d));
        };
        try {
          var a = await w.first, r = await go(a);
          if (r.blocked !== 'far' && r.blocked !== 'vague') return r;
          var b = await w.best;
          return b === a ? r : await go(b);
        } finally { w.stop(); }
      });
    };
    var blocked = function (t) {
      PICK.gps = true; // 不自動取消，由本人自己取消
      return BM.notice('打卡失敗', LOC_BAD[t.blocked] + (onPc() && !/net$/.test(t.blocked) ? '\n請改用手機打卡，或取消勾選繼續。' : '\n請取消勾選繼續。'), { tone: 'warn' });
    };
    var t = await sending(function () { return send(data); });
    if (t.blocked) return blocked(t);
    if (t.stale) return stale(t);
    PICK = {};
    BM.toast((t.done.label || (t.done.kind === 'in' ? '上班' : '下班')) + '打卡成功 ' + t.done.time);
    if (after) after(t);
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
      if (phone()) return phoneDetail(body, m, people, mineView, draw);
      if (S.who === 'all') body.innerHTML = bar + allTable(m);
      else {
        var mine = !S.who || S.who === myId(people);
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
  // ---- 手機版出勤明細：月曆，點一天看那天的上下班；「全部」仍是表格 ----
  var CH = function (d) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  function dayDot(d) {
    var l = [d].concat(d.more || []), any = function (k) { return l.some(function (x) { return x[k]; }); };
    if (d.status === 'before') return '';
    if (any('pendingFix') || d.pendingLeave) return 'wait';
    if (l.some(function (x) { return x.status === 'abnormal'; })) return 'bad';
    return d.leaveDone ? 'lv' : d.inTime ? 'ok' : '';
  }
  function dayCard(d, mine) {
    if (!d) return '';
    var st = d.pendingFix || d.pendingLeave ? ['審核中', 'wait'] : d.status === 'abnormal' ? [(d.reasons || []).join('、') || '異常', 'bad'] : d.leaveDone ? ['請假', 'lv'] :
      !d.workday ? [d.holiday || '休假日', ''] : d.status === 'before' ? ['', ''] : [d.inFix || d.outFix ? '已補登' : (ST_LABEL[d.status] || [''])[0], ''];
    var seg = function (x, pre) {
      var bad = mine && x.status === 'abnormal' && !x.pendingFix && !d.pendingLeave;
      var btn = bad ? '<button type="button" class="cal-fix" data-fix="' + esc(JSON.stringify(x === d ? fixPrefill(d) : segPrefill(d.date, x))) + '">補登</button>' : '';
      var line = function (l, t, w, b) { return '<div class="cal-r"><span>' + pre + l + '</span><b>' + (t ? esc(t) + wfIcon(w) : b ? '' : '—') + '</b>' + b + '</div>'; };
      var onIn = bad && !x.inTime && !!x.outTime;
      return line('上班', x.inTime, x.inWifi, onIn ? btn : '') + line('下班', x.outTime, x.outWifi, onIn ? '' : btn);
    };
    return '<div class="card cal-day"><div class="cal-r"><b>' + md(d.date) + '（' + wd(d.date) + '）</b><em class="' + st[1] + '">' + esc(st[0]) + '</em></div>' +
      (!d.workday && !d.inTime && !d.outTime ? '' : seg(d, '')) + (d.more || []).map(function (x) { return seg(x, ATT.segName(ATT.segNo(x)) + ' '); }).join('') + '</div>';
  }
  function phoneDetail(body, m, people, mine, draw) {
    var all = S.who === 'all', now = BM.today(), map = {}, gear = $('.page-head .ph-ic:not(.back)');
    m.days && m.days.forEach(function (d) { map[d.date] = d; });
    var html = '<div class="cal-hd"><button type="button" class="cal-ar" data-mv="-1" aria-label="上個月">' + CH('M14.5 6l-6 6 6 6') + '</button><button type="button" class="cal-ym" id="mYm" aria-label="選年月">' + ymText(S.ym).replace(/ /g, '') + '</button>' +
      '<button type="button" class="cal-ar" data-mv="1" aria-label="下個月"' + (S.ym >= now.slice(0, 7) ? ' disabled' : '') + '>' + CH('M9.5 6l6 6-6 6') + '</button><button type="button" class="cal-td" id="mToday">今天</button></div>';
    var tools = (people.length ? '<label class="cal-who"><select id="mWho" aria-label="人員"><option value="all"' + (all ? ' selected' : '') + '>全部</option>' +
      people.map(function (p) { return '<option value="' + esc(p.id) + '"' + ((S.who || myId(people)) === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' + CH('M8 9.5l4-4 4 4M8 14.500l4 4 4-4') + '</label>' : '') + '<span class="grow"></span>' +
      (gear ? '<a class="cal-ic" href="' + gear.getAttribute('href') + '" title="設定" aria-label="設定">' + gear.innerHTML + '</a>' : '') +
      (m.canExport || people.length ? '<button type="button" class="cal-ic" id="mXlsx" title="匯出" aria-label="匯出">' + CH('M12 15V4M8 7.500L12 3.500l4 4M6 11.500h-.5A1.500 1.500 0 0 0 4 13v5.500A1.500 1.500 0 0 0 5.500 20h13a1.500 1.500 0 0 0 1.500-1.500V13a1.500 1.500 0 0 0-1.500-1.500H18') + '</button>' : '');
    if (tools) tools = '<div class="cal-tools">' + tools + '</div>';
    if (all) html += tools + allTable(m);
    else {
      if (!S.day || S.day.slice(0, 7) !== S.ym) { // 預設：這個月＝今天；以前的月份＝最近的異常，沒有就最後一天
        var ks = Object.keys(map).sort(), bad = ks.filter(function (k) { return dayDot(map[k]) === 'bad'; });
        S.day = map[now] ? now : bad.pop() || ks.pop() || '';
      }
      var p = S.ym.split('-'), n = new Date(+p[0], +p[1], 0).getDate(), cells = '', seen = {};
      for (var i = ATT.weekday(S.ym + '-01'); i > 0; i--) cells += '<span></span>';
      for (i = 1; i <= n; i++) {
        var dt = S.ym + '-' + ('0' + i).slice(-2), d = map[dt], k = d ? dayDot(d) : '', w = ATT.weekday(dt);
        if (k) seen[k] = 1;
        cells += '<button type="button" data-day="' + dt + '" class="' + ((d ? !d.workday : w === 0 || w === 6) ? 'off' : '') + (dt === S.day ? ' sel' : '') + (dt === now ? ' now' : '') + '"' + (d ? '' : ' disabled') + ' aria-label="' + md(dt) + '"><b>' + i + '</b><i class="' + k + '"></i></button>';
      }
      html += '<div class="card cal-m"><div class="cal-g">' + '日一二三四五六'.split('').map(function (x) { return '<u>' + x + '</u>'; }).join('') + cells + '</div>' +
        '<div class="cal-lg">' + [['ok', '正常'], ['bad', '異常'], ['lv', '請假']].concat(seen.wait ? [['wait', '審核中']] : []).map(function (x) { return '<span><i class="' + x[0] + '"></i>' + x[1] + '</span>'; }).join('') + '</div></div>' + tools +
        '<div id="calDay">' + dayCard(map[S.day], mine) + '</div>';
    }
    body.innerHTML = html;
    var go = function (ym) { S.ym = ym; renderDetail(body); };
    // 「今天」：已經在今天就不顯示
    var td = $('#mToday', body), tdShow = function () { td.hidden = S.ym === now.slice(0, 7) && (all || S.day === now || !map[now]); };
    td.onclick = function () { S.day = now; go(now.slice(0, 7)); };
    tdShow();
    $('#mYm', body).onclick = function () { openYm(S.ym, go); };
    $$('[data-mv]', body).forEach(function (b) { b.onclick = function () { go(shiftYm(S.ym, +b.dataset.mv)); }; });
    if ($('#mWho', body)) $('#mWho', body).onchange = function () { S.who = this.value === myId(people) ? '' : this.value; renderDetail(body); };
    if ($('#mXlsx', body)) $('#mXlsx', body).onclick = function () { openExport(m); };
    var bindFix = function () { $$('[data-fix]', body).forEach(function (b) { b.onclick = function () { openFix(JSON.parse(b.dataset.fix), null, function () { renderDetail(body); }); }; }); };
    $$('[data-day]', body).forEach(function (b) {
      b.onclick = function () {
        S.day = b.dataset.day;
        $$('[data-day]', body).forEach(function (x) { x.classList.toggle('sel', x === b); });
        $('#calDay', body).innerHTML = dayCard(map[S.day], mine);
        bindFix();
        tdShow();
      };
    });
    bindFix();
    $$('[data-sort]', body).forEach(function (th) {
      th.onclick = function () { var kk = th.dataset.sort; S.sort = S.sort.key === kk ? { key: kk, dir: -S.sort.dir } : { key: kk, dir: kk === 'date' ? -1 : 1 }; draw(m); };
    });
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
  // 第二段起的狀態欄：審核中／異常（＋補登）／已補登
  function moreCell(d, x, mine) {
    if (x.pendingFix) return '<span class="badge warn">審核中</span>';
    if (x.status === 'abnormal') return (mine ? '<button class="btn small" data-fix="' + esc(JSON.stringify(segPrefill(d.date, x))) + '">補登</button>' : '') + '<span class="badge bad">異常</span>';
    return x.inFix || x.outFix ? '<span class="badge fix">已補登</span>' : '';
  }
  // 補登某一段：缺的那張卡先勾好；inTime、outTime＝現在的打卡，自己勾了才會改
  function segPrefill(date, x) { return { date: date, seg: ATT.segNo(x) > 1 ? x.seg : '', segIn: x.inTime, inTime: '', outTime: '', useIn: !x.inTime, useOut: !!x.inTime && !x.outTime }; }
  function dayRow(d, detail, mine) {
    var off = !d.workday ? ' off' : '', all = [d].concat(d.more || []);
    return all.map(function (x, i) {
      return '<div class="att-day v2' + off + (i < all.length - 1 ? ' s1' : '') + (i ? ' s2' : '') + '">' +
        '<div class="ad-date">' + (i ? ATT.segName(ATT.segNo(x)) : md(d.date) + '（' + wd(d.date) + '）') + '</div>' +
        '<div class="ad-t">' + tw(x.inTime, x.inWifi) + '</div><div class="ad-t">' + tw(x.outTime, x.outWifi) + '</div>' +
        '<div class="ad-st">' + (i ? moreCell(d, x, mine) : stCell(d, mine)) + '</div></div>';
    }).join('');
  }
  function allTable(m) {
    var rows = m.rows.slice();
    var sk = S.sort.key, dir = S.sort.dir;
    var val = { date: function (r) { return r.date; }, name: function (r) { return r.staff; }, status: function (r) { return r.status === 'abnormal' || (r.more || []).some(function (y) { return y.status === 'abnormal'; }) ? 0 : r.status === 'ok' ? 2 : 1; } };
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
          (r.more || []).map(function (y) { return '<tr class="s2"><td>' + ATT.segName(ATT.segNo(y)) + '</td><td>' + esc(r.staff) + '</td><td>' + tw(y.inTime, y.inWifi) + '</td><td>' + tw(y.outTime, y.outWifi) + '</td><td class="ad-st">' + moreCell(r, y, false) + '</td></tr>'; }).join('');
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
    wrap.className = 'tp-wrap mid';
    wrap.innerHTML = '<div class="tp-sheet" role="dialog" aria-modal="true"><div class="tp-head"><b>年月</b><button type="button" class="btn small" data-ok>確定</button></div>' +
      '<div class="tp-body" style="gap:8px"><div class="tp-line"></div><div class="tp-col" data-c="y" style="width:92px"></div><span class="tp-colon" style="font-size:20px;margin-right:10px">年</span>' +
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
      var head = ['姓名', '日期', '星期', '上班', '下班', 'WiFi', '辦公室', '備註'], list = [], name = '';
      for (var j = 0; j < months.length; j++) {
        var r = await api('attMonth', { ym: months[j], staffId: staffId });
        if (staffId === 'all') list = list.concat(r.rows);
        else { name = r.staff; list = list.concat(r.days.slice().reverse().map(function (d) { return Object.assign({ staff: r.staff }, d); })); }
      }
      // 依姓名、日期排序
      list.sort(function (a, b) { return a.staff.localeCompare(b.staff) || a.date.localeCompare(b.date); });
      var rows = [], own = '（自己勾）'; // WiFi 欄：哪一張卡是 WiFi 打的；沒檢查過的加註「自己勾」
      var gp = function (d) { var a = d.inWifi === 'GPS', b = d.outWifi === 'GPS'; return a && b ? '上、下班' : a ? '上班' : b ? '下班' : ''; };
      var wf = function (d) {
        var a = d.inWifi !== 'GPS' && d.inWifi, b = d.outWifi !== 'GPS' && d.outWifi, tag = function (w) { return w === 'OK' ? '' : own; };
        return a && b ? (a === b ? '上、下班' + tag(a) : '上班' + tag(a) + '、下班' + tag(b)) : a ? '上班' + tag(a) : b ? '下班' + tag(b) : '';
      };
      list.forEach(function (x) {
        rows.push([x.staff, x.date, wd(x.date), x.inTime + (x.inFix ? '（補登）' : ''), (x.next ? '翌日 ' : '') + x.outTime + (x.outFix ? '（補登）' : ''), wf(x), gp(x), noteText(x)]);
        (x.more || []).forEach(function (y) { rows.push([x.staff, x.date, wd(x.date), y.inTime + (y.inFix ? '（補登）' : ''), (y.next ? '翌日 ' : '') + y.outTime + (y.outFix ? '（補登）' : ''), wf(y), gp(y), ATT.segName(ATT.segNo(y)) + (y.pendingFix ? '、審核中' : '')]); });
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
  // 選日期後列出當天每一段（點了就是要補那一段）；全部打滿可以「加一段」
  function segPick(d, on) {
    var segs = d ? ATT.segsOf(d) : [], last = segs[segs.length - 1];
    if (!segs.length) segs = [{ seg: '1' }];
    var next = last && last.outTime && !last.next ? ATT.segNo(last) + 1 : 0;
    return segs.map(function (x) {
      var n = ATT.segNo(x), wait = (n > 1 ? d.more.filter(function (y) { return y.seg === x.seg; })[0] : d || {}).pendingFix;
      return '<button type="button" data-seg="' + n + '" class="' + (n === on ? 'on' : '') + '"><span>' + ATT.segName(n) + '</span><b>' + (x.inTime || '--:--') + ' – ' + (x.outTime || '--:--') + '</b>' + (wait ? '<em>審核中</em>' : '') + '</button>';
    }).join('') + (next ? '<button type="button" data-seg="' + next + '" class="add' + (next === on ? ' on' : '') + '">' + PLUS + '加一段</button>' : '');
  }
  function fixFields(d, withDate) {
    return (withDate ? '<label class="f" for="fxDate">日期</label><input class="input" type="date" id="fxDate" max="' + BM.today() + '" value="' + esc(d.date || '') + '"><div class="seg-list" id="fxSegs"></div>' : '') +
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
    // 下班比上班早（或只補下班、填清晨）＝翌日；第一段只到清晨 5:00 前
    var next = function () {
      var a = $('#fxUseIn', el).checked ? $('#fxTimeIn', el).value : d.segIn || '', b = $('#fxUseOut', el).checked ? $('#fxTimeOut', el).value : '';
      $('#fxNext', el).hidden = !(b && (d.seg ? (a ? b < a : b <= ATT.RULE.segEnd) : b < ATT.RULE.segEnd && (!a || b < a)));
    };
    // 換成另一段（日期改了、點了別段）
    var use = function (x) {
      Object.assign(d, x);
      ['In', 'Out'].forEach(function (k) {
        var c = $('#fxUse' + k, el), t = $('#fxTime' + k, el);
        c.checked = !!d['use' + k]; c.parentElement.classList.toggle('on', c.checked);
        t.value = d[k === 'In' ? 'inTime' : 'outTime'] || ''; t.disabled = !c.checked;
      });
      next();
    };
    if ($('#fxDate', el)) {
      var load = function () {
        loadDay(el, 'fxDate', function (day) {
          var touched = d.date === $('#fxDate', el).value && d.on, segs = day ? ATT.segsOf(day) : [];
          var miss = segs.filter(function (x) { return !x.inTime || !x.outTime; })[0];
          var draw = function (n) {
            $('#fxSegs', el).innerHTML = segPick(day, n);
            $$('[data-seg]', el).forEach(function (b) { b.onclick = function () { pick(+b.dataset.seg); }; });
          };
          var pick = function (n) {
            var x = segs.filter(function (y) { return ATT.segNo(y) === n; })[0] || { seg: String(n), inTime: '', outTime: '' };
            d.on = n; draw(n);
            var p = segPrefill($('#fxDate', el).value, x);
            // 還沒有的那一段：上下班都要補；已經打過的時間先顯示出來
            use(Object.assign(p, { inTime: x.inTime || '', outTime: x.outTime || '', useOut: p.useOut || (!x.inTime && !x.outTime) }));
          };
          if (touched) draw(d.on); else pick(ATT.segNo(miss || segs[segs.length - 1]));
        });
      };
      $('#fxDate', el).onchange = function () { d.on = 0; load(); };
      load();
    }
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
      var data = { date: date, inTime: $('#fxUseIn', el).checked ? $('#fxTimeIn', el).value : '', outTime: $('#fxUseOut', el).checked ? $('#fxTimeOut', el).value : '', reason: $('[data-why="other"]', el).checked ? $('#fxReason', el).value.trim() : FORGOT, seg: d.seg || '' };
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
    var m = BM.modal('<h2>申請補登・' + md(d.date) + '（' + wd(d.date) + '）' + (ATT.segNo(d) > 1 ? ' ' + ATT.segName(ATT.segNo(d)) : '') + '</h2>' + fixFields(d, false));
    bindFix(m.el, d, edit, function (res) { m.close(); if (after) after(res); });
  }
  // 休假申請 → 補登打卡
  function fixForm(el) {
    var d = { date: BM.today(), useIn: false, useOut: false, inTime: '', outTime: '', reason: '' };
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
    body.innerHTML = BM.tabs(types, S.applyType, 'type') + '<div class="bk-panel att-form at-' + S.applyType + '"><div id="attForm"></div></div>' +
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
    if (mine && res.id) BM.cache(key('reqs'), (res.also ? [res.also] : []).concat([res], mine.filter(function (x) { return x.id !== res.id; })));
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
      '<div class="fg"><div class="lv-when"><div><label class="f" for="lvFromD">開始</label><div class="att-dt"><input class="input" type="date" id="lvFromD" value="' + esc(d.fromDate) + '">' + leaveTime('lvFromT', d.fromTime) + '</div></div>' +
      '<div><label class="f" for="lvToD">結束</label><div class="att-dt"><input class="input" type="date" id="lvToD" value="' + esc(d.toDate) + '">' + leaveTime('lvToT', d.toTime) + '</div></div></div>' +
      '<div class="fr"><label class="f">共</label><div class="att-total" id="lvTotal"></div></div></div>' +
      '<div class="fg"><div class="fr"><label class="f" for="lvReason">原因</label><input class="input" id="lvReason" maxlength="200" value="' + esc(d.reason || '') + '"></div>' +
      '<div class="fr"><label class="f">附件</label><div class="att-files" id="lvFiles"></div></div></div>' +
      '<div class="btn-row sub-row"><button class="btn" id="lvOk">送出</button></div>';
    bindEditCancel(el);
    var drawFiles = function () {
      $('#lvFiles', el).innerHTML = files.map(BM.fileChip).join('') + (files.length < 5 ? '<label class="file-add">＋ 上傳檔案或照片<input type="file" id="lvPick" accept="' + BM.FILE_ACCEPT + '" multiple hidden></label>' : '');
      BM.bindChips($('#lvFiles', el), files);
      $$('[data-rm]', el).forEach(function (x) { x.onclick = function () { files.splice(+x.dataset.rm, 1); drawFiles(); }; });
      var pick = $('#lvPick', el);
      if (pick) pick.onchange = async function () {
        var list = Array.prototype.slice.call(pick.files, 0, 5 - files.length);
        for (var i = 0; i < list.length; i++) { try { files.push(BM.keepLocal(await uploadFile(list[i]), list[i])); } catch (e) { } } // 原因已經跳出來；其他檔案照傳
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
      var hold = x && !tt.relation ? (x.pending || 0) + (t === 'personal' ? (bal.family || {}).pending || 0 : 0) : 0; // 審核中的另外寫在括號裡
      var rem = x && x.remaining !== null ? x.remaining + hold : null, period = x ? x.period : '';
      if (tt.relation) { var rel = b.types.funeral.filter(function (f) { return f.key === $('#lvRel', el).value; })[0]; rem = rel ? rel.days * 480 : null; }
      if (tt.event) {
        var w = ATT.eventWindow(t, $('#lvEv', el).value);
        period = w ? w.to.replace(/-/g, '/') + ' 前' : '';
      }
      $('#lvBal', el).innerHTML = rem !== null && rem !== undefined ? '<b>' + esc(ATT.fmtDays(rem)) + '</b>' + (hold ? '<i>（−' + esc(ATT.fmtDays(hold)) + '）</i>' : '') + (period ? '<span>' + esc(period) + '</span>' : '') : '<span class="muted">—</span>';
      var fd = $('#lvFromD', el).value, td = $('#lvToD', el).value;
      if (td < fd) { $('#lvToD', el).value = fd; td = fd; }
      var mins = fd && td ? ATT.leaveMinutes(fd, $('#lvFromT', el).value, td, $('#lvToT', el).value, function (dd) { var w = ATT.weekday(dd); return !!tt.calendar || (w !== 0 && w !== 6); }) : 0;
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
  // 上傳一個附件（照片、PDF、Word、Excel）
  async function uploadFile(file) {
    await BM.checkFile(file, 'att');
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () {
        var b64 = String(r.result).split(',')[1];
        api('attUpload', { name: file.name, mimeType: BM.mimeOf(file), base64: b64 }).then(resolve, reject);
      };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  // 某一天的打卡：先用暫存的月份資料，背景抓一次最新的（剛打完卡就來申請）；cb(那一天的資料或 null, 是不是背景更新)
  async function loadDay(el, id, cb) {
    var val = function () { var x = el.isConnected && $('#' + id, el); return x ? x.value : ''; }, date = val();
    if (!date) return;
    var ym = date.slice(0, 7), k = key('m_me_' + ym);
    var get = function () { return BM.api('attMonth', { token: token(), ym: ym, staffId: '' }); };
    var show = function (m, again) { if (val() === date) cb(m.days.filter(function (x) { return x.date === date; })[0] || null, again); };
    var m = BM.cached(k), old = !!m, mine = BM.cached(key('reqs')) ? null : api('attMyReqs', {}, { silent: true });
    if (!m) { m = await BM.run(get, { silent: true }); BM.cache(k, m); }
    if (mine) BM.cache(key('reqs'), await mine);
    show(m, false);
    if (old) BM.refresh(k, get).then(function () { show(BM.cached(k), true); }, function () { });
  }
  // 加班預設的時間：滿 9 小時以後（休假日從上班卡）到下班卡，每一段一列，扣掉已經申請過的（審核中也算）
  function otRows(date, day, skipId) {
    var near = {}, live = (BM.cached(key('reqs')) || []).filter(function (r) { return r.id !== skipId && (r.status === 'approved' || r.status === 'pending'); });
    near[date] = 0; near[ATT.addDays(date, 1)] = 1440; near[ATT.addDays(date, -1)] = -1440; // 前一天、隔天的單也要扣（加班可能跨日）
    var of = function (type) { return live.filter(function (r) { return r.type === type; }).map(function (r) { return r.pendingData || r.data; }); };
    var taken = [];
    of('ot').forEach(function (x) {
      if (near[x.date] === undefined) return;
      (x.items || [x]).forEach(function (y) { taken.push([ATT.toMin(y.from) + (y.fromNext ? 1440 : 0) + near[x.date], ATT.toMin(y.to) + (y.toNext ? 1440 : 0) + near[x.date]]); });
    });
    var leaves = of('leave').filter(function (x) { return x.fromDate <= date && x.toDate >= date; }).map(function (x) { return { from: x.fromDate === date ? x.fromTime : '09:00', to: x.toDate === date ? x.toTime : '18:00' }; });
    return day ? ATT.otFree(day, leaves, taken).map(function (x) { return { from: ATT.fmtMin(x[0] % 1440), to: ATT.fmtMin(x[1] % 1440), comp: true }; }) : [];
  }
  // 當天每一段打卡、時數；好幾段才有小計（包含中午寫 −1，寫在最後的時數）
  function punchLines(day) {
    var segs = day ? ATT.segsOf(day) : [], g = day ? ATT.rangesOf(day) : [];
    if (!segs.length) return '<div class="pl-row"><span>沒有打卡</span></div>';
    var sum = g.reduce(function (n, x) { return n + x[1] - x[0]; }, 0), lunch = ATT.lunchOf(g), one = segs.length === 1;
    return segs.map(function (x) {
      var r = x.inTime && x.outTime ? ATT.rangesOf({ more: [x] })[0] : null;
      return '<div class="pl-row"><span>' + ATT.segName(ATT.segNo(x)) + '</span><b>' + (x.inTime || '--:--') + ' – ' + (x.next ? '翌日 ' : '') + (x.outTime || '--:--') + '</b><em>' + (r ? ATT.fmtHr(r[1] - r[0], one ? lunch : 0) : '') + '</em></div>';
    }).join('') + (!one && g.length ? '<div class="pl-row sum"><span>小計</span><b></b><em>' + ATT.fmtHr(sum, lunch) + '</em></div>' : '');
  }
  // 加班：選日期後列出當天每一段打卡，下面一列一段加班時間，各自選換補休或加班費（送出時自動分成兩張單）
  function otForm(el) {
    var d = S.edit ? (S.edit.pendingData || S.edit.data) : { date: BM.today() };
    var rows = S.edit ? (d.items || [d]).map(function (x) { return { from: x.from, to: x.to, comp: !!d.comp }; }) : null, touched = !!rows, day = null;
    el.innerHTML = editNote() + '<label class="f" for="otDate">日期</label><input class="input" id="otDate" type="date" max="' + BM.today() + '" value="' + esc(d.date) + '">' +
      '<label class="f">當天打卡</label><div class="pl" id="otPunch">—</div><label class="f">加班時間</label><div id="otRows"></div>' +
      '<button type="button" class="row-add" id="otAdd">' + PLUS + '加一列</button>' +
      '<div class="btn-row sub-row"><button class="btn" id="otOk">送出</button></div>';
    bindEditCancel(el);
    var calc = function () {
      rows.forEach(function (x, i) {
        var f = day && x.from && x.to ? ATT.otFit(day, x.from, x.to) : null;
        $('[data-hr="' + i + '"]', el).textContent = f ? ATT.fmtHr(f[1] - f[0], ATT.lunchOf([f])) : '—';
        ['from', 'to'].forEach(function (k, j) { $('[data-nx="' + k + i + '"]', el).hidden = !(f && f[j] >= 1440); });
      });
    };
    var draw = function () {
      $('#otRows', el).innerHTML = rows.map(function (x, i) {
        var t = function (k, label) { return '<span class="ot-t">' + BM.timeInput('data-ot="' + k + i + '" aria-label="' + label + '"', x[k]) + '<small data-nx="' + k + i + '" hidden>翌日</small></span>'; };
        return '<div class="ot-row"><div class="ot-a">' + t('from', '開始') + '<i>–</i>' + t('to', '結束') + (rows.length > 1 ? '<button type="button" class="ot-x" data-del="' + i + '" aria-label="刪除">×</button>' : '') + '</div>' +
          '<div class="ot-b"><b data-hr="' + i + '">—</b><div class="att-seg"><button type="button" data-comp="1" data-i="' + i + '" class="' + (x.comp ? 'on' : '') + '">補休</button><button type="button" data-comp="0" data-i="' + i + '" class="' + (x.comp ? '' : 'on') + '">加班費</button></div></div></div>';
      }).join('');
      rows.forEach(function (x, i) { ['from', 'to'].forEach(function (k) { $('[data-ot="' + k + i + '"]', el).onchange = function () { x[k] = this.value; touched = true; calc(); }; }); });
      $$('[data-del]', el).forEach(function (b) { b.onclick = function () { rows.splice(+b.dataset.del, 1); touched = true; draw(); }; });
      $$('[data-comp]', el).forEach(function (b) { b.onclick = function () { rows[+b.dataset.i].comp = b.dataset.comp === '1'; touched = true; $$('[data-i="' + b.dataset.i + '"]', el).forEach(function (y) { y.classList.toggle('on', y === b); }); }; });
      calc();
    };
    var fill = function () {
      if (!touched) { rows = otRows($('#otDate', el).value, day, ''); if (!rows.length) rows = [{ from: '', to: '', comp: true }]; }
      $('#otPunch', el).innerHTML = punchLines(day);
      draw();
    };
    // 打卡或申請紀錄更新了：自己改過的不動，還是自動帶入的就重算
    S.otSync = function () { if (el.isConnected && rows && !BM.userBusy()) fill(); };
    var load = function () { loadDay(el, 'otDate', function (x, again) { day = x; if (again) S.otSync(); else fill(); }); };
    $('#otDate', el).onchange = function () { touched = false; load(); };
    $('#otAdd', el).onclick = function () { if (!rows) return; rows.push({ from: '', to: '', comp: rows[rows.length - 1].comp }); touched = true; draw(); };
    if (!rows) rows = [{ from: '', to: '', comp: true }];
    draw(); load();
    $('#otOk', el).onclick = async function () {
      var use = rows.filter(function (x) { return x.from || x.to; });
      if (!use.length) return BM.toast('請填寫加班時間', true);
      afterSave(await api('attSaveOt', { id: S.edit ? S.edit.id : '', data: { date: $('#otDate', el).value, rows: use } }));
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
  // 審核時看的內容（系統幫忙檢查，核准或退件由人按）：申請的時間 → 當天打卡 → 本月加班、剩餘、其他申請
  function checkHtml(c) {
    var hr = function (x) { return x ? '<em' + (x.warn ? ' class="aq-bad"' : '') + '>' + esc(x.hr) + (x.max ? '<s> / ' + x.max + '</s>' : '') + '</em>' : '<em></em>'; };
    var row = function (l, b, x, cls) { return '<div class="aq-r' + (cls ? ' ' + cls : '') + '"><span>' + esc(l) + '</span><b>' + esc(b || '') + '</b>' + hr(x) + '</div>'; };
    var none = function (l, t) { return '<div class="aq-r"><span>' + l + '</span><b><s>' + t + '</s></b><em></em></div>'; };
    var a = c.ap, x = c.after;
    var top = '<div class="aq-ap' + (a.multi ? ' multi' : '') + '">' + (a.multi ? '' : '<p>' + a.date + '<i' + (a.off ? ' class="aq-bad"' : '') + '>' + esc(a.kind) + '</i></p>') +
      a.rows.map(function (y) { return '<div><b>' + esc(y[0]) + '</b><em>' + esc(y[1]) + '</em></div>'; }).join('') + (a.total ? '<div class="aq-sum"><span>小計</span><em>' + a.total + '</em></div>' : '') + '</div>';
    var days = c.days ? c.days.map(function (d) {
      if (d.off) return '<div class="aq-off">' + d.date + '　' + esc(d.kind) + '</div>';
      return '<div class="aq-day"><span>' + d.date + '<small>' + esc(d.kind) + '</small></span><div>' + d.rows.map(function (y) { return '<p><b>' + esc(y[0]) + '</b><em>' + esc(y[1]) + '</em></p>'; }).join('') +
        (d.sum ? '<p class="aq-sum"><b>小計</b>' + hr(d.sum) + '</p>' : '') + '</div></div>';
    }).join('') : (c.rows.length ? c.rows.map(function (y) { return row(y.name, y.time, y); }).join('') : none('打卡', '還沒打卡')) + (c.sum ? row('小計', '', c.sum, 'aq-sum') : '') +
      (x ? row(x.name, (x.seg ? x.seg + ' ' : '') + x.time, x, 'aq-fx') + (x.sum ? row('小計', '', x.sum, 'aq-sum') : '') : '');
    var oth = c.others.map(function (o, i) {
      return '<div class="aq-r"><span>' + (i ? '' : '其他申請') + '</span><b>' + esc(o.name) + '<small class="' + (o.ok ? 'aq-ok' : 'aq-wait') + '">' + (o.ok ? '已核准' : '審核中') + '</small></b><em></em></div>' +
        o.rows.map(function (y) { return row('', y[0], { hr: y[1] }); }).join('');
    }).join('') || none('其他申請', '沒有');
    return top + '<div class="aq"><div class="aq-g">' + days + '</div><div class="aq-g">' + c.more.map(function (y) { return row(y.name, '', y, 'aq-key'); }).join('') + oth + '</div></div>';
  }
  // 申請單內容：自己的可以修改、取消；審核人可以核准、退件
  function openReq(r, onDone) {
    if (!r) return;
    var canEdit = r.mine && r.status !== 'cancelled' && r.mode !== 'cancel';
    var canCancel = r.mine && ['pending', 'approved', 'rejected'].indexOf(r.status) >= 0 && r.mode !== 'cancel';
    var chk = r.canDecide && r.check;
    var m = BM.modal('<div class="rq-h m-only"><i>' + esc(String(r.staff || '').charAt(0)) + '</i><div><b>' + esc(String(r.short || '').replace(/^\d\d\/\d\d /, '') || r.title) + '</b><span>' + esc(r.staff || '') + '</span></div>' + statusChip(r) + '</div>' +
      '<h2 class="d-only">' + esc((r.mine ? '' : r.staff + '・') + r.title) + ' ' + statusChip(r) + '</h2>' +
      (chk ? checkHtml(r.check) : '<div class="att-req-main">' + esc(r.summary) + '</div>') +
      ((r.pendingData || r.data || {}).reason ? '<div class="' + (chk ? 'aq-why' : 'small muted') + '">' + esc((r.pendingData || r.data).reason) + '</div>' : '') +
      (((r.pendingData || r.data || {}).files || []).length ? '<label class="f">附件</label><div class="att-thumbs" id="rqFiles">' + (r.pendingData || r.data).files.map(function (f) { return BM.fileThumb(f, 'data-fid="' + esc(f.id) + '"'); }).join('') + '</div>' : '') +
      (r.auto || chk ? '' : BM.steps(r.steps)) + notesHtml(r) +
      (r.canDecide ? '<label class="f" for="rqNote">備註</label><textarea class="input aq-note" id="rqNote" rows="1" maxlength="200">' + esc(chk ? r.check.note : '') + '</textarea>' +
        '<div class="aq-btns">' + (r.mine && !r.mode ? '<button class="btn ghost" id="rqCancel">取消申請</button><button class="btn ghost" id="rqEdit">修改</button>' : '<button class="btn danger" id="rqNo">退件</button>') + '<button class="btn" id="rqOk">核准</button></div>' :
        (canEdit || canCancel ? '<div class="btn-row">' + (canCancel ? '<button class="btn ghost" id="rqCancel">' + (r.mode === 'edit' ? '撤回修改' : '取消申請') + '</button>' : '') +
          (canEdit ? '<button class="btn" id="rqEdit">修改</button>' : '') + '</div>' : '')));
    var el = m.el, nt = $('#rqNote', el);
    if (nt) { // 備註自動變高
      var fit = function () { nt.style.height = 'auto'; nt.style.height = nt.scrollHeight + 2 + 'px'; };
      nt.oninput = fit; fit(); setTimeout(fit, 60);
    }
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

  // ======================= 查詢工具 =======================
  var TOOLS = [
    ['現行法規', '#/attendance/law', 'rules'],
    ['特休試算', '#/attendance/annual', 'calc']
  ];
  function renderTools(body) {
    body.innerHTML = '<div class="tl-grid">' + TOOLS.map(function (x) {
      return '<a class="card case-link" href="' + x[1] + '"><span class="cl-ic">' + (x[2] === 'calc' ? CALC : BM.icon(x[2])) + '</span><b>' + x[0] + '</b><span class="go">›</span></a>';
    }).join('') + '</div>';
  }
  var CALC = '<svg class="nic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01"/></svg>';

  // ======================= 特休試算 =======================
  function renderAnnual(body) {
    var c = { hire: (BM.memCached('meInfo') || {}).hireDate || '', type: 'cal', year: Number(BM.today().slice(0, 4)) };
    var opt = function () {
      var y = Number(BM.today().slice(0, 4)), a = Math.max(2018, Number(c.hire.slice(0, 4)) || y), o = '';
      if (c.year < a) c.year = a;
      for (var i = a; i <= Math.max(y, a) + 5; i++) o += '<option' + (i === c.year ? ' selected' : '') + '>' + i + '</option>';
      return o;
    };
    var sl = function (d) { return d.replace(/-/g, '/'); };
    var num = function (x) { return String(Math.round(x * 10) / 10); };
    var draw = function () {
      $('#anYear', body).innerHTML = opt();
      $$('[data-an]', body).forEach(function (b) { b.classList.toggle('on', b.dataset.an === c.type); });
      var l = !c.hire ? [] : c.type === 'cal' ? ATT.annualPlan(c.hire, c.year) : ATT.annualYear(c.hire, c.year);
      var sum = l.reduce(function (t, x) { return t + x.days; }, 0);
      $('#anOut', body).innerHTML = !c.hire ? '' : '<div class="card an-out">' + (l.map(function (x) {
        return '<div class="an-r"><span>' + (x.n ? '滿 ' + x.n + ' 年' : '滿 6 個月') + '<small>' + sl(x.from) + '–' + (c.type === 'cal' ? sl(x.to).slice(5) : sl(x.to)) + '</small></span><b>' + num(x.days) + ' 天<i>（' + num(x.days * 8) + ' hr）</i></b></div>';
      }).join('') || '<div class="an-r"><span>還沒滿 6 個月</span><b>0 天</b></div>') + (c.type === 'cal' && l.length ? '<div class="an-r an-sum"><span>' + c.year + ' 年特休</span><b>' + num(sum) + ' 天<i>（' + num(sum * 8) + ' hr）</i></b></div>' : '') + '</div>';
    };
    body.innerHTML = '<div class="card"><div class="row2 an-in"><div><label class="f" for="anHire">到職日</label><input class="input" type="date" id="anHire" value="' + esc(c.hire) + '"></div>' +
      '<div><label class="f" for="anYear">年度</label><select class="input" id="anYear"></select></div></div>' +
      '<div class="att-seg an-seg"><button type="button" data-an="cal">曆年制</button><button type="button" data-an="ann">週年制</button></div></div><div id="anOut"></div>' +
      '<a class="lw-src" href="https://calcr2.mol.gov.tw/RestDays" target="_blank" rel="noopener">勞動部特休試算 ›</a>';
    $('#anHire', body).onchange = function () { c.hire = this.value; draw(); };
    $('#anYear', body).onchange = function () { c.year = Number(this.value); draw(); };
    $$('[data-an]', body).forEach(function (b) { b.onclick = function () { c.type = b.dataset.an; draw(); }; });
    draw();
    // 先帶入自己的到職日；還沒拿到就自己選了，不蓋掉
    if (!BM.memCached('meInfo')) BM.run(function () { return BM.api('meInfo', { token: token() }); }, { silent: true }).then(function (d) {
      var h = $('#anHire', body);
      BM.memCache('meInfo', d);
      if (!h || c.hire || !d.hireDate) return;
      c.hire = h.value = d.hireDate;
      draw();
    }, function () {});
  }

  // ======================= 現行法規 =======================
  // 每年 1/1、7/1 對一次全國法規資料庫和勞動部；有改就改這裡、確認日期，和 att-core.js 的假別天數
  // [假別, 法條, [[條件, 天數, 換算時數, 薪水, 補充]], 使用期限]
  var LAW_AT = '2026/12/30';
  var LAWS = [
    ['特休', '勞基法 第 38 條第 1 項', [['滿 6 個月', '3 天', '24 hr', '全薪', ''], ['滿 1 年', '7 天', '56 hr', '全薪', ''], ['滿 2 年', '10 天', '80 hr', '全薪', ''], ['滿 3 年', '14 天', '112 hr', '全薪', ''], ['滿 5 年', '15 天', '120 hr', '全薪', ''], ['滿 10 年', '每年加 1 天', '8 hr', '全薪', '最多 30 天（240 hr）']], '當年 12/31 前。雙方同意可延到隔年，沒休完發薪水（第 38 條第 4 項）'],
    ['補休', '勞基法 第 32 條之 1 第 1 項', [['加班 1 hr', '1 hr', '', '全薪', '']], '當年 12/31 前，沒休完發加班費（第 2 項）'],
    ['事假', '勞工請假規則 第 7 條第 1 項', [['一年', '14 天', '112 hr', '不給薪', '']], '每年 1/1–12/31'],
    ['家庭照顧假', '性別平等工作法 第 20 條第 1 項', [['一年', '7 天', '56 hr', '不給薪', '算在事假 14 天內']], '每年 1/1–12/31'],
    ['病假', '勞工請假規則 第 4 條第 1 項', [['沒住院，一年', '30 天', '240 hr', '半薪', ''], ['住院，兩年合計', '1 年', '', '30 天內半薪', '含沒住院的天數']], '每年 1/1–12/31'],
    ['生理假', '性別平等工作法 第 14 條第 1 項', [['每月', '1 天', '8 hr', '半薪', '一年超過 3 天算病假']], '當月用完'],
    ['婚假', '勞工請假規則 第 2 條', [['結婚', '14 天', '112 hr', '全薪', '']], '登記日前 10 天起 3 個月內，公司同意可到 1 年'],
    ['喪假', '勞工請假規則 第 3 條', [['父母、配偶', '8 天', '64 hr', '全薪', '含養父母、繼父母'], ['祖父母、子女、配偶的父母', '6 天', '48 hr', '全薪', ''], ['曾祖父母、兄弟姊妹、配偶的祖父母', '3 天', '24 hr', '全薪', '']], '法規沒寫，公司訂 100 天內'],
    ['產假', '性別平等工作法 第 15 條第 1 項', [['生產', '14 週', '', '全薪', '到職未滿 6 個月半薪（勞基法 第 50 條第 2 項）'], ['流產，懷孕滿 3 個月', '4 週', '', '全薪', '到職未滿 6 個月半薪（勞基法 第 50 條第 2 項）'], ['流產，懷孕 2–3 個月', '2 週', '', '法規沒寫明', ''], ['流產，懷孕未滿 2 個月', '10 天', '', '法規沒寫明', '']], '連續請完，假日也算'],
    ['產檢假', '性別平等工作法 第 15 條第 5 項', [['懷孕', '7 天', '56 hr', '全薪', '']], '懷孕期間，沒請完併入產假'],
    ['陪產檢及陪產假', '性別平等工作法 第 15 條第 6 項', [['配偶懷孕、生產', '14 天', '112 hr', '全薪', '']], '陪產檢在懷孕期間，陪產在生產前後 60 天內'],
    ['育兒假', '性別平等工作法 第 16 條之 1 第 2 項', [['每個 8 歲以下子女', '60 天', '', '可申請津貼', '到職滿 6 個月']], '子女滿 9 歲前'],
    ['公假', '勞工請假規則 第 8 條', [['依法令規定', '依需要', '', '全薪', '']], '依公假日期'],
    ['公傷病假', '勞工請假規則 第 6 條', [['職業災害', '依需要', '', '全額補償', '勞基法 第 59 條']], '治療、休養期間'],
    ['歲時祭儀假', '紀念日及節日實施條例 第 6 條第 1 項', [['原住民同事，一年', '3 天', '24 hr', '全薪', '']], '當年公告的祭儀日期內']
  ];
  function renderLaw(body) {
    body.innerHTML = '<div class="lw-at">' + LAW_AT + ' 更新</div><div class="lw-grid">' + LAWS.map(function (x) {
      return '<div class="card lw"><h4>' + x[0] + '<small>' + x[1] + '</small></h4>' + x[2].map(function (r) {
        return '<div class="lw-r"><span>' + r[0] + '</span><b>' + r[1] + (r[2] ? '<i>（' + r[2] + '）</i>' : '') + '</b><em>' + r[3] + '</em>' + (r[4] ? '<small>' + r[4] + '</small>' : '') + '</div>';
      }).join('') + '<div class="lw-e"><span>使用期限</span><p>' + x[3] + '</p></div></div>';
    }).join('') + '</div><a class="lw-src" href="https://laws.mol.gov.tw/" target="_blank" rel="noopener">勞動部法規原文 ›</a>';
  }

  // ======================= 工作日曆（HR） =======================
  // ======================= 出勤設定（HR）：工作日曆、假別額度 =======================
  function renderSettings(body) {
    S.setSeg = S.setSeg || 'cal';
    body.innerHTML = BM.tabs([['cal', '工作日曆'], ['quota', '休假額度'], ['loc', '辦公室']], S.setSeg, 'seg', 'set4') + '<div id="setBody" class="bk-panel"></div>';
    $$('[data-seg]', body).forEach(function (b) { b.onclick = function () { S.setSeg = b.dataset.seg; renderSettings(body); }; });
    if (S.setSeg === 'quota') return renderQuota($('#setBody', body));
    if (S.setSeg === 'loc') return renderLoc($('#setBody', body));
    return renderCalendar($('#setBody', body));
  }
  // 辦公室：HR 用手機連上公司 WiFi，在辦公室按「讀取」，再加入（位置和網路一起）；畫面上沒有座標也沒有 IP
  var NW_REGION = { '北': '北區', '中': '中區', '南': '南區' };
  function nwSeg(cur) {
    return '<div class="att-seg">' + ATT.NET.regions.map(function (r) { return '<button type="button" data-nr="' + r + '" class="' + (r === cur ? 'on' : '') + '">' + NW_REGION[r] + '</button>'; }).join('') + '</div>';
  }
  var NW_PEN = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
  var NW_BIN = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg>';
  async function renderLoc(el) {
    if (!el.firstChild) el.innerHTML = BM.skel();
    var r = await BM.run(function () { return BM.api('attLocGet', { token: token() }); }, { silent: true, report: true });
    if (alive() && el.isConnected) drawLoc(el, r);
  }
  function drawLoc(el, r) {
    var both = r.cur === 'in' && r.net === 'in', add = !both && /^(in|out)$/.test(r.cur) && /^(in|out)$/.test(r.net);
    var st = r.curRegion || S.nwRegion || String(S.me.region || '').charAt(0);
    S.nwRegion = ATT.NET.regions.indexOf(st) >= 0 ? st : '北';
    var chip = function (icon, v, name, region) {
      return v === 'in' ? '<span class="net y">' + icon + esc(name || NW_REGION[region]) + '</span>'
        : '<span class="net">' + icon + ({ out: '還沒加入', denied: '沒有允許定位', vague: '不夠準，請再讀取' }[v] || '查不到') + '</span>';
    };
    var row = function (t, icon, n) {
      return '<div class="nw-row"><div class="grow"><div class="nw-nm">' + icon + '<span>' + esc(n.name || NW_REGION[n.region]) + '</span><button type="button" class="nw-ic" data-nn="' + t + '" data-id="' + esc(n.id) + '" aria-label="改名稱">' + NW_PEN + '</button></div><small>' + md(n.at) + ' 加入，最近打卡 ' + (n.last ? md(n.last) : '—') + '</small></div><button type="button" class="nw-ic" data-nx="' + t + '" data-id="' + esc(n.id) + '" aria-label="移除">' + NW_BIN + '</button></div>';
    };
    var inG = function (list, g) { return list.filter(function (n) { return n.region === g; }); };
    el.innerHTML = '<div class="card"><div class="nw-now"><b>目前</b>' + (r.cur ? '<span class="nw-two">' + chip(PIN, r.cur, r.curName, r.curRegion) + (r.net ? chip(WIFI, r.net, r.netName, r.netRegion) : '') + '</span>' : '') + '<button type="button" class="btn ghost small" id="lcRe">↻ 讀取</button></div>' +
      (add ? '<div class="nw-add">' + nwSeg(S.nwRegion) + '<input class="input" id="lcName" maxlength="20" placeholder="名稱" aria-label="名稱" value="' + esc(S.lcName || r.curName || '') + '"><button type="button" class="btn" id="lcAdd">加入這個辦公室</button></div>' : '') + '</div>' +
      '<div class="card"><p class="nw-h">使用辦公室打卡</p>' + ATT.NET.regions.map(function (g) {
        var a = inG(r.spots, g), b = inG(r.nets, g), on = !!r.on[g];
        return '<div class="nw-reg"><div class="nw-sw"><b>' + NW_REGION[g] + '</b><button type="button" class="sw' + (on ? ' on' : '') + '" data-lo="' + g + '" role="switch" aria-checked="' + on + '" aria-label="' + NW_REGION[g] + '使用辦公室打卡"' + (a.length && b.length ? '' : ' disabled') + '></button></div>' +
          (a.map(function (n) { return row('Loc', PIN, n); }).concat(b.map(function (n) { return row('Net', WIFI, n); })).join('') || '<div class="nw-row"><small>還沒加入</small></div>') + '</div>';
      }).join('') + '</div>' +
      (r.seen.length ? '<div class="card"><p class="nw-h">沒認出的網路</p>' + r.seen.map(function (x) {
        return '<div class="nw-row"><div class="grow">' + md(x.at.slice(0, 10)) + ' ' + esc(x.at.slice(11, 16)) + '<small>' + esc(x.who.join('、')) + '</small></div><button type="button" class="btn small" data-ns="' + esc(x.id) + '">加入</button></div>';
      }).join('') + '</div>' : '');
    // 改了設定，「目前」要重新讀取才準，先收起來；只有開關不影響
    var act = async function (action, data, ok) {
      var n = await BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data)); });
      BM.toast(ok);
      if (action === 'attLocOn') ['cur', 'curName', 'curRegion', 'net', 'netName', 'netRegion'].forEach(function (k) { n[k] = r[k]; });
      if (el.isConnected) drawLoc(el, n);
    };
    // 讀取、加入都用當下的位置和網路（不用上次讀到的，免得人已經到別的地方）
    var read = function (action, data) {
      return BM.run(async function () {
        var here = await office();
        if (!here.bad) return BM.api(action, Object.assign({ token: token() }, here, data));
        if (action !== 'attLocGet') throw new Error(LOC_BAD[here.bad].replace('。', '，請再試一次'));
        return Object.assign({}, r, { cur: here.bad, net: '', curRegion: '' });
      }, { read: action === 'attLocGet' });
    };
    var regionBind = function (root) {
      $$('[data-nr]', root).forEach(function (b) { b.onclick = function () { S.nwRegion = b.dataset.nr; $$('[data-nr]', root).forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
    };
    regionBind(el);
    $('#lcRe', el).onclick = async function () { var n = await read('attLocGet'); if (el.isConnected) drawLoc(el, n); };
    if ($('#lcAdd', el)) {
      $('#lcName', el).oninput = function () { S.lcName = this.value; }; // 讀取後重畫，打到一半的名字要留著
      $('#lcAdd', el).onclick = async function () {
        var n = await read('attLocAdd', { region: S.nwRegion, name: $('#lcName', el).value });
        S.lcName = '';
        BM.toast('已加入');
        if (el.isConnected) drawLoc(el, n);
      };
    }
    $$('[data-lo]', el).forEach(function (b) {
      b.onclick = function () { var g = b.dataset.lo; return act('attLocOn', { region: g, on: !r.on[g] }, NW_REGION[g] + (r.on[g] ? '已關閉' : '已開啟')); };
    });
    var LIST = { Loc: r.spots, Net: r.nets }, pickOf = function (b, t) { return LIST[t].filter(function (n) { return n.id === b.dataset.id; })[0]; };
    $$('[data-nn]', el).forEach(function (b) {
      b.onclick = function () {
        var t = b.dataset.nn, x = pickOf(b, t), title = t === 'Loc' ? '位置名稱' : '網路名稱';
        var m = BM.modal('<h2>' + title + '</h2><input class="input" id="nnName" maxlength="20" aria-label="' + title + '" value="' + esc(x.name || '') + '"><div class="btn-row sub-row"><button type="button" class="btn" id="nnOk">儲存</button></div>');
        $('#nnOk', m.el).onclick = async function () { await act('att' + t + 'Name', { id: x.id, name: $('#nnName', m.el).value }, '已儲存'); m.close(); };
      };
    });
    $$('[data-nx]', el).forEach(function (b) {
      b.onclick = async function () {
        var t = b.dataset.nx, x = pickOf(b, t), g = x.region, last = inG(LIST[t], g).length === 1;
        if (await BM.ask('移除' + (t === 'Loc' ? '位置' : '網路') + '「' + (x.name || NW_REGION[g]) + '」嗎？' + (last && r.on[g] ? '\n' + NW_REGION[g] + '會關閉辦公室打卡' : ''), { ok: '移除' })) await act('att' + t + 'Remove', { id: x.id }, '已移除');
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
  // 假別額度：依人員（一個人的所有假）或依假別（一種假的所有人）
  function renderQuota(el) {
    S.qMode = S.qMode || 'person';
    el.innerHTML = BM.tabs([['person', '依人員'], ['type', '依假別']], S.qMode, 'qm') + '<div id="qBody" class="bk-panel"></div>';
    $$('[data-qm]', el).forEach(function (b) { b.onclick = function () { S.qMode = b.dataset.qm; renderQuota(el); }; });
    return S.qMode === 'type' ? renderQuotaByType($('#qBody', el)) : renderQuotaByPerson($('#qBody', el));
  }
  var hrsOf = function (min) { return min ? String(Math.round(min / 6) / 10) : ''; };
  // 額度的寫法和特休試算一樣：16.9 天（135.2 hr）
  function daysHr(m) { return m ? Math.round(m / 4.8) / 100 + ' 天（' + Math.round(m / 0.6) / 100 + ' hr）' : '0'; }
  function quotaText(x) {
    if (x.key === 'funeral') return '依親屬 8／6／3 天\n（64／48／24 hr）';
    if (x.total === null) return '—';
    return (x.unit === 'month' ? '每月 ' : x.unit === 'event' ? '每次 ' : '') + daysHr(x.total) + (x.key === 'family' ? '\n併入事假' : '');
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
        if (x.closed) return '<tr class="na"><td>' + esc(p.staff) + '</td><td>' + esc((p.hireDate || '').replace(/-/g, '/')) + '</td><td colspan="3">第一次申請時開啟 ' + daysHr(x.legal * 480) + '</td><td>' + input + '</td></tr>';
        return '<tr><td>' + esc(p.staff) + '</td><td>' + esc((p.hireDate || '').replace(/-/g, '/')) + '</td><td>' + esc(quotaText(x)) + '</td><td>' + (x.unit === 'month' ? '本月 ' : '') + esc(daysHr(x.used)) + '</td>' +
          '<td><b>' + (x.remaining === null ? '—' : esc(daysHr(x.remaining))) + '</b></td><td>' + input + '</td></tr>';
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
      if (x.key === 'funeral') return '依親屬 8／6／3 天\n（64／48／24 hr）';
      if (x.total === null) return '—';
      return (x.unit === 'month' ? '每月 ' : x.unit === 'event' ? '每次 ' : '') + daysHr(x.total) + (x.key === 'family' ? '\n併入事假' : '');
    };
    $('#qTable', el).innerHTML = '<div class="card" style="padding:0;overflow:auto"><table class="grid q-t"><thead><tr><th>假別</th><th>額度</th><th>已用</th><th>剩餘</th><th>手動調整（小時）</th></tr></thead><tbody>' +
      r.balances.map(function (x) {
        if (x.closed) return '<tr class="na"><td>' + esc(x.name) + '</td><td colspan="3">第一次申請時開啟 ' + daysHr(x.legal * 480) + '</td><td><input class="input q-in" type="number" step="0.5" data-adj="' + x.key + '"></td></tr>';
        return '<tr><td>' + esc(x.name) + '</td><td>' + esc(quota(x)) + '</td><td>' + (x.unit === 'month' ? '本月 ' : '') + esc(daysHr(x.used)) + '</td>' +
          '<td><b>' + (x.remaining === null ? '—' : esc(daysHr(x.remaining))) + '</b></td>' +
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
    mount: mount, init: function (me) { S.me = me; }, tick: tick, todayCard: todayCard, officeDef: officeDef, punchButton: punchButton,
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
