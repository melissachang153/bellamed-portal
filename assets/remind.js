/* 寶漾行政系統：打卡設定（我的 → 打卡設定）：辦公室打卡預設開啟（首頁的地標先勾好）、打卡提醒
   每個人設定上班／下班提醒時間；手機要先按「開啟通知」。
   後端每 5 分鐘檢查一次：放假、整段請假、已經打過卡就不提醒。通知內容只有「8:50 請記得打卡」。 */
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var TK = 'pushToken';
  function token() { return BM.store('staffToken'); }
  function cfg() { return self.BELLAMED_PUSH || {}; }
  function configured() { var c = cfg(); return !!(c.apiKey && c.projectId && c.messagingSenderId && c.appId && c.vapidKey); }
  function supported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function isIos() { return /iPhone|iPad|iPod/.test(navigator.userAgent); }
  // off＝尚未開放、ios＝iPhone 要先加到主畫面、denied＝被封鎖、on＝已開啟、none＝還沒開
  function devState() {
    if (BM.mock) return BM.store(TK) ? 'on' : 'none'; // 測試頁：模擬
    if (!configured()) return 'off';
    if (!supported()) return isIos() ? 'ios' : 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    if (Notification.permission === 'granted' && BM.store(TK)) return 'on';
    return 'none';
  }
  function device() { var u = navigator.userAgent; return (/Android/.test(u) ? 'Android' : isIos() ? 'iPhone' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : '其他') + (/EdgA?\//.test(u) ? ' Edge' : /Chrome\//.test(u) ? ' Chrome' : /Safari\//.test(u) ? ' Safari' : ''); }

  async function fcmToken() {
    var c = cfg();
    var reg = await navigator.serviceWorker.register('firebase-messaging-sw.js?v=' + BM.VERSION);
    if (!window.firebase) throw new Error('通知元件沒有載入');
    if (!firebase.apps.length) firebase.initializeApp({ apiKey: c.apiKey, projectId: c.projectId, messagingSenderId: c.messagingSenderId, appId: c.appId });
    return firebase.messaging().getToken({ vapidKey: c.vapidKey, serviceWorkerRegistration: reg });
  }
  async function loadSdk() {
    if (window.firebase && firebase.messaging) return;
    var add = function (src) {
      return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('通知元件沒有載入')); }; document.head.appendChild(s); });
    };
    await add('assets/fb/firebase-app-compat.js');
    await add('assets/fb/firebase-messaging-compat.js');
  }
  // 開啟這支手機的通知
  async function enable() {
    if (BM.mock) { BM.store(TK, 'test-' + Date.now()); await BM.api('remindToken', { token: token(), fcmToken: BM.store(TK), device: device() }); return; }
    var p = await Notification.requestPermission();
    if (p !== 'granted') throw new Error(p === 'denied' ? '通知被封鎖了，請到手機設定允許通知' : '沒有允許通知');
    await loadSdk();
    var t = await fcmToken();
    if (!t) throw new Error('無法開啟通知');
    await BM.api('remindToken', { token: token(), fcmToken: t, device: device() });
    BM.store(TK, t);
  }

  function summary(r) {
    if (!r) return '';
    var a = [];
    if (r.inOn) a.push('上班 ' + r.inTime);
    if (r.outOn) a.push('下班 ' + r.outTime);
    return a.length ? a.join('・') : '未開啟';
  }
  // 首頁的地標跟著預設；reset＝本人剛改的
  function office(reset) { var A = (BM.modules || {}).attendance; if (A && A.officeDef) A.officeDef(reset); }
  var asking = null;
  function get() {
    if (asking) return asking;
    var who = token();
    asking = (async function () {
      try {
        var r = await BM.run(function () { return BM.api('remindGet', { token: who }); }, { silent: true });
        if (token() !== who) return null; // 等的時候登出了：不要存到下一個人
        var old = (BM.store('remind') || {}).wifiOn;
        BM.store('remind', r);
        if (!!old !== !!r.wifiOn) office();
        return r;
      } finally { asking = null; }
    })();
    return asking;
  }

  // showOffice：首頁有地標的人（那一區有開）才看得到「辦公室打卡預設開啟」
  function open(after, showOffice) {
    var r = BM.store('remind') || { inOn: false, inTime: '08:50', outOn: false, outTime: '18:00' };
    var m = BM.modal('<h2>打卡設定</h2>' + (showOffice ? '<div class="rm-row rm-wifi"><span class="lb">辦公室打卡預設開啟</span>' +
      '<button type="button" class="sw' + (r.wifiOn ? ' on' : '') + '" id="rmWifi" role="switch" aria-checked="' + !!r.wifiOn + '" aria-label="辦公室打卡預設開啟"></button></div>' : '') +
      '<div class="rm-sec">打卡提醒</div><div class="rm-dev" id="rmDev"></div>' +
      row('in', '上班', r.inOn, r.inTime) + row('out', '下班', r.outOn, r.outTime) +
      '<div class="btn-row"><button class="btn block" id="rmSave">儲存</button></div>');
    var el = m.el;
    function row(k, label, on, t) {
      return '<div class="rm-row"><span class="lb">' + label + '</span>' + BM.timeInput('id="rmT_' + k + '" aria-label="' + label + '提醒時間"', t, { step: 5, min: '06:00', max: '22:55' }) +
        '<button type="button" class="sw' + (on ? ' on' : '') + '" id="rmS_' + k + '" role="switch" aria-checked="' + !!on + '" aria-label="' + label + '提醒"></button></div>';
    }
    function drawDev() {
      var s = devState();
      var html = '<span class="t">這支手機</span>';
      if (s === 'on') html += '<span class="ok">✓ 已開啟通知</span>';
      else if (s === 'none') html += '<button type="button" class="btn small" id="rmOn">開啟通知</button>';
      else html += '<span class="no">' + ({ off: '尚未開放', ios: '請先加到主畫面', denied: '通知被封鎖', unsupported: '這個瀏覽器不支援' })[s] + '</span>';
      $('#rmDev', el).innerHTML = html;
      var b = $('#rmOn', el);
      if (b) b.onclick = async function () {
        b.disabled = true;
        try { await BM.run(enable); BM.toast('已開啟通知'); } catch (e) { BM.toast(e.message || '無法開啟通知', true); }
        drawDev();
      };
    }
    drawDev();
    ['in', 'out'].forEach(function (k) {
      var b = $('#rmS_' + k, el);
      b.onclick = function () { var on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); };
    });
    var wifi = $('#rmWifi', el), wifiTouched = false;
    var setSw = function (b, on) { b.classList.toggle('on', on); b.setAttribute('aria-checked', on); };
    if (wifi) wifi.onclick = function () { wifiTouched = true; setSw(wifi, !wifi.classList.contains('on')); };
    var touched = false;
    el.addEventListener('click', function () { touched = true; }, true);
    el.addEventListener('input', function () { touched = true; }, true);
    get().then(function (x) {
      if (wifi && x && el.isConnected && !wifiTouched) setSw(wifi, !!x.wifiOn);
      if (!x || !el.isConnected || touched || JSON.stringify(x) === JSON.stringify(r)) return; // 使用者動過就不蓋掉
      ['in', 'out'].forEach(function (k) {
        $('#rmT_' + k, el).value = x[k + 'Time'];
        setSw($('#rmS_' + k, el), !!x[k + 'On']);
      });
    }).catch(function () { });
    $('#rmSave', el).onclick = async function () {
      var d = { inOn: $('#rmS_in', el).classList.contains('on'), inTime: $('#rmT_in', el).value, outOn: $('#rmS_out', el).classList.contains('on'), outTime: $('#rmT_out', el).value };
      var cur = BM.store('remind') || {};
      var changed = ['inOn', 'inTime', 'outOn', 'outTime'].some(function (k) { return cur[k] !== d[k]; });
      if (wifiTouched) d.wifiOn = wifi.classList.contains('on'); // 沒動過就不送，後端保留原值
      var send = function () { return BM.api('remindSave', Object.assign({ token: token() }, d)); };
      if (changed && (d.inOn || d.outOn) && devState() !== 'on') {
        // 改了提醒，但這支手機還沒開通知：視窗留著，請使用者按「開啟通知」
        var x = await BM.run(send);
        BM.store('remind', x);
        if (wifiTouched) office(true);
        BM.toast('已儲存，請按「開啟通知」');
        return;
      }
      var old = BM.store('remind');
      m.close();
      BM.save({
        what: '打卡設定', key: 'remind',
        apply: function () { BM.store('remind', Object.assign({}, old || {}, d)); if (wifiTouched) office(true); if (after) after(BM.store('remind')); return function () { BM.store('remind', old); if (wifiTouched) office(true); if (after) after(old); }; },
        send: send,
        done: function (x) { BM.store('remind', x); if (wifiTouched) office(); if (after) after(x); }
      });
    };
  }

  // 已開過通知的手機：讓通知程式更新成最新版（App 開著也會跳出通知）
  if (!BM.mock && 'serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }).catch(function () { });
  BM.remind = { open: open, get: get, summary: summary, warm: function () { get().catch(function () { }); } };
})();
