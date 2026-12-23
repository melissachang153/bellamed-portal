/* 功能：醫學會（活動報名、參加紀錄、歷年活動；已結束的活動可直接修改紀錄）。由 shell.js 掛到內容區。 */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var S = { me: null, events: [], tab: 'events', year: String(new Date().getFullYear()) };
  var esc = BM.esc;
  var TABS = [['events', '活動報名'], ['records', '參加紀錄'], ['history', '歷年活動'], ['settings', '設定']];

  function token() { return BM.store('staffToken'); }
  function myKey() { return S.me.admin ? 'admin' : String(S.me.name).toLowerCase(); }
  function canSee(t) { return t === 'settings' ? !!S.me.admin : true; } // 每個人都能報名、看紀錄、修改紀錄
  function alive() { return !!document.getElementById('modEvents'); } // 已切換到別的功能就不要再畫

  // 掛載：root 是內容區；tab 可指定一開始顯示的分頁
  function mount(root, me, tab) {
    S.me = me;
    root.innerHTML = '<div id="modEvents"><div class="mod-body">' +
      TABS.map(function (t) { return '<div id="evtab-' + t[0] + '" hidden></div>'; }).join('') + '</div></div>';
    S.events = BM.cached('ev_' + myKey()) || [];
    switchTab(tab && canSee(tab) && TABS.some(function (t) { return t[0] === tab; }) ? tab : 'events');
    if (canSee('events')) loadEvents().then(prefetch); else prefetch();
  }

  function switchTab(t) {
    S.tab = t;
    TABS.forEach(function (x) { $('#evtab-' + x[0]).hidden = x[0] !== t; });
    // 管理者：活動報名直接是管理清單（可以新增、編輯）；設定分頁是醫學會的設定
    if (S.me.admin) { $('#evtab-events').innerHTML = ''; $('#evtab-settings').innerHTML = ''; } // 兩個分頁共用同一套管理畫面，一次只放一個
    if (t === 'events' && S.me.admin) BM.admin.events.mount($('#evtab-events'), ['events']);
    else if (t === 'events') renderEvents();
    if (t === 'settings') BM.admin.events.mount($('#evtab-settings'), ['settings'], null, { setMode: 'events' });
    if (t === 'records') loadRecords();
    if (t === 'history') renderHistory();
    window.scrollTo(0, 0);
  }

  // ---------------- 活動 ----------------
  function openPending() {
    if (!S.pendingOpen || !alive() || document.querySelector('.modal-wrap')) return;
    var id = S.pendingOpen;
    if (!S.events.some(function (x) { return x.id === id; })) return;
    S.pendingOpen = null;
    openEvent(id);
  }
  async function loadEvents() {
    openPending();
    await BM.swr('ev_' + myKey(), function () { return BM.api('events', { token: token() }); }, function (evs) {
      S.events = evs;
      openPending();
      if (alive() && S.tab === 'events' && !document.querySelector('.modal-wrap')) { if (S.me.admin) { if (BM.admin.events.redraw) BM.admin.events.redraw(); } else renderEvents(); } // 正在看活動內容時不打斷
    });
    if (S.pendingOpen) { S.pendingOpen = null; BM.toast('這個活動已經不開放了', true); } // 從公告點來，但活動已刪除或改回草稿
  }
  // 在背景先抓好其他分頁的資料，切換時就不用等
  function prefetch() {
    var y = BM.today().slice(0, 4);
    if (canSee('records')) {
      BM.run(function () { return BM.api('records', { token: token(), year: y }); }, { silent: true })
        .then(function (r) { BM.cache('rec_' + myKey() + '_' + y, r); }).catch(function () { });
    }
  }

  // 已結束的活動：顯示我參加的場次，可以直接「修改紀錄」（年度鎖定前）
  function mineText(e) {
    if (!e.mine.length) return '未參加';
    return e.dates.map(function (d) {
      var s = ['AM', 'PM'].filter(function (x) { return e.mine.indexOf(d + '|' + x) >= 0; });
      return s.length ? d.slice(5).replace('-', '/') + ' ' + s.map(BM.sess).join('、') : '';
    }).filter(Boolean).join('；');
  }
  function pastCard(e) {
    return '<div class="card ev-card ev-past" data-id="' + e.id + '" role="button" tabindex="0">' +
      '<div class="ev-body"><div class="ev-top"><p class="ev-name">' + esc(e.name) + '</p>' +
      (e.locked ? '<span class="small muted">🔒 已鎖定</span>' : BM.ibtn('edit', 'data-edit="' + e.id + '"', 'small', '修改紀錄')) + '</div><div class="ev-meta">' +
      '<div>' + esc(BM.fmtRange(e.dates)) + (e.location ? '・' + esc(e.location) : '') + '</div><div>我：' + esc(mineText(e)) + '</div></div></div></div>';
  }
  function openEditRecord(e) {
    var mine = {};
    e.mine.forEach(function (k) { mine[k] = true; });
    var m = BM.modal('<h2>修改紀錄</h2><div class="small muted">' + esc(e.name) + '</div><div class="sess-grid">' +
      e.dates.map(function (d) {
        return '<div class="sess-day"><span class="d">' + BM.fmtDate(d) + '</span>' + ['AM', 'PM'].map(function (s) {
          var k = d + '|' + s, on = !!mine[k];
          return '<label class="chk' + (on ? ' on' : '') + '"><input type="checkbox" data-k="' + k + '"' + (on ? ' checked' : '') + '>' + BM.sess(s) + '</label>';
        }).join('') + '</div>';
      }).join('') + '</div><div class="btn-row"><button class="btn block" id="erSave">儲存</button></div>');
    m.el.querySelectorAll('.chk input').forEach(function (i) { i.onchange = function () { i.parentElement.classList.toggle('on', i.checked); }; });
    m.el.querySelector('#erSave').onclick = async function () {
      var sessions = [];
      m.el.querySelectorAll('.chk input:checked').forEach(function (i) { var p = i.dataset.k.split('|'); sessions.push({ date: p[0], session: p[1] }); });
      m.close();
      saveEv('修改參加紀錄', '已儲存', e, sessions, 'editRecord');
    };
  }
  // 報名、修改紀錄：先在畫面上生效、關掉視窗，背景送出；名額已滿等失敗就還原並提示
  function saveEv(what, ok, e, sessions, action, after) {
    var k = 'ev_' + myKey(), old = S.events;
    var redraw = function () {
      if (after) return after();
      if (!alive() || S.tab !== 'events') return;
      if (S.me.admin) { if (BM.admin && BM.admin.events && BM.admin.events.redraw) BM.admin.events.redraw(); } else renderEvents();
    };
    BM.save({
      what: what + '（' + e.name + '）', ok: ok, key: 'ev_' + e.id,
      apply: function () {
        S.events = old.map(function (x) {
          if (x.id !== e.id) return x;
          var y = JSON.parse(JSON.stringify(x)), names = {};
          y.mine = sessions.map(function (s) { return s.date + '|' + s.session; });
          y.registrants = (y.registrants || []).filter(function (r) { return r.name !== S.me.name; })
            .concat(sessions.map(function (s) { return { name: S.me.name, date: s.date, session: s.session }; }));
          y.registrants.forEach(function (r) { names[r.name] = 1; });
          y.peopleCount = Object.keys(names).length;
          return y;
        });
        BM.cache(k, S.events); redraw();
        return function () { S.events = old; BM.cache(k, old); redraw(); };
      },
      send: function () { return BM.api(action, { token: token(), eventId: e.id, sessions: sessions }); },
      done: function (evs) {
        S.events = evs; BM.cache(k, evs);
        BM.quietApply(redraw, 'events');
        var y = String((e.dates || [])[0] || BM.today()).slice(0, 4);
        if (canSee('records')) BM.refresh('rec_' + myKey() + '_' + y, function () { return BM.api('records', { token: token(), year: y }); });
      }
    });
  }

  function evCard(e) {
    var today = BM.today();
    var mine = e.mine.length;
    var badges = [];
    if (e.status === 'cancelled') badges.push('<span class="badge bad">已取消</span>');
    if (mine) badges.push('<span class="badge">已報名</span>');
    var end = e.dates[e.dates.length - 1];
    if (e.status !== 'cancelled' && e.dates[0] <= today && end >= today) badges.push('<span class="badge warn">進行中</span>');
    var count = '已報名 ' + e.peopleCount + ' 人' + (e.suggested !== '' ? '／建議 ' + e.suggested + ' 人' : '');
    return '<div class="card ev-card" data-id="' + e.id + '" role="button" tabindex="0">' +
      '<div class="ev-body"><p class="ev-name">' + esc(e.name) + '</p><div class="ev-meta">' +
      '<div>日期：' + esc(e.dates.map(function (d, i) { return BM.fmtDate(d, i === 0 || d.slice(0, 4) !== e.dates[0].slice(0, 4)); }).join('、')) + '</div>' +
      (e.host ? '<div>主辦：' + esc(e.host) + '</div>' : '') +
      (e.location ? '<div>地點：' + esc(e.location) + '</div>' : '') +
      '</div><div class="ev-foot"><span class="small muted">' + count + '</span>' + badges.join('') + '</div></div></div>';
  }

  function renderEvents() {
    if (S.me.admin) return; // 管理者看的是管理清單
    var box = $('#evtab-events');
    if (!box) return;
    var today = BM.today();
    var thisYear = today.slice(0, 4);
    var upcoming = S.events.filter(function (e) { return e.dates[e.dates.length - 1] >= today; });
    // 今年已結束的活動；去年的活動在年度鎖定前也列出來（1 月初還能修改）
    var past = S.events.filter(function (e) {
      var y = e.dates[0].slice(0, 4);
      return e.dates[e.dates.length - 1] < today && e.status !== 'cancelled' && (y === thisYear || (Number(y) === Number(thisYear) - 1 && !e.locked));
    }).sort(function (a, b) { return b.dates[0].localeCompare(a.dates[0]); });
    var html = '<div class="section-title">即將舉行</div>';
    html += upcoming.length ? upcoming.map(evCard).join('') : '<div class="card empty">目前沒有開放報名的活動</div>';
    if (past.length) html += '<div class="section-title">已結束</div>' + past.map(pastCard).join('');
    box.innerHTML = html;
    box.querySelectorAll('[data-edit]').forEach(function (b) {
      b.onclick = function (ev) { ev.stopPropagation(); openEditRecord(S.events.filter(function (x) { return x.id === b.dataset.edit; })[0]); };
    });
    box.querySelectorAll('.ev-card').forEach(function (c) {
      c.onclick = function () { openEvent(c.dataset.id); };
      c.onkeydown = function (e) { if (e.key === 'Enter') openEvent(c.dataset.id); };
    });
  }

  function regsHtml(e) {
    if (!e.registrants.length) return '<p class="muted small">目前還沒有人報名</p>';
    return e.dates.map(function (d) {
      var parts = ['AM', 'PM'].map(function (s) {
        var names = e.registrants.filter(function (r) { return r.date === d && r.session === s; })
          .map(function (r) { return r.name; });
        return names.length ? '<div><span class="r-s">' + BM.sess(s) + '（' + names.length + '）：</span>' + esc(names.join('、')) + '</div>' : '';
      }).join('');
      return parts ? '<div class="r-day"><b>' + BM.fmtDate(d) + '</b>' + parts + '</div>' : '';
    }).join('');
  }

  function openEvent(id, after) {
    var e = S.events.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    var today = BM.today();
    var cancelled = e.status === 'cancelled';
    var mine = {};
    e.mine.forEach(function (k) { mine[k] = true; });

    var info = '';
    var row = function (k, v) { return v ? '<dt>' + k + '</dt><dd>' + v + '</dd>' : ''; };
    info += row('日期', e.dates.map(function (d) { return BM.fmtDate(d); }).join('<br>'));
    info += row('主辦', esc(e.host));
    info += row('地點', esc(e.location));
    info += row('服裝', esc(e.dress));
    info += row('集合地點', esc(e.meetPlace));
    info += row('集合時間', BM.meetTimesHtml(e, S.me.region));
    info += row('建議名額', e.suggested !== '' ? esc(e.suggested) + ' 人' : '');
    info += row('其他說明', e.notes ? BM.linkify(e.notes) : '');
    var allFiles = (e.poster ? [{ id: e.poster, name: '活動海報', mime: 'image/jpeg' }] : []).concat(e.attachments || []);
    var isImg = function (a) { return /^image\//.test(a.mime || ''); };
    var pics = allFiles.filter(isImg), docs = allFiles.filter(function (a) { return !isImg(a); });
    if (docs.length) {
      info += row('附件', docs.map(function (a) {
        return '📎 <button type="button" class="link-btn ev-file" data-evf="' + esc(a.id) + '" data-nm="' + esc(a.name) + '" data-mt="' + esc(a.mime || '') + '">' + esc(a.name) + '</button>';
      }).join('<br>'));
    }

    var sess = '';
    if (!cancelled) {
      sess = '<h3 style="margin:18px 0 4px">我要報名</h3><div class="sess-grid">' +
        e.dates.map(function (d) {
          var past = d < today;
          return '<div class="sess-day"><span class="d">' + BM.fmtDate(d) + (past ? ' <span class="badge gray">已過</span>' : '') + '</span>' +
            ['AM', 'PM'].map(function (s) {
              var k = d + '|' + s, on = !!mine[k];
              return '<label class="chk' + (on ? ' on' : '') + (past ? ' dis' : '') + '"><input type="checkbox" data-k="' + k + '"' +
                (on ? ' checked' : '') + (past ? ' disabled' : '') + '>' + BM.sess(s) + '</label>';
            }).join('') + '</div>';
        }).join('') + '</div>' +
        '<div class="btn-row"><button class="btn block" id="saveReg">儲存</button></div>';
    }

    var m = BM.modal(
      '<h2>' + esc(e.name) + '</h2>' +
      (cancelled ? '<div class="notice">此活動已取消</div>' : '') +
      pics.map(function (a) { return '<img class="poster ev-poster" data-evf="' + esc(a.id) + '" data-nm="' + esc(a.name) + '" data-mt="' + esc(a.mime) + '" src="' + BM.img(a.id) + '" alt="' + esc(a.name) + '">'; }).join('') +
      '<dl class="info">' + info + '</dl>' + sess +
      '<h3 style="margin:20px 0 4px">報名名單 <span class="small muted">已報名 ' + e.peopleCount + ' 人' + (e.suggested !== '' ? '／建議 ' + e.suggested + ' 人' : '') + '</span></h3>' +
      '<div class="regs">' + regsHtml(e) + '</div>'
    );
    // 海報、附件：網站內預覽（看完再決定要不要下載）
    m.el.querySelectorAll('[data-evf]').forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.evf;
        BM.openFile({ name: b.dataset.nm, mime: b.dataset.mt }, function () { return BM.api('eventFile', { token: token(), fileId: id }); }, 'eventFile|' + id)
          .catch(function (err) { BM.toast(err.message, true); });
      };
    });
    m.el.querySelectorAll('.chk input').forEach(function (i) {
      i.onchange = function () { i.parentElement.classList.toggle('on', i.checked); };
    });
    var save = m.el.querySelector('#saveReg');
    if (save) save.onclick = async function () {
      var sessions = [];
      m.el.querySelectorAll('.chk input:checked').forEach(function (i) {
        var p = i.dataset.k.split('|');
        sessions.push({ date: p[0], session: p[1] });
      });
      m.close();
      saveEv('報名', '已儲存報名', e, sessions, 'register', after);
    };
  }

  // ---------------- 年份篩選（歷年活動、參加紀錄）：頁面標題右側的篩選圖示，點開選年份 ----------------
  function yearFilter(years, cur, pick) {
    var head = $('#content .page-head');
    if (!head) return;
    var old = head.querySelector('.ev-year');
    if (old) old.remove();
    head.insertAdjacentHTML('beforeend', '<span class="more-wrap ev-year"><button type="button" class="btn ghost ibtn" aria-haspopup="true" aria-label="年份：' + esc(cur) + '" title="年份：' + esc(cur) + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6.2 7.4V19l-3.6-2v-4.6z"/></svg></button><span class="more-pop" hidden>' +
      years.map(function (y) { return '<button type="button" data-y="' + esc(y) + '"' + (String(y) === String(cur) ? ' class="on" aria-current="true"' : '') + '>' + esc(y) + '</button>'; }).join('') + '</span></span>');
    var wrap = head.querySelector('.ev-year'), pop = wrap.querySelector('.more-pop');
    wrap.firstChild.onclick = function () { pop.hidden = !pop.hidden; };
    wrap.querySelectorAll('[data-y]').forEach(function (b) { b.onclick = function () { pop.hidden = true; pick(b.dataset.y); }; });
  }
  document.addEventListener('click', function (e) { // 點外面：關掉年份選單
    var p = document.querySelector('.ev-year .more-pop:not([hidden])');
    if (p && !p.parentNode.contains(e.target)) p.hidden = true;
  });

  // ---------------- 歷年活動 ----------------
  function renderHistory(year) {
    var box = $('#evtab-history');
    if (!box) return;
    var key = 'evh_' + (year || 'last');
    var draw = function (r) {
      if (!$('#evtab-history') || S.tab !== 'history') return;
      yearFilter(r.years.length ? r.years : [r.year], r.year, renderHistory);
      box.innerHTML = (r.list.length ? '<div class="card" style="padding:0;overflow:auto"><table class="grid his-t"><thead><tr><th>日期</th><th>活動名稱</th><th>主辦</th></tr></thead><tbody>' +
          r.list.map(function (e) { return '<tr><td>' + esc(BM.fmtRange(e.dates)) + '</td><td>' + esc(e.name) + '</td><td>' + esc(e.host || '—') + '</td></tr>'; }).join('') +
          '</tbody></table></div>' : '<div class="card empty">—</div>');
    };
    if (BM.cached(key) === null) box.innerHTML = BM.skel();
    BM.swr(key, function () { return BM.api('eventHistory', { token: token(), year: year || '' }); }, draw);
  }

  // ---------------- 參加紀錄 ----------------
  async function loadRecords() {
    var box = $('#evtab-records');
    if (!box) return;
    var ys = []; // 2023～明年（和原本的下拉選單相同）
    for (var i = Number(BM.today().slice(0, 4)) + 1; i >= 2023; i--) ys.push(String(i));
    yearFilter(ys, S.year, function (y) { S.year = y; loadRecords(); });
    box.innerHTML = '<div id="recList"></div>';
    var year = S.year;
    await BM.swr('rec_' + myKey() + '_' + year, function () { return BM.api('records', { token: token(), year: year }); }, function (rec) {
      if (S.year !== year || !$('#recList')) return; // 已切換到別的年度或別的功能
      renderRecords(rec);
    });
  }

  // 主管／管理員：全員表；職員：只有自己
  function renderRecords(rec) {
    var box = $('#recList');
    var head = BM.recordsHead(rec);
    if (rec.all) {
      box.innerHTML = head + '<div id="recTable"></div>';
      BM.recordsTable($('#recTable'), rec);
      return;
    }
    var p = rec.people[0];
    if (!p) { box.innerHTML = head + '<div class="card empty">你的帳號不列入統計</div>'; return; }
    box.innerHTML = head + '<div class="card rec-person"><div class="rec-head"><b>' + esc(p.name) + '</b>' +
      '<span class="rec-total">' + p.total + ' 次</span></div>' +
      (p.items.length ? '<ul class="rec-items">' + p.items.map(function (i) {
        return '<li><span>' + i.date.slice(5).replace('-', '/') + '</span><span>' + esc(i.name) + '</span><span class="c">' +
          i.sessions.map(BM.sess).join('、') + '</span></li>';
      }).join('') + '</ul>' : '<div class="small muted">尚無紀錄</div>') + '</div>' +
      '';
  }

  BM.modules = BM.modules || {};
  // 公告（標籤「活動」）點了：到活動報名、打開那個活動
  function openFromNews(id) {
    S.pendingOpen = id;
    if (alive() && S.tab === 'events') return openPending();
    location.replace('#/events'); // 取代公告的網址：按「上一頁」不會又跳回活動
  }
  BM.modules.events = { mount: mount, openFromNews: openFromNews, openEvent: function (id, after) { if (S.events.length) openEvent(id, after); }, mineOf: function (id) { var e = S.events.filter(function (x) { return x.id === id; })[0]; return e ? e.mine : []; } };
})();
