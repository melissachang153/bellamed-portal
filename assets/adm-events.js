/* 管理中心：醫學會（活動、參加紀錄、設定）與人員。由 shell.js 掛到管理中心。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  var D = null; // adminData
  var S = { tab: 'events', year: String(new Date().getFullYear()) };
  var REG = ['北', '中', '南'];
  var ALL_TABS = [['events', '活動'], ['records', '參加紀錄'], ['staff', '人事卡'], ['settings', '醫學會設定']];

  function token() { return BM.store('adminToken'); }
  function call(action, data) {
    return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); });
  }
  function logout() { BM.logout(); }
  function alive() { return !!document.getElementById('admEvents'); } // 已切換到別的頁面就不要再畫

  // 掛載：tabs 是要顯示的分頁（例如只顯示人員）；tab 是一開始的分頁
  async function mount(root, tabs, tab, opts) {
    S.setMode = (opts && opts.setMode) || 'events';
    var list = ALL_TABS.filter(function (t) { return tabs.indexOf(t[0]) >= 0; });
    root.innerHTML = '<div id="admEvents"><div id="verWarn" class="notice" hidden></div>' +
      (list.length > 1 ? '<nav class="tabs sub" id="tabs">' + list.map(function (t) {
        return '<button data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</nav>' : '<nav id="tabs" hidden></nav>') + '<div class="mod-body">' +
      ALL_TABS.map(function (t) { return '<div id="tab-' + t[0] + '" hidden></div>'; }).join('') + '</div></div>';
    $$('#tabs button').forEach(function (b) { b.onclick = function () { switchTab(b.dataset.tab); }; });
    S.tab = tab && tabs.indexOf(tab) >= 0 ? tab : (tabs.indexOf(S.tab) >= 0 ? S.tab : list[0][0]);
    switchTab(S.tab, true);
    await reload();
  }
  // 有暫存就先顯示，再背景更新；操作後直接用伺服器回傳的最新資料
  async function reload(data) {
    if (data) { D = data; BM.cache('adminData2', D); render(); return; }
    await BM.swr('adminData2', function () { return BM.api('adminData', { token: token() }); }, function (d) { D = d; render(); });
  }
  // 設定類操作：先在畫面上生效，背景送出；失敗就還原並提示
  function saveD(what, ok, change, action, data) {
    var old = D;
    BM.save({
      what: what, ok: ok, key: 'adm',
      apply: function () { var nx = JSON.parse(JSON.stringify(old)); change(nx); D = nx; BM.cache('adminData2', D); render(); return function () { D = old; BM.cache('adminData2', old); render(); }; },
      send: function () { return BM.api(action, Object.assign({ token: token() }, data || {})); },
      done: function (d) { D = d; BM.cache('adminData2', d); BM.quietApply(render, 'adm'); }
    });
  }
  function evSet(id, f) { return function (d) { d.events.forEach(function (x) { if (x.id === id) f(x); }); }; }
  function render() {
    if (!D || !alive()) return;
    // 網頁和後端版本不一致時提醒（代表其中一邊還沒更新）
    var vw = document.getElementById('verWarn');
    var bv = D.settings.backendVersion || '';
    var older = !bv || bv.localeCompare(BM.VERSION, 'en', { numeric: true }) < 0;
    vw.hidden = bv === BM.VERSION;
    vw.innerHTML = '⚠️ 版本不一致：網頁 v' + esc(BM.VERSION) + '，後端 ' + (bv ? 'v' + esc(bv) : '是舊版') + '。' +
      (older ? '請到 Apps Script 貼上最新的後端程式並部署新版本。' : '請把最新的 portal 資料夾上傳到 GitHub。');
    if (S.tab === 'events') renderEvents();
    if (S.tab === 'records') renderRecords();
    if (S.tab === 'staff') renderStaff();
    if (S.tab === 'settings') renderSettings();
  }
  function switchTab(t, noRender) {
    S.tab = t;
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === t); });
    ALL_TABS.forEach(function (x) { $('#tab-' + x[0]).hidden = x[0] !== t; });
    if (!noRender) render();
    window.scrollTo(0, 0);
  }
  function staffName(id) {
    var s = D.staff.filter(function (x) { return x.id === id; })[0];
    return s ? s.name + ' ' + s.enName : id;
  }

  // ======================= 活動 =======================
  function statusBadge(e) {
    var b = [];
    if (e.status === 'draft') b.push('<span class="badge gray">草稿</span>');
    if (e.status === 'published') b.push('<span class="badge">已公開</span>');
    if (e.status === 'cancelled') b.push('<span class="badge bad">已取消</span>');
    if (e.status !== 'draft' && e.dirty) b.push('<span class="badge warn">★ 待推播</span>');
    else if (e.pushedAt) b.push('<span class="badge gray">已推播</span>');
    return b.join(' ');
  }
  // 管理者看到的活動清單：卡片內容和一般同事一樣，下面多一列管理按鈕；草稿另外一區，已結束的收起來
  function renderEvents() {
    var today = BM.today();
    var ended = function (e) { return e.dates.length && e.dates[e.dates.length - 1] < today; };
    var upcoming = D.events.filter(function (e) { return !ended(e) && e.status !== 'draft'; }).reverse();
    var drafts = D.events.filter(function (e) { return !ended(e) && e.status === 'draft'; }).reverse();
    var thisYear = today.slice(0, 4);
    var past = D.events.filter(function (e) { return ended(e) && e.dates[0].slice(0, 4) === thisYear; });
    var mineOf = function (e) { return BM.modules.events && BM.modules.events.mineOf ? BM.modules.events.mineOf(e.id) : []; };
    var canReg = function (e) { return e.status === 'published' && !ended(e); };
    var mineLine = function (e) {
      var m = canReg(e) ? mineOf(e) : [];
      return m.length ? '<div class="adm-row"><span class="mine mine-line">✓ 已報名 ' + esc(m.map(function (k) { var p = k.split('|'); return p[0].slice(5).replace('-', '/') + ' ' + BM.sess(p[1]); }).join('、')) + '</span></div>' : '';
    };
    var meta = function (e) {
      var rows = [['日期', e.dates.length ? BM.fmtRange(e.dates) : '待定'], ['主辦', e.host], ['地點', e.location]].filter(function (r) { return r[1]; });
      return rows.map(function (r) { return '<div>' + r[0] + '：' + esc(r[1]) + '</div>'; }).join('');
    };
    var card = function (e) {
      var more = (canReg(e) ? '<button data-act="reg" data-id="' + e.id + '">' + (mineOf(e).length ? '修改報名' : '報名') + '</button>' : '') +
        '<button data-act="regs" data-id="' + e.id + '">報名名單（' + e.regCount + '）</button>' +
        (e.status === 'draft' ? '<button data-act="publish" data-id="' + e.id + '">公開</button>' : '') +
        '<button data-act="edit" data-id="' + e.id + '">編輯</button>' + (e.status === 'published' ? '<button data-act="draft" data-id="' + e.id + '">撤回</button><button data-act="cancel" data-id="' + e.id + '">取消活動</button>' : '') +
        (e.status === 'cancelled' ? '<button data-act="publish" data-id="' + e.id + '">恢復公開</button>' : '') +
        '<button class="d" data-act="delete" data-id="' + e.id + '">刪除</button>';
      return '<div class="card ev-adm' + (e.status === 'draft' ? ' draft' : '') + '">' +
        '<div class="ev-top"><a href="#" class="ev-open" data-open="' + e.id + '"><b class="ev-name">' + esc(e.name) + '</b></a>' +
        '<span class="more-wrap">' + BM.ibtn('edit', 'data-more', 'small', '修改') + '<span class="more-pop" hidden>' + more + '</span></span></div>' +
        '<div class="ev-meta">' + meta(e) + '</div>' +
        '<div class="ev-foot"><span class="small muted">已報名 ' + e.regCount + ' 人' + (e.suggested !== '' ? '／建議 ' + esc(e.suggested) + ' 人' : '') + '</span>' + statusBadge(e) + '</div>' + mineLine(e) + '</div>';
    };
    var box = $('#tab-events');
    box.innerHTML =
      '<div class="adm-bar"><div class="section-title" style="flex:1;margin:0">即將舉行</div></div>' +
      (upcoming.length ? upcoming.map(card).join('') : '<div class="card empty">尚無活動</div>') +
      (drafts.length ? '<div class="section-title">草稿</div>' + drafts.map(card).join('') : '') +
      (past.length ? '<details><summary class="section-title" style="cursor:pointer">' + thisYear + ' 已結束（' + past.length + '）</summary>' + past.map(card).join('') + '</details>' : '');
    var head = $('#content .page-head');
    if (S.tab === 'events' && head) { // 已經換到別的分頁就不放
      if (!$('#newEv', head)) head.insertAdjacentHTML('beforeend', '<button class="btn" id="newEv">＋ 新增</button>');
      $('#newEv', head).onclick = function () { openEditor(null); };
    }
    $$('[data-act]', box).forEach(function (b) {
      b.onclick = async function (ev) {
        var hide = function () { $$('.more-pop', box).forEach(function (p) { p.hidden = true; }); };
        if (b.dataset.act !== 'regs') { hide(); return eventAction(b.dataset.act, b.dataset.id); }
        ev.stopPropagation(); // 報名名單要等資料：選單先開著顯示「讀取中…」，名單出來再關
        try { await eventAction('regs', b.dataset.id); } finally { hide(); }
      };
    });
    $$('[data-more]', box).forEach(function (b) {
      b.onclick = function (ev) {
        ev.stopPropagation();
        var pop = b.nextElementSibling, open = pop.hidden;
        $$('.more-pop', box).forEach(function (p) { p.hidden = true; });
        pop.hidden = !open;
      };
    });
    document.addEventListener('click', function () { $$('.more-pop', box).forEach(function (p) { p.hidden = true; }); });
    // 點活動名稱：打開和一般同事一樣的活動內容（可以報名）
    $$('[data-open]', box).forEach(function (a) {
      a.onclick = function (ev) { ev.preventDefault(); if (BM.modules.events && BM.modules.events.openEvent) BM.modules.events.openEvent(a.dataset.open); };
    });
  }
  async function eventAction(act, id) {
    var e = D.events.filter(function (x) { return x.id === id; })[0];
    if (act === 'reg') return BM.modules.events.openEvent(id, function () { if (document.getElementById('tab-events')) renderEvents(); });
    if (act === 'edit') return openEditor(e);
    if (act === 'regs') return openRegs(e);
    if (act === 'publish') saveD('公開「' + e.name + '」', '已公開，員工可以報名了', evSet(id, function (x) { x.status = 'published'; }), 'setEventStatus', { id: id, status: 'published' });
    if (act === 'draft') {
      if (!await BM.ask('確定撤回「' + e.name + '」？\n撤回後變回草稿，員工看不到這個活動，也不能報名。', { ok: '撤回', cancel: '返回' })) return;
      saveD('撤回「' + e.name + '」', '已撤回，改回草稿', evSet(id, function (x) { x.status = 'draft'; }), 'setEventStatus', { id: id, status: 'draft' });
    }
    if (act === 'cancel') {
      if (!await BM.ask('確定取消「' + e.name + '」？\n取消後此活動的報名不會計入次數，下次推播會標示〔已取消〕。', { ok: '取消活動', cancel: '返回', danger: true })) return;
      saveD('取消「' + e.name + '」', '已取消活動', evSet(id, function (x) { x.status = 'cancelled'; }), 'setEventStatus', { id: id, status: 'cancelled' });
    }
    if (act === 'delete') {
      if (!await BM.ask('確定刪除「' + e.name + '」？\n\n刪除後活動會整個消失' + (e.regCount ? '，' + e.regCount + ' 人的報名紀錄也會一起刪除' : '') +
        '，無法復原，也不會通知群組。\n（如果要讓大家知道活動取消，請改用「取消活動」）', { ok: '刪除', cancel: '返回' })) return;
      await reload(await call('deleteEvent', { id: id }));
      BM.toast('已刪除');
    }
  }

  // 附件清單：舊的海報排第一個（海報已併入附件）
  function evFiles(e) {
    return (e.poster ? [{ id: e.poster, name: '活動海報', mime: 'image/jpeg', poster: true }] : []).concat(e.attachments || []);
  }
  function isImg(a) { return /^image\//.test(a.mime || ''); }

  function meetRowHtml(d, m) {
    m = m || { mode: 'all', all: '' };
    var name = 'mt_' + d;
    return '<div class="card" style="padding:10px;margin:6px 0" data-mt="' + d + '">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="flex:1">' + BM.fmtDate(d) + '</b>' +
      '<label class="chk' + (m.mode !== 'region' ? ' on' : '') + '"><input type="radio" name="' + name + '" value="all"' + (m.mode !== 'region' ? ' checked' : '') + '>全區相同</label>' +
      '<label class="chk' + (m.mode === 'region' ? ' on' : '') + '"><input type="radio" name="' + name + '" value="region"' + (m.mode === 'region' ? ' checked' : '') + '>北中南不同</label></div>' +
      '<div class="mt-all" ' + (m.mode === 'region' ? 'hidden' : '') + '><label class="f">全區集合時間</label>' + BM.timeInput('data-r="all" aria-label="全區集合時間"', m.all, { step: 5, clear: true }) + '</div>' +
      '<div class="mt-reg row3" ' + (m.mode === 'region' ? '' : 'hidden') + '>' + REG.map(function (r) {
        return '<div><label class="f">' + r + '區</label>' + BM.timeInput('data-r="' + r + '" aria-label="' + r + '區集合時間"', m[r], { step: 5, clear: true }) + '</div>';
      }).join('') + '</div></div>';
  }

  // 一區一張卡片（標題＋內容）；放在 .rp-form 裡會自動編號（和申請報修同一套樣式）
  function sec(t, body) { return '<div class="card rp-sec"><div class="rp-sh">' + t + '</div>' + body + '</div>'; }

  function openEditor(e) {
    var isNew = !e;
    e = e || { name: '', dates: [], location: '', host: '', suggested: '', dress: '商務', meetPlace: '', meetTimes: {}, notes: '', poster: '', attachments: [] };
    var dates = e.dates.slice();
    var mt = JSON.parse(JSON.stringify(e.meetTimes || {}));

    var m = BM.modal('<h2>' + (isNew ? '新增活動' : '編輯活動') + '</h2>' +
      '<div class="rp-form ev-edit">' +
      sec('活動', '<div class="rp-grid rp-g3">' +
        '<div class="ev-w2"><label class="f">活動名稱 *</label><input class="input" id="eName" value="' + esc(e.name) + '"></div>' +
        '<div><label class="f">主辦</label><input class="input" id="eHost" value="' + esc(e.host) + '" placeholder="例如：高醫"></div>' +
        '<div><label class="f">地點</label><input class="input" id="eLoc" value="' + esc(e.location) + '"></div>' +
        '<div><label class="f">服裝</label><input class="input" id="eDress" value="' + esc(e.dress) + '"></div>' +
        '<div><label class="f">建議名額</label><input class="input" id="eSug" type="number" min="0" inputmode="numeric" value="' + esc(e.suggested) + '"></div></div>') +
      sec('日期與集合', '<label class="f">日期（可多天）</label><div id="dateList"></div>' +
        '<div class="date-range"><div><span class="small muted">開始</span><input class="input" type="date" id="dateFrom"></div>' +
        '<div><span class="small muted">結束（單日可不填）</span><input class="input" type="date" id="dateTo"></div>' +
        '<button class="btn ghost" id="dateAddBtn">加入</button></div>' +
        '<p class="small muted" style="margin:4px 0 0">可以直接輸入日期或點日曆選取。加入後，不需要的日子可以按 ✕ 移除。</p>' +
        '<label class="f">集合地點</label><input class="input" id="eMeetPlace" value="' + esc(e.meetPlace) + '">' +
        '<label class="f">集合時間（每天）</label><div id="mtList"></div>') +
      sec('說明與附件', '<label class="f">其他說明</label><textarea class="input" id="eNotes">' + esc(e.notes) + '</textarea><div id="fileBox"></div>') +
      (e.status === 'cancelled'
        ? '<div class="rp-send"><button class="btn" data-save="keep">儲存（此活動已取消）</button></div>'
        : sec('公開', '<label class="f">公開方式</label><div class="rp-opts">' +
          '<label class="rp-ck"><input type="checkbox" id="pubNews">系統公告</label>' +
          '<label class="rp-ck"><input type="checkbox" id="pubLine">LINE</label></div>') +
          '<div class="rp-send">' + (!isNew && e.status === 'published'
            ? '<button class="btn" data-save="published">儲存</button>' // 已公開：只能儲存，不能改回草稿
            : BM.split('<button class="btn" data-save="published">公開</button>', ['<button type="button" data-save="draft">存成草稿</button>'])) + '</div>') + '</div>', { wide: true });
    var root = m.el;
    $$('#pubNews, #pubLine', root).forEach(function (c) { c.onchange = function () { c.parentElement.classList.toggle('on', c.checked); }; });

    function collectMt() {
      $$('#mtList [data-mt]', root).forEach(function (box) {
        var d = box.dataset.mt;
        var mode = $('input[type=radio]:checked', box).value;
        var o = { mode: mode };
        if (mode === 'all') o.all = $('[data-r=all]', box).value;
        else REG.forEach(function (r) { o[r] = $('[data-r="' + r + '"]', box).value; });
        mt[d] = o;
      });
    }
    function drawDates() {
      collectMt();
      dates.sort();
      $('#dateList', root).innerHTML = dates.length ? dates.map(function (d) {
        return '<span class="chk on" style="margin:0 6px 6px 0">' + BM.fmtDate(d) + ' <a href="#" data-del="' + d + '" aria-label="移除">✕</a></span>';
      }).join('') : '<div class="small muted">尚未設定日期</div>';
      $$('[data-del]', root).forEach(function (a) {
        a.onclick = function (ev) { ev.preventDefault(); dates = dates.filter(function (x) { return x !== a.dataset.del; }); drawDates(); };
      });
      $('#mtList', root).innerHTML = dates.length ? dates.map(function (d) { return meetRowHtml(d, mt[d]); }).join('') : '<div class="small muted">設定日期後即可填寫</div>';
      $$('#mtList [data-mt]', root).forEach(function (box) {
        $$('input[type=radio]', box).forEach(function (r) {
          r.onchange = function () {
            $$('input[type=radio]', box).forEach(function (x) { x.parentElement.classList.toggle('on', x.checked); });
            $('.mt-all', box).hidden = r.value !== 'all';
            $('.mt-reg', box).hidden = r.value === 'all';
          };
        });
      });
    }
    function drawFiles() {
      var box = $('#fileBox', root);
      if (!e.id) { box.innerHTML = '<div class="notice">儲存一次後，就可以上傳附件（也可以用 LINE 官方帳號的「上傳活動附件」）。</div>'; return; }
      var files = evFiles(e);
      box.innerHTML = '<label class="f">附件</label>' +
        (files.length ? files.map(function (a) {
          return '<div class="list-item" style="margin-bottom:6px">' +
            (isImg(a) ? '<img src="' + BM.img(a.id, 120) + '" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:6px">' : '') +
            '<div class="grow">📎 <button type="button" class="link-btn ev-file" data-evf="' + esc(a.id) + '" data-nm="' + esc(a.name) + '" data-mt="' + esc(a.mime || '') + '">' + esc(a.name) + '</button></div>' +
            BM.ibtn('delete', 'data-rm="' + (a.poster ? 'poster' : a.id) + '"', 'small', '移除') + '</div>';
        }).join('') : '<div class="small muted">尚無附件</div>') +
        '<label class="btn small ghost" style="margin-top:6px">上傳附件<input type="file" id="upAtt" accept="' + UploadCore.accept('event') + '" hidden></label>';
      $$('[data-evf]', box).forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.evf;
          BM.openFile({ name: b.dataset.nm, mime: b.dataset.mt }, function () { return BM.api('eventFile', { token: token(), fileId: id }); }, 'eventFile|' + id)
            .catch(function (err) { BM.toast(err.message, true); });
        };
      });
      $('#upAtt', root).onchange = function () { var f = this.files[0]; this.value = ''; upload(f, 'attachment'); };
      $$('[data-rm]', root).forEach(function (b) {
        b.onclick = async function () {
          if (!await BM.ask('確定移除？')) return;
          var kind = b.dataset.rm === 'poster' ? 'poster' : 'attachment';
          D = await call('removeFile', { eventId: e.id, kind: kind, fileId: b.dataset.rm });
          refreshFromD();
        };
      });
    }
    function refreshFromD() {
      var fresh = D.events.filter(function (x) { return x.id === e.id; })[0];
      if (fresh) { e.poster = fresh.poster; e.attachments = fresh.attachments; }
      drawFiles();
      render();
    }
    async function upload(file, kind) {
      if (!file) return;
      try { await BM.checkFile(file, 'event'); } catch (err) { return; }
      var b64 = await new Promise(function (res, rej) {
        var r = new FileReader();
        r.onload = function () { res(String(r.result).split(',')[1]); };
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      D = await call('uploadFile', { eventId: e.id, kind: kind, name: file.name, mimeType: BM.mimeOf(file), base64: b64 });
      BM.toast('已上傳');
      refreshFromD();
    }

    // 加入單日或一段日期（開始～結束，每一天都加入）
    $('#dateFrom', root).onchange = function () {
      if (!$('#dateTo', root).value || $('#dateTo', root).value < this.value) $('#dateTo', root).min = this.value;
    };
    $('#dateAddBtn', root).onclick = function () {
      var a = $('#dateFrom', root).value, b = $('#dateTo', root).value || a;
      if (!a) return BM.toast('請先選擇開始日期', true);
      if (b < a) { var t = a; a = b; b = t; }
      var p = a.split('-'), cur = new Date(+p[0], +p[1] - 1, +p[2]), n = 0;
      while (n < 31) {
        var d = cur.getFullYear() + '-' + String(cur.getMonth() + 1).padStart(2, '0') + '-' + String(cur.getDate()).padStart(2, '0');
        if (d > b) break;
        if (dates.indexOf(d) < 0) dates.push(d);
        cur.setDate(cur.getDate() + 1);
        n++;
      }
      if (n >= 31) BM.toast('一次最多加入 31 天', true);
      $('#dateFrom', root).value = '';
      $('#dateTo', root).value = '';
      drawDates();
    };
    // 草稿：只存檔。公開：存檔後照「公開方式」發系統公告、預覽 LINE（發到正式群組）
    async function save(mode) {
      var toNews = mode === 'published' && !!$('#pubNews', root) && $('#pubNews', root).checked;
      var toLine = mode === 'published' && !!$('#pubLine', root) && $('#pubLine', root).checked;
      collectMt();
      var payload = {
        id: e.id || '', name: $('#eName', root).value.trim(), dates: dates, location: $('#eLoc', root).value,
        host: $('#eHost', root).value, suggested: $('#eSug', root).value, dress: $('#eDress', root).value,
        meetPlace: $('#eMeetPlace', root).value, meetTimes: mt, notes: $('#eNotes', root).value
      };
      if (!payload.name) return BM.toast('請至少填寫活動名稱', true);
      if (mode === 'draft' && e.status === 'published' && !await BM.ask('改成草稿後，員工就看不到這個活動，也不能報名。確定？')) return;
      if (toLine && !dates.length) return BM.toast('LINE 推播前請先設定日期', true);
      var status = mode === 'keep' ? undefined : mode;
      var data = await call('saveEvent', { event: payload, status: status, toNews: toNews });
      if (toNews) BM.refresh('news', function () { return BM.api('newsList', { token: BM.store('staffToken') }); });
      await reload(data);
      var saved = D.events.filter(function (x) { return x.id === data.savedId; })[0];
      if (saved) e = saved;
      BM.toast(mode === 'draft' ? '已存成草稿' : mode === 'published' ? '已公開' + (toNews ? '，並發布公告' : '') : '已儲存');
      if (toLine) { m.close(); openPush(e.id); return; }
      if (mode === 'draft' && isNew) { isNew = false; drawFiles(); return; } // 新草稿：留在畫面上，方便接著上傳附件
      m.close();
    }
    $$('[data-save]', root).forEach(function (b) { b.onclick = function () { save(b.dataset.save); }; });
    drawDates();
    drawFiles();
  }

  async function openRegs(e) {
    var regs = await call('eventRegs', { eventId: e.id });
    var active = D.staff.filter(function (s) { return s.active; });
    var locked = D.settings.lockedYears;
    function has(sid, d, s) { return regs.some(function (r) { return r.staffId === sid && r.date === d && r.session === s; }); }
    function draw() {
      var total = {};
      regs.forEach(function (r) { total[r.staffId] = (total[r.staffId] || 0) + 0.5; });
      return '<h2>報名名單：' + esc(e.name) + '</h2>' +
        '<p class="small muted" style="margin:0">勾選或取消就會直接修改（管理員手動修正，立即生效）。</p>' +
        (e.dates.some(function (d) { return locked.indexOf(d.slice(0, 4)) >= 0; }) ? '<div class="notice">此活動所屬年度已鎖定，無法修改。</div>' : '') +
        '<div class="scroll-x"><table class="grid"><thead><tr><th>員工</th>' +
        e.dates.map(function (d) { return '<th colspan="2">' + BM.fmtDate(d, false) + '</th>'; }).join('') + '<th>次數</th></tr><tr><th></th>' +
        e.dates.map(function () { return '<th>上</th><th>下</th>'; }).join('') + '<th></th></tr></thead><tbody>' +
        active.map(function (s) {
          return '<tr><td style="white-space:nowrap">' + esc(s.enName || s.name) + '</td>' +
            e.dates.map(function (d) {
              return ['AM', 'PM'].map(function (x) {
                return '<td><input type="checkbox" style="width:20px;height:20px;accent-color:#1f6f50" data-s="' + s.id + '" data-d="' + d + '" data-x="' + x + '"' + (has(s.id, d, x) ? ' checked' : '') + '></td>';
              }).join('');
            }).join('') + '<td>' + (total[s.id] || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    var m = BM.modal(draw(), { wide: true, onClose: reload });
    function bind() {
      $$('input[data-s]', m.el).forEach(function (c) {
        c.onchange = function () {
          var on = c.checked, q = { eventId: e.id, staffId: c.dataset.s, date: c.dataset.d, session: c.dataset.x, on: on };
          BM.save({
            what: '報名名單', ok: false,
            apply: function () { return function () { if (c.isConnected) c.checked = !on; }; },
            send: function () { return BM.api('setReg', Object.assign({ token: token() }, q)); },
            done: function (r) {
              regs = r;
              if (!m.el.isConnected) return;
              var inner = m.el.querySelector('.modal-x');
              m.el.innerHTML = '';
              m.el.appendChild(inner);
              m.el.insertAdjacentHTML('beforeend', draw());
              bind();
            }
          });
        };
      });
    }
    bind();
  }

  // ---------- LINE 推播（編輯活動按「公開」且勾 LINE 時）----------
  // 先預覽，確定才發到正式群組；即將舉行的全部推播，勾選的標 ★（預設：這次的活動＋待推播的）
  async function openPush(id) {
    var p = await call('previewPush');
    p.target = 'main';
    if (!p.items.some(function (x) { return x.id === id; })) return BM.toast('這個活動已結束或沒有日期，不能推播', true);
    var stars = p.items.filter(function (x) { return x.id === id || p.starIds.indexOf(x.id) >= 0; }).map(function (x) { return x.id; });
    var targetName = '正式群組';
    function text() {
      var lines = ['【活動更新】', ''];
      p.items.forEach(function (e) {
        lines.push((stars.indexOf(e.id) >= 0 ? '★' : '') + BM.fmtRange(e.dates) + ' ' + e.name + (e.host ? '（' + e.host + '主辦）' : '') + (e.status === 'cancelled' ? '〔已取消〕' : ''));
      });
      return lines.join('\n');
    }
    var m = BM.modal('<h2>LINE 推播預覽</h2>' +
      '<label class="f">打 ★ 的活動</label><div id="pItems"></div>' +
      '<label class="f">推播內容</label><div class="preview" id="pText"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="pTest">推播測試</button><button class="btn danger" id="pSend" style="flex:1">推播到' + targetName + '</button></div>');
    function draw() {
      $('#pItems', m.el).innerHTML = p.items.map(function (e) {
        var on = stars.indexOf(e.id) >= 0;
        return '<label class="chk' + (on ? ' on' : '') + '" style="display:flex;margin-bottom:6px;border-radius:10px"><input type="checkbox" data-id="' + e.id + '"' + (on ? ' checked' : '') + '>' +
          '<span>' + esc(BM.fmtRange(e.dates) + ' ' + e.name) + (e.status === 'cancelled' ? ' 〔已取消〕' : '') + '</span></label>';
      }).join('');
      $$('#pItems input', m.el).forEach(function (c) {
        c.onchange = function () {
          if (c.checked) stars.push(c.dataset.id); else stars = stars.filter(function (x) { return x !== c.dataset.id; });
          draw();
        };
      });
      $('#pText', m.el).textContent = text();
    }
    draw();
    $('#pTest', m.el).onclick = async function () {
      var r = await call('pushUpdate', { starIds: stars, target: 'test' });
      BM.toast('已推播到' + r.sentTo);
    };
    $('#pSend', m.el).onclick = async function () {
      if (!await BM.ask('確定推播到「' + targetName + '」？')) return;
      var r = await call('pushUpdate', { starIds: stars, target: p.target });
      BM.toast('已推播到' + r.sentTo);
      m.close();
      reload(r.data);
    };
  }

  // ======================= 參加紀錄 =======================
  async function renderRecords() {
    var box = $('#tab-records');
    box.innerHTML = BM.yearSelect(S.year, 'ry') + '<div id="rl"></div>' +
      '<p class="small muted">要手動修改某人的次數：到「活動」→ 該活動的「報名名單」勾選/取消。</p>';
    $('#ry').onchange = function () { S.year = this.value; renderRecords(); };
    var year = S.year;
    await BM.swr('arec_' + year, function () { return BM.api('adminRecords', { token: token(), year: year }); }, function (rec) {
      if (S.year !== year || !$('#rl')) return;
      $('#rl').innerHTML = BM.recordsHead(rec) + '<div id="rt"></div>';
      BM.recordsTable($('#rt'), rec);
    });
  }

  // ======================= 員工 =======================
  // 狀態篩選（預設只看在職）與排序（姓名／地區，再點一次反向）
  var STAFF_VIEW = { filter: 'active', key: 'name', dir: 1 };
  var REG_ORDER = { '北': 1, '中': 2, '南': 3 };
  function renderStaff() {
    var box = $('#tab-staff');
    var nActive = D.staff.filter(function (s) { return s.active; }).length;
    var nOff = D.staff.length - nActive;
    var list = D.staff.filter(function (s) {
      return STAFF_VIEW.filter === 'all' ? true : STAFF_VIEW.filter === 'active' ? s.active : !s.active;
    });
    var byName = function (a, b) { return String(a.enName || a.name).localeCompare(String(b.enName || b.name), 'en', { sensitivity: 'base' }); };
    list.sort(function (a, b) {
      if (STAFF_VIEW.key === 'region') return ((REG_ORDER[a.region] || 9) - (REG_ORDER[b.region] || 9)) * STAFF_VIEW.dir || byName(a, b);
      return byName(a, b) * STAFF_VIEW.dir;
    });
    var th = function (key, label) {
      var on = STAFF_VIEW.key === key;
      return '<th class="sortable' + (on ? ' on' : '') + '" data-ssort="' + key + '" role="button" tabindex="0">' + label +
        (on ? (STAFF_VIEW.dir > 0 ? ' ▲' : ' ▼') : ' <span class="sort-hint">▲▼</span>') + '</th>';
    };
    var seg = [['active', '在職 ' + nActive], ['off', '停用 ' + nOff], ['all', '全部']];
    // 新增放在頁面標題右邊
    $('#setAct').innerHTML = BM.split('<button class="btn" id="addStaff">＋ 新增</button>',
      ['<a href="' + esc(D.settings.staffSheetUrl) + '" target="_blank" rel="noopener">開啟人員主檔</a>']);
    box.innerHTML = BM.tabs(seg, STAFF_VIEW.filter, 'sf') +
      '<div class="card scroll-x" style="padding:0"><table class="grid"><thead><tr>' + th('name', '姓名') + th('region', '地區') +
      '<th>角色</th><th>狀態</th><th></th></tr></thead><tbody>' +
      (list.length ? '' : '<tr><td colspan="5" class="muted">沒有資料</td></tr>') +
      list.map(function (s) {
        return '<tr><td>' + esc([s.name, s.enName].filter(Boolean).join(' ')) + '</td><td>' + esc(s.region || '—') + '</td><td style="white-space:nowrap">' +
          (s.admin ? '管理員' : s.role === 'manager' ? '主管' : s.role === 'finance' ? '財務' : '職員') +
          '</td><td>' +
          (/^A\d{3}$/.test(s.id) ? '<span class="badge gray">非正式</span> ' : '') +
          (s.active ? '<span class="badge">在職</span>' : '<span class="badge gray">停用</span>') +
          (s.active && s.mustChange ? ' <span class="badge warn">尚未設定密碼</span>' : '') +
          (s.locked ? ' <span class="badge bad">🔒 鎖定中</span>' : '') + '</td>' +
          '<td style="white-space:nowrap">' + BM.ibtn('edit', 'data-edit="' + s.id + '"', 'small') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    $('#addStaff').onclick = function () { staffEditor(null); };
    $$('[data-sf]', box).forEach(function (b) { b.onclick = function () { STAFF_VIEW.filter = b.dataset.sf; renderStaff(); }; });
    $$('[data-ssort]', box).forEach(function (h) {
      var go = function () {
        var k = h.dataset.ssort;
        if (STAFF_VIEW.key === k) STAFF_VIEW.dir = -STAFF_VIEW.dir; else { STAFF_VIEW.key = k; STAFF_VIEW.dir = 1; }
        renderStaff();
      };
      h.onclick = go;
      h.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
    $$('[data-edit]', box).forEach(function (b) {
      b.onclick = function () { staffEditor(D.staff.filter(function (s) { return s.id === b.dataset.edit; })[0]); };
    });
  }
  function staffEditor(s) {
    var isNew = !s, YEAR = String(new Date().getFullYear());
    s = s || { id: '', name: '', enName: '', region: '北', dept: '業務', birthday: '', active: true, note: '', role: 'staff' };
    var isTemp = /^A\d{3}$/.test(s.id);
    var pwLabel = function (t) { return t ? '預設密碼（4 碼數字）' : '生日（MMDD，作為預設密碼）'; };
    var cap = function (attrs, on, text) { return '<label class="rp-ck' + (on ? ' on' : '') + '"><input ' + attrs + (on ? ' checked' : '') + '>' + text + '</label>'; };
    var radios = function (name, opts, cur) {
      return '<div class="rp-opts">' + opts.map(function (o) { return cap('type="radio" name="' + name + '" value="' + o[0] + '"', o[0] === cur, o[1]); }).join('') + '</div>';
    };
    var fld = function (label, body, id) { return '<div class="rp-f"><label class="f"' + (id ? ' id="' + id + '"' : '') + '>' + label + '</label>' + body + '</div>'; };
    var inp = function (id, v, attrs) { return '<input class="input" id="' + id + '" value="' + esc(v || '') + '"' + (attrs ? ' ' + attrs : '') + '>'; };
    var sec = function (t, texts, opts) { // 一區一張卡片：文字欄位一列三格、選項一列兩個（和申請報修一樣）
      return '<div class="card rp-sec"><div class="rp-sh">' + t + '</div><div class="rp-grid rp-g3">' + texts.join('') + '</div>' +
        (opts ? '<div class="rp-grid rp-g2">' + opts.join('') + '</div>' : '') + '</div>';
    };
    var m = BM.modal('<h2>' + (isNew ? '新增員工' : '編輯員工') + (isTemp ? ' <span class="badge gray">非正式</span>' : '') + '</h2><div class="rp-form">' +
      sec('基本', [
        isNew ? fld('員編', inp('sId', '', 'inputmode="numeric"')) : '',
        fld('中文名' + (isTemp ? '（選填）' : ''), inp('sName', s.name)),
        fld('英文名（登入帳號）', inp('sEn', s.enName, 'autocapitalize="off"')),
        fld(pwLabel(isTemp), inp('sBday', s.birthday, 'inputmode="numeric" maxlength="4"'), 'sBdayLbl'),
        fld('到職日', inp('sHire', s.hireDate, 'type="date"'))
      ], [
        fld('地區', radios('sReg', REG.map(function (r) { return [r, r + '區']; }), s.region)),
        fld('性別', radios('sGender', [['F', '女'], ['M', '男']], s.gender || '')),
        fld('原住民', radios('sAbo', [['1', '是'], ['0', '否']], s.aboriginal ? '1' : '0')),
        isNew ? fld('類別', '<div class="rp-opts">' + cap('type="checkbox" id="sTemp"', false, '非正式員工') + '</div>') :
          s.admin ? '' : fld('狀態', '<div class="rp-opts">' + cap('type="checkbox" id="sActive"', s.active, '在職') + '</div>')
      ]) +
      sec('職務', [
        fld('部門', inp('sDept', s.dept)),
        fld('直屬主管', '<select class="input" id="sMgr"><option value="">自動（主管）</option>' +
          (D.staff || []).filter(function (x) { return x.active && x.id !== s.id && (x.admin || x.role === 'manager'); }).map(function (x) {
            return '<option value="' + esc(x.id) + '"' + (x.id === s.managerId ? ' selected' : '') + '>' + esc(x.enName || x.name) + '</option>';
          }).join('') + '</select>'),
        fld('備註', inp('sNote', s.note))
      ], s.admin ? null : [
        fld('角色', radios('sRole', [['staff', '職員'], ['manager', '主管'], ['finance', '財務']], s.role === 'manager' || s.role === 'finance' ? s.role : 'staff'))
      ]) +
      sec('聯絡', [
        fld('公務機', inp('sPhW', s.phoneWork, 'type="tel" inputmode="tel"')),
        fld('私人手機', inp('sPhM', s.phoneMobile, 'type="tel" inputmode="numeric" maxlength="12"') +
          '<div class="rp-opts" style="margin-top:6px">' + cap('type="checkbox" id="sPub"', s.mobilePublic, '公開') + '</div>'),
        fld('email', inp('sMail', s.email, 'type="email" autocapitalize="off" maxlength="100"'))
      ]) +
      sec('健檢', [
        fld('出生年（西元）', inp('sBy', s.birthYear, 'inputmode="numeric" maxlength="4"')),
        fld('上次健檢日', inp('sHl', s.healthLast, 'type="date"')),
        '<div class="small muted st-next" id="sNext"></div>'
      ], [
        fld('狀態', radios('sHs', [['normal', '正常'], ['abnormal', '異常'], ['', '未填']], s.healthStatus || ''))
      ]) +
      '<div class="rp-send"><button class="btn" id="sSave">儲存</button></div></div>' +
      (isNew || s.admin ? '' : '<h3 style="margin-top:24px">密碼</h3>' +
        '<div class="btn-row"><button class="btn ghost" id="sReset">還原並解鎖</button>' +
        '<input class="input" id="sPw" placeholder="指定新密碼" style="flex:1;min-width:160px"><button class="btn ghost" id="sSetPw">設定</button></div>') +
      (isNew ? '' : '<h3 style="margin-top:24px">數位簽章</h3><div class="st-sig"><span id="sSigSt">' + (s.hasSig ? '已建立' : '未建立') + '</span>' +
        '<button class="btn ghost" id="sSigRe"' + (s.hasSig ? '' : ' disabled') + '>重置</button></div>'));
    m.el.classList.add('st-staff');
    var r = m.el;
    // 按鈕式選項：點了就亮起來
    $$('input[type=radio]', r).forEach(function (x) {
      x.onchange = function () {
        $$('input[name="' + x.name + '"]', r).forEach(function (y) { y.parentElement.classList.toggle('on', y.checked); });
      };
    });
    ['#sPub', '#sActive'].forEach(function (k) { if ($(k, r)) $(k, r).onchange = function () { this.parentElement.classList.toggle('on', this.checked); }; });
    var picked = function (name) { var x = $('input[name="' + name + '"]:checked', r); return x ? x.value : ''; };
    // 下次建議健檢日：依出生年＋生日（MMDD）和上次健檢日自動算
    var nextHint = function () {
      var y = $('#sBy', r).value.trim(), bd = $('#sBday', r).value.trim() || s.birthday || '';
      var born = /^\d{4}$/.test(y) && /^\d{4}$/.test(bd) ? y + '-' + bd.slice(0, 2) + '-' + bd.slice(2) : '';
      var n = BM.healthNext(born, $('#sHl', r).value);
      $('#sNext', r).textContent = n ? '下次建議：' + n.replace(/-/g, '/') : '';
    };
    ['#sBy', '#sHl', '#sBday'].forEach(function (k) { $(k, r).addEventListener('input', nextHint); $(k, r).addEventListener('change', nextHint); });
    nextHint();
    var tempBox = $('#sTemp', r);
    if (tempBox) tempBox.onchange = function () {
      tempBox.parentElement.classList.toggle('on', tempBox.checked);
      $('#sId', r).disabled = tempBox.checked;
      $('#sId', r).value = '';
      $('#sId', r).placeholder = tempBox.checked ? '儲存時自動編號' : '';
      $('#sBdayLbl', r).textContent = pwLabel(tempBox.checked);
      if (tempBox.checked) $('#sDept', r).value = '非正式';
    };
    $('#sSave', r).onclick = async function () {
      var temp = !!(tempBox && tempBox.checked);
      var st = { id: isNew ? (temp ? '' : $('#sId', r).value.trim()) : s.id, temp: temp, name: $('#sName', r).value.trim(), enName: $('#sEn', r).value.trim(), region: picked('sReg'),
        dept: $('#sDept', r).value.trim(), birthday: $('#sBday', r).value.trim(), note: $('#sNote', r).value.trim(),
        active: isNew || s.admin ? true : $('#sActive', r).checked, hireDate: $('#sHire', r).value, managerId: $('#sMgr', r).value,
        gender: picked('sGender'), aboriginal: picked('sAbo') === '1',
        phoneWork: $('#sPhW', r).value.trim(), phoneMobile: $('#sPhM', r).value.trim(), email: $('#sMail', r).value.trim(),
        mobilePublic: $('#sPub', r).checked,
        healthStatus: picked('sHs'), healthLast: $('#sHl', r).value, birthYear: $('#sBy', r).value.trim() };
      if (!s.admin) st.role = picked('sRole');
      if (!st.region) return BM.toast('請選擇地區', true);
      if (isNew) { // 新人要等後端給編號
        D = await call('saveStaff', { staff: st });
        BM.toast('已儲存');
        m.close();
        return render();
      }
      m.close();
      saveD(st.name + ' 的人事卡', '已儲存', function (d) { d.staff.forEach(function (x) { if (x.id === s.id) Object.assign(x, st); }); }, 'saveStaff', { staff: st });
    };
    // 數位簽章：清空密碼和簽章，本人重新建立（管理員看不到密碼和簽章）
    if (!isNew) $('#sSigRe', r).onclick = async function () {
      if (!await BM.ask('重置 ' + (s.enName || s.name) + ' 的數位簽章？\n密碼和簽章會清空，本人要重新建立。已經簽好的文件不變。', { ok: '重置' })) return;
      var rs = await call('resetSigPin', { id: s.id });
      s.hasSig = false;
      $('#sSigSt', r).textContent = '未建立'; $('#sSigRe', r).disabled = true;
      BM.toast(rs && rs.told ? '已重置，已用手機通知本人' : '已重置，請通知本人');
    };
    if (!isNew && !s.admin) {
      $('#sReset', r).onclick = async function () {
        if (!await BM.ask('把 ' + (s.enName || s.name) + ' 的密碼恢復為預設密碼 ' + s.birthday + '？\n對方下次登入需重新設定新密碼。')) return;
        var rp = await call('setStaffPassword', { id: s.id, reset: true });
        BM.toast(rp && rp.told ? '已恢復並解鎖，已用手機通知本人' : '已恢復並解鎖，請通知本人');
        reload();
      };
      $('#sSetPw', r).onclick = async function () {
        var pw = $('#sPw', r).value.trim();
        if (!/^[A-Za-z0-9!@#$%^&*._-]{6,20}$/.test(pw)) return BM.toast('密碼需為 6–20 碼的英文或數字', true);
        await call('setStaffPassword', { id: s.id, password: pw });
        BM.toast('已更新，對方需用新密碼重新登入');
        $('#sPw', r).value = '';
      };
    }
  }

  // ======================= 設定 =======================
  // 原則：能點就不用選、能選就不用打字；點了就直接儲存
  var FB_FILTER = 'open';
  var SET_OPEN = {}; // 設定頁各區塊是否展開（預設全部收起）
  // 醫學會設定：同一個「儲存」一起存的欄位
  var EV_SET = [
    { id: 'bk', key: 'backupSpreadsheetId', name: '年度備份試算表', show: function (v) { return v ? 'https://docs.google.com/spreadsheets/d/' + v : ''; } },
    { id: 'tg', key: 'testGroupId', name: '測試群組', show: function (v) { return String(v || ''); } },
    { id: 'mg', key: 'mainGroupId', name: '正式群組', show: function (v) { return String(v || ''); } }
  ];
  function renderSettings() {
    var st = D.settings;
    var box = $('#tab-settings');
    var y = Number(BM.today().slice(0, 4));
    var target = st.pushTarget === 'main' ? 'main' : 'test';
    var fbOpen = D.feedback.filter(function (f) { return f.status === 'new'; }).length;
    var fbSched = D.feedback.filter(function (f) { return f.status === 'scheduled'; }).length;

    // 三種用法：醫學會「設定」分頁（紀錄／推播／資料來源與群組）、系統設定「LINE 與推播」、系統設定「問題回報」
    var card = function (t, body) { return '<div class="card set-card"><div class="set-t">' + t + '</div>' + body + '</div>'; };
    var mode = S.setMode || 'events';
    var html = '';
    if (mode === 'events') {
      html =
        '<div class="rp-form ev-set">' +
        sec('紀錄', '<div class="rp-grid rp-g2">' +
          '<div><label class="f">年度鎖定</label>' + BM.yearChips('', { noNext: true, label: function (yy) { return (st.lockedYears.indexOf(yy) >= 0 ? '🔒 ' : '🔓 ') + yy; } })
            .replace('class="year-chips"', 'class="year-chips" id="lockChips"') + '</div>' +
          '<div><label class="f">年度備份</label>' + BM.yearChips('', { noNext: true }).replace('class="year-chips"', 'class="year-chips" id="bkChips"') +
          (st.backupSpreadsheetId ? '<div class="small" style="margin-top:8px"><a href="https://docs.google.com/spreadsheets/d/' + esc(st.backupSpreadsheetId) + '" target="_blank" rel="noopener">備份試算表</a></div>' : '') + '</div></div>') +
        sec('推播', '<div class="rp-grid rp-g2">' +
          '<div><label class="f">推播群組</label><div class="rp-opts">' +
          '<button type="button" class="' + (target === 'test' ? 'on' : '') + '" data-pt="test">測試</button>' +
          '<button type="button" class="' + (target === 'main' ? 'on' : '') + '" data-pt="main">正式</button></div></div>' +
          '<div><label class="f">年底提醒</label><button class="btn small ghost" id="yePreview">預覽／手動推播</button></div></div>') +
        sec('資料來源與群組<span class="r"><a href="' + esc(st.dataSheetUrl) + '" target="_blank" rel="noopener">報名資料試算表</a><a href="' + esc(st.staffSheetUrl) + '" target="_blank" rel="noopener">人員主檔</a></span>',
          '<div class="rp-grid rp-g3">' + EV_SET.map(function (f) {
            return '<div><label class="f">' + f.name + '</label><input class="input" id="' + f.id + '" value="' + esc(f.show(st[f.key])) + '"><div class="ev-err" id="' + f.id + 'Err" hidden></div></div>';
          }).join('') + '</div>') +
        '<div class="rp-send"><button class="btn" id="saveEvSet">儲存</button></div></div>';
    } else if (mode === 'line') {
      html = '<div class="st-two">' +
        card('LINE 連線', '<div class="small">' + (st.lineTokenSet ? '✅ LINE Token' : '❌ LINE Token') + '　' + (st.adminBound ? '✅ 管理員 LINE' : '❌ 管理員 LINE') + '</div>') +
        card('LINE 選單', (st.richMenuErr ? '<div class="notice">' + esc(st.richMenuErr) + '</div>' : '') +
          '<div class="btn-row" style="margin-top:0"><button class="btn small ghost" id="rmBtn">重新建立 LINE 選單</button></div>') + '</div>';
    } else if (mode === 'fb') {
      html = BM.tabs([['open', '未處理 ' + fbOpen], ['scheduled', '排程 ' + fbSched], ['done', '已處理'], ['all', '全部']], FB_FILTER, 'fbf') + '<div id="fbList" class="bk-panel"></div>';
    }
    // 重畫時保留還沒存的輸入（例如打到一半去按推播群組）
    var typed = EV_SET.map(function (f) { var i = $('#' + f.id, box); return i && i.value !== i.defaultValue ? [f.id, i.value] : null; }).filter(Boolean);
    box.innerHTML = html;
    if (mode === 'events') typed.forEach(function (t) { $('#' + t[0], box).value = t[1]; });

    $$('details[data-sec]', box).forEach(function (d) {
      d.open = !!SET_OPEN[d.dataset.sec];
      d.addEventListener('toggle', function () { SET_OPEN[d.dataset.sec] = d.open; });
    });
    // 推播目標
    $$('[data-pt]', box).forEach(function (b) {
      b.onclick = async function () {
        var pt = b.dataset.pt;
        if (pt === target) return;
        if (pt === 'main' && !await BM.ask('切換到「正式群組」後，所有推播都會發到正式群組。確定？')) return;
        saveD('推播目標', '推播目標：' + (pt === 'main' ? '正式群組' : '測試群組'), function (d) { d.settings.pushTarget = pt; }, 'saveSettings', { settings: { pushTarget: pt } });
      };
    });
    // 一個「儲存」存三個欄位：有改的才存，一項一項送；沒存到的保留輸入、在欄位下面寫原因
    if ($('#saveEvSet')) $('#saveEvSet').onclick = async function () {
      var todo = EV_SET.map(function (f) { return { f: f, v: $('#' + f.id).value.trim() }; })
        .filter(function (x) { return x.v !== x.f.show(D.settings[x.f.key]); });
      if (!todo.length) return BM.toast('沒有修改');
      var bad = [];
      await BM.run(async function () {
        bad = [];
        for (var i = 0; i < todo.length; i++) {
          var s = {}; s[todo[i].f.key] = todo[i].v;
          try { D = await BM.api('saveSettings', { token: token(), settings: s }); BM.cache('adminData2', D); }
          catch (err) {
            if (err.auth || err.reauth || err.pwchange) throw err; // 要重新登入或輸入密碼：交給共用流程，完成後整批再送一次
            bad.push({ f: todo[i].f, msg: err.message });
          }
        }
      });
      if (!$('#saveEvSet')) return bad.length ? BM.toast(bad.map(function (x) { return x.f.name; }).join('、') + ' 沒有存到', true) : undefined;
      if (S.tab === 'settings') renderSettings();
      EV_SET.forEach(function (f) { var x = bad.filter(function (b) { return b.f === f; })[0]; if (!x) $('#' + f.id).value = f.show(D.settings[f.key]); });
      bad.forEach(function (x) { var el = $('#' + x.f.id + 'Err'); el.textContent = '沒有存到：' + x.msg; el.hidden = false; });
      if (bad.length) BM.toast(bad.map(function (x) { return x.f.name; }).join('、') + ' 沒有存到', true);
      else BM.toast('已儲存');
    };
    // 年度鎖定：點年份切換
    $$('#lockChips [data-year]', box).forEach(function (b) {
      b.onclick = async function () {
        var yy = b.dataset.year;
        var locked = st.lockedYears.indexOf(yy) >= 0;
        if (!await BM.ask(locked ? '解鎖 ' + yy + ' 年後，該年資料可以再被修改。改完記得重新鎖定。確定解鎖？' : '鎖定 ' + yy + ' 年？鎖定後該年的報名與修正都不能再改。')) return;
        saveD((locked ? '解鎖 ' : '鎖定 ') + yy, locked ? '已解鎖 ' + yy : '已鎖定 ' + yy, function (d) {
          d.settings.lockedYears = locked ? d.settings.lockedYears.filter(function (x) { return x !== yy; }) : d.settings.lockedYears.concat([yy]);
        }, 'setYearLock', { year: yy, locked: !locked });
      };
    });
    // 立即備份
    $$('#bkChips [data-year]', box).forEach(function (b) {
      b.onclick = async function () {
        if (!await BM.ask('把 ' + b.dataset.year + ' 年的紀錄備份到年度紀錄試算表？（已有同年份分頁會覆蓋）')) return;
        var r = await call('runJobNow', { job: 'backup', year: b.dataset.year });
        BM.toast('已備份到「' + r.sheet + '」分頁');
      };
    });
    // 年底提醒
    if ($('#yePreview')) $('#yePreview').onclick = async function () {
      var p = await call('previewYearEnd');
      var tname = p.target === 'main' ? '正式群組' : '測試群組';
      var m = BM.modal('<h2>年底提醒</h2>' +
        '<label class="f">' + p.year + ' 年自動推播日（10:00）' + (p.cancelled ? '　這次已取消' : '') + '</label>' +
        '<input class="input" type="date" id="yeDate" min="' + p.year + '-12-01" max="' + p.year + '-12-31" value="' + esc(p.date) + '" style="max-width:200px">' +
        '<label class="f">推播內容</label><textarea class="input" id="yeText" rows="4">' + esc(p.text) + '</textarea>' +
        '<div class="btn-row" style="justify-content:flex-end"><button class="btn small ghost" id="yeSave">儲存</button></div>' +
        '<div class="notice' + (p.target === 'main' ? '' : ' ok') + '">將推播到：<b>' + tname + '</b></div>' +
        '<label class="chk to-news"><input type="checkbox" id="yeNews">推至公告</label>' +
        '<div class="btn-row"><button class="btn block" id="yeSend">現在手動推播</button></div>');
      $('#yeNews', m.el).onchange = function () { this.parentElement.classList.toggle('on', this.checked); };
      var saveYe = function () { return call('saveYearEnd', { date: $('#yeDate', m.el).value, text: $('#yeText', m.el).value }); };
      $('#yeSave', m.el).onclick = async function () {
        var r = await saveYe();
        $('#yeText', m.el).value = r.text;
        BM.toast('已儲存，自動推播會用這個內容');
      };
      $('#yeSend', m.el).onclick = async function () {
        if (!await BM.ask('確定現在推播到「' + tname + '」？')) return;
        await saveYe();
        var toNews = $('#yeNews', m.el).checked;
        var r = await call('runJobNow', { job: 'yearend', toNews: toNews });
        BM.refresh('news', function () { return BM.api('newsList', { token: BM.store('staffToken') }); });
        BM.toast('已推播到' + r.sentTo + (toNews ? '，並發布到公告' : ''));
        m.close();
      };
    };
    // 問題回報
    function drawFb() {
      if (!$('#fbList')) return;
      var list = D.feedback.filter(function (f) {
        return FB_FILTER === 'all' ? true : FB_FILTER === 'open' ? f.status === 'new' : f.status === FB_FILTER;
      });
      var badge = function (s) { return s === 'done' ? '<span class="badge">已處理</span>' : s === 'scheduled' ? '<span class="badge gray">排程處理</span>' : '<span class="badge warn">未處理</span>'; };
      $('#fbList').innerHTML = list.length ? list.map(function (f) {
        return '<div class="fb-item st-fb"><div class="grow">' +
          '<div class="small muted">' + esc(f.time.replace('T', ' ').slice(0, 16)) + '・' + esc(f.who) + '・' + esc(f.page) + '</div>' +
          (f.type ? '<span class="badge gray">' + esc(f.type) + '</span> ' : '') + esc(f.message) + '</div>' + badge(f.status) +
          '<div class="st-fb-b">' + (f.fileId ? '<button class="btn small ghost" data-fbshot="' + f.id + '">截圖</button>' : '') +
          (f.status !== 'done' ? '<button class="btn small" data-fb="' + f.id + '" data-s="done">處理</button>' : '') +
          (f.status !== 'scheduled' ? '<button class="btn small ghost" data-fb="' + f.id + '" data-s="scheduled">🗓 排程處理</button>' : '') +
          (f.status !== 'new' ? '<button class="btn small ghost" data-fb="' + f.id + '" data-s="new">還原</button>' : '') +
          '</div></div>';
      }).join('') : '<div class="small muted">—</div>';
      $$('[data-fbshot]', box).forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.fbshot;
          BM.openFile({ name: '截圖', mime: 'image/png' }, function () { return BM.api('feedbackFile', { token: token(), id: id }); }, 'feedbackFile|' + id)
            .catch(function (err) { BM.toast(err.message, true); });
        };
      });
      $$('[data-fb]', box).forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.fb, st = b.dataset.s;
          saveD('問題回報狀態', '已更新', function (d) { d.feedback.forEach(function (f) { if (f.id === id) f.status = st; }); }, 'setFeedbackStatus', { id: id, status: st });
        };
      });
    }
    $$('[data-fbf]', box).forEach(function (b) {
      b.onclick = function () {
        FB_FILTER = b.dataset.fbf;
        $$('[data-fbf]', box).forEach(function (x) { x.classList.toggle('on', x === b); });
        drawFb();
      };
    });
    drawFb();
    if ($('#rmBtn')) $('#rmBtn').onclick = async function () {
      await call('runJobNow', { job: 'richmenu' });
      BM.toast('已重新建立，請關閉 LINE 聊天室再打開');
      reload();
    };
    if ($('#pwBtn')) $('#pwBtn').onclick = async function () {
      var n = $('#np').value;
      if (n.length < 10 || n.length > 20 || !/[A-Za-z]/.test(n) || !/\d/.test(n)) return BM.toast('新密碼需 10–20 碼，需同時有英文與數字', true);
      var r = await call('changeMyPassword', { oldPassword: $('#op').value, newPassword: n });
      BM.store('adminToken', r.token);
      BM.store('staffToken', r.token);
      BM.store('staff', r.staff);
      $('#op').value = ''; $('#np').value = '';
      BM.toast('密碼已修改。LINE 綁定也請改用新密碼');
    };
  }


  BM.admin = BM.admin || {};
  BM.admin.events = { mount: mount, redraw: function () { if (D && document.getElementById('tab-events')) renderEvents(); } };
})();
