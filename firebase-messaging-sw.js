/* 寶漾行政系統：手機通知（打卡提醒、公告）。只負責收通知、顯示通知，不暫存網頁。
   App 開著時也一律跳出系統通知（不交給網頁處理）。 */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var j = {};
  try { j = e.data ? e.data.json() : {}; } catch (x) { j = { notification: { body: e.data ? e.data.text() : '' } }; }
  var n = j.notification || {};
  var data = j.data || {};
  var link = data.link || (j.fcmOptions && j.fcmOptions.link) || (n.click_action) || self.registration.scope;
  // 網站開著的話，請頁首的通知圖示更新
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) { l.forEach(function (c) { c.postMessage({ bmNotice: 1 }); }); }).catch(function () { }));
  e.waitUntil(self.registration.showNotification(n.title || '寶漾行政系統', {
    body: n.body || '', badge: 'assets/icon-any-192.png',
    tag: n.tag || undefined, renotify: !!n.tag, silent: false, vibrate: [200, 100, 200], data: { link: link }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var link = (e.notification.data && e.notification.data.link) || self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) {
        return c.focus().then(function (w) { return w && w.navigate ? w.navigate(link) : w; }).catch(function () { });
      }
    }
    return self.clients.openWindow(link);
  }));
});
