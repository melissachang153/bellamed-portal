// 手機通知（打卡提醒）用的 Firebase 設定。這些值本來就是公開的（網頁一定要帶著），不是密碼。
// 來源：Firebase 專案 bellamed-portal →「專案設定 → 一般 → 網頁應用程式」；vapidKey 在「雲端通訊 → 網路推播憑證」。
// 送通知用的服務帳戶金鑰不在這裡，只放在 Apps Script 指令碼屬性 FCM_SA。
self.BELLAMED_PUSH = {
  apiKey: 'AIzaSyCEub4CDXSU-0EKkzsJgO-Aqg1NgeXS_IU',
  projectId: 'bellamed-portal',
  messagingSenderId: '978780839617',
  appId: '1:978780839617:web:466c01f2c33ab7622f3e40',
  vapidKey: 'BKfnxGAPTMNATxLV9pdynRaYlIoCqpBWQY2SSeCx6DmtwSryR0I0hx03SuY6N_q2-LwbQHl4VdjGN4gXf3_xyTs'
};
