/* 寶漾行政系統：出勤規則核心
 * 網頁（測試模式）和後端共用同一份程式：後端的 gas/AttCore.gs 內容要和這個檔案完全相同。
 * 這裡只有規則與流程，不碰試算表或網頁畫面；存取資料由呼叫端提供（store、env）。 */
var ATT = (function () {
  // ---------------- 上下班規則 ----------------
  // 正常＝上下班相隔滿 9 小時（8 小時＋午休 1 小時），幾點上班、幾點下班都可以；上下班都打了才判斷。
  // 一天打好幾段卡＝各段加起來算。沒滿 9 小時：當天有審核中的假＝審核中；加上核准的假滿 9 小時＝已審核；其他＝異常。
  var RULE = {
    earliest: 7 * 60,        // 7:00 前打卡視為 7:00
    coreFrom: 9 * 60 + 30,   // 9:30
    coreTo: 18 * 60,         // 18:00
    workSpan: 9 * 60,        // 9 小時（含午休 1 小時）
    spanFrom: '2026-12-23',  // 這天起用「滿 9 小時」判斷；以前的日子照舊規則（涵蓋 9:30–18:00），不會突然改變
    lunchFrom: 12 * 60 + 30,
    lunchTo: 13 * 60 + 30,
    segEnd: '05:00',         // 下班可以跨午夜（每一段都一樣），清晨 5:00 前打的下班算開始那一天
    segMax: 12 * 60,         // 第二段起一段最長 12 小時（補登防打錯）
    dayMax: 12 * 60,         // 勞基法 32 條：一天最多工作 12 小時（不含午休）
    otMonth: 46 * 60         // 勞基法 32 條：每月加班最多 46 小時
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
  // 審核用的時數：5 hr、2.5 hr、2.33 hr；包含午休就寫 9（−1）hr（lunch＝碰到午休幾分鐘）
  function hrNum(m) { return String(Math.round(m / 60 * 100) / 100); }
  function fmtHr(m, lunch) { return hrNum(m) + (lunch ? '（−' + hrNum(lunch) + '）' : ' ') + 'hr'; }
  // 第幾段：第一段、第二段…（打卡的 seg 空白＝第一段）
  function segNo(x) { return Math.max(1, Math.floor(Number(x && x.seg)) || 1); }
  function segName(n) { return '第' + (n <= 10 ? '一二三四五六七八九十'.charAt(n - 1) : n) + '段'; }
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
  // 打卡的 WiFi 標記：'OK'＝系統確認過是公司網路、'GPS'＝定位和公司網路都確認過（人在辦公室）、true＝以前自己勾的（沒檢查）、false＝沒有
  function wifiOf(p) { return p && (p.wifi === 'OK' || p.wifi === 'GPS') ? p.wifi : bool(p && p.wifi); }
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
  // status：ok＝正常、abnormal＝異常、working＝今天還在上班中、none＝今天還沒打卡、off＝休假日（只打一張卡是 abnormal）
  // 第二段起（打卡的 seg＝'2'、'3'…）放在 more，每一段各自看有沒有缺卡；有沒有滿 9 小時是各段加起來算
  function buildDay(date, punches, info, now, leaves) {
    var by = {};
    punches.forEach(function (p) { var n = segNo(p); (by[n] = by[n] || []).push(p); });
    var more = Object.keys(by).map(Number).filter(function (n) { return n > 1; }).sort(function (a, b) { return a - b; })
      .map(function (n) { return moreSeg(date, n, by[n], now); });
    var d = firstDay(date, by[1] || [], info, now, leaves, more);
    d.more = more;
    return d;
  }
  // 第二段起：下班時間比上班早＝翌日（next）；缺一張卡＝異常（今天、或翌日清晨 5:00 前還沒下班＝上班中）
  function moreSeg(date, n, punches, now) {
    var pin = effective(punches, 'in'), pout = effective(punches, 'out');
    var open = pin && !pout && (date === now.date || (date === addDays(now.date, -1) && now.time < RULE.segEnd));
    return {
      seg: String(n), inTime: pin ? pin.time.slice(0, 5) : '', outTime: pout ? pout.time.slice(0, 5) : '', next: !!(pin && pout && pout.time < pin.time),
      inFix: !!(pin && pin.source === 'fix'), outFix: !!(pout && pout.source === 'fix'), inWifi: wifiOf(pin), outWifi: wifiOf(pout),
      status: pin && pout ? 'ok' : open ? 'working' : 'abnormal'
    };
  }
  // 一天的每一段（第一段就是 d 自己）；還沒打過卡的段不算
  function segsOf(d) {
    return (d ? [{ seg: '1', inTime: d.inTime, outTime: d.outTime, next: d.next, inWifi: d.inWifi, outWifi: d.outWifi }] : []).concat(d && d.more || [])
      .filter(function (x) { return x.inTime || x.outTime; });
  }
  // 打滿的段換成分鐘區間（翌日加一天）
  function rangesOf(d) {
    return segsOf(d).filter(function (x) { return x.inTime && x.outTime; }).map(function (x) { return [toMin(x.inTime), outMinOf(x)]; });
  }
  // 第一段的下班在翌日清晨：打卡看打的那天，補登看時間（比上班早、清晨 5:00 前）
  function isNext(date, pin, pout) {
    if (!pin || !pout) return false;
    if (pout.source !== 'fix') return String(pout.createdAt || '').slice(0, 10) > date;
    return pout.time < pin.time && pout.time < RULE.segEnd;
  }
  // 下班換成分鐘（翌日加一天）
  function outMinOf(d) { return toMin(d.outTime) + (d.next ? 1440 : 0); }
  function firstDay(date, punches, info, now, leaves, more) {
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
    // 休假日不看時數，也不用打卡；只打了一張卡＝忘記打另一張（今天、過午夜還沒下班的先不判斷）
    if (!info.workday) {
      d.status = 'off';
      if (!today && !inT !== !outT) {
        d.status = 'abnormal';
        if (inT) { d.missingOut = true; d.reasons.push('缺下班卡'); } else { d.missingIn = true; d.reasons.push('缺上班卡'); }
      }
      return d;
    }
    if (date >= RULE.spanFrom) return spanDay(d, inMin, outMin, lv, today, more);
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

  // 好幾段時間合起來多久（重疊的不重複算）、碰到午休幾分鐘
  function unionOf(list) {
    var n = 0, end = -1;
    list.slice().sort(function (a, b) { return a[0] - b[0]; }).forEach(function (x) { var s = Math.max(x[0], end); if (x[1] > s) { n += x[1] - s; end = x[1]; } });
    return n;
  }
  function lunchOf(list) { return unionOf(list.map(function (x) { return [Math.max(x[0], RULE.lunchFrom), Math.min(x[1], RULE.lunchTo)]; }).filter(function (x) { return x[1] > x[0]; })); }
  // 每一段打卡加上當天的假一共多久（分鐘，含午休）：上午和下午都有，中間的午休也算
  // segs：[[上班, 下班]]（分鐘）；lv：[[開始, 結束]] 或 [{ from, to }]
  function withLunch(segs, lv) {
    var l = segs.concat((lv || []).map(function (x) { return Array.isArray(x) ? x : [toMin(x.from), toMin(x.to)]; }));
    if (Math.min.apply(null, l.map(function (x) { return x[0]; })) < RULE.lunchFrom && Math.max.apply(null, l.map(function (x) { return x[1]; })) > RULE.lunchTo) l.push([RULE.lunchFrom, RULE.lunchTo]);
    return l;
  }
  function spanOf(segs, lv) { return unionOf(withLunch(segs, lv)); }
  // 加班從幾分開始：當天的打卡和假從頭累計，滿 9 小時的那一刻（沒滿＝null）
  function fullAt(segs, lv) {
    var left = RULE.workSpan, end = -1, at = null;
    withLunch(segs, lv).sort(function (a, b) { return a[0] - b[0]; }).forEach(function (x) {
      var s = Math.max(x[0], end);
      if (at !== null || x[1] <= s) return;
      if (x[1] - s >= left) at = s + left; else left -= x[1] - s;
      end = x[1];
    });
    return at;
  }
  // 還可以申請加班的時間：工作日從滿 9 小時起、休假日從上班卡起，每一段到下班卡，扣掉已經申請過的（審核中也算）
  // leaves：[{ from, to }]；taken：[[開始, 結束]]；回傳 [[開始, 結束]]（分鐘）。好幾段、或已經申請過的，不到 30 分鐘的零頭不帶入
  function otFree(d, leaves, taken) {
    var segs = rangesOf(d), from = d && d.workday ? fullAt(segs, leaves) : 0;
    if (from === null) return [];
    var out = [];
    segs.forEach(function (x) { if (x[1] > from) out = out.concat(gapsOf(Math.max(x[0], from), x[1], taken)); });
    var big = out.filter(function (x) { return x[1] - x[0] >= 30; });
    return big.length || segs.length > 1 || (taken || []).some(function (t) { return t[1] > 0 && t[0] < 1440; }) ? big : out;
  }
  // 一段加班時間落在哪一段打卡裡；比上班卡早的時間＝翌日。找不到回傳 null
  function otFit(d, from, to) {
    var a = toMin(from), b = toMin(to), hit = null;
    rangesOf(d).forEach(function (x) {
      [0, 1440].forEach(function (da) { [0, 1440].forEach(function (db) { if (!hit && b + db > a + da && a + da >= x[0] && b + db <= x[1]) hit = [a + da, b + db]; }); });
    });
    return hit;
  }
  // 滿 9 小時的判斷（lv 只有已核准的假；審核中的假在 dayOf 處理）
  function spanDay(d, inMin, outMin, lv, today, more) {
    var leave = function () { d.status = 'ok'; d.reasons = ['請假']; d.leaveDone = 1; return d; };
    if (d.inTime && d.outTime) {
      var segs = [[inMin, outMin]].concat((more || []).filter(function (x) { return x.inTime && x.outTime; }).map(function (x) { return [toMin(x.inTime), outMinOf(x)]; }));
      if (spanOf(segs) >= RULE.workSpan) return d;
      if (lv.length && spanOf(segs, lv) >= RULE.workSpan) return leave();
      // 後面還有一段沒打完：還在上班＝先不判斷；缺卡＝異常標在那一段
      var open = (more || []).filter(function (x) { return !x.inTime || !x.outTime; });
      if (open.length) { d.status = open.some(function (x) { return x.status === 'working'; }) ? 'working' : 'part'; return d; }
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
  // 從目前這關往後找：輪到申請人自己（或沒有審核人）的關卡自動跳過，HR 這關不跳過（HR 自己的單也要自己核准）；全部通過回傳 true
  function advance(req, applicant, people, by, now) {
    while (req.stage < req.stages.length) {
      var who = approverId(req.stages[req.stage], applicant, people);
      if (who && (who !== applicant.id || req.stages[req.stage] === 'hr')) return false;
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
  // yearDays＝每年上限；monthDays＝每月上限；relation＝依親屬關係決定天數；was＝[到哪一年為止, 以前的天數]；calendar＝假日也算（連續請）
  var LEAVE_TYPES = [
    { key: 'annual', name: '特休' },
    { key: 'comp', name: '補休' },
    { key: 'personal', name: '事假', yearDays: 14 },
    { key: 'family', name: '家庭照顧假', yearDays: 7 },
    { key: 'sick', name: '病假', yearDays: 30 },
    { key: 'menstrual', name: '生理假', monthDays: 1, only: 'F' },
    { key: 'marriage', name: '婚假', days: 14, event: '結婚日', firstUse: true },
    { key: 'funeral', name: '喪假', relation: true, event: '死亡日' },
    { key: 'injury', name: '公傷病假' },
    { key: 'official', name: '公假' },
    { key: 'maternity', name: '產假', yearDays: 98, was: [2026, 56], calendar: true, firstUse: true, only: 'F' },
    { key: 'prenatal', name: '產檢假', yearDays: 7, firstUse: true, only: 'F' },
    { key: 'paternity', name: '陪產檢及陪產假', yearDays: 14, was: [2026, 7], firstUse: true, only: 'M' },
    { key: 'aboriginal', name: '原住民族歲時祭儀假', yearDays: 3, only: 'abo' }
  ];
  var FUNERAL = [
    { key: 'p', name: '父母、養父母、繼父母、配偶', days: 8 },
    { key: 'g', name: '祖父母、子女、配偶之父母、配偶之養父母或繼父母', days: 6 },
    { key: 'o', name: '曾祖父母、兄弟姊妹、配偶之祖父母', days: 3 }
  ];
  function yearDaysOf(t, year) { return t.was && Number(year) <= t.was[0] ? t.was[1] : t.yearDays || 0; }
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
  // 曆年制，算法和勞動部特休試算系統一樣：這一年分成到職日前、後兩段年資，各照幾個月又幾天的比例算，
  // 每一段先取到小數第 2 位、再進位到 0.1 天；一天＝8 小時
  function annualMinutes(hireDate, year) { return Math.round(annualDays(hireDate, Number(year)) * DAY); }
  function up1(x) { return Math.ceil(Math.floor(x * 100 + 1e-6) / 10 - 1e-9) / 10; }
  function annualDays(hireDate, year) { return annualPlan(hireDate, year).reduce(function (t, x) { return up1(t + x.days); }, 0); }
  // 曆年制每一段：{ n: 滿幾年（0＝滿半年）, from, to, days }
  function annualPlan(hireDate, year) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate || '')) return [];
    var hired = hireDate;
    if (hireDate.slice(5) === '02-29') hireDate = hireDate.slice(0, 4) + '-03-01';
    var p = hireDate.split('-').map(Number), n = year - p[0]; // n＝今年到職日滿幾年
    if (n < 0) return [];
    var day = year + hireDate.slice(4), half = halfOf(hired), first = year + '-01-01', last = year + '-12-31';
    var dim = function (y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
    // 1/1 到到職日之前有幾個月（剩下的天數除以那個月的天數）
    var days = p[2] > 1 ? dim(p[0], p[1]) : p[1] > 1 ? dim(p[0], p[1] - 1) : 31;
    var part = p[1] - 1 + (p[2] - 1) / days;
    if (n === 0) return part >= 6 ? [] : [{ n: 0, from: half, to: last, days: up1(3 - up1(3 * part / 6)) }]; // 到職那年：滿半年到年底
    if (part === 0) return [{ n: n, from: first, to: last, days: annualTier(n) }];
    var prev = n > 1 ? annualTier(n - 1) : 3, next = annualTier(n);
    var a = n > 1 ? up1(prev * part / 12) : part >= 6 ? 3 : up1(3 * part / 6);
    var b = up1(next - up1(next * part / 12));
    if (up1(a + b) > next) b = up1(next - a);
    return [{ n: n - 1, from: n === 1 && half > first ? half : first, to: addDays(day, -1), days: a }, { n: n, from: day, to: last, days: b }];
  }
  // 滿半年那天；那個月沒有那一天（8/31 到職）就是下個月 1 日，和勞動部一樣
  function halfOf(d) { var h = shiftDate(d, 0, 6); return h.slice(8) === d.slice(8) ? h : h.slice(0, 8) + '01'; }
  // 週年制，這一年給的特休：{ n, from, to, days }；第二年會有滿半年和滿 1 年兩段
  function annualYear(hireDate, year) {
    var n = year - Number(String(hireDate).slice(0, 4)), out = [];
    if (n === 0 || n === 1) out.push({ n: 0, from: halfOf(hireDate), to: addDays(shiftDate(hireDate, 1, 0), -1), days: 3 });
    if (n > 0) out.push({ n: n, from: shiftDate(hireDate, n, 0), to: addDays(shiftDate(hireDate, n + 1, 0), -1), days: annualTier(n) });
    return out;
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
    // 沒滿 9 小時、但 HR 在當天的卡都有了之後人工核准＝看過了，算「已審核」（以前 HR 本人請假會跳過 HR 這關，那些單看後面的審核人）
    // 打完卡前就核准的、核准後又改過打卡時間的不算
    function segsIn(list) {
      var by = {};
      list.forEach(function (x) { var n = segNo(x); (by[n] = by[n] || []).push(x); });
      return Object.keys(by).map(function (n) { return by[n]; });
    }
    function hrSeen(p, date, list) {
      var at = segsIn(list).map(function (l) { return ['in', 'out'].map(function (k) { var x = effective(l, k); return String(x && x.createdAt || ''); }); }).join().split(',').sort().pop();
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
      d.pendingFix = 0;
      pf.forEach(function (r) {
        var n = segNo(dataOf(r)), x = n === 1 ? d : d.more.filter(function (y) { return y.seg === String(n); })[0];
        if (!x) { x = { seg: String(n), inTime: '', outTime: '', status: 'none' }; d.more.push(x); d.more.sort(function (a, b) { return a.seg - b.seg; }); }
        x.pendingFix = (x.pendingFix || 0) + 1;
      });
      return d;
    }
    // ---- 審核時系統幫忙檢查的資料（只檢查、不自動通過；核准或退件都由人按） ----
    // 日別：工作日、國定假日・名稱、休息日（六）、例假（日）、停班・名稱（HR 設的）。off＝不用上班
    function dayKind(date, p) {
      var f = infoFor(date, p), w = weekday(date), base = w === 0 ? '例假' : w === 6 ? '休息日' : f.manual ? '停班' : '國定假日';
      if (f.workday) return { text: '工作日', off: false, base: '工作日' };
      return { text: base + (f.name && f.name !== base ? '・' + f.name : ''), off: true, base: base };
    }
    function dayText(date) { return md(date) + '（' + '日一二三四五六'.charAt(weekday(date)) + '）'; }
    function clock(m) { return (m >= 1440 ? '翌日 ' : '') + fmtMin(m % 1440); }
    function timeText(a, b) { return clock(a) + ' – ' + clock(b); }
    // 這張假單在某一天的時間（9:00–18:00 裡面的）
    function leaveOn(x, date) { return [Math.max(540, date === x.fromDate ? toMin(x.fromTime) : 540), Math.min(1080, date === x.toDate ? toMin(x.toTime) : 1080)]; }
    function hoursOf(ranges) { return fmtHr(unionOf(ranges), lunchOf(ranges)); }
    // 每一段打卡：最後一段沒打完寫 --:--
    function segRows(d) {
      return segsOf(d).map(function (x) {
        var ok = x.inTime && x.outTime, g = ok ? [toMin(x.inTime), outMinOf(x)] : null;
        return { name: segName(segNo(x)), time: ok ? timeText(g[0], g[1]) : (x.inTime || '--:--') + ' – ' + (x.outTime || '--:--'), hr: g ? fmtHr(g[1] - g[0]) : '', g: g };
      });
    }
    // 打卡時數：只有一段就寫在那一段，好幾段才有小計（午休只寫一次，寫在最後的時數）
    function segTotal(rows, warn) {
      var g = rows.map(function (x) { return x.g; }).filter(Boolean), sum = null;
      if (g.length === 1 && rows.length === 1) { rows[0].hr = hoursOf(g); rows[0].warn = warn; }
      else if (g.length) sum = { hr: hoursOf(g), warn: warn };
      return { rows: rows.map(function (x) { return { name: x.name, time: x.time, hr: x.hr, warn: !!x.warn }; }), sum: sum };
    }
    // 打卡加上假有沒有滿 9 小時：1＝滿、0＝沒滿；net＝上下午剛好都不含中午，扣掉午休已經滿 8 小時
    function fullOf(segs, lv) { return { ok: spanOf(segs, lv) >= RULE.workSpan, net: unionOf(withRange(segs, lv)) < RULE.workSpan }; }
    function withRange(segs, lv) { return segs.concat((lv || []).map(function (l) { return [toMin(l.from), toMin(l.to)]; })); }
    var OK9 = '已滿 9 hr', NO9 = '未滿 9 hr';
    // 某一天打卡加上所有的假（核准的、審核中的）：ok＝滿了沒（null＝還不知道）、text＝原因
    function dayNote(p, date, now) {
      var lv = leavesOn(p.id, date).concat(pendingLeavesOn(p.id, date)), d = dayOf(p, date, now), f;
      if (spanOf([], lv) >= RULE.workSpan) return { ok: true, all: true, text: '整天請假' };
      if (date > now.date) return { ok: null, text: '還沒打完卡' };
      if (d.pendingFix || d.more.some(function (x) { return x.pendingFix; })) return { ok: null, text: '補登審核中' };
      var bad = segsOf(d).filter(function (x) { return !x.inTime || !x.outTime; })[0];
      if (!bad && (d.inTime || d.more.length)) {
        f = fullOf(rangesOf(d), lv);
        if (f.ok) return { ok: true, text: f.net ? '扣午休已滿 8 hr' : OK9 };
      }
      if (date === now.date && (bad || !d.inTime) || bad && lastSeg(d) === bad && !bad.outTime && (d.status === 'working')) return { ok: null, text: '還沒打完卡' };
      if (!d.inTime && !d.outTime && !d.more.length) return { ok: false, text: '沒有打卡' };
      if (bad) return { ok: false, text: '缺' + (bad.inTime ? '下' : '上') + '班卡' };
      return { ok: false, text: NO9 };
    }
    function note(ok, bad) { return bad.length ? bad.join('、') + '，請確認' : ok + '，可以通過'; }
    // 這張假別還能請多久（不算這張）、這張要扣多久；沒有額度的假不寫
    function leaveLeft(p, r, x) {
      var t = leaveType(x.leaveType), b = t && balances(p, x.fromDate.slice(0, 4), r.id, x.fromDate.slice(0, 7)).filter(function (y) { return y.key === t.key; })[0];
      var left = t && t.event ? eventLeft(p, x, r.id) : b ? b.remaining : null;
      return left === null ? null : { name: t.name + '剩餘', hr: fmtHr(left, x.minutes), warn: x.minutes > left };
    }
    // 同一天（跨天的假＝那幾天）的其他申請
    function othersOf(p, r, from, to) {
      return reqs().filter(function (o) {
        var e = dataOf(o);
        return o.id !== r.id && o.staffId === p.id && live(o) && (e.fromDate || e.date) <= to && (e.toDate || e.date) >= from;
      }).map(function (o) {
        var e = dataOf(o), day = from === to ? '' : md(e.fromDate || e.date) + ' ', rows;
        if (o.type === 'leave') {
          var one = from === to || e.fromDate === e.toDate, g = one ? leaveOn(e, from === to ? from : e.fromDate) : null;
          rows = [one ? [day + timeText(g[0], g[1]), hoursOf([g])] : [md(e.fromDate) + ' ' + e.fromTime + ' – ' + md(e.toDate) + ' ' + e.toTime, fmtHr(e.minutes)]];
        } else if (o.type === 'ot') rows = otItems(e).map(function (y) { var g = [otAt(y, 'from'), otAt(y, 'to')]; return [day + timeText(g[0], g[1]), hoursOf([g])]; });
        else rows = [[day + fixText(e), '']];
        return { name: title(o), ok: o.status === 'approved', rows: rows };
      });
    }
    // 這個月的加班（已核准＋審核中，含這張）；國定假日 8 小時以內不算
    function otMonth(p, date) {
      var by = {}, n = 0;
      reqs().forEach(function (r) {
        var e = dataOf(r);
        if (r.staffId === p.id && r.type === 'ot' && live(r) && String(e.date).slice(0, 7) === date.slice(0, 7)) by[e.date] = (by[e.date] || 0) + Number(e.minutes || 0);
      });
      Object.keys(by).forEach(function (dt) { n += dayKind(dt, p).base === '國定假日' ? Math.max(0, by[dt] - DAY) : by[dt]; });
      return n;
    }
    // 到這一天為止連續打卡幾天（最多數到 7）
    function streak(p, date) {
      var has = {}, n = 0;
      punchesOf(p.id, addDays(date, -6), date).forEach(function (x) { has[x.date] = true; });
      while (n < 7 && has[addDays(date, -n)]) n++;
      return n;
    }
    function checkOf(p, r, now) {
      var x = dataOf(r), out = r.type === 'leave' ? checkLeaveOf(p, r, x, now) : r.type === 'ot' ? checkOtOf(p, r, x, now) : checkFixOf(p, r, x, now);
      out.others = othersOf(p, r, x.fromDate || x.date, x.toDate || x.date);
      if (r.mode === 'cancel' || r.stages[r.stage] !== 'hr') out.note = ''; // 後面的審核人看得到 HR 寫的備註；申請取消的不帶
      return out;
    }
    function apOf(p, date, rows, total) { var k = dayKind(date, p); return { date: dayText(date), kind: k.text, off: k.off, rows: rows, total: total || '' }; }
    function checkLeaveOf(p, r, x, now) {
      var left = leaveLeft(p, r, x), more = left ? [left] : [], lack = left && left.warn ? [left.name + '不夠'] : [], days = [], g, d; // 不夠：送出後額度變少
      if (x.fromDate === x.toDate) {
        g = leaveOn(x, x.fromDate); d = dayOf(p, x.fromDate, now);
        var n = dayNote(p, x.fromDate, now), t = segTotal(segRows(d), n.ok === false);
        return { ap: apOf(p, x.fromDate, [[timeText(g[0], g[1]), hoursOf([g])]]), rows: t.rows, sum: t.sum, more: more, note: note(n.text, (n.ok ? [] : [n.text]).concat(lack)) };
      }
      var gross = 0, lunch = 0, notes = [];
      for (var dt = x.fromDate, i = 0; dt <= x.toDate && i < 400; dt = addDays(dt, 1), i++) {
        var k = dayKind(dt, p);
        if (k.off && !leaveType(x.leaveType).calendar) { days.push({ date: dayText(dt), kind: k.text, off: true, rows: [] }); continue; }
        g = leaveOn(x, dt);
        if (g[1] <= g[0]) g = null;
        if (g) { gross += g[1] - g[0]; lunch += lunchOf([g]); }
        var nt = dayNote(p, dt, now), rows = segRows(dt > now.date ? null : dayOf(p, dt, now)), all = rows.map(function (y) { return y.g; }).concat([g]).filter(Boolean);
        nt.date = dt; notes.push(nt);
        days.push({ date: dayText(dt), kind: k.text, off: false, rows: rows.map(function (y) { return [y.time, y.hr]; }).concat(g ? [[timeText(g[0], g[1]), '請假 ' + (rows.length ? fmtHr(g[1] - g[0]) : hoursOf([g]))]] : []),
          sum: all.length > 1 ? { hr: hoursOf(all), warn: nt.ok === false } : null });
      }
      var bad = notes.filter(function (y) { return !y.ok; }).map(function (y) { return md(y.date) + ' ' + y.text; });
      return { ap: { multi: true, rows: [[md(x.fromDate) + ' ' + x.fromTime + ' – ' + md(x.toDate) + ' ' + x.toTime, fmtHr(gross, lunch)]] }, days: days, more: more,
        note: note(notes.every(function (y) { return y.all; }) ? '整天請假' : '每天都已滿 9 hr', bad.concat(lack)) };
    }
    function checkOtOf(p, r, x, now) {
      var d = dayOf(p, x.date, now), g = rangesOf(d), k = dayKind(x.date, p), items = otItems(x).map(function (y) { return [otAt(y, 'from'), otAt(y, 'to')]; });
      var month = otMonth(p, x.date), long = unionOf(g) - lunchOf(g) > RULE.dayMax, t = segTotal(segRows(d), long), bad = [];
      if (long) bad.push('當天工作超過 12 hr');
      if (month > RULE.otMonth) bad.push('本月加班超過 46 hr');
      if (d.workday) {
        var from = fullAt(g, leavesOn(p.id, x.date).concat(pendingLeavesOn(p.id, x.date)));
        if (items.some(function (y) { return from === null || y[0] < from; })) bad.push('有滿 9 hr 以前的時間');
      }
      if (items.some(function (y) { return !g.some(function (z) { return z[0] <= y[0] && z[1] >= y[1]; }); })) bad.push('加班時間不在打卡時間裡'); // 送出後打卡又改過
      if (k.base === '例假') bad.push('例假加班');
      if (streak(p, x.date) >= 7) bad.push('連續上班第 7 天');
      return { ap: apOf(p, x.date, items.map(function (y) { return [timeText(y[0], y[1]), hoursOf([y])]; }), items.length > 1 ? hoursOf(items) : ''), rows: t.rows, sum: t.sum,
        more: [{ name: '本月加班', hr: fmtHr(month), max: '46 hr', warn: month > RULE.otMonth }], note: note(k.off ? k.base + '加班' : '沒有超過 12 hr', bad) };
    }
    function checkFixOf(p, r, x, now) {
      var list = punchesOf(p.id, x.date, x.date).filter(function (y) { return y.reqId !== r.id || r.mode === 'cancel'; }), info = infoFor(x.date, p), k = dayKind(x.date, p), n = segNo(x), f = fixParts(x);
      var lv = leavesOn(p.id, x.date).concat(pendingLeavesOn(p.id, x.date)), before = buildDay(x.date, list, info, now, []);
      // 假裝這張已經核准，看補登後是幾點到幾點
      var after = buildDay(x.date, list.concat(['in', 'out'].filter(function (y) { return f[y + 'Time']; }).map(function (y) {
        return { kind: y, time: f[y + 'Time'] + ':00', source: 'fix', seg: n > 1 ? String(n) : '', createdAt: now.stamp + 'z' };
      })), info, now, []);
      var g = rangesOf(after), one = segsOf(after).filter(function (y) { return segNo(y) === n; }), row = segRows({ more: one })[0], miss = segsOf(after).filter(function (y) { return !y.inTime || !y.outTime; })[0];
      var full = fullOf(g, lv), short = info.workday && !miss && !full.ok, many = segsOf(after).length > 1, bad = [];
      if (miss) bad.push(segName(segNo(miss)) + '缺' + (miss.inTime ? '下' : '上') + '班卡');
      else if (short) bad.push(NO9);
      var nth = reqs().filter(function (o) { return o.staffId === p.id && o.type === 'fix' && dataOf(o).date === x.date && String(o.createdAt) <= String(r.createdAt); }).length;
      return { ap: apOf(p, x.date, [[fixText(x), '']]), rows: segTotal(segRows(before), false).rows, sum: null,
        after: { name: '補登後', seg: many ? segName(n) : '', time: row.time, hr: row.g ? many ? row.hr : hoursOf([row.g]) : '', warn: short && !many, sum: many && g.length ? { hr: hoursOf(g), warn: short } : null },
        more: [{ name: '這天補登', hr: '第 ' + nth + ' 次' }], note: note(k.off ? k.base + '補登' : full.net ? '扣午休已滿 8 hr' : OK9, bad) };
    }
    // 過了午夜（清晨 5:00 前）：最後一段還沒下班，或過了午夜才下班，5:00 前卡片都留在開始那一天（不會誤打成新一天的上班）
    // 最後一段在午夜前就下班的、今天已經有上班卡的，就是新的一天
    function openDay(p, now) {
      if (now.time >= RULE.segEnd) return null;
      var d = dayOf(p, addDays(now.date, -1), now), x = lastSeg(d);
      if (!x || !x.inTime || (x.outTime && !x.next)) return null;
      return dayOf(p, now.date, now).inTime ? null : d;
    }
    function lastSeg(d) { return segsOf(d).pop() || null; }
    function canExport(me) { return me.role === 'admin' || !!(env.canExport && env.canExport(me)); }
    function activePeople() { return env.people().filter(function (p) { return p.active !== false; }); }
    // 異常原因：HR 和本人看得到；其他人看別人時只看正常／異常
    function canDetail(me, p) { return me.role === 'admin' || !p || me.id === p.id; }
    function detail(me, d, p) { if (!canDetail(me, p)) d.reasons = []; return d; }

    function title(r) {
      if (r.type === 'leave') { var t = leaveType(dataOf(r).leaveType); return t ? t.name : '請假'; }
      if (r.type === 'ot') return '加班換' + (dataOf(r).comp ? '補休' : '加班費');
      return TYPE_LABEL[r.type] || r.type;
    }
    function segText(d) { return segNo(d) > 1 ? segName(segNo(d)) + ' ' : ''; }
    function fixText(d) {
      var f = fixParts(d);
      return segText(d) + [f.inTime ? '上班 ' + f.inTime : '', f.outTime ? '下班 ' + (d.next ? '翌日 ' : '') + f.outTime : ''].filter(Boolean).join('、');
    }
    // 加班單的每一段時間（一張單可以有好幾段）
    function otItems(d) { return d.items || [d]; }
    function otText(x) { return (x.fromNext ? '翌日 ' : '') + x.from + '–' + (x.toNext ? '翌日 ' : '') + x.to; }
    function summary(r) {
      var d = dataOf(r);
      if (r.type === 'fix') return md(d.date) + ' ' + fixText(d);
      if (r.type === 'leave') {
        return md(d.fromDate) + ' ' + d.fromTime + ' – ' + (d.toDate === d.fromDate ? '' : md(d.toDate) + ' ') + d.toTime + '（' + fmtDays(d.minutes) + '）';
      }
      if (r.type === 'ot') return md(d.date) + ' ' + otItems(d).map(otText).join('、') + '（' + fmtHr(d.minutes) + '，' + (d.comp ? '補休' : '加班費') + '）';
      return '';
    }
    // 清單標題：11/30 事假 1天、11/27 加班換補休 2 hr、11/26 補登 上班 09:00
    function head(r) {
      var d = dataOf(r);
      if (r.type === 'fix') return md(d.date) + ' 補登 ' + fixText(d);
      if (r.type === 'leave') return md(d.fromDate) + ' ' + title(r) + ' ' + shortDur(d.minutes);
      if (r.type === 'ot') return md(d.date) + ' ' + title(r) + ' ' + fmtHr(d.minutes);
      return title(r);
    }
    // 手機清單用的短主旨「日期 事件」：01/05 特休1天、12/28 加班2小時、12/27 補登上班
    function shortHead(r) {
      var d = dataOf(r);
      if (r.type === 'leave') return md(d.fromDate) + ' ' + title(r) + shortDur(d.minutes);
      if (r.type === 'ot') return md(d.date) + ' 加班' + shortDur(d.minutes, true);
      if (r.type === 'fix') { var f = fixParts(d); return md(d.date) + ' 補登' + segText(d).trim() + [f.inTime ? '上班' : '', f.outTime ? '下班' : ''].filter(Boolean).join('、'); }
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
        else if (h.act === 'skip' && /^HR 自動通過/.test(h.note || '')) out.push({ date: day(h.t), who: STAGE_LABEL.hr, act: '自動通過', state: 'done' });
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
        check: mineToDo ? checkOf(p, r, env.now()) : null, // 審核時看的資料和先帶入的備註
        steps: stepsOf(r, p),
        id: r.id, type: r.type, typeLabel: TYPE_LABEL[r.type] || r.type, title: title(r), staff: p.en, staffName: fullName(p),
        mine: !!(viewer && viewer.id === r.staffId), data: r.data, pendingData: r.pendingData || null, mode: r.mode || '',
        status: r.status, hrOk: !!r.hrOk, stageLabel: r.status === 'pending' ? STAGE_LABEL[r.stages[r.stage]] : '',
        waitingFor: who ? en(who) : '', canDecide: !!(viewer && who && who === viewer.id), history: r.history || [],
        createdAt: r.createdAt, summary: summary(r), head: head(r), label: head(r), short: shortHead(r), auto: isAuto(r)
      };
    }

    // ---------- 假勤餘額 ----------
    function balances(p, year, skipId, month) {
      var mine = reqs().filter(function (r) { return r.staffId === p.id && r.id !== skipId; });
      var used = {}, hold = {}; // hold＝其中審核中的
      mine.filter(function (r) { return r.type === 'leave' && live(r) && String(dataOf(r).fromDate).slice(0, 4) === String(year); }).forEach(function (r) {
        var d = dataOf(r);
        used[d.leaveType] = (used[d.leaveType] || 0) + Number(d.minutes || 0);
        if (r.status === 'pending' && (d.leaveType !== 'menstrual' || String(d.fromDate).slice(0, 7) === month)) hold[d.leaveType] = (hold[d.leaveType] || 0) + Number(d.minutes || 0);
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
        else if (t.yearDays) total = yearDaysOf(t, year) * DAY;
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
          closed: closed, legal: t.days || yearDaysOf(t, year) || t.monthDays || 0, pending: hold[t.key] || 0, period: period, event: t.event || '' };
      });
    }
    function eligible(p, t) {
      if (t.only === 'F' || t.only === 'M') return p.gender === t.only;
      if (t.only === 'abo') return !!p.aboriginal;
      return true;
    }
    // 婚假、喪假：依事件日期計算期限與已用時數
    function eventWindow(t, ev) { return eventWindowOf(t.key, ev); }
    function relOf(x) { return FUNERAL.filter(function (f) { return f.key === x.relation; })[0]; }
    // 同一件事（結婚、同一位親屬）還能請多久
    function eventLeft(p, x, skipId) {
      var t = leaveType(x.leaveType), rel = t.relation ? relOf(x) : null, left = (rel ? rel.days : t.days || 0) * DAY;
      reqs().forEach(function (r) {
        if (r.id === skipId || r.staffId !== p.id || r.type !== 'leave' || !live(r)) return;
        var d = dataOf(r);
        if (d.leaveType === t.key && d.eventDate === x.eventDate && (!t.relation || d.relation === x.relation)) left -= Number(d.minutes || 0);
      });
      return Math.max(0, left);
    }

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
      var n = segNo(data), all = segsOf(day), same = function (k) { return all.filter(function (y) { return segNo(y) === k; })[0]; };
      var cur = same(n) || {}, inT = x.inTime || cur.inTime, outT = x.outTime || cur.outTime;
      var before = all.filter(function (y) { return segNo(y) < n; }).pop(), after = all.filter(function (y) { return segNo(y) > n; })[0];
      // 第一段：下班比上班早、清晨 5:00 前＝翌日（跟打卡一樣算前一天）；第二段起：下班比上班早＝翌日
      var late = n > 1 ? !!outT && !!inT && outT <= inT : !!(x.outTime && inT && x.outTime < inT && x.outTime < RULE.segEnd);
      if (n > 1) {
        x.seg = String(n);
        if (!inT) throw new Error(segName(n) + '還沒有上班卡，請一起填上班時間');
        if (outT && toMin(outT) + (late ? 1440 : 0) - toMin(inT) > RULE.segMax) throw new Error(segName(n) + '最長 12 小時，請確認時間');
        if (!cur.inTime && !cur.outTime && (segNo(before) !== n - 1 || !before.outTime)) throw new Error('請先補登' + segName(n - 1) + '的下班卡');
      } else if (x.inTime && x.outTime && x.outTime <= x.inTime && !late) throw new Error('下班時間要晚於上班時間');
      if (x.outTime && late) x.next = true;
      if (x.inTime && before && before.outTime && (before.next || x.inTime < before.outTime)) throw new Error(segName(n) + '上班要在' + segName(segNo(before)) + '下班（' + before.outTime + '）之後');
      if (x.outTime && after && after.inTime && (late || x.outTime > after.inTime)) throw new Error(segName(n) + '下班要在' + segName(segNo(after)) + '上班（' + after.inTime + '）之前');
      if (x.inTime) noFuture(x.date, x.inTime, now, '不能補登未來的時間');
      if (x.outTime) noFuture(late ? addDays(x.date, 1) : x.date, x.outTime, now, '不能補登未來的時間');
      if (x.date < addDays(now.date, -400)) throw new Error('日期太久以前了');
      if (!x.reason) throw new Error('請填寫原因');
      var dup = reqs().filter(function (r) { return r.id !== skipId && r.staffId === me.id && r.type === 'fix' && r.status === 'pending' && dataOf(r).date === x.date && segNo(dataOf(r)) === n; })[0];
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
      x.minutes = leaveMinutes(x.fromDate, x.fromTime, x.toDate, x.toTime, t.calendar ? null : isWorkdayFor(me));
      if (!x.minutes) throw new Error('這段時間不是上班時間');
      if (t.event) {
        // 婚假（結婚日前 10 天起 3 個月內）、喪假（死亡日起 100 天內，可分次）：依同一事件計算
        if (!/^\d{4}-\d{2}-\d{2}$/.test(x.eventDate)) throw new Error('請選擇' + t.event);
        var w = eventWindow(t, x.eventDate);
        if (x.fromDate < w.from || x.toDate > w.to) throw new Error(t.name + '要在 ' + w.from.replace(/-/g, '/') + ' 到 ' + w.to.replace(/-/g, '/') + ' 之間請完');
        if (t.relation && !relOf(x)) throw new Error('請選擇親屬');
        var rest = eventLeft(me, x, skipId);
        if (x.minutes > rest) throw new Error(t.name + '只剩 ' + fmtDays(rest));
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
    // data.items：[{ from, to }]，或只有一段 { from, to }；每一段都要在當天的打卡時間裡
    function checkOt(me, data, now, skipId) {
      var x = { date: String(data.date || ''), comp: !!data.comp }, rows = Array.isArray(data.items) && data.items.length ? data.items : [data];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date)) throw new Error('請選擇日期');
      if (rows.length > 20) throw new Error('加班時間太多段了');
      var d = dayOf(me, x.date, now), got = [];
      var list = rows.map(function (o) {
        var y = { from: String(o && o.from || ''), to: String(o && o.to || '') };
        if (!/^\d{2}:\d{2}$/.test(y.from) || !/^\d{2}:\d{2}$/.test(y.to)) throw new Error('請填寫開始和結束時間');
        if (y.from === y.to) throw new Error('結束要晚於開始');
        if (!rangesOf(d).length) throw new Error('這一天沒有完整的上下班打卡');
        var t = otFit(d, y.from, y.to);
        if (!t) throw new Error(y.from + '–' + y.to + ' 不在當天的打卡時間裡');
        if (t[0] >= 1440) y.fromNext = true;
        if (t[1] >= 1440) y.toNext = true;
        noFuture(y.toNext ? addDays(x.date, 1) : x.date, y.to, now, '加班要在加班之後才申請');
        y.minutes = t[1] - t[0] - lunchOf([t]);
        if (y.minutes <= 0) throw new Error('加班時數要大於 0');
        if (got.concat(taken(me, x.date, skipId)).some(function (g) { return t[0] < g[1] && g[0] < t[1]; })) throw new Error(got.some(function (g) { return t[0] < g[1] && g[0] < t[1]; }) ? '加班時間重疊了' : '這段時間已經申請過加班');
        got.push(t); y.at = t[0];
        return y;
      }).sort(function (a, b) { return a.at - b.at; });
      list.forEach(function (y) { delete y.at; });
      x.minutes = list.reduce(function (n, y) { return n + y.minutes; }, 0);
      if (list.length > 1) x.items = list;
      else ['from', 'to', 'fromNext', 'toNext'].forEach(function (k) { if (list[0][k]) x[k] = list[0][k]; });
      return x;
    }
    // 已經申請過的加班時間（分鐘，審核中也算）；前一天、隔天的單也要比（加班可能跨日）
    function taken(p, date, skipId) {
      var near = {}, out = [];
      near[date] = 0; near[addDays(date, 1)] = 1440; near[addDays(date, -1)] = -1440;
      reqs().forEach(function (r) {
        var e = dataOf(r);
        if (r.id === skipId || r.staffId !== p.id || r.type !== 'ot' || !live(r) || near[e.date] === undefined) return;
        otItems(e).forEach(function (y) { out.push([otAt(y, 'from') + near[e.date], otAt(y, 'to') + near[e.date]]); });
      });
      return out;
    }
    var CHECK = { fix: checkFix, leave: checkLeave, ot: checkOt };

    // 申請單生效／撤銷時，實際改動打卡資料（請假、加班不用改打卡，直接從申請單計算）
    function effect(r, eff, now) {
      if (!eff || r.type !== 'fix') return;
      applyFix(r, eff, now);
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
            source: 'fix', reqId: r.id, voided: '', createdAt: now.stamp, seg: segNo(eff.data) > 1 ? String(segNo(eff.data)) : '', wifi: '' });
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

    // 以前（2026 年底前）自動通過的單：清單上照樣標「自動通過」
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
        var eff = start(r, me, people, FLOWS[type], now.stamp);
        save(r, true);
        effect(r, eff, now);
        env.audit(me.en, '送出' + title(r), summary(r));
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
        eff2 = start(cur, me, people, FLOWS[cur.type], now.stamp);
      } else if (cur.status === 'pending' && cur.hrOk && !cur.mode) {
        var rest = cur.stages.slice(cur.stage);
        cur.data = y; cur.hrOk = false;
        cur.history.push({ t: now.stamp, by: me.en, act: 'edit', note: y.reason || '' });
        eff2 = start(cur, me, people, ['hr'].concat(rest), now.stamp);
      } else if (cur.status === 'approved' || (cur.status === 'pending' && cur.mode === 'edit')) {
        cur.mode = 'edit'; cur.pendingData = y;
        cur.history.push({ t: now.stamp, by: me.en, act: 'edit', note: y.reason || '' });
        eff2 = start(cur, me, people, ['hr'], now.stamp);
      } else throw new Error('這張申請單目前不能修改');
      save(cur, false);
      effect(cur, eff2, now);
      env.audit(me.en, '修改' + title(cur), summary(cur));
      if (!eff2) notifyNext(cur);
      return reqView(cur, me);
    }

    // 加班：一次送出好幾段（rows：[{ from, to, comp }]），換補休和換加班費自動拆成兩張單
    function saveOt(me, id, data) {
      if (!Array.isArray(data.rows)) return saveReq(me, id, 'ot', data);
      var now = env.now(), of = function (c) { return { date: data.date, comp: c, items: data.rows.filter(function (o) { return !!(o && o.comp) === c; }) }; };
      var both = [of(true), of(false)].filter(function (g) { return g.items.length; });
      if (!both.length) throw new Error('請填寫加班時間');
      // 修改時，原本那張單留給同一種的；另一種是新的一張
      if (id && both.length > 1 && !dataOf(reqById(id)).comp) both.reverse();
      checkOt(me, { date: data.date, items: data.rows }, now, id); // 先全部檢查過，才開始存
      return both.map(function (g, i) { return saveReq(me, i ? '' : id, 'ot', g); }).reduce(function (a, b) { a.also = b; return a; });
    }

    // 這個人能不能用辦公室打卡（地區有開就可以）
    function locOn(me) { return !!(env.loc && env.loc.on(me)); }

    return {
      leaveTypes: function () { return { types: LEAVE_TYPES, funeral: FUNERAL }; },
      // 首頁：今天的狀態
      today: function (me) {
        var now = env.now();
        var d = openDay(me, now) || dayOf(me, now.date, now); // 過了午夜還沒下班：先留在開始那一天
        return { now: now.time.slice(0, 5), day: d, next: d.inTime ? 'out' : 'in', locOn: locOn(me) };
      },
      // 還沒更新的舊網頁會呼叫（以前打完下班卡自動判定假單）：現在一律由人審核，不做事
      settle: function (me) { return { passed: 0, today: this.today(me) }; },
      // 打卡提醒：今天要不要提醒（放假、到職前、已經打過這張卡、那段時間在請假 → 不提醒）
      shouldRemind: function (p, kind, now) {
        // 清晨 5:00 前的下班提醒是提醒昨天那一段：還沒下班才提醒
        if (kind === 'out' && now.time < RULE.segEnd) { var y = openDay(p, now); return !!y && !lastSeg(y).outTime; }
        var d = dayOf(p, now.date, now);
        if (!d.workday || d.status === 'before') return false;
        if (kind === 'in' ? d.inTime : d.outTime) return false;
        var lv = leavesOn(p.id, now.date).map(function (l) { return [toMin(l.from), toMin(l.to)]; });
        // 上班看 9:30 那一刻、下班看應下班前一分鐘，有請假就不提醒
        var at = kind === 'in' ? RULE.coreFrom : (toMin(d.expectedOut) || RULE.coreTo) - 1;
        return gapsOf(at, at + 1, lv).length > 0;
      },
      // 打卡：先上班再下班，打過的卡不能再打（回傳 stale＋dup 說明）；打錯用補登改，下班後還要上班就加一段
      // 防誤打：date＝畫面上卡片的日期，不是今天（畫面還停在昨天）就不打卡，回傳 stale＋今天的資料讓畫面更新；
      // 一定要先有上班卡（打卡或補登核准的）才能打下班：沒有就不記錄，不分時間，也不改記成上班，回傳 stale＋dup 說明讓畫面更新
      // opts.seg＝要打第幾段（'2'、'3'…，不限段數）；前一段下班後才能加一段
      // opts.gps＝在辦公室打卡：opts.loc＝{ lat, lng, acc }、opts.net＝中繼服務的簽章，定位和公司網路都通過才算。
      // 不在辦公室範圍（far）、不夠準（vague）、查不到位置（unknown）、不是公司網路（net）、查不到網路（nonet）就不打卡，回傳 blocked
      // 過了午夜、清晨 5:00 前打下班（每一段都一樣）：記在開始那一天；5:00 起是新的一天
      punch: function (me, kind, overwrite, date, opts) {
        opts = opts || {};
        var now = env.now(), svc = this;
        var stale = function (dup) { var st = svc.today(me); st.stale = true; if (dup) st.dup = dup; return st; };
        kind = kind === 'out' ? 'out' : 'in';
        var hm = now.time.slice(0, 5);
        var carry = openDay(me, now), day = carry ? carry.date : now.date;
        var d = carry || dayOf(me, day, now), segs = segsOf(d), last = lastSeg(d), n = last ? segNo(last) : 0;
        var done = function (k, x) { return stale('已經打過' + (k > 1 ? segName(k) : '') + KIND_LABEL[x] + '卡，要修改請申請補登'); };
        // 過午夜才下班的，5:00 起才能打新一天的卡
        if (carry && last.outTime) return done(n, 'out');
        if (date && date !== day) return stale();
        var want = carry ? n : segNo(opts), drop = false;
        if (want > 1) {
          if (!last || (!last.outTime && n === 1)) throw new Error('先打下班卡，才能再加一段');
          if (want === n) {
            if (last.outTime) return done(n, 'out');
            if (kind === 'in' && last.inTime) return stale(); // 上班卡已經打過（連按兩次、或別的裝置打的）
            kind = last.inTime ? 'out' : 'in';
          } else if (want === n + 1 && last.outTime && !last.next) kind = 'in';
          else return stale(); // 畫面是舊的
        } else {
          if (d.outTime) return done(1, 'out');
          if (kind === 'out' && !d.inTime) return stale('還沒打上班卡');
          // 沒有下班卡卻有後面的段（下班補登被取消）：後面打完了、或不只一段，就不能再打第一段；只打了上班就一起取消
          var tail = d.more.filter(function (x) { return x.inTime || x.outTime; });
          if (tail.length > 1 || tail.some(function (x) { return x.outTime || x.inFix; })) return stale();
          if (kind === 'in' && d.inTime) return done(1, 'in');
          drop = tail.length > 0;
        }
        var wifi = '';
        if (opts.gps) {
          if (!locOn(me)) return stale(); // 剛被關掉：畫面更新後圖示就不見了
          var off = env.loc.check(me, opts.loc, String(opts.net || ''));
          if (off) return { blocked: off };
          wifi = 'GPS';
        } else if (opts.wifi) return stale(); // 還沒更新的舊網頁勾了 WiFi：不打卡，請他更新後再按
        var label = (want > 1 ? segName(want) : '') + KIND_LABEL[kind], seg = want > 1 ? String(want) : '';
        if (drop) punchesOf(me.id, day, day).filter(function (x) { return segNo(x) > 1; }).forEach(function (x) {
          if (x.source === 'fix') return;
          x.voided = 'TRUE'; x.voidedAt = now.stamp; x.voidReason = '覆蓋'; store.update('Punches', x);
        });
        store.insert('Punches', { id: env.uid(), staffId: me.id, date: day, time: now.time, kind: kind, source: 'punch', reqId: '', voided: '', createdAt: now.stamp,
          seg: seg, wifi: wifi });
        env.audit(me.en, label + '打卡', day + ' ' + now.time);
        var t = this.today(me);
        t.done = { kind: kind, seg: seg, label: label, time: hm };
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
        return { ym: ym, staff: fullName(p), staffId: p.id, days: out.reverse(), summary: sum, detail: canDetail(me, p), canExport: canExport(me) };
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
            if (!d.workday && !d.inTime && !d.outTime && !d.more.length) return;
            if (d.status === 'before' && !d.more.length) return;
            rows.push({ date: dt, staff: fullName(p), staffId: p.id, region: p.region, inTime: d.inTime, outTime: d.outTime, next: d.next, inFix: d.inFix, outFix: d.outFix, inWifi: d.inWifi, outWifi: d.outWifi, more: d.more,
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
      saveLeave: function (me, id, data) { return saveReq(me, id, 'leave', data); },
      saveOt: saveOt,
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
            d.more.forEach(function (x) { if (x.status === 'abnormal' && !x.pendingFix) out.push({ kind: 'abnormal', date: dt, title: md(dt) + ' ' + segName(segNo(x)) + '異常' }); });
          });
        });
        out.sort(function (a, b) { return b.date.localeCompare(a.date); });
        return out;
      }
    };
  }

  // ======================= 公司網路 =======================
  // st＝{ nets: [{ id, code, region, name, at, last, wide }], seen: [{ id, code, at, who: [員編], wide }] }
  // code 是中繼服務給的亂碼，不是 IP；同一家電信的同一段位址（IPv4 前兩組數字）亂碼相同，所以公司的浮動 IP 換了也認得
  // wide＝用這種比對方式加入的；以前用整個 IP 加入的不能用了，自動略過
  var NET = {
    regions: ['北', '中', '南'], keep: 7, max: 20, maxSeen: 15,
    fix: function (st) {
      var wide = function (x) { return x.wide === true; };
      return { nets: (st && st.nets || []).filter(wide), seen: (st && st.seen || []).filter(wide) };
    },
    has: function (st, region) { return st.nets.some(function (n) { return n.region === region; }); },
    // 任何一區加入的都算；兩區剛好同一段時，先找 region 那一區的
    find: function (st, code, region) {
      var l = code ? st.nets.filter(function (n) { return n.code === code; }) : [];
      return l.filter(function (n) { return n.region === region; })[0] || l[0] || null;
    },
    prune: function (st, today) { var min = addDays(today, -NET.keep); st.seen = st.seen.filter(function (x) { return x.at.slice(0, 10) > min; }); },
    // 沒認出的網路：被擋的那次才記，同一個網路只留一筆
    see: function (st, code, staffId, stamp, uid) {
      NET.prune(st, stamp.slice(0, 10));
      var x = st.seen.filter(function (y) { return y.code === code; })[0];
      if (!x) { x = { id: uid(), code: code, who: [], wide: true }; st.seen.push(x); }
      x.at = stamp;
      if (x.who.indexOf(staffId) < 0) x.who = x.who.concat(staffId).slice(-5);
      st.seen.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
      st.seen = st.seen.slice(0, NET.maxSeen);
    },
    // 名字：HR 自己取，可以不填
    nameOf: function (v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 20); },
    // 加入：那一區已經有的不會多一筆
    add: function (st, code, region, stamp, uid, name) {
      if (NET.regions.indexOf(region) < 0) throw new Error('請選擇地點');
      if (!code) throw new Error('查不到網路，請再試一次');
      var had = NET.find(st, code, region);
      had = had && had.region === region ? had : null;
      if (!had) {
        if (st.nets.length >= NET.max) throw new Error('公司網路最多 ' + NET.max + ' 個，請先移除不用的');
        st.nets.push({ id: uid(), code: code, region: region, name: NET.nameOf(name), at: stamp.slice(0, 10), last: '', wide: true });
      } else if (NET.nameOf(name)) had.name = NET.nameOf(name);
      st.seen = st.seen.filter(function (x) { return x.code !== code; });
      return !had;
    }
  };

  // ======================= 辦公室（位置＋公司網路） =======================
  // st＝{ on, spots: [{ id, region, name, lat, lng, at, last }] }；on＝{ 北: true, … }，開著的區每個人都有地標（以前存的 hide 不看）；那一區的位置和網路都加入了才能開（nets＝NET 的 st）
  // 打卡時的位置只拿來比對，不存、不記錄；座標也不會送到網頁
  var LOC = {
    range: 200, vague: 300, max: 20, // 公尺：離辦公室多近算在；手機回報的誤差超過多少就不採用
    fix: function (st, nets) {
      st = st || {};
      var o = { on: {}, spots: st.spots || [] };
      NET.regions.forEach(function (g) { if (st.on && st.on[g] === true && LOC.has(o, g) && NET.has(nets, g)) o.on[g] = true; });
      return o;
    },
    has: function (st, region) { return st.spots.some(function (x) { return x.region === region; }); },
    shown: function (st, me) { return st.on[me.region] === true; },
    turn: function (st, nets, region, on) {
      if (NET.regions.indexOf(region) < 0) throw new Error('請選擇地點');
      if (on && !(LOC.has(st, region) && NET.has(nets, region))) throw new Error('請先加入' + region + '區的' + (LOC.has(st, region) ? '網路' : '位置'));
      st.on[region] = on;
    },
    // 兩點相距幾公尺
    dist: function (a, b) {
      var r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lng - a.lng) * r / 2);
      return 12742000 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y)));
    },
    // 手機送來的位置：格式不對＝unknown、誤差太大＝vague、可以用＝''
    bad: function (p) {
      var ok = function (v, m) { return typeof v === 'number' && isFinite(v) && Math.abs(v) <= m; };
      if (!p || !ok(p.lat, 90) || !ok(p.lng, 180) || !ok(p.acc, 1e9) || p.acc < 0) return 'unknown';
      return p.acc > LOC.vague ? 'vague' : '';
    },
    // 在哪一個辦公室（最近的；任何一區都算）
    find: function (st, p) {
      return st.spots.map(function (x) { return { x: x, d: LOC.dist(x, p) }; }).filter(function (o) { return o.d <= LOC.range; })
        .sort(function (a, b) { return a.d - b.d; }).map(function (o) { return o.x; })[0] || null;
    },
    // 加入這個辦公室：位置、網路還沒有的才加；回傳加了什麼
    add: function (st, nets, p, code, region, stamp, uid, name) {
      if (NET.regions.indexOf(region) < 0) throw new Error('請選擇地點');
      var b = LOC.bad(p);
      if (b) throw new Error(b === 'vague' ? '定位不夠準，請再試一次' : '查不到位置，請再試一次');
      if (!code) throw new Error('查不到網路，請再試一次');
      var x = LOC.find(st, p), n = NET.find(nets, code, region);
      if (x && x.region !== region) throw new Error('這個位置已經加入' + x.region + '區了');
      if (x && n && n.region === region) throw new Error('這個辦公室已經加入了');
      if (!x && st.spots.length >= LOC.max) throw new Error('辦公室位置最多 ' + LOC.max + ' 個，請先移除不用的');
      if (!(n && n.region === region)) NET.add(nets, code, region, stamp, uid, name || x && x.name);
      if (!x) st.spots.push({ id: uid(), region: region, name: NET.nameOf(name), lat: p.lat, lng: p.lng, at: stamp.slice(0, 10), last: '' });
      return [x ? '' : '位置', n && n.region === region ? '' : '網路'].filter(Boolean).join('、');
    },
    // 打卡時比對：通過回傳 { spot, net }，不通過回傳 { why }
    check: function (st, nets, p, code) {
      var b = LOC.bad(p), x = b ? null : LOC.find(st, p);
      if (!x) return { why: b || 'far' };
      var n = NET.find(nets, code, x.region);
      return n ? { why: '', spot: x, net: n } : { why: code ? 'net' : 'nonet' };
    },
    // 給設定頁看的：不含座標和亂碼；cur／net＝HR 現在的位置、網路（'' 還沒讀取）
    view: function (st, nets, p, code, people) {
      var b = p ? LOC.bad(p) : '', x = p && !b ? LOC.find(st, p) : null, n = p ? NET.find(nets, code, x ? x.region : '') : null;
      // 位置在這一區、網路只在別區加入過：這一區還是要加入
      var row = function (y) { return { id: y.id, region: y.region, name: y.name || '', at: y.at, last: y.last }; }, miss = x && n && n.region !== x.region;
      var en = function (id) { var q = people.filter(function (y) { return y.id === id; })[0]; return q ? q.en : ''; };
      return { on: st.on, cur: !p ? '' : b || (x ? 'in' : 'out'), curRegion: x ? x.region : '', curName: x && x.name || '',
        net: !p ? '' : !code ? 'unknown' : n && !miss ? 'in' : 'out', netRegion: n ? n.region : '', netName: n && n.name || '',
        spots: st.spots.map(row), nets: nets.nets.map(row),
        seen: nets.seen.map(function (y) { return { id: y.id, at: y.at.slice(0, 16), who: y.who.map(en).filter(Boolean) }; }),
        people: [] }; // 以前選人用的，還沒重新整理的舊網頁要有這一欄才不會壞
    }
  };

  return { NET: NET, LOC: LOC,
    RULE: RULE, FLOWS: FLOWS, KIND_LABEL: KIND_LABEL, TYPE_LABEL: TYPE_LABEL, STAGE_LABEL: STAGE_LABEL, LEAVE_TYPES: LEAVE_TYPES, FUNERAL: FUNERAL,
    toMin: toMin, fmtMin: fmtMin, fmtDur: fmtDur, fmtDays: fmtDays, addDays: addDays, weekday: weekday, monthDays: monthDays,
    segNo: segNo, segName: segName, segsOf: segsOf, rangesOf: rangesOf, lunchOf: lunchOf, otFree: otFree, otFit: otFit, fmtHr: fmtHr,
    expectedOut: expectedOut, dayInfo: dayInfo, buildDay: buildDay, effective: effective, annualMinutes: annualMinutes, annualDays: annualDays, annualPlan: annualPlan, annualYear: annualYear, leaveMinutes: leaveMinutes, eventWindow: eventWindowOf,
    service: service
  };
})();
