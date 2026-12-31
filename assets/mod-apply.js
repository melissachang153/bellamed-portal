/* 功能：申請與通報（申請：在職證明；通報：職場霸凌／性騷擾申訴、主管知悉通報單）。由 shell.js 掛到內容區。
 * 機密：案件只有申請人本人和受理人看得到（後端把關）；瀏覽器只暫存首頁清單（標題、申請人、狀態），案件內容不暫存；登出時清除（BM.clearCache）。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var A = { me: null, list: null };
  function token() { return BM.store('staffToken'); }
  function api(action, data, opts) {
    return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, opts).then(function (r) {
      // 動作後後端回傳最新的案件內容：先記在記憶體，重畫時直接用（不再等一次）
      if (r && r.id && r.role && /^case(Act|Sign|Get)$/.test(action)) BM.memCache(caseKey(r.id), r);
      return r;
    });
  }
  function caseKey(id) { return 'cv_' + id; } // 案件內容只放記憶體
  function alive() { return !!document.getElementById('modApply'); }
  function title(t) { var h = $('.page-head h2'); if (h) h.innerHTML = t; }
  function ymd(s) { return String(s || '').slice(0, 10).replace(/-/g, '/'); }
  var CHIP = { submitted: 'warn', accepted: 'warn', received: 'warn', appealed: 'warn', decided: '', rejected: 'gray', closed: 'gray' };
  function chipCls(c) { if (c.role === 'party') return c.pending ? 'warn' : 'gray'; return c.kind === 'cert' && c.status === 'closed' ? '' : (CHIP[c.status] || ''); }

  function mount(root, me, sub) {
    A.me = me;
    // 首頁分兩個子分頁：#/apply＝申請（在職證明）、#/apply/report＝通報（申訴、知悉通報、訪談等通知）
    A.tab = sub === 'report' ? 'report' : 'request';
    if (sub === 'report' || sub === 'request') sub = '';
    A.view = sub || 'home';
    root.innerHTML = '<div id="modApply">' + BM.skel() + '</div>';
    if (sub === 'cert') return renderCertForm();
    if (sub === 'complaint' || sub === 'notice') return renderForm(sub);
    if (sub === 'import-complaint' || sub === 'import-notice') return renderForm(sub.slice(7), true);
    if (sub) return renderCase(sub);
    renderHome();
  }

  // ======================= 首頁：申請／通報兩個子分頁，各有入口＋待我處理＋我的案件 =======================
  // 清單先顯示上次的（存在這台裝置，登出時清除），背景更新
  function listKey(me) { return 'case_' + String((me || A.me).name).toLowerCase(); }
  function tabOf(kind) { return kind === 'cert' ? 'request' : 'report'; }
  function homeOf(t) { return t === 'report' ? 'apply/report' : 'apply'; }
  // 頁首的返回連結：回到這張表單／案件所屬的子分頁
  function crumb(kind) { return '<a class="crumb" href="#/' + homeOf(tabOf(kind)) + '">申請與通報 ›</a>'; }
  function renderHome() {
    title('申請與通報');
    return BM.swr(listKey(), function () { return BM.api('caseList', { token: token() }); }, drawHome);
  }
  function drawHome(r) {
    A.list = r;
    if (!alive() || A.view !== 'home') return;
    var box = $('#modApply');
    var row = function (c) {
      return '<a href="#/apply/' + esc(c.id) + '" class="req-row"><div class="rh"><b>' + esc(c.title + (c.applicant ? '・' + c.applicant : '')) + '</b>' +
        '<span class="badge ' + chipCls(c) + '">' + esc(c.statusLabel) + '</span></div></a>';
    };
    var card = function (t, href, ico) {
      return '<a class="card case-link" href="' + href + '"><span class="cl-ic">' + BM.icon(ico) + '</span><b>' + t + '</b><span class="go">›</span></a>';
    };
    var rep = A.tab === 'report';
    var of = function (list, t) { return list.filter(function (c) { return tabOf(c.kind) === t; }); };
    // 書籤上的數字：待我處理裡還沒處理完的件數（已開立、不受理、已結案不算）
    var tab = function (t, name) {
      var n = of(r.todo, t).filter(function (c) { return c.role === 'party' ? c.pending : c.status !== 'closed' && c.status !== 'rejected'; }).length;
      return '<button type="button" data-aptab="' + t + '" class="' + (A.tab === t ? 'on' : '') + '">' + name + (n ? '<span class="hp-n">' + n + '</span>' : '') + '</button>';
    };
    var todo = of(r.todo, A.tab), mine = of(r.mine, A.tab);
    box.innerHTML = '<div class="ap-tabs"><div class="bk-bar"><div class="bk-tabs">' + tab('request', '申請') + tab('report', '通報') + '</div></div></div>' +
      '<div class="case-cards">' + (rep ? card('職場霸凌／性騷擾申訴', '#/apply/complaint', 'alert') + (r.canNotice ? card('職場霸凌知悉通報單', '#/apply/notice', 'news') : '') :
        card('在職證明', '#/apply/cert', 'apply')) + '</div>' +
      (todo.length ? '<div class="section-title">待我處理</div><div class="card" style="max-width:760px">' + todo.map(row).join('') + '</div>' : '') +
      '<div class="section-title">' + (rep ? '我的通報' : '我的申請') + '</div>' +
      (mine.length ? '<div class="card" style="max-width:760px">' + mine.map(row).join('') + '</div>' : '<div class="card empty" style="max-width:760px">—</div>');
    $$('[data-aptab]', box).forEach(function (b) { b.onclick = function () { BM.go(homeOf(b.dataset.aptab)); }; });
  }

  // ======================= 在職證明申請 =======================
  function renderCertForm() {
    title(crumb('cert') + '在職證明');
    var box = $('#modApply');
    var maxB = (Number(BM.today().slice(0, 4)) - 15) + BM.today().slice(4);
    box.innerHTML = '<div class="card" style="max-width:520px">' +
      '<label class="f" for="ceId">身分證字號</label><input class="input" id="ceId" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false">' +
      '<label class="f" for="ceBirth">出生日期</label><input class="input" type="date" id="ceBirth" min="1930-01-01" max="' + maxB + '">' +
      '<label class="f">職稱</label><div id="ceTitles" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px">' +
      ['業務專員', '行政人員', '其他'].map(function (t) {
        return '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" value="' + t + '">' + t + '</label>';
      }).join('') + '</div>' +
      '<input class="input" id="ceTitle" maxlength="30" aria-label="其他職稱" hidden>' +
      '<label class="f" for="ceHosp">使用醫院</label><input class="input" id="ceHosp" maxlength="60">' +
      '<label class="f" for="cePurpose">用途</label><input class="input" id="cePurpose" maxlength="200">' +
      '<label class="f" for="ceNeed">希望取得日期</label><input class="input" type="date" id="ceNeed" min="' + BM.today() + '">' +
      '<div class="btn-row"><button class="btn block" id="ceSend">送出</button></div></div>';
    // 職稱：核取方塊單選，選「其他」才出現自填欄
    var tBoxes = $$('#ceTitles input', box);
    tBoxes.forEach(function (cb) {
      cb.onchange = function () {
        if (cb.checked) tBoxes.forEach(function (o) { if (o !== cb) o.checked = false; });
        var other = cb.value === '其他' && cb.checked;
        $('#ceTitle', box).hidden = !other;
        if (other) $('#ceTitle', box).focus();
      };
    });
    var titleVal = function () {
      var on = tBoxes.filter(function (o) { return o.checked; })[0];
      return !on ? '' : on.value === '其他' ? $('#ceTitle', box).value.trim() : on.value;
    };
    $('#ceSend', box).onclick = async function () {
      var data = { idNo: $('#ceId', box).value.trim().toUpperCase(), birth: $('#ceBirth', box).value, title: titleVal(),
        hospital: $('#ceHosp', box).value.trim(), purpose: $('#cePurpose', box).value.trim(), needBy: $('#ceNeed', box).value };
      if (!idOk(data.idNo)) return BM.toast('身分證字號不正確', true);
      if (!data.birth || data.birth < '1930-01-01' || data.birth > maxB) return BM.toast('出生日期不正確', true);
      if (!data.title) return BM.toast('請填寫職稱', true);
      if (!data.hospital) return BM.toast('請填寫使用醫院', true);
      if (!data.purpose) return BM.toast('請填寫用途', true);
      A.list = await api('caseSubmit', { kind: 'cert', to: 'hr', data: data });
      BM.cache(listKey(), A.list);
      BM.toast('已送出');
      BM.go('apply');
    };
  }

  // 身分證字號／新式居留證號檢查碼（後端 certIdOk_ 同一套）
  function idOk(id) {
    if (!/^[A-Z][1289]\d{8}$/.test(id)) return false;
    var n = 'ABCDEFGHJKLMNPQRSTUVXYWZIO'.indexOf(id.charAt(0)) + 10, sum = Math.floor(n / 10) + (n % 10) * 9;
    for (var i = 1; i < 9; i++) sum += Number(id.charAt(i)) * (9 - i);
    return (sum + Number(id.charAt(9))) % 10 === 0;
  }

  // ======================= 表單 =======================
  function radios(name, opts, cur) {
    return '<div class="opts">' + opts.map(function (o) {
      return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === cur ? ' checked' : '') + '>' + esc(o[1]) + '</label>';
    }).join('') + '</div>';
  }
  function checks(name, opts) {
    return '<div class="opts">' + opts.map(function (o) {
      return '<label><input type="checkbox" name="' + name + '" value="' + o[0] + '">' + esc(o[1]) + '</label>';
    }).join('') + '</div>';
  }
  function inp(id, ph) { return '<input class="input" id="' + id + '" maxlength="200"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>'; }
  function tr(k, v, small) { return '<tr><td class="k">' + k + (small ? '<small>' + small + '</small>' : '') + '</td><td colspan="3">' + v + '</td></tr>'; }
  function tr2(k1, v1, k2, v2) { return '<tr><td class="k">' + k1 + '</td><td>' + v1 + '</td><td class="k">' + k2 + '</td><td>' + v2 + '</td></tr>'; }
  var FREQ = [['single', '單一事件（情節重大）'], ['frequent', '近期頻繁發生'], ['long', '長期持續累積']];
  var PRIVACY = '本公司蒐集本表個人資料，僅供處理本申訴（職場霸凌或性騷擾）、調查、依法登錄或通知主管機關及依法保存紀錄（3 年）之用，利用對象限於處理本案之人員及主管機關。您得依個人資料保護法第 3 條行使查詢、閱覽、更正等權利；如未提供必要資料，本公司可能無法受理您的申訴。';

  // imp：HR 紙本匯入（選申訴人／通報人、紙本收件日、附掃描檔；簽名在紙本上）
  function renderForm(kind, imp) {
    var notice = kind === 'notice';
    title(crumb(kind) + (imp ? '紙本匯入・' : '') + (notice ? '職場霸凌知悉通報單' : imp ? '申訴表' : '職場霸凌／性騷擾申訴'));
    if (!A.list || (imp && !A.list.staff)) return api('caseList').then(function (r) { A.list = r; if (alive()) renderForm(kind, imp); });
    var gm = (A.list && A.list.gm) || 'Andy';
    var files = [], paper = [], sig = '';
    var SIGROW = imp ? tr('紙本掃描檔', '<div class="att-files" id="fPaper"></div><div style="margin-top:6px"><button type="button" class="btn small" id="fOcr" hidden>自動填入</button> <span class="small muted" id="fOcrNote">上傳 PDF 或照片後，可按「自動填入」讀出內容，請再逐欄核對</span></div>') :
      tr(notice ? '通報人簽名' : '申訴人簽名', '<div id="fSig" role="button" tabindex="0" style="cursor:pointer;min-height:44px;display:flex;align-items:center"><span id="fSigPh" style="color:#9a9a9a">點選簽名</span><img id="fSigImg" alt="簽名" hidden style="height:44px"></div>');
    var to = radios('fTo', [['hr', 'HR Melissa'], ['gm', '總經理 ' + gm + '（' + (notice ? '涉及 HR 時' : '被申訴人為 HR 時') + '）']], 'hr');
    var who = '<select class="input" id="fWho"><option value="">請選擇</option>' + ((A.list && A.list.staff) || []).map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.en) + '</option>'; }).join('') + '</select>';
    var known = '<input class="input" type="date" id="fKnown" max="' + BM.today() + '" value="' + (imp ? '' : BM.today()) + '">';
    // 單號範例（固定寫 01，不是真的下一號）：BL 職場霸凌、SH 性騷擾、KN 知悉通報
    var noEx = function (p) { return '例：' + p + '-' + BM.today().slice(0, 4) + '-01（空白會自動編號）'; };
    var html = (imp ? SIGROW + tr('單號', '<input class="input" id="fNo" maxlength="30" autocomplete="off" placeholder="' + noEx(notice ? 'KN' : 'BL') + '">') + tr2(notice ? '通報人' : '申訴人', who, '紙本收件日', '<input class="input" type="date" id="fRecv" max="' + BM.today() + '">') +
      (notice ? '' : tr('申訴方式', radios('fMethod', [['paper', '書面'], ['email', 'Email'], ['phone', '電話'], ['oral', '口頭']], 'paper'))) : '') + (notice ?
      (imp ? tr('知悉日期', known) : tr2('通報人', esc(A.me.name), '知悉日期', known)) +
      tr('知悉方式', radios('fHow', [['self', '當事人主動反映'], ['noticed', '自行察覺'], ['told', '他人告知']], 'self') + '<div id="fTellerW" hidden style="margin-top:6px">' + inp('fTeller', '告知人') + '</div>') +
      tr2('疑似被霸凌者', inp('fVictim'), '疑似行為人', inp('fActor')) +
      tr('發生頻率', radios('fFreq', FREQ, '')) +
      tr('已知證據', checks('fEv', [['email', 'Email'], ['chat', '通訊軟體對話'], ['meeting', '會議紀錄'], ['record', '錄音'], ['witness', '目擊者'], ['other', '其他']]), '可複選') +
      tr('事件概述', '<textarea class="input" id="fStory" maxlength="5000" placeholder="時間、地點、經過、目擊者"></textarea>') +
      tr('當事人意願', radios('fWill', [['complain', '願意提出申訴'], ['mediate', '希望協調'], ['adjust', '僅希望調整工作安排'], ['none', '暫無意願'], ['notasked', '尚未詢問'], ['other', '其他']], '') +
        '<div id="fWillW" hidden style="margin-top:6px">' + inp('fWillOther', '其他意願') + '</div>') +
      tr('已採取的暫時措施', checks('fMeas', [['none', '無'], ['seat', '調整座位'], ['schedule', '調整班表／匯報對象'], ['resource', '告知外部資源'], ['other', '其他']]) + '<div style="margin-top:6px">' + inp('fMeasOther', '其他措施') + '</div>', '可複選') +
      tr('是否需迴避', radios('fAvoid', [['no', '否'], ['yes', '是']], 'no') + '<div style="margin-top:6px">' + inp('fAvoidNote', '原因') + '</div>') +
      tr('附件', '<div class="att-files" id="fFiles"></div>') +
      tr('送交', to) + (imp ? '' : SIGROW)
      :
      tr('申訴類型', radios('fType', [['bully', '職場霸凌'], ['harass', '職場性騷擾'], ['unsure', '不確定（由 HR 協助判斷）']], '')) +
      (imp ? tr('聯絡電話', '<input class="input" id="fPhone" maxlength="30" inputmode="tel">') : tr2('申訴人', esc(A.me.name), '聯絡電話', '<input class="input" id="fPhone" maxlength="30" inputmode="tel">')) +
      tr2('被申訴人姓名', inp('fAccused'), '身分', radios('fRole', [['company', '本公司'], ['client', '客戶'], ['vendor', '廠商'], ['other', '其他']], 'company')) +
      tr2('發生期間', inp('fPeriod'), '發生地點', inp('fPlace')) +
      tr('發生頻率', radios('fFreq', FREQ, '')) +
      tr('行為樣態', checks('fPat', [['isolate', '排擠孤立'], ['obstruct', '阻礙工作'], ['power', '權力欺壓'], ['rumor', '散布謠言／揭露隱私'], ['other', '其他']]) + '<div style="margin-top:6px">' + inp('fPatOther', '其他') + '</div>', '職場霸凌適用，可複選') +
      tr('事件經過', '<textarea class="input" id="fStory" maxlength="5000" placeholder="依時間順序寫下人、事、時、地、物，以及對方具體的言語或行為"></textarea>') +
      tr('相關證據', checks('fEv', [['email', 'Email'], ['chat', '通訊軟體對話紀錄'], ['meeting', '會議紀錄'], ['record', '錄音'], ['photo', '照片／影片'], ['other', '其他']]) +
        '<div style="margin-top:6px">' + inp('fEvNote', '說明') + '</div><div class="att-files" id="fFiles" style="margin-top:6px"></div>', '可複選') +
      tr('證人', inp('fWitness', '姓名／部門')) +
      tr('是否曾溝通或反映', radios('fContact', [['no', '否'], ['yes', '是']], 'no') + '<div style="margin-top:6px">' + inp('fContactNote', '對象與結果') + '</div>') +
      tr('身心影響程度', radios('fImpact', [['1', '1 幾乎沒有影響'], ['2', '2 輕微'], ['3', '3 中度'], ['4', '4 明顯影響'], ['5', '5 嚴重影響，難以工作']], ''), '選填') +
      tr('是否就醫或諮商', radios('fMed', [['no', '否'], ['yes', '是']], ''), '選填') +
      tr('對工作的影響', inp('fWork'), '選填') +
      tr('希望公司採取的措施', checks('fWant', [['adjust', '調整座位／班表／匯報對象'], ['client', '調整拜訪客戶安排'], ['resource', '提供或轉介諮詢資源'], ['mediate', '進行協調（限職場霸凌，須雙方同意）'], ['investigate', '進行調查'], ['record', '暫時僅留存紀錄'], ['other', '其他']]) +
        '<div style="margin-top:6px">' + inp('fWantOther', '其他') + '</div>', '可複選') +
      tr('其他補充', '<textarea class="input" id="fOther" maxlength="1000" style="min-height:60px"></textarea>', '選填') +
      tr('送交', to) +
      (imp ? '' : tr('個人資料蒐集告知', '<div class="notice-txt">' + PRIVACY + '</div>')) +
      tr('醫療資料同意', '<div class="opts"><label><input type="checkbox" id="fMedOk">同意公司為處理本申訴，蒐集、處理及利用我提供的醫療相關資料（個人資料保護法第 6 條第 1 項第 6 款）</label></div>', '選填') +
      (imp ? '' : tr('確認', '<div class="opts"><label><input type="checkbox" id="fOk">我已閱讀上述告知，以上內容屬實</label></div>')) + (imp ? '' : SIGROW));
    var box = $('#modApply');
    var swap = A.list && A.list.canImport ? '<div style="display:flex;justify-content:flex-end;margin-bottom:8px"><a class="btn ghost small" href="#/apply/' + (imp ? '' : 'import-') + kind + '">' + (imp ? '線上填寫' : '紙本匯入') + '</a></div>' : '';
    box.innerHTML = '<div class="card" style="max-width:900px;padding:12px">' + swap + '<table class="frm"><tbody>' + html + '</tbody></table>' +
      '<div class="btn-row sub-row"><button class="btn" id="fSend">' + (imp ? '匯入' : notice ? '送出通報' : '送出申訴') + '</button></div></div>';
    var val = function (id) { var e = $('#' + id, box); return e ? e.value.trim() : ''; };
    var rv = function (n) { var e = $('input[name=' + n + ']:checked', box); return e ? e.value : ''; };
    var cv = function (n) { return $$('input[name=' + n + ']:checked', box).map(function (e) { return e.value; }); };
    if ($('#fNo', box)) $$('input[name=fType]', box).forEach(function (r) { r.addEventListener('change', function () { $('#fNo', box).placeholder = noEx(rv('fType') === 'harass' ? 'SH' : 'BL'); }); });
    if ($('#fTellerW', box)) $$('input[name=fHow]', box).forEach(function (r) { r.onchange = function () { $('#fTellerW', box).hidden = rv('fHow') !== 'told'; }; });
    if ($('#fWillW', box)) $$('input[name=fWill]', box).forEach(function (r) { r.onchange = function () { $('#fWillW', box).hidden = rv('fWill') !== 'other'; }; });
    // 附件、紙本掃描檔：上傳到不公開的雲端資料夾
    var drawFiles = function (wrap, arr) {
      var el = $(wrap, box);
      if (!el) return;
      el.innerHTML = arr.map(BM.fileChip).join('') +
        (arr.length < 10 ? '<label class="file-add">＋ 上傳檔案<input type="file" data-pick multiple hidden accept="' + UploadCore.accept('case') + '"></label>' : '');
      BM.bindChips(el, arr);
      $$('[data-rm]', el).forEach(function (x) { x.onclick = function () { arr.splice(+x.dataset.rm, 1); drawFiles(wrap, arr); }; });
      if ($('[data-pick]', el)) $('[data-pick]', el).onchange = async function () {
        var list = Array.prototype.slice.call(this.files, 0, 10 - arr.length);
        for (var i = 0; i < list.length; i++) { try { arr.push(BM.keepLocal(await upload(list[i]), list[i])); } catch (e) { } } // 原因已經跳出來；其他檔案照傳
        drawFiles(wrap, arr);
      };
      if (wrap === '#fPaper' && $('#fOcr', box)) $('#fOcr', box).hidden = !arr.length;
    };
    drawFiles('#fFiles', files); drawFiles('#fPaper', paper);
    // 自動填入：Claude 讀紙本掃描檔，把讀到的內容填進欄位（空白的不動），HR 逐欄核對後再匯入
    if ($('#fOcr', box)) $('#fOcr', box).onclick = async function () {
      var b = this; b.disabled = true; b.textContent = '讀取中…（約 30 秒）';
      try {
        var r = await api('caseOcr', { kind: kind, fileIds: paper.map(function (x) { return x.id; }) });
        var n = fillForm(r.data || {});
        BM.toast(n ? '已填入 ' + n + ' 個欄位，請逐欄核對紙本' : '沒有讀到可以填的內容', !n);
      } catch (e) { BM.toast(e.message || String(e), true); }
      b.disabled = false; b.textContent = '自動填入';
    };
    var IDS = { knownDate: 'fKnown', teller: 'fTeller', victim: 'fVictim', actor: 'fActor', story: 'fStory', willOther: 'fWillOther', measureOther: 'fMeasOther', avoidNote: 'fAvoidNote',
      phone: 'fPhone', accused: 'fAccused', period: 'fPeriod', place: 'fPlace', patternOther: 'fPatOther', evidenceNote: 'fEvNote', witness: 'fWitness', contactedNote: 'fContactNote',
      workImpact: 'fWork', wantOther: 'fWantOther', other: 'fOther', staffId: 'fWho' };
    var NAMES = { how: 'fHow', freq: 'fFreq', will: 'fWill', avoid: 'fAvoid', to: 'fTo', method: 'fMethod', type: 'fType', accusedRole: 'fRole', contacted: 'fContact', impact: 'fImpact', medical: 'fMed',
      evidence: 'fEv', measures: 'fMeas', patterns: 'fPat', wants: 'fWant' };
    var fillForm = function (d) {
      var n = 0;
      Object.keys(d).forEach(function (k) {
        var v = d[k];
        if (v === '' || v == null || (Array.isArray(v) && !v.length)) return;
        if (k === 'medConsent') { if (v && $('#fMedOk', box)) { $('#fMedOk', box).checked = true; n++; } return; }
        if (IDS[k]) {
          var e = $('#' + IDS[k], box); if (!e) return;
          if (e.tagName === 'SELECT' && !$('option[value="' + v + '"]', e)) return;
          e.value = v; n++; e.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        if (!NAMES[k]) return;
        var list = Array.isArray(v) ? v : [v], hit = 0;
        $$('input[name=' + NAMES[k] + ']', box).forEach(function (x) {
          var on = list.indexOf(x.value) >= 0;
          if (x.type === 'checkbox' || on) { x.checked = on; if (on) { hit = 1; x.dispatchEvent(new Event('change', { bubbles: true })); } }
        });
        n += hit;
      });
      return n;
    };
    if ($('#fSig', box)) $('#fSig', box).onclick = async function () {
      var png = await signImg(notice ? '知悉通報單・通報人簽名' : '表 1 申訴紀錄・申訴人簽名', A.me.name, A.me.name);
      if (!png) return;
      sig = png; $('#fSigImg', box).src = png; $('#fSigImg', box).hidden = false; $('#fSigPh', box).hidden = true;
    };
    if ($('#fSig', box)) $('#fSig', box).onkeydown = function (e) { if (e.key === 'Enter') this.onclick(); };
    $('#fSend', box).onclick = async function () {
      var data = notice ? {
        knownDate: val('fKnown'), how: rv('fHow'), teller: val('fTeller'), victim: val('fVictim'), actor: val('fActor'), freq: rv('fFreq'),
        evidence: cv('fEv'), story: val('fStory'), will: rv('fWill'), willOther: rv('fWill') === 'other' ? val('fWillOther') : '', measures: cv('fMeas'), measureOther: val('fMeasOther'),
        avoid: rv('fAvoid'), avoidNote: val('fAvoidNote'), files: files
      } : {
        type: rv('fType'), phone: val('fPhone'), accused: val('fAccused'), accusedRole: rv('fRole'), period: val('fPeriod'), place: val('fPlace'),
        freq: rv('fFreq'), patterns: cv('fPat'), patternOther: val('fPatOther'), story: val('fStory'), evidence: cv('fEv'), evidenceNote: val('fEvNote'),
        witness: val('fWitness'), contacted: rv('fContact'), contactedNote: val('fContactNote'), impact: rv('fImpact'), medical: rv('fMed'),
        workImpact: val('fWork'), wants: cv('fWant'), wantOther: val('fWantOther'), other: val('fOther'),
        medConsent: !!($('#fMedOk', box) && $('#fMedOk', box).checked), confirm: !!($('#fOk', box) && $('#fOk', box).checked), files: files
      };
      if (!notice && !data.type) return BM.toast('請選擇申訴類型', true);
      if (!notice && !data.accused) return BM.toast('請填寫被申訴人姓名', true);
      if (notice && !data.victim) return BM.toast('請填寫疑似被霸凌者', true);
      if (notice && data.will === 'other' && !data.willOther) return BM.toast('請填寫當事人的其他意願', true);
      if (!data.story) return BM.toast(notice ? '請填寫事件概述' : '請填寫事件經過', true);
      if (imp) {
        // 紙本掃描檔自動成為附件之一
        data.files = files.concat(paper.filter(function (x) { return !files.some(function (y) { return y.id === x.id; }); })).slice(0, 10);
        var p = { kind: kind, no: val('fNo'), staffId: val('fWho'), received: val('fRecv'), method: rv('fMethod'), to: rv('fTo'), data: data, paper: paper };
        if (!p.staffId) return BM.toast(notice ? '請選擇通報人' : '請選擇申訴人', true);
        if (!p.received) return BM.toast('請選擇紙本收件日', true);
        if (!paper.length) return BM.toast('請上傳紙本掃描檔', true);
        if (!await BM.ask('確認匯入？', { ok: '匯入' })) return;
        var r = await api('caseImport', p);
        BM.toast('已匯入');
        if (r.list) { A.list = r.list; BM.cache(listKey(), r.list); BM.toast('已匯入 ' + r.no + '（交給總經理）'); return BM.go('apply/report'); }
        return BM.go('apply/' + r.id);
      }
      if (!notice && !data.confirm) return BM.toast('請勾選「我已閱讀上述告知，以上內容屬實」', true);
      if (!sig) return BM.toast('請先簽名', true);
      if (!await BM.ask('確認提交？', { ok: '提交' })) return;
      A.list = await api('caseSubmit', { kind: kind, to: rv('fTo'), data: data, sig: sig });
      BM.cache(listKey(), A.list);
      BM.toast('已送出');
      BM.go('apply/report');
    };
  }
  // use：rec＝訪談的錄音／逐字稿（id＝案件）、scan＝紙本簽收、cert＝在職證明 PDF；沒給＝一般附件
  async function upload(file, use, id) {
    await BM.checkFile(file, { rec: 'caseRec', scan: 'caseScan', cert: 'cert' }[use] || 'case');
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { api('caseUpload', { use: use || '', id: id || '', name: file.name, mimeType: BM.mimeOf(file), base64: String(r.result).split(',')[1] }).then(resolve, reject); };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  // ======================= 案件內容 =======================
  var LBL = {
    type: { bully: '職場霸凌', harass: '職場性騷擾', unsure: '不確定' }, accusedRole: { company: '本公司', client: '客戶', vendor: '廠商', other: '其他' },
    freq: { single: '單一事件（情節重大）', frequent: '近期頻繁發生', long: '長期持續累積' },
    patterns: { isolate: '排擠孤立', obstruct: '阻礙工作', power: '權力欺壓', rumor: '散布謠言／揭露隱私', other: '其他' },
    evidence: { email: 'Email', chat: '通訊軟體對話紀錄', meeting: '會議紀錄', record: '錄音', photo: '照片／影片', witness: '目擊者', other: '其他' },
    wants: { adjust: '調整座位／班表／匯報對象', client: '調整拜訪客戶安排', resource: '提供或轉介諮詢資源', mediate: '進行協調', investigate: '進行調查', record: '暫時僅留存紀錄', other: '其他' },
    how: { self: '當事人主動反映', noticed: '自行察覺', told: '他人告知' },
    will: { complain: '願意提出申訴', mediate: '希望協調', adjust: '僅希望調整工作安排', none: '暫無意願', notasked: '尚未詢問' },
    measures: { none: '無', seat: '調整座位', schedule: '調整班表／匯報對象', resource: '告知外部資源', other: '其他' },
    yn: { yes: '是', no: '否' }
  };
  var ACT = { make: '開立', draft: '已備妥', fail: '自動製作失敗', issue: '上傳', submit: '送出', accept: '受理', reject: '不受理', memo: '紀錄', decide: '決定', appeal: '申復', appealDecide: '申復結果', receive: '收件', close: '結案',
    protect: '保護措施', reg1: '系統登錄受理', reg2: '系統登錄結果', medStart: '開始協調', medEnd: '協調結束', ivAdd: '安排訪談', ivDel: '刪除訪談', ivRec: '訪談紀錄', ivFin: '訪談紀錄送出', resched: '改約',
    report: '調查報告', reportSend: '送核定', approve: '核定', extend: '延長決定期限', disc: '懲戒／處理', care: '追蹤關懷', will: '當事人意願', rights: '告知權益', res: '提供資源',
    meet: '約談評估', withdraw: '撤回申訴', sign: '簽名', deliver: '送達紀錄', mail: '寄出 Email' };
  // 收件：知悉通報按「收件」（紙本匯入＝紙本收件日）；申訴的收件日＝送出日（紙本匯入＝紙本收件日）
  function recvOf(c) { return (c.history || []).filter(function (h) { return h.act === 'receive'; })[0] || null; }
  function many(arr, map) { return (arr || []).map(function (k) { return map[k] || k; }).join('、'); }
  function formView(c) {
    var d = c.data, rows = [];
    var add = function (k, v) { if (v) rows.push('<tr><td class="k">' + k + '</td><td>' + esc(v) + '</td></tr>'); };
    if (c.kind === 'cert') {
      add('身分證字號', d.idNo); add('出生日期', ymd(d.birth)); add('職稱', d.title);
      add('使用醫院', d.hospital); add('用途', d.purpose); add('希望取得日期', ymd(d.needBy));
    } else if (c.kind === 'notice') {
      var rc = recvOf(c);
      add('通報人', c.role === 'receiver' ? c.applicant : A.me.name); add('收件日期', rc ? ymd(rc.t) : ''); add('知悉日期', ymd(d.knownDate)); add('知悉方式', (LBL.how[d.how] || '') + (d.teller ? '（' + d.teller + '）' : ''));
      add('疑似被霸凌者', d.victim); add('疑似行為人', d.actor); add('發生頻率', LBL.freq[d.freq]); add('已知證據', many(d.evidence, LBL.evidence));
      add('事件概述', d.story); add('當事人意願', CaseCore.willText({}, d)); add('已採取的暫時措施', many(d.measures, LBL.measures) + (d.measureOther ? '：' + d.measureOther : ''));
      add('是否需迴避', (LBL.yn[d.avoid] || '') + (d.avoidNote ? '：' + d.avoidNote : ''));
    } else {
      add('申訴類型', LBL.type[d.type]); add('申訴人', c.role === 'receiver' ? c.applicant : A.me.name); add('收件日期', ymd(c.createdAt)); add('聯絡電話', d.phone);
      add('被申訴人', d.accused + (d.accusedRole ? '（' + LBL.accusedRole[d.accusedRole] + '）' : '')); add('發生期間', d.period); add('發生地點', d.place);
      add('發生頻率', LBL.freq[d.freq]); add('行為樣態', many(d.patterns, LBL.patterns) + (d.patternOther ? '：' + d.patternOther : ''));
      add('事件經過', d.story); add('相關證據', many(d.evidence, LBL.evidence) + (d.evidenceNote ? '：' + d.evidenceNote : '')); add('證人', d.witness);
      add('是否曾溝通或反映', (LBL.yn[d.contacted] || '') + (d.contactedNote ? '：' + d.contactedNote : ''));
      add('身心影響程度', d.impact); add('是否就醫或諮商', LBL.yn[d.medical]); add('對工作的影響', d.workImpact);
      add('希望公司採取的措施', many(d.wants, LBL.wants) + (d.wantOther ? '：' + d.wantOther : '')); add('其他補充', d.other);
      add('醫療資料同意', d.medConsent ? '同意' : ''); add('確認', d.confirm ? '已閱讀個人資料蒐集告知，內容屬實' : '');
    }
    return '<table class="frm"><tbody>' + rows.join('') + '</tbody></table>' +
      ((d.files || []).length ? '<div class="att-thumbs" style="margin-top:10px">' + d.files.map(function (f) {
        var img = /^image\//.test(f.mime);
        return '<button type="button" class="att-th ' + (img ? 'img' : 'pdf') + '" data-cf="' + esc(f.id) + '">' + (img ? '' : (/pdf/.test(f.mime) ? 'PDF' : '檔案')) + '<small>' + esc(f.name) + '</small></button>';
      }).join('') + '</div>' : '');
  }
  // ======================= 申訴／知悉通報：表 1–7 流程 =======================
  var CL = CaseCore.L;
  function TODAY() { return BM.today(); }
  function md(s) { return String(s || '').slice(5, 10).replace('-', '/'); }
  function roc(s) { var p = String(s || '').slice(0, 10).split('-'); return p.length < 3 ? '民國　　年　　月　　日' : '民國 ' + (p[0] - 1911) + ' 年 ' + (+p[1]) + ' 月 ' + (+p[2]) + ' 日'; }
  function whenTxt(w) { var p = String(w || '').split('T'); var wd = '日一二三四五六'[new Date(p[0] + 'T00:00:00').getDay()]; return ymd(p[0]) + '（' + wd + '）' + (p[1] || ''); }
  function nl(s) { return esc(s || '').replace(/\n/g, '<br>'); }
  function daysTo(d) { return Math.round((Date.parse(d) - Date.parse(TODAY())) / 86400000); }
  function chips(name, map, cur, multi) {
    return '<div class="opts">' + Object.keys(map).map(function (k) {
      var on = multi ? (cur || []).indexOf(k) >= 0 : cur === k;
      return '<label><input type="' + (multi ? 'checkbox' : 'radio') + '" name="' + name + '" value="' + k + '"' + (on ? ' checked' : '') + '>' + esc(map[k]) + '</label>';
    }).join('') + '</div>';
  }
  function rv(el, n) { var e = $('input[name=' + n + ']:checked', el); return e ? e.value : ''; }
  function cv(el, n) { return $$('input[name=' + n + ']:checked', el).map(function (e) { return e.value; }); }
  function val(el, id) { var e = $('#' + id, el); return e ? e.value.trim() : ''; }
  // 表單視窗：fields 是 HTML；onOk(el) 回傳要送出的資料（丟錯誤＝提示後留在視窗）
  function form(t, fields, okText, onOk, onOpen) {
    var m = BM.modal('<h2>' + esc(t) + '</h2><div class="cf-form">' + fields + '</div><div class="btn-row"><button class="btn block" data-ok>' + esc(okText || '確定') + '</button></div>', { wide: true });
    if (onOpen) onOpen(m.el);
    return new Promise(function (res) {
      $('[data-ok]', m.el).onclick = function () {
        try { var d = onOk(m.el); m.close(); res(d); } catch (e) { BM.toast(e.message, true); }
      };
    });
  }
  function fl(label, html) { return '<label class="f">' + label + '</label>' + html; }
  function ta(id, v, rows, ph) { return '<textarea class="input" id="' + id + '" rows="' + (rows || 3) + '" maxlength="3000"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>' + esc(v || '') + '</textarea>'; }
  function tx(id, v, ph) { return '<input class="input" id="' + id + '" maxlength="200" value="' + esc(v || '') + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>'; }

  // ---------- 送達（可複選）：公司系統、Email（收件人＋可編輯的信件內容）、掛號郵寄（單號）、親自交付 ----------
  // dl：目前的送達紀錄（新的就給預設勾選）；mail：{ to:[], subject, body } Email 預設內容
  // iv：訪談通知書（親自交付下面多「當面簽收／紙本簽收」）
  function dlFields(dl, mail, iv) {
    var T = TODAY(), e = dl.email || {}, sent = !!e.sent, how = (dl.hand || {}).how === 'paper' ? 'paper' : 'face';
    var date = function (k) { var x = dl[k] || {}; return '<span>寄送日期</span><input class="input" type="date" data-date="' + k + '" max="' + T + '" value="' + esc(x.date || (k === 'site' || k === 'email' ? T : '')) + '">'; };
    var rcp = function (v) { return '<div class="rcp"><input class="input" type="email" data-to maxlength="100" value="' + esc(v) + '"><button type="button" class="btn ghost small" data-rmto>✕</button></div>'; };
    var body = {
      site: date('site'),
      email: (sent ? '<span>收件人</span><div class="small">' + esc((e.to || []).join(', ')) + '（已寄出）</div>' :
        '<span>收件人</span><div data-tos>' + ((e.to || mail.to || []).length ? (e.to || mail.to) : ['']).map(rcp).join('') + '<button type="button" class="btn ghost small" data-addto>＋ 新增收件人</button></div>') +
        date('email') + (sent ? '' : '<span>主旨</span><input class="input" data-subj maxlength="150" value="' + esc(mail.subject || '') + '">' +
          '<span>內容</span><textarea class="input" data-body rows="6" maxlength="5000">' + esc(mail.body || '') + '</textarea>'),
      mail: '<span>郵局單號</span><input class="input" data-no maxlength="40" value="' + esc((dl.mail || {}).no || '') + '">' + date('mail'),
      hand: date('hand') + (iv ? '<span>簽收方式</span>' + chips('dlHow', { face: '當面簽收', paper: '紙本簽收' }, how) + '<div class="small muted">當面簽收：在通知書下方點簽名欄當場簽。紙本簽收：列印後請對方簽名，再按「匯入簽收」上傳掃描檔。</div>' : '')
    };
    return '<div class="dlw">' + Object.keys(CL.via).map(function (k) {
      return '<div class="via-b"><label class="via-h"><input type="checkbox" data-via="' + k + '"' + (dl[k] ? ' checked' : '') + (k === 'email' && sent ? ' disabled' : '') + '>' + esc(CL.via[k]) + '</label>' +
        '<div class="via-d" data-for="' + k + '"' + (dl[k] ? '' : ' hidden') + '>' + body[k] + '</div></div>';
    }).join('') + '</div>';
  }
  function dlBind(el) {
    var w = $('.dlw', el);
    if (!w) return;
    $$('[data-via]', w).forEach(function (x) { x.onchange = function () { $('[data-for="' + x.dataset.via + '"]', w).hidden = !x.checked; }; });
    var tos = $('[data-tos]', w);
    var bindRm = function () { $$('[data-rmto]', w).forEach(function (b) { b.onclick = function () { if ($$('[data-to]', w).length > 1) b.parentNode.remove(); else $('[data-to]', w).value = ''; }; }); };
    if (tos) $('[data-addto]', tos).onclick = function () {
      if ($$('[data-to]', w).length >= 5) return BM.toast('收件人最多 5 位', true);
      var d = document.createElement('div'); d.className = 'rcp';
      d.innerHTML = '<input class="input" type="email" data-to maxlength="100"><button type="button" class="btn ghost small" data-rmto>✕</button>';
      tos.insertBefore(d, this); bindRm(); $('input', d).focus();
    };
    bindRm();
  }
  // 讀回：{ dl, mail }（mail＝要寄的 Email；已寄過或沒勾就是 null）。格式錯誤丟錯誤，留在視窗
  function dlRead(el) {
    var w = $('.dlw', el), dl = {}, mail = null;
    $$('[data-via]', w).forEach(function (x) {
      var k = x.dataset.via;
      if (!x.checked) return;
      var dt = $('[data-date="' + k + '"]', w), y = { date: dt ? dt.value : '' };
      if (y.date && y.date > TODAY()) throw new Error('寄送日期不能是未來的日期');
      if (k === 'mail') y.no = $('[data-no]', w).value.trim();
      if (k === 'hand') { var hw = $('[name=dlHow]:checked', w); if (hw) y.how = hw.value; }
      if (k === 'email' && !x.disabled) {
        y.to = $$('[data-to]', w).map(function (i) { return i.value.trim(); }).filter(Boolean);
        if (!y.to.length) throw new Error('請填寫 Email 收件人');
        y.to.forEach(function (a) { if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(a)) throw new Error('Email 格式不對：' + a); });
        mail = { subject: $('[data-subj]', w).value.trim(), body: $('[data-body]', w).value.trim() };
        if (!mail.subject) throw new Error('請填寫 Email 主旨');
        if (!mail.body) throw new Error('請填寫 Email 內容');
      }
      dl[k] = y;
    });
    // 已寄出的 Email 不能取消
    var em = $('[data-via=email]', w);
    if (em && em.disabled) dl.email = { date: ($('[data-date=email]', w) || {}).value || '' };
    if (!Object.keys(dl).length) throw new Error($('[name=dlHow]', w) ? '請選擇送件方式' : '請選擇送達方式');
    return { dl: dl, mail: mail };
  }
  // Email 預設內容：doc＝'acc'／'dec'／'iv:<id>'
  function mailDef(c, doc, opt) {
    opt = opt || {};
    var zh = function (n) { return (c.zh && c.zh[n]) || n || ''; };
    var link = location.href.split('#')[0] + '#/apply/' + c.id;
    var nm = doc.indexOf('iv:') === 0 ? opt.name : zh(c.applicant) + (doc === 'dec' && opt.acc ? '、' + zh(opt.acc.en) : '');
    var what = doc === 'acc' ? (opt.ok === false ? '申訴不受理通知（表 2）' : '申訴受理通知（表 2）') : doc === 'dec' ? '申訴決定通知書（表 6）' : '調查訪談通知書（表 3）';
    return {
      to: doc.indexOf('iv:') === 0 ? (opt.email ? [opt.email] : []) : [c.applicantEmail, doc === 'dec' && opt.acc && opt.acc.email].filter(function (x, i, a) { return x && a.indexOf(x) === i; }),
      subject: '【機密】' + what.replace(/（.*）/, '') + '（' + c.no + '）',
      body: (nm ? nm + ' 您好：\n\n' : '您好：\n\n') + '附件是您的' + what + '，案件編號 ' + c.no + '，內容請保密。\n如需簽收，請登入公司系統「申請與通報」簽收：\n' + link
    };
  }
  // 寄 Email：用最新的案件資料產生通知書 → 後端轉成 PDF 附在信裡
  var PDF_CSS = 'body{font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif;font-size:13px;color:#111;line-height:1.7}h3{text-align:center;font-size:18px;margin:0 0 12px}' +
    'table.mt{width:100%;border-collapse:collapse;margin:10px 0}table.mt td,table.mt th{border:1px solid #888;padding:6px 8px;vertical-align:top}table.mt td:first-child{background:#f2f6f8;font-weight:700;width:120px}' +
    'table.mt.two td:first-child{background:none;font-weight:400;width:auto}tr.tall td{height:120px}.fine{font-size:12px;color:#444}.right{text-align:right}.pre{white-space:pre-wrap}img.sig{max-height:50px}';
  async function mailIt(c2, doc, mail) {
    var d = (c2.docs || []).filter(function (x) {
      return doc === 'acc' ? x.type === 't2' : doc === 'dec' ? x.type === 't6' && x.slot === 'dec.rcpt' : x.type === 't3' && 'iv:' + x.iv.id === doc;
    })[0];
    if (!d) throw new Error('找不到這份通知');
    var html = '<html><head><meta charset="utf-8"><style>' + PDF_CSS + '</style></head><body>' + docHtml(c2, d, {}) + '</body></html>';
    return api('caseMail', { id: c2.id, doc: doc, subject: mail.subject, body: mail.body, html: html, fileName: DOCNAME[d.type].replace(/（.*）/, '') + '_' + c2.no });
  }

  // ---------- 手簽板：全螢幕畫布（手機會試著轉橫向） ----------
  // stamp：本人簽時傳入 BM.digitalStamp，手簽板下方多一個「數位簽章」按鈕（要輸入四位數密碼）；別人簽時不傳，沒有按鈕
  function sigPad(t, sub, stamp) {
    return new Promise(function (resolve) {
      var w = document.createElement('div');
      w.className = 'sig-wrap';
      w.innerHTML = '<div class="sig-top"><b>' + esc(t) + '</b><span>' + esc(sub || '') + '</span></div><div class="sig-area"><canvas></canvas><div class="sig-hint">請簽正楷繁體中文</div></div>' +
        '<div class="sig-btns">' + (stamp ? BM.ibtn('stamp', 'data-dg') : '') + BM.ibtn('erase', 'data-c', 'sig-er') + BM.ibtn('close', 'data-x') + BM.ibtn('ok', 'data-ok') + '</div>';
      document.body.appendChild(w);
      document.body.classList.add('noscroll');
      try {
        if (w.requestFullscreen && matchMedia('(pointer:coarse)').matches) w.requestFullscreen().then(function () {
          try { screen.orientation.lock('landscape').catch(function () { }); } catch (e) { }
        }).catch(function () { });
      } catch (e) { }
      var cv = $('canvas', w), g, drew = false, last = null;
      var size = function () {
        var r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1, old = drew ? cv.toDataURL() : null;
        cv.width = r.width * k; cv.height = r.height * k;
        g = cv.getContext('2d'); g.scale(k, k); g.lineWidth = 3.4; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#111';
        if (old) { var im = new Image(); im.onload = function () { g.drawImage(im, 0, 0, r.width, r.height); }; im.src = old; }
      };
      // 轉橫向／進全螢幕後版面要等一下才定，晚一點再量一次
      var later = function () { setTimeout(size, 300); };
      size(); setTimeout(size, 60);
      window.addEventListener('resize', size); window.addEventListener('orientationchange', later); document.addEventListener('fullscreenchange', later);
      var pt = function (e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      cv.onpointerdown = function (e) { e.preventDefault(); if (!g) size(); try { cv.setPointerCapture(e.pointerId); } catch (x) { } last = pt(e); g.beginPath(); g.arc(last.x, last.y, 1.2, 0, 7); g.fill(); drew = true; };
      cv.onpointermove = function (e) { if (!last) return; var p = pt(e); g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(p.x, p.y); g.stroke(); last = p; };
      cv.onpointerup = cv.onpointercancel = function () { last = null; };
      var done = function (v) {
        window.removeEventListener('resize', size); window.removeEventListener('orientationchange', later); document.removeEventListener('fullscreenchange', later);
        try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { }
        w.remove(); if (!document.querySelector('.modal-wrap')) document.body.classList.remove('noscroll');
        resolve(v);
      };
      var useStamp = false, stampUrl = '', asking = false;
      var pre = stamp ? stamp.state() : null; // 先問有沒有建立，按下時就不用等
      if (pre) pre.catch(function () { });
      // 底字「請簽正楷繁體中文」：動筆或蓋上數位簽章就消失，清除後再出現；不會存進簽名圖
      var hint = function (on) { $('.sig-hint', w).hidden = !on; };
      $('[data-c]', w).onclick = function () { g.clearRect(0, 0, cv.width, cv.height); drew = false; useStamp = false; hint(true); };
      $('[data-x]', w).onclick = function () { done(null); };
      // 手簽板裡的提示（手機全螢幕時一般提示看不到）
      var say = function (msg) {
        var old = $('.sig-msg', w); if (old) old.remove();
        var d = document.createElement('div'); d.className = 'sig-msg'; d.textContent = msg; w.appendChild(d);
        setTimeout(function () { d.remove(); }, 2200);
      };
      // 數位簽章：直接顯示在手簽板上，按「完成」就簽上；要改手寫得先按「清除」（避免誤觸把簽章蓋掉）
      var down = cv.onpointerdown;
      cv.onpointerdown = function (e) { if (useStamp) { e.preventDefault(); return; } hint(false); down(e); };
      if (stamp) $('[data-dg]', w).onclick = async function () {
        if (useStamp || asking) return; // 已經蓋上了
        asking = true;
        var st;
        try { st = await (pre || stamp.state()); } catch (e) { say(e.message); return; } finally { asking = false; pre = null; }
        if (!w.isConnected) return;
        if (!st.has) return say('請先建立數位簽章（我的 → 設定 → 數位簽章）');
        if ($('.sgp-ov', w)) return;
        var ov = document.createElement('div');
        ov.className = 'sgp-ov';
        ov.innerHTML = '<div class="sgp-box"><button type="button" class="sgp-x" aria-label="關閉">×</button><div></div></div>';
        w.appendChild(ov);
        $('.sgp-x', ov).onclick = function () { ov.remove(); };
        stamp.open($('.sgp-box', ov).lastChild, st, function (url) {
          if (!ov.isConnected) return; // 輸入後按了關閉
          ov.remove(); put(url);
        });
      };
      var put = function (url) {
        stampUrl = url;
        var im = new Image();
        im.onload = function () {
          var r = cv.getBoundingClientRect(), k = Math.min(r.width * 0.7 / im.width, r.height * 0.6 / im.height, 2 / stamp.scale);
          var iw = im.width * k, ih = im.height * k;
          g.clearRect(0, 0, cv.width, cv.height);
          g.drawImage(im, (r.width - iw) / 2, (r.height - ih) / 2, iw, ih);
          drew = true; useStamp = true; hint(false);
        };
        im.src = url;
      };
      $('[data-ok]', w).onclick = function () {
        if (useStamp) return done(stampUrl);
        if (!drew) return say('請先簽名');
        // 只留有筆跡的範圍（放進表格才不會太小），再縮到最寬 900px，檔案小一點
        var W = cv.width, H = cv.height, px = cv.getContext('2d').getImageData(0, 0, W, H).data, x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (var y = 0; y < H; y += 2) for (var x = 0; x < W; x += 2) if (px[(y * W + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < 0) return BM.toast('請先簽名', true);
        var pad = Math.round(12 * (window.devicePixelRatio || 1));
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad);
        var k = Math.min(1, 900 / (x1 - x0)), o = document.createElement('canvas');
        o.width = Math.max(1, Math.round((x1 - x0) * k)); o.height = Math.max(1, Math.round((y1 - y0) * k));
        o.getContext('2d').drawImage(cv, x0, y0, x1 - x0, y1 - y0, 0, 0, o.width, o.height);
        done(o.toDataURL('image/png'));
      };
    });
  }
  // 本人簽自己的欄位：手簽板下方多「數位簽章」按鈕（還沒建立的話按下會提示）；在 HR 手機上請別人簽：沒有按鈕，只能對方親手簽
  async function signImg(t, who, sub) {
    return sigPad(t, sub, who && A.me && who === A.me.name && BM.digitalStamp || null);
  }
  BM.sigPad = sigPad;
  function slotName(slot, kind) {
    var m = /^iv\.\w+\.(rcpt|a|r)$/.exec(slot);
    if (m) return m[1] === 'rcpt' ? '表 3 訪談通知・簽收' : m[1] === 'a' ? '表 4 訪談紀錄・受訪者簽名' : '表 4 訪談紀錄・訪談人簽名';
    return {
      'rec.a': kind === 'notice' ? '知悉通報單・通報人簽名' : '表 1 申訴紀錄・申訴人簽名', 'rec.r': '表 1 申訴紀錄・紀錄人簽名', 'acc.rcpt': '表 2 通知書・簽收',
      'rp.i': '表 5 調查報告・調查人簽名', 'rp.k': '表 5 調查報告・核定人簽名', 'dec.rcpt': '表 6 決定通知・簽收', 'dec.rcpt2': '表 6 決定通知・被申訴人簽收'
    }[slot] || '簽名';
  }
  function ivById(c, id) {
    var f = (c.data && c.data.flow) || {};
    return (f.ivs || []).filter(function (v) { return v.id === id; })[0] || (c.docs || []).map(function (d) { return d.iv; }).filter(function (v) { return v && v.id === id; })[0];
  }
  async function doSign(c, slot, who) {
    var png = await signImg(slotName(slot, c.kind), who, (c.zh && c.zh[who]) || who || '');
    if (!png) return null;
    var r = await api('caseSign', { id: c.id, slot: slot, png: png });
    BM.toast('已簽名');
    return r;
  }

  // ---------- 文件（表 1–6）：畫面上看、列印 ----------
  (function () {
    if (document.getElementById('caseDocCss')) return;
    var st = document.createElement('style'); st.id = 'caseDocCss';
    // 文件版面沿用手冊表格（style.css 的 .manual table.mt）；這裡只補簽名圖與換行
    st.textContent = '.manual.doc{max-width:none;color:#111}.manual.doc h3{margin-top:0}.doc .pre{white-space:pre-wrap}' +
      '.say{font-size:18px;line-height:1.9}.say h3{color:var(--brand);font-size:20px;margin:0 30px 4px 0}.say h4{font-size:17px;margin:14px 0 4px;color:#1f4e79}.say ol,.say ul{padding-left:24px;margin:4px 0}.say li{margin:6px 0}.say .cue{font-size:13px;color:var(--muted);margin:0 0 8px}' +
      '.say-res label{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:10px;margin:6px 0}.say-res input{margin-top:9px;transform:scale(1.3)}.say-res small{font-size:14px;color:var(--muted)}' +
      '.doc .sig{max-height:60px;max-width:100%;width:auto;height:auto;display:block}.doc .sig-inline .sig{display:inline-block;vertical-align:middle;max-height:44px}' +
      '.sig-wrap{position:fixed;inset:0;z-index:9999;background:#fff;display:flex;flex-direction:column;padding:10px 10px calc(10px + env(safe-area-inset-bottom))}' +
      '.sig-top{display:flex;justify-content:space-between;color:var(--brand);font-size:14px;padding:4px 2px}.sig-top span{color:var(--muted)}' +
      '.sig-area{flex:1 1 0;min-height:0;position:relative}.sig-wrap canvas{position:absolute;inset:0;width:100%;height:100%;border:1px dashed var(--line);border-radius:10px;touch-action:none;background:#fff}.sig-btns{flex:none}.sig-btns{display:flex;gap:8px;justify-content:flex-end;padding-top:8px}.sig-btns .sig-er{margin-right:auto}.sig-btns .btn.ibtn{width:54px;min-height:44px}' +
      '.sig-hint{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#c3c9c7;font-size:22px;letter-spacing:4px;pointer-events:none;user-select:none}.sig-hint[hidden]{display:none}' +
      '.sig-msg{position:absolute;left:50%;bottom:70px;transform:translateX(-50%);background:rgba(30,30,30,.88);color:#fff;border-radius:10px;padding:9px 14px;font-size:14px;max-width:90%;text-align:center;pointer-events:none}' +
      '.flow-t{width:100%;border-collapse:collapse;margin-top:8px}.flow-t td,.flow-t th{border-bottom:1px solid var(--line);padding:7px 6px;text-align:left;font-size:13px;vertical-align:middle}' +
      '.flow-t th{color:var(--muted);font-weight:400;font-size:12px}.flow-t .sub td{background:#fafcfb;font-size:12px}.flow-t tr.opt>td:nth-child(-n+3){color:#9aa4a0}.flow-t .btn{padding:4px 10px;font-size:12px;margin:1px;min-height:0}' +
      '.flow-t .tag{font-size:11px;background:var(--brand-2);color:var(--brand);border-radius:5px;padding:1px 6px;margin-left:4px;white-space:nowrap}.fd-ok{color:var(--brand);font-weight:600}.fd-due{color:var(--warn);font-weight:600}.fd-late{color:var(--bad);font-weight:600}' +
      '.dlw .via-b{border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:6px 0}.dlw .via-h{display:flex;gap:8px;align-items:center;font-weight:600}' +
      '.dlw .via-d{display:grid;grid-template-columns:64px 1fr;gap:6px 8px;align-items:center;margin:8px 0 2px 4px;font-size:13px}.dlw .via-d[hidden]{display:none}.dlw .via-d>span{color:var(--muted)}.dlw .rcp{display:flex;gap:6px;align-items:center;margin-bottom:6px}.dlw .rcp .input{flex:1}' +
      '.doc-list .req-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.doc-list .req-row b{flex:1}.cf-form .opts{display:flex;flex-wrap:wrap;gap:4px 14px}.cf-form .opts label{display:inline-flex;gap:6px;align-items:center}' +
      '@media print{body.print-doc>*:not(.modal-wrap){display:none!important}body.print-doc .modal-wrap{position:static;background:none;display:block;padding:0}body.print-doc .modal{box-shadow:none;max-width:none;width:auto;max-height:none;overflow:visible;padding:0}body.print-doc .modal-x,body.print-doc .no-print{display:none!important}body.print-doc .manual table.mt td,body.print-doc .manual table.mt th{-webkit-print-color-adjust:exact;print-color-adjust:exact}body.print-doc .manual table.mt tr{break-inside:avoid}}';
    document.head.appendChild(st);
  })();
  // ---------- 表 1–6 列印版：版面、欄位、勾選項目與「規章與 SOP」手冊裡的表格相同 ----------
  function sigImg(S, slot) { return S && S[slot] ? '<img class="sig" src="' + S[slot] + '" alt="簽名">' : ''; }
  function ck(on, t) { return (on ? '■ ' : '□ ') + t; }
  function cks(list, cur, multi) { return list.map(function (x) { var on = multi ? (cur || []).indexOf(x[0]) >= 0 : cur === x[0]; return ck(on, x[1]); }).join('　'); }
  var BLANK = '民國＿＿＿年＿＿＿月＿＿＿日';
  function rocB(s) { return s ? roc(s) : BLANK; }
  // 送達紀錄（可複選）：寄送日期印最早的那天；收受人簽收後補上簽名和簽收日期
  function deliver(d, S, slot, lab) {
    var dl = d.dl || CaseCore.dlOf(d), ks = Object.keys(CL.via), t = S && S['_t_' + slot];
    var dates = ks.filter(function (k) { return dl[k] && dl[k].date; }).map(function (k) { return dl[k].date; }).sort();
    return '<p class="fine">' + (lab || '送達紀錄') + '：' + ks.map(function (k) { return ck(!!dl[k], CL.via[k] + (k === 'hand' && dl.hand && lab ? '（' + (dl.hand.how === 'paper' ? '紙本簽收' : '當面簽收') + '）' : '')); }).join('　') +
      '<br>寄送日期：' + (dates[0] ? roc(dates[0]) : BLANK) + (dl.mail && dl.mail.no ? '　郵局單號：' + esc(dl.mail.no) : '') +
      '<br>收受人簽名：<span data-slot="' + slot + '">' + (sigImg(S, slot) ? '<span class="sig-inline">' + sigImg(S, slot) + '</span>　' + roc(t) : '＿＿＿＿＿＿') + '</span></p>';
  }
  // c：案件；d：文件；S：簽名圖 { 位置: dataUrl, _t_位置: 簽名時間 }
  function docHtml(c, d, S) {
    var no = c.no, org = c.org || '', contact = c.contact || '';
    // 正式文件上的姓名用中文（後端只給這份文件裡出現的人）
    var Z = c.zh || {}, zh = function (n) { n = String(n || '').trim(); return Z[n] || n; };
    var who = zh(c.role === 'receiver' ? c.applicant : (A.me && A.me.name) || '');
    var tail = '<p class="right">' + esc(org) + '　敬啟<br>' + rocB(d.t) + '</p>';
    var head = function (t) { return '<h3>' + t + '</h3>'; };
    var wrap = function (h) { return '<div class="manual doc">' + h + '</div>'; };
    var tr = function (k, v, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + k + '</td><td colspan="3">' + v + '</td></tr>'; };
    if (d.type === 't1') {
      var x = c.data || {}, f = x.flow || {};
      if (c.kind === 'notice') {
        return wrap(head('附件二　職場霸凌知悉通報單') + '<p class="fine">案件編號：' + esc(no) + '｜本表內容依法保密，請勿影印、轉傳。</p><table class="mt form">' +
          '<tr><td>通報人</td><td>' + esc(who) + '</td><td>部門／職稱</td><td></td></tr>' +
          '<tr><td>通報日期</td><td>' + roc(c.createdAt) + '</td><td>知悉日期</td><td>' + rocB(x.knownDate) + '</td></tr>' +
          tr('知悉方式', cks([['self', '當事人主動反映'], ['noticed', '自行察覺']], x.how) + '　' + ck(x.how === 'told', '他人告知（告知人：' + esc(x.teller || '　　　　') + '）')) +
          '<tr><td>疑似被霸凌者</td><td>' + esc(zh(x.victim)) + '</td><td>部門／職稱</td><td></td></tr>' +
          '<tr><td>疑似行為人</td><td>' + esc(zh(x.actor)) + '</td><td>部門／職稱</td><td></td></tr>' +
          tr('發生頻率', cks([['single', '單一事件（情節重大）'], ['frequent', '近期頻繁發生'], ['long', '長期持續累積']], x.freq)) +
          tr('已知證據', cks([['email', 'Email'], ['chat', '通訊軟體對話'], ['meeting', '會議紀錄'], ['record', '錄音'], ['witness', '目擊者'], ['other', '其他：']], x.evidence, true)) +
          tr('事件概述<small>時間、地點、經過、目擊者；不足請另附頁</small>', '<div class="pre">' + esc(x.story) + '</div>', 'tall') +
          tr('當事人意願', cks([['complain', '願意提出申訴'], ['mediate', '希望協調'], ['adjust', '僅希望調整工作安排'], ['none', '暫無意願'], ['notasked', '尚未詢問'],
            ['other', '其他' + ((f.will || x.will) === 'other' ? '：' + esc(f.will ? f.willOther : x.willOther) : '')]], f.will || x.will)) +
          tr('已採取的暫時措施', cks([['none', '無'], ['seat', '調整座位'], ['schedule', '調整班表／匯報對象'], ['resource', '告知外部資源'], ['other', '其他：' + esc(x.measureOther || '')]], x.measures, true)) +
          tr('是否需迴避', ck(x.avoid !== 'yes', '否') + '　' + ck(x.avoid === 'yes', '是，原因：' + esc(x.avoidNote || ''))) +
          tr('通報人簽名', '<div data-slot="rec.a">' + (sigImg(S, 'rec.a') || (f.paper ? '（見紙本）' : '')) + '</div>') +
          tr('HR 收件欄', '收件日期：' + (recvOf(c) ? roc(recvOf(c).t) : '　　年　　月　　日') + '　收件人：' + (recvOf(c) ? esc(zh(recvOf(c).who)) : '＿＿＿＿') + '　案件編號：' + esc(no)) + '</table>');
      }
      var m = f.method || 'online';
      var wantMap = { adjust: 'sep', client: 'sep', resource: 'res', mediate: 'med', investigate: 'inv', record: 'keep', other: 'other' };
      var wants = (x.wants || []).map(function (k) { return wantMap[k]; });
      return wrap(head('表 1　職場霸凌申訴紀錄表') + '<p class="fine">案件編號：' + esc(no) + '｜機密</p><table class="mt form">' +
        '<tr><td>申訴日期</td><td>' + roc(c.createdAt) + '</td><td>申訴方式</td><td>' + ck(m === 'email', 'Email') + ' ' + ck(m === 'phone', '電話') + ' ' + ck(m === 'online' || m === 'paper', '書面') + ' ' + ck(m === 'oral', '口頭') + ' ' + ck(m === 'notice', '主管通報') + '</td></tr>' +
        '<tr><td>申訴人姓名</td><td>' + esc(who) + '</td><td>服務單位／職稱</td><td></td></tr>' +
        tr('住居所', '') + tr('聯絡電話', esc(x.phone)) +
        tr('代理人（如有）', '姓名：　　　　住居所：　　　　電話：　　　　□ 已附委任書') +
        '<tr><td>被申訴人姓名</td><td>' + esc(zh(x.accused)) + '</td><td>服務單位／職稱</td><td></td></tr>' +
        tr('發生頻率', cks([['single', '單一事件（情節重大）'], ['frequent', '近期頻繁發生'], ['long', '長期持續累積']], x.freq)) +
        tr('行為樣態', cks([['isolate', '排擠孤立'], ['obstruct', '阻礙工作'], ['power', '權力欺壓'], ['rumor', '散布謠言／揭露隱私'], ['other', '其他：' + esc(x.patternOther || '')]], x.patterns, true)) +
        tr('申訴事實內容<small>時間、地點、經過；不足請另附頁</small>', '<div class="pre">' + esc([x.period ? '時間：' + x.period : '', x.place ? '地點：' + x.place : '', x.story].filter(Boolean).join('\n')) + '</div>', 'tall') +
        tr('相關證據', cks([['email', 'Email'], ['chat', '通訊軟體對話紀錄'], ['meeting', '會議紀錄'], ['record', '錄音'], ['photo', '照片／影片']], x.evidence, true) + '　' + ck(x.medConsent, '就醫／諮商證明（須書面同意）') + '　' + ck((x.evidence || []).indexOf('other') >= 0 || x.evidenceNote, '其他：' + esc(x.evidenceNote || ''))) +
        tr('申訴人需求', cks([['sep', '隔離措施'], ['res', '諮詢資源'], ['med', '協調（須雙方同意）'], ['inv', '調查'], ['keep', '暫時僅留存紀錄（公司仍依法採取適當措施）'], ['other', '其他：' + esc(x.wantOther || '')]], wants, true)) +
        tr('確認方式', '以上紀錄經 ' + ck(m === 'phone' || m === 'oral', '朗讀') + ' ' + ck(m !== 'phone' && m !== 'oral', '閱覽') + '，申訴人確認內容無誤。　■ 已告知個人資料蒐集目的') +
        '<tr><td>申訴人簽名／蓋章</td><td data-slot="rec.a">' + (sigImg(S, 'rec.a') || (f.paper ? '（見紙本）' : '')) + '</td><td>紀錄人簽名</td><td data-slot="rec.r">' + (sigImg(S, 'rec.r') || (f.paper ? '（見紙本）' : '')) + '</td></tr></table>');
    }
    if (d.type === 't2') {
      var R = d.reasons || [], rs = [['notbully', '非屬職業安全衛生法第 22 條之 1 所稱職場霸凌事項'], ['nocontent', '無具體之內容'], ['noname', '未具真實姓名或足以辨別身分之資訊'], ['done', '同一事件已不受理或已作成終局實體處理'], ['withdrawn', '已撤回申訴'], ['expired', '已逾申訴期限']];
      var cell = function (x) { return '<td>' + ck(!d.ok && R.indexOf(x[0]) >= 0, x[1]) + '</td>'; };
      return wrap(head('表 2　申訴受理／不受理通知書') + '<p>' + esc(who) + ' 君　您好：</p><p>您於' + roc(d.filed) + '提出之職場霸凌申訴（案件編號 ' + esc(no) + '），本公司審查結果如下：</p>' +
        '<p>' + ck(d.ok, '<b>予以受理。</b>') + '本公司將依職場霸凌防治措施準則進行調查，並於收到申訴翌日起三個月內作成決定（必要時得延長一個月，並另行通知）。調查期間如有任何不利對待或需要協助，請隨時與受理窗口聯繫。</p>' +
        '<p>' + ck(!d.ok, '<b>不予受理</b>') + '，理由如下（準則第 10 條第 2 項）：</p><table class="mt two">' +
        '<tr>' + cell(rs[0]) + cell(rs[1]) + '</tr><tr>' + cell(rs[2]) + cell(rs[3]) + '</tr><tr>' + cell(rs[4]) + cell(rs[5]) + '</tr>' +
        '<tr class="tall"><td colspan="2">說明：' + nl(d.note) + '</td></tr></table>' +
        '<p>如您對本通知有疑問，或有其他需要協助之處，請洽受理窗口：' + esc(contact) + '。</p>' + tail + deliver(d, S, 'acc.rcpt'));
    }
    if (d.type === 'ext') {
      return wrap(head('決定期限延長通知') + '<p>' + esc(who) + ' 君　您好：</p><p>您提出之職場霸凌申訴（案件編號 ' + esc(no) + '），因下列原因無法於三個月內作成決定，依職場霸凌防治措施準則第 21 條延長一個月，預計於' + roc(d.due) + '前作成決定。</p>' +
        '<table class="mt form"><tr class="tall"><td>延長原因</td><td>' + nl(d.note) + '</td></tr></table>' + tail);
    }
    if (d.type === 't3') {
      var iv = d.iv, p = String(iv.when || '').split('T'), wd = p[0] ? '日一二三四五六'[new Date(p[0] + 'T00:00:00').getDay()] : '　';
      var hm = (p[1] || '').split(':'), before = p[0] ? new Date(Date.parse(p[0] + 'T00:00:00') - 86400000) : null;
      return wrap(head('表 3　調查訪談通知書') + '<p>' + esc(zh(iv.name)) + ' 君　您好：</p><p>本公司受理職場霸凌申訴案件（案件編號 ' + esc(no) + '），為釐清事實，敬請您出席訪談：</p><table class="mt form">' +
        '<tr><td>您的身分</td><td>' + cks([['applicant', '申訴人'], ['accused', '被申訴人'], ['witness', '關係人／證人']], iv.role) + (iv.role === 'unknown' ? '　■ 尚不明確' : '') + '</td></tr>' +
        '<tr><td>調查目的</td><td>釐清申訴事實，並給予當事人陳述意見及答辯之機會。</td></tr>' +
        '<tr><td>時間</td><td>' + (p[0] ? roc(p[0]) + '（星期' + wd + '）' + (+hm[0]) + ' 時 ' + (hm[1] || '00') + ' 分' : '民國　　年　　月　　日（星期　　）　　時　　分') + '</td></tr>' +
        '<tr><td>地點</td><td>' + esc(iv.place) + '</td></tr><tr><td>訪談人</td><td>' + esc(zh(iv.by)) + '</td></tr>' +
        '<tr><td>不到場之影響</td><td>無正當理由拒絕配合調查，經通知限期配合仍未配合者，調查人員得不待您的陳述，逕行作成調查報告。</td></tr>' +
        '<tr><td>注意事項</td><td>1. 訪談將以錄音或錄影輔助並作成紀錄，受訪者不得自行錄音或錄影。<br>2. 訪談內容及當事人身分均予保密，請勿對外洩漏。<br>3. 如有相關資料，請於訪談時一併提供。<br>4. 如認為調查人員有應迴避情形，請以書面敘明原因及事實提出。<br>5. 調查過程不會安排當事人對質。</td></tr></table>' +
        '<p>如時間無法配合，請於' + (before ? (before.getMonth() + 1) + ' 月 ' + before.getDate() + ' 日' : '＿＿月＿＿日') + '前與 HR 聯繫另約時間。</p>' + tail + deliver(d.dl ? d : { dl: { site: { date: String(d.t || '').slice(0, 10) } } }, S, d.slot, '送件方式'));
    }
    if (d.type === 't4') {
      var v = d.iv, r = v.rec || {};
      return wrap(head('表 4　調查訪談紀錄') + '<p class="fine">案件編號：' + esc(no) + '｜機密｜第 1 頁／共 1 頁</p><table class="mt form">' +
        '<tr><td>訪談日期</td><td>' + rocB(r.date) + '</td><td>訪談時間</td><td>' + esc((r.from || '　：') + ' 至 ' + (r.to || '　：')) + '</td></tr>' +
        '<tr><td>受訪者</td><td>' + esc(zh(v.name)) + '</td><td>身分</td><td>' + ck(v.role === 'applicant', '申訴人') + ' ' + ck(v.role === 'accused', '被申訴人') + '<br>' + ck(v.role === 'witness', '關係人／證人') + (v.role === 'unknown' ? ' ■ 尚不明確' : '') + '</td></tr>' +
        '<tr><td>訪談人</td><td>' + esc(zh(v.by)) + '</td><td>紀錄人</td><td>' + esc(zh(r.recorder)) + '</td></tr>' +
        '<tr><td>地點</td><td>' + esc(v.place) + '</td><td>錄音／錄影檔名</td><td>' + esc((r.media || []).map(function (x) { return x.name; }).join('、') || r.file || '') + '</td></tr>' +
        tr('事前告知', cks([['purpose', '調查目的'], ['secret', '保密義務'], ['norec', '不得自行錄音錄影'], ['noretal', '禁止報復'], ['avoid', '迴避權利']], r.told, true)) +
        tr('問答紀錄<small>不足請使用續頁，每頁由受訪者簽名</small>', '<div class="pre">' + esc(r.qa) + '</div>', 'tall') +
        tr('受訪者提供資料', esc(r.provided || '') + ((r.pfiles || []).length ? (r.provided ? '<br>' : '') + '附件：' + esc(r.pfiles.map(function (x) { return x.name; }).join('、')) : '')) + tr('確認', '以上紀錄經受訪者閱覽，確認內容無誤。') +
        '<tr><td>受訪者簽名</td><td data-slot="iv.' + v.id + '.a">' + sigImg(S, 'iv.' + v.id + '.a') + '</td><td>訪談人簽名</td><td data-slot="iv.' + v.id + '.r">' + sigImg(S, 'iv.' + v.id + '.r') + '</td></tr></table>');
    }
    if (d.type === 't5') {
      var el = d.el || {}, ap = d.appr, pr = d.process || [];
      var prRows = pr.map(function (q) { return '<tr><td>' + ymd(q.date) + '</td><td>' + esc(zh(q.name)) + '</td><td>' + esc(CL.ivRole[q.role] || '') + '</td><td>' + esc(q.how) + '</td></tr>'; });
      while (prRows.length < 5) prRows.push('<tr><td></td><td></td><td></td><td></td></tr>');
      var yn = function (v2) { return ck(v2 === 'yes', '是') + '<br>' + ck(v2 === 'no', '否'); };
      return wrap(head('表 5　職場霸凌申訴調查報告') + '<p class="fine">案件編號：' + esc(no) + '｜機密</p><table class="mt form">' +
        '<tr class="tall"><td>一、案由及申訴要旨</td><td class="pre">' + esc(d.summary) + '</td></tr>' +
        '<tr><td>二、調查訪談過程</td><td><table class="mt inner"><tr><th>日期</th><th>訪談對象</th><th>身分</th><th>方式</th></tr>' + prRows.join('') + '</table></td></tr>' +
        '<tr class="tall"><td>三、當事人及相關人員陳述重點</td><td class="pre">（一）申訴人：' + esc(d.stmtA) + '\n\n（二）被申訴人：' + esc(d.stmtB) + '\n\n（三）關係人／證人：' + esc(d.stmtW) + '</td></tr>' +
        '<tr><td>四、事實認定與理由</td><td><table class="mt inner"><tr><th>構成要件</th><th>認定</th><th>理由與證據</th></tr>' +
        CL.elem.map(function (e) { var q = el[e[0]] || {}; return '<tr><td>' + e[1] + '</td><td>' + yn(q.v) + '</td><td class="pre">' + esc(q.why) + '</td></tr>'; }).join('') +
        '</table><div class="pre">綜合審酌（背景、頻率、場所、動機、目的）：' + esc(d.overall) + '</div></td></tr>' +
        '<tr><td>五、影響評估</td><td class="pre">申訴人身心影響（自評 1～5 分／就醫諮商情形）：' + esc(d.impSelf) + '\n\n對工作、專案、客戶或業務之影響：' + esc(d.impWork) + '\n\n對團隊或辦公室氣氛之影響：' + esc(d.impTeam) + '\n\n暴露之流程或權責漏洞（供準則§25 檢討）：' + esc(d.impGap) + '</td></tr>' +
        '<tr><td>六、調查結論</td><td>' + cks([['yes', '申訴成立'], ['no', '申訴不成立'], ['malicious', '經證實申訴人惡意虛構事實']], d.result) + '</td></tr>' +
        '<tr><td>七、處理建議</td><td class="pre">對行為人之懲戒或處理：' + esc(d.sugA) + '\n\n對申訴人之保護及協助：' + esc(d.sugB) + '\n\n預防措施改善建議：' + esc(d.sugC) + '</td></tr>' +
        '<tr><td>調查人簽名／日期</td><td><span data-slot="rp.i">' + sigImg(S, 'rp.i') + '</span>' + (d.sent ? roc(d.sent) : '') + '</td></tr>' +
        '<tr><td>核定</td><td>' + ck(ap && ap.opinion === 'agree', '同意調查結論') + '　' + ck(ap && ap.opinion !== 'agree', '其他意見：' + esc(ap && ap.opinion !== 'agree' ? ap.note : '')) +
        '<br><br>核定人簽名：' + (sigImg(S, 'rp.k') ? '<span class="sig-inline">' + sigImg(S, 'rp.k') + '</span>' : '＿＿＿＿＿＿＿＿') + '　日期：' + (ap ? roc(ap.t) : BLANK) + '</td></tr></table>');
    }
    if (d.type === 't6') {
      return wrap(head('表 6　職場霸凌申訴決定通知書') + '<p>' + esc(who) + ' 君　您好：</p><p>有關' + rocB(d.accepted) + '受理之職場霸凌申訴案件（案件編號 ' + esc(no) + '），本公司業於' + roc(d.t) + '作成決定，通知如下：</p><table class="mt form">' +
        '<tr><td>決定</td><td>' + ck(d.ok, '申訴成立') + '　' + ck(!d.ok, '申訴不成立') + '</td></tr>' +
        '<tr class="tall"><td>事實</td><td class="pre">' + esc(d.fact) + '</td></tr><tr class="tall"><td>理由</td><td class="pre">' + esc(d.reason) + '</td></tr>' +
        '<tr class="tall"><td>處理措施</td><td class="pre">' + esc(d.measures) + '</td></tr>' +
        '<tr><td>申復方式及期限</td><td>如不服本決定，得於收到本通知翌日起<b>三十日內</b>，以書面具明理由向本公司人力資源 HR 提出申復（被申復事項涉及 HR 者，向總經理提出）；同一事件以一次為限。<br>另得依法向主管機關或勞動檢查機構提出申訴。</td></tr></table>' +
        '<p>本公司重申：任何人不得因申訴或協助申訴而受到不利對待，如有任何報復情事，請立即與受理窗口聯繫。</p>' + tail + deliver(d, S, d.slot));
    }
    return '';
  }
  var DOCNAME = { t1: '申訴紀錄（表 1）', t2: '受理通知（表 2）', ext: '延長通知', t3: '訪談通知（表 3）', t4: '訪談紀錄（表 4）', t5: '調查報告（表 5）', t6: '決定通知（表 6）' };
  async function sigsOf(c) {
    var S = (c.sigs || []).length ? await BM.api('caseSig', { token: token(), id: c.id }) : {};
    var t = c.sigTimes || {};
    Object.keys(t).forEach(function (k) { S['_t_' + k] = t[k]; });
    return S;
  }
  // extra：文件右下方的按鈕 [[文字, 動作], …]
  async function showDoc(c, d, extra, sign) {
    if (!d) return;
    if (d.type === 't3' && d.scan) return showScan(c, d, extra);
    var S = await BM.run(function () { return sigsOf(c); });
    var hd = d.type === 't3' && c.role === 'receiver' && (d.dl || {}).hand, paper = hd && hd.how === 'paper';
    var m = BM.modal('<div class="no-print btn-row" style="justify-content:flex-end;margin:0 34px 8px 0">' + BM.ibtn('print', 'data-pr', 'small') + '' + (paper ? '<button class="btn small" data-scan>匯入簽收</button>' : '') + '</div>' + docHtml(c, d, S) +
      (extra ? '<div class="no-print btn-row" style="justify-content:flex-end;margin-top:12px">' + extra.map(function (x, i) { return '<button class="btn' + (x[2] ? '' : ' ghost') + '" data-ex="' + i + '">' + esc(x[0]) + '</button>'; }).join('') + '</div>' : ''), { wide: true });
    $$('[data-ex]', m.el).forEach(function (b) { b.onclick = function () { m.close(); extra[+b.dataset.ex][1](); }; });
    if (paper) $('[data-scan]', m.el).onclick = function () { scanImport(c, d.iv.id, m); };
    // 簽名欄位：空白顯示灰字「點選簽名」（不列印），簽過的點簽名圖可以重簽（後端允許時）
    if (sign === undefined) sign = autoSign(c, d);
    if (sign) $$('[data-slot]', m.el).forEach(function (td) {
      var fn = sign[td.dataset.slot]; if (!fn) return;
      if (!td.querySelector('img')) td.innerHTML = '<span class="no-print" style="color:#9a9a9a">點選簽名</span>';
      td.style.cursor = 'pointer'; td.setAttribute('role', 'button'); td.tabIndex = 0;
      td.onclick = function () { m.close(); fn(); };
      td.onkeydown = function (e) { if (e.key === 'Enter') td.onclick(); };
    });
    $('[data-pr]', m.el).onclick = function () {
      document.body.classList.add('print-doc');
      var off = function () { document.body.classList.remove('print-doc'); window.removeEventListener('afterprint', off); };
      window.addEventListener('afterprint', off);
      window.print();
      setTimeout(off, 1500);
    };
  }
  // 紙本簽收：選 PDF／照片 → 上傳 → 記成已簽收，之後點「訪談通知書」看到的就是這份掃描檔
  function scanImport(c, ivId, m) {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = UploadCore.accept('caseScan');
    inp.onchange = async function () {
      var file = inp.files[0]; if (!file) return;
      try {
        var up = await upload(file, 'scan');
        var r = await BM.run(function () { return api('caseAct', { id: c.id, act: 'ivScan', ivId: ivId, file: up }); });
        if (m) m.close();
        BM.toast('已匯入簽收'); renderCase(c.id);
        var d2 = (r.docs || []).filter(function (x) { return x.type === 't3' && x.iv.id === ivId; })[0];
        if (d2) showScan(r, d2);
      } catch (e) { if (e && !e.shown) BM.toast(e.message, true); }
    };
    inp.click();
  }
  // 已匯入紙本簽收的訪談通知書：顯示掃描檔（取代系統產生的通知書）
  function showScan(c, d, extra) {
    var x = d.scan, im = /^image\//.test(x.mime || ''), rc = c.role === 'receiver';
    var m = BM.modal('<h2>表 3　調查訪談通知書（紙本簽收）</h2><p class="small muted">' + esc(d.iv.name) + '・匯入於 ' + esc(String(x.t || '').slice(0, 10)) + '</p>' +
      '<div class="att-thumbs"><button type="button" class="att-th ' + (im ? 'img' : 'pdf') + '" data-cf="' + esc(x.id) + '">' + (im ? '' : (/pdf/.test(x.mime || '') ? 'PDF' : '檔案')) + '<small>' + esc(x.name) + '</small></button></div>' +
      '<div class="btn-row" style="justify-content:flex-end;margin-top:12px">' + (rc ? '<button class="btn ghost" data-scan>重新匯入</button>' : '') +
      (extra || []).map(function (y, i) { return '<button class="btn' + (y[2] ? '' : ' ghost') + '" data-ex="' + i + '">' + esc(y[0]) + '</button>'; }).join('') + '</div>', { wide: true });
    bindFiles(c, m.el);
    $$('[data-ex]', m.el).forEach(function (b) { b.onclick = function () { m.close(); extra[+b.dataset.ex][1](); }; });
    if (rc) $('[data-scan]', m.el).onclick = function () { scanImport(c, d.iv.id, m); };
  }
  // 文件裡這個人現在能簽的位置（核定人簽名在「核定」流程裡簽，不放這裡）；簽完重畫頁面並重開同一份文件
  function autoSign(c, d) {
    var map = null;
    (c.canSign || []).forEach(function (slot) {
      if (slot === 'rp.k') return;
      var m = /^iv\.(\w+)\.rcpt$/.exec(slot);
      var hd = m && CaseCore.dlOf(ivById(c, m[1]) || {}).hand;
      if (m && c.role === 'receiver' && (!hd || hd.how === 'paper')) return; // 受理人只有「親自交付・當面簽收」才能代簽收
      map = map || {};
      map[slot] = async function () { var r = await doSign(c, slot, signWho(c, slot)); if (r) { renderCase(c.id); showDoc(r, d); } else showDoc(c, d); };
    });
    return map;
  }
  function signWho(c, slot) {
    if (c.role !== 'receiver') return A.me && A.me.name;
    var m = /^iv\.(\w+)\.(a|rcpt)$/.exec(slot), iv = m && ivById(c, m[1]);
    return slot === 'rec.a' ? c.applicant : iv ? iv.name : slot === 'dec.rcpt' || slot === 'acc.rcpt' ? c.applicant : slot === 'dec.rcpt2' ? '' : (A.me && A.me.name);
  }
  // ---------- 念稿：HR 點開直接念給當事人聽（內容依手冊「五、你的權利與保障」「Q3」「申訴管道」「七、外部協助資源」） ----------
  var SAY_RES = [
    ['1925', '衛福部安心專線', '1925', '心理支持、情緒協助，24 小時，免費'],
    ['1955', '勞動部勞工諮詢申訴專線', '1955', '勞動權益諮詢、申訴，24 小時，免費'],
    ['law', '法律扶助基金會', '412-8518（手機請撥 02-412-8518）', '法律諮詢'],
    ['1999', '臺北市政府勞動局', '1999 轉勞動局', '被申訴人是董事長或總經理時，可直接向勞動局申訴']
  ];
  // 告知權益與管道（念給受訪者聽）
  function rightsBody(c) {
    return '<p>謝謝你願意跟我說。今天談的內容都會保密。我先跟你說明，公司會怎麼協助你，還有你可以主張的權益和管道。</p>' +
      '<h4>公司會做的事</h4><ol>' +
      '<li><b>了解狀況</b>：我會私下向相關的人了解情形。這不是正式調查，不會作成申訴決定，內容一樣保密。</li>' +
      '<li><b>說明權益</b>：就是我現在跟你說的這些。之後你想申訴，隨時都可以提出。</li>' +
      '<li><b>調整工作</b>：需要的話，可以調整座位、班表、匯報對象，或拜訪客戶的安排。原則上優先調整對方，不會讓你吃虧。</li>' +
      '<li><b>提供資源</b>：你願意的話，我可以提供或轉介法律諮詢、心理諮商等資源。</li></ol>' +
      '<h4>你的權利</h4><ol>' +
      '<li><b>不會被報復</b>：公司不能因為你提出或協助申訴，就解僱你、降調、減薪，或用任何方式對你不利。</li>' +
      '<li><b>隱私保密</b>：你的姓名和可以認出你的資料都會保密，參與處理的人都有保密義務。</li>' +
      '<li><b>利益迴避</b>：處理的人如果跟當事人有親屬關係，或可能不公正，就要迴避；你也可以用書面申請他迴避。</li>' +
      '<li><b>申訴期限</b>：從霸凌行為結束起 3 年內都可以申訴；如果對方是利用職權的人，你離職後 1 年內也還可以申訴。</li>' +
      '<li><b>外部救濟</b>：如果你不服公司的調查結果，可以向主管機關或勞動檢查機構申訴。</li></ol>' +
      '<h4>申訴管道</h4><ul>' +
      '<li>受理窗口：' + esc(c.contact || '') + '。可以用 Email、電話或書面申訴，也可以在公司網站上申請。</li>' +
      '<li>如果事情跟 HR 有關，可以直接找總經理，當面、電話或書面密封交給他都可以。</li>' +
      '<li>如果對方是董事長或總經理，你可以直接向臺北市政府勞動局申訴，撥 1999 轉勞動局。</li></ul>' +
      '<p>之後如果有任何不利的對待，請馬上告訴我。你有沒有什麼想問的？</p>';
  }
  // 提供／轉介資源（念給受訪者聽；canRec＝可以勾選要紀錄的資源）
  function resBody(past, canRec) {
    return '<p>以下這些資源都可以免費使用。你需要的話，可以自己打，也可以由我幫你轉介。</p><div class="say-res">' +
      SAY_RES.map(function (r) { return '<label>' + (canRec ? '<input type="checkbox" name="sayR" value="' + r[0] + '">' : '') + '<span><b>' + esc(r[1]) + '</b>　' + esc(r[2]) + '<br><small>' + esc(r[3]) + '</small></span></label>'; }).join('') +
      '</div><p>另外，公司也可以協助你調整工作安排；如果需要看醫生或諮商，相關的收據或證明請留著。</p>' +
      (canRec ? fl('其他資源（選填）', tx('sayOther', '', '例如：轉介 EAP 諮商')) : '') +
      (past.length ? '<p class="cue">已紀錄：' + past.map(function (x) { return md(x.t) + ' ' + esc(x.note); }).join('<br>') + '</p>' : '');
  }
  // 勾選的資源 → 要紀錄的文字（沒勾回傳空字串）
  function resPick(el) {
    var pick = cv(el, 'sayR'), o = val(el, 'sayOther');
    var n = SAY_RES.filter(function (r) { return pick.indexOf(r[0]) >= 0; }).map(function (r) { return r[1] + ' ' + r[2].split('（')[0]; });
    if (o) n.push(o);
    return n.join('、').slice(0, 300);
  }
  // 自動整理前先去掉語音轉文字檔的時間碼、序號、多餘空行（少送一點字給 Claude）
  // 長逐字稿依行切成數段（每段約 n 字），一段一段送去整理，避免單次等太久
  function splitParts(t, n) {
    var out = [], cur = '';
    t.split('\n').forEach(function (l) {
      while (l.length > n) { if (cur) { out.push(cur); cur = ''; } out.push(l.slice(0, n)); l = l.slice(n); }
      if (cur && cur.length + l.length + 1 > n) { out.push(cur); cur = ''; }
      cur += (cur ? '\n' : '') + l;
    });
    if (cur) out.push(cur);
    return out;
  }
  function tidyTranscript(t) {
    var ts = /\[?\(?\b\d{1,2}:\d{2}(:\d{2})?([.,]\d+)?\b\)?\]?/g;
    return String(t || '').replace(/\r/g, '').split('\n').filter(function (l) {
      var x = l.trim();
      return x && x !== 'WEBVTT' && !/^\d+$/.test(x) && !/-->/.test(x);
    }).map(function (l) { return l.replace(ts, '').replace(/[ \t\u3000]+/g, ' ').replace(/([：:]) /g, '$1').trim(); }).filter(Boolean).join('\n');
  }
  // 在 HR 手機上請當事人簽名前，先把整份紀錄給他看（表 1、表 4「經閱覽，確認內容無誤」）
  async function readThenSign(c, d, who) {
    var S = await BM.run(function () { return sigsOf(c); });
    return new Promise(function (resolve) {
      var done = false;
      var m = BM.modal('<p class="small muted" style="margin:0 34px 8px 0">請確認無誤後簽名</p>' + docHtml(c, d, S) +
        '<div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" data-no>稍後</button><button class="btn" data-yes>簽名</button></div>',
        { wide: true, onClose: function () { if (!done) resolve(false); } });
      var fin = function (v) { done = true; m.close(); resolve(v); };
      $('[data-yes]', m.el).onclick = function () { fin(true); };
      $('[data-no]', m.el).onclick = function () { fin(false); };
    });
  }
  // 通知清單（申請人、受訪者、被申訴人、總經理）：看、簽收
  function docRows(c) {
    var can = c.canSign || [], signed = c.sigs || [];
    return (c.docs || []).map(function (d, i) {
      var st = d.slot && signed.indexOf(d.slot) >= 0 ? '<span class="badge gray">已簽收</span>' : '', canS = d.slot && can.indexOf(d.slot) >= 0;
      var extra = d.type === 't3' && !signed.length && false ? '' : (d.type === 't3' ? '<button class="btn small ghost" data-rs="' + esc(d.iv.id) + '">改約</button>' : '');
      return '<div class="req-row"><b>' + esc(DOCNAME[d.type]) + (d.type === 't3' ? ' ' + esc(whenTxt(d.iv.when)) : '') + '</b><span class="small muted">' + md(d.t || d.sent) + '</span>' +
        '<button class="btn small' + (canS ? '' : ' ghost') + '" data-dv="' + i + '">' + (canS ? '簽收' : '檢視') + '</button>' + extra + st + '</div>';
    }).join('');
  }
  function bindDocs(c, box, again) {
    $$('[data-dv]', box).forEach(function (b) { b.onclick = function () { showDoc(c, c.docs[+b.dataset.dv]); }; });
    $$('[data-sg]', box).forEach(function (b) { b.onclick = async function () { if (await doSign(c, b.dataset.sg, A.me && A.me.name)) again(); }; });
    $$('[data-rs]', box).forEach(function (b) {
      b.onclick = async function () {
        var d = await form('改約時間', fl('方便的時間', tx('rsNote', '', '例如：12/11 下午')), '送出', function (el) { var n = val(el, 'rsNote'); if (!n) throw new Error('請填寫方便的時間'); return { note: n }; });
        await api('caseAct', { id: c.id, act: 'resched', ivId: b.dataset.rs, note: d.note }); BM.toast('已通知 HR'); again();
      };
    });
  }

  function renderCase(id) {
    return BM.swr(caseKey(id), function () { return BM.api('caseGet', { token: token(), id: id }); }, function (c) {
      if (alive() && A.view === id) drawCase(c);
    }, { mem: true });
  }
  function drawCase(c) {
    if (c.kind === 'cert') return renderCert(c);
    title(crumb(c.kind) + esc(c.no));
    if (c.role === 'party') return renderParty(c);
    if (c.role === 'receiver') return renderRecv(c);
    return renderMine(c);
  }
  function head(c) {
    return '<div class="rh" style="display:flex;gap:10px;align-items:center"><b style="flex:1;font-size:16px">' + esc(c.title + (c.applicant ? '・' + c.applicant : '')) +
      '</b>' + ((c.history || []).length ? '<a href="#" class="small" data-hist>歷程</a>' : '') + '</div>' + (c.steps && c.steps.length ? BM.steps(c.steps) : '');
  }
  function histHtml(c) {
    return '<div class="case-hist">' + c.history.slice().reverse().map(function (h) {
      return '<div><b>' + ymd(h.t).slice(5) + '</b> ' + esc(h.who) + ' ' + esc(ACT[h.act] || h.act) + (h.note && h.act !== 'sign' ? '：' + esc(h.note) : h.act === 'sign' ? '：' + esc(slotName(h.note, c.kind)) : '') + '</div>';
    }).join('') + '</div>';
  }
  function bindHist(c, box) {
    var a = $('[data-hist]', box);
    if (a) a.onclick = function (e) { e.preventDefault(); BM.modal('<h2>歷程</h2>' + histHtml(c), { wide: true }); };
  }
  function formCard(c) {
    return '<details class="card" style="max-width:900px;margin-top:12px"><summary><b>' + (c.kind === 'notice' ? '通報單內容' : '申訴表內容') + '</b></summary><div style="margin-top:10px">' + formView(c) + '</div></details>';
  }
  function bindFiles(c, box) {
    $$('[data-cf]', box).forEach(function (bt) {
      // 同一個檔案只抓一次（記憶體快取，和點開共用）
      var load = function () {
        return BM.fileSrc('caseFile|' + c.id + '|' + bt.dataset.cf, function () { return BM.api('caseFile', { token: token(), id: c.id, fileId: bt.dataset.cf }); });
      };
      if (bt.classList.contains('img')) load().then(function (u) { bt.style.backgroundImage = 'url("' + u + '")'; }).catch(function () { });
      bt.onclick = function () {
        var sm = bt.querySelector('small');
        BM.openFile({ name: sm ? sm.textContent : '' }, function () { return BM.api('caseFile', { token: token(), id: c.id, fileId: bt.dataset.cf }); }, 'caseFile|' + c.id + '|' + bt.dataset.cf)
          .catch(function (e) { BM.toast(e.message, true); });
      };
    });
  }

  // ---------- 申請人（申訴人、通報的主管）----------
  function renderMine(c) {
    var box = $('#modApply'), btn = [];
    if (c.canAppeal) btn.push(['appeal', '提出申復', '']);
    if (c.canWithdraw) btn.push(['withdraw', '撤回申訴', 'ghost']);
    box.innerHTML = '<div class="card" style="max-width:900px">' + head(c) +
      (c.withdrawn ? '<div class="small muted">已於 ' + ymd(c.withdrawn) + ' 撤回申訴</div>' : '') +
      (c.needSign ? '<div class="btn-row"><button class="btn" data-t1sg>簽名</button></div>' : '') +
      (c.decision ? '<div class="case-dec">' + esc(c.decision) + '</div>' : '') +
      (c.canAppeal ? '<div class="small muted" style="margin-top:6px">申復期限：' + ymd(c.appealUntil) + '</div>' : '') +
      ((c.docs || []).length ? '<div class="doc-list" style="margin-top:10px">' + docRows(c) + '</div>' : '') +
      (btn.length ? '<div class="btn-row">' + btn.map(function (b) { return '<button class="btn ' + b[2] + '" data-act="' + b[0] + '">' + b[1] + '</button>'; }).join('') + '</div>' : '') +
      '</div>' + formCard(c);
    bindFiles(c, box); bindHist(c, box);
    if ($('[data-t1sg]', box)) $('[data-t1sg]', box).onclick = function () { showDoc(c, { type: 't1', t: c.createdAt }); };
    var again = function () { renderCase(c.id); };
    bindDocs(c, box, again);
    $$('[data-act]', box).forEach(function (b) {
      b.onclick = async function () {
        var a = b.dataset.act;
        var d = await form(b.textContent, fl(a === 'appeal' ? '申復理由' : '撤回原因（選填）', ta('mNote', '', 5)), '確定', function (el) {
          var n = val(el, 'mNote'); if (a === 'appeal' && !n) throw new Error('請填寫申復理由'); return { note: n };
        });
        await api('caseAct', { id: c.id, act: a, note: d.note }); BM.toast('已送出'); again();
      };
    });
  }

  // ---------- 受訪者、被申訴人、核定的總經理：只有寄給自己的通知 ----------
  function renderParty(c) {
    var box = $('#modApply'), rp = (c.docs || []).filter(function (d) { return d.type === 't5'; })[0];
    box.innerHTML = '<div class="card" style="max-width:760px">' + head(c) + '<div class="doc-list">' + docRows(c) + '</div>' +
      (rp && c.gmApprover && !rp.appr ? '<div class="btn-row"><button class="btn" data-ap="agree">同意調查結論</button><button class="btn ghost" data-ap="other">意見</button></div>' : '') + '</div>';
    var again = function () { renderCase(c.id); };
    bindDocs(c, box, again); bindHist(c, box);
    $$('[data-ap]', box).forEach(function (b) {
      b.onclick = async function () {
        var p = { opinion: b.dataset.ap, note: '' };
        if (p.opinion === 'other') p = await form('其他意見', fl('意見', ta('apNote', '', 5)), '下一步：簽名', function (el) { var n = val(el, 'apNote'); if (!n) throw new Error('請填寫意見'); return { opinion: 'other', note: n }; });
        if ((c.canSign || []).indexOf('rp.k') >= 0 && !await doSign(c, 'rp.k', A.me && A.me.name)) return;
        await api('caseAct', Object.assign({ id: c.id, act: 'approve' }, p)); BM.toast('已核定'); again();
      };
    });
  }

  // ---------- 受理人：表 7 處理時程＋表 1–6 ----------
  function dueCell(r) { return r.dueText ? '<span class="muted">' + esc(r.dueText) + '</span>' : r.due ? md(r.due) : ''; }
  // 表 7 只留「期限」欄（完成日期看上方流程圖）；期限下方只標已完成、進度或快到期
  function dueTd(r) { var s2 = doneCell(r); return dueCell(r) + (s2 ? (dueCell(r) ? '<br>' : '') + s2 : ''); }
  function doneCell(r) {
    if (r.done) return '<span class="fd-ok">✓</span>' + (r.value ? ' <span class="small muted">' + esc(r.value) + '</span>' : '');
    if (r.count) return esc(r.count) + (r.value ? ' <span class="small muted">' + esc(r.value) + '</span>' : '');
    if (r.value) return '<span class="small">' + esc(r.value) + '</span>';
    if (r.due && !r.opt) { var n = daysTo(r.due); if (n < 0) return '<span class="fd-late">逾期 ' + (-n) + ' 天</span>'; if (n <= 3) return '<span class="fd-due">剩 ' + n + ' 天</span>'; }
    return '';
  }
  function B(k, t, ghost) { return '<button class="btn' + (ghost ? ' ghost' : '') + '" data-k="' + esc(k) + '">' + t + '</button>'; }
  function renderRecv(c) {
    var box = $('#modApply'), f = c.data.flow || {}, can = c.canSign || [], st = c.status, sg = c.sigs || [];
    var open = st !== 'closed' && st !== 'rejected', cpl = c.kind === 'complaint', acc = cpl && st === 'accepted', work = acc || (!cpl && st === 'received');
    var doc = function (t) { return (c.docs || []).filter(function (d) { return d.type === t; })[0]; };
    var rp = f.report, has = function (s) { return can.indexOf(s) >= 0; };
    var PP = f.paper ? B('paper', '紙本', 1) : '';
    var acts = {
      rec: function () { return B('pr:t1', has('rec.a') || has('rec.r') ? '簽名' : '檢視', 1) + PP; },
      protect: function () { return open ? B('protect', '新增', 1) : ''; },
      accept: function () { return st === 'submitted' ? B('accept', '受理') + B('reject', '不受理', 1) : doc('t2') ? B('pr:t2', has('acc.rcpt') ? '簽收' : '檢視', 1) + B('dl:acc', '送達', 1) : ''; },
      reg1: function () { return acc && !f.reg1 ? B('reg1', '登錄') : ''; },
      med: function () { return !f.med ? (work ? B('medStart', '協調', 1) : '') : !f.med.end ? B('medOk', '成立') + B('medNo', '不成立', 1) : ''; },
      ivs: function () { return work || st === 'appealed' ? B('ivAdd', '新增') : ''; },
      report: function () {
        if (!rp) return acc ? B('report', '撰寫', 1) : '';
        if (!rp.sent) return B('report', '編輯', 1) + (has('rp.i') ? B('pv5', '簽名', 1) : sg.indexOf('rp.i') >= 0 ? B('send', '送出') : '');
        return B('pr:t5', '檢視', 1) + (!rp.appr && rp.approver === 'self' ? B('approve', '核定') : '');
      },
      decide: function () { return (f.extend ? B('pr:ext', '通知', 1) : acc ? B('extend', '延長期限', 1) : '') + (acc && rp && rp.appr ? B('decide', '判定') : ''); },
      dnotice: function () { return doc('t6') ? B('pr:t6', has('dec.rcpt') ? '簽收' : '檢視', 1) + (has('dec.rcpt2') ? B('pr6b', '被申訴人簽收', 1) : '') + B('dl:dec', '送達', 1) : ''; },
      reg2: function () { return f.decide && !f.reg2 ? B('reg2', '登錄') : ''; },
      disc: function () { return f.decide ? B('disc', '新增', 1) : ''; },
      care: function () { return f.decide && (f.care || []).length < 3 ? B('care', '新增', 1) : ''; },
      appeal: function () { return st === 'appealed' ? B('appealDecide', '申復') : ''; },
      close: function () {
        if (!cpl) return st === 'received' ? B('toCase', '轉申訴') + B('close', '結案', 1) : '';
        var ok = st === 'decided' || ((f.withdrawn || (f.med && f.med.ok)) && (st === 'submitted' || st === 'accepted'));
        return ok ? B('close', '結案') : '';
      },
      receive: function () { return B('pr:t1', '檢視', 1) + PP + (st === 'submitted' ? B('receive', '收件') : ''); },
      will: function () { return open ? B('will', '修改', 1) : ''; },
      rights: function () { return '<span class="small muted">在訪談紀錄內宣讀</span>'; },
      res: function () { return '<span class="small muted">在訪談紀錄內宣讀</span>'; },
      meet: function () { return open ? B('meetY', '約談', 1) + B('meetN', '不約談', 1) : ''; }
    };
    var ivRows = (f.ivs || []).map(function (v) {
      var done = v.rec && sg.indexOf('iv.' + v.id + '.a') >= 0, both = done && sg.indexOf('iv.' + v.id + '.r') >= 0, rc = sg.indexOf('iv.' + v.id + '.rcpt') >= 0;
      return '<tr class="sub"><td></td><td>' + esc(CL.ivRole[v.role]) + ' ' + esc(v.name) + '・' + esc(whenTxt(v.when).slice(5)) +
        (v.resched ? '<br><span class="fd-due">希望改約：' + esc(v.resched.note) + '</span>' : '') +
        '<br><span class="small muted">' + esc(CaseCore.dlText(CaseCore.dlOf(v))) + '</span></td><td>' + (done ? '<span class="fd-ok">✓ 已訪</span>' : '<span class="muted">待訪</span>') +
        (v.staffId ? '<br><span class="small muted">' + (rc ? '已簽收' : '未簽收') + '</span>' : '') + '</td><td>' +
        B('pr3:' + v.id, has('iv.' + v.id + '.rcpt') && CaseCore.dlOf(v).hand ? '簽收' : '通知書', 1) +
        (v.fin ? B('pr4:' + v.id, '檢視', 1) : B('rec4:' + v.id, '填寫', 1)) +
        (!v.rec ? B('ivDel:' + v.id, '刪除', 1) : '') + '</td></tr>';
    }).join('');
    var trs = (c.rows || []).map(function (r, i) {
      var dlx = r.key === 'accept' && f.accept ? f.accept : r.key === 'dnotice' && f.decide ? f.decide : null;
      var lab = esc(r.label) + (r.forms || []).map(function (x) { return '<span class="tag">' + x + '</span>'; }).join('') + (r.warn ? '<br><span class="fd-due small">' + esc(r.warn) + '</span>' : '') +
        (dlx ? '<br><span class="small muted">' + esc(CaseCore.dlText(CaseCore.dlOf(dlx))) + '</span>' : '') +
        (r.until ? '<br><span class="small muted">保存至 ' + ymd(r.until) + '</span>' : '');
      return '<tr' + (r.opt && !r.done ? ' class="opt"' : '') + '><td>' + (i + 1) + '</td><td>' + lab + '</td><td>' + dueTd(r) + '</td><td>' + (acts[r.key] ? acts[r.key]() : '') + '</td></tr>' + (r.key === 'ivs' ? ivRows : '');
    }).join('');
    box.innerHTML = '<div class="card" style="max-width:900px">' + head(c) +
      (f.withdrawn ? '<div class="fd-due small">申訴人已於 ' + ymd(f.withdrawn) + ' 撤回申訴（仍須視情況採取保護措施）</div>' : '') +
      (f.toCase ? '<div class="small"><a href="#/apply/' + esc(f.toCase) + '">已轉成申訴 ›</a></div>' : '') +
      '<div style="overflow-x:auto"><table class="flow-t"><tr><th>#</th><th>作業</th><th>期限</th><th></th></tr>' + trs + '</table></div>' +
      (c.decision ? '<div class="case-dec">' + esc(c.decision) + '</div>' : '') +
      (open ? '<div class="btn-row">' + B('memo', '新增紀錄', 1) + '</div>' : '') + '</div>' + formCard(c);
    bindFiles(c, box); bindHist(c, box);
    var again = function () { renderCase(c.id); };
    var go = async function (a, p) { await api('caseAct', Object.assign({ id: c.id, act: a }, p || {})); BM.toast('已更新'); again(); };
    // 有勾 Email 的：存好之後接著寄出（寄失敗也留在已存的狀態，之後可在「送達」重寄）
    var goMail = async function (a, p, doc) {
      var mail = p.mail; delete p.mail;
      var c2 = await api('caseAct', Object.assign({ id: c.id, act: a }, p));
      if (mail) {
        if (doc === 'iv:new') { var last = (c2.data.flow.ivs || []).slice(-1)[0]; doc = last ? 'iv:' + last.id : ''; }
        try { await mailIt(c2, doc, mail); BM.toast('已寄出 Email'); } catch (e) { }
      } else BM.toast('已更新');
      again();
    };
    var dlForm = function (dl, mail, iv) { return fl(iv ? '送件方式（可複選）' : '送達（可複選）', dlFields(dl, mail, iv)); };
    var dlOk = function (el, o) { var x = dlRead(el); o.dl = x.dl; o.mail = x.mail; return o; };
    var staffSel = function (id) {
      return '<select class="input" id="' + id + '"><option value="">請選擇</option>' + (c.staff || []).map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.en) + '</option>'; }).join('') + '<option value="_x">外部人員</option></select>';
    };
    var H = {
      protect: async function () {
        var d = await form('立即保護措施', fl('措施（可複選）', chips('pItems', CL.protect, [], true)) + fl('說明', ta('pNote', '', 3, '選填')), '紀錄', function (el) {
          var o = { items: cv(el, 'pItems'), note: val(el, 'pNote') }; if (!o.items.length && !o.note) throw new Error('請選擇措施或填寫說明'); return o;
        });
        go('protect', d);
      },
      accept: async function () {
        var d = await form('受理（表 2）', fl('說明', ta('aNote', '', 3, '選填')) + dlForm({ site: {} }, mailDef(c, 'acc', { ok: true })), '確定並產生通知書', function (el) { return dlOk(el, { note: val(el, 'aNote') }); }, dlBind);
        goMail('accept', d, 'acc');
      },
      reject: async function () {
        var d = await form('不受理（表 2）', fl('理由', chips('aWhy', CL.reject, f.withdrawn ? ['withdrawn'] : [], true)) + fl('說明', ta('aNote', '', 3, '選填')) + dlForm({ site: {} }, mailDef(c, 'acc', { ok: false })), '確定並產生通知書', function (el) {
          var w = cv(el, 'aWhy'); if (!w.length) throw new Error('請選擇不受理的理由'); return dlOk(el, { reasons: w, note: val(el, 'aNote') });
        }, dlBind);
        goMail('reject', d, 'acc');
      },
      reg1: function () { go('reg1'); }, reg2: function () { go('reg2'); }, receive: function () { go('receive'); },
      medStart: async function () { if (await BM.ask('開始協調？\n協調須雙方同意，最長 1 個月。', { ok: '開始' })) go('medStart'); },
      medOk: async function () { var d = await form('協調成立', fl('合意事項', ta('mNote', '', 5)), '確定', function (el) { var n = val(el, 'mNote'); if (!n) throw new Error('請填寫合意事項'); return { ok: true, note: n }; }); go('medEnd', d); },
      medNo: async function () { var d = await form('協調不成立', fl('說明', ta('mNote', '', 3, '選填')), '確定', function (el) { return { ok: false, note: val(el, 'mNote') }; }); go('medEnd', d); },
      ivAdd: async function () {
        var d = await form('新增訪談（表 3）', fl('受訪者', staffSel('iWho') + '<div id="iExtW" hidden style="margin-top:6px">' + tx('iExt', '', '姓名') + '</div>') + fl('身分', chips('iRole', CL.ivRole, 'witness')) +
          fl('日期', '<input class="input" type="date" id="iDate" min="' + TODAY() + '">') + fl('時間', BM.timeInput('id="iTime"', '', { step: 10 })) + fl('地點', tx('iPlace')) + fl('訪談人', tx('iBy', A.me && A.me.name)) +
          '<div id="iDlW">' + dlForm({ site: {} }, mailDef(c, 'iv:new', {}), 1) + '</div>', '送出通知', function (el) {
          var who = val(el, 'iWho'), t = val(el, 'iTime'), dt = val(el, 'iDate');
          if (!who) throw new Error('請選擇受訪者');
          if (who === '_x' && !val(el, 'iExt')) throw new Error('請填寫受訪者姓名');
          if (!dt || !t) throw new Error('請選擇訪談日期和時間');
          if (!val(el, 'iPlace')) throw new Error('請填寫地點');
          return dlOk(el, { staffId: who === '_x' ? '' : who, name: who === '_x' ? val(el, 'iExt') : '', role: rv(el, 'iRole'), when: dt + 'T' + t, place: val(el, 'iPlace'), by: val(el, 'iBy') });
        }, function (el) {
          dlBind(el);
          // 換受訪者：Email 預設收件人、稱呼跟著換；外部人員預設親自交付
          var redraw = function () {
            var id = $('#iWho', el).value, p = (c.staff || []).filter(function (s) { return s.id === id; })[0];
            var nm = p ? p.en : val(el, 'iExt');
            $('#iDlW', el).innerHTML = dlForm(id === '_x' ? { hand: {} } : { site: {} }, mailDef(c, 'iv:new', { name: (c.zh && c.zh[nm]) || nm, email: p && p.email }), 1);
            dlBind(el);
          };
          $('#iWho', el).onchange = function () { $('#iExtW', el).hidden = this.value !== '_x'; redraw(); };
          $('#iExt', el).onchange = redraw;
        });
        goMail('ivAdd', d, 'iv:new');
      },
      report: async function () {
        var r = rp || {}, el0 = r.el || {};
        var q = function (k, t, rows) { return fl(t, ta('r_' + k, r[k], rows || 3)); };
        var d = await form('調查報告（表 5）', q('summary', '一、案由及申訴要旨') + '<p class="small muted">二、調查訪談過程：由訪談紀錄自動帶入</p>' + q('stmtA', '三（一）申訴人陳述重點') + q('stmtB', '三（二）被申訴人陳述重點') + q('stmtW', '三（三）關係人／證人陳述重點') +
          CL.elem.map(function (e) { var x = el0[e[0]] || {}; return fl('四、' + e[1], chips('e_' + e[0], CL.yesno, x.v) + ta('w_' + e[0], x.why, 2, '理由與證據')); }).join('') +
          q('overall', '綜合審酌（背景、頻率、場所、動機、目的）') + q('impSelf', '五、申訴人身心影響', 2) + q('impWork', '對工作、專案、客戶或業務', 2) + q('impTeam', '對團隊或辦公室氣氛', 2) + q('impGap', '流程或權責漏洞', 2) +
          fl('六、調查結論', chips('rRes', CL.result, r.result)) + q('sugA', '七、對行為人之懲戒或處理', 2) + q('sugB', '對申訴人之保護及協助', 2) + q('sugC', '預防措施改善建議', 2), '儲存', function (el) {
          var o = { el: {}, result: rv(el, 'rRes') };
          ['summary', 'stmtA', 'stmtB', 'stmtW', 'overall', 'impSelf', 'impWork', 'impTeam', 'impGap', 'sugA', 'sugB', 'sugC'].forEach(function (k) { o[k] = val(el, 'r_' + k); });
          CL.elem.forEach(function (e) { o.el[e[0]] = { v: rv(el, 'e_' + e[0]), why: val(el, 'w_' + e[0]) }; });
          return o;
        });
        go('report', d);
      },
      send: async function () {
        var html = c.gmOk ? fl('核定人', chips('kBy', { gm: '總經理 ' + (c.gmEn || ''), self: '受理人自行核定（總經理需迴避）' }, 'gm')) : '<p>由受理人自行核定。</p>';
        var d = await form('送核定', html, '送出', function (el) { return { approver: c.gmOk ? rv(el, 'kBy') : 'self' }; });
        go('reportSend', d);
      },
      approve: async function () {
        var d = await form('核定（表 5）', fl('核定', chips('kOp', { agree: '同意調查結論', other: '意見' }, 'agree')) + fl('意見', ta('kNote', '', 3, '選「意見」時填寫')), '下一步：簽名', function (el) {
          var o = { opinion: rv(el, 'kOp'), note: val(el, 'kNote') }; if (o.opinion === 'other' && !o.note) throw new Error('請填寫意見'); return o;
        });
        if (has('rp.k') && !await doSign(c, 'rp.k', A.me && A.me.name)) return;
        go('approve', d);
      },
      extend: async function () { var d = await form('延長 1 個月', fl('延長原因（會通知申訴人）', ta('xNote', '', 3)), '確定', function (el) { var n = val(el, 'xNote'); if (!n) throw new Error('請填寫延長原因'); return { note: n }; }); go('extend', d); },
      decide: async function () {
        var res = rp && rp.result, an = String(c.data.accused || '').trim().toLowerCase();
        var acc0 = an ? (c.staff || []).filter(function (s) { return String(s.en || '').toLowerCase() === an; })[0] : null;
        var d = await form('作成決定（表 6）', fl('決定', chips('dOk', { yes: '申訴成立', no: '申訴不成立' }, res === 'yes' ? 'yes' : res ? 'no' : '')) + fl('事實', ta('dFact', '', 4)) + fl('理由', ta('dWhy', '', 4)) + fl('處理措施', ta('dMea', '', 3)) +
          fl('被申訴人（是同仁才選，會收到決定通知）', staffSel('dAcc')) + '<div id="dDlW">' + dlForm({ site: {} }, mailDef(c, 'dec', { acc: acc0 })) + '</div>', '確定並產生通知書', function (el) {
          var ok = rv(el, 'dOk'); if (!ok) throw new Error('請選擇申訴成立或不成立');
          if (!val(el, 'dFact') || !val(el, 'dWhy')) throw new Error('請填寫事實和理由');
          var a = val(el, 'dAcc');
          return dlOk(el, { ok: ok === 'yes', fact: val(el, 'dFact'), reason: val(el, 'dWhy'), measures: val(el, 'dMea'), accusedId: a === '_x' ? '' : a });
        }, function (el) {
          // 被申訴人預設帶申訴表上的姓名；換人時 Email 預設收件人、稱呼跟著換
          if (acc0) $('#dAcc', el).value = acc0.id;
          dlBind(el);
          $('#dAcc', el).onchange = function () {
            var id = this.value, p = (c.staff || []).filter(function (s) { return s.id === id; })[0];
            $('#dDlW', el).innerHTML = dlForm({ site: {} }, mailDef(c, 'dec', { acc: p }));
            dlBind(el);
          };
        });
        goMail('decide', d, 'dec');
      },
      disc: async function () { var d = await form('懲戒／處理', fl('處理內容', ta('cNote', '', 3)), '紀錄', function (el) { var n = val(el, 'cNote'); if (!n) throw new Error('請填寫處理內容'); return { note: n }; }); go('disc', d); },
      care: async function () { var d = await form('追蹤關懷（第 ' + ((f.care || []).length + 1) + ' 個月）', fl('情形', ta('cNote', '', 3, '選填：懲處是否落實、有無報復')), '紀錄', function (el) { return { note: val(el, 'cNote') }; }); go('care', d); },
      will: async function () {
        var w0 = f.will || c.data.will, o0 = f.will ? f.willOther : c.data.willOther;
        var d = await form('當事人意願', chips('wV', CL.will, w0) + '<div id="wOW"' + (w0 === 'other' ? '' : ' hidden') + ' style="margin-top:6px">' + tx('wOther', o0, '其他意願') + '</div>', '確定', function (el) {
          var v = rv(el, 'wV'); if (!v) throw new Error('請選擇');
          if (v === 'other' && !val(el, 'wOther')) throw new Error('請填寫其他意願');
          return { v: v, other: v === 'other' ? val(el, 'wOther') : '' };
        }, function (el) { $$('input[name=wV]', el).forEach(function (r) { r.onchange = function () { $('#wOW', el).hidden = rv(el, 'wV') !== 'other'; }; }); });
        go('will', d);
      },
      meetY: function () { meet('yes'); }, meetN: function () { meet('no'); },
      toCase: async function () {
        var d = await form('轉成申訴', fl('申訴人（被霸凌的同仁）', staffSel('tWho')), '建立申訴', function (el) { var w = val(el, 'tWho'); if (!w || w === '_x') throw new Error('請選擇申訴人'); return { staffId: w }; });
        var nc = await api('caseAct', { id: c.id, act: 'toCase', staffId: d.staffId });
        BM.toast('已建立申訴 ' + nc.no + '，請申訴人在表 1 簽名'); BM.go('apply/' + nc.id);
      },
      close: async function () { var d = await form(cpl ? '結案' : '結案（留存 3 年）', fl('結案說明', ta('zNote', '', 3, '選填')), '結案', function (el) { return { note: val(el, 'zNote') }; }); go('close', d); },
      appealDecide: async function () { var d = await form('申復決定', fl('申復結果', ta('zNote', '', 5)), '確定', function (el) { var n = val(el, 'zNote'); if (!n) throw new Error('請填寫申復結果'); return { note: n }; }); go('appealDecide', d); },
      memo: async function () { var d = await form('新增紀錄', fl('紀錄內容', ta('zNote', '', 5)), '紀錄', function (el) { var n = val(el, 'zNote'); if (!n) throw new Error('請填寫內容'); return { note: n }; }); go('memo', d); }
    };
    // 送達紀錄：補郵局單號、寄送日期，或加勾 Email 寄出（dk：acc／dec／iv:訪談代號）
    var dlEdit = async function (dk) {
      var tg = dk === 'acc' ? f.accept : dk === 'dec' ? f.decide : (f.ivs || []).filter(function (v) { return 'iv:' + v.id === dk; })[0];
      if (!tg) return;
      var iv0 = dk.indexOf('iv:') === 0 ? (c.staff || []).filter(function (s) { return s.id === tg.staffId; })[0] : null;
      var md0 = mailDef(c, dk, { ok: dk === 'acc' ? tg.ok : true, name: iv0 ? (c.zh && c.zh[iv0.en]) || iv0.en : tg.name, email: iv0 && iv0.email });
      var isIv = dk.indexOf('iv:') === 0;
      var dd = await form(isIv ? '送件方式' : '送達紀錄', dlForm(CaseCore.dlOf(tg), md0, isIv), '儲存', function (el) { return dlOk(el, { doc: dk }); }, dlBind);
      return goMail('deliver', dd, dk);
    };
    var meet = async function (v) {
      var d = await form(v === 'yes' ? '約談行為人' : '先不約談行為人', fl('評估理由', ta('mtNote', '', 4, v === 'yes' ? '例如：情節嚴重、需向行為人確認才能判斷、要調整職務' : '例如：證據已足、當事人擔心報復、先調整座位')), '紀錄', function (el) {
        var n = val(el, 'mtNote'); if (!n) throw new Error('請填寫評估理由'); return { v: v, note: n };
      });
      go('meet', d);
    };
    // 表 4 訪談紀錄（附表 9 訪談問題指引、告知權益與管道、提供／轉介資源：只給 HR 參考）
    // 錄音／逐字稿、受訪者提供資料可上傳附件；按「儲存並預覽」看表 4，在預覽下方簽名（受訪者簽名後內容不能再改）
    var rec4 = function (id) {
      var v = (f.ivs || []).filter(function (x) { return x.id === id; })[0], r = v.rec || {};
      var sA = sg.indexOf('iv.' + id + '.a') >= 0, lock = sA;
      var media = (r.media || []).slice(), pfiles = (r.pfiles || []).slice(), local = {};
      var guide = v.role === 'witness' ? null : GUIDE[v.role === 'accused' ? 'B' : 'A'];
      var ntc = c.kind === 'notice', canR = ntc && open && !f.rights, canS = ntc && open;
      var sec = function (t, body) { return '<details style="margin-top:8px"><summary class="small">' + t + '</summary><div class="say" style="margin-top:6px">' + body + '</div></details>'; };
      var html = (lock ? '<p class="fd-due small">受訪者已簽名，紀錄內容不能再修改。</p>' : '') +
        fl('訪談日期', '<input class="input" type="date" id="rDate" value="' + esc(r.date || String(v.when).slice(0, 10)) + '">') +
        fl('開始時間', BM.timeInput('id="rFrom"', r.from || String(v.when).slice(11, 16), { step: 5 })) + fl('結束時間', BM.timeInput('id="rTo"', r.to, { step: 5 })) +
        fl('紀錄人', tx('rRecorder', r.recorder || (A.me && A.me.name))) +
        fl('錄音／逐字稿', '<div class="att-files" id="rMedia"></div><div class="small muted" style="margin-top:4px">錄音檔（.m4a、.mp3，35 MB 以內）、語音轉文字檔（.txt）、Word、PDF；點檔名可線上聆聽、查看' + (r.file ? '<br>原檔名：' + esc(r.file) : '') + '</div>') +
        sec('告知權益與管道（念給受訪者聽）', rightsBody(c) + (canR ? '<label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="rRights">已告知</label>' : f.rights ? '<p class="cue">已於 ' + ymd(f.rights) + ' 告知</p>' : '')) +
        sec('提供／轉介資源（念給受訪者聽，勾選需要的資源）', resBody(f.res || [], canS)) +
        fl('事前告知', chips('rTold', CL.told, r.told || Object.keys(CL.told), true)) +
        '<div style="display:flex;align-items:flex-end;gap:8px;margin-bottom:6px"><label class="f" style="flex:1">問答紀錄</label>' + (lock ? '' : '<button type="button" class="btn ghost small" id="rAuto">自動整理</button>') + '</div>' +
        ta('rQa', r.qa || '', 10, '問：\n答：') +
        (guide ? '<details style="margin-top:6px"><summary class="small">表 9 訪談問題指引（HR 參考，不給受訪者）</summary><div class="small" style="margin-top:6px">' + guide.map(function (g, i) { return (i + 1) + '. ' + esc(g); }).join('<br>') + '</div></details>' : '') +
        fl('受訪者提供資料', tx('rProv', r.provided) + '<div class="att-files" id="rPfiles" style="margin-top:6px"></div>');
      var m = BM.modal('<h2>' + esc('訪談紀錄（表 4）・' + v.name) + '</h2><div class="cf-form">' + html + '</div><div class="btn-row"><button class="btn block" data-ok>' + (lock ? '預覽' : '儲存並預覽') + '</button></div>', { wide: true });
      var el = m.el;
      $('#rQa', el).maxLength = 6000;
      // 受訪者簽名後：紀錄欄位唯讀（念稿裡的勾選仍可用）
      if (lock) $$('input,select,textarea', el).forEach(function (x) { if (x.name !== 'sayR' && x.id !== 'sayOther' && x.id !== 'rRights') x.disabled = true; });
      // 附件：剛選的檔案直接用本機預覽；已存的從後端讀
      var openF = function (x) {
        if (local[x.id]) return BM.previewFile(local[x.id]);
        BM.openFile(x, function () { return BM.api('caseFile', { token: token(), id: c.id, fileId: x.id }); }, 'caseFile|' + c.id + '|' + x.id).catch(function (e) { BM.toast(e.message, true); });
      };
      var drawF = function (sel, arr, accept, use) {
        var w = $(sel, el);
        w.innerHTML = arr.map(function (x, i) { return '<span class="file-chip"><button type="button" class="fc-name" data-op="' + i + '">' + esc(x.name) + '</button>' + (lock ? '' : '<button type="button" data-rm="' + i + '" aria-label="移除">×</button>') + '</span>'; }).join('') +
          (!lock && arr.length < 10 ? '<label class="file-add">＋ 上傳檔案<input type="file" data-pick multiple hidden' + (accept ? ' accept="' + accept + '"' : '') + '></label>' : '');
        $$('[data-op]', w).forEach(function (b) { b.onclick = function () { openF(arr[+b.dataset.op]); }; });
        $$('[data-rm]', w).forEach(function (b) { b.onclick = function () { arr.splice(+b.dataset.rm, 1); drawF(sel, arr, accept, use); }; });
        var pk = $('[data-pick]', w);
        if (pk) pk.onchange = async function () {
          var list = Array.prototype.slice.call(this.files, 0, 10 - arr.length);
          for (var i = 0; i < list.length; i++) { try { var u = await upload(list[i], use, c.id); local[u.id] = list[i]; arr.push(u); } catch (e) { } }
          drawF(sel, arr, accept, use);
        };
      };
      drawF('#rMedia', media, UploadCore.accept('caseRec'), 'rec');
      drawF('#rPfiles', pfiles, UploadCore.accept('case'));
      // 自動整理：讀上傳的語音轉文字檔（.txt），整理後放進問答紀錄，可再修改
      if ($('#rAuto', el)) $('#rAuto', el).onclick = async function () {
        var t = media.filter(function (x) { return /\.txt$/i.test(x.name) || /^text\/plain/.test(x.mime); })[0];
        if (!t) return BM.toast('請先在「錄音／逐字稿」上傳語音轉文字檔（.txt）', true);
        var buf = local[t.id] ? await local[t.id].arrayBuffer() : await BM.run(async function () {
          var x = await BM.api('caseFile', { token: token(), id: c.id, fileId: t.id });
          return BM.b64Blob({ base64: x.base64, mime: 'text/plain' }).arrayBuffer();
        });
        var raw = tidyTranscript(BM.txtDecode(buf)), qa = $('#rQa', el), btn = this;
        if (!raw) return BM.toast('逐字稿沒有內容', true);
        if (qa.value.trim() && !await BM.ask('問答紀錄已有內容，要用整理結果取代嗎？', { ok: '取代' })) return;
        // 後端交給 Claude 整理成「問：／答：」；長的分段送，每段分到的字數加起來不超過 6000 字
        var parts = splitParts(raw, 5000), lim = Math.floor(6000 / parts.length) - 20, outs = [];
        btn.disabled = true;
        try {
          for (var i = 0; i < parts.length; i++) {
            btn.textContent = parts.length > 1 ? '整理中 ' + (i + 1) + '/' + parts.length + '…' : '整理中…';
            var r = await api('caseTidy', { id: c.id, role: v.role, text: parts[i], part: i + 1, parts: parts.length, limit: lim });
            outs.push(r.text);
          }
        } finally { btn.disabled = false; btn.textContent = '自動整理'; }
        var out = outs.join('\n\n');
        qa.value = out.slice(0, 6000);
        BM.toast(out.length > 6000 ? '整理結果超過 6000 字，只帶入前 6000 字，請再精簡' : '已整理好，請對照錄音檢查並修改', out.length > 6000);
      };
      var collect = function () {
        if (!val(el, 'rDate')) throw new Error('請選擇訪談日期');
        if (!val(el, 'rQa')) throw new Error('請填寫問答紀錄');
        return { ivId: id, date: val(el, 'rDate'), from: val(el, 'rFrom'), to: val(el, 'rTo'), file: r.file || '', recorder: val(el, 'rRecorder'), told: cv(el, 'rTold'), qa: val(el, 'rQa'), provided: val(el, 'rProv'), media: media, pfiles: pfiles };
      };
      // 存紀錄，再紀錄「已告知」和提供的資源
      var save = async function () {
        var d = null;
        if (!lock) { try { d = collect(); } catch (e) { BM.toast(e.message, true); return null; } }
        var c2 = d ? await api('caseAct', Object.assign({ id: c.id, act: 'ivRec' }, d)) : c;
        if ($('#rRights', el) && $('#rRights', el).checked) c2 = await api('caseAct', { id: c.id, act: 'rights' });
        var n = canS ? resPick(el) : '';
        if (n) c2 = await api('caseAct', { id: c.id, act: 'res', note: n });
        return c2;
      };
      $('[data-ok]', el).onclick = async function () {
        var c2 = await save(); if (!c2) return;
        m.close(); if (c2 !== c) BM.toast('已儲存');
        pv4(c2, id);
      };
    };
    // 表 4 預覽：受訪者看完整份紀錄後點簽名欄位簽名；簽過再點可重簽，直到「送出」（ivFin）；返回修改＝回到填寫畫面
    var pv4 = function (c2, id) {
      var s2 = c2.sigs || [], iv = ivById(c2, id), ex = [];
      var hasA = s2.indexOf('iv.' + id + '.a') >= 0, hasR = s2.indexOf('iv.' + id + '.r') >= 0;
      var sg2 = null, signAt = function (k, who) { return async function () { await doSign(c2, 'iv.' + id + '.' + k, who); A.reopen = 'pv4:' + id; again(); }; };
      if (!iv.fin) {
        sg2 = {}; sg2['iv.' + id + '.a'] = signAt('a', iv.name); sg2['iv.' + id + '.r'] = signAt('r', A.me && A.me.name);
      }
      ex.push(['返回修改', function () { A.reopen = 'rec4:' + id; again(); }]);
      if (!iv.fin && hasA && hasR) ex.push(['送出', async function () {
        if (!await BM.ask('送出後就不能再重簽，確定嗎？', { ok: '送出' })) { A.reopen = 'pv4:' + id; return again(); }
        await api('caseAct', { id: c.id, act: 'ivFin', ivId: id });
        BM.toast('訪談紀錄已送出'); again();
      }, 1]);
      showDoc(c2, { type: 't4', iv: iv }, ex, sg2);
    };
    $$('[data-k]', box).forEach(function (b) {
      b.onclick = async function () {
        var k = b.dataset.k, p = k.split(':');
        if (p[0] === 'sg') {
          var m = /^iv\.(\w+)\.(a|rcpt)$/.exec(p[1]), iv = m && ivById(c, m[1]);
          var who = p[1] === 'rec.a' ? c.applicant : iv ? iv.name : p[1] === 'dec.rcpt' || p[1] === 'acc.rcpt' ? c.applicant : p[1] === 'dec.rcpt2' ? '' : (A.me && A.me.name);
          // 受訪者／申訴人在 HR 手機上簽：先看完整份紀錄
          if (m && m[2] === 'a' && !await readThenSign(c, { type: 't4', iv: iv }, who)) return;
          if (p[1] === 'rec.a' && !await readThenSign(c, { type: 't1', t: c.createdAt }, who)) return;
          if (await doSign(c, p[1], who)) again();
          return;
        }
        if (p[0] === 'dl') return dlEdit(k.slice(3));
        if (k === 'paper') {
          var pm = BM.modal('<h2>紙本掃描檔</h2><div class="att-thumbs">' + (f.paper.files || []).map(function (x) {
            var im = /^image\//.test(x.mime);
            return '<button type="button" class="att-th ' + (im ? 'img' : 'pdf') + '" data-cf="' + esc(x.id) + '">' + (im ? '' : (/pdf/.test(x.mime) ? 'PDF' : '檔案')) + '<small>' + esc(x.name) + '</small></button>';
          }).join('') + '</div>', { wide: true });
          return bindFiles(c, pm.el);
        }
        if (p[0] === 'pr') return showDoc(c, p[1] === 't1' ? { type: 't1', t: c.createdAt } : doc(p[1]));
        if (p[0] === 'pr3') return showDoc(c, (c.docs || []).filter(function (d) { return d.type === 't3' && d.iv.id === p[1]; })[0], [['送件方式', function () { dlEdit('iv:' + p[1]); }]]);
        if (p[0] === 'pr4') return showDoc(c, { type: 't4', iv: ivById(c, p[1]) });
        if (k === 'pr6b') return showDoc(c, Object.assign({}, doc('t6'), { slot: 'dec.rcpt2' }));
        if (k === 'pv5') return showDoc(c, Object.assign({ type: 't5', process: CaseCore.process(c) }, f.report));
        if (p[0] === 'rec4') return rec4(p[1]);
        if (p[0] === 'ivDel') { if (await BM.ask('刪除這筆訪談？', { ok: '刪除' })) go('ivDel', { ivId: p[1] }); return; }
        if (H[k]) H[k]();
      };
    });
    if (A.reopen) {
      var rk = A.reopen, ro = $('[data-k="' + rk + '"]', box); A.reopen = null;
      if (/^pv4:/.test(rk)) pv4(c, rk.slice(4)); else if (ro) ro.click();
    }
  }
  // 表 9 訪談問題指引（HR 內部使用）
  var GUIDE = {
    A: ['請依時間順序說明發生了什麼事？時間、地點分別是？', '這樣的情況發生過幾次？是單一事件、近期頻繁，還是長期累積？', '對方具體說了什麼、做了什麼？哪一項言行最讓你困擾？',
      '你和對方的工作關係是什麼？對方是否在職務、考核、排班等方面對你有影響力？', '你認為這些言行和工作需要的關係是什麼？有沒有工作上的必要？',
      '這件事對你的身體、情緒或睡眠有什麼影響？是否有就醫或諮商？（如願提供證明，需書面同意）', '是否影響你的工作效率、專案進度或客戶往來？', '當時有誰在場或知道這件事？',
      '是否有 Email、對話紀錄、會議紀錄、錄音等資料可以提供？', '在這之前，你是否曾和對方或主管溝通、反映過？結果如何？', '現階段你希望公司採取哪些措施？', '還有其他想補充說明的嗎？'],
    B: ['（說明申訴事實要旨後）你對這些內容有什麼說明？', '當時的情況與背景是什麼？你這麼做（說）的工作目的或理由為何？', '你和申訴人的工作關係是什麼？你在分派工作、考核、排班上的權責範圍？',
      '類似的情況發生過幾次？', '是否有資料、紀錄或證人可以支持你的說明？', '回頭看這件事，你認為有哪些地方可以用不同的方式處理？', '還有其他想補充說明的嗎？']
  };

  // 在職證明：HR 按「開立」選公司 → 後端當場套範本（舊案件或沒設範本：HR 電腦上的 Claude 製作＝製作中）→ 已備妥 → HR 按「上傳」申請人才看得到
  function renderCert(c) {
    title(crumb(c.kind) + esc(c.no));
    var R = c.role === 'receiver', d = c.data, res = d.result && d.result.id ? d.result : null, arc = d.result && d.result.archived, dr = R && d.draft, mk = R && !dr && d.making;
    var box = $('#modApply');
    box.innerHTML = '<div class="card" style="max-width:640px"><div class="rh" style="display:flex;gap:10px;align-items:center"><b style="flex:1;font-size:16px">' +
      esc(c.title + (c.applicant ? '・' + c.applicant : '')) + '</b></div>' +
      BM.steps(c.steps) + formView(c) +
      (c.decision ? '<div class="case-dec">' + esc(c.decision) + '</div>' : '') +
      ((res || dr) ? '<div class="att-thumbs" style="margin-top:12px">' + BM.fileThumb(res || dr, 'data-res="1"') + '</div>' : '') +
      // 每半年存進 Box 後，雲端那份就刪了：只顯示存檔日期
      (arc ? '<div class="small muted" style="margin-top:12px">' + (R ? '證明已存進 Box 人員資料夾（' + esc(String(arc).replace(/-/g, '/')) + '）。' : '證明已存進 HR 檔案（' + esc(String(arc).replace(/-/g, '/')) + '），需要檔案請洽 HR。') + '</div>' : '') +
      (dr && d.draftNote ? '<div class="small muted">' + esc(d.draftNote) + '</div>' : '') +
      (R && !dr && !mk && c.status === 'submitted' ? (function () { var f = (c.history || []).filter(function (h) { return h.act === 'fail' || h.act === 'make'; }).pop(); return f && f.act === 'fail' ? '<div class="small muted">自動製作失敗：' + esc(f.note) + '</div>' : ''; })() : '') +
      (R && c.status === 'submitted' ? '<div class="btn-row">' +
        (dr ? BM.split('<button class="btn" id="ceIssue">上傳</button>', ['<button type="button" id="ceMake">重做</button>', '<button type="button" id="ceNo">不開立</button>']) :
          mk ? '<button class="btn ghost" id="ceNo">不開</button>' :
          BM.split('<button class="btn" id="ceMake">開立</button>', ['<label>上傳 PDF<input type="file" id="cePick" accept="' + UploadCore.accept('cert') + '" hidden></label>', '<button type="button" id="ceNo">不開立</button>'])) + '</div>' : '') + '</div>';    if (res || dr) $('[data-res]', box).onclick = function () {
      var f = res || dr;
      BM.openFile(f, function () { return BM.api('caseFile', { token: token(), id: c.id, fileId: f.id }); }, 'caseFile|' + c.id + '|' + f.id).catch(function (e) { BM.toast(e.message, true); });
    };
    if ($('#ceIssue', box)) $('#ceIssue', box).onclick = async function () {
      if (!await BM.ask('上傳這份在職證明？申請人就能下載。', { ok: '上傳' })) return;
      await api('caseAct', { id: c.id, act: 'issue' });
      BM.toast('已上傳');
      renderCase(c.id);
    };
    if ($('#ceMake', box)) $('#ceMake', box).onclick = function () {
      var m = BM.modal('<h2>開立在職證明</h2><label class="f">公司</label><div class="btn-row"><button class="btn" data-co="寶漾">寶漾</button><button class="btn" data-co="日龍">日龍</button></div>');
      $$('[data-co]', m.el).forEach(function (b) {
        b.onclick = async function () {
          m.close();
          var r = await api('caseAct', { id: c.id, act: 'make', company: b.dataset.co });
          BM.toast(r && r.data && r.data.draft ? '已備妥' : '製作中，好了會通知你');
          renderCase(c.id);
        };
      });
    };
    if ($('#cePick', box)) $('#cePick', box).onchange = async function () {
      var f = this.files[0];
      if (!f) return;
      if (!await BM.ask('上傳「' + f.name + '」？申請人就能下載。', { ok: '上傳' })) { this.value = ''; return; }
      var meta;
      try { meta = await upload(f, 'cert'); } catch (e) { this.value = ''; return; }
      await api('caseAct', { id: c.id, act: 'issue', file: meta });
      BM.toast('已上傳');
      renderCase(c.id);
    };
    if ($('#ceNo', box)) $('#ceNo', box).onclick = async function () {
      var m = BM.modal('<h2>不開立</h2><label class="f" for="ceWhy">原因</label><textarea class="input" id="ceWhy" rows="4" maxlength="1000"></textarea><div class="btn-row"><button class="btn block" id="ceWhyOk">確定</button></div>');
      $('#ceWhyOk', m.el).onclick = async function () {
        var why = $('#ceWhy', m.el).value.trim();
        if (!why) return BM.toast('請填寫原因', true);
        m.close();
        await api('caseAct', { id: c.id, act: 'reject', note: why });
        BM.toast('已更新');
        renderCase(c.id);
      };
    };
  }

  BM.modules = BM.modules || {};
  BM.modules.apply = {
    mount: mount,
    // 預先載入（登入後閒置時，由 shell.js 呼叫）
    warm: function (me) { BM.warm(listKey(me), function () { return BM.api('caseList', { token: token() }); }); }
  };
})();
