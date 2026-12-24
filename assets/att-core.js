/* 寶漾行政系統：出勤規則核心
 * 網頁（測試模式）和後端共用同一份程式：後端的 gas/AttCore.gs 內容要和這個檔案完全相同。
 * 這裡只有規則與流程，不碰試算表或網頁畫面；存取資料由呼叫端提供（store、env）。 */
var ATT = (function () {
  // ---------------- 上下班規則 ----------------
  // 正常＝上下班相隔滿 9 小時（8 小時＋午休 1 小時），幾點上班、幾點下班都可以；上下班都打了才判斷。
  // 沒滿 9 小時：當天有審核中的假＝審核中；加上核准的假滿 9 小時＝已審核；其他＝異常。
  var RULE = {
    earliest: 7 * 60,        // 7:00 前打卡視為 7:00
    coreFrom: 9 * 60 + 30,   // 9:30
    coreTo: 18 * 60,         // 18:00
    workSpan: 9 * 60,        // 9 小時（含午休 1 小時）
    spanFrom: '2026-12-23',  // 這天起用「滿 9 小時」判斷；以前的日子照舊規則（涵蓋 9:30–18:00），不會突然改變
    lunchFrom: 12 * 60 + 30,
    lunchTo: 13 * 60 + 30,
    segEnd: '05:00',         // 下班可以跨午夜（一、二階段都一樣），清晨 5:00 前打的下班算開始那一天
    segMax: 12 * 60          // 二階段最長 12 小時（補登防打錯）
  };
  var KIND_LABEL = { 'in': '上班', out: '下班' };
  var TYPE_LABEL = { fix: '補登打卡', leave: '請假', ot: '加班' };
  // 各種申請單要經過哪幾關（hr＝HR、manager＝直屬主管、finance＝財務）
  var FLOWS = { fix: ['hr', 'manager'], leave: ['hr', 'manager', 'finance'], ot: ['hr', 'manager', 'finance'] };
  var STAGE_LABEL = { hr: 'HR', manager: '主管', finance: '財務' };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toMin(t) { if (!t) return null; var p = String(t).split(':'); return +p[0] * 60 + +p[1]; }
  function fmtMin(m) { if (m === null || m === undefined) return ''; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function fmtDur(m) { m = Math.max(0, Math.round(m)); var h = Math.floor(m / 60), r = m % 60; return (h ? h + ' 小時' : '') + (r || !h ? (h ? ' ' : '') + r + ' 分' : ''); }
  function weekday(date) { var p = date.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }
  function addDays(date, n) {
    var p = date.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function monthDays(ym) {
    var p = ym.split('-'), n = new Date(Date.UTC(+p[0], +p[1], 0)).getUTCDate(), out = [];
    for (var i = 1; i <= n; i++) out.push(ym + '-' + pad(i));
    return out;
  }
  // 最早可以下班的時間：9:30 前上班＝上班＋9 小時（最晚 18:00）；9:30 以後上班＝18:00
  // spanFrom 起＝上班＋9 小時（date；lv＝當天的假 [[開始分, 結束分]]，從請假開始起算，請到 18:00 就算到下班）
  // far＝過午夜才下班：可以超過 24:00（加班從這裡起算）
  function expectedOut(inMin, date, lv, far) {
    if (inMin === null || inMin === undefined) return null;
    if (date && date >= RULE.spanFrom) {
      var from = inMin, last = far ? 48 * 60 : 24 * 60 - 1;
      (lv || []).forEach(function (l) { from = Math.min(from, l[0]); if (l[1] >= RULE.coreTo) last = RULE.coreTo; });
      return Math.min(last, from + RULE.workSpan);
    }
    var s = Math.max(inMin, RULE.earliest);
    return s <= RULE.coreFrom ? Math.min(RULE.coreTo, s + RULE.workSpan) : RULE.coreTo;
  }

  // ---------------- 工作日 ----------------
  // cal：{ days: { 'yyyy-MM-dd': { off: true/false, name } }（政府辦公日曆）, overrides: [{ date, region: '全'/'北'/'中'/'南', off, note }] }
  function dayInfo(date, region, cal) {
    cal = cal || {};
    var ov = (cal.overrides || []).filter(function (o) { return o.date === date && !o.voided; });
    var mine = ov.filter(function (o) { return o.region === region; })[0] || ov.filter(function (o) { return o.region === '全'; })[0];
    if (mine) return { workday: !bool(mine.off), name: mine.note || (bool(mine.off) ? '停班' : '上班'), manual: true };
    var g = (cal.days || {})[date];
    if (g) return { workday: !g.off, name: g.name || '' };
    var wd = weekday(date);
    return { workday: wd !== 0 && wd !== 6, name: '' };
  }
  // 打卡的 WiFi 標記：'OK'＝系統確認過是公司網路、true＝以前自己勾的（沒檢查）、false＝沒有
  function wifiOf(p) { return p && p.wifi === 'OK' ? 'OK' : bool(p && p.wifi); }
  function bool(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

  // ---------------- 一天的出勤狀態 ----------------
  // 每天只有一個有效的上班卡和下班卡：同一種卡有好幾筆時，以最後建立的那筆為準
  // （打過就不能再打；補登核准後會蓋過原本的卡，取消補登就回到原本的卡）
  function effective(punches, kind) {
    var list = punches.filter(function (p) { return p.kind === kind; })
      .sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.time.localeCompare(b.time); });
    return list[list.length - 1] || null;
  }
  // 一段必須在班的時間 [from, to]，扣掉已涵蓋的區間（打卡、請假），回傳還缺的區段
  function gapsOf(from, to, covers) {
    var gaps = [[from, to]];
    covers.forEach(function (c) {
      var next = [];
      gaps.forEach(function (g) {
        if (c[1] <= g[0] || c[0] >= g[1]) { next.push(g); return; }
        if (c[0] > g[0]) next.push([g[0], c[0]]);
        if (c[1] < g[1]) next.push([c[1], g[1]]);
      });
      gaps = next;
    });
    return gaps.filter(function (g) { return g[1] > g[0]; });
  }

  // punches：當天這個人有效的打卡（{ time: 'HH:mm:ss', kind: 'in'/'out', source, createdAt }）
  // leaves：當天已核准的假（[{ from: 'HH:mm', to: 'HH:mm' }]；請假功能上線後才會有）
  // status：ok＝正常、abnormal＝異常、working＝今天還在上班中、none＝今天還沒打卡、off＝休假日
  // 二階段（同一天第二段上下班，打卡的 seg＝'2'）另外放在 seg2，不影響第一段的正常／異常
  function buildDay(date, punches, info, now, leaves) {
    var d = firstDay(date, punches.filter(function (p) { return !isSeg2(p); }), info, now, leaves);
    d.seg2 = secondSeg(date, punches.filter(isSeg2), now);
    return d;
  }
  function isSeg2(x) { return String(x && x.seg || '') === '2'; }
  // 二階段：下班時間比上班早＝翌日（next）；缺一張卡＝異常（今天、或翌日清晨 5:00 前還沒下班＝上班中）
  function secondSeg(date, punches, now) {
    var pin = effective(punches, 'in'), pout = effective(punches, 'out');
    if (!pin && !pout) return null;
    var open = pin && !pout && (date === now.date || (date === addDays(now.date, -1) && now.time < RULE.segEnd));
    return {
      inTime: pin ? pin.time.slice(0, 5) : '', outTime: pout ? pout.time.slice(0, 5) : '', next: !!(pin && pout && pout.time < pin.time),
      inFix: !!(pin && pin.source === 'fix'), outFix: !!(pout && pout.source === 'fix'), inWifi: wifiOf(pin), outWifi: wifiOf(pout),
      status: pin && pout ? 'ok' : open ? 'working' : 'abnormal'
    };
  }
  // 第一段的下班在翌日清晨：打卡看打的那天，補登看時間（比上班早、清晨 5:00 前）
  function isNext(date, pin, pout) {
    if (!pin || !pout) return false;
    if (pout.source !== 'fix') return String(pout.createdAt || '').slice(0, 10) > date;
    return pout.time < pin.time && pout.time < RULE.segEnd;
  }
  // 下班換成分鐘（翌日加一天）、上下班相隔多久
  function outMinOf(d) { return toMin(d.outTime) + (d.next ? 1440 : 0); }
  function stayOf(d) { return outMinOf(d) - toMin(d.inTime); }
  function firstDay(date, punches, info, now, leaves) {
    var pin = effective(punches, 'in'), pout = effective(punches, 'out');
    var inT = pin ? pin.time : '', outT = pout ? pout.time : '';
    var next = isNext(date, pin, pout);
    var inMin = toMin(inT), outMin = toMin(outT) + (next ? 1440 : 0);
    var lv = (leaves || []).map(function (l) { return [toMin(l.from), toMin(l.to)]; });
    var exp = info.workday && inT ? expectedOut(inMin, date, lv, next) : (info.workday ? RULE.coreTo : null);
    var today = date === now.date || (inT && !outT && date === addDays(now.date, -1) && now.time < RULE.segEnd); // 過了午夜還沒下班：5:00 前還算上班中
    var d = {
      date: date, workday: info.workday, holiday: info.name || '', inTime: inT.slice(0, 5), outTime: outT.slice(0, 5), next: next,
      inFix: !!(pin && pin.source === 'fix'), outFix: !!(pout && pout.source === 'fix'),
      inWifi: wifiOf(pin), outWifi: wifiOf(pout),
      expectedOut: fmtMin(exp === null ? null : exp % 1440), status: 'ok', reasons: [], missingIn: false, missingOut: false, leaveMin: 0
    };
    if (exp >= 1440) d.expNext = true; // 應下班時間在翌日
    if (!info.workday) { d.status = 'off'; return d; }
    if (date >= RULE.spanFrom) return spanDay(d, inMin, outMin, lv, today);
    // 這一天必須在班的時段：9:30 到 應下班（9:30 前上班的人，滿 9 小時就可以下班）
    var need = [RULE.coreFrom, exp];
    // 整段都有請假：正常
    if (!gapsOf(need[0], need[1], lv).length) { d.status = 'ok'; d.reasons = ['請假']; d.leaveDone = 1; return d; }
    if (today && !outT) {
      // 今天還沒下班：下班的部分先不判斷；上班晚於 9:30（那段沒請假）當天就算異常
      d.status = inT ? 'working' : 'none';
      var late = inT && inMin > RULE.coreFrom ? gapsOf(RULE.coreFrom, inMin, lv) : [];
      if (late.length) {
        d.status = 'abnormal';
        d.reasons = late.map(function (g) { return '缺 ' + fmtMin(g[0]) + '–' + fmtMin(g[1]); });
      }
      return d;
    }
    if (!inT) { d.missingIn = true; d.reasons.push('缺上班卡'); }
    if (!outT) { d.missingOut = true; d.reasons.push('缺下班卡'); }
    if (inT && outT) {
      var gaps = gapsOf(need[0], need[1], lv.concat([[Math.max(inMin, RULE.earliest), outMin]]));
      gaps.forEach(function (g) { d.reasons.push('缺 ' + fmtMin(g[0]) + '–' + fmtMin(g[1])); });
    }
    if (d.reasons.length) d.status = 'abnormal';
    return d;
  }

  // 打卡加上當天的假一共多久（分鐘，含午休）：重疊的不重複算；上午和下午都有，中間的午休也算
  // d：{ inTime, outTime, next }，沒有打卡就給 null
  function spanOf(d, lv) {
    var l = (d && d.inTime && d.outTime ? [[toMin(d.inTime), outMinOf(d)]] : []).concat((lv || []).map(function (x) { return Array.isArray(x) ? x : [toMin(x.from), toMin(x.to)]; })), n = 0, end = -1;
    if (Math.min.apply(null, l.map(function (x) { return x[0]; })) < RULE.lunchFrom && Math.max.apply(null, l.map(function (x) { return x[1]; })) > RULE.lunchTo) l.push([RULE.lunchFrom, RULE.lunchTo]);
    l.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (x) { var s = Math.max(x[0], end); if (x[1] > s) { n += x[1] - s; end = x[1]; } });
    return n;
  }
  // 滿 9 小時的判斷（lv 只有已核准的假；審核中的假在 dayOf 處理）
  function spanDay(d, inMin, outMin, lv, today) {
    var leave = function () { d.status = 'ok'; d.reasons = ['請假']; d.leaveDone = 1; return d; };
    if (d.inTime && d.outTime) {
      if (outMin - inMin >= RULE.workSpan) return d;
      if (lv.length && spanOf(d, lv) >= RULE.workSpan) return leave();
      d.status = 'abnormal'; d.reasons = ['未滿 9 小時'];
      return d;
    }
    if (!gapsOf(RULE.coreFrom, RULE.coreTo, lv).length) return leave(); // 整天請假
    if (today && !d.outTime) { d.status = d.inTime ? 'working' : 'none'; return d; } // 還沒打完卡不判斷
    if (!d.inTime) { d.missingIn = true; d.reasons.push('缺上班卡'); }
    if (!d.outTime) { d.missingOut = true; d.reasons.push('缺下班卡'); }
    d.status = 'abnormal';
    return d;
  }

  // ---------------- 共用審核流程 ----------------
  // people：[{ id, en, role, managerId, region, active }]
  function approverId(stage, applicant, people) {
    var act = people.filter(function (p) { return p.active !== false; });
    if (stage === 'hr') { var a = act.filter(function (p) { return p.role === 'admin'; })[0]; return a ? a.id : ''; }
    if (stage === 'manager') {
      if (applicant.managerId && act.some(function (p) { return p.id === applicant.managerId; })) return applicant.managerId;
      var m = act.filter(function (p) { return p.role === 'manager'; })[0]; return m ? m.id : '';
    }
    if (stage === 'finance') { var f = act.filter(function (p) { return p.role === 'finance'; })[0]; return f ? f.id : ''; }
    return '';
  }
  // 從目前這關往後找：輪到申請人自己（或沒有審核人）的關卡自動跳過；全部通過回傳 true
  function advance(req, applicant, people, by, now) {
    while (req.stage < req.stages.length) {
      var who = approverId(req.stages[req.stage], applicant, people);
      if (who && who !== applicant.id) return false;
      req.history.push({ t: now, by: '系統', act: 'skip', note: STAGE_LABEL[req.stages[req.stage]] + '關自動跳過（' + (who ? '申請人本人' : '沒有審核人') + '）' });
      if (req.stages[req.stage] === 'hr') req.hrOk = true;
      req.stage++;
    }
    return true;
  }
  // 審核全部通過：回傳要對資料做的事（apply＝生效、replace＝改成新內容、unapply＝撤銷）
  function finish(req, now) {
    var eff;
    if (req.mode === 'cancel') { eff = { op: 'unapply', data: req.data }; req.status = 'cancelled'; }
    else if (req.mode === 'edit') { eff = { op: 'replace', from: req.data, data: req.pendingData }; req.data = req.pendingData; req.status = 'approved'; }
    else { eff = { op: 'apply', data: req.data }; req.status = 'approved'; }
    req.mode = ''; req.pendingData = null; req.stages = []; req.stage = 0; req.doneAt = now;
    return eff;
  }
  function start(req, applicant, people, stages, now) {
    req.stages = stages; req.stage = 0; req.status = 'pending';
    if (advance(req, applicant, people, '', now)) return finish(req, now);
    return null;
  }
  function currentApprover(req, applicant, people) {
    if (req.status !== 'pending' || req.stage >= req.stages.length) return '';
    return approverId(req.stages[req.stage], applicant, people);
  }


  // ---------------- 假別（勞基法、勞工請假規則、性別平等工作法） ----------------
  var DAY = 480; // 一天 8 小時（分鐘）
  // yearDays＝每年上限；monthDays＝每月上限；relation＝依親屬關係決定天數
  var LEAVE_TYPES = [
    { key: 'annual', name: '特休' },
    { key: 'comp', name: '補休' },
    { key: 'personal', name: '事假', yearDays: 14 },
    { key: 'family', name: '家庭照顧假', yearDays: 7 },
    { key: 'sick', name: '病假', yearDays: 30 },
    { key: 'menstrual', name: '生理假', monthDays: 1, only: 'F' },
    { key: 'marriage', name: '婚假', days: 8, event: '結婚日', firstUse: true },
    { key: 'funeral', name: '喪假', relation: true, event: '死亡日' },
    { key: 'injury', name: '公傷病假' },
    { key: 'official', name: '公假' },
    { key: 'maternity', name: '產假', yearDays: 56, firstUse: true, only: 'F' },
    { key: 'prenatal', name: '產檢假', yearDays: 7, firstUse: true, only: 'F' },
    { key: 'paternity', name: '陪產檢及陪產假', yearDays: 7, firstUse: true, only: 'M' },
    { key: 'aboriginal', name: '原住民族歲時祭儀假', yearDays: 1, only: 'abo' }
  ];
  var FUNERAL = [
    { key: 'p', name: '父母、養父母、繼父母、配偶', days: 8 },
    { key: 'g', name: '祖父母、子女、配偶之父母、配偶之養父母或繼父母', days: 6 },
    { key: 'o', name: '曾祖父母、兄弟姊妹、配偶之祖父母', days: 3 }
  ];
  function leaveType(k) { return LEAVE_TYPES.filter(function (t) { return t.key === k; })[0]; }
  // 婚假：結婚日前 10 天起 3 個月內；喪假：死亡日起 100 天內
  function eventWindowOf(key, ev) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ev || '')) return null;
    if (key === 'marriage') return { from: addDays(ev, -10), to: shiftDate(ev, 0, 3) };
    if (key === 'funeral') return { from: ev, to: addDays(ev, 99) };
    return null;
  }
  // 申請附件：[{ id, name, mime }]，最多 5 個
  function cleanFiles(list) {
    return (Array.isArray(list) ? list : []).slice(0, 5).map(function (f) {
      return { id: String(f && f.id || '').replace(/[^\w-]/g, '').slice(0, 80), name: String(f && f.name || '').slice(0, 80), mime: String(f && f.mime || '').slice(0, 60) };
    }).filter(function (f) { return f.id; });
  }
  function utc(d) { var p = d.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function isoOf(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function shiftDate(date, y, m) { var p = date.split('-'); return isoOf(Date.UTC(+p[0] + y, +p[1] - 1 + m, +p[2])); }
  // 特休天數（第 38 條）：滿半年 3 天、滿 1 年 7 天、2 年 10 天、3 年 14 天、5 年 15 天、10 年起每年加 1 天，最多 30 天
  function annualTier(n) { return n < 2 ? 7 : n < 3 ? 10 : n < 5 ? 14 : n < 10 ? 15 : Math.min(30, 15 + (n - 9)); }
  // 曆年制：每一段年資的特休，依落在這一年的天數比例分配，合計後以半天為單位無條件進位
  function annualMinutes(hireDate, year) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate || '')) return 0;
    var ys = utc(year + '-01-01'), ye = utc((Number(year) + 1) + '-01-01');
    var periods = [[shiftDate(hireDate, 0, 6), shiftDate(hireDate, 1, 0), 3]];
    for (var n = 1; n <= 45; n++) periods.push([shiftDate(hireDate, n, 0), shiftDate(hireDate, n + 1, 0), annualTier(n)]);
    var days = 0;
    periods.forEach(function (pr) {
      var a = utc(pr[0]), b = utc(pr[1]);
      var ov = Math.max(0, Math.min(b, ye) - Math.max(a, ys));
      if (ov > 0) days += pr[2] * ov / (b - a);
    });
    return Math.ceil(days * 2 - 1e-9) / 2 * DAY;
  }
  // 請假時數：只算工作日的 9:00–18:00，扣掉午休 12:30–13:30
  function leaveMinutes(fromDate, fromTime, toDate, toTime, isWorkday) {
    var total = 0;
    for (var d = fromDate, i = 0; d <= toDate && i < 400; d = addDays(d, 1), i++) {
      if (isWorkday && !isWorkday(d)) continue;
      var s = Math.max(540, d === fromDate ? toMin(fromTime) : 540), e = Math.min(1080, d === toDate ? toMin(toTime) : 1080);
      if (e > s) total += e - s - overlap(s, e, RULE.lunchFrom, RULE.lunchTo);
    }
    return total;
  }
  function overlap(a1, a2, b1, b2) { return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1)); }
  function fmtDays(m) {
    if (m === null || m === undefined) return '';
    m = Math.max(0, Math.round(m));
    var d = Math.floor(m / DAY), h = Math.floor((m % DAY) / 60), mm = m % 60;
    return [d ? d + ' 天' : '', h ? h + ' 小時' : '', mm ? mm + ' 分' : ''].filter(Boolean).join(' ') || '0';
  }
  function md(date) { return date.slice(5).replace('-', '/'); }
  // 標題用的短時數：1天、3小時、1天4小時、1小時30分（加班不換算天數）
  function shortDur(m, noDay) {
    m = Math.max(0, Math.round(m || 0));
    var d = noDay ? 0 : Math.floor(m / DAY), rest = noDay ? m : m % DAY, h = Math.floor(rest / 60), mm = rest % 60;
    return (d ? d + '天' : '') + (h ? h + '小時' : '') + (mm ? mm + '分' : '') || '0';
  }

  // ---------------- 服務：store 和 env 由呼叫端提供 ----------------
  // store：all(table) 回傳物件陣列（複本）；insert(table, obj)；update(table, obj)（以 id 對應）
  // env：now() → { date, time: 'HH:mm:ss', stamp }；people()；cal(year)；audit(who, action, detail)；notify(toId, text)；uid()
  //      startDate()（選填）；canExport(me)（選填，能看全部人的出勤、匯出 Excel）；adjust(staffId, year, key)（選填，期初調整分鐘）
  function service(store, env) {
    var REQ_MEMO = null;
    function reqs() { if (!REQ_MEMO) REQ_MEMO = store.all('Requests'); return REQ_MEMO; }
    function person(id) { return env.people().filter(function (p) { return p.id === id; })[0]; }
    function en(id) { var p = person(id); return p ? p.en : ''; }
    function fullName(p) { return (p.name ? p.name + ' ' : '') + p.en; }
    function infoFor(date, p) { return dayInfo(date, p.region, env.cal(date.slice(0, 4))); }
    function isWorkdayFor(p) { return function (d) { return infoFor(d, p).workday; }; }
    function punchesOf(staffId, from, to) {
      return store.all('Punches').filter(function (x) { return x.staffId === staffId && !bool(x.voided) && x.date >= from && x.date <= to; });
    }
    function live(r) { return r.status === 'approved' || r.status === 'pending'; }
    function dataOf(r) { return r.pendingData || r.data || {}; }
    // 某人某天已核准的假（給正常／異常判斷用）
    function leavesOn(staffId, date) {
      return reqs().filter(function (r) {
        return r.staffId === staffId && r.type === 'leave' && r.status === 'approved' && r.data.fromDate <= date && r.data.toDate >= date;
      }).map(function (r) {
        return { from: date === r.data.fromDate ? r.data.fromTime : '09:00', to: date === r.data.toDate ? r.data.toTime : '18:00' };
      });
    }
    function fixParts(d) {
      if (d.kind) return { inTime: d.kind === 'in' ? d.time : '', outTime: d.kind === 'out' ? d.time : '' }; // 舊格式
      return { inTime: d.inTime || '', outTime: d.outTime || '' };
    }
    // 某人某天審核中的假（異常的缺口剛好被這些假補滿時，狀態顯示「審核中」）
    function pendingLeavesOn(staffId, date) {
      return reqs().filter(function (r) {
        var x = dataOf(r);
        return r.staffId === staffId && r.type === 'leave' && r.status === 'pending' && x.fromDate <= date && x.toDate >= date;
      }).map(function (r) {
        var x = dataOf(r);
        return { from: date === x.fromDate ? x.fromTime : '09:00', to: date === x.toDate ? x.toTime : '18:00' };
      });
    }
    // 沒滿 9 小時、但 HR 在當天的卡都有了之後人工核准＝看過了，算「已審核」（HR 本人請假沒有 HR 這關，看後面的審核人）
    // 打完卡前就核准的、核准後又改過打卡時間的不算
    function hrSeen(p, date, list) {
      var first = list.filter(function (x) { return !isSeg2(x); });
      var at = [effective(first, 'in'), effective(first, 'out')].map(function (x) { return String(x && x.createdAt || ''); }).sort()[1];
      return reqs().some(function (r) {
        if (r.staffId !== p.id || r.type !== 'leave' || r.status !== 'approved' || r.data.fromDate > date || r.data.toDate < date) return false;
        var h = r.history || [], from = 0;
        h.forEach(function (e, i) { if (['submit', 'resubmit', 'edit'].indexOf(e.act) >= 0) from = i; });
        h = h.slice(from);
        var self = h.some(function (e) { return e.act === 'skip' && String(e.note).indexOf(STAGE_LABEL.hr + '關自動跳過') === 0; });
        return h.some(function (e) { return e.act === 'approve' && String(e.t) >= at && (self || String(e.note).indexOf(STAGE_LABEL.hr + '核准') === 0); });
      });
    }
    function dayOf(p, date, now, all) {
      var list = (all || punchesOf(p.id, date, date)).filter(function (x) { return x.date === date; });
      var info = infoFor(date, p), lv = leavesOn(p.id, date);
      var d = buildDay(date, list, info, now, lv);
      if (d.status === 'abnormal') {
        var pend = pendingLeavesOn(p.id, date);
        if (d.inTime && d.outTime && date >= RULE.spanFrom) {
          if (!pend.length && hrSeen(p, date, list)) { d.status = 'ok'; d.reasons = ['請假']; d.leaveDone = 1; }
          if (pend.length) d.pendingLeave = 1; // 上下班都打了：有假單在審就是「審核中」（沒滿 9 小時也是，由 HR 人工審）
        } else if (pend.length && buildDay(date, list, info, now, lv.concat(pend)).status !== 'abnormal') d.pendingLeave = 1;
      }
      // 出勤系統上線前、或到職前的日子：不判斷正常／異常
      var start = env.startDate ? env.startDate() : '';
      if (d.workday && ((start && date < start) || (p.hireDate && date < p.hireDate)) && !d.inTime && !d.outTime) {
        d.status = 'before'; d.reasons = []; d.missingIn = d.missingOut = false;
      }
      var pf = reqs().filter(function (r) { return r.staffId === p.id && r.type === 'fix' && r.status === 'pending' && dataOf(r).date === date; });
      var pf2 = pf.filter(function (r) { return isSeg2(dataOf(r)); }).length;
      d.pendingFix = pf.length - pf2;
      if (pf2 && !d.seg2) d.seg2 = { inTime: '', outTime: '', status: 'none' };
      if (d.seg2) d.seg2.pendingFix = pf2;
      return d;
    }
    // ---- 假單的 HR 這一關（上下班都打了、只請當天的假單；多天的假由 HR 人工審） ----
    // 打卡加上當天的假滿 9 小時＝系統幫 HR 核准，進下一關；沒滿＝留給 HR，備註帶「未滿 9 小時」
    var HR_AUTO = 'HR 自動通過', HR_SHORT = '未滿 9 小時';
    // 整天、跨天的假不自動通過，算好有沒有滿寫在備註，由 HR 人工審
    function oneDay(r) { return r.type === 'leave' && !r.mode && r.data.fromDate === r.data.toDate && r.data.fromDate >= RULE.spanFrom && !(r.data.fromTime <= '09:00' && r.data.toTime >= '18:00'); }
    function atHr(r) { return r.status === 'pending' && oneDay(r) && r.stages[r.stage] === 'hr'; }
    // 打卡加上當天所有的假（核准的、審核中的）有沒有滿 9 小時
    function totalOf(p, date, d) { return spanOf(d, leavesOn(p.id, date).concat(pendingLeavesOn(p.id, date))); }
    function totalText(n) { return '打卡加請假共 ' + shortDur(n, true); }
    // 一天算好的結果：ok＝滿了沒（null＝還不知道）、text＝寫在備註的原因
    function dayNote(p, date, now) {
      if (totalOf(p, date) >= RULE.workSpan) return { ok: true, text: '整天請假' };
      if (date > now.date) return { ok: null, text: '還沒打完卡' };
      var d = dayOf(p, date, now);
      if (d.pendingFix) return { ok: null, text: '補登審核中' };
      if (d.inTime && d.outTime) {
        if (stayOf(d) >= RULE.workSpan) return { ok: true, text: '打卡已滿 9 小時' };
        var n = totalOf(p, date, d);
        return { ok: n >= RULE.workSpan, text: totalText(n) };
      }
      if (date === now.date || d.status === 'working') return { ok: null, text: '還沒打完卡' };
      return { ok: false, text: !d.inTime && !d.outTime ? '沒有打卡' : d.inTime ? '缺下班卡' : '缺上班卡' };
    }
    // HR 審核時先帶入的備註。中間的日子都是整天假，只要看第一天和最後一天
    function hrNote(p, r, now) {
      var x = dataOf(r);
      if (r.type !== 'leave' || r.mode === 'cancel' || r.status !== 'pending' || r.stages[r.stage] !== 'hr' || x.fromDate < RULE.spanFrom) return '';
      var one = x.fromDate === x.toDate, days = (one ? [x.fromDate] : [x.fromDate, x.toDate]).filter(function (dt) { return infoFor(dt, p).workday; });
      var list = days.map(function (dt) { var n = dayNote(p, dt, now); n.date = dt; return n; });
      var bad = list.filter(function (n) { return n.ok === false; }), wait = list.filter(function (n) { return n.ok === null; });
      if (one) return bad.length ? HR_SHORT + '：' + bad[0].text : !list.length || (wait.length && wait[0].text === '還沒打完卡') ? '' : wait.length ? wait[0].text : '已滿 9 小時：' + list[0].text;
      var each = function (l) { return l.map(function (n) { return md(n.date) + ' ' + n.text; }).join('、'); };
      return bad.length ? HR_SHORT + '：' + each(bad.concat(wait)) : wait.length ? each(wait) : '每天都滿 9 小時';
    }
    // 這一天能不能判定：1＝滿 9 小時、-1＝沒滿、0＝不判定（還沒打完卡、補登在審、或光打卡就滿了，假單照原本流程）
    function judge(p, date, now) {
      if (date > now.date) return 0;
      var d = dayOf(p, date, now);
      if (!d.workday || !d.inTime || !d.outTime || d.pendingFix || stayOf(d) >= RULE.workSpan) return 0;
      return totalOf(p, date, d) >= RULE.workSpan ? 1 : -1;
    }
    // 可以自動通過 HR 這關的假單
    function waiting(p, now) {
      return reqs().filter(function (r) { return r.staffId === p.id && atHr(r) && judge(p, r.data.fromDate, now) > 0; });
    }
    function settleAll(p, now) {
      var list = waiting(p, now).map(function (r) { return reqById(r.id); });
      list.forEach(function (r) {
        var d = dayOf(p, r.data.fromDate, now); // 備註寫通過的原因
        r.history.push({ t: now.stamp, by: '系統', act: 'skip', note: HR_AUTO + '：' + totalText(totalOf(p, d.date, d)) });
        r.hrOk = true; r.stage++;
        if (advance(r, p, env.people(), '', now.stamp)) finish(r, now.stamp);
        save(r, false);
        env.audit('系統', '假單 HR 自動通過', p.en + ' ' + title(r) + ' ' + summary(r));
        if (r.status === 'pending') notifyNext(r);
        else env.notify(p.id, '✅ 你的' + title(r) + '已核准：' + summary(r), result(r, '已核准'));
      });
      return list.length;
    }
    // 過了午夜還沒打下班的二階段（清晨 5:00 前）：回傳開始那一天，沒有就 null
    function openSeg2(p, now) {
      if (now.time >= RULE.segEnd) return null;
      var d = dayOf(p, addDays(now.date, -1), now);
      return d.seg2 && d.seg2.inTime && !d.seg2.outTime ? d : null;
    }
    // 過了午夜（清晨 5:00 前）：第一段還沒下班，或一、二階段過了午夜才下班（5:00 前卡片留在那一天，不會誤打成新一天的上班）；今天已經有上班卡就不算
    // 二階段還沒下班的看 openSeg2；二階段在午夜前就下班的，零點就是新的一天
    function openFirst(p, now) {
      if (now.time >= RULE.segEnd) return null;
      var d = dayOf(p, addDays(now.date, -1), now);
      var s2 = d.seg2 && (d.seg2.inTime || d.seg2.outTime) ? d.seg2 : null;
      if (s2 ? !s2.next : !d.inTime || (d.outTime && !d.next)) return null;
      return dayOf(p, now.date, now).inTime ? null : d;
    }
    function canExport(me) { return me.role === 'admin' || !!(env.canExport && env.canExport(me)); }
    function activePeople() { return env.people().filter(function (p) { return p.active !== false; }); }
    // 異常原因：HR 和本人看得到；其他人看別人時只看正常／異常
    function canDetail(me, p) { return me.role === 'admin' || !p || me.id === p.id; }
    function detail(me, d, p) { if (!canDetail(me, p)) d.reasons = []; return d; }

    function title(r) {
      if (r.type === 'leave') { var t = leaveType(dataOf(r).leaveType); return t ? t.name : '請假'; }
      return TYPE_LABEL[r.type] || r.type;
    }
    function seg2Text(d) { return isSeg2(d) ? '二階段 ' : ''; }
    function fixText(d) {
      var f = fixParts(d);
      return seg2Text(d) + [f.inTime ? '上班 ' + f.inTime : '', f.outTime ? '下班 ' + (d.next ? '翌日 ' : '') + f.outTime : ''].filter(Boolean).join('、');
    }
    function summary(r) {
      var d = dataOf(r);
      if (r.type === 'fix') return md(d.date) + ' ' + fixText(d);
      if (r.type === 'leave') {
        return md(d.fromDate) + ' ' + d.fromTime + ' – ' + (d.toDate === d.fromDate ? '' : md(d.toDate) + ' ') + d.toTime + '（' + fmtDays(d.minutes) + '）';
      }
      if (r.type === 'ot') return md(d.date) + ' ' + seg2Text(d) + (d.fromNext ? '翌日 ' : '') + d.from + '–' + (d.toNext ? '翌日 ' : '') + d.to + '（' + fmtDur(d.minutes) + '，' + (d.comp ? '補休' : '加班費') + '）';
      return '';
    }
    // 清單標題：11/30 事假 1天、11/27 加班換補休 2小時、11/26 補登 上班 09:00
    function head(r) {
      var d = dataOf(r);
      if (r.type === 'fix') return md(d.date) + ' 補登 ' + fixText(d);
      if (r.type === 'leave') return md(d.fromDate) + ' ' + title(r) + ' ' + shortDur(d.minutes);
      if (r.type === 'ot') return md(d.date) + ' ' + (d.comp ? '加班換補休' : '加班費') + ' ' + shortDur(d.minutes, true);
      return title(r);
    }
    // 流程圖：每一關「日期＋人名＋動作」，例如 11/27 Justine申請 → Melissa簽核 → Andy簽核
    function stepsOf(r, p) {
      var hist = r.history || [], start = 0;
      hist.forEach(function (h, i) { if (['submit', 'resubmit', 'edit', 'cancelReq'].indexOf(h.act) >= 0) start = i; });
      var day = function (t) { return String(t || '').slice(5, 10).replace('-', '/'); };
      var h0 = hist[start] || { t: r.createdAt, act: 'submit' };
      var out = [{ date: day(h0.t), who: p.en, act: h0.act === 'cancelReq' ? '申請取消' : h0.act === 'edit' ? '修改' : '申請', state: 'done' }];
      hist.slice(start + 1).forEach(function (h) {
        if (h.act === 'approve') out.push({ date: day(h.t), who: h.by, act: '簽核', state: 'done' });
        else if (h.act === 'skip' && String(h.note).indexOf(HR_AUTO) === 0) out.push({ date: day(h.t), who: STAGE_LABEL.hr, act: '自動通過', state: 'done' });
        else if (h.act === 'reject') out.push({ date: day(h.t), who: h.by, act: '退件', state: 'bad' });
        else if (h.act === 'cancel' || h.act === 'withdraw') out.push({ date: day(h.t), who: h.by, act: h.act === 'cancel' ? '取消' : '撤回', state: 'bad' });
      });
      if (r.status === 'pending') {
        for (var i = r.stage; i < (r.stages || []).length; i++) {
          var id = approverId(r.stages[i], p, env.people());
          out.push({ date: '', who: id ? en(id) : STAGE_LABEL[r.stages[i]], act: '簽核', state: i === r.stage ? 'cur' : 'todo' });
        }
      }
      return out;
    }
    function reqView(r, viewer) {
      var p = person(r.staffId) || { id: r.staffId, en: '' };
      var who = currentApprover(r, p, env.people());
      var mineToDo = !!(viewer && who && who === viewer.id);
      return {
        hint: mineToDo ? hrNote(p, r, env.now()) : '', // 審核備註先帶入
        steps: stepsOf(r, p),
        id: r.id, type: r.type, typeLabel: TYPE_LABEL[r.type] || r.type, title: title(r), staff: p.en, staffName: fullName(p),
        mine: !!(viewer && viewer.id === r.staffId), data: r.data, pendingData: r.pendingData || null, mode: r.mode || '',
        status: r.status, hrOk: !!r.hrOk, stageLabel: r.status === 'pending' ? STAGE_LABEL[r.stages[r.stage]] : '',
        waitingFor: who ? en(who) : '', canDecide: !!(viewer && who && who === viewer.id), history: r.history || [],
        createdAt: r.createdAt, summary: summary(r), head: head(r), label: head(r), auto: isAuto(r)
      };
    }

    // ---------- 假勤餘額 ----------
    function balances(p, year, skipId, month) {
      var mine = reqs().filter(function (r) { return r.staffId === p.id && r.id !== skipId; });
      var used = {};
      mine.filter(function (r) { return r.type === 'leave' && live(r) && String(dataOf(r).fromDate).slice(0, 4) === String(year); }).forEach(function (r) {
        var d = dataOf(r);
        used[d.leaveType] = (used[d.leaveType] || 0) + Number(d.minutes || 0);
        if (d.leaveType === 'menstrual' && month && String(d.fromDate).slice(0, 7) === month) used.menstrualMonth = (used.menstrualMonth || 0) + Number(d.minutes || 0);
      });
      var adj = function (k) { return env.adjust ? Number(env.adjust(p.id, String(year), k) || 0) : 0; };
      var compIn = 0;
      mine.filter(function (r) { return r.type === 'ot' && r.status === 'approved' && r.data.comp && String(r.data.date).slice(0, 4) === String(year); })
        .forEach(function (r) { compIn += Number(r.data.minutes || 0); });
      // 曾經申請過的假別（產假、婚假這類第一次申請時才開啟）
      var ever = {};
      mine.filter(function (r) { return r.type === 'leave' && live(r); }).forEach(function (r) { ever[dataOf(r).leaveType] = true; });
      return LEAVE_TYPES.filter(function (t) { return eligible(p, t); }).map(function (t) {
        var u = used[t.key] || 0, total = null, unit = 'year';
        if (t.key === 'annual') total = annualMinutes(p.hireDate, year);
        else if (t.key === 'comp') total = compIn;
        else if (t.monthDays) { total = t.monthDays * DAY; unit = 'month'; u = used.menstrualMonth || 0; }
        else if (t.yearDays) total = t.yearDays * DAY;
        else if (t.days) { total = t.days * DAY; unit = 'event'; }
        else if (t.relation) unit = 'event';
        var a = adj(t.key);
        if (total !== null) total += a;
        var remain = total === null ? null : total - u;
        // 家庭照顧假併入事假計算：兩種合計一年 14 天
        if (t.key === 'personal' || t.key === 'family') remain = Math.min(remain, 14 * DAY + adj('personal') - (used.personal || 0) - (used.family || 0));
        var closed = !!t.firstUse && !ever[t.key] && !a;
        var period = unit === 'month' ? '本月' : t.key === 'comp' ? '12/31 前' : unit === 'event' ? '' : '今年';
        return { key: t.key, name: t.name, total: total, used: u, adjust: a, remaining: remain === null ? null : Math.max(0, remain), unit: unit,
          closed: closed, legal: t.days || t.yearDays || t.monthDays || 0, period: period, event: t.event || '' };
      });
    }
    function eligible(p, t) {
      if (t.only === 'F' || t.only === 'M') return p.gender === t.only;
      if (t.only === 'abo') return !!p.aboriginal;
      return true;
    }
    // 婚假、喪假：依事件日期計算期限與已用時數
    function eventWindow(t, ev) { return eventWindowOf(t.key, ev); }

    // ---------- 各種申請單的檢查 ----------
    function noFuture(date, time, now, msg) {
      if (date > now.date || (time && date === now.date && time > now.time.slice(0, 5))) throw new Error(msg || '不能申請未來的時間');
    }
    function checkFix(me, data, now, skipId) {
      var x = { date: String(data.date || ''), inTime: String(data.inTime || ''), outTime: String(data.outTime || ''), reason: String(data.reason || '').trim().slice(0, 200) };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date)) throw new Error('請選擇日期');
      if (!x.inTime && !x.outTime) throw new Error('請勾選要補登的卡，並填寫時間');
      [x.inTime, x.outTime].forEach(function (t) { if (t && !/^\d{2}:\d{2}$/.test(t)) throw new Error('時間格式不正確'); });
      // 當天已經有的卡（修改時不含這張單自己補的）
      var day = buildDay(x.date, punchesOf(me.id, x.date, x.date).filter(function (k) { return !skipId || k.reqId !== skipId; }), infoFor(x.date, me), now, []);
      var s2 = day.seg2 || {};
      if (isSeg2(data)) {
        // 二階段：下班比上班早＝翌日
        x.seg = '2';
        var inT = x.inTime || s2.inTime, outT = x.outTime || s2.outTime;
        if (!inT) throw new Error('二階段還沒有上班卡，請一起填上班時間');
        var next = !!outT && outT <= inT;
        if (outT && toMin(outT) + (next ? 1440 : 0) - toMin(inT) > RULE.segMax) throw new Error('二階段最長 12 小時，請確認時間');
        if (x.inTime && day.outTime && (day.next || x.inTime < day.outTime)) throw new Error('二階段上班要在下班（' + day.outTime + '）之後');
        if (x.outTime && next) x.next = true;
        noFuture(x.date, x.inTime, now, '不能補登未來的時間');
        if (x.outTime) noFuture(next ? addDays(x.date, 1) : x.date, x.outTime, now, '不能補登未來的時間');
      } else {
        // 下班比上班早、清晨 5:00 前＝翌日（跟打卡一樣算前一天）
        var in1 = x.inTime || day.inTime, late = !!(x.outTime && in1 && x.outTime < in1 && x.outTime < RULE.segEnd);
        if (x.inTime && x.outTime && x.outTime <= x.inTime && !late) throw new Error('下班時間要晚於上班時間');
        if (late) x.next = true;
        if (x.outTime && s2.inTime && (late || x.outTime > s2.inTime)) throw new Error('下班要在二階段上班（' + s2.inTime + '）之前');
        noFuture(late ? addDays(x.date, 1) : x.date, x.outTime || x.inTime, now, '不能補登未來的時間');
      }
      if (x.date < addDays(now.date, -400)) throw new Error('日期太久以前了');
      if (!x.reason) throw new Error('請填寫原因');
      var dup = reqs().filter(function (r) { return r.id !== skipId && r.staffId === me.id && r.type === 'fix' && r.status === 'pending' && dataOf(r).date === x.date && isSeg2(dataOf(r)) === isSeg2(x); })[0];
      if (dup) throw new Error('這一天已經有一張補登在審核中');
      return x;
    }
    function checkLeave(me, data, now, skipId) {
      var t = leaveType(String(data.leaveType || ''));
      if (!t) throw new Error('請選擇假別');
      var x = { leaveType: t.key, fromDate: String(data.fromDate || ''), fromTime: String(data.fromTime || ''), toDate: String(data.toDate || ''),
        toTime: String(data.toTime || ''), relation: String(data.relation || ''), eventDate: String(data.eventDate || ''),
        reason: String(data.reason || '').trim().slice(0, 200), files: cleanFiles(data.files) };
      if (!eligible(me, t)) throw new Error('你沒有' + t.name);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(x.toDate)) throw new Error('請選擇日期');
      if (!/^\d{2}:\d{2}$/.test(x.fromTime) || !/^\d{2}:\d{2}$/.test(x.toTime)) throw new Error('請選擇時間');
      if (toMin(x.fromTime) % 30 || toMin(x.toTime) % 30) throw new Error('請假以 30 分鐘為單位');
      if (x.toDate + x.toTime <= x.fromDate + x.fromTime) throw new Error('結束要晚於開始');
      if (x.fromDate.slice(0, 4) !== x.toDate.slice(0, 4)) throw new Error('跨年度的假請分兩張申請');
      // 公司規定當天 9:30 前送出，但忘記或晚送不擋；事後最晚一週內補請
      if (x.fromDate < addDays(now.date, -7)) throw new Error(t.name + '最晚要在一週內補請');
      x.minutes = leaveMinutes(x.fromDate, x.fromTime, x.toDate, x.toTime, isWorkdayFor(me));
      if (!x.minutes) throw new Error('這段時間不是上班時間');
      if (t.event) {
        // 婚假（結婚日前 10 天起 3 個月內）、喪假（死亡日起 100 天內，可分次）：依同一事件計算
        if (!/^\d{4}-\d{2}-\d{2}$/.test(x.eventDate)) throw new Error('請選擇' + t.event);
        var w = eventWindow(t, x.eventDate);
        if (x.fromDate < w.from || x.toDate > w.to) throw new Error(t.name + '要在 ' + w.from.replace(/-/g, '/') + ' 到 ' + w.to.replace(/-/g, '/') + ' 之間請完');
        var cap = t.days ? t.days * DAY : 0;
        if (t.relation) {
          var rel = FUNERAL.filter(function (f) { return f.key === x.relation; })[0];
          if (!rel) throw new Error('請選擇親屬');
          cap = rel.days * DAY;
        }
        var usedEv = 0;
        reqs().forEach(function (r) {
          if (r.id === skipId || r.staffId !== me.id || r.type !== 'leave' || !live(r)) return;
          var d = dataOf(r);
          if (d.leaveType === t.key && d.eventDate === x.eventDate && (!t.relation || d.relation === x.relation)) usedEv += Number(d.minutes || 0);
        });
        if (x.minutes > cap - usedEv) throw new Error(t.name + '只剩 ' + fmtDays(Math.max(0, cap - usedEv)));
      } else {
        var b = balances(me, x.fromDate.slice(0, 4), skipId, x.fromDate.slice(0, 7)).filter(function (y) { return y.key === t.key; })[0];
        if (b && b.remaining !== null && x.minutes > b.remaining) throw new Error(t.name + '只剩 ' + fmtDays(b.remaining));
      }
      var clash = reqs().filter(function (r) {
        if (r.id === skipId || r.staffId !== me.id || r.type !== 'leave' || !live(r)) return false;
        var d = dataOf(r);
        return d.fromDate + d.fromTime < x.toDate + x.toTime && x.fromDate + x.fromTime < d.toDate + d.toTime;
      })[0];
      if (clash) throw new Error('這段時間已經有請假：' + summary(clash));
      return x;
    }
    // 加班單的開始／結束換成分鐘（翌日加一天）
    function otAt(e, k) { return toMin(e[k]) + (e[k + 'Next'] ? 1440 : 0); }
    function checkOt(me, data, now, skipId) {
      var x = { date: String(data.date || ''), from: String(data.from || ''), to: String(data.to || ''), comp: !!data.comp };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date)) throw new Error('請選擇日期');
      if (!/^\d{2}:\d{2}$/.test(x.from) || !/^\d{2}:\d{2}$/.test(x.to)) throw new Error('請填寫開始和結束時間');
      var d = dayOf(me, x.date, now), s2 = d.seg2, a, b;
      if (isSeg2(data)) {
        // 二階段：比上班卡早的時間＝翌日；時數都算在開始那一天
        if (!s2 || !s2.inTime || !s2.outTime) throw new Error('這一天沒有完整的二階段打卡');
        x.seg = '2';
        if (x.from < s2.inTime) x.fromNext = true;
        if (x.to < s2.inTime) x.toNext = true;
        a = otAt(x, 'from'); b = otAt(x, 'to');
        if (b <= a) throw new Error('結束要晚於開始');
        if (b > toMin(s2.outTime) + (s2.next ? 1440 : 0)) throw new Error('加班時間要在 ' + s2.inTime + '–' + (s2.next ? '翌日 ' : '') + s2.outTime + ' 之間');
        noFuture(x.toNext ? addDays(x.date, 1) : x.date, x.to, now, '加班要在加班之後才申請');
      } else {
        // 過午夜才下班：比上班卡早、清晨 5:00 以前的時間＝翌日；時數算在開始那一天
        ['from', 'to'].forEach(function (k) { if (d.next && x[k] < d.inTime && x[k] <= RULE.segEnd) x[k + 'Next'] = true; });
        a = otAt(x, 'from'); b = otAt(x, 'to');
        if (b <= a) throw new Error('結束要晚於開始');
        noFuture(x.toNext ? addDays(x.date, 1) : x.date, x.to, now, '加班要在加班之後才申請');
        if (!d.inTime || !d.outTime) throw new Error('這一天沒有完整的上下班打卡');
        var ws = d.workday ? d.expectedOut : d.inTime, wn = d.workday && d.expNext;
        if (a < toMin(ws) + (wn ? 1440 : 0) || b > outMinOf(d)) throw new Error('加班時間要在 ' + (wn ? '翌日 ' : '') + ws + '–' + (d.next ? '翌日 ' : '') + d.outTime + ' 之間');
      }
      x.minutes = b - a - (d.workday ? 0 : overlap(a, b, RULE.lunchFrom, RULE.lunchTo));
      if (x.minutes <= 0) throw new Error('加班時數要大於 0');
      var dup = reqs().filter(function (r) {
        if (r.id === skipId || r.staffId !== me.id || r.type !== 'ot' || !live(r)) return false;
        var e = dataOf(r);
        // 前一天、隔天的單也要比（加班可能跨日）
        var off = e.date === x.date ? 0 : e.date === addDays(x.date, 1) ? 1440 : e.date === addDays(x.date, -1) ? -1440 : null;
        return off !== null && otAt(e, 'from') + off < b && a < otAt(e, 'to') + off;
      })[0];
      if (dup) throw new Error('這段時間已經申請過加班');
      return x;
    }
    var CHECK = { fix: checkFix, leave: checkLeave, ot: checkOt };

    // 申請單生效／撤銷時，實際改動打卡資料（請假、加班不用改打卡，直接從申請單計算）
    function effect(r, eff, now) {
      if (!eff || r.type !== 'fix') return;
      applyFix(r, eff, now);
      var p = person(r.staffId);
      if (p) settleAll(p, now); // 補登生效後打卡時間變了，審核中的假單重新判定
    }
    function applyFix(r, eff, now) {
      if (eff.op === 'unapply' || eff.op === 'replace') {
        store.all('Punches').filter(function (x) { return x.reqId === r.id && !bool(x.voided); }).forEach(function (x) {
          x.voided = 'TRUE'; x.voidedAt = now.stamp; store.update('Punches', x);
        });
      }
      if (eff.op === 'apply' || eff.op === 'replace') {
        var f = fixParts(eff.data);
        [['in', f.inTime], ['out', f.outTime]].forEach(function (k) {
          if (!k[1]) return;
          store.insert('Punches', { id: env.uid(), staffId: r.staffId, date: eff.data.date, time: k[1] + ':00', kind: k[0],
            source: 'fix', reqId: r.id, voided: '', createdAt: now.stamp, seg: isSeg2(eff.data) ? '2' : '', wifi: '' });
        });
      }
    }
    // 給申請人的一行結果（通知圖示、手機通知）：不寫假別和原因，點開才看得到
    function result(r, text) {
      var d = r.data || {}, a = md(d.fromDate || d.date), b = d.toDate ? md(d.toDate) : a;
      return { id: r.id, text: a + (b === a ? '' : '–' + b) + ' ' + (TYPE_LABEL[r.type] || '申請') + text };
    }
    function notifyNext(r) {
      var p = person(r.staffId); if (!p) return;
      var who = currentApprover(r, p, env.people());
      if (who) env.notify(who, '📝 ' + p.en + ' 的' + title(r) + (r.mode === 'cancel' ? '（取消）' : r.mode === 'edit' ? '（修改）' : '') + '等你審核：' + summary(r));
    }
    function save(r, isNew) { if (isNew) store.insert('Requests', r); else store.update('Requests', r); REQ_MEMO = null; }
    function reqById(id) { var r = reqs().filter(function (x) { return x.id === id; })[0]; if (!r) throw new Error('找不到這張申請單'); return JSON.parse(JSON.stringify(r)); }

    // 審核關卡：當月的補登，每個日期第一次送出就自動通過（沒滿 9 小時也通過，那天照樣顯示異常）
    // 同一個日期送第二次（含取消後重送、修改）、上個月以前的、二階段的都要人工審
    var AUTO_NOTE = '當月第一次補登，自動通過';
    function autoFix(x, now, r) {
      if (isSeg2(x) || x.date.slice(0, 7) !== now.date.slice(0, 7)) return false;
      if ((r.history || []).some(function (h) { return h.act !== 'submit'; })) return false;
      return !reqs().some(function (o) {
        return o.id !== r.id && o.type === 'fix' && o.staffId === r.staffId && [o.data, o.pendingData].some(function (d) { return d && d.date === x.date && !isSeg2(d); });
      });
    }
    function flowOf(type, x, now, r, def) {
      if (type === 'fix' && autoFix(x, now, r)) {
        r.history.push({ t: now.stamp, by: '系統', act: 'skip', note: AUTO_NOTE });
        return [];
      }
      return def || FLOWS[type];
    }
    // 這張單最後一次送出是不是自動通過的
    function isAuto(r) {
      if (r.status !== 'approved' || r.mode) return false;
      var auto = false;
      (r.history || []).forEach(function (h) {
        if (h.act === 'skip') { if (/自動通過|直接通過/.test(h.note || '')) auto = true; }
        else auto = false;
      });
      return auto;
    }
    // 新增或修改任何一種申請單（補登、請假、加班共用同一套審核流程）
    function saveReq(me, id, type, data) {
      var now = env.now();
      var people = env.people();
      if (!id) {
        if (!CHECK[type]) throw new Error('不支援的申請');
        var x = CHECK[type](me, data, now, '');
        var r = { id: env.uid(), type: type, staffId: me.id, data: x, pendingData: null, mode: '', status: 'pending', stages: [], stage: 0,
          hrOk: false, history: [{ t: now.stamp, by: me.en, act: 'submit', note: x.reason || '' }], createdAt: now.stamp, doneAt: '' };
        var eff = start(r, me, people, flowOf(type, x, now, r), now.stamp);
        save(r, true);
        effect(r, eff, now);
        env.audit(me.en, '送出' + title(r), summary(r));
        if (settleReq(r, me, now)) return reqView(reqById(r.id), me);
        if (!eff) notifyNext(r);
        return reqView(r, me);
      }
      var cur = reqById(id);
      if (cur.staffId !== me.id) throw new Error('只能修改自己的申請');
      var y = CHECK[cur.type](me, data, now, cur.id);
      var eff2 = null;
      if (cur.status === 'rejected' || (cur.status === 'pending' && !cur.hrOk && !cur.mode)) {
        cur.data = y; cur.mode = ''; cur.pendingData = null; cur.hrOk = false;
        cur.history.push({ t: now.stamp, by: me.en, act: cur.status === 'rejected' ? 'resubmit' : 'edit', note: y.reason || '' });
        eff2 = start(cur, me, people, flowOf(cur.type, y, now, cur), now.stamp);
      } else if (cur.status === 'pending' && cur.hrOk && !cur.mode) {
        var rest = cur.stages.slice(cur.stage);
        cur.data = y; cur.hrOk = false;
        cur.history.push({ t: now.stamp, by: me.en, act: 'edit', note: y.reason || '' });
        eff2 = start(cur, me, people, flowOf(cur.type, y, now, cur, ['hr'].concat(rest)), now.stamp);
      } else if (cur.status === 'approved' || (cur.status === 'pending' && cur.mode === 'edit')) {
        cur.mode = 'edit'; cur.pendingData = y;
        cur.history.push({ t: now.stamp, by: me.en, act: 'edit', note: y.reason || '' });
        eff2 = start(cur, me, people, flowOf(cur.type, y, now, cur, ['hr']), now.stamp);
      } else throw new Error('這張申請單目前不能修改');
      save(cur, false);
      effect(cur, eff2, now);
      env.audit(me.en, '修改' + title(cur), summary(cur));
      if (settleReq(cur, me, now)) return reqView(reqById(cur.id), me);
      if (!eff2) notifyNext(cur);
      return reqView(cur, me);
    }

    // 送出（或修改）假單時，當天上下班已經都打了：滿 9 小時就馬上通過 HR 這關
    function settleReq(r, me, now) {
      var hit = waiting(me, now).some(function (x) { return x.id === r.id; });
      if (hit) settleAll(me, now);
      return hit;
    }

    // 這個人的地區有沒有開「檢查公司網路」（北中南各自開關）
    function netOn(me) { return !!(env.net && env.net.on(me)); }

    return {
      leaveTypes: function () { return { types: LEAVE_TYPES, funeral: FUNERAL }; },
      // 首頁：今天的狀態
      today: function (me) {
        var now = env.now();
        var d = openSeg2(me, now) || openFirst(me, now) || dayOf(me, now.date, now); // 過了午夜還沒下班：先留在開始那一天
        return { now: now.time.slice(0, 5), day: d, next: d.inTime ? 'out' : 'in', netOn: netOn(me), settle: waiting(me, now).length };
      },
      // 打完下班卡後在背景判定（打卡本身不等這一步）：回傳幾張假單通過 HR 這關
      settle: function (me) {
        var n = settleAll(me, env.now());
        return { passed: n, today: this.today(me) };
      },
      // 打卡提醒：今天要不要提醒（放假、到職前、已經打過這張卡、那段時間在請假 → 不提醒）
      shouldRemind: function (p, kind, now) {
        // 清晨 5:00 前的下班提醒是提醒昨天那一段：還沒下班才提醒
        if (kind === 'out' && now.time < RULE.segEnd) { var y = openFirst(p, now); return !!openSeg2(p, now) || (!!y && !y.outTime && !(y.seg2 && y.seg2.outTime)); }
        var d = dayOf(p, now.date, now);
        if (!d.workday || d.status === 'before') return false;
        if (kind === 'in' ? d.inTime : d.outTime) return false;
        var lv = leavesOn(p.id, now.date).map(function (l) { return [toMin(l.from), toMin(l.to)]; });
        // 上班看 9:30 那一刻、下班看應下班前一分鐘，有請假就不提醒
        var at = kind === 'in' ? RULE.coreFrom : (toMin(d.expectedOut) || RULE.coreTo) - 1;
        return gapsOf(at, at + 1, lv).length > 0;
      },
      // 打卡：先上班再下班，打過的卡不能再打（回傳 stale＋dup 說明）；打錯用補登改，下班後還要上班就打二階段
      // 防誤打：date＝畫面上卡片的日期，不是今天（畫面還停在昨天）就不打卡，回傳 stale＋今天的資料讓畫面更新；
      // 一定要先有上班卡（打卡或補登核准的）才能打下班：沒有就不記錄，不分時間，也不改記成上班，回傳 stale＋dup 說明讓畫面更新
      // opts.seg＝'2' 打二階段（第一段下班後才能打）；opts.wifi 打卡時有勾 WiFi；opts.net＝中繼服務的簽章。
      // 有開「檢查公司網路」又勾 WiFi：不是公司網路（other）或查不到（unknown）就不打卡，回傳 blocked。
      // 舊網頁不會送 net：照以前的方式打卡，只記成「自己勾的」；net＝'skip'（網頁不知道已經開了）→ needNet，請網頁查了再送
      // 過了午夜、清晨 5:00 前打下班（一、二階段都一樣）：記在開始那一天；5:00 起是新的一天
      punch: function (me, kind, overwrite, date, opts) {
        opts = opts || {};
        var now = env.now(), svc = this;
        var stale = function (dup) { var st = svc.today(me); st.stale = true; if (dup) st.dup = dup; return st; };
        kind = kind === 'out' ? 'out' : 'in';
        var hm = now.time.slice(0, 5);
        var two = openSeg2(me, now), carry = two || openFirst(me, now), day = carry ? carry.date : now.date;
        // 過午夜才下班的（一、二階段都一樣），5:00 起才能打新一天的卡
        var done2 = carry && !two && carry.seg2 && carry.seg2.outTime;
        if (done2 || (carry && !two && carry.outTime)) return stale('已經打過' + (done2 ? '二階段' : '') + '下班卡，要修改請申請補登');
        if (date && date !== day) return stale();
        var d = carry || dayOf(me, day, now), s2 = d.seg2 && (d.seg2.inTime || d.seg2.outTime) ? d.seg2 : null;
        var seg2 = !!two || isSeg2(opts), drop = false;
        if (seg2) {
          if (!d.outTime && !s2) throw new Error('先打下班卡，才能打二階段');
          var want = s2 && s2.inTime ? 'out' : 'in';
          if (kind === 'in' && want === 'out') return stale(); // 上班卡已經打過（連按兩次、或別的裝置打的）
          kind = want;
        } else {
          if (d.outTime) return stale('已經打過下班卡，要修改請申請補登');
          if (kind === 'out' && !d.inTime) return stale('還沒打上班卡');
          // 沒有下班卡卻有二階段（下班補登被取消）：二階段打完了就不能再打第一段，只打了上班就一起取消
          if (s2 && (s2.outTime || s2.inFix)) return stale();
          drop = !!s2;
        }
        var wifi = opts.wifi ? 'TRUE' : '';
        if (wifi && opts.net !== undefined && netOn(me)) {
          if (opts.net === 'skip') return { needNet: true };
          var why = env.net.check(me, String(opts.net || ''));
          if (why) return { blocked: why === 'other' ? 'other' : 'unknown' };
          wifi = 'OK';
        }
        var label = (seg2 ? '二階段' : '') + KIND_LABEL[kind];
        if (!seg2 ? kind === 'in' && d.inTime : s2 && s2[kind + 'Time']) return stale('已經打過' + label + '卡，要修改請申請補登');
        if (drop) punchesOf(me.id, day, day).filter(isSeg2).forEach(function (x) {
          if (x.source === 'fix') return;
          x.voided = 'TRUE'; x.voidedAt = now.stamp; x.voidReason = '覆蓋'; store.update('Punches', x);
        });
        store.insert('Punches', { id: env.uid(), staffId: me.id, date: day, time: now.time, kind: kind, source: 'punch', reqId: '', voided: '', createdAt: now.stamp,
          seg: seg2 ? '2' : '', wifi: wifi });
        env.audit(me.en, label + '打卡', day + ' ' + now.time);
        var t = this.today(me);
        t.done = { kind: kind, seg: seg2 ? '2' : '', label: label, time: hm };
        return t;
      },
      // 出勤明細：自己，或（有匯出權限）某一個人
      month: function (me, ym, staffId) {
        var now = env.now();
        var p = me;
        if (staffId && staffId !== me.id) { if (!canExport(me)) throw new Error('沒有權限'); p = person(staffId); if (!p) throw new Error('找不到這位員工'); }
        if (!/^\d{4}-\d{2}$/.test(ym || '')) ym = now.date.slice(0, 7);
        var days = monthDays(ym);
        var all = punchesOf(p.id, days[0], days[days.length - 1]);
        var out = days.filter(function (d) { return d <= now.date; }).map(function (d) { return detail(me, dayOf(p, d, now, all), p); });
        var sum = { workdays: 0, present: 0, ok: 0, abnormal: 0, fix: 0 };
        out.forEach(function (d) {
          if (d.workday) sum.workdays++;
          if (d.inTime || d.outTime) sum.present++;
          if (d.status === 'ok') sum.ok++;
          if (d.status === 'abnormal') sum.abnormal++;
          if (d.inFix || d.outFix) sum.fix++;
        });
        return { ym: ym, staff: fullName(p), staffId: p.id, days: out.reverse(), summary: sum, detail: canDetail(me, p), canExport: canExport(me), settle: p.id === me.id ? waiting(me, now).length : 0 };
      },
      // 出勤明細：全部（有匯出權限）。每天每人一列（休假日沒打卡的不列）
      monthAll: function (me, ym) {
        if (!canExport(me)) throw new Error('沒有權限');
        var now = env.now();
        if (!/^\d{4}-\d{2}$/.test(ym || '')) ym = now.date.slice(0, 7);
        var days = monthDays(ym).filter(function (d) { return d <= now.date; });
        var all = store.all('Punches').filter(function (x) { return x.date.slice(0, 7) === ym && !bool(x.voided); });
        var rows = [];
        activePeople().forEach(function (p) {
          var mine = all.filter(function (x) { return x.staffId === p.id; });
          days.forEach(function (dt) {
            var d = dayOf(p, dt, now, mine);
            if (!d.workday && !d.inTime && !d.outTime && !d.seg2) return;
            if (d.status === 'before' && !d.seg2) return;
            rows.push({ date: dt, staff: fullName(p), staffId: p.id, region: p.region, inTime: d.inTime, outTime: d.outTime, next: d.next, inFix: d.inFix, outFix: d.outFix, inWifi: d.inWifi, outWifi: d.outWifi, seg2: d.seg2,
              status: d.status, holiday: d.holiday, workday: d.workday, pendingFix: d.pendingFix, pendingLeave: d.pendingLeave || 0, leaveDone: d.leaveDone || 0, reasons: me.role === 'admin' ? d.reasons : [] });
          });
        });
        return { ym: ym, rows: rows, detail: me.role === 'admin' };
      },
      // 有權限看別人的時候，下拉選單用的名單
      people: function (me) {
        if (!canExport(me)) return [];
        return activePeople().map(function (p) { return { id: p.id, name: fullName(p) }; });
      },
      balances: function (me, year) {
        var now = env.now();
        return balances(me, String(year || now.date.slice(0, 4)), '', now.date.slice(0, 7));
      },
      // HR：看某個人的假別額度（出勤設定）
      balancesFor: function (me, staffId, year) {
        if (me.role !== 'admin') throw new Error('沒有權限');
        var p = person(staffId);
        if (!p) throw new Error('找不到這位員工');
        var now = env.now();
        return { staffId: p.id, staff: fullName(p), hireDate: p.hireDate || '', gender: p.gender || '', aboriginal: !!p.aboriginal,
          balances: balances(p, String(year || now.date.slice(0, 4)), '', now.date.slice(0, 7)) };
      },
      // HR：所有在職人員的假別額度（出勤設定「依假別」）
      balancesAll: function (me, year) {
        if (me.role !== 'admin') throw new Error('沒有權限');
        var now = env.now(), y = String(year || now.date.slice(0, 4));
        return { year: y, types: LEAVE_TYPES, people: activePeople().map(function (p) {
          return { staffId: p.id, staff: fullName(p), hireDate: p.hireDate || '', balances: balances(p, y, '', now.date.slice(0, 7)) };
        }) };
      },
      saveFix: function (me, id, data) { return saveReq(me, id, 'fix', data); },
      // 補做：審核中、但符合自動通過條件的當月補登（apply＝false 只列出，不改）
      autoBackfill: function (staffId, apply) {
        var now = env.now(), out = [];
        reqs().slice().forEach(function (r0) {
          if (r0.type !== 'fix' || r0.status !== 'pending' || r0.mode || (staffId && r0.staffId !== staffId)) return;
          var r = reqById(r0.id);
          if (!autoFix(r.data, now, r)) return;
          out.push(en(r.staffId) + ' ' + head(r));
          if (!apply) return;
          r.history.push({ t: now.stamp, by: '系統', act: 'skip', note: AUTO_NOTE + '（補做）' });
          var eff = finish(r, now.stamp);
          save(r, false);
          effect(r, eff, now);
          env.audit('系統', '補登自動通過（補做）', en(r.staffId) + ' ' + summary(r));
        });
        return out;
      },
      saveLeave: function (me, id, data) { return saveReq(me, id, 'leave', data); },
      saveOt: function (me, id, data) { return saveReq(me, id, 'ot', data); },
      cancel: function (me, id) {
        var now = env.now();
        var r = reqById(id);
        if (r.staffId !== me.id) throw new Error('只能取消自己的申請');
        var eff = null;
        if (r.status === 'rejected' || (r.status === 'pending' && !r.hrOk && !r.mode)) {
          r.status = 'cancelled'; r.mode = ''; r.pendingData = null; r.stages = []; r.stage = 0; r.doneAt = now.stamp;
          r.history.push({ t: now.stamp, by: me.en, act: 'cancel', note: '' });
        } else if (r.status === 'pending' && r.mode === 'edit') {
          r.status = 'approved'; r.mode = ''; r.pendingData = null; r.stages = []; r.stage = 0;
          r.history.push({ t: now.stamp, by: me.en, act: 'withdraw', note: '撤回修改' });
        } else if (r.status === 'approved' || (r.status === 'pending' && r.hrOk)) {
          var wasPending = r.status === 'pending';
          if (wasPending) { r.prevStages = r.stages; r.prevStage = r.stage; }
          r.mode = 'cancel'; r.pendingData = null;
          r.history.push({ t: now.stamp, by: me.en, act: 'cancelReq', note: '' });
          eff = start(r, me, env.people(), ['hr'], now.stamp);
          if (eff && wasPending) eff = null;
        } else throw new Error('這張申請單目前不能取消');
        save(r, false);
        effect(r, eff, now);
        env.audit(me.en, '取消' + title(r), summary(r));
        if (r.status === 'pending') notifyNext(r);
        return reqView(r, me);
      },
      // 審核：approve＝true 核准、false 退件（退件要寫原因）
      decide: function (me, id, approve, note) {
        var now = env.now();
        var r = reqById(id);
        var p = person(r.staffId);
        if (!p) throw new Error('找不到申請人');
        if (currentApprover(r, p, env.people()) !== me.id) throw new Error('這張申請單目前不是由你審核');
        note = String(note || '').trim().slice(0, 200);
        var stageName = r.stages[r.stage];
        var eff = null, mode = r.mode;
        if (approve) {
          r.history.push({ t: now.stamp, by: me.en, act: 'approve', note: STAGE_LABEL[stageName] + '核准' + (note ? '：' + note : '') });
          if (stageName === 'hr') r.hrOk = true;
          r.stage++;
          var wasPending = r.mode === 'cancel' && !r.doneAt;
          if (advance(r, p, env.people(), me.en, now.stamp)) { eff = finish(r, now.stamp); if (wasPending) eff = null; }
        } else {
          if (!note) throw new Error('退件請填寫原因');
          r.history.push({ t: now.stamp, by: me.en, act: 'reject', note: STAGE_LABEL[stageName] + '退件：' + note });
          if (r.mode === 'edit' || (r.mode === 'cancel' && r.doneAt)) { r.status = 'approved'; }
          else if (r.mode === 'cancel') { r.status = 'pending'; r.stages = r.prevStages || FLOWS[r.type]; r.stage = r.prevStage || 0; }
          else r.status = 'rejected';
          r.mode = ''; r.pendingData = null;
          if (r.status !== 'pending') { r.stages = []; r.stage = 0; }
        }
        save(r, false);
        effect(r, eff, now);
        env.audit(me.en, approve ? '核准申請' : '退件', p.en + ' ' + title(r) + ' ' + summary(r));
        var res = p.id === me.id ? null : result(r, (mode === 'edit' ? '的修改' : mode === 'cancel' ? '的取消申請' : '') + (approve ? '已核准' : '已退件'));
        if (r.status === 'pending') {
          notifyNext(r);
          if (!approve && res) env.notify(p.id, '❌ 你的' + title(r) + '取消申請被退件：' + summary(r) + '\n原因：' + note, res);
        } else env.notify(p.id, (r.status === 'rejected' ? '❌ 你的' + title(r) + '被退件：' : r.status === 'cancelled' ? '✅ 已取消' + title(r) + '：' : '✅ 你的' + title(r) + '已核准：') + summary(r) + (approve ? '' : '\n原因：' + note), res);
        return reqView(r, me);
      },
      myRequests: function (me) {
        return reqs().filter(function (r) { return r.staffId === me.id; })
          .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 200)
          .map(function (r) { return reqView(r, me); });
      },
      reqById: function (me, id) {
        var r = reqById(id), p = person(r.staffId);
        var v = reqView(r, me);
        if (!v.mine && !v.canDecide && me.role !== 'admin' && !(r.history || []).some(function (h) { return h.by === me.en; })) throw new Error('沒有權限');
        return v;
      },
      // 待我審核＋最近我審過的
      review: function (me) {
        var all = reqs();
        var people = env.people();
        var todo = all.filter(function (r) { var p = person(r.staffId); return p && currentApprover(r, p, people) === me.id; });
        var done = all.filter(function (r) {
          return todo.indexOf(r) < 0 && (r.history || []).some(function (h) { return h.by === me.en && (h.act === 'approve' || h.act === 'reject'); });
        }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 30);
        return { todo: todo.map(function (r) { return reqView(r, me); }), done: done.map(function (r) { return reqView(r, me); }) };
      },
      pendingCount: function (me) {
        var people = env.people();
        return reqs().filter(function (r) { var p = person(r.staffId); return p && currentApprover(r, p, people) === me.id; }).length;
      },
      // 待辦事項：這個月和上個月還沒處理的出勤異常
      todos: function (me) {
        var now = env.now();
        var out = [];
        var ym = now.date.slice(0, 7), prev = shiftDate(ym + '-01', 0, -1).slice(0, 7);
        [prev, ym].forEach(function (m) {
          var days = monthDays(m).filter(function (d) { return d < now.date; });
          var all = punchesOf(me.id, days[0], days[days.length - 1] || days[0]);
          days.forEach(function (dt) {
            var d = dayOf(me, dt, now, all);
            if (d.status === 'abnormal' && !d.pendingFix && !d.pendingLeave) out.push({ kind: 'abnormal', date: dt, title: md(dt) + ' 出勤異常' });
            if (d.seg2 && d.seg2.status === 'abnormal' && !d.seg2.pendingFix) out.push({ kind: 'abnormal', date: dt, title: md(dt) + ' 二階段異常' });
          });
        });
        out.sort(function (a, b) { return b.date.localeCompare(a.date); });
        return out;
      }
    };
  }

  // ======================= 公司網路 =======================
  // on＝{ 北: true, … }：那一區的人勾 WiFi 要不要檢查；檢查時，任何一區加入的網路都算公司網路
  // st＝{ on, nets: [{ id, code, region, name, at, last }], seen: [{ id, code, at, who: [員編] }] }；code 是中繼服務給的亂碼，不是 IP
  var NET = {
    regions: ['北', '中', '南'], keep: 7, max: 20, maxSeen: 15,
    // 一區的網路都移除了，那一區就自動關掉
    fix: function (st) {
      st = st || {};
      var o = { on: {}, nets: st.nets || [], seen: st.seen || [] };
      NET.regions.forEach(function (g) { if (st.on && st.on[g] === true && NET.has(o, g)) o.on[g] = true; });
      return o;
    },
    has: function (st, region) { return st.nets.some(function (n) { return n.region === region; }); },
    turn: function (st, region, on) {
      if (NET.regions.indexOf(region) < 0) throw new Error('請選擇地點');
      if (on && !NET.has(st, region)) throw new Error('請先加入' + region + '區的網路');
      st.on[region] = on;
    },
    find: function (st, code) { return code ? st.nets.filter(function (n) { return n.code === code; })[0] || null : null; },
    prune: function (st, today) { var min = addDays(today, -NET.keep); st.seen = st.seen.filter(function (x) { return x.at.slice(0, 10) > min; }); },
    // 沒認出的網路：被擋的那次才記，同一個網路只留一筆
    see: function (st, code, staffId, stamp, uid) {
      NET.prune(st, stamp.slice(0, 10));
      var x = st.seen.filter(function (y) { return y.code === code; })[0];
      if (!x) { x = { id: uid(), code: code, who: [] }; st.seen.push(x); }
      x.at = stamp;
      if (x.who.indexOf(staffId) < 0) x.who = x.who.concat(staffId).slice(-5);
      st.seen.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
      st.seen = st.seen.slice(0, NET.maxSeen);
    },
    // 名字：HR 自己取，可以不填
    nameOf: function (v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 20); },
    // 加入：已經有的不會多一筆
    add: function (st, code, region, stamp, uid, name) {
      if (NET.regions.indexOf(region) < 0) throw new Error('請選擇地點');
      if (!code) throw new Error('查不到網路，請再試一次');
      var had = NET.find(st, code);
      if (!had) {
        if (st.nets.length >= NET.max) throw new Error('公司網路最多 ' + NET.max + ' 個，請先移除不用的');
        st.nets.push({ id: uid(), code: code, region: region, name: NET.nameOf(name), at: stamp.slice(0, 10), last: '' });
      } else if (NET.nameOf(name)) had.name = NET.nameOf(name);
      st.seen = st.seen.filter(function (x) { return x.code !== code; });
      return !had;
    },
    // 給設定頁看的：不含亂碼；cur＝HR 現在的網路（'' 查不到）
    view: function (st, cur, nameOf) {
      var n = NET.find(st, cur);
      return { on: st.on, cur: !cur ? 'unknown' : n ? 'in' : 'out', curRegion: n ? n.region : '', curName: n && n.name || '',
        nets: st.nets.map(function (x) { return { id: x.id, region: x.region, name: x.name || '', at: x.at, last: x.last }; }),
        seen: st.seen.map(function (x) { return { id: x.id, at: x.at.slice(0, 16), who: x.who.map(nameOf).filter(Boolean) }; }) };
    }
  };

  return { NET: NET,
    RULE: RULE, FLOWS: FLOWS, KIND_LABEL: KIND_LABEL, TYPE_LABEL: TYPE_LABEL, STAGE_LABEL: STAGE_LABEL, LEAVE_TYPES: LEAVE_TYPES, FUNERAL: FUNERAL,
    toMin: toMin, fmtMin: fmtMin, fmtDur: fmtDur, fmtDays: fmtDays, addDays: addDays, weekday: weekday, monthDays: monthDays,
    expectedOut: expectedOut, dayInfo: dayInfo, buildDay: buildDay, effective: effective, annualMinutes: annualMinutes, leaveMinutes: leaveMinutes, eventWindow: eventWindowOf,
    service: service
  };
})();
