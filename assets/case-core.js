/* 申訴與知悉通報的處理流程（依「職場霸凌申訴處理 SOP」表 1–7）。網站測試模式和後端 Apps Script 共用這份：
 * gas/CaseCore.gs = 第一行註解 + 這份全文（改這份之後要重新產生）。
 * 只放規則（期限、表單欄位、誰看得到什麼、誰能簽名），不放任何人的資料。
 * 流程資料都存在案件 data.flow；受理人看得到全部，其他人只看得到寄給自己的通知（表 2、3、5、6）。 */
var CaseCore = (function () {
  // ---------------- 日期 ----------------
  function d10(t) { return String(t || '').slice(0, 10); }
  function pad(n) { return ('0' + n).slice(-2); }
  function ymdUTC(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function addDays(t, n) { var p = d10(t).split('-'); return ymdUTC(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n))); }
  function addMonths(t, n) {
    var p = d10(t).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1));
    var last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(+p[2], last));
    return ymdUTC(d);
  }
  function weekend(t) { var w = new Date(d10(t) + 'T00:00:00Z').getUTCDay(); return w === 0 || w === 6; }
  // 往後數 n 個工作日（isOff(日期) 回傳 true＝放假；沒給就只扣週末）
  function addWorkdays(t, n, isOff) {
    var d = d10(t), off = isOff || weekend;
    for (var i = 0; i < n;) { d = addDays(d, 1); if (!off(d)) i++; }
    return d;
  }

  // ---------------- 選項 ----------------
  var L = {
    protect: { seat: '調整座位', shift: '錯開班表', report: '暫時改變匯報對象', meet: '避免單獨相處的會議', client: '調整拜訪客戶安排', resource: '提供或轉介諮詢資源', none: '申訴人表示暫不需要' },
    reject: { notbully: '非屬職業安全衛生法第 22 條之 1 所稱職場霸凌事項', nocontent: '無具體之內容', noname: '未具真實姓名或足以辨別身分之資訊', done: '同一事件已不受理或已作成終局實體處理', withdrawn: '已撤回申訴', expired: '已逾申訴期限' },
    via: { site: '公司系統', email: 'Email', mail: '掛號郵寄', hand: '親自交付' },
    ivRole: { applicant: '申訴人', accused: '被申訴人', witness: '關係人／證人', unknown: '尚不明確' },
    told: { purpose: '調查目的', secret: '保密義務', norec: '不得自行錄音錄影', noretal: '禁止報復', avoid: '迴避權利' },
    yesno: { yes: '是', no: '否' },
    result: { yes: '申訴成立', no: '申訴不成立', malicious: '經證實申訴人惡意虛構事實' },
    elem: [['power', '利用職務或權勢等關係'], ['beyond', '逾越業務上必要且合理範圍'], ['persist', '持續發生（或情節重大）'], ['harm', '致身心健康遭受危害']],
    method: { online: '書面（網站）', paper: '書面', notice: '主管通報', oral: '口頭', email: 'Email', phone: '電話' },
    will: { complain: '願意提出申訴', mediate: '希望協調', adjust: '僅希望調整工作安排', none: '暫無意願', notasked: '尚未詢問', other: '其他' }
  };
  function keys(m) { return Object.keys(m); }
  function txt(v, n) { return String(v == null ? '' : v).trim().slice(0, n || 200); }
  function pick(v, m) { return m.hasOwnProperty(v) ? v : ''; }
  function picks(a, m) { return (Array.isArray(a) ? a : []).filter(function (v) { return m.hasOwnProperty(v); }); }
  function need(c, msg) { if (!c) throw new Error(msg); }
  // 附件清單（上傳後後端回傳的 { id, name, mime }），最多 10 個
  function files(a) {
    return (Array.isArray(a) ? a : []).slice(0, 10).map(function (x) { return { id: String(x && x.id || '').replace(/[^\w-]/g, '').slice(0, 80), name: txt(x && x.name, 80), mime: txt(x && x.mime, 60) }; }).filter(function (x) { return x.id; });
  }

  function flow(c) {
    var d = c.data || (c.data = {});
    var f = d.flow || (d.flow = {});
    f.sig = f.sig || {}; f.protect = f.protect || []; f.ivs = f.ivs || []; f.disc = f.disc || []; f.care = f.care || []; f.res = f.res || [];
    return f;
  }
  function hist(c, act) { return (c.history || []).filter(function (h) { return h.act === act; })[0]; }
  function D0(c) { return d10(c.createdAt); }
  function acceptAt(c) { var f = flow(c); return f.accept ? d10(f.accept.t) : (hist(c, 'accept') || hist(c, 'reject') || {}).t ? d10((hist(c, 'accept') || hist(c, 'reject')).t) : ''; }
  function decideAt(c) { var f = flow(c); return f.decide ? d10(f.decide.t) : hist(c, 'decide') ? d10(hist(c, 'decide').t) : ''; }
  function decideDue(c) { return addMonths(D0(c), flow(c).extend ? 4 : 3); }
  // 申復期限：收到決定通知翌日起 30 日（有簽收用簽收日，沒有用決定日）
  function appealUntil(c) {
    var f = flow(c), dd = decideAt(c);
    if (!dd) return '';
    var r = f.sig['dec.rcpt'];
    return addDays(r ? d10(r.t) : dd, 30);
  }
  function closed(c) { return c.status === 'closed' || c.status === 'rejected'; }

  // ---------------- 送達（表 2、3、6） ----------------
  // dl：有勾的方式才有 key；{ site:{date}, email:{to:[...], date, sent}, mail:{no, date}, hand:{date, how} }。舊資料只有 via（單選）
  // hand.how（訪談通知書）：face 當面簽收（在受理人手機上簽）、paper 紙本簽收（簽好的紙本掃描後「匯入簽收」）
  var EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
  function dlOf(x) {
    if (!x) return {};
    if (x.dl) return x.dl;
    var o = {}; o[L.via[x.via] ? x.via : 'site'] = { date: d10(x.t) };
    return o;
  }
  // 寄送日期：公司系統、Email 沒填就是今天；掛號、親自交付可以之後再補。Email 寄出後收件人不能改
  function cleanDl(p, today, old) {
    p = p || {}; old = old || {};
    var o = {};
    keys(L.via).forEach(function (k) {
      var x = p[k];
      if (!x) return;
      var y = { date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) ? x.date : '' };
      need(!y.date || y.date <= today, '寄送日期不能是未來的日期');
      if (!y.date && (k === 'site' || k === 'email')) y.date = today;
      if (k === 'email') {
        var oe = old.email || {};
        if (oe.sent) { y.to = oe.to || []; y.sent = oe.sent; }
        else {
          var to = [];
          (Array.isArray(x.to) ? x.to : []).forEach(function (e) {
            e = txt(e, 100); if (!e) return;
            need(EMAIL_RE.test(e), 'Email 格式不對：' + e);
            if (to.indexOf(e) < 0) to.push(e);
          });
          need(to.length, '請填寫 Email 收件人');
          need(to.length <= 5, 'Email 收件人最多 5 位');
          y.to = to;
        }
      }
      if (k === 'mail') y.no = txt(x.no, 40);
      if (k === 'hand' && x.how === 'paper') y.how = 'paper';
      o[k] = y;
    });
    need(keys(o).length, '請選擇送達方式');
    return o;
  }
  // doc：'acc' 表 2、'dec' 表 6、'iv:<id>' 表 3
  function dlTarget(c, doc) {
    var f = flow(c), m = /^iv:(\w+)$/.exec(String(doc || ''));
    if (doc === 'acc') return f.accept || null;
    if (doc === 'dec') return f.decide || null;
    return m ? ivOf(c, m[1]) || null : null;
  }
  function dlText(dl) {
    return keys(L.via).filter(function (k) { return dl[k]; }).map(function (k) {
      var x = dl[k]; return L.via[k] + (k === 'hand' && x.how === 'paper' ? '（紙本簽收）' : '') + (x.date ? ' ' + md(x.date) : '') + (x.no ? '（' + x.no + '）' : '');
    }).join('・');
  }
  function willText(f, d) {
    var w = f.will || d.will, o = f.will ? f.willOther : d.willOther;
    return w === 'other' ? '其他' + (o ? '：' + o : '') : (L.will[w] || '');
  }

  // ---------------- 表 7：處理時程（受理人看） ----------------
  function rows(c, isOff) {
    var f = flow(c), out = [];
    var add = function (key, label, forms, due, done, extra) { out.push(Object.assign({ key: key, label: label, forms: forms || [], due: due || '', done: done || '' }, extra || {})); };
    var ivDone = f.ivs.filter(function (v) { return v.rec && f.sig['iv.' + v.id + '.a']; }).length;
    if (c.kind === 'notice') {
      add('receive', '收件', [], D0(c), hist(c, 'receive') ? d10(hist(c, 'receive').t) : '');
      add('protect', '立即保護措施', [], '', f.protect[0] ? d10(f.protect[0].t) : '', { dueText: '立即' });
      add('will', '當事人意願', [], '', '', { value: willText(f, c.data || {}) });
      add('rights', '告知權益與管道', [], '', f.rights ? d10(f.rights) : '');
      add('res', '提供／轉介資源', [], '', f.res[0] ? d10(f.res[0].t) : '');
      add('ivs', '訪談相關人員', ['表3', '表4'], '', '', { count: ivDone + '/' + f.ivs.length });
      add('meet', '約談行為人？', [], '', f.meet ? d10(f.meet.t) : '', { value: f.meet ? (f.meet.v === 'yes' ? '要' : '先不要') : '' });
      add('med', '協調（選）', [], f.med && f.med.start ? addMonths(f.med.start, 1) : '', f.med && f.med.end ? d10(f.med.end) : '', { opt: true, dueText: f.med && f.med.start ? '' : '1 個月' });
      add('close', f.toCase ? '轉成申訴' : '結案（留存 3 年）', [], '', hist(c, 'close') ? d10(hist(c, 'close').t) : '', { until: hist(c, 'close') ? addMonths(d10(hist(c, 'close').t), 36) : '' });
      return out;
    }
    var acc = acceptAt(c), rej = c.status === 'rejected', dec = decideAt(c), clo = hist(c, 'close') || hist(c, 'appealDecide');
    add('rec', '申訴紀錄', ['表1'], D0(c), f.paper ? D0(c) : f.sig['rec.r'] ? d10(f.sig['rec.r'].t) : '', { warn: f.paper || f.sig['rec.a'] ? '' : '缺申訴人簽名', value: f.paper ? '紙本' : '' });
    add('protect', '立即保護措施', [], '', f.protect[0] ? d10(f.protect[0].t) : '', { dueText: '立即' });
    add('accept', rej ? '不受理通知' : '受理通知', ['表2'], addWorkdays(D0(c), 10, isOff), acc);
    if (rej) return out;
    add('reg1', '系統登錄受理', [], acc ? addWorkdays(acc, 7, isOff) : '', f.reg1 ? d10(f.reg1) : '', { dueText: acc ? '' : '受理後 7 工作日' });
    add('med', '協調（選）', [], f.med && f.med.start ? addMonths(f.med.start, 1) : '', f.med && f.med.end ? d10(f.med.end) : '', { opt: true, dueText: f.med && f.med.start ? '' : '1 個月', value: f.med && f.med.end ? (f.med.ok ? '成立' : '不成立') : '' });
    add('ivs', '調查訪談', ['表3', '表4'], '', '', { count: ivDone + '/' + f.ivs.length, dueText: '—' });
    add('report', '調查報告', ['表5'], '', f.report && f.report.appr ? d10(f.report.appr.t) : '', { dueText: '—', value: f.report ? (f.report.appr ? '已核定' : f.report.sent ? '待核定' : '撰寫中') : '' });
    add('decide', '作成決定', [], decideDue(c), dec, { value: f.extend ? '已延長 1 個月' : '' });
    add('dnotice', '決定通知', ['表6'], dec ? addWorkdays(dec, 10, isOff) : '', dec, { dueText: dec ? '' : '決定後 10 工作日' });
    add('reg2', '系統登錄結果', [], dec ? addWorkdays(dec, 10, isOff) : '', f.reg2 ? d10(f.reg2) : '', { dueText: dec ? '' : '決定後 10 工作日' });
    add('disc', '懲戒／處理', [], '', f.disc[0] ? d10(f.disc[0].t) : '', { dueText: '—' });
    var nextCare = dec && f.care.length < 3 ? addMonths(dec, f.care.length + 1) : '';
    add('care', '追蹤關懷 1・2・3 月', [], nextCare, f.care.length >= 3 ? d10(f.care[2]) : '', { count: f.care.length + '/3', dueText: dec ? '' : '決定後每月' });
    var app = hist(c, 'appeal'), appd = hist(c, 'appealDecide');
    add('appeal', '申復（選）', [], app ? addDays(d10(app.t), 30) : '', appd ? d10(appd.t) : '', { opt: true, dueText: app ? '' : '收通知後 30 日' });
    add('close', '歸檔', [], '', clo ? d10(clo.t) : '', { dueText: '保存 3 年', until: clo ? addMonths(d10(clo.t), 36) : '' });
    return out;
  }

  // ---------------- 流程圖 ----------------
  function md(t) { return d10(t).slice(5).replace('-', '/'); }
  function steps(c, who, rn) {
    var f = flow(c), h = function (a) { return hist(c, a); };
    var st = function (done, cur) { return done ? 'done' : cur ? 'cur' : 'todo'; };
    if (c.kind === 'notice') {
      var rv = h('receive'), cl = h('close');
      return [
        { date: md(c.createdAt), who: who, act: '通報', state: 'done' },
        { date: rv ? md(rv.t) : '', who: rn, act: '收件', state: st(rv, c.status === 'submitted') },
        { date: '', who: rn, act: '釐清', state: st(cl, c.status === 'received') },
        { date: cl ? md(cl.t) : '', who: '', act: f.toCase ? '轉申訴' : '結案', state: st(cl, false) }
      ];
    }
    var acc = acceptAt(c), dec = decideAt(c), app = h('appeal'), appd = h('appealDecide'), clo = h('close') || appd;
    var out = [{ date: md(c.createdAt), who: who, act: '申訴', state: 'done' }];
    if (c.status === 'rejected') return out.concat([{ date: md(acc || c.updatedAt), who: rn, act: '不受理', state: 'bad' }]);
    out.push({ date: acc ? md(acc) : '', who: rn, act: '受理', state: st(acc, c.status === 'submitted') });
    out.push({ date: f.med && f.med.start ? md(f.med.start) : '', who: '', act: '協調', state: f.med ? (f.med.end ? 'done' : 'cur') : 'todo', opt: !f.med });
    out.push({ date: '', who: rn, act: '調查', state: st(dec, c.status === 'accepted') });
    out.push({ date: dec ? md(dec) : '', who: rn, act: '決定', state: st(dec, false) });
    if (app) out.push({ date: md(app.t), who: who, act: '申復', state: appd ? 'done' : 'cur' });
    out.push({ date: '', who: rn, act: '追蹤', state: f.care.length >= 3 ? 'done' : dec && !app || appd ? 'cur' : 'todo' });
    out.push({ date: clo ? md(clo.t) : '', who: '', act: '結案', state: c.status === 'closed' ? 'done' : 'todo' });
    return out;
  }

  // ---------------- 簽名 ----------------
  // 位置：rec.a 表1 申訴人（知悉通報＝通報人）、rec.r 表1 紀錄人、acc.rcpt 表2 簽收、iv.<id>.rcpt 表3 簽收、iv.<id>.a／.r 表4 受訪者／訪談人、
  //       rp.i 表5 調查人、rp.k 表5 核定人、dec.rcpt 表6 申訴人簽收、dec.rcpt2 表6 被申訴人簽收
  var SIG = {
    'rec.a': '申訴人', 'rec.r': '紀錄人', 'acc.rcpt': '收受人', 'rp.i': '調查人', 'rp.k': '核定人', 'dec.rcpt': '申訴人簽收', 'dec.rcpt2': '被申訴人簽收'
  };
  function ivOf(c, id) { return flow(c).ivs.filter(function (v) { return v.id === id; })[0]; }
  // role：receiver／applicant／party；me：{ id }；gmId：總經理的員編
  function canSign(c, slot, role, me, gmId) {
    var f = flow(c), m = /^iv\.(\w+)\.(rcpt|a|r)$/.exec(slot), iv = m && ivOf(c, m[1]);
    // 表 4 的受訪者、訪談人簽名：送出前可以重簽
    if (f.sig[slot] && !(iv && m[2] !== 'rcpt' && !iv.fin)) return false;
    // 紙本匯入：表 1 的簽名在紙本上
    if (slot === 'rec.a') return !f.paper && (role === 'receiver' || role === 'applicant');
    if (slot === 'rec.r') return !f.paper && role === 'receiver';
    if (slot === 'rp.i') return role === 'receiver';
    // 收受人在公司系統自己簽收；勾「親自交付」才能在受理人手機上當面簽收
    if (slot === 'acc.rcpt') return !!f.accept && (role === 'applicant' || (role === 'receiver' && !!dlOf(f.accept).hand));
    if (slot === 'dec.rcpt') return !!f.decide && (role === 'applicant' || (role === 'receiver' && !!dlOf(f.decide).hand));
    if (slot === 'dec.rcpt2') return !!f.decide && !!f.decide.accusedId && ((me && me.id === f.decide.accusedId) || (role === 'receiver' && !!dlOf(f.decide).hand));
    if (slot === 'rp.k') {
      if (!f.report || !f.report.sent || !f.sig['rp.i']) return false;
      return f.report.approver === 'gm' ? !!(me && me.id === gmId) : role === 'receiver';
    }
    if (iv) {
      // 受理人代簽收：親自交付且選「當面簽收」；「紙本簽收」改用匯入簽收
      if (m[2] === 'rcpt') { var hd = dlOf(iv).hand; return (me && iv.staffId && me.id === iv.staffId) || (role === 'receiver' && !!hd && hd.how !== 'paper'); }
      return role === 'receiver' && !!iv.rec && !iv.fin; // 表 4：訪談後在受理人手機上簽；送出後不能再簽
    }
    return false;
  }
  // 這個人看得到哪些簽名（列印、顯示用）
  function sigVisible(c, slot, role, me, gmId) {
    if (role === 'receiver') return true;
    var f = flow(c), m = /^iv\.(\w+)\.rcpt$/.exec(slot), iv = m && ivOf(c, m[1]);
    if (role === 'applicant' && ['rec.a', 'rec.r', 'acc.rcpt', 'dec.rcpt'].indexOf(slot) >= 0) return true;
    if (iv && me && iv.staffId === me.id) return true;
    if (slot === 'dec.rcpt2' && f.decide && me && f.decide.accusedId === me.id) return true;
    if ((slot === 'rp.i' || slot === 'rp.k') && f.report && f.report.approver === 'gm' && me && me.id === gmId) return true;
    return false;
  }

  // ---------------- 通知文件（表 2、3、5、6 和延長通知） ----------------
  function docs(c, role, me, gmId) {
    var f = flow(c), out = [];
    // 送達紀錄：受理人以外的人看不到 Email 收件人
    var dlv = function (x) { var d = JSON.parse(JSON.stringify(dlOf(x))); if (role !== 'receiver' && d.email) delete d.email.to; return d; };
    var mine = function (iv) { return role === 'receiver' || (me && iv.staffId && iv.staffId === me.id); };
    if (role !== 'party' && f.accept) out.push({ type: 't2', ok: f.accept.ok, reasons: f.accept.reasons || [], note: f.accept.note || '', t: f.accept.t, dl: dlv(f.accept), filed: D0(c), slot: 'acc.rcpt' });
    if (role !== 'party' && f.extend) out.push({ type: 'ext', t: f.extend.t, note: f.extend.note, due: decideDue(c) });
    f.ivs.forEach(function (iv) {
      if (mine(iv)) out.push({ type: 't3', iv: { id: iv.id, name: iv.name, role: iv.role, when: iv.when, place: iv.place, by: iv.by, resched: iv.resched || null }, t: iv.t, dl: dlv(iv), slot: 'iv.' + iv.id + '.rcpt', scan: iv.scan || null });
    });
    var isGm = me && me.id === gmId;
    if (f.report && f.report.sent && (role === 'receiver' || (f.report.approver === 'gm' && isGm))) out.push(Object.assign({ type: 't5', process: process(c) }, f.report));
    var isAcc = f.decide && me && f.decide.accusedId === me.id;
    if (f.decide && (role !== 'party' || isAcc)) out.push({ type: 't6', ok: f.decide.ok, fact: f.decide.fact, reason: f.decide.reason, measures: f.decide.measures, t: f.decide.t, accepted: acceptAt(c), dl: dlv(f.decide), slot: isAcc && role === 'party' ? 'dec.rcpt2' : 'dec.rcpt', until: appealUntil(c) });
    return out;
  }
  // 表 5 的「調查訪談過程」：從訪談紀錄自動帶入
  function process(c) {
    return flow(c).ivs.filter(function (v) { return v.rec; }).map(function (v) { return { date: v.rec.date, name: v.name, role: v.role, how: '面談' }; });
  }

  // 不是申請人、也不是受理人：被通知訪談的人、被申訴人（表 6）、核定的總經理
  function isParty(c, me, gmId) {
    if (!me) return false;
    var f = (c.data || {}).flow;
    if (!f) return false;
    if ((f.ivs || []).some(function (v) { return v.staffId === me.id; })) return true;
    if (f.decide && f.decide.accusedId === me.id) return true;
    return !!(f.report && f.report.sent && f.report.approver === 'gm' && me.id === gmId);
  }
  // 這些人在清單上看到的標題和狀態（不含申訴內容）
  function partyInfo(c, me, gmId) {
    var f = flow(c), todo = [], parts = [];
    f.ivs.forEach(function (v) { if (v.staffId === me.id) { parts.push('訪談通知'); if (!f.sig['iv.' + v.id + '.rcpt']) todo.push('待簽收'); } });
    if (f.report && f.report.sent && f.report.approver === 'gm' && me.id === gmId) { parts.push('調查報告'); if (!f.report.appr) todo.push('待核定'); }
    if (f.decide && f.decide.accusedId === me.id) { parts.push('決定通知'); if (!f.sig['dec.rcpt2']) todo.push('待簽收'); }
    return { title: parts.filter(function (x, i) { return parts.indexOf(x) === i; }).join('・') + ' ' + c.no, label: todo[0] || (parts.length === 1 && parts[0] === '調查報告' ? '已核定' : '已簽收'), pending: todo.length > 0 };
  }
  // 申請人要簽收的通知
  function applicantPending(c) {
    var f = flow(c);
    var sys = function (x) { var d = dlOf(x); return !!(d.site || d.email); };
    return !!((f.accept && sys(f.accept) && !f.sig['acc.rcpt']) || (f.decide && sys(f.decide) && !f.sig['dec.rcpt']) ||
      f.ivs.some(function (v) { return v.staffId === c.staffId && !f.sig['iv.' + v.id + '.rcpt']; }));
  }

  // ---------------- 動作 ----------------
  // ctx：{ role, me: { id, en }, now, isOff, gmId, staffEn(id) }；回傳 { notify: [{ to: 員編｜'admin', text }] }
  function act(c, a, p, ctx) {
    p = p || {};
    var f = flow(c), R = ctx.role === 'receiver', now = ctx.now, out = { notify: [] }, note = '';
    var open = !closed(c);
    var cpl = c.kind === 'complaint', ntc = c.kind === 'notice';
    var ivAt = function (id) { var v = ivOf(c, String(id || '')); need(v, '找不到這筆訪談'); return v; };
    if (a === 'protect') {
      need(R && open, '目前不能紀錄');
      var items = picks(p.items, L.protect); need(items.length || txt(p.note), '請選擇措施或填寫說明');
      f.protect.push({ t: now, items: items, note: txt(p.note, 500), by: ctx.me.en }); note = items.map(function (k) { return L.protect[k]; }).concat(txt(p.note, 500) ? [txt(p.note, 500)] : []).join('、');
    } else if (a === 'accept' || a === 'reject') {
      need(R && cpl && c.status === 'submitted', '目前不能受理');
      var ok = a === 'accept', reasons = ok ? [] : picks(p.reasons, L.reject);
      need(ok || reasons.length, '請選擇不受理的理由');
      f.accept = { t: now, ok: ok, reasons: reasons, note: txt(p.note, 1000), dl: cleanDl(p.dl || { site: {} }, d10(now)), by: ctx.me.en };
      c.status = ok ? 'accepted' : 'rejected';
      if (!ok) c.decision = reasons.map(function (k) { return L.reject[k]; }).join('；') + (f.accept.note ? '\n' + f.accept.note : '');
      note = ok ? '' : c.decision;
      out.notify.push({ to: c.staffId, text: '📄 ' + c.no + ' 有一份' + (ok ? '受理' : '不受理') + '通知，請到「申請與通報」查看並簽收。' });
    } else if (a === 'reg1' || a === 'reg2') {
      need(R && cpl, '目前不能登錄');
      need(a === 'reg1' ? !!f.accept && f.accept.ok : !!f.decide, a === 'reg1' ? '受理後才能登錄' : '作成決定後才能登錄');
      f[a] = now;
    } else if (a === 'medStart') {
      need(R && open && !f.med, '目前不能開始協調');
      need(!cpl || c.status === 'accepted', '受理後才能協調');
      f.med = { start: now };
    } else if (a === 'medEnd') {
      need(R && f.med && !f.med.end, '目前沒有進行中的協調');
      f.med.end = now; f.med.ok = !!p.ok; f.med.note = txt(p.note, 2000);
      need(!f.med.ok || f.med.note, '請填寫合意事項');
      note = (f.med.ok ? '協調成立：' : '協調不成立') + (f.med.note ? f.med.note : '');
    } else if (a === 'ivAdd') {
      need(R && open, '目前不能新增訪談');
      need(!cpl || c.status === 'accepted' || c.status === 'appealed', '受理後才能安排調查訪談');
      need(f.ivs.length < 10, '最多 10 筆訪談');
      var role = pick(p.role, L.ivRole); need(role, '請選擇受訪者身分');
      var sid = txt(p.staffId, 40), nm = sid ? ctx.staffEn(sid) : txt(p.name, 40);
      need(nm, '請選擇受訪者');
      need(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(p.when || '')), '請選擇訪談日期和時間');
      need(txt(p.place, 60), '請填寫地點');
      var dl = cleanDl(p.dl || (sid ? { site: {} } : { hand: {} }), d10(now));
      var id = 'v' + (f.ivSeq = (f.ivSeq || 0) + 1);
      f.ivs.push({ id: id, staffId: sid, name: nm, role: role, when: p.when, place: txt(p.place, 60), by: txt(p.by, 40) || ctx.me.en, t: now, dl: dl });
      note = L.ivRole[role] + ' ' + nm + ' ' + p.when.replace('T', ' ');
      if (sid) out.notify.push({ to: sid, text: '📅 您有一份訪談通知（' + c.no + '），請到「申請與通報」查看並簽收。' });
    } else if (a === 'ivScan') {
      // 紙本簽收：匯入收受人簽好的訪談通知書掃描檔，取代系統上的通知書，算已簽收（可重新匯入）
      var sv = ivAt(p.ivId), shd = dlOf(sv).hand; need(R, '只有受理人可以匯入');
      need(shd && shd.how === 'paper', '送件方式要選「親自交付・紙本簽收」才能匯入簽收');
      var sf = files([p.file])[0]; need(sf, '請上傳簽收後的掃描檔');
      sv.scan = { id: sf.id, name: sf.name, mime: sf.mime, t: now };
      f.sig['iv.' + sv.id + '.rcpt'] = { t: now, by: ctx.me.en, paper: sf.id };
      note = sv.name + ' 紙本簽收';
    } else if (a === 'ivDel') {
      var dv = ivAt(p.ivId); need(R && !dv.rec, '已有訪談紀錄，不能刪除');
      f.ivs = f.ivs.filter(function (v) { return v !== dv; }); delete f.sig['iv.' + dv.id + '.rcpt'];
    } else if (a === 'ivRec') {
      var rv = ivAt(p.ivId); need(R, '只有受理人可以填寫');
      need(!f.sig['iv.' + rv.id + '.a'], '受訪者已簽名，不能再修改');
      need(/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')), '請選擇訪談日期');
      need(txt(p.qa, 6000), '請填寫問答紀錄');
      rv.rec = { date: p.date, from: txt(p.from, 5), to: txt(p.to, 5), file: txt(p.file, 80), told: picks(p.told, L.told), qa: txt(p.qa, 6000), provided: txt(p.provided, 500), media: files(p.media), pfiles: files(p.pfiles), recorder: txt(p.recorder, 40) || ctx.me.en, t: now };
    } else if (a === 'ivFin') {
      // 表 4 送出：兩人都簽名後鎖定，之後不能重簽
      var fv = ivAt(p.ivId); need(R, '只有受理人可以儲存');
      need(fv.rec && f.sig['iv.' + fv.id + '.a'] && f.sig['iv.' + fv.id + '.r'], '受訪者和訪談人都簽名後才能送出');
      need(!fv.fin, '已經送出');
      fv.fin = now; note = fv.name;
    } else if (a === 'resched') {
      var sv = ivAt(p.ivId); need(ctx.me && sv.staffId === ctx.me.id, '找不到這筆訪談');
      need(txt(p.note, 200), '請填寫方便的時間');
      sv.resched = { t: now, note: txt(p.note, 200) }; note = sv.name + ' 希望改約：' + sv.resched.note;
      out.notify.push({ to: 'admin', text: '📅 ' + c.no + ' 有受訪者希望改約訪談時間，請到系統查看。' });
    } else if (a === 'report') {
      need(R && cpl && c.status === 'accepted', '目前不能撰寫調查報告');
      need(!(f.report && f.report.sent), '已送出核定，不能再修改');
      var el = {};
      L.elem.forEach(function (e) { var x = (p.el || {})[e[0]] || {}; el[e[0]] = { v: pick(x.v, L.yesno), why: txt(x.why, 1000) }; });
      f.report = {
        summary: txt(p.summary, 1500), stmtA: txt(p.stmtA, 1500), stmtB: txt(p.stmtB, 1500), stmtW: txt(p.stmtW, 1500), el: el, overall: txt(p.overall, 1500),
        impSelf: txt(p.impSelf, 500), impWork: txt(p.impWork, 500), impTeam: txt(p.impTeam, 500), impGap: txt(p.impGap, 500),
        result: pick(p.result, L.result), sugA: txt(p.sugA, 1000), sugB: txt(p.sugB, 1000), sugC: txt(p.sugC, 1000), by: ctx.me.en, t: now
      };
    } else if (a === 'reportSend') {
      need(R && f.report && !f.report.sent, '請先撰寫調查報告');
      need(f.report.summary && f.report.result, '請填寫案由和調查結論');
      need(L.elem.every(function (e) { return f.report.el[e[0]].v; }), '請逐項認定四個構成要件');
      need(f.sig['rp.i'], '請先由調查人簽名');
      var ap = c.to === 'gm' ? 'self' : (p.approver === 'self' ? 'self' : 'gm');
      need(ap === 'self' || ctx.gmId, '找不到總經理');
      f.report.approver = ap; f.report.sent = now;
      note = ap === 'gm' ? '送總經理核定' : '由受理人自行核定（總經理迴避）';
      if (ap === 'gm') out.notify.push({ to: ctx.gmId, text: '📝 有一份調查報告待核定（' + c.no + '），請到「申請與通報」查看。' });
    } else if (a === 'approve') {
      need(f.report && f.report.sent && !f.report.appr, '目前沒有待核定的報告');
      var gmOk = f.report.approver === 'gm' ? (ctx.me && ctx.me.id === ctx.gmId) : R;
      need(gmOk, '你不是這份報告的核定人');
      need(f.sig['rp.k'], '請先簽名');
      var op = p.opinion === 'other' ? 'other' : 'agree';
      need(op === 'agree' || txt(p.note, 1000), '請填寫意見');
      f.report.appr = { opinion: op, note: txt(p.note, 1000), t: now, by: ctx.me.en };
      note = op === 'agree' ? '同意調查結論' : '其他意見：' + f.report.appr.note;
      if (f.report.approver === 'gm') out.notify.push({ to: 'admin', text: '📝 ' + c.no + ' 的調查報告已核定，請到系統作成決定通知。' });
    } else if (a === 'extend') {
      need(R && cpl && c.status === 'accepted' && !f.extend, '目前不能延長');
      need(txt(p.note, 500), '請填寫延長原因');
      f.extend = { t: now, note: txt(p.note, 500) }; note = f.extend.note;
      out.notify.push({ to: c.staffId, text: '📄 ' + c.no + ' 決定期限延長 1 個月，請到「申請與通報」查看。' });
    } else if (a === 'decide') {
      need(R && cpl && c.status === 'accepted', '目前不能作成決定');
      need(f.report && f.report.appr, '調查報告核定後才能作成決定');
      need(p.ok === true || p.ok === false, '請選擇申訴成立或不成立');
      need(txt(p.fact, 2000) && txt(p.reason, 2000), '請填寫事實和理由');
      f.decide = { t: now, ok: p.ok, fact: txt(p.fact, 2000), reason: txt(p.reason, 2000), measures: txt(p.measures, 1500), dl: cleanDl(p.dl || { site: {} }, d10(now)), accusedId: txt(p.accusedId, 40) };
      c.status = 'decided';
      c.decision = (p.ok ? '申訴成立' : '申訴不成立') + '\n事實：' + f.decide.fact + '\n理由：' + f.decide.reason + (f.decide.measures ? '\n處理措施：' + f.decide.measures : '');
      note = p.ok ? '申訴成立' : '申訴不成立';
      out.notify.push({ to: c.staffId, text: '📄 ' + c.no + ' 已作成決定，請到「申請與通報」查看並簽收。' });
      if (f.decide.accusedId) out.notify.push({ to: f.decide.accusedId, text: '📄 您有一份申訴決定通知（' + c.no + '），請到「申請與通報」查看並簽收。' });
    } else if (a === 'disc') {
      need(R && cpl && (c.status === 'decided' || c.status === 'closed' || c.status === 'appealed'), '作成決定後才能紀錄');
      need(txt(p.note, 500), '請填寫處理內容'); f.disc.push({ t: now, note: txt(p.note, 500) }); note = txt(p.note, 500);
    } else if (a === 'care') {
      need(R && cpl && !!f.decide && f.care.length < 3, '目前不能紀錄關懷');
      f.care.push(now); note = '第 ' + f.care.length + ' 個月' + (txt(p.note, 300) ? '：' + txt(p.note, 300) : '');
    } else if (a === 'will') {
      need(R && ntc && open, '目前不能修改'); f.will = pick(p.v, L.will); need(f.will, '請選擇');
      f.willOther = f.will === 'other' ? txt(p.other, 200) : ''; need(f.will !== 'other' || f.willOther, '請填寫其他意願'); note = willText(f, {});
    } else if (a === 'rights') {
      need(R && ntc && open && !f.rights, '目前不能紀錄'); f.rights = now;
    } else if (a === 'res') {
      need(R && ntc && open, '目前不能紀錄'); need(txt(p.note, 300), '請填寫提供的資源'); f.res.push({ t: now, note: txt(p.note, 300) }); note = txt(p.note, 300);
    } else if (a === 'meet') {
      need(R && ntc && open, '目前不能紀錄');
      var v = pick(p.v, L.yesno); need(v, '請選擇'); need(txt(p.note, 500), '請填寫評估理由');
      f.meet = { v: v, note: txt(p.note, 500), t: now }; note = (v === 'yes' ? '約談行為人：' : '先不約談行為人：') + f.meet.note;
    } else if (a === 'deliver') {
      // 之後補郵局單號、寄送日期，或加勾送達方式
      need(R, '只有受理人可以修改送達紀錄');
      var tg = dlTarget(c, p.doc); need(tg, '找不到這份通知');
      tg.dl = cleanDl(p.dl, d10(now), dlOf(tg)); note = dlText(tg.dl);
    } else if (a === 'withdraw') {
      need(ctx.role === 'applicant' && cpl && (c.status === 'submitted' || c.status === 'accepted') && !f.withdrawn, '目前不能撤回');
      f.withdrawn = now; note = txt(p.note, 500);
      out.notify.push({ to: 'admin', text: '📮 ' + c.no + ' 申訴人撤回申訴，請到系統處理（仍須視情況採取保護措施）。' });
    } else throw new Error('不支援的動作');
    c.history = c.history || [];
    c.history.push({ t: now, who: ctx.me.en, act: a, note: note });
    return out;
  }

  // 知悉通報 → 申訴（HR 代填表 1，申訴方式＝主管通報；申訴人要在 HR 手機上簽名）
  function fromNotice(n) {
    var d = n.data || {};
    return {
      type: 'bully', phone: '', accused: d.actor || '', accusedRole: 'company', period: d.knownDate || '', place: '', freq: d.freq || '',
      patterns: [], patternOther: '', story: d.story || '', evidence: (d.evidence || []).filter(function (x) { return x !== 'witness'; }), evidenceNote: '',
      witness: '', contacted: 'yes', contactedNote: '主管知悉通報（' + n.no + '）', impact: '', medical: '', workImpact: '', wants: ['investigate'], wantOther: '',
      other: '', medConsent: false, confirm: true, files: d.files || [], flow: { method: 'notice', fromNotice: n.no }
    };
  }

  // 受理人以外的人看到的案件（只有寄給自己的通知）
  function view(c, role, me, gmId) {
    var v = { docs: docs(c, role, me, gmId) };
    if (role === 'receiver') { v.rows = null; v.flow = flow(c); }
    if (role === 'applicant') {
      var f = flow(c);
      v.withdrawn = f.withdrawn || '';
      v.canWithdraw = c.kind === 'complaint' && (c.status === 'submitted' || c.status === 'accepted') && !f.withdrawn;
      v.needSign = !f.sig['rec.a'] && !f.paper ? 'rec.a' : '';
    }
    return v;
  }

  return {
    L: L, SIG: SIG, keys: keys, dlOf: dlOf, cleanDl: cleanDl, dlTarget: dlTarget, dlText: dlText, willText: willText, addDays: addDays, addMonths: addMonths, addWorkdays: addWorkdays, flow: flow, rows: rows, steps: steps,
    canSign: canSign, sigVisible: sigVisible, docs: docs, process: process, act: act, isParty: isParty, partyInfo: partyInfo, applicantPending: applicantPending,
    fromNotice: fromNotice, view: view, appealUntil: appealUntil, decideDue: decideDue
  };
})();
if (typeof module !== 'undefined') module.exports = CaseCore;
