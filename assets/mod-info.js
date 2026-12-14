/* 功能：公告、規章。由 shell.js 掛到內容區。 */
(function () {
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var esc = BM.esc;
  function token() { return BM.store('staffToken'); }
  function api(action, data, opts) { return BM.run(function () { return BM.api(action, Object.assign({ token: token() }, data || {})); }, opts); }
  function ymd(s) { return String(s || '').slice(0, 10).replace(/-/g, '/'); }

  // 已讀紀錄：存在後端（每個人一份，換裝置也一樣）；這台裝置也記一份，畫面馬上更新
  function readSet() { return BM.store('newsRead') || {}; }
  // 畫面先標已讀、背景送出；沒送到就把這台的紀錄還原（下次打開再送一次，不跳錯誤）
  function markRead(id, kind) {
    var k = (kind || 'news') + ':' + id;
    var r = readSet(); r[k] = 1; r[id] = 1; BM.store('newsRead', r);
    return BM.api('newsRead', { token: token(), kind: kind || 'news', id: id }).catch(function () {
      var x = readSet(); delete x[k]; if (!kind || kind === 'news') delete x[id]; BM.store('newsRead', x);
    });
  }
  function isRead(id, kind) { var r = readSet(); return !!(r[(kind || 'news') + ':' + id] || (!kind && r[id])); }
  // 排定時間：日期＋整點／半點
  function whenFields(p, val) {
    var d = val ? val.slice(0, 10) : '', t = val ? val.slice(11, 16) : '09:00';
    return '<input class="input" type="date" id="' + p + 'D" min="' + BM.today() + '" value="' + esc(d) + '" style="max-width:170px">' + BM.timeInput('id="' + p + 'T" style="max-width:100px"', t, { step: 30 });
  }
  function fmtWhen(v) { return v ? v.slice(5, 10).replace('-', '/') + ' ' + v.slice(11, 16) : ''; }

  // 從後端讀附件（不公開）；同一個檔案只抓一次（記憶體快取，縮圖和點開共用）
  function fileKey(action, data) { return action + '|' + JSON.stringify(data); }
  function fileLoad(action, data) { return function () { return BM.api(action, Object.assign({ token: token() }, data)); }; }
  function thumbs(files, action, extra) {
    return '<div class="att-thumbs">' + files.map(function (f) {
      return BM.fileThumb(f, 'data-nf="' + esc(f.id) + '" data-nm="' + esc(f.name) + '" data-mt="' + esc(f.mime || '') + '"');
    }).join('') + '</div>';
  }
  function bindThumbs(root, action, extraOf) {
    $$('[data-nf]', root).forEach(function (bt) {
      var data = extraOf(bt.dataset.nf), k = fileKey(action, data), load = fileLoad(action, data);
      if (bt.classList.contains('img')) BM.fileSrc(k, load).then(function (u) { bt.style.backgroundImage = 'url("' + u + '")'; }).catch(function () { });
      // 照片預覽；PDF、Word、Excel 用 App 開啟或下載
      bt.onclick = function () {
        BM.openFile({ name: bt.dataset.nm, mime: bt.dataset.mt }, load, k)
          .catch(function (e) { BM.toast(e.message, true); });
      };
    });
  }

  // ======================= 公告 =======================
  var N = { me: null, list: [] };
  function isAdmin() { return !!(N.me && N.me.admin); }
  function mountNews(root, me, sub) {
    N.me = me;
    root.innerHTML = '<div id="modNews">' + (isAdmin() ? '<div class="bar-row"><button class="btn" id="nNew">＋ 新增</button></div>' : '') + '<div id="nList">' + BM.skel() + '</div></div>';
    if ($('#nNew')) $('#nNew').onclick = function () { openEditor(null); };
    BM.swr('news', function () { return BM.api('newsList', { token: token() }); }, function (list) {
      N.list = list;
      drawNews();
      if (sub) { var n = list.filter(function (x) { return x.id === sub; })[0]; if (n && !$('.modal-wrap')) openNews(n); sub = null; }
    });
  }
  function drawNews() {
    var box = $('#nList');
    if (!box) return;
    box.innerHTML = N.list.length ? '<div class="card news-list">' + N.list.map(function (n) {
      var unread = n.status === 'published' && !n.read && !isRead(n.id);
      var when = n.status === 'scheduled' ? '<span class="badge warn">排定 ' + esc(fmtWhen(n.publishAt)) + '</span>' :
        (n.status === 'published' && n.pushLine && !n.pushedAt && n.pushAt ? '<span class="badge warn">推播 ' + esc(fmtWhen(n.pushAt)) + '</span>' : '');
      return '<a href="#" class="ann-row' + (unread ? ' unread' : '') + '" data-n="' + esc(n.id) + '">' +
        (n.status === 'draft' ? '<span class="tag gray">草稿</span>' : n.pinned ? '<span class="tag pin">置頂</span>' : '<span class="tag">' + (n.eventId ? '活動' : '公告') + '</span>') +
        '<span class="grow">' + esc(n.title) + '</span>' + when + '<span class="d">' + (n.status === 'published' ? ymd(n.publishedAt).slice(5) : '') + '</span>' +
        '<span class="new' + (unread ? '' : ' off') + '"' + (unread ? ' aria-label="未讀"' : '') + '></span></a>';
    }).join('') + '</div>' : '<div class="card empty">—</div>';
    $$('[data-n]', box).forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); openNews(N.list.filter(function (x) { return x.id === a.dataset.n; })[0]); };
    });
  }
  function openNews(n) {
    if (!n) return;
    var sent = n.status === 'published' && !n.read ? markRead(n.id) : null;
    if (sent) n.read = true;
    // 「活動」公告：同事點了直接打開活動報名；管理員先看到公告，可以刪除或按「前往活動報名」
    if (n.eventId && !isAdmin() && BM.modules.events) return BM.modules.events.openFromNews(n.eventId);
    var m = BM.modal('<div class="art-h"><h2>' + esc(n.title) + '</h2><span id="nReaders"></span></div><div class="small muted">' + ymd(n.publishedAt || n.createdAt) + '</div>' +
      (n.body ? '<div class="news-body">' + BM.linkify(n.body) + '</div>' : '') +
      (n.files.length ? thumbs(n.files) : '') +
      (isAdmin() ? '<div class="btn-row"><button class="btn danger ghost" id="nDel">刪除</button><span class="grow"></span>' +
        (n.eventId ? '<button class="btn" id="nEv">前往活動報名</button>' : '<button class="btn" id="nEdit">編輯</button>') + '</div>' : ''));
    if ($('#nEv', m.el)) $('#nEv', m.el).onclick = function () { m.close(); BM.modules.events.openFromNews(n.eventId); };
    bindThumbs(m.el, 'newsFile', function (fid) { return { fileId: fid }; });
    // 讀過的人（自己剛讀的，送出後再查）
    if (n.status === 'published') Promise.resolve(sent).then(function () { BM.readStack($('#nReaders', m.el), 'news', n.id, token()); });
    if ($('#nEdit', m.el)) $('#nEdit', m.el).onclick = function () { m.close(); openEditor(n); };
    if ($('#nDel', m.el)) $('#nDel', m.el).onclick = async function () {
      if (!await BM.ask('刪除「' + n.title + '」？', { ok: '刪除' })) return;
      m.close();
      var old = N.list;
      BM.save({
        what: '刪除「' + n.title + '」', ok: '已刪除',
        apply: function () { N.list = old.filter(function (x) { return x.id !== n.id; }); BM.cache('news', N.list); drawNews(); return function () { N.list = old; BM.cache('news', old); drawNews(); }; },
        send: function () { return BM.api('newsDelete', { token: token(), id: n.id }); },
        done: function (list) { N.list = list; BM.cache('news', list); BM.quietApply(drawNews, 'news'); }
      });
    };
    drawNews();
  }
  function openEditor(n) {
    n = n || { id: '', title: '', body: '', pinned: false, files: [], status: 'draft' };
    var files = n.files.slice();
    var target = 'test'; // 預設推測試群組，每次都要自己改成正式群組
    var m = BM.modal('<h2>' + (n.id ? '編輯公告' : '新增公告') + '</h2>' +
      '<label class="f" for="neT">標題</label><input class="input" id="neT" maxlength="80" value="' + esc(n.title) + '">' +
      '<label class="f" for="neB">內容</label><textarea class="input" id="neB" rows="6" maxlength="5000">' + esc(n.body) + '</textarea>' +
      '<label class="f">附件</label><div class="att-files" id="neF"></div>' +
      '<div class="ne-opts"><label class="chk' + (n.pinned ? ' on' : '') + '"><input type="checkbox" id="neP"' + (n.pinned ? ' checked' : '') + '>置頂</label></div>' +
      (n.status !== 'published' ? '<label class="f">發布時間</label><div class="ne-opts"><div class="att-seg"><button type="button" data-pm="now" class="' + (n.publishAt ? '' : 'on') + '">立即</button><button type="button" data-pm="at" class="' + (n.publishAt ? 'on' : '') + '">排定</button></div>' +
        '<span id="neWhen"' + (n.publishAt ? '' : ' hidden') + '>' + whenFields('neP', n.publishAt) + '</span></div>' : '') +
      (!n.pushedAt || !n.phonePushedAt ? '<label class="f">推播</label>' +
        // 手機通知預設打勾、放前面；LINE 預設不勾
        (!n.phonePushedAt ? '<div class="ne-opts"><label class="chk' + (n.pushPhone !== false ? ' on' : '') + '"><input type="checkbox" id="neM"' + (n.pushPhone !== false ? ' checked' : '') + '>手機通知</label></div>' : '') +
        (!n.pushedAt ? '<div class="ne-opts"><label class="chk' + (n.pushLine === true ? ' on' : '') + '"><input type="checkbox" id="neL"' + (n.pushLine === true ? ' checked' : '') + '>LINE</label>' +
          '<select class="input" id="neG" style="max-width:150px"><option value="main"' + ((n.pushTarget || target) === 'main' ? ' selected' : '') + '>正式群組</option><option value="test"' + ((n.pushTarget || target) === 'test' ? ' selected' : '') + '>測試群組</option></select></div>' : '') +
        '<div class="ne-opts"><div class="att-seg"><button type="button" data-qm="same" class="' + (n.pushAt ? '' : 'on') + '">同發布時間</button><button type="button" data-qm="at" class="' + (n.pushAt ? 'on' : '') + '">另訂</button></div>' +
        '<span id="nePushWhen"' + (n.pushAt ? '' : ' hidden') + '>' + whenFields('neQ', n.pushAt) + '</span></div>' : '') +
      '<div class="btn-row">' + (n.status === 'published' || n.status === 'scheduled' ? '<button class="btn ghost" id="neUn">撤回</button>' : '<button class="btn ghost" id="neD">草稿</button>') +
      '<span class="grow"></span><button class="btn" id="neOk">' + (n.status === 'published' ? '儲存' : '發布') + '</button></div>');
    var el = m.el;
    $$('.chk input', el).forEach(function (i) { i.onchange = function () { i.parentElement.classList.toggle('on', i.checked); }; });
    var pubMode = n.publishAt ? 'at' : 'now', pushMode = n.pushAt ? 'at' : 'same';
    var setBtn = function () { if ($('#neOk', el) && n.status !== 'published') $('#neOk', el).textContent = pubMode === 'at' ? '排定發布' : '發布'; };
    $$('[data-pm]', el).forEach(function (b) { b.onclick = function () { pubMode = b.dataset.pm; $$('[data-pm]', el).forEach(function (x) { x.classList.toggle('on', x === b); }); $('#neWhen', el).hidden = pubMode !== 'at'; setBtn(); }; });
    $$('[data-qm]', el).forEach(function (b) { b.onclick = function () { pushMode = b.dataset.qm; $$('[data-qm]', el).forEach(function (x) { x.classList.toggle('on', x === b); }); $('#nePushWhen', el).hidden = pushMode !== 'at'; }; });
    setBtn();
    var whenOf = function (p) { var d = $('#' + p + 'D', el).value; return d ? d + 'T' + $('#' + p + 'T', el).value : ''; };
    var drawFiles = function () {
      $('#neF', el).innerHTML = files.map(BM.fileChip).join('') +
        (files.length < 10 ? '<label class="file-add">＋ 加入檔案或圖片<input type="file" id="nePick" accept="' + BM.FILE_ACCEPT + '" multiple hidden></label>' : '');
      BM.bindChips($('#neF', el), files);
      $$('[data-rm]', el).forEach(function (x) { x.onclick = function () { files.splice(+x.dataset.rm, 1); drawFiles(); }; });
      $('#nePick', el) && ($('#nePick', el).onchange = async function () {
        var list = Array.prototype.slice.call(this.files, 0, 10 - files.length);
        for (var i = 0; i < list.length; i++) files.push(BM.keepLocal(await upload(list[i]), list[i]));
        drawFiles();
      });
    };
    drawFiles();
    var save = async function (publish, unpublish) {
      var x = { id: n.id, title: $('#neT', el).value.trim(), body: $('#neB', el).value, pinned: $('#neP', el).checked, files: files };
      if (!x.title) return BM.toast('請填寫標題', true);
      var pushLine = publish && $('#neL', el) && $('#neL', el).checked;
      var pushPhone = publish && $('#neM', el) && $('#neM', el).checked;
      var tgt = $('#neG', el) ? $('#neG', el).value : 'test';
      var publishAt = publish && n.status !== 'published' && pubMode === 'at' ? whenOf('neP') : '';
      var pushAt = (pushLine || pushPhone) && pushMode === 'at' ? whenOf('neQ') : '';
      var nowMin = BM.today() + 'T' + new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000).toTimeString().slice(0, 5);
      if (publish && n.status !== 'published' && pubMode === 'at' && (!publishAt || publishAt <= nowMin)) return BM.toast('請選擇未來的發布時間', true);
      if ((pushLine || pushPhone) && pushMode === 'at' && (!pushAt || pushAt <= nowMin)) return BM.toast('請選擇未來的推播時間', true);
      if (pushAt && publishAt && pushAt < publishAt) return BM.toast('推播時間不能早於發布時間', true);
      if (pushLine || pushPhone) {
        var whenTxt = pushAt ? fmtWhen(pushAt) : publishAt ? fmtWhen(publishAt) : '現在';
        var how = [pushPhone ? '手機通知' : '', pushLine ? 'LINE ' + (tgt === 'main' ? '正式群組' : '測試群組') : ''].filter(Boolean).join('、');
        if (!await BM.ask((publishAt ? '排定 ' + fmtWhen(publishAt) + ' 發布' : '發布') + '，' + whenTxt + ' 推播（' + how + '）？', { ok: '確定' })) return;
      }
      var r = await api('newsSave', { news: x, publish: publish, unpublish: !!unpublish, pushLine: pushLine, pushPhone: pushPhone, pushTarget: tgt, publishAt: publishAt, pushAt: pushAt });
      N.list = r.list; BM.cache('news', N.list);
      var fails = [r.pushed && !r.pushed.ok ? 'LINE：' + r.pushed.error : '', r.phoned && !r.phoned.ok ? '手機通知：' + r.phoned.error : ''].filter(Boolean);
      if (fails.length) BM.notice('已發布，但推播沒有送出。\n' + fails.join('\n'));
      else BM.toast(publishAt ? '已排定 ' + fmtWhen(publishAt) + ' 發布' : publish ? '已發布' : '已儲存');
      m.close(); drawNews();
    };
    if ($('#neD', el)) $('#neD', el).onclick = function () { save(false); };
    if ($('#neUn', el)) $('#neUn', el).onclick = async function () {
      if (!await BM.ask('確定撤回「' + (n.title || '這則公告') + '」？\n撤回後變回草稿，' + (n.status === 'scheduled' ? '時間到也不會發布。' : '同仁就看不到這則公告。'), { ok: '撤回', cancel: '返回' })) return;
      save(false, true);
    };
    // 已發布的公告按「儲存」：只改內容；如果還沒推播又勾了推播，就照設定推播
    $('#neOk', el).onclick = function () { save(n.status === 'published' ? !!(($('#neL', el) && $('#neL', el).checked) || ($('#neM', el) && $('#neM', el).checked)) : true); };
  }
  function upload(file, action) {
    return new Promise(function (resolve, reject) {
      if (file.size > 15 * 1024 * 1024) { BM.toast('檔案太大（上限 15 MB）', true); return reject(new Error('too big')); }
      var r = new FileReader();
      r.onload = function () { api(action || 'newsUpload', { name: file.name, mimeType: BM.mimeOf(file), base64: String(r.result).split(',')[1] }).then(resolve, reject); };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  // ======================= 規章 =======================
  var R = { me: null };
  function isHR() { return !!(R.me && (R.me.admin || R.me.role === 'admin')); }
  function mountRules(root, me, sub) {
    R.me = me;
    if (sub) return renderDoc(root, sub);
    root.innerHTML = '<div id="modRules">' + (R.me.admin ? '<div class="bar-row"><button class="btn" id="rNew">＋ 新增</button></div>' : '') + '<div id="rList">' + BM.skel() + '</div></div>';
    if ($('#rNew')) $('#rNew').onclick = function () { openRuleEditor(null); };
    BM.swr('rules', function () { return BM.api('rulesList', { token: token() }); }, function (list) {
      var box = $('#rList');
      if (!box) return;
      box.innerHTML = list.length ? '<div class="card">' + list.map(function (d) {
        return '<a class="doc-row" href="#/rules/' + esc(d.id) + '"><span class="doc-ty' + (d.video ? ' v' : '') + '">' + (d.video ? '影片' : '頁面') + '</span>' +
          '<span class="grow"><b>' + esc(d.title) + '</b><small>' + ymd(d.date) + '</small></span>' + (d.whoLabel ? '<span class="tag gray">' + esc(d.whoLabel) + '</span>' : '') + '<span class="go">›</span></a>';
      }).join('') + '</div>' : '<div class="card empty">—</div>';
    });
  }
  function bodyHtml(t) {
    return String(t || '').split(/\n{2,}/).map(function (p) { return '<p>' + BM.linkify(p).replace(/\n/g, '<br>') + '</p>'; }).join('');
  }
  // 影片在畫面下方播放，後面的規章頁面照樣可以捲動；換頁就關掉
  function openVideo(d) {
    var old = document.querySelector('.vdock');
    if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'vdock';
    el.innerHTML = '<div class="vd-head"><b>' + esc(d.videoLabel || '觀看影片') + '</b><button type="button" class="vd-x" aria-label="關閉">×</button></div>' +
      '<div class="video-wrap"><iframe src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(d.video) +
      '?rel=0&autoplay=1&playsinline=1" title="' + esc(d.videoLabel || d.title) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>';
    document.body.appendChild(el);
    document.body.classList.add('has-vdock');
    var close = function () { el.remove(); document.body.classList.remove('has-vdock'); window.removeEventListener('hashchange', close); };
    el.querySelector('.vd-x').onclick = close;
    window.addEventListener('hashchange', close);
  }
  function renderDoc(root, id) {
    root.innerHTML = '<div id="modRules">' + BM.skel() + '</div>';
    var shown = false;
    BM.swr('rule_' + id, function () { return BM.api('ruleDoc', { token: token(), id: id }); }, function (d) {
      var box = $('#modRules');
      if (!box) return;
      var h = $('.page-head h2');
      if (h) h.innerHTML = '<a class="crumb" href="#/rules">規章 ›</a>' + esc(d.title);
      var html = d.builtin ? d.html : bodyHtml(d.body);
      var tmp = document.createElement('div');
      tmp.innerHTML = html;
      var heads = $$('h3[id]', tmp);
      var meta = [d.sub, d.meta].filter(Boolean);
      box.innerHTML = (meta.length ? '<div class="doc-meta">' + meta.map(esc).join('<br>') + '</div>' : '') +
        ((d.video || R.me.admin) ? '<div class="bar-row">' + (d.video ? '<button type="button" class="vbtn" id="rVideo"><i>▶</i>' + esc(d.videoLabel || '觀看影片') + '</button>' : '') +
          (R.me.admin ? '<span class="grow"></span><button class="btn small ghost" id="rEdit">編輯</button>' : '') + '</div>' : '') +
        (heads.length ? '<nav class="toc">' + heads.map(function (x) { return '<a href="#" data-to="' + x.id + '">' + esc(x.textContent) + '</a>'; }).join('') + '</nav>' : '') +
        (html ? '<div class="card manual' + (d.builtin ? ' manual-box' : '') + '" id="manBox">' + html + '</div>' : '') +
        ((d.files || []).length ? '<div class="card">' + thumbs(d.files) + '</div>' : '');
      bindThumbs(box, 'ruleFile', function (fid) { return { id: d.id, fileId: fid }; });
      if ($('#rVideo', box)) $('#rVideo', box).onclick = function () { openVideo(d); };
      if ($('#rEdit', box)) $('#rEdit', box).onclick = function () { openRuleEditor(d); };
      var sent = isRead(id, 'rule') ? null : markRead(id, 'rule');
      // 標題右邊：讀過的人（只查一次）
      if (!shown && h) {
        shown = true;
        var old = document.getElementById('rReaders');
        if (old) old.remove();
        var rb = document.createElement('span');
        rb.id = 'rReaders';
        h.parentNode.insertBefore(rb, h.nextSibling);
        Promise.resolve(sent).then(function () { BM.readStack(rb, 'rule', id, token()); });
      }
      // 內容在固定範圍內捲動；點目錄就捲到那一章
      var mb = $('#manBox', box);
      $$('[data-to]', box).forEach(function (a) {
        a.onclick = function (e) {
          e.preventDefault();
          var t = document.getElementById(a.dataset.to);
          if (!t || !mb) return;
          mb.scrollTo({ top: t.getBoundingClientRect().top - mb.getBoundingClientRect().top + mb.scrollTop - 8, behavior: 'smooth' });
          var r = mb.getBoundingClientRect();
          if (r.top < 60 || r.top > window.innerHeight - 200) window.scrollTo({ top: r.top + window.scrollY - 70, behavior: 'smooth' });
        };
      });
    });
  }
  // 新增／編輯規章：標題、內容、附件、影片（入口名稱＋YouTube 網址）、可以看見、推至公告
  async function openRuleEditor(d) {
    // 人員名單：同一次開網頁內只抓一次，之後直接打開
    var P = BM.memCached('rulePeople');
    if (P) BM.api('rulePeople', { token: token() }).then(function (x) { BM.memCache('rulePeople', x); }, function () { });
    else { P = await api('rulePeople', {}); BM.memCache('rulePeople', P); }
    d = d || { id: '', builtin: false, title: '', body: '', files: [], video: '', videoLabel: '', who: 'all', allow: [] };
    var files = (d.files || []).slice();
    var who = d.who === 'all' ? 'all' : 'custom';
    var allow = {};
    if (d.who === 'custom') (d.allow || []).forEach(function (id) { allow[id] = true; });
    if (d.who === 'manager') P.people.forEach(function (p) { if (p.group === 'manager') allow[p.id] = true; });
    var open = {};
    var m = BM.modal('<h2>' + (d.id ? '編輯規章' : '新增規章') + '</h2>' +
      '<label class="f" for="reT">標題</label><input class="input" id="reT" maxlength="80" value="' + esc(d.title) + '">' +
      (d.builtin ? '' : '<label class="f" for="reB">內容</label><textarea class="input" id="reB" rows="8" maxlength="50000">' + esc(d.body) + '</textarea>' +
        '<label class="f">附件</label><div class="att-files" id="reF"></div>') +
      '<div class="row2"><div><label class="f" for="reVL">影片入口名稱</label><input class="input" id="reVL" maxlength="30" value="' + esc(d.videoLabel || '') + '"></div>' +
      '<div><label class="f" for="reV">YouTube 網址</label><input class="input" id="reV" value="' + esc(d.video ? 'https://youtu.be/' + d.video : '') + '"></div></div>' +
      '<label class="f">可以看見</label><div class="att-seg"><button type="button" data-who="all">全部</button><button type="button" data-who="custom">指定</button></div>' +
      '<div id="reWho"></div>' +
      '<label class="chk to-news" id="reNewsL"><input type="checkbox" id="reNews">推至公告</label>' +
      '<div class="btn-row">' + (d.id && !d.builtin ? '<button class="btn danger ghost" id="reDel">刪除</button>' : '') + '<span class="grow"></span><button class="btn" id="reOk">儲存</button></div>');
    var el = m.el;
    var ck = function (on, all, attr) { return '<button type="button" class="ck ' + (all && on === all ? 'on' : on ? 'part' : '') + '" ' + attr + ' aria-label="勾選"></button>'; };
    var drawWho = function () {
      $$('[data-who]', el).forEach(function (b) { b.classList.toggle('on', b.dataset.who === who); });
      // 指定時不能推至公告（公告所有人都看得到）
      var nb = $('#reNews', el);
      if (who !== 'all') { nb.checked = false; nb.parentElement.classList.remove('on'); }
      nb.disabled = who !== 'all';
      $('#reNewsL', el).classList.toggle('dis', who !== 'all');
      if (who === 'all') { $('#reWho', el).innerHTML = ''; return; }
      $('#reWho', el).innerHTML = '<div class="who-box">' + P.groups.map(function (g) {
        var ps = P.people.filter(function (p) { return p.group === g[0]; });
        if (!ps.length) return '';
        var on = ps.filter(function (p) { return allow[p.id]; }).length;
        return '<div class="who-g"><div class="who-gh">' + ck(on, ps.length, 'data-gall="' + g[0] + '"') + '<b>' + g[1] + '</b><button type="button" class="gk-n" data-gopen="' + g[0] + '">' + on + '/' + ps.length + ' ' + (open[g[0]] ? '▾' : '▸') + '</button></div>' +
          (open[g[0]] ? '<div class="who">' + ps.map(function (p) {
            return '<label class="chk' + (allow[p.id] ? ' on' : '') + '"><input type="checkbox" data-one="' + p.id + '"' + (allow[p.id] ? ' checked' : '') + '>' + esc((p.name ? p.name + ' ' : '') + p.en) + '</label>';
          }).join('') + '</div>' : '') + '</div>';
      }).join('') + '</div>';
      $$('[data-gall]', el).forEach(function (b) {
        b.onclick = function () {
          var ps = P.people.filter(function (p) { return p.group === b.dataset.gall; });
          var all = ps.every(function (p) { return allow[p.id]; });
          ps.forEach(function (p) { allow[p.id] = !all; });
          drawWho();
        };
      });
      $$('[data-gopen]', el).forEach(function (b) { b.onclick = function () { open[b.dataset.gopen] = !open[b.dataset.gopen]; drawWho(); }; });
      $$('[data-one]', el).forEach(function (c) { c.onchange = function () { allow[c.dataset.one] = c.checked; drawWho(); }; });
    };
    $$('[data-who]', el).forEach(function (b) { b.onclick = function () { who = b.dataset.who; drawWho(); }; });
    $('#reNews', el).onchange = function () { this.parentElement.classList.toggle('on', this.checked); };
    drawWho();
    var drawFiles = function () {
      if (!$('#reF', el)) return;
      $('#reF', el).innerHTML = files.map(BM.fileChip).join('') +
        (files.length < 10 ? '<label class="file-add">＋ 加入檔案或圖片<input type="file" id="rePick" accept="' + BM.FILE_ACCEPT + '" multiple hidden></label>' : '');
      BM.bindChips($('#reF', el), files);
      $$('[data-rm]', el).forEach(function (x) { x.onclick = function () { files.splice(+x.dataset.rm, 1); drawFiles(); }; });
      if ($('#rePick', el)) $('#rePick', el).onchange = async function () {
        var list = Array.prototype.slice.call(this.files, 0, 10 - files.length);
        for (var i = 0; i < list.length; i++) files.push(BM.keepLocal(await upload(list[i], 'ruleUpload'), list[i]));
        drawFiles();
      };
    };
    drawFiles();
    $('#reOk', el).onclick = async function () {
      var x = { id: d.id, title: $('#reT', el).value.trim(), body: $('#reB', el) ? $('#reB', el).value : '', files: files,
        video: $('#reV', el).value.trim(), videoLabel: $('#reVL', el).value.trim(), who: who, allow: Object.keys(allow).filter(function (id) { return allow[id]; }) };
      if (!x.title) return BM.toast('請填寫標題', true);
      if (who === 'custom' && !x.allow.length && !await BM.ask('沒有勾選任何人，只有 HR 看得到。確定？')) return;
      var toNews = $('#reNews', el).checked;
      var r = await api('ruleSave', { doc: x, toNews: toNews });
      // 不清掉暫存：先放剛存的內容，背景重抓列表和公告，回來再安靜更新
      var oldDoc = BM.cached('rule_' + r.id);
      if (oldDoc) BM.cache('rule_' + r.id, Object.assign({}, oldDoc, x, { id: r.id }));
      BM.refresh('rules', function () { return BM.api('rulesList', { token: token() }); });
      if (toNews) BM.refresh('news', function () { return BM.api('newsList', { token: token() }); });
      BM.toast(toNews ? '已儲存，並發布到公告' : '已儲存');
      m.close();
      BM.go('rules/' + r.id);
      if (location.hash === '#/rules/' + r.id) renderDoc($('#modRoot'), r.id);
    };
    if ($('#reDel', el)) $('#reDel', el).onclick = async function () {
      if (!await BM.ask('刪除「' + d.title + '」？', { ok: '刪除' })) return;
      m.close();
      var old = BM.cached('rules');
      BM.save({
        what: '刪除「' + d.title + '」', ok: '已刪除',
        apply: function () { if (Array.isArray(old)) BM.cache('rules', old.filter(function (x) { return x.id !== d.id; })); BM.go('rules'); return function () { BM.cache('rules', old); if (location.hash === '#/rules') BM.modules.rules.mount($('#modRoot'), R.me); }; },
        send: function () { return BM.api('ruleDelete', { token: token(), id: d.id }); },
        done: function () { BM.refresh('rules', function () { return BM.api('rulesList', { token: token() }); }); }
      });
    };
  }

  // 預先載入（登入後閒置時，由 shell.js 呼叫）
  BM.modules.news = { mount: mountNews, isRead: isRead, markRead: markRead, warm: function () { BM.warm('news', function () { return BM.api('newsList', { token: token() }); }); } };
  BM.modules.rules = { mount: mountRules, warm: function () { BM.warm('rules', function () { return BM.api('rulesList', { token: token() }); }); } };
})();
