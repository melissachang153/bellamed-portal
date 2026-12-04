/* 附件預覽：PDF（PDF.js）、Word .docx（mammoth）、Excel .xlsx（自己讀，不用另外的程式庫）。
 * 只有第一次開這幾種檔案時才由 common.js 載入；PDF.js、mammoth 也是用到才載入（assets/vendor/）。
 * BMPreview.render(種類, blob, 放預覽的格子) → Promise<關閉時要呼叫的清理函式或 null> */
(function () {
  var V = 'assets/vendor/';
  function abs(p) { return new URL(p, document.baseURI).href; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ---------------- 載入工具（只載一次） ----------------
  var pdfLib = null, mamLib = null, sheetLib = null;
  function loadScript(src, name) {
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = abs(src);
      s.onload = function () { window[name] ? ok(window[name]) : no(new Error(name)); };
      s.onerror = function () { s.remove(); no(new Error(name)); };
      document.head.appendChild(s);
    });
  }
  // 舊版 Excel（.xls）用 SheetJS 0.20.3（從 SheetJS 官網下載；npm 上的舊版有安全漏洞，不用）
  function loadSheet() {
    return sheetLib || (sheetLib = loadScript(V + 'sheetjs/xlsx.full.min.js', 'XLSX').catch(function (e) { sheetLib = null; throw e; }));
  }
  function loadPdf() {
    return pdfLib || (pdfLib = import(abs(V + 'pdfjs/pdf.min.js')).then(function (m) {
      m.GlobalWorkerOptions.workerSrc = abs(V + 'pdfjs/pdf.worker.min.js');
      return m;
    }, function (e) { pdfLib = null; throw e; }));
  }
  function loadMammoth() {
    return mamLib || (mamLib = new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = abs(V + 'mammoth/mammoth.browser.min.js');
      s.onload = function () { window.mammoth ? ok(window.mammoth) : no(new Error('mammoth')); };
      s.onerror = function () { mamLib = null; s.remove(); no(new Error('mammoth')); };
      document.head.appendChild(s);
    }));
  }

  // ---------------- PDF：一頁一頁畫，捲到附近才畫；離很遠的頁先清掉省記憶體 ----------------
  async function pdf(blob, box) {
    var lib = await loadPdf();
    var task = lib.getDocument({
      data: new Uint8Array(await blob.arrayBuffer()),
      cMapUrl: abs(V + 'pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: abs(V + 'pdfjs/standard_fonts/'),
      useSystemFonts: false, // 字型用讀進來的資料，不用網址載入（網站的安全設定不允許載入字型網址）
      isEvalSupported: false
    });
    var doc = await task.promise, first = (await doc.getPage(1)).getViewport({ scale: 1 }), dead = false;
    box.innerHTML = '';
    for (var i = 1; i <= doc.numPages; i++) {
      var d = document.createElement('div');
      d.className = 'pv-page'; d.dataset.n = i;
      d.style.aspectRatio = first.width + ' / ' + first.height;
      box.appendChild(d);
    }
    function draw(d) {
      if (d.dataset.st) return;
      d.dataset.st = 'busy';
      doc.getPage(+d.dataset.n).then(function (pg) {
        if (dead || d.dataset.st !== 'busy') return;
        var v1 = pg.getViewport({ scale: 1 });
        d.style.aspectRatio = v1.width + ' / ' + v1.height;
        var v = pg.getViewport({ scale: (d.clientWidth || 600) / v1.width * Math.min(window.devicePixelRatio || 1, 2) });
        var c = document.createElement('canvas');
        c.width = Math.floor(v.width); c.height = Math.floor(v.height);
        d.task = pg.render({ canvasContext: c.getContext('2d'), viewport: v });
        return d.task.promise.then(function () {
          d.task = null;
          if (dead || d.dataset.st !== 'busy') return;
          d.innerHTML = ''; d.appendChild(c); d.dataset.st = 'done';
        });
      }).catch(function () { d.task = null; if (d.dataset.st === 'busy') delete d.dataset.st; });
    }
    function drop(d) {
      if (!d.dataset.st) return;
      if (d.task) { try { d.task.cancel(); } catch (e) { } d.task = null; }
      var c = d.querySelector('canvas');
      if (c) { c.width = 0; c.height = 0; }
      d.innerHTML = ''; delete d.dataset.st;
    }
    var near = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) draw(e.target); });
    }, { root: box, rootMargin: '800px 0px' });
    var far = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (!e.isIntersecting) drop(e.target); });
    }, { root: box, rootMargin: '4000px 0px' });
    box.querySelectorAll('.pv-page').forEach(function (d) { near.observe(d); far.observe(d); });
    return function () { dead = true; near.disconnect(); far.disconnect(); task.destroy(); };
  }

  // ---------------- Word .docx：mammoth 轉成 HTML，再只留安全的標籤和屬性 ----------------
  var KEEP = /^(P|H[1-6]|STRONG|B|EM|I|U|S|SUB|SUP|UL|OL|LI|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|CAPTION|A|IMG|BR|HR|SPAN|DIV|BLOCKQUOTE|PRE|CODE|DL|DT|DD)$/;
  var DROP = /^(SCRIPT|STYLE|IFRAME|FRAME|FRAMESET|OBJECT|EMBED|APPLET|LINK|META|BASE|FORM|INPUT|BUTTON|TEXTAREA|SELECT|OPTION|SVG|MATH|TEMPLATE|NOSCRIPT|VIDEO|AUDIO|SOURCE|TRACK|PICTURE|CANVAS|PORTAL)$/;
  function cleanNode(node) {
    Array.prototype.slice.call(node.childNodes).forEach(function (n) {
      if (n.nodeType === 3) return;
      if (n.nodeType !== 1) { n.remove(); return; }
      var tag = n.tagName.toUpperCase();
      if (DROP.test(tag)) { n.remove(); return; }
      if (!KEEP.test(tag)) { // 不認識的標籤：拿掉標籤、留下裡面的字
        cleanNode(n);
        while (n.firstChild) node.insertBefore(n.firstChild, n);
        n.remove(); return;
      }
      var keep = {};
      if (tag === 'A') {
        var h = (n.getAttribute('href') || '').trim();
        if (/^(https?:|mailto:)/i.test(h)) keep.href = h;
      } else if (tag === 'IMG') {
        var s = (n.getAttribute('src') || '').trim();
        if (!/^data:image\/(png|jpe?g|gif|bmp|webp);/i.test(s)) { n.remove(); return; } // 只留檔案裡附的圖，不連外部網址
        keep.src = s; keep.alt = n.getAttribute('alt') || '';
      } else if (tag === 'TD' || tag === 'TH') {
        ['colspan', 'rowspan'].forEach(function (a) { var v = n.getAttribute(a); if (/^\d{1,3}$/.test(v || '')) keep[a] = v; });
      }
      Array.prototype.slice.call(n.attributes).forEach(function (a) { n.removeAttribute(a.name); });
      Object.keys(keep).forEach(function (a) { n.setAttribute(a, keep[a]); });
      if (keep.href) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
      cleanNode(n);
    });
  }
  function cleanHtml(html) {
    var doc = new DOMParser().parseFromString('<!DOCTYPE html><body>' + html, 'text/html'); // 這裡不會執行程式、不會載入圖片
    cleanNode(doc.body);
    var frag = document.createDocumentFragment();
    Array.prototype.slice.call(doc.body.childNodes).forEach(function (n) { frag.appendChild(document.importNode(n, true)); });
    return frag;
  }
  async function docx(blob, box) {
    var m = await loadMammoth();
    var r = await m.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
    var d = document.createElement('div');
    d.className = 'pv-doc';
    d.appendChild(cleanHtml(r.value || ''));
    if (!d.textContent.trim() && !d.querySelector('img')) throw new Error('empty');
    box.innerHTML = ''; box.appendChild(d);
    return null;
  }

  // ---------------- Excel .xlsx：解壓（瀏覽器內建 DecompressionStream）、讀 XML、畫成表格 ----------------
  async function unzip(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), i, map = {}, dec = new TextDecoder();
    for (i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) break;
    if (i < 0 || dv.getUint32(i, true) !== 0x06054b50) throw new Error('zip');
    var n = dv.getUint16(i + 10, true), off = dv.getUint32(i + 16, true);
    for (var k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('zip');
      var nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true);
      map[dec.decode(u8.subarray(off + 46, off + 46 + nl))] = { m: dv.getUint16(off + 10, true), cs: dv.getUint32(off + 20, true), lho: dv.getUint32(off + 42, true) };
      off += 46 + nl + el + cl;
    }
    return function read(name) {
      var e = map[name];
      if (!e) return Promise.resolve(null);
      var p = e.lho + 30 + dv.getUint16(e.lho + 26, true) + dv.getUint16(e.lho + 28, true), data = u8.subarray(p, p + e.cs);
      if (e.m === 0) return Promise.resolve(dec.decode(data));
      if (e.m !== 8 || typeof DecompressionStream === 'undefined') return Promise.reject(new Error('zip'));
      return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    };
  }
  function xml(s) { return new DOMParser().parseFromString(s || '<x/>', 'application/xml'); }
  function tags(el, name) { return Array.prototype.slice.call(el.getElementsByTagNameNS('*', name)); }
  function textOf(el) { // 共用字串／行內字串：只拿 <t>，不拿注音 <rPh>
    return tags(el, 't').filter(function (t) { return !t.parentNode || t.parentNode.localName !== 'rPh'; }).map(function (t) { return t.textContent; }).join('');
  }
  var RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var DATE_IDS = { 14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 19: 1, 20: 1, 21: 1, 22: 1, 27: 1, 28: 1, 29: 1, 30: 1, 31: 1, 32: 1, 33: 1, 34: 1, 35: 1, 36: 1, 45: 1, 46: 1, 47: 1, 50: 1, 51: 1, 52: 1, 53: 1, 54: 1, 55: 1, 56: 1, 57: 1, 58: 1 };
  var MAX_ROWS = 3000, MAX_COLS = 200;
  function colNum(ref) { var m = /^([A-Z]+)/.exec(ref || ''), n = 0; if (!m) return -1; for (var i = 0; i < m[1].length; i++) n = n * 26 + m[1].charCodeAt(i) - 64; return n - 1; }
  function p2(n) { return ('0' + n).slice(-2); }
  function serialDate(v, d1904, fmt) {
    var ms = Math.round(((d1904 ? v + 1462 : v) - 25569) * 86400000), d = new Date(ms);
    if (isNaN(d)) return String(v);
    var day = d.getUTCFullYear() + '/' + p2(d.getUTCMonth() + 1) + '/' + p2(d.getUTCDate()), tm = p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
    if (v < 1) return tm;
    return /[hs]/i.test(fmt || '') || (v % 1 && !fmt) ? day + ' ' + tm : day;
  }
  async function readXlsx(buf) {
    var read = await unzip(buf);
    var wb = xml(await read('xl/workbook.xml')), rels = xml(await read('xl/_rels/workbook.xml.rels'));
    var ssDoc = await read('xl/sharedStrings.xml'), stDoc = await read('xl/styles.xml');
    var ss = ssDoc ? tags(xml(ssDoc), 'si').map(textOf) : [];
    var d1904 = tags(wb, 'workbookPr').some(function (e) { return /^(1|true)$/.test(e.getAttribute('date1904') || ''); });
    var fmts = {}, xf = [];
    if (stDoc) {
      var st = xml(stDoc);
      tags(st, 'numFmt').forEach(function (e) { fmts[e.getAttribute('numFmtId')] = e.getAttribute('formatCode') || ''; });
      var cx = tags(st, 'cellXfs')[0];
      if (cx) xf = tags(cx, 'xf').map(function (e) {
        var id = +e.getAttribute('numFmtId') || 0, code = fmts[id] || '';
        var bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
        return { date: !!DATE_IDS[id] || (!!code && /[ymdhs]/i.test(bare) && !/^general$/i.test(bare)), pct: id === 9 || id === 10 || /%/.test(bare), code: DATE_IDS[id] ? (id === 22 ? 'h' : id >= 18 && id <= 21 || id >= 45 ? 'hs' : '') : bare };
      });
    }
    var target = {};
    tags(rels, 'Relationship').forEach(function (r) { target[r.getAttribute('Id')] = r.getAttribute('Target') || ''; });
    var out = [];
    for (var s of tags(wb, 'sheet')) {
      var t = target[s.getAttributeNS(RID, 'id') || s.getAttribute('r:id')] || '';
      var path = t.charAt(0) === '/' ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
      var sx = await read(path);
      out.push({ name: s.getAttribute('name') || '', grid: sx ? sheetGrid(xml(sx), ss, xf, d1904) : { rows: [], merge: {}, cols: 0 } });
    }
    return out;
  }
  function sheetGrid(doc, ss, xf, d1904) {
    var rows = [], cols = 0, cut = false;
    tags(doc, 'row').forEach(function (r, ri) {
      var rn = (+r.getAttribute('r') || ri + 1) - 1;
      if (rn >= MAX_ROWS) { cut = true; return; }
      var row = rows[rn] = [];
      tags(r, 'c').forEach(function (c, ci) {
        var cn = c.getAttribute('r') ? colNum(c.getAttribute('r')) : ci;
        if (cn < 0) return;
        if (cn >= MAX_COLS) { cut = true; return; }
        var ty = c.getAttribute('t') || 'n', vEl = tags(c, 'v')[0], v = vEl ? vEl.textContent : '', out = '', num = false;
        if (ty === 's') out = ss[+v] || '';
        else if (ty === 'inlineStr') out = textOf(c);
        else if (ty === 'b') out = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
        else if (ty === 'str' || ty === 'e' || ty === 'd') out = v;
        else if (v !== '') {
          var f = xf[+c.getAttribute('s') || 0] || {}, x = Number(v);
          num = true;
          if (isNaN(x)) out = v;
          else if (f.date) out = serialDate(x, d1904, f.code);
          else if (f.pct) out = String(+(x * 100).toPrecision(12)) + '%';
          else out = String(+x.toPrecision(12));
        }
        if (out !== '') { row[cn] = { v: out, n: num }; if (cn + 1 > cols) cols = cn + 1; }
      });
    });
    var merge = {};
    tags(doc, 'mergeCell').forEach(function (m) {
      var p = (m.getAttribute('ref') || '').split(':');
      if (p.length !== 2) return;
      var r1 = +/\d+/.exec(p[0]) - 1, r2 = +/\d+/.exec(p[1]) - 1, c1 = colNum(p[0]), c2 = colNum(p[1]);
      if (!(r1 >= 0 && r2 >= r1 && c1 >= 0 && c2 >= c1) || r1 >= MAX_ROWS || c1 >= MAX_COLS) return;
      r2 = Math.min(r2, MAX_ROWS - 1); c2 = Math.min(c2, MAX_COLS - 1);
      merge[r1 + ',' + c1] = { rs: r2 - r1 + 1, cs: c2 - c1 + 1 };
      for (var a = r1; a <= r2; a++) for (var b = c1; b <= c2; b++) if (a !== r1 || b !== c1) merge[a + ',' + b] = 0;
      if (c2 + 1 > cols) cols = c2 + 1;
    });
    return { rows: rows, merge: merge, cols: cols, cut: cut };
  }
  function gridHtml(g) {
    if (!g.cols) return '<div class="pv-none">（空白）</div>';
    var h = '<table>';
    for (var r = 0; r < g.rows.length; r++) {
      var row = g.rows[r] || [];
      h += '<tr><th>' + (r + 1) + '</th>';
      for (var c = 0; c < g.cols; c++) {
        var m = g.merge[r + ',' + c];
        if (m === 0) continue;
        var cell = row[c];
        h += '<td' + (m ? (m.rs > 1 ? ' rowspan="' + m.rs + '"' : '') + (m.cs > 1 ? ' colspan="' + m.cs + '"' : '') : '') + (cell && cell.n ? ' class="n"' : '') + '>' + (cell ? esc(cell.v) : '') + '</td>';
      }
      h += '</tr>';
    }
    return h + '</table>' + (g.cut ? '<div class="pv-cut">只顯示前 ' + MAX_ROWS + ' 列，完整內容請下載</div>' : '');
  }
  // 舊版 .xls：SheetJS 讀進來，轉成和 .xlsx 一樣的表格資料（每格都當純文字顯示）
  async function readXls(buf) {
    var X = await loadSheet();
    var wb = X.read(new Uint8Array(buf), { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false, sheetRows: MAX_ROWS + 1 });
    return wb.SheetNames.map(function (name) {
      var ws = wb.Sheets[name] || {}, rows = [], cols = 0, cut = false, merge = {};
      if (ws['!ref']) {
        var R = X.utils.decode_range(ws['!ref']);
        if (R.e.r >= MAX_ROWS) { cut = true; R.e.r = MAX_ROWS - 1; }
        if (R.e.c >= MAX_COLS) { cut = true; R.e.c = MAX_COLS - 1; }
        for (var r = 0; r <= R.e.r; r++) {
          var row = rows[r] = [];
          for (var c = 0; c <= R.e.c; c++) {
            var cell = ws[X.utils.encode_cell({ r: r, c: c })];
            if (!cell || cell.v == null) continue;
            var v = cell.w != null ? String(cell.w) : String(cell.v);
            if (v === '') continue;
            row[c] = { v: v, n: cell.t === 'n' };
            if (c + 1 > cols) cols = c + 1;
          }
        }
      }
      (ws['!merges'] || []).forEach(function (m) {
        var r1 = m.s.r, c1 = m.s.c, r2 = Math.min(m.e.r, MAX_ROWS - 1), c2 = Math.min(m.e.c, MAX_COLS - 1);
        if (r1 >= MAX_ROWS || c1 >= MAX_COLS || r2 < r1 || c2 < c1) return;
        merge[r1 + ',' + c1] = { rs: r2 - r1 + 1, cs: c2 - c1 + 1 };
        for (var a = r1; a <= r2; a++) for (var b = c1; b <= c2; b++) if (a !== r1 || b !== c1) merge[a + ',' + b] = 0;
        if (c2 + 1 > cols) cols = c2 + 1;
      });
      return { name: name, grid: { rows: rows, merge: merge, cols: cols, cut: cut } };
    });
  }
  async function xlsx(blob, box, old) {
    var buf = await blob.arrayBuffer();
    var sheets = old ? await readXls(buf) : await readXlsx(buf);
    if (!sheets.length) throw new Error('empty');
    box.innerHTML = (sheets.length > 1 ? '<div class="pv-tabs">' + sheets.map(function (s, i) {
      return '<button type="button" class="btn small' + (i ? ' ghost' : '') + '" data-i="' + i + '">' + esc(s.name || ('工作表' + (i + 1))) + '</button>';
    }).join('') + '</div>' : '') + '<div class="pv-xls"></div>';
    var pane = box.querySelector('.pv-xls');
    function show(i) {
      pane.innerHTML = gridHtml(sheets[i].grid); pane.scrollTop = 0; pane.scrollLeft = 0;
      box.querySelectorAll('.pv-tabs button').forEach(function (b) { b.classList.toggle('ghost', +b.dataset.i !== i); });
    }
    box.querySelectorAll('.pv-tabs button').forEach(function (b) { b.onclick = function () { show(+b.dataset.i); }; });
    show(0);
    return null;
  }

  window.BMPreview = {
    render: function (kind, blob, box) {
      return kind === 'pdf' ? pdf(blob, box) : kind === 'docx' ? docx(blob, box) : kind === 'xlsx' ? xlsx(blob, box) : kind === 'xls' ? xlsx(blob, box, true) : Promise.reject(new Error('kind'));
    },
    _readXlsx: readXlsx, _cleanHtml: cleanHtml
  };
})();
