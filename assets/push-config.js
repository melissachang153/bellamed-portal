// 手機通知（打卡提醒）用的 Firebase 設定。這些值本來就是公開的（網頁一定要帶著），不是密碼。
// 建立 Firebase 專案後，把「專案設定 → 一般 → 網頁應用程式」的值貼進來；vapidKey 在「Cloud Messaging → 網路推送憑證」。
// 留空時，「我的 → 打卡提醒」會顯示尚未開放。
self.BELLAMED_PUSH = {
  apiKey: '',
  projectId: '',
  messagingSenderId: '',
  appId: '',
  vapidKey: ''
};
