/* 附件上傳檢查（全站共用）。網頁選檔時先檢查一次，後端存檔前用同一份規則再檢查一次。
 * gas/UploadCore.gs = 第一行註解 + 這份全文（改這份之後要重新產生）。
 * 只看檔案本身：副檔名、大小、檔頭、Office 檔的結構和巨集。做不到的（防毒掃描、PDF 裡的程式）見交接表。
 * bytes 可以是 Uint8Array（網頁）或 -128～127 的陣列（Apps Script）；錄音、影片只看開頭，不整檔掃描。 */
var UploadCore = (function () {
  var MB = 1024 * 1024;
  // 種類 → 副檔名
  var GROUP = {
    photo: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'],
    pdf: ['pdf'],
    word: ['docx', 'doc'],
    excel: ['xlsx', 'xls'],
    audio: ['m4a', 'mp3', 'wav', 'aac', 'amr', 'ogg', 'opus', 'flac', 'wma'],
    video: ['mp4', 'mov', 'm4v', '3gp', 'webm', 'avi'],
    text: ['txt'],
    slide: ['pptx']
  };
  var MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
    pdf: 'application/pdf', doc: 'application/msword', xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', amr: 'audio/amr', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', wma: 'audio/x-ms-wma',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', '3gp': 'video/3gpp', webm: 'video/webm', avi: 'video/x-msvideo',
    txt: 'text/plain'
  };
  // 每個上傳口：allow＝可以收的種類；keep＝原本就開放、還沒決定要不要留的種類（決定不收就從 keep 拿掉）；mb＝大小上限；big＝個別種類的上限
  var OFFICE = ['photo', 'pdf', 'word', 'excel'];
  var PLACE = {
    att: { label: '出勤', allow: OFFICE, mb: 8 },
    news: { label: '公告', allow: OFFICE, mb: 15 },
    rule: { label: '規章', allow: OFFICE, mb: 15 },
    event: { label: '醫學會', allow: OFFICE, keep: ['slide', 'text'], mb: 15 },
    'case': { label: '申請與通報', allow: OFFICE, keep: ['slide', 'text', 'audio', 'video'], mb: 15, big: { audio: 35 } },
    caseRec: { label: '申請與通報', allow: ['audio', 'text', 'pdf', 'word'], mb: 15, big: { audio: 35 } }, // 訪談的錄音／逐字稿
    caseScan: { label: '申請與通報', allow: ['photo', 'pdf'], mb: 15 },
    cert: { label: '申請與通報', allow: ['pdf'], mb: 15 },
    sign: { label: '簽名', exts: ['png'], mb: 0.4 },
    repair: { label: '設備維修', allow: ['photo', 'video'], mb: 20 },
    feedback: { label: '問題回報', allow: ['photo'], mb: 8 },
    avatar: { label: '頭貼', exts: ['jpg'], mb: 0.1 }
  };
  var MACRO_EXT = ['docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'xla', 'xlm', 'pptm', 'potm', 'ppsm', 'ppam', 'sldm'];
  var ZIP_EXT = ['zip', 'rar', '7z', 'gz', 'tgz', 'tar', 'bz2', 'xz', 'cab', 'arj', 'lzh', 'ace', 'iso', 'img', 'vhd', 'vhdx', 'dmg'];
  var RUN_EXT = ['exe', 'com', 'scr', 'pif', 'cpl', 'dll', 'sys', 'ocx', 'msi', 'msp', 'msix', 'appx', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'mjs', 'ws', 'wsf', 'wsh', 'hta', 'sct',
    'jar', 'apk', 'ipa', 'app', 'pkg', 'deb', 'rpm', 'sh', 'py', 'pl', 'rb', 'php', 'asp', 'aspx', 'jsp', 'reg', 'inf', 'lnk', 'url', 'webloc', 'desktop', 'scf', 'library-ms', 'settingcontent-ms'];
  var OTHER_EXT = ['html', 'htm', 'xhtml', 'shtml', 'mht', 'mhtml', 'svg', 'svgz', 'xml', 'xsl', 'chm', 'hlp', 'swf', 'iqy', 'slk', 'rtf', 'one', 'xlsb'];
  var SAY = {
    empty: '檔案是空的',
    macro: '這個檔案含有巨集，請另存成不含巨集的檔案再上傳',
    zip: '不能上傳壓縮檔，請解壓縮後分開上傳',
    noext: '檔名沒有副檔名，看不出是什麼檔案',
    lock: '有密碼的檔案無法檢查，請先取消密碼再上傳',
    broken: '檔案損壞或無法檢查，請重新存檔再上傳',
    embed: '檔案裡夾帶了程式或含巨集的檔案，不能上傳'
  };
  function has(list, x) { return !!list && list.indexOf(x) >= 0; }
  function groupOf(ext) { for (var g in GROUP) if (has(GROUP[g], ext)) return g; return ''; }
  function groups(p) { return (p.allow || []).concat(p.keep || []); }
  function extsOf(place) {
    var p = PLACE[place];
    return p.exts || [].concat.apply([], groups(p).map(function (g) { return GROUP[g]; }));
  }
  function limitMB(place, ext) { var p = PLACE[place]; return (p.big && p.big[groupOf(ext)]) || p.mb; }
  function mbText(n) { return n < 1 ? Math.round(n * 1000) + ' KB' : n + ' MB'; }

  // ---------------- 檔名 ----------------
  function extOf(name) { var m = /\.([A-Za-z0-9-]{1,20})$/.exec(String(name || '').trim()); return m ? m[1].toLowerCase() : ''; }
  // 清掉控制字元、看不見和反向排列的字元、路徑；中間藏的副檔名（x.exe.pdf）把點改成底線；太長時保留副檔名
  function cleanName(name) {
    var s = String(name || '');
    if (s.normalize) s = s.normalize('NFC');
    s = s.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff9-\uffff]/g, '');
    s = s.split(/[\\\/]/).pop().replace(/[<>:"|?*]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
    var ext = extOf(s), base = ext ? s.slice(0, s.length - ext.length - 1) : s;
    base = base.replace(/\.([A-Za-z0-9-]{1,20})(?=\s*(\.|$))/g, function (m, x) {
      x = x.toLowerCase();
      return MIME[x] || has(MACRO_EXT, x) || has(ZIP_EXT, x) || has(RUN_EXT, x) || has(OTHER_EXT, x) ? '_' + m.slice(1) : m;
    }).replace(/\s+$/, '') || 'file';
    var max = 80 - (ext ? ext.length + 1 : 0);
    if (base.length > max) base = base.slice(0, max).replace(/[\ud800-\udbff]$/, '');
    return ext ? base + '.' + ext : base;
  }

  // ---------------- 讀位元組 ----------------
  function at(b, i) { return b[i] & 255; }
  function u16(b, i) { return at(b, i) | at(b, i + 1) << 8; }
  function u32(b, i) { return (at(b, i) | at(b, i + 1) << 8 | at(b, i + 2) << 16) + at(b, i + 3) * 16777216; }
  function str(b, i, n) { var s = ''; for (var k = 0; k < n && i + k < b.length; k++) s += String.fromCharCode(at(b, i + k)); return s; }
  function hex(b, i, want) { for (var k = 0; k < want.length; k += 2) if (at(b, i + k / 2) !== parseInt(want.substr(k, 2), 16) || i + k / 2 >= b.length) return false; return true; }

  // ---------------- 檔頭 ----------------
  var HEIC = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];
  function headOk(ext, b) {
    var box = str(b, 4, 4), brand = str(b, 8, 4).toLowerCase();
    switch (ext) {
      case 'jpg': case 'jpeg': return hex(b, 0, 'ffd8ff');
      case 'png': return hex(b, 0, '89504e470d0a1a0a');
      case 'gif': return /^GIF8[79]a$/.test(str(b, 0, 6));
      case 'webp': return str(b, 0, 4) === 'RIFF' && str(b, 8, 4) === 'WEBP';
      case 'heic': case 'heif': return box === 'ftyp' && has(HEIC, brand);
      case 'pdf': return !/^\s*<|^MZ|^PK/.test(str(b, 0, 16)) && str(b, 0, 1024).indexOf('%PDF-') >= 0;
      case 'm4a': return box === 'ftyp' && !has(HEIC, brand);
      case 'mp3': return str(b, 0, 3) === 'ID3' || (at(b, 0) === 255 && (at(b, 1) & 0xe0) === 0xe0 && (at(b, 1) & 6) !== 0 && b.length > 1);
      case 'wav': return /^(RIFF|RF64)$/.test(str(b, 0, 4)) && str(b, 8, 4) === 'WAVE';
      case 'aac': return str(b, 0, 3) === 'ID3' || str(b, 0, 4) === 'ADIF' || (at(b, 0) === 255 && (at(b, 1) & 0xf6) === 0xf0);
      case 'amr': return str(b, 0, 5) === '#!AMR';
      case 'ogg': case 'opus': return str(b, 0, 4) === 'OggS';
      case 'flac': return str(b, 0, 4) === 'fLaC';
      case 'wma': return hex(b, 0, '3026b2758e66cf11');
      case 'mp4': case 'm4v': case '3gp': return box === 'ftyp' && !has(HEIC, brand);
      case 'mov': return (box === 'ftyp' && !has(HEIC, brand)) || has(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot'], box);
      case 'webm': return hex(b, 0, '1a45dfa3');
      case 'avi': return str(b, 0, 4) === 'RIFF' && str(b, 8, 4) === 'AVI ';
      case 'txt': return textOk(b);
    }
    return false;
  }
  function textOk(b) {
    var h = str(b, 0, 512).replace(/\u0000/g, '').replace(/^(\u00ef\u00bb\u00bf|\u00ff\u00fe|\u00fe\u00ff)/, '');
    if (/^(MZ|PK|%PDF|#!|\{\\rtf)/.test(h) || /^\s*<(!doctype|html|head|body|script|svg|\?xml|\?php)/i.test(h)) return false;
    if (hex(b, 0, 'fffe') || hex(b, 0, 'feff')) return true; // UTF-16 的文字檔本來就有 0
    for (var i = 0, n = Math.min(b.length, 65536); i < n; i++) if (at(b, i) === 0) return false;
    return true;
  }

  // ---------------- ZIP（docx／xlsx／pptx） ----------------
  function zipList(b) {
    var n = b.length, e = -1, i;
    if (n < 22 || !hex(b, 0, '504b0304')) return null;
    for (i = n - 22; i >= Math.max(0, n - 65557); i--) if (at(b, i) === 0x50 && hex(b, i, '504b0506') && i + 22 + u16(b, i + 20) === n) { e = i; break; }
    if (e < 0) return null;
    var count = u16(b, e + 10), size = u32(b, e + 12), off = u32(b, e + 16), end = off + size, out = [], seen = {};
    if (count === 65535 || off === 4294967295 || end > e || !count) return null;
    for (i = off; i < end;) {
      if (i + 46 > end || !hex(b, i, '504b0102') || out.length >= 20000) return null;
      var nl = u16(b, i + 28), x = { flag: u16(b, i + 8), method: u16(b, i + 10), csize: u32(b, i + 20), at: u32(b, i + 42), name: str(b, i + 46, nl).replace(/\\/g, '/') };
      var k = x.name.toLowerCase();
      if (seen['$' + k]) return null; // 同名兩份：不同程式讀到的可能不一樣
      seen['$' + k] = 1; x.key = k; out.push(x);
      i += 46 + nl + u16(b, i + 30) + u16(b, i + 32);
    }
    return out.length === count ? out : null;
  }
  function zipRead(b, x, max) {
    if (x.flag & 1 || !hex(b, x.at, '504b0304')) return null;
    var s = x.at + 30 + u16(b, x.at + 26) + u16(b, x.at + 28);
    if (s + x.csize > b.length) return null;
    if (x.method === 0) return x.csize > max ? null : str(b, s, x.csize);
    return x.method === 8 ? inflate(b, s, s + x.csize, max) : null;
  }
  // 解壓一小段（只用來讀 [Content_Types].xml；超過 max 就放棄，不怕壓縮炸彈）
  function inflate(b, pos, end, max) {
    var bit = 0, nb = 0, out = [];
    function bits(n) {
      while (nb < n) { if (pos >= end) throw 0; bit |= at(b, pos++) << nb; nb += 8; }
      var v = bit & ((1 << n) - 1); bit >>>= n; nb -= n; return v;
    }
    function table(len) {
      var cnt = [], off = [0], sym = [], i;
      for (i = 0; i < 16; i++) cnt[i] = 0;
      len.forEach(function (l) { cnt[l]++; });
      cnt[0] = 0;
      for (i = 1; i < 16; i++) off[i] = off[i - 1] + cnt[i - 1];
      len.forEach(function (l, s) { if (l) sym[off[l]++] = s; });
      return { cnt: cnt, sym: sym };
    }
    function decode(t) {
      var code = 0, first = 0, idx = 0;
      for (var l = 1; l < 16; l++) {
        code |= bits(1);
        if (code - t.cnt[l] < first) return t.sym[idx + (code - first)];
        idx += t.cnt[l]; first = (first + t.cnt[l]) << 1; code <<= 1;
      }
      throw 0;
    }
    var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    var LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    var DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    var ORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    try {
      for (var last = 0; !last;) {
        last = bits(1);
        var type = bits(2), i, lt, dt;
        if (type === 0) {
          bit = 0; nb = 0;
          var n = u16(b, pos); pos += 4;
          if (pos + n > end || out.length + n > max) return null;
          for (i = 0; i < n; i++) out.push(at(b, pos++));
          continue;
        }
        if (type === 3) return null;
        var len = [];
        if (type === 1) {
          for (i = 0; i < 288; i++) len.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
          lt = table(len); len = [];
          for (i = 0; i < 30; i++) len.push(5);
          dt = table(len);
        } else {
          var nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = [];
          for (i = 0; i < 19; i++) cl[i] = 0;
          for (i = 0; i < nc; i++) cl[ORD[i]] = bits(3);
          var ct = table(cl);
          while (len.length < nl + nd) {
            var s = decode(ct), p = 0, r;
            if (s < 16) { len.push(s); continue; }
            if (s === 16) { if (!len.length) return null; p = len[len.length - 1]; r = 3 + bits(2); } else r = s === 17 ? 3 + bits(3) : 11 + bits(7);
            while (r--) len.push(p);
          }
          if (len.length > nl + nd) return null;
          lt = table(len.slice(0, nl)); dt = table(len.slice(nl));
        }
        for (;;) {
          var c = decode(lt);
          if (c === 256) break;
          if (c === undefined || c > 285) return null;
          if (c < 256) out.push(c);
          else {
            var L = LB[c - 257] + bits(LX[c - 257]), ds = decode(dt);
            if (ds === undefined || ds > 29) return null;
            var D = DB[ds] + bits(ds < 2 ? 0 : (ds >> 1) - 1);
            if (D > out.length) return null;
            while (L--) out.push(out[out.length - D]);
          }
          if (out.length > max) return null;
        }
      }
    } catch (e) { return null; }
    return str(out, 0, out.length);
  }
  var MAIN = {
    docx: /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml/i,
    xlsx: /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\.main\+xml/i,
    pptx: /application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation\.main\+xml/i
  };
  var ROOT = { docx: 'word/', xlsx: 'xl/', pptx: 'ppt/' };
  function checkOoxml(ext, b) {
    if (hex(b, 0, 'd0cf11e0a1b11ae1')) { var o = ole(b); return o && has(o.names, 'encryptedpackage') ? 'lock' : 'fake'; }
    if (!hex(b, 0, '504b0304')) return 'fake';
    var list = zipList(b), ct = null, inside = false, used = {}, i, k;
    if (!list) return 'broken';
    for (i = 0; i < list.length; i++) {
      k = list[i].key; used['$' + k.split('.').pop()] = 1;
      if (/(^|\/)(vbaproject|vbadata)[^\/]*$|(^|\/)(macrosheets|intlmacrosheets)\//.test(k)) return 'macro';
      if (k === '[content_types].xml') ct = list[i];
      if (k.indexOf(ROOT[ext]) === 0) inside = true;
    }
    if (!ct) return 'fake'; // 一般壓縮檔改名
    var xml = zipRead(b, ct, 2 * MB);
    if (xml === null) return 'broken';
    // UTF-16、用 &#80; 這種寫法藏字：先還原再比對
    xml = xml.replace(/\u0000/g, '').replace(/&#(x[0-9a-f]+|\d+);/gi, function (m, n) { return String.fromCharCode(/^x/i.test(n) ? parseInt(n.slice(1), 16) : +n); });
    if (/<!(DOCTYPE|ENTITY)/i.test(xml)) return 'broken';
    // 有些系統匯出的 Excel 會宣告沒用到的副檔名（例如 .bin）：檔案裡真的有那種副檔名才算
    var live = xml.replace(/<(?:\w+:)?Default\b[^>]*>/gi, function (m) { var x = /\bExtension\s*=\s*["']([^"']*)["']/i.exec(m); return x && !used['$' + x[1].toLowerCase()] ? '' : m; });
    if (/macroEnabled|vbaProject|vbaData|macrosheet/i.test(live)) return 'macro';
    for (i = 0; i < list.length; i++) {
      var x = extOf(list[i].key);
      if (has(RUN_EXT, x) || has(MACRO_EXT, x)) return 'embed';
    }
    return inside && MAIN[ext].test(xml) ? '' : 'fake';
  }

  // ---------------- OLE（doc／xls） ----------------
  // 讀目錄裡每個項目的名稱；結構不對回傳 null
  function ole(b) {
    if (b.length < 1536 || !hex(b, 0, 'd0cf11e0a1b11ae1')) return null;
    var sh = u16(b, 30), sz = 1 << sh, per = sz / 4, maxSec = Math.ceil(b.length / sz), END = 0xfffffffa, i;
    if (sh !== 9 && sh !== 12) return null;
    var pos = function (s) { return (s + 1) * sz; };
    var difat = [], s, guard = 0;
    for (i = 0; i < 109; i++) { s = u32(b, 76 + i * 4); if (s < END) difat.push(s); }
    for (s = u32(b, 68); s < END; s = u32(b, pos(s) + sz - 4)) {
      if (++guard > maxSec || pos(s) + sz > b.length) return null;
      for (i = 0; i < per - 1; i++) { var d = u32(b, pos(s) + i * 4); if (d < END) difat.push(d); }
    }
    var next = function (x) {
      var f = difat[Math.floor(x / per)];
      return f === undefined || pos(f) + sz > b.length + sz ? -1 : u32(b, pos(f) + (x % per) * 4);
    };
    var chain = function (x) {
      var out = [];
      while (x >= 0 && x < END) { if (out.length > maxSec || pos(x) >= b.length) return null; out.push(x); x = next(x); }
      return x < 0 ? null : out;
    };
    var dir = chain(u32(b, 48));
    if (!dir || !dir.length) return null;
    var ents = [];
    dir.forEach(function (sec) {
      for (var o = pos(sec); o < pos(sec) + sz && o + 128 <= b.length; o += 128) {
        var t = at(b, o + 66), n = u16(b, o + 64), nm = '';
        if (t !== 1 && t !== 2 && t !== 5) continue;
        for (var k = 0; k < Math.min(n - 2, 62); k += 2) nm += String.fromCharCode(u16(b, o + k));
        ents.push({ name: nm.toLowerCase(), type: t, start: u32(b, o + 116), size: u32(b, o + 120) });
      }
    });
    var root = ents.filter(function (e) { return e.type === 5; })[0];
    if (!root) return null;
    var cutoff = u32(b, 56);
    // 讀資料流：回傳「第 i 個位元組在檔案裡的位置」
    var stream = function (e) {
      if (e.size >= cutoff) {
        var c = chain(e.start);
        return c && { size: Math.min(e.size, c.length * sz), at: function (i) { return pos(c[Math.floor(i / sz)]) + i % sz; } };
      }
      var mini = chain(root.start), mf = chain(u32(b, 60)), list = [], m = e.start;
      if (!mini || !mf) return null;
      while (m < END) {
        if (list.length * 64 >= e.size + 64 || !mf[Math.floor(m / per)] && mf[Math.floor(m / per)] !== 0) break;
        list.push(m); m = u32(b, pos(mf[Math.floor(m / per)]) + (m % per) * 4);
      }
      return { size: Math.min(e.size, list.length * 64), at: function (i) { var p = list[Math.floor(i / 64)] * 64 + i % 64; return pos(mini[Math.floor(p / sz)]) + p % sz; } };
    };
    return { ents: ents, names: ents.map(function (e) { return e.name; }), stream: stream };
  }
  var OLE_MACRO = ['macros', 'vba', '_vba_project', '_vba_project_cur', 'vbaproject'];
  function checkOle(ext, b) {
    if (!hex(b, 0, 'd0cf11e0a1b11ae1')) return 'fake';
    var o = ole(b);
    if (!o) return 'broken';
    if (has(o.names, 'encryptedpackage')) return 'lock';
    if (o.names.some(function (n) { return has(OLE_MACRO, n); })) return 'macro';
    if (ext === 'doc') return has(o.names, 'worddocument') ? '' : 'fake';
    var books = o.ents.filter(function (e) { return e.type === 2 && (e.name === 'workbook' || e.name === 'book'); });
    if (!books.length) return 'fake';
    for (var i = 0; i < books.length; i++) { var r = checkBook(b, o.stream(books[i])); if (r) return r; }
    return '';
  }
  // Excel 4.0 巨集表：活頁簿開頭的工作表清單（BOUNDSHEET）會寫每張表的種類
  function checkBook(b, st) {
    if (!st) return 'broken';
    var g = function (i) { return i < st.size ? at(b, st.at(i)) : 0; };
    var w = function (i) { return g(i) | g(i + 1) << 8; };
    if (w(0) !== 0x0809) return 'broken';
    for (var p = 0, n = 0, sheets = 0; p + 4 <= st.size && n < 300000; n++) {
      var id = w(p), len = w(p + 2);
      if (id === 0x2f) return 'lock'; // 有密碼，工作表種類讀不到
      if (id === 0x85) {
        sheets++;
        var kind = g(p + 9), bof = (g(p + 4) | g(p + 5) << 8 | g(p + 6) << 16) + g(p + 7) * 16777216;
        if (kind === 1 || kind === 6) return 'macro';
        if (w(bof) === 0x0809 && w(bof + 6) === 0x40) return 'macro';
      }
      if (id === 0x0a) return sheets ? '' : 'broken';
      p += 4 + len;
    }
    return 'broken';
  }

  // ---------------- 對外 ----------------
  function bad(code, ext, place) {
    var msg = SAY[code];
    if (code === 'type') msg = '不能上傳' + (ext ? ' .' + ext : '這種') + ' 檔案。可以上傳：' + kinds(place);
    if (code === 'big') msg = '檔案太大（上限 ' + mbText(limitMB(place, ext)) + '）';
    if (code === 'fake') msg = '檔案內容和副檔名（.' + ext + '）不符，請用原本的程式開啟、另存後再上傳';
    if (code === 'fake' && has(GROUP.photo, ext)) msg = '照片內容和副檔名（.' + ext + '）不符，請另存成 JPG 或改傳截圖';
    if (code === 'macro' && ext === 'xls') msg = '這個檔案含有巨集，請另存成 .xlsx 再上傳';
    return { ok: false, code: code, msg: msg, ext: ext };
  }
  var KIND = { photo: '照片', pdf: 'PDF', word: 'Word', excel: 'Excel', audio: '錄音', video: '影片', text: '文字檔', slide: '簡報（.pptx）' };
  function kinds(place) { var p = PLACE[place]; return p.exts ? p.exts.map(function (x) { return '.' + x; }).join('、') : groups(p).map(function (g) { return KIND[g]; }).join('、'); }
  // 還沒讀內容之前：副檔名、大小
  function pre(place, name, size) {
    if (!PLACE[place]) throw new Error('沒有這個上傳口：' + place);
    var ext = extOf(cleanName(name));
    if (!size) return bad('empty', ext, place);
    if (!ext) return bad('noext', ext, place);
    if (has(MACRO_EXT, ext)) return bad('macro', ext, place);
    if (!has(extsOf(place), ext)) return bad(has(ZIP_EXT, ext) ? 'zip' : 'type', ext, place);
    if (size > limitMB(place, ext) * MB) return bad('big', ext, place);
    return { ok: true, ext: ext, name: cleanName(name), mime: MIME[ext] };
  }
  // bytes：檔案內容（headOnly(ext) 為 true 的種類，給開頭 4 KB 就好）
  function check(place, name, size, bytes) {
    var r = pre(place, name, size);
    if (!r.ok) return r;
    var code;
    try {
      code = /^(docx|xlsx|pptx)$/.test(r.ext) ? checkOoxml(r.ext, bytes) : /^(doc|xls)$/.test(r.ext) ? checkOle(r.ext, bytes) : headOk(r.ext, bytes) ? '' : 'fake';
    } catch (e) { code = 'broken'; }
    return code ? bad(code, r.ext, place) : r;
  }
  function headOnly(ext) { return !/^(docx|xlsx|pptx|doc|xls|txt)$/.test(ext); }
  // <input accept>：照片用 image/*（iPhone 才會自動把 HEIC 轉成 JPG）
  function accept(place) {
    var p = PLACE[place], out = [];
    if (p.exts) return p.exts.map(function (x) { return '.' + x; }).join(',');
    groups(p).forEach(function (g) {
      if (g === 'photo') out.push('image/*');
      else if (g === 'video') out.push('video/*');
      else { if (g === 'audio') out.push('audio/*'); if (g === 'pdf') out.push('application/pdf'); GROUP[g].forEach(function (x) { out.push('.' + x); }); }
    });
    return out.join(',');
  }
  // 寫進「不是純文字格式」的試算表：= + - @ 開頭的文字前面加 '，試算表會當成文字（儲存格裡看不到 '）。數字、日期、負數不動
  function cell(v) {
    if (typeof v !== 'string') return v;
    if (/^\s*-\s*[\d,]*\.?\d+%?\s*$/.test(v)) return v;
    return /^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(v) ? "'" + v : v;
  }
  return { PLACE: PLACE, GROUP: GROUP, MIME: MIME, pre: pre, check: check, accept: accept, cleanName: cleanName, extOf: extOf, headOnly: headOnly, limitMB: limitMB, cell: cell };
})();
if (typeof module !== 'undefined') module.exports = UploadCore;
