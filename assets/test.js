/* 測試頁：攔截所有 API，改在瀏覽器裡模擬。
 * 起點是正式資料（活動、報名、參加紀錄），之後的操作只存在這個分頁，重新整理就回到真實狀態。
 * 唯一會連到後端的寫入動作是「（測試）」LINE 通知，不會改到任何資料。 */
(function () {
  var ADMIN = window.TEST_ADMIN_TOKEN;
  var $ = function (s) { return document.querySelector(s); };
  var PW = 'test';

  $('#testReset').onclick = async function () {
    if (!await BM.ask('要清空所有測試資料嗎？\n測試的打卡、申請單和登入身分都會清除，正式資料不受影響。', { ok: '清空', danger: true })) return;
    window.TEST_CLEAR();
    location.reload();
  };
  $('#testBack').onclick = function () { location.href = 'index.html#/settings'; };
  if ($('#simFirst')) $('#simFirst').onchange = function () { this.parentElement.classList.toggle('on', this.checked); };

  if (!ADMIN) {
    document.addEventListener('DOMContentLoaded', function () {
      $('#loginView').innerHTML = '<main><div class="card login"><h2>需要管理員登入</h2>' +
        '<p>測試頁只有管理員能使用。請先用管理員帳號登入，再從管理頁按「測試頁」。</p>' +
        '<div class="btn-row"><a class="btn block" href="index.html">前往登入</a></div></div></main>';
    });
    BM.mock = function () { return Promise.reject(new Error('請先用管理員帳號登入')); };
    return;
  }

  // ---------- 讀取正式資料（只讀） ----------
  var DATA = null, REC = {};
  var NOW19 = new Date().toISOString().slice(0, 19);
  var NEWS = [{ id: "n1", title: "（測試）年終尾牙報名開始", body: "這是測試模式的範例公告。", pinned: true, files: [], status: "published", publishedAt: NOW19, createdAt: "" },
    { id: "n2", title: "（測試）已讀 3 人的公告", body: "測試已讀頭貼。", pinned: false, files: [], status: "published", publishedAt: NOW19, createdAt: "" },
    { id: "n3", title: "（測試）只有自己讀過的公告", body: "測試已讀頭貼。", pinned: false, files: [], status: "published", publishedAt: NOW19, createdAt: "" },
    { id: "n4", title: "（測試）沒人讀過的公告", body: "測試：標題右邊什麼都不顯示。", pinned: false, files: [], status: "published", publishedAt: NOW19, createdAt: "" },
    { id: "n5", title: "（測試）站內彈窗：系統維護預告", body: "測試：每個測試帳號第一次進來會跳出，按「我已了解」後不再跳。", pinned: false, files: [], status: "published", publishedAt: NOW19, createdAt: "", popup: true, popupUntil: "2099-12-31" }];
  // 「我的」測試資料：全部是假的（假中文名、假電話）。健檢依序測：39 歲跨 40、40 歲、64 跨 65、65 歲以上、沒有紀錄、沒有出生年
  var FAKE_CN = ['王小明', '李小華', '陳大文', '林美玲', '張志明', '黃怡君'];
  var FAKE_HEALTH = [['1987-06-01', '2026-05-01', 'normal'], ['1985-03-10', '2025-08-20', 'normal'], ['1961-03-01', '2026-01-10', 'normal'],
    ['1958-09-09', '2025-11-11', 'abnormal'], ['1990-01-01', '', ''], ['', '2025-04-01', 'normal']];
  var INFO = {};
  function idxOf(s) { return Math.max(0, DATA.staff.indexOf(s)); }
  function infoOf(s) {
    if (INFO[s.en]) return INFO[s.en];
    var i = idxOf(s), h = FAKE_HEALTH[i % FAKE_HEALTH.length], n = ('0' + (i % 100)).slice(-2);
    return INFO[s.en] = { region: s.region, hireDate: s.hireDate || attHire(s.en), phoneWork: '09120000' + n, phoneMobile: i % 2 ? '' : '09870000' + n,
      email: i % 3 === 2 ? '' : s.en.toLowerCase().replace(/[^a-z0-9]/g, '') + '@example.com', healthStatus: h[2], healthLast: h[1], born: h[0],
      mobilePublic: i % 4 !== 1 };
  }
  // 通訊錄的公司地址（測試：假地址）
  var CT_OFFICES = [{ region: '北', name: '台北', addr: '10000 臺北市○○區○○路 1 號 3 樓', tel: '0200000001', fax: '0200000002' },
    { region: '中', name: '台中', addr: '40000 臺中市○○區○○路 2 號 4 樓', tel: '0400000001', fax: '0400000002' },
    { region: '南', name: '高雄', addr: '80000 高雄市○○區○○街 3 號', tel: '070000001', fax: '070000002' }];
  // 已讀假資料：公告 n1 另外 4 人、n2 另外 2 人、n3 0 人；n4 永遠 0 人（測沒人讀過）
  var FAKE_READ = { n1: 4, n2: 2, n3: 0, n4: 0 };
  var FAKE_PHOTO = null;
  function fakePhoto() {
    if (FAKE_PHOTO) return FAKE_PHOTO;
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'); g.fillStyle = '#9cc9c3'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#2f6f6a';
    g.beginPath(); g.arc(64, 50, 24, 0, 7); g.fill(); g.beginPath(); g.arc(64, 128, 46, 0, 7); g.fill();
    return FAKE_PHOTO = c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }
  function faceOf(s, i) {
    if (s.avatar === 'photo') return { avatar: 'photo', photo: s.photo };
    if (s.avatar) return { avatar: s.avatar };
    var keys = ['cat', 'rabbit', 'bear', 'fox', 'dog', ''];
    return i === 0 ? { avatar: 'photo', photo: fakePhoto() } : { avatar: keys[i % keys.length] };
  }
  var ready = BM.realApi('testData', { token: ADMIN }).then(function (d) { DATA = d; }).catch(function (e) {
    var err = new Error(e.auth ? '管理員登入已失效，請回管理頁重新登入' : '讀取正式資料失敗：' + e.message);
    throw err;
  });

  function sigPinBad(s, pin) {
    if (s.sigUntil > Date.now()) return '密碼錯誤太多次，請 ' + Math.ceil((s.sigUntil - Date.now()) / 60000) + ' 分鐘後再試';
    if (String(pin) === s.sigPin) { s.sigN = 0; return ''; }
    s.sigN = (s.sigN || 0) + 1;
    if (s.sigN < 3) return '密碼錯誤，還可以試 ' + (3 - s.sigN) + ' 次';
    s.sigN = 0; s.sigUntil = Date.now() + 900000;
    return '密碼錯誤 3 次，請 15 分鐘後再試';
  }
  function fail(msg) { return Promise.reject(new Error(msg)); }
  function authFail() { var e = new Error('登入已失效，請重新登入'); e.auth = true; return Promise.reject(e); }
  // 測試無痛切換：主控台設 TEST_SLOW = 2000 模擬後端慢；TEST_FAIL = { 動作: '錯誤訊息' } 讓下一次該動作失敗（'AUTH' 登入失效、'REAUTH' 要再輸入密碼）
  function wait() { return new Promise(function (r) { setTimeout(r, window.TEST_SLOW || 150); }); }
  function testFail(action) {
    var f = (window.TEST_FAIL || {})[action];
    if (!f) return;
    delete window.TEST_FAIL[action];
    var e = new Error(f === 'AUTH' ? '登入已失效，請重新登入' : f === 'REAUTH' ? '請再輸入一次密碼' : f);
    e.auth = f === 'AUTH'; e.reauth = f === 'REAUTH';
    throw e;
  }
  function today() { return BM.today(); }
  function sess(s) { return s === 'AM' ? '上午' : '下午'; }

  function attHire(en) { var p = ((DATA.att || {}).people || []).filter(function (x) { return x.en === en; })[0]; return p ? p.hireDate || '' : ''; }
  function staffByEn(en) {
    en = String(en || '').trim().toLowerCase();
    return DATA.staff.filter(function (s) { return s.en.toLowerCase() === en; })[0];
  }
  function canSee(s, page) {
    var p = DATA.perms[s.role === 'manager' ? 'manager' : 'staff'];
    if (!p[page]) return false;
    return true;
  }
  function meView(s) {
    var pages = {};
    ['events', 'records'].forEach(function (k) { pages[k] = canSee(s, k); });
    var v = { name: s.en, cname: FAKE_CN[idxOf(s) % FAKE_CN.length], region: s.region, admin: false, role: s.role, counted: s.counted, pages: pages, avatar: s.avatar || '', hireDate: s.hireDate || attHire(s.en) };
    v.repairRole = rpRole(s); // 設備維修的角色（測試）
    if (s.avatar === 'photo') v.photo = s.photo;
    return v;
  }
  function remindOf(s) {
    var all = BM.store('test.remind') || {};
    return all[s.en] || { inOn: false, inTime: '08:50', outOn: false, outTime: '18:00', devices: 0 };
  }
  function userFrom(token) {
    var m = String(token || '').match(/^t:(.+)$/);
    return m ? staffByEn(m[1]) : null;
  }
  // 「（測試）」LINE 通知：送不出去也不影響測試流程
  function notify(kind, text) {
    BM.realApi('testNotify', { token: ADMIN, kind: kind, text: text })
      .then(function () { BM.toast('（測試）已通知管理員 LINE'); })
      .catch(function (e) { BM.toast('（測試）LINE 通知沒送出：' + e.message, true); });
  }

  // 通知圖示（測試：只存在這台電腦，不會送到手機）
  var NT_KEY = 'bellamed.test.notices', NTS = (function () { try { return JSON.parse(localStorage.getItem(NT_KEY)) || []; } catch (e) { return []; } })();
  function noticeSave() { try { localStorage.setItem(NT_KEY, JSON.stringify(NTS.slice(0, 200))); } catch (e) { } }
  function noticeAdd(en, text, link) { NTS.unshift({ id: 'nt' + Date.now() + Math.random().toString(36).slice(2, 6), en: en, text: text, link: link || '', at: stamp(), read: false }); noticeSave(); }
  function noticeOf(s) { return NTS.filter(function (n) { return n.en === s.en; }).slice(0, 50).map(function (n) { return { id: n.id, text: n.text, link: n.link, at: n.at, read: n.read }; }); }

  function eventsFor(s) {
    return DATA.events.map(function (e) {
      var v = JSON.parse(JSON.stringify(e));
      v.mine = e.registrants.filter(function (r) { return r.en === s.en; }).map(function (r) { return r.date + '|' + r.session; });
      v.registrants = e.registrants.map(function (r) { return { name: r.en, date: r.date, session: r.session }; });
      var set = {};
      e.registrants.forEach(function (r) { set[r.en] = true; });
      v.peopleCount = Object.keys(set).length;
      return v;
    });
  }
  // 測試頁的修改紀錄（已生效）：套用到正式紀錄的快照上，畫面才會跟正式版一樣
  var OPS = [];
  function applyOpsToRecords(rec) {
    var t = today();
    OPS.forEach(function (o) {
      if (o.date.slice(0, 4) !== String(rec.year)) return;
      if (o.ev.dates[o.ev.dates.length - 1] >= t) return; // 正式版：活動結束隔天才計入
      var p = rec.people.filter(function (x) { return x.name === o.en; })[0];
      if (!p) return;
      var it = p.items.filter(function (i) { return i.date === o.date && i.name === o.ev.name; })[0];
      var has = !!(it && it.sessions.indexOf(o.session) >= 0);
      if (o.on && !has) {
        if (!it) { it = { date: o.date, name: o.ev.name, sessions: [], count: 0 }; p.items.push(it); }
        it.sessions.push(o.session);
        it.sessions.sort();
        p.total += 0.5;
      } else if (!o.on && has) {
        it.sessions = it.sessions.filter(function (x) { return x !== o.session; });
        if (!it.sessions.length) p.items = p.items.filter(function (x) { return x !== it; });
        p.total -= 0.5;
      }
      if (it) it.count = it.sessions.length * 0.5;
      p.items.sort(function (a, b) { return a.date.localeCompare(b.date); });
    });
  }

  // ---------- 公告已讀、申訴與通報（只存在這個分頁） ----------
  // 存在這台電腦的瀏覽器（換身分會重新整理，資料要留著才能測「申訴人送出 → HR 受理」）；「重設測試資料」會清掉
  var CASE_KEY = 'bellamed.test.casedb';
  var CDB = (function () { try { return JSON.parse(localStorage.getItem(CASE_KEY) || 'null') || {}; } catch (e) { return {}; } })();
  var READS = CDB.reads || {}, CASES = CDB.cases || [], CASE_FILES = {}, caseSeq = CDB.seq || 0, SIGS = CDB.sigs || {}, CASE_GM = 'Andy';
  function saveCases() { try { localStorage.setItem(CASE_KEY, JSON.stringify({ reads: READS, cases: CASES, seq: caseSeq, sigs: SIGS })); } catch (e) { } }
  var CASE_ST = { submitted: '待受理', accepted: '調查中', rejected: '不受理', decided: '已決定', appealed: '申復中', received: '處理中', closed: '已結案' };
  function attPeople() { return (DATA.att && DATA.att.people) || []; }
  function receiverEn(to) {
    if (to === 'gm') return 'Andy';
    var a = attPeople().filter(function (p) { return p.role === 'admin'; })[0];
    return a ? a.en : 'Melissa';
  }
  function caseRole(c, s) {
    if (receiverEn(c.to).toLowerCase() === s.en.toLowerCase()) return 'receiver';
    if (c.en === s.en) return 'applicant';
    return c.kind !== 'cert' && CaseCore.isParty(c, { id: s.en }, CASE_GM) ? 'party' : '';
  }
  // 舊的測試資料：在職證明被當成申訴存起來的，改回在職證明並重新編號
  CASES.forEach(function (c) {
    c.staffId = c.staffId || c.en;
    if (c.kind !== 'cert' && c.data && c.data.hospital !== undefined) {
      c.kind = 'cert'; c.to = 'hr';
      c.no = 'CE-' + c.createdAt.slice(0, 4) + '-' + ('0' + (CASES.filter(function (x) { return x.kind === 'cert'; }).length)).slice(-2) + '（測試）';
    }
  });
  function caseTitle(c) { if (c.kind === 'cert') return '在職證明 ' + c.no; return c.kind === 'notice' ? '知悉通報 ' + c.no : ({ bully: '職場霸凌', harass: '職場性騷擾' }[c.data.type] || '申訴') + ' ' + c.no; }
  function md5(t) { return String(t || '').slice(5, 10).replace('-', '/'); }
  function caseSteps(c) {
    var h = function (a) { return c.history.filter(function (x) { return x.act === a; })[0]; };
    var rn = receiverEn(c.to), st = function (x, cur) { return x ? 'done' : cur ? 'cur' : 'todo'; };
    if (c.kind === 'cert') {
      var iss = h('issue'), no = h('reject'), a = { date: md5(c.createdAt), who: c.en, act: '申請', state: 'done' };
      if (no) return [a, { date: md5(no.t), who: rn, act: '不開立', state: 'bad' }];
      return [a, { date: iss ? md5(iss.t) : '', who: rn, act: '開立', state: iss ? 'done' : 'cur' }];
    }
    return CaseCore.steps(c, c.en, rn);
  }
  function caseLabel(c, role) {
    if (c.kind !== 'cert') return CASE_ST[c.status];
    if (c.status === 'submitted' && role === 'receiver') { if (c.data.draft) return '已備妥'; if (c.data.making) return '製作中'; }
    return { submitted: '待開立', closed: '已開立', rejected: '不開立' }[c.status];
  }
  function caseSum(c, role, s) {
    if (role === 'party') {
      var pi = CaseCore.partyInfo(c, { id: s.en }, CASE_GM);
      return { id: c.id, no: c.no, kind: c.kind, title: pi.title, status: c.status, statusLabel: pi.label, createdAt: c.createdAt, steps: [], role: role, applicant: '', pending: pi.pending };
    }
    return { id: c.id, no: c.no, kind: c.kind, title: caseTitle(c), status: c.status, statusLabel: caseLabel(c, role), createdAt: c.createdAt, steps: caseSteps(c), role: role, applicant: role === 'receiver' ? c.en : '' };
  }
  function stamp() { return new Date(Date.now() + 480 * 60000).toISOString().slice(0, 19); } // 台北時間
  var CASE_H = {
    caseList: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var mine = [], todo = [];
      CASES.forEach(function (c) {
        var r = caseRole(c, s);
        if (r === 'receiver') todo.push(caseSum(c, r, s));
        else if (r === 'applicant') mine.push(caseSum(c, r, s));
        else if (r === 'party') (CaseCore.partyInfo(c, { id: s.en }, CASE_GM).pending ? todo : mine).push(caseSum(c, r, s));
      });
      var out = { mine: mine.reverse(), todo: todo.reverse(), canNotice: s.role === 'manager' || s.role === 'admin', gm: CASE_GM };
      if (s.role === 'admin') { out.canImport = true; out.staff = attPeople().filter(function (p) { return p.en.toLowerCase() !== s.en.toLowerCase(); }).map(function (p) { return { id: p.en, en: p.en }; }); }
      return out;
    },
    caseGet: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var c = CASES.filter(function (x) { return x.id === d.id; })[0], role = c && caseRole(c, s), me = { id: s.en };
      if (!role) return fail('找不到這個案件');
      var v = caseSum(c, role, s);
      v.org = '寶漾國際股份有限公司'; v.contact = '人力資源 HR（測試模式）';
      if (role === 'party') {
        v.docs = CaseCore.docs(c, 'party', me, CASE_GM); v.sigs = sigList(c, role, me); v.sigTimes = sigTimes(c, v.sigs); v.canSign = canSignList(c, role, me);
        v.gmApprover = !!(c.data.flow && c.data.flow.report && c.data.flow.report.approver === 'gm' && s.en === CASE_GM);
        v.zh = caseZh(v, [s.en]);
        return v;
      }
      v.to = c.to; v.data = JSON.parse(JSON.stringify(c.data)); v.decision = c.decision || '';
      if (role !== 'receiver') { delete v.data.draft; delete v.data.draftNote; delete v.data.flow; }
      else {
        v.applicantFull = c.en; v.applicantId = c.en;
        if (c.kind !== 'cert') {
          v.rows = CaseCore.rows(c);
          v.staff = attPeople().filter(function (p) { return p.en.toLowerCase() !== s.en.toLowerCase(); }).map(function (p) { return { id: p.en, en: p.en, email: caseEmail(p.en) }; });
          v.applicantEmail = caseEmail(c.en);
          v.gmEn = CASE_GM; v.gmOk = c.to !== 'gm';
        }
      }
      if (c.kind !== 'cert') {
        var cv = CaseCore.view(c, role, me, CASE_GM);
        v.docs = cv.docs; v.sigs = sigList(c, role, me); v.sigTimes = sigTimes(c, v.sigs); v.canSign = canSignList(c, role, me);
        if (role === 'applicant') { v.canWithdraw = cv.canWithdraw; v.withdrawn = cv.withdrawn; v.needSign = cv.needSign; }
      }
      var plus = function (days) { return new Date(Date.parse(c.createdAt.slice(0, 10)) + days * 86400000).toISOString().slice(0, 10).replace(/-/g, '/'); };
      v.deadlines = role === 'receiver' && c.kind === 'complaint' ? { accept: plus(14), decide: plus(91) } : {};
      var inner = ['memo', 'protect', 'reg1', 'reg2', 'ivAdd', 'ivDel', 'ivRec', 'ivFin', 'resched', 'report', 'reportSend', 'approve', 'disc', 'care', 'will', 'rights', 'res', 'meet', 'medStart', 'medEnd', 'sign'];
      v.history = c.history.filter(function (h) { return role === 'receiver' || inner.indexOf(h.act) < 0; })
        .map(function (h) { return { t: h.t, who: h.who, act: h.act, note: role === 'receiver' || ['appeal', 'decide', 'reject', 'withdraw'].indexOf(h.act) >= 0 ? (h.note || '') : '' }; });
      var until = c.kind === 'complaint' ? CaseCore.appealUntil(c) : '';
      v.canAppeal = role === 'applicant' && c.kind === 'complaint' && c.status === 'decided' && !!until && until >= today();
      v.appealUntil = until;
      if (c.kind !== 'cert') v.zh = caseZh(v, [c.en, s.en]);
      return v;
    },
    caseSubmit: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var kind = d.kind === 'notice' ? 'notice' : d.kind === 'cert' ? 'cert' : 'complaint', to = d.to === 'gm' && kind !== 'cert' ? 'gm' : 'hr';
      if (receiverEn(to).toLowerCase() === s.en.toLowerCase()) return fail('受理人不能是自己，請改選另一位');
      if (kind !== 'cert' && !d.sig) return fail('請先簽名');
      if (kind === 'cert') {
        var cd = d.data || {};
        if (!/^[A-Z][1289]\d{8}$/.test(String(cd.idNo || ''))) return fail('身分證字號不正確');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(cd.birth || ''))) return fail('出生日期不正確');
        if (!String(cd.title || '').trim()) return fail('請填寫職稱');
      }
      var prefix = kind === 'notice' ? 'KN' : kind === 'cert' ? 'CE' : d.data.type === 'harass' ? 'SH' : 'BL';
      var n = CASES.filter(function (c) { return c.no.indexOf(prefix) === 0; }).length + 1;
      var c = { id: 'case' + (++caseSeq), no: prefix + '-' + today().slice(0, 4) + '-' + ('0' + n).slice(-2) + '（測試）', kind: kind, en: s.en, staffId: s.en, to: to,
        data: JSON.parse(JSON.stringify(d.data || {})), status: 'submitted', history: [{ t: stamp(), who: s.en, act: 'submit', note: '' }], createdAt: stamp() };
      if (kind !== 'cert') { var f = CaseCore.flow(c); f.method = 'online'; f.sig['rec.a'] = sigSave(c, 'rec.a', d.sig, s.en); }
      CASES.push(c);
      saveCases();
      if (to === 'hr') BM.toast('（測試）正式版會用 LINE 通知 HR：有一件新的' + (kind === 'notice' ? '通報' : kind === 'cert' ? '在職證明申請' : '申訴'));
      return CASE_H.caseList(d);
    },
    caseAct: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var c = CASES.filter(function (x) { return x.id === d.id; })[0], role = c && caseRole(c, s);
      if (!role) return fail('找不到這個案件');
      if (c.kind === 'cert') {
        // 測試模式不會真的套範本：按「開立」直接放一份測試用 PDF，變成「已備妥」（正式版由後端當場套 Google 文件範本）
        if (d.act === 'make') {
          var fid = 'cf' + (++caseSeq);
          CASE_FILES[fid] = { name: '在職證明（測試）.pdf', mime: 'application/pdf', base64: TEST_PDF };
          c.data.draft = { id: fid, name: '在職證明 - ' + (d.company || '寶漾') + c.en + '（測試）.pdf', mime: 'application/pdf' };
        } else if (d.act === 'issue') { c.data.result = d.file || c.data.draft; delete c.data.draft; c.status = 'closed'; delete c.data.idNo; delete c.data.birth; }
        else if (d.act === 'reject') { c.status = 'rejected'; c.decision = d.note; delete c.data.idNo; delete c.data.birth; }
        c.history.push({ t: stamp(), who: s.en, act: d.act, note: d.act === 'make' ? (d.company || '寶漾') : (d.note || '') });
        saveCases();
        if (d.act !== 'make' && c.en !== s.en) noticeAdd(c.en, d.act === 'issue' ? '在職證明已開立' : '在職證明未開立', 'apply/' + c.id);
        return CASE_H.caseGet(d);
      }
      var f = CaseCore.flow(c);
      if (d.act === 'toCase') {
        if (role !== 'receiver' || c.status !== 'received' || f.toCase) return fail('目前不能轉成申訴');
        if (!d.staffId) return fail('請選擇申訴人');
        var n2 = CASES.filter(function (x) { return x.no.indexOf('BL') === 0; }).length + 1;
        var nc = { id: 'case' + (++caseSeq), no: 'BL-' + today().slice(0, 4) + '-' + ('0' + n2).slice(-2) + '（測試）', kind: 'complaint', en: d.staffId, staffId: d.staffId, to: c.to,
          data: CaseCore.fromNotice(c), status: 'submitted', history: [{ t: stamp(), who: s.en, act: 'submit', note: '由知悉通報 ' + c.no + ' 轉成申訴' }], createdAt: stamp() };
        CASES.push(nc); f.toCase = nc.id; c.status = 'closed';
        c.history.push({ t: stamp(), who: s.en, act: 'close', note: '轉成申訴 ' + nc.no });
        saveCases();
        return CASE_H.caseGet({ token: d.token, id: nc.id });
      }
      if (['memo', 'appeal', 'appealDecide', 'receive', 'close'].indexOf(d.act) < 0) {
        var res;
        try { res = CaseCore.act(c, d.act, d, { role: role, me: { id: s.en, en: s.en }, now: stamp(), gmId: CASE_GM, staffEn: function (x) { return x; } }); }
        catch (e) { return fail(e.message); }
        saveCases();
        if (res.notify.length) BM.toast('（測試）正式版會通知：' + res.notify.map(function (n) { return n.to === 'admin' ? 'HR（LINE）' : n.to + '（手機）'; }).join('、'));
        return CASE_H.caseGet(d);
      }
      var next = { appeal: 'appealed', appealDecide: 'closed', receive: 'received', close: 'closed' }[d.act];
      if (next) c.status = next;
      if (d.act === 'appealDecide') c.decision += '\n\n【申復結果】' + d.note;
      c.history.push({ t: stamp(), who: s.en, act: d.act, note: d.note || '' });
      saveCases();
      return CASE_H.caseGet(d);
    },
    // 紙本匯入（HR）：從第一步開始，期限從紙本收件日起算
    caseImport: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      if (s.role !== 'admin') return fail('只有 HR 可以匯入紙本');
      var kind = d.kind === 'notice' ? 'notice' : 'complaint', to = d.to === 'gm' ? 'gm' : 'hr';
      if (!d.staffId) return fail(kind === 'notice' ? '請選擇通報人' : '請選擇申訴人');
      if (receiverEn(to).toLowerCase() === String(d.staffId).toLowerCase()) return fail('受理人不能是' + (kind === 'notice' ? '通報人' : '申訴人'));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.received || ''))) return fail('請選擇紙本收件日');
      if (d.received > today()) return fail('紙本收件日不能是未來的日期');
      if (!(d.paper || []).length) return fail('請上傳紙本掃描檔');
      var data = JSON.parse(JSON.stringify(d.data || {})); data.confirm = true;
      var prefix = kind === 'notice' ? 'KN' : data.type === 'harass' ? 'SH' : 'BL', at = d.received + 'T00:00:00';
      var n = CASES.filter(function (c) { return c.no.indexOf(prefix) === 0; }).length + 1;
      var own = String(d.no || '').normalize('NFKC').trim().toUpperCase();
      if (own && !/^[A-Z0-9\u4e00-\u9fff]+(-[A-Z0-9\u4e00-\u9fff]+)*$/.test(own)) return fail('單號只能用中文、英文、數字和「-」');
      if (own && CASES.some(function (x) { return x.no.replace('（測試）', '') === own; })) return fail('單號 ' + own + ' 已經用過，請換一個');
      var c = { id: 'case' + (++caseSeq), no: (own || prefix + '-' + today().slice(0, 4) + '-' + ('0' + n).slice(-2)) + '（測試）', kind: kind, en: d.staffId, staffId: d.staffId, to: to, data: data,
        status: kind === 'notice' ? 'received' : 'submitted', history: [{ t: stamp(), who: s.en, act: 'submit', note: '紙本匯入（收件日 ' + d.received.replace(/-/g, '/') + '）' }], createdAt: at };
      if (kind === 'notice') c.history.push({ t: at, who: s.en, act: 'receive', note: '紙本' });
      var f = CaseCore.flow(c);
      f.method = kind === 'notice' ? 'paper' : (['paper', 'email', 'phone', 'oral'].indexOf(d.method) >= 0 ? d.method : 'paper');
      f.paper = { files: d.paper.map(function (x) { return { id: x.id, name: x.name, mime: x.mime }; }), date: d.received, by: s.en };
      CASES.push(c);
      saveCases();
      if (to === 'gm') return { list: CASE_H.caseList(d), no: c.no };
      return CASE_H.caseGet({ token: d.token, id: c.id });
    },
    // 測試模式不寄信：標成已寄出
    caseMail: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var c = CASES.filter(function (x) { return x.id === d.id; })[0];
      if (!c || caseRole(c, s) !== 'receiver') return fail('找不到這個案件');
      var tg = CaseCore.dlTarget(c, d.doc), e = tg && tg.dl && tg.dl.email;
      if (!e) return fail('這份通知沒有勾 Email');
      if (e.sent) return fail('這份通知已經寄出');
      if (!d.subject || !d.body) return fail('請填寫主旨和內容');
      e.sent = stamp();
      c.history.push({ t: e.sent, who: s.en, act: 'mail', note: e.to.join(', ') });
      saveCases();
      BM.toast('（測試）正式版會寄 Email 給 ' + e.to.join(', ') + '，附件：' + d.fileName + '.pdf');
      return CASE_H.caseGet(d);
    },
    caseSign: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var c = CASES.filter(function (x) { return x.id === d.id; })[0], role = c && caseRole(c, s);
      if (!role || c.kind === 'cert') return fail('找不到這個案件');
      if (!CaseCore.canSign(c, d.slot, role, { id: s.en }, CASE_GM)) return fail('這裡目前不能簽名');
      CaseCore.flow(c).sig[d.slot] = sigSave(c, d.slot, d.png, s.en);
      c.history.push({ t: stamp(), who: s.en, act: 'sign', note: d.slot });
      saveCases();
      return CASE_H.caseGet(d);
    },
    caseSig: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var c = CASES.filter(function (x) { return x.id === d.id; })[0], role = c && caseRole(c, s);
      if (!role) return fail('找不到這個案件');
      var f = CaseCore.flow(c), out = {};
      sigList(c, role, { id: s.en }).forEach(function (k) { out[k] = SIGS[f.sig[k].f] || ''; });
      return out;
    },
    // 自動整理：測試模式不呼叫 Claude，只把逐字稿原文包成問答格式
    caseTidy: function (d) { return { text: '問：（測試模式：正式版由 Claude 整理第 ' + d.part + '/' + d.parts + ' 段）\n答：' + String(d.text || '').slice(0, d.limit || 6000) }; },
    caseOcr: function (d) { return { data: d.kind === 'notice' ? { knownDate: '2026-12-05', how: 'told', teller: '測試告知人', victim: '測試被害人', actor: '測試行為人', freq: 'frequent', evidence: ['chat', 'other'], story: '（測試模式：正式版由 Claude 讀掃描檔）', will: 'notasked', willOther: '', measures: ['seat'], measureOther: '', avoid: 'no', avoidNote: '', to: 'hr', staffId: 'Justine' } : { method: 'paper', type: 'bully', phone: '0912000000', accused: '測試被申訴人', accusedRole: 'company', period: '2026/11', place: '辦公室', freq: 'long', patterns: ['isolate'], patternOther: '', story: '（測試模式：正式版由 Claude 讀掃描檔）', evidence: ['email'], evidenceNote: '', witness: '', contacted: 'no', contactedNote: '', impact: '3', medical: '', workImpact: '', wants: ['adjust'], wantOther: '', other: '', medConsent: false, to: 'hr', staffId: 'Justine' } }; },
    caseUpload: function (d) { var u = BM.testUpload({ rec: 'caseRec', scan: 'caseScan', cert: 'cert' }[d.use] || 'case', d), id = 'cf' + (++caseSeq); CASE_FILES[id] = { name: u.name, mime: u.mime, base64: d.base64 }; return { id: id, name: u.name, mime: u.mime }; },
    caseFile: function (d) { return CASE_FILES[d.fileId] || fail('測試附件只在上傳的那個分頁看得到'); }
  };
  // 假後台收檔：和正式後端用同一份檢查規則（upload-core.js），檔案不會真的上傳
  BM.testUpload = function (place, d) {
    var bin = atob(d.base64 || ''), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    var u = UploadCore.check(place, d.name, a.length, a);
    if (!u.ok) throw new Error(u.msg);
    return u;
  };
  function caseEmail(en) { var p = staffByEn(en); return p ? infoOf(p).email || '' : ''; }
  // 正式文件上的中文姓名（只給文件裡出現的人）
  function caseZh(v, extra) {
    var want = {}, add = function (x) { if (x && typeof x === 'string') want[x.trim().toLowerCase()] = 1; };
    var walk = function (o) { if (!o || typeof o !== 'object') return; Object.keys(o).forEach(function (k) { var x = o[k]; if (typeof x === 'string') { if (['name', 'by', 'recorder', 'accused', 'victim', 'actor'].indexOf(k) >= 0) add(x); } else walk(x); }); };
    walk(v.docs); walk(v.data); extra.forEach(add);
    var out = {};
    attPeople().forEach(function (p) { if (p.name && want[p.en.toLowerCase()]) out[p.en] = p.name; });
    return out;
  }
  // 簽名圖存在這台電腦的瀏覽器（測試用）
  function sigSave(c, slot, png, who) { var k = c.id + ':' + slot; SIGS[k] = String(png || ''); saveCases(); return { f: k, t: stamp(), by: who }; }
  function sigSlots(c) { var out = ['rec.a', 'rec.r', 'acc.rcpt', 'rp.i', 'rp.k', 'dec.rcpt', 'dec.rcpt2']; CaseCore.flow(c).ivs.forEach(function (v) { out.push('iv.' + v.id + '.rcpt', 'iv.' + v.id + '.a', 'iv.' + v.id + '.r'); }); return out; }
  function sigList(c, role, me) { var f = CaseCore.flow(c); return sigSlots(c).filter(function (k) { return f.sig[k] && CaseCore.sigVisible(c, k, role, me, CASE_GM); }); }
  function sigTimes(c, slots) { var f = CaseCore.flow(c), o = {}; slots.forEach(function (k) { o[k] = f.sig[k].t; }); return o; }
  function canSignList(c, role, me) { return sigSlots(c).filter(function (k) { return CaseCore.canSign(c, k, role, me, CASE_GM); }); }
  // ---- 設備維修（測試）：只存在這台裝置，不會寫進正式的報修試算表、不發 LINE ----
  var REPAIR_KEY = 'bellamed.test.repair', REPAIR_NO = ['報廢取回', '報廢不取回', '汰舊換新'];
  var REPAIRS = (function () { try { return JSON.parse(localStorage.getItem(REPAIR_KEY) || '[]'); } catch (e) { return []; } })();
  function saveRepairs() { try { localStorage.setItem(REPAIR_KEY, JSON.stringify(REPAIRS)); } catch (e) { } }
  // 角色（測試）：存在這台裝置；沒設定的照正式的預設（Andy 主管、Mason 工程師、管理員帳號＝管理員、其他業務）
  var RP_ROLE_KEY = 'bellamed.test.repairRoles', RP_ROLE_NAMES = { sales: '業務', manager: '主管', engineer: '工程師', office: '行政', admin: '管理員' };
  var RP_ROLES = (function () { try { return JSON.parse(localStorage.getItem(RP_ROLE_KEY) || '{}'); } catch (e) { return {}; } })();
  function rpRole(s) {
    if (s.role === 'admin') return 'admin';
    var c = (RP_ROLES.people || {})[s.en];
    if (c && RP_ROLE_NAMES[c.role]) return c.role;
    return { andy: 'manager', mason: 'engineer', laura: 'office', ally: 'office', eva: 'office', raphy: 'office' }[String(s.en).toLowerCase()] || 'sales';
  }
  function rpMyHosp(s) { var c = (RP_ROLES.people || {})[s.en]; return c && c.hosp ? c.hosp : []; }
  // 業務負責的院區：null＝全部；[]＝還沒設定
  function rpHospOf(s) { var k = rpRole(s); if (k !== 'sales' && k !== 'engineer') return null; var h = rpMyHosp(s); if (k === 'engineer' && !h.length) return null; return h.indexOf('全部') >= 0 ? null : h; }
  function rpInHosp(r, s) { var h = rpHospOf(s); return !h || h.indexOf(r['使用醫院']) >= 0; }
  function rpSeeAll(s) { var k = rpRole(s); return k === 'admin' || k === 'manager'; }
  function rpCanSee(r, s) { return rpSeeAll(s) || rpMine(r, s) || (rpRole(s) === 'sales' && rpInHosp(r, s)); }
  function rpCanEdit(r, s) { var k = rpRole(s); return k === 'admin' || (k === 'sales' && rpStatus(r).key !== 'closed' && rpInHosp(r, s)); }
  function rpCanAct(r, s) { return rpRole(s) === 'sales' && rpInHosp(r, s); }
  function rpYear(r) { return Number(String(r['時間戳記'] || '').slice(0, 4)) || 0; }
  function rpFree(r) { return /新品保固|維修保固/.test(r['保固'] || '') || /不收費|^\s*free\s*$/i.test(r['議價結果'] || ''); }
  function rpStatus(r) {
    var no = REPAIR_NO.indexOf(r['確認維修']) >= 0, cons = r['申報類別'] === '耗材';
    if (/^done$/i.test(r['完成'] || '') || no) return { key: 'closed', label: no ? '不維修' : '已結案' };
    if (r['寄回日期']) return !cons && rpYear(r) >= 2026 && !rpFree(r) && !r['發票號碼'] ? { key: 'invoice', label: '待開發票' } : { key: 'closed', label: '已結案' };
    if (cons) return r['mPXR'] ? { key: 'closed', label: '已結案' } : { key: 'report', label: '待申報' };
    if (r['完修取件']) return { key: 'back', label: '待寄回' };
    if (r['確認維修'] || r['議價結果']) return { key: 'fix', label: '維修中' };
    if (r['建議報價']) return { key: 'reply', label: '待業務回報' };
    if (r['mPXR'] || r['MDT報價']) return { key: 'quote', label: '待報價' };
    return { key: 'report', label: '待申報' };
  }
  function rpSteps(r) {
    var st = rpStatus(r).key, cons = r['申報類別'] === '耗材', no = REPAIR_NO.indexOf(r['確認維修']) >= 0;
    var names = cons ? ['報修', '申報', '結案'] : ['報修', '申報', '報價', '確認維修', '完修', '寄回', '發票'];
    var reached = cons ? { report: 1, closed: 3 }[st] : { report: 1, quote: 2, reply: 3, fix: 4, back: 5, invoice: 6, closed: 7 }[st];
    return names.map(function (n, i) {
      if (no && i === 3) return { act: '不維修', state: 'bad', date: '', who: '' };
      if (no && i > 3) return { act: n, state: 'todo', date: '', who: '' };
      var dt = i === 0 ? r['時間戳記'] : cons ? '' : i === 4 ? r['完修取件'] : i === 5 ? r['寄回日期'] : i === 6 ? r['發票日期'] : '';
      return { act: n, state: i < reached ? 'done' : i === reached ? 'cur' : 'todo', date: String(dt || '').slice(5), who: '' };
    });
  }
  function rpMine(r, s) { var e = s.en.toLowerCase(); return String(r['業務'] || '').toLowerCase() === e || String(r['填寫人'] || '').toLowerCase().indexOf(e) >= 0; }
  // 通知、待辦：型號/序號；對象＝業務，沒有就填寫人
  function rpItem(r) { return [r['型號'], r['序號/批號']].filter(Boolean).join('/'); }
  function rpTo(r) { return staffByEn(r['業務']) || DATA.staff.filter(function (p) { return rpMine(r, p); })[0]; }
  function rpTell(r, before, by) {
    var k = rpStatus(r).key, to = rpTo(r), t = { reply: '已有建議報價', invoice: '已寄回', closed: '已結案' }[k];
    if (t && k !== before && to && to !== by) noticeAdd(to.en, rpItem(r) + ' ' + t, 'repair/status/' + r.id);
  }
  function rpTodo(s) {
    var T = { reply: '回報議價結果', invoice: '回報醫院發票' };
    return REPAIRS.filter(function (r) { return T[rpStatus(r).key] && rpTo(r) === s && rpCanAct(r, s); }).map(function (r) { return { kind: 'repair', id: r.id, title: T[rpStatus(r).key] + '：' + rpItem(r) }; });
  }
  function rpView(r, full) {
    var st = rpStatus(r);
    var v = { id: r.id, status: st.key, statusLabel: st.label, model: r['型號'], serial: r['序號/批號'], hospital: r['使用醫院'], reporter: String(r['填寫人'] || '').replace('（測試）', ''), mpxr: r['mPXR'], date: r['時間戳記'], kind: r['申報類別'], hurt: r['病患損傷或死亡'] };
    v.sales = r['業務'] || v.reporter;
    if (full) { v.steps = rpSteps(r); v.fields = {}; Object.keys(r).forEach(function (k) { if (k !== 'id' && k !== 'files' && k !== '對帳' && k !== '業務' && r[k] && k !== 'MDT報價') v.fields[k] = r[k]; }); v.mdtQuoted = !!r['MDT報價']; v.files = r.files || []; }
    return v;
  }
  function rpFind(id) { return REPAIRS.filter(function (x) { return x.id === id; })[0]; }
  var RP_FORM = null, RP_FILES = {}; // 測試附件只存在這次開著的頁面
  // 分區：正式後端給的北區／中區／南區，加上設定頁新增的院區（RP_ROLES.area：{ 院區: '北區' }，沒選的放「其他院區」）
  // 院區改名（RP_ROLES.ren：{ 舊名: 新名 }）：正式後端給的院區名稱換成新名
  function rpRen(n) { var m = RP_ROLES.ren || {}; for (var i = 0; i < 10 && m[n]; i++) n = m[n]; return n; }
  function rpHospField(f) {
    var x = f && f.fields.filter(function (y) { return y.k === '使用醫院'; })[0];
    return x && Object.assign({}, x, { o: x.o.map(rpRen), groups: x.groups && x.groups.map(function (g) { return [g[0], g[1].map(rpRen)]; }) });
  }
  function rpGroups(groups, ex) {
    var area = RP_ROLES.area || {}, rest = [];
    // 設定頁改過分區的內建院區：搬到新的分區
    var out = groups.map(function (g) { return [g[0], g[1].filter(function (n) { return !area[n] || area[n] === g[0]; })]; });
    groups.forEach(function (g) { g[1].forEach(function (n) { if (area[n] && area[n] !== g[0]) { var t = out.filter(function (x) { return x[0] === area[n]; })[0]; if (t) t[1].push(n); } }); });
    ex.forEach(function (n) { if (groups.some(function (x) { return x[1].indexOf(n) >= 0; })) return; var g = out.filter(function (x) { return x[0] === area[n]; })[0]; if (g) { if (g[1].indexOf(n) < 0) g[1].push(n); } else rest.push(n); });
    out = out.filter(function (g) { return g[1].length; });
    return rest.length ? out.concat([['其他院區', rest]]) : out;
  }

  // 統一報價（測試）：存在這台裝置；第一次用幾筆範例
  var RP_QUOTE_KEY = 'bellamed.test.repairQuote';
  var RP_QUOTE = (function () { try { return JSON.parse(localStorage.getItem(RP_QUOTE_KEY) || 'null'); } catch (e) { return null; } })() ||
    [{ model: 'NIM4CM01', level: 'L1', mdt: 30000, sug: 42000, low: 38000 }, { model: 'NIM4CM01', level: 'L2', mdt: 52000, sug: 70000, low: 64000 }, { model: 'TEST-PROBE', level: '', mdt: 8000, sug: 12000, low: 10500 }];
  function rpQuoteOut() { return { rows: RP_QUOTE.map(function (q, i) { return Object.assign({ row: i + 2, raw: q.model + (q.level ? ' ' + q.level : '') }, q); }) }; }
  function rpQuoteFind(model, mdt) {
    var n = function (s) { return String(s || '').toUpperCase().replace(/\s+/g, ''); }, amt = Number(String(mdt || '').replace(/[,\s]/g, ''));
    var list = RP_QUOTE.filter(function (q) { return n(q.model) === n(model); });
    if (list.length === 1) return list[0];
    var hit = list.filter(function (q) { return Number(q.mdt) === amt; });
    return hit.length === 1 ? hit[0] : null;
  }
  var RP_QUOTE_NO = /^Q\d+(?:[_-]\S*)?$/i;
  function rpSales(s) { var me = s.en, out = [me]; DATA.staff.forEach(function (p) { if (p.en !== me && rpRole(p) === 'sales' && out.indexOf(p.en) < 0) out.push(p.en); }); return [me].concat(out.slice(1).sort()); }

  var REPAIR_H = {
    // 欄位設定直接問正式後端（只讀，不寫資料）；使用醫院照測試角色的負責院區
    repairForm: function (d) {
      var s = userFrom(d.token);
      var fit = function (f) {
        var h = s ? rpHospOf(s) : null;
        var o = Object.assign({}, f, { role: s ? rpRole(s) : 'admin', noHosp: !!h && !h.length });
        var ex = (RP_ROLES.extra || []).filter(function (n) { return !h || h.indexOf(n) >= 0; });
        o.fields = f.fields.map(function (x) { return x.k === '使用醫院' ? rpHospField(f) : x; });
        o.fields = o.fields.map(function (x) { return x.k === '使用醫院' && ex.length && x.groups ? Object.assign({}, x, { o: x.o.concat(ex.filter(function (n) { return x.o.indexOf(n) < 0; })), groups: rpGroups(x.groups, ex) }) : x; });
        o.fields = o.fields.map(function (x) { return x.k === '使用醫院' && h ? Object.assign({}, x, { o: h, other: false, groups: x.groups && x.groups.map(function (g) { return [g[0], g[1].filter(function (n) { return h.indexOf(n) >= 0; })]; }).filter(function (g) { return g[1].length; }) }) : x; });
        // 取件人、取件窗口的選項照新版（正式後端更新前也一樣）
        o.hrFields = (f.hrFields || []).map(function (x) { return x.k === '取件人' ? Object.assign({}, x, { o: ['Melissa'] }) : x.k === '取件窗口' ? Object.assign({}, x, { o: ['Ian', 'Joyce'] }) : x; });
        if (s) { o.me = s.en; o.sales = rpSales(s); }
        return o;
      };
      return RP_FORM ? fit(RP_FORM) : BM.realApi('repairForm', { token: ADMIN }).then(function (f) { RP_FORM = f; return fit(f); });
    },
    repairSubmit: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = JSON.parse(JSON.stringify(d.data || {}));
      if (d.sales && rpSales(s).indexOf(d.sales) < 0) return fail('「業務」選項不正確');
      r.id = 'tr' + Date.now(); r['填寫人'] = s.en + '（測試）'; r['業務'] = d.sales || s.en; r['時間戳記'] = stamp().slice(0, 10).replace(/-/g, '/');
      r.files = (d.files || []).map(function (x) { var f = RP_FILES[x.id]; return f ? { id: x.id, name: f.name, mime: f.mime } : null; }).filter(Boolean);
      REPAIRS.push(r); saveRepairs();
      BM.toast('（測試）正式版會寫進報修試算表，並用報修 LINE 帳號通知群組');
      return { ok: true };
    },
    repairList: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var hr = rpSeeAll(s);
      var list = REPAIRS.filter(function (r) { return rpCanSee(r, s); }).map(function (r) { return rpView(r); }).reverse();
      var closed = list.filter(function (x) { return x.status === 'closed'; });
      var yr = String(d.year || new Date().getFullYear()), years = [String(new Date().getFullYear())];
      closed.forEach(function (x) { var y = String(x.date).slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });
      years.sort().reverse();
      return { hr: hr, open: list.filter(function (x) { return x.status !== 'closed'; }), closed: d.done ? closed.filter(function (x) { return String(x.date).slice(0, 4) === yr; }) : [],
        closedCount: closed.length, year: yr, years: years };
    },
    repairGet: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = rpFind(d.id);
      if (!r || !rpCanSee(r, s)) return fail('找不到這筆報修');
      var v = rpView(r, true), st = rpStatus(r).key, act = rpCanAct(r, s);
      v.role = rpRole(s); v.hr = rpCanEdit(r, s); v.canReply = act && st === 'reply'; v.canInvoice = act && st === 'invoice';
      return v;
    },
    repairUpload: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var u = BM.testUpload('repair', d), id = 'tf' + Date.now() + Math.random().toString(36).slice(2, 6);
      RP_FILES[id] = { name: u.name, mime: u.mime, base64: d.base64 };
      return { id: id, name: u.name, mime: u.mime };
    },
    repairFile: function (d) {
      var f = RP_FILES[d.fileId];
      return f ? { name: f.name, mime: f.mime, base64: f.base64 } : fail('測試附件只在上傳的那次頁面有效，重新整理後就看不到');
    },
    repairUpdate: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = rpFind(d.id); if (!r) return fail('找不到這筆報修');
      if (!rpCanEdit(r, s)) return fail(rpStatus(r).key === 'closed' ? '已結案的報修只有管理員可以修改' : '你不能更新這筆報修');
      var ch = {}, before = rpStatus(r).key;
      Object.keys(d.values || {}).forEach(function (k) { var v = String(d.values[k] || ''); if (k === 'MDT報價' && !v) return; v = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.replace(/-/g, '/') : v; if (v !== (r[k] || '')) ch[k] = 1; r[k] = v; });
      // 填了 MDT報價：照統一報價自動填建議報價、建議底價
      if (ch['MDT報價'] && !r['建議報價'] && !r['建議底價']) { var q = rpQuoteFind(r['型號'], r['MDT報價']); if (q) { r['建議報價'] = String(q.sug || ''); r['建議底價'] = String(q.low || ''); } }
      // 填了醫院發票號碼＋發票日期：自動 Done
      if ((ch['發票號碼'] || ch['發票日期']) && r['發票號碼'] && r['發票日期'] && !/^done$/i.test(r['完成'] || '')) r['完成'] = 'Done';
      saveRepairs();
      rpTell(r, before, s);
      return REPAIR_H.repairGet(d);
    },
    repairReply: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = rpFind(d.id); if (!r || !rpCanAct(r, s)) return fail('只能回報自己負責的報修');
      if (d.repair) { r['議價結果'] = d.price; r['確認維修'] = '維修'; } else r['確認維修'] = d.option;
      saveRepairs();
      return REPAIR_H.repairGet(d);
    },
    repairInvoice: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = rpFind(d.id); if (!r || !rpCanAct(r, s)) return fail('只能回報自己負責的報修');
      if (rpStatus(r).key !== 'invoice') return fail('目前不需要回報發票');
      r['發票號碼'] = d.no; r['發票日期'] = String(d.date).replace(/-/g, '/'); r['完成'] = 'Done';
      saveRepairs();
      BM.toast('（測試）正式版會寫進試算表，並私訊 HR');
      return REPAIR_H.repairGet(d);
    },
    repairRolesGet: function (d) {
      var s = userFrom(d.token); if (!s || rpRole(s) !== 'admin') return fail('只有管理員可以設定');
      // 院區清單和分區來自正式後端的報修表單：還沒抓過就先抓
      if (!RP_FORM) return BM.realApi('repairForm', { token: ADMIN }).then(function (f) { RP_FORM = f; return REPAIR_H.repairRolesGet(d); });
      var fh = rpHospField(RP_FORM), base = (fh || { o: [] }).o.slice(), areas = {};
      var hosps = base.concat((RP_ROLES.extra || []).filter(function (h) { return base.indexOf(h) < 0; }));
      rpGroups(fh && fh.groups || [], RP_ROLES.extra || []).forEach(function (g) { g[1].forEach(function (n) { areas[n] = g[0]; }); });
      return { people: DATA.staff.map(function (p) { var k = rpRole(p), h = rpMyHosp(p); return { id: p.en, name: p.en, role: k, fixed: p.role === 'admin', hosp: k === 'engineer' && !h.length ? ['全部'] : h }; }), hosps: hosps, areas: areas, areaNames: ['北區', '中區', '南區'], base: base, roleNames: RP_ROLE_NAMES };
    },
    repairRolesSave: function (d) {
      var s = userFrom(d.token); if (!s || rpRole(s) !== 'admin') return fail('只有管理員可以設定');
      var people = {}, had = RP_ROLES.people || {};
      (d.people || []).forEach(function (x) { if (x.role === 'sales' && (x.hosp || []).length && !((had[x.id] || {}).hosp || []).length) noticeAdd(x.id, '負責院區已設定', 'repair/apply'); });
      (d.people || []).forEach(function (x) { if (RP_ROLE_NAMES[x.role]) people[x.id] = { role: x.role, hosp: x.role === 'sales' || x.role === 'engineer' ? x.hosp || [] : [] }; });
      var ren = RP_ROLES.ren || {};
      (d.renames || []).forEach(function (x) { delete ren[x[1]]; ren[x[0]] = x[1]; });
      RP_ROLES = { people: people, extra: d.hosps || [], area: d.areas || {}, ren: ren };
      try { localStorage.setItem(RP_ROLE_KEY, JSON.stringify(RP_ROLES)); } catch (e) { }
      BM.toast('（測試）只存在這台裝置；正式版存在後端');
      return REPAIR_H.repairRolesGet(d);
    },
    repairMdtList: function (d) {
      var s = userFrom(d.token); if (!s || !rpSeeAll(s)) return fail('你的帳號沒有這個頁面的權限');
      var rows = REPAIRS.filter(function (r) { return r['申報類別'] !== '耗材' && r['完修取件'] && rpYear(r) >= 2026 && RP_QUOTE_NO.test(String(r['MDT報價單'] || '').trim()); }).map(function (r) {
        var rc = String(r['對帳'] || '');
        return { id: r.id, model: r['型號'], serial: r['序號/批號'], quoteNo: r['MDT報價單'], quote: r['MDT報價'], amount: Number(String(r['MDT報價'] || '').replace(/[^\d.]/g, '')) || 0,
          pickup: String(r['完修取件']).replace(/-/g, '/'), done: !!rc, reconDate: /\d{4}/.test(rc) ? rc : '' };
      });
      var open = rows.filter(function (x) { return !x.done; }), done = rows.filter(function (x) { return x.done; }), years = [];
      done.forEach(function (x) { var y = String(x.pickup).slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });
      if (!years.length) years.push(String(new Date().getFullYear()));
      years.sort().reverse();
      var year = String(d.year || years[0]);
      return { open: d.done ? [] : open, done: d.done ? done.filter(function (x) { return String(x.pickup).slice(0, 4) === year; }) : [], openCount: open.length, year: year, years: years, admin: rpRole(s) === 'admin' };
    },
    repairMdtSet: function (d) {
      var s = userFrom(d.token); if (!s || rpRole(s) !== 'admin') return fail('只有管理員可以改對帳狀態');
      if (!(d.ids || []).length) return fail('請先勾選要對帳的報修');
      (d.ids || []).forEach(function (id) { var r = rpFind(id); if (r) r['對帳'] = d.date ? String(d.date).replace(/-/g, '/') : ''; });
      saveRepairs();
      return REPAIR_H.repairMdtList(d);
    },
    repairQuoteGet: function (d) {
      var s = userFrom(d.token); if (!s || rpRole(s) !== 'admin') return fail('只有管理員可以設定');
      return rpQuoteOut();
    },
    repairQuoteSave: function (d) {
      var s = userFrom(d.token); if (!s || rpRole(s) !== 'admin') return fail('只有管理員可以設定');
      var num = function (v) { var t = String(v || '').replace(/[,\s]/g, ''); return t === '' ? '' : isNaN(+t) ? t : +t; };
      (d.rows || []).forEach(function (x) {
        if (!String(x.model || '').trim()) return;
        var q = { model: String(x.model).trim(), level: String(x.level || '').trim(), mdt: num(x.mdt), sug: num(x.sug), low: num(x.low) };
        if (x.row) RP_QUOTE[x.row - 2] = q; else RP_QUOTE.push(q);
      });
      try { localStorage.setItem(RP_QUOTE_KEY, JSON.stringify(RP_QUOTE)); } catch (e) { }
      BM.toast('（測試）只存在這台裝置；正式版寫進報修試算表「統一報價」分頁');
      return rpQuoteOut();
    }
  };
  var TEST_PDF = btoa('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 24 Tf 200 420 Td (TEST ONLY) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');

  var H = {
    login: function (d) {
      var s = staffByEn(d.account);
      if (!s || d.password !== PW) return fail('帳號或密碼錯誤（測試頁的密碼一律是 test；帳號是員工英文名）');
      if ($('#simFirst') && $('#simFirst').checked) return { role: 'pwchange', token: 'pw:' + s.en, staff: meView(s) };
      return { role: 'staff', token: 't:' + s.en, staff: meView(s) };
    },
    changeMyPassword: function (d) {
      var m = String(d.token || '').match(/^pw:(.+)$/);
      var s = m && staffByEn(m[1]);
      if (!s) return authFail();
      var pw = String(d.newPassword || '');
      if (!/^[A-Za-z0-9!@#$%^&*._-]{6,20}$/.test(pw)) return fail('密碼需為 6–20 碼的英文或數字');
      if (/^(.)\1+$/.test(pw) || '0123456789012345678909876543210'.indexOf(pw) >= 0) return fail('密碼太簡單，請換一組');
      if ($('#simFirst')) { $('#simFirst').checked = false; $('#simFirst').parentElement.classList.remove('on'); }
      return { role: 'staff', token: 't:' + s.en, staff: meView(s) };
    },
    forgotPassword: function (d) {
      var s = staffByEn(d.account);
      if (s) notify('forgot', '🔑 忘記密碼申請\n' + s.en + ' 申請重設密碼。\n請先確認是本人，再決定是否恢復為生日末 4 碼。');
      return { message: '已送出，請等待 1–2 日內管理員通知。' };
    },
    reportIssue: function (d) {
      var msg = String(d.message || '').trim();
      if (!msg) return fail('請描述遇到的問題');
      if (d.base64) BM.testUpload('feedback', { name: d.fileName, base64: d.base64 });
      notify('report', '🐞 問題回報\n回報人：' + (d.who || '未登入') + '\n頁面：測試頁\n\n' + msg);
      return { ok: true };
    },
    me: function (d) { var s = userFrom(d.token); return s ? meView(s) : authFail(); },
    setAvatar: function (d) { var s = userFrom(d.token); if (!s) return authFail(); s.avatar = String(d.avatar || ''); s.photo = ''; return meView(s); },
    uploadAvatar: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var big = String(d.image || ''), small = String(d.small || '');
      if (!/^\/9j\//.test(big) || !/^\/9j\//.test(small)) return fail('照片格式不對');
      if (big.length * 3 / 4 > 100 * 1024 || small.length * 3 / 4 > 16 * 1024) return fail('照片太大，請重新選一張');
      s.avatar = 'photo'; s.photo = small; s.photoBig = big.length;
      return meView(s);
    },
    meInfo: function (d) { var s = userFrom(d.token); if (!s) return authFail(); var v = JSON.parse(JSON.stringify(infoOf(s))); v.hasSig = !!s.signature; return v; },
    // 數位簽章（測試：只存在這個分頁；輸錯 3 次鎖 15 分鐘，重新整理就清掉）
    mySignature: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = { has: !!s.signature, pin: !!(s.signature && s.sigPin) };
      if (d.pin === undefined || !r.has) return r;
      var bad = sigPinBad(s, d.pin); if (bad) return fail(bad);
      r.png = s.signature; return r;
    },
    setSigPin: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      if (!s.signature || s.sigPin) return fail('已經設定過密碼');
      s.sigPin = String(d.pin); return { has: true, pin: true, png: s.signature };
    },
    forgotSigPin: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      notify('forgot', '🔑 數位簽章忘記密碼\n' + s.en + ' 申請重置。\n請先確認是本人。'); return { ok: true };
    },
    saveSignature: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      if (!/^\d{4}$/.test(String(d.pin || ''))) return fail('請設定 4 位數密碼');
      var bad = s.signature ? sigPinBad(s, d.pin) : ''; if (bad) return fail(bad);
      var p = String(d.png || '');
      if (p && !/^iVBORw0KGgo/.test(p)) return fail('簽名格式不對');
      if (p.length > 40000) return fail('簽名檔太大，請重新簽一次');
      s.signature = p; s.sigPin = p ? String(d.pin) : '';
      return { has: !!p, pin: !!p, png: p };
    },
    updateMyContact: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var x = infoOf(s);
      // 本人只能改私人手機（必填）和是否公開
      var p = String(d.phoneMobile || '').replace(/[\s\-()]/g, '');
      if (!p) return fail('請填寫私人手機');
      if (!/^09\d{8}$/.test(p)) return fail('手機號碼格式：09 開頭共 10 碼');
      x.phoneMobile = p;
      if (d.mobilePublic !== undefined) x.mobilePublic = !!d.mobilePublic;
      return JSON.parse(JSON.stringify(x));
    },
    // 通訊錄（測試：假名字、假電話、假地址；不公開的私人手機只給管理員和本人）
    contactsList: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var admin = s.role === 'admin';
      var people = DATA.staff.map(function (p) {
        var x = infoOf(p), mine = p === s;
        var o = { id: p.en, en: p.en, zh: x.zh || FAKE_CN[idxOf(p) % FAKE_CN.length], region: x.region || p.region,
          phoneWork: x.phoneWork, email: x.email, me: mine };
        if (x.mobilePublic || admin || mine) o.phoneMobile = x.phoneMobile;
        if (admin || mine) o.mobilePublic = !!x.mobilePublic;
        return o;
      }).sort(function (a, b) { return a.en.localeCompare(b.en); });
      return { offices: CT_OFFICES.map(function (o) { return Object.assign({}, o); }), people: people, admin: admin };
    },
    contactSave: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      if (s.role !== 'admin') return fail('只有管理員可以修改');
      var x = d.person || {}, p = staffByEn(x.id); if (!p) return fail('找不到這位同仁');
      var digits = function (v) { return String(v || '').replace(/[\s\-()]/g, ''); };
      if (!String(x.zh || '').trim()) return fail('請填寫中文名');
      if (String(x.en || '').trim() !== p.en) return fail('測試模式不能改英文名（登入帳號）');
      if (['北', '中', '南'].indexOf(x.region) < 0) return fail('請選擇地區');
      var m = digits(x.phoneMobile); if (m && !/^09\d{8}$/.test(m)) return fail('手機號碼格式：09 開頭共 10 碼');
      var e = String(x.email || '').trim(); if (e && !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(e)) return fail('email 格式不對');
      var i = infoOf(p);
      i.zh = String(x.zh).trim(); i.region = x.region; i.phoneWork = digits(x.phoneWork);
      i.phoneMobile = m; i.mobilePublic = !!x.mobilePublic; i.email = e;
      return H.contactsList(d);
    },
    officeSave: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      if (s.role !== 'admin') return fail('只有管理員可以修改');
      var x = d.office || {}, o = CT_OFFICES.filter(function (y) { return y.region === x.region; })[0];
      if (!o) return fail('請選擇地區');
      if (!String(x.addr || '').trim()) return fail('請填寫地址');
      o.addr = String(x.addr).trim(); o.tel = String(x.tel || '').replace(/\D/g, ''); o.fax = String(x.fax || '').replace(/\D/g, '');
      return H.contactsList(d);
    },
    readers: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var kind = d.kind === 'rule' ? 'rule' : 'news', id = String(d.id || '');
      var others = DATA.staff.filter(function (p) { return p !== s; }).slice(0, kind === 'news' ? (FAKE_READ[id] || 0) : 0);
      var list = others.map(function (p, i) { var o = faceOf(p, i); o.en = p.en; return o; });
      if (READS[s.en + ':' + kind + ':' + id] && id !== 'n4') { var me = s.avatar === 'photo' ? { avatar: 'photo', photo: s.photo } : { avatar: s.avatar || '' }; me.en = s.en; list.push(me); }
      return list;
    },
    // 打卡提醒（測試：只存在這台電腦）
    remindGet: function (d) { var s = userFrom(d.token); if (!s) return authFail(); return remindOf(s); },
    remindSave: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var r = remindOf(s);
      ['inOn', 'outOn'].forEach(function (k) { r[k] = !!d[k]; });
      ['inTime', 'outTime'].forEach(function (k) { if (!/^\d\d:\d\d$/.test(d[k] || '')) throw new Error('時間格式不正確'); r[k] = d[k]; });
      if (d.wifiOn !== undefined) r.wifiOn = !!d.wifiOn;
      var all = BM.store('test.remind') || {}; all[s.en] = r; BM.store('test.remind', all);
      return r;
    },
    remindToken: function (d) { var s = userFrom(d.token); if (!s) return authFail(); var r = remindOf(s); r.devices = 1; return r; },
    // 入口網站：選單用預設分組（測試模式不讀正式的選單設定）
    portal: function (d) {
      var s = userFrom(d.token);
      if (!s) return authFail();
      var me = meView(s);
      var M = { events: ['醫學會', '🏥', true], repair: ['設備維修', '🔧', true], training: ['教育訓練', '🎓'], attendance: ['出勤管理', '⏰', true],
        apply: ['申請與通報', '📝', true], assets: ['辦公設備管理', '🖨️'], news: ['公告', '📢', true], rules: ['規章', '📘', true], contacts: ['通訊錄', '📇', true] };
      var groups = [['業務事項', ['events', 'repair', 'training']], ['行政事項', ['attendance', 'apply', 'assets']], ['公司資訊', ['news', 'rules', 'contacts']]];
      var canEv = me.pages.events || me.pages.records;
      var menu = groups.map(function (g) {
        return { name: g[0], items: g[1].filter(function (k) { return (k !== 'events' || canEv) && (k !== 'repair' || rpRole(s) !== 'office'); }).map(function (k) {
          return { key: k, name: M[k][0], icon: M[k][1], ready: !!M[k][2] };
        }) };
      });
      var t = today();
      var evs = me.pages.events ? eventsFor(s).filter(function (e) {
        return e.status !== 'cancelled' && e.dates.length && e.dates[e.dates.length - 1] >= t;
      }).slice(0, 4).map(function (e) { return { id: e.id, name: e.name, dates: e.dates, mine: e.mine.length > 0, peopleCount: e.peopleCount }; }) : null;
      var ah = attMock().home(d.token);
      var todos = [];
      var news = NEWS.filter(function (n) { return n.status === 'published'; }).slice(0, 3).map(function (n) {
        return { kind: 'news', id: n.id, title: n.title, date: n.publishedAt.slice(0, 10), pinned: n.pinned, unread: !READS[s.en + ':news:' + n.id] };
      });
      var review = ah.review.slice();
      CASES.forEach(function (c) {
        var r = caseRole(c, s), pi = r === 'party' && CaseCore.partyInfo(c, { id: s.en }, CASE_GM);
        // 受理人的案件放「待我審核」；被通知的人（簽收、核定）放「待辦事項」
        if (r === 'receiver' && ['submitted', 'accepted', 'appealed', 'received'].indexOf(c.status) >= 0) review.push({ kind: 'case', id: c.id, title: caseTitle(c), due: c.kind !== 'complaint' ? '' : c.status === 'accepted' ? CaseCore.decideDue(c) : c.status === 'submitted' ? new Date(Date.parse(c.createdAt.slice(0, 10)) + 14 * 86400000).toISOString().slice(0, 10) : '' });
        else if (pi && pi.pending) todos.push({ kind: 'case', id: c.id, title: pi.title + ' ' + pi.label, short: pi.label + ' ' + pi.title });
        else if (r === 'applicant' && c.kind === 'complaint' && CaseCore.applicantPending(c)) todos.push({ kind: 'case', id: c.id, title: caseTitle(c) + ' 待簽收', short: '待簽收 ' + caseTitle(c) });
      });
      todos = todos.concat(rpTodo(s), ah.todos);
      return { me: me, menu: menu, home: { events: evs, att: ah.att, pendingAtt: ah.pendingAtt, pending: ah.pendingAtt, todos: todos, review: review, mine: ah.mine, news: news }, notices: noticeOf(s) };
    },
    noticeList: function (d) { var s = userFrom(d.token); if (!s) return authFail(); return noticeOf(s); },
    noticeRead: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      NTS.forEach(function (n) { if (n.en === s.en && (d.all || n.id === d.id)) n.read = true; });
      noticeSave();
      return noticeOf(s);
    },
    // 歷年活動：用正式活動資料
    eventHistory: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var t = today();
      var done = DATA.events.filter(function (e) { return e.status === 'published' && e.dates.length && e.dates[e.dates.length - 1] < t; });
      var ys = Object.keys(done.reduce(function (o, e) { o[e.dates[0].slice(0, 4)] = 1; return o; }, {})).sort().reverse();
      var y = String(d.year || ys[0] || t.slice(0, 4));
      return { year: y, years: ys, list: done.filter(function (e) { return e.dates[0].slice(0, 4) === y; }).map(function (e) { return { name: e.name, dates: e.dates, host: e.host }; }) };
    },
    // 公告：測試的公告只存在這個分頁（不會推播）
    newsList: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      return NEWS.filter(function (n) { return n.status === 'published'; }).map(function (n) { var v = JSON.parse(JSON.stringify(n)); v.read = !!READS[s.en + ':news:' + n.id]; return v; });
    },
    newsRead: function (d) { var s = userFrom(d.token); if (!s) return authFail(); READS[s.en + ':' + (d.kind === 'rule' ? 'rule' : 'news') + ':' + d.id] = 1; saveCases(); return { ok: true }; },
    // 站內彈窗：每個測試帳號按「我已了解」前都會跳
    newsPopups: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      return NEWS.filter(function (n) { return n.status === 'published' && n.popup && n.popupUntil >= today() && !READS[s.en + ':ack:' + n.id]; })
        .map(function (n) { return { id: n.id, title: n.title, body: n.body, files: n.files, publishedAt: n.publishedAt }; });
    },
    newsAck: function (d) { var s = userFrom(d.token); if (!s) return authFail(); READS[s.en + ':ack:' + d.id] = 1; READS[s.en + ':news:' + d.id] = 1; saveCases(); return { ok: true }; },
    // 已結束活動的「修改紀錄」：和正式版一樣直接生效
    editRecord: function (d) {
      var s = userFrom(d.token); if (!s) return authFail();
      var ev = DATA.events.filter(function (e) { return e.id === d.eventId; })[0];
      if (!ev) return fail('活動不存在');
      if (!(ev.dates[ev.dates.length - 1] < today())) return fail('活動結束後才能修改紀錄');
      var want = {};
      (d.sessions || []).forEach(function (x) { if (ev.dates.indexOf(x.date) >= 0) want[x.date + '|' + x.session] = true; });
      ev.dates.forEach(function (dt) {
        ['AM', 'PM'].forEach(function (ss) {
          var had = ev.registrants.some(function (r) { return r.en === s.en && r.date === dt && r.session === ss; });
          var on = !!want[dt + '|' + ss];
          if (had === on) return;
          ev.registrants = ev.registrants.filter(function (r) { return !(r.en === s.en && r.date === dt && r.session === ss); });
          if (on) ev.registrants.push({ en: s.en, date: dt, session: ss });
          OPS.push({ en: s.en, ev: ev, date: dt, session: ss, on: on });
        });
      });
      return eventsFor(s);
    },
    newsFile: function () { return fail('測試模式沒有附件'); },
    // 規章：內容讀正式後端（管理員權限），只讀
    rulesList: function () { return BM.realApi('rulesList', { token: ADMIN }); },
    ruleDoc: function (d) { return BM.realApi('ruleDoc', { token: ADMIN, id: d.id }); },
    changePassword: function (d) {
      var s = userFrom(d.token);
      if (!s) return authFail();
      if (d.oldPassword !== PW) return fail('帳號或密碼錯誤（測試模式的目前密碼一律是 test）');
      var pw = String(d.newPassword || '');
      if (!/^[A-Za-z0-9!@#$%^&*._-]{6,20}$/.test(pw)) return fail('密碼需為 6–20 碼的英文或數字');
      return { token: 't:' + s.en, staff: meView(s) };
    },
    events: function (d) {
      var s = userFrom(d.token);
      if (!s) return authFail();
      if (!canSee(s, 'events')) return fail('你的帳號沒有這個頁面的權限');
      return eventsFor(s);
    },
    register: function (d) {
      var s = userFrom(d.token);
      if (!s) return authFail();
      if (!s.counted) return fail('你的帳號只需查看，不需要報名');
      var ev = DATA.events.filter(function (e) { return e.id === d.eventId; })[0];
      if (!ev || ev.status !== 'published') return fail('活動不存在或尚未開放');
      var t = today();
      var want = {};
      (d.sessions || []).forEach(function (x) { want[x.date + '|' + x.session] = true; });
      // 保留過去的場次，未來的場次依勾選重設
      ev.registrants = ev.registrants.filter(function (r) { return r.en !== s.en || r.date < t; });
      Object.keys(want).forEach(function (k) {
        var p = k.split('|');
        if (p[0] < t) return;
        if (ev.dates.indexOf(p[0]) >= 0) ev.registrants.push({ en: s.en, date: p[0], session: p[1] });
      });
      return eventsFor(s);
    },
    records: function (d) {
      var s = userFrom(d.token);
      if (!s) return authFail();
      if (!canSee(s, 'records')) return fail('你的帳號沒有這個頁面的權限');
      var y = String(d.year);
      var get = REC[y] || (REC[y] = BM.realApi('adminRecords', { token: ADMIN, year: y }));
      return get.then(function (snap) {
        var rec = JSON.parse(JSON.stringify(snap));
        applyOpsToRecords(rec);
        var all = s.role === 'manager';
        return { year: rec.year, updatedAt: rec.updatedAt, locked: rec.locked, all: all,
                 people: all ? rec.people : rec.people.filter(function (p) { return p.name === s.en; }) };
      });
    }
  };


  // ---------- 出勤（規則和正式版共用 att-core.js；資料只在這個分頁） ----------
  var AM = null;
  function attMock() {
    if (AM) return AM;
    var att = DATA.att || { people: [], cal: {} };
    // 管理員（HR）也要能登入測試，才能測審核流程
    att.people.forEach(function (p) {
      if (!staffByEn(p.en)) DATA.staff.push({ en: p.en, region: p.region, role: p.role, counted: false, mustChange: false });
    });
    AM = ATT_MOCK({
      persistKey: 'bellamed.test.attdb', // 測試資料留在這台電腦的瀏覽器，重新整理、換身分都還在
      people: function () { return att.people; },
      cal: function (y) { return att.cal[y] || { days: {}, overrides: [] }; },
      me: function (token) {
        var s = userFrom(token);
        return s ? att.people.filter(function (p) { return p.en.toLowerCase() === s.en.toLowerCase(); })[0] : null;
      },
      notify: function (toId, text, res) {
        var p = att.people.filter(function (x) { return x.id === toId; })[0];
        if (p && res) noticeAdd(p.en, res.text, 'attendance/apply/' + res.id);
        BM.toast('（測試通知給 ' + (p ? p.en : '') + '）' + text.split('\n')[0]);
      }
    });
    Object.keys(AM.handlers).forEach(function (k) { H[k] = AM.handlers[k]; });
    Object.keys(CASE_H).forEach(function (k) { H[k] = CASE_H[k]; });
    Object.keys(REPAIR_H).forEach(function (k) { H[k] = REPAIR_H[k]; });
    fillSwitcher();
    return AM;
  }

  // ---------- 測試列「切換身分」：不用登出登入，直接換成另一個人（例如業務送單 → HR → Andy → Eva 審核） ----------
  var ROLE_TAG = { admin: 'HR', manager: '主管', finance: '財務' };
  function fillSwitcher() {
    var sel = $('#testAs');
    if (!sel || sel.dataset.filled) return;
    sel.dataset.filled = '1';
    var cur = userFrom(BM.store('staffToken'));
    var list = DATA.staff.slice().sort(function (a, b) {
      var ra = ROLE_TAG[a.role] ? 0 : 1, rb = ROLE_TAG[b.role] ? 0 : 1;
      return ra - rb || a.en.localeCompare(b.en);
    });
    sel.innerHTML = '<option value="">（未登入）</option>' + list.map(function (s) {
      return '<option value="' + BM.esc(s.en) + '"' + (cur && cur.en === s.en ? ' selected' : '') + '>' + BM.esc(s.en) +
        (ROLE_TAG[s.role] ? '（' + ROLE_TAG[s.role] + '）' : '') + '</option>';
    }).join('');
    sel.onchange = function () {
      BM.clearCache();
      var s = sel.value && staffByEn(sel.value);
      if (s) { BM.store('staffToken', 't:' + s.en); BM.store('staff', meView(s)); }
      else { BM.store('staffToken', null); BM.store('staff', null); }
      location.reload();
    };
  }
  // 等網頁的程式都載入完（ATT_MOCK 在後面的檔案）再建立測試資料和「切換身分」選單
  document.addEventListener('DOMContentLoaded', function () {
    ready.then(function () { attMock(); }).catch(function () { });
  });

  BM.mock = function (action, d) {
    return ready.then(wait).then(function () {
      attMock();
      testFail(action);
      var fn = H[action];
      if (!fn) throw new Error('測試頁不支援這個動作');
      var r = fn(d);
      // 用登入畫面登入時，測試列的「切換身分」也跟著顯示目前的人
      if (action === 'login' && r && r.token && $('#testAs')) $('#testAs').value = String(r.token).replace(/^t:/, '');
      return r;
    });
  };
})();
