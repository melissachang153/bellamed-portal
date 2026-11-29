/* 寶漾行政系統：手機通知（打卡提醒）。只負責收通知、顯示通知，不暫存網頁。 */
importScripts('assets/push-config.js?v=2.7.1', 'assets/fb/firebase-app-compat.js', 'assets/fb/firebase-messaging-compat.js');
(function () {
  var c = self.BELLAMED_PUSH || {};
  if (!c.apiKey || !c.projectId) return;
  firebase.initializeApp({ apiKey: c.apiKey, projectId: c.projectId, messagingSenderId: c.messagingSenderId, appId: c.appId });
  firebase.messaging(); // 後端送的是 webpush.notification，Firebase 會自動顯示；點通知打開網站
})();
