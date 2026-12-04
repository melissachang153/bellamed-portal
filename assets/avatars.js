/* 頭像：自己畫的 Q 版動物、人像、機器人（沒有版權問題）。key 存在人員主檔的 avatar 欄位。
   男 10 個＋女 10 個＋動物 12 個＋機器人 4 個＝36 個（後端 Portal.gs 的 AVATAR_KEYS 要一起改） */
(function () {
  var EYES = '<circle cx="25" cy="35" r="2.6" fill="#3a2e2a"/><circle cx="39" cy="35" r="2.6" fill="#3a2e2a"/>' +
    '<circle cx="25.9" cy="34.1" r=".8" fill="#fff"/><circle cx="39.9" cy="34.1" r=".8" fill="#fff"/>';
  var BLUSH = '<ellipse cx="19.5" cy="41" rx="3.6" ry="2.2" fill="#f49a9a" opacity=".55"/><ellipse cx="44.5" cy="41" rx="3.6" ry="2.2" fill="#f49a9a" opacity=".55"/>';
  var SMILE = '<path d="M29.5 44.5q2.5 2.2 5 0" fill="none" stroke="#3a2e2a" stroke-width="1.4" stroke-linecap="round"/>';
  var LIST = [
    ['cat', '貓咪', '#ffe5c7',
      '<path d="M13 26 17 8l12 9z M51 26 47 8 35 17z" fill="#f2a65a"/><path d="M17 13l1.5-1 4 5z M47 13l-1.5-1-4 5z" fill="#f9cfa0"/>' +
      '<circle cx="32" cy="36" r="20" fill="#f2a65a"/><path d="M27 19q5 4 10 0" stroke="#d98a3e" stroke-width="2" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="32" cy="43" rx="8" ry="5.5" fill="#fff4e6"/>' + EYES + BLUSH +
      '<path d="M30.3 40.2h3.4L32 42z" fill="#d9665b"/><path d="M32 42v1.5m0 0q-1.6 1.6-3.2.6m3.2-.6q1.6 1.6 3.2.6" stroke="#3a2e2a" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
      '<path d="M12 39h7M12.5 43l6.5-1.5M52 39h-7M51.5 43 45 41.5" stroke="#c97b35" stroke-width="1" stroke-linecap="round"/>'],
    ['bear', '小熊', '#f1e3d3',
      '<circle cx="16" cy="20" r="7.5" fill="#a5734d"/><circle cx="48" cy="20" r="7.5" fill="#a5734d"/><circle cx="16" cy="20" r="3.8" fill="#e8c39e"/><circle cx="48" cy="20" r="3.8" fill="#e8c39e"/>' +
      '<circle cx="32" cy="36" r="20" fill="#a5734d"/><ellipse cx="32" cy="43" rx="9" ry="7" fill="#e8c39e"/>' + EYES + BLUSH +
      '<ellipse cx="32" cy="40.5" rx="3" ry="2.2" fill="#3a2e2a"/>' + SMILE],
    ['rabbit', '兔兔', '#fde4ec',
      '<ellipse cx="24" cy="14" rx="5.5" ry="13" fill="#fff" stroke="#f1d3dd"/><ellipse cx="40" cy="14" rx="5.5" ry="13" fill="#fff" stroke="#f1d3dd"/>' +
      '<ellipse cx="24" cy="15" rx="2.6" ry="9" fill="#f7b9cb"/><ellipse cx="40" cy="15" rx="2.6" ry="9" fill="#f7b9cb"/>' +
      '<circle cx="32" cy="38" r="19" fill="#fff" stroke="#f1d3dd"/>' + EYES + BLUSH +
      '<path d="M30.4 40.6h3.2L32 42.4z" fill="#ef7f9f"/><path d="M32 42.4v1.3m0 0q-1.5 1.5-3 .5m3-.5q1.5 1.5 3 .5" stroke="#3a2e2a" stroke-width="1.1" fill="none" stroke-linecap="round"/>'],
    ['panda', '熊貓', '#e1f1e4',
      '<circle cx="16" cy="20" r="7.5" fill="#2f2f33"/><circle cx="48" cy="20" r="7.5" fill="#2f2f33"/>' +
      '<circle cx="32" cy="36" r="20" fill="#fff" stroke="#dcdcdc"/>' +
      '<ellipse cx="24" cy="35" rx="5" ry="6.5" transform="rotate(-25 24 35)" fill="#2f2f33"/><ellipse cx="40" cy="35" rx="5" ry="6.5" transform="rotate(25 40 35)" fill="#2f2f33"/>' +
      '<circle cx="25" cy="34.5" r="2" fill="#fff"/><circle cx="39" cy="34.5" r="2" fill="#fff"/><circle cx="25.3" cy="34.7" r="1.1" fill="#2f2f33"/><circle cx="38.7" cy="34.7" r="1.1" fill="#2f2f33"/>' +
      BLUSH + '<ellipse cx="32" cy="41.5" rx="2.6" ry="1.9" fill="#2f2f33"/>' + SMILE],
    ['fox', '狐狸', '#ffe9d6',
      '<path d="M12 27 15 7l13 11z M52 27 49 7 36 18z" fill="#f08a3c"/><path d="M15.5 12l1-1.5 6 6z M48.5 12l-1-1.5-6 6z" fill="#3a2e2a" opacity=".75"/>' +
      '<circle cx="32" cy="36" r="20" fill="#f08a3c"/><path d="M13 37q4 15 19 17 15-2 19-17-8 7-19 7t-19-7z" fill="#fff8f0"/>' + EYES + BLUSH +
      '<ellipse cx="32" cy="43" rx="2.6" ry="1.9" fill="#3a2e2a"/><path d="M29.5 46.5q2.5 2 5 0" fill="none" stroke="#3a2e2a" stroke-width="1.3" stroke-linecap="round"/>'],
    ['penguin', '企鵝', '#dceef7',
      '<circle cx="32" cy="35" r="21" fill="#34495e"/><path d="M32 23c-5-3-14-1-15 9-1 9 6 17 15 17s16-8 15-17c-1-10-10-12-15-9z" fill="#fff"/>' +
      EYES + BLUSH + '<path d="M28.5 40h7L32 44.5z" fill="#f5b041"/>'],
    ['dog', '狗狗', '#f6ecd9',
      '<circle cx="32" cy="37" r="19" fill="#f3d9a4"/>' +
      '<ellipse cx="14" cy="33" rx="6.5" ry="12.5" transform="rotate(18 14 33)" fill="#b07a4a"/><ellipse cx="50" cy="33" rx="6.5" ry="12.5" transform="rotate(-18 50 33)" fill="#b07a4a"/>' +
      '<ellipse cx="39.5" cy="33" rx="5" ry="5.5" fill="#e2bf80"/>' +
      '<ellipse cx="32" cy="44" rx="8.5" ry="6" fill="#fffaf0"/>' + EYES + BLUSH +
      '<ellipse cx="32" cy="41" rx="3" ry="2.2" fill="#3a2e2a"/><path d="M32 43.2v1.3m0 0q-1.6 1.7-3.2.6m3.2-.6q1.6 1.7 3.2.6" stroke="#3a2e2a" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
      '<path d="M30.4 46.4q1.6 3 3.2 0z" fill="#ef7f7f"/>'],
    ['chick', '小雞', '#fff6c9',
      '<path d="M30 16q-1-6 3-8m-1 8q2-5 6-5" stroke="#f0b81c" stroke-width="2.5" fill="none" stroke-linecap="round"/>' +
      '<circle cx="32" cy="37" r="20" fill="#ffd84d"/>' + EYES + BLUSH +
      '<path d="M28 40.5q4-3 8 0-4 4-8 0z" fill="#f39c33"/>'],
    ['koala', '無尾熊', '#e6edf3',
      '<circle cx="14" cy="24" r="9" fill="#9aa6b2"/><circle cx="50" cy="24" r="9" fill="#9aa6b2"/><circle cx="14" cy="24" r="5" fill="#f3e6ee"/><circle cx="50" cy="24" r="5" fill="#f3e6ee"/>' +
      '<circle cx="32" cy="37" r="19" fill="#b4bec8"/>' + EYES + BLUSH +
      '<ellipse cx="32" cy="41" rx="4.2" ry="5.2" fill="#4a4a52"/><path d="M29.5 47.5q2.5 1.8 5 0" fill="none" stroke="#3a2e2a" stroke-width="1.3" stroke-linecap="round"/>'],
    ['tiger', '老虎', '#fff0d9',
      '<circle cx="16" cy="20" r="7" fill="#f5a623"/><circle cx="48" cy="20" r="7" fill="#f5a623"/><circle cx="16" cy="20" r="3.5" fill="#fff4e0"/><circle cx="48" cy="20" r="3.5" fill="#fff4e0"/>' +
      '<circle cx="32" cy="36" r="20" fill="#f5a623"/>' +
      '<path d="M32 17v6M27 18l1.5 4.5M37 18l-1.5 4.5M12.5 32h5M12.5 37h4M51.5 32h-5M51.5 37h-4" stroke="#5b3a1a" stroke-width="2" stroke-linecap="round"/>' +
      '<ellipse cx="32" cy="43" rx="9" ry="6" fill="#fff8ec"/>' + EYES + BLUSH +
      '<path d="M30 40h4l-2 2.2z" fill="#d9665b"/><path d="M32 42.2v1.3m0 0q-1.6 1.6-3.2.6m3.2-.6q1.6 1.6 3.2.6" stroke="#3a2e2a" stroke-width="1.1" fill="none" stroke-linecap="round"/>'],
    ['frog', '青蛙', '#e4f5dc',
      '<circle cx="21" cy="21" r="8" fill="#7cc576"/><circle cx="43" cy="21" r="8" fill="#7cc576"/><circle cx="21" cy="21" r="4.6" fill="#fff"/><circle cx="43" cy="21" r="4.6" fill="#fff"/>' +
      '<circle cx="21.5" cy="21.5" r="2.4" fill="#3a2e2a"/><circle cx="42.5" cy="21.5" r="2.4" fill="#3a2e2a"/>' +
      '<ellipse cx="32" cy="38" rx="21" ry="17" fill="#7cc576"/><circle cx="21" cy="21" r="4.6" fill="#fff"/><circle cx="43" cy="21" r="4.6" fill="#fff"/>' +
      '<circle cx="21.5" cy="21.5" r="2.4" fill="#3a2e2a"/><circle cx="42.5" cy="21.5" r="2.4" fill="#3a2e2a"/>' + BLUSH +
      '<path d="M24 41q8 7 16 0" fill="none" stroke="#3a6b35" stroke-width="1.8" stroke-linecap="round"/>'],
    ['owl', '貓頭鷹', '#ece4f6',
      '<path d="M13 22 15 10l9 7z M51 22 49 10l-9 7z" fill="#8e6fb5"/><circle cx="32" cy="36" r="20" fill="#8e6fb5"/>' +
      '<circle cx="24.5" cy="34" r="7.5" fill="#fff"/><circle cx="39.5" cy="34" r="7.5" fill="#fff"/>' +
      '<circle cx="25" cy="34.5" r="3.4" fill="#3a2e2a"/><circle cx="39" cy="34.5" r="3.4" fill="#3a2e2a"/><circle cx="26" cy="33.4" r="1" fill="#fff"/><circle cx="40" cy="33.4" r="1" fill="#fff"/>' +
      '<path d="M29.5 41h5L32 45z" fill="#f5b041"/><path d="M22 48q2.5 2 5 0 2.5 2 5 0 2.5 2 5 0 2.5 2 5 0" fill="none" stroke="#c8b6df" stroke-width="1.5" stroke-linecap="round"/>']
  ];
  // 人像與機器人：畫到圓外的身體要裁成圓形
  // 人像（10 男、10 女）和機器人：畫到圓外的身體要裁成圓形；順序：男 → 女 → 動物 → 機器人
  var EXTRA = (function () {

  var INK = '#2d2a2a';
  function base(skin, shirt, collar) {
    return '<path d="M8 66C8 52 19 45.5 32 45.5S56 52 56 66z" fill="' + shirt + '"/>' +
      '<path d="M28 39h8v8q-4 3-8 0z" fill="' + skin + '"/>' + (collar === false ? '' : '<path d="M27 45.5l5 5 5-5" fill="none" stroke="#fff" stroke-width="1.6" opacity=".7"/>') +
      '<circle cx="20.8" cy="30" r="2.6" fill="' + skin + '"/><circle cx="43.2" cy="30" r="2.6" fill="' + skin + '"/>' +
      '<ellipse cx="32" cy="29" rx="11.2" ry="12.6" fill="' + skin + '"/>';
  }
  function face(o) {
    o = o || {};
    var bw = o.f ? 1.1 : 1.5;
    return '<path d="M25.5 26.2h4M34.5 26.2h4" stroke="' + (o.brow || '#5a4636') + '" stroke-width="' + bw + '" stroke-linecap="round"/>' +
      '<circle cx="27.6" cy="30" r="1.5" fill="' + INK + '"/><circle cx="36.4" cy="30" r="1.5" fill="' + INK + '"/>' +
      (o.f ? '<path d="M25.6 28.9l-1-.8M38.4 28.9l1-.8" stroke="' + INK + '" stroke-width=".9" stroke-linecap="round"/>' : '') +
      '<ellipse cx="24.6" cy="34" rx="2.4" ry="1.4" fill="#f08a8a" opacity="' + (o.f ? .38 : .22) + '"/><ellipse cx="39.4" cy="34" rx="2.4" ry="1.4" fill="#f08a8a" opacity="' + (o.f ? .38 : .22) + '"/>' +
      '<path d="M29.6 35.2q2.4 1.9 4.8 0" fill="none" stroke="' + (o.mouth || (o.f ? '#c4505a' : '#8a4b3c')) + '" stroke-width="1.3" stroke-linecap="round"/>';
  }
  var GLASS = '<g fill="none" stroke="#3b3b44" stroke-width="1.2"><circle cx="27.6" cy="30" r="3.6"/><circle cx="36.4" cy="30" r="3.6"/><path d="M31.2 30h1.6M24 29.5l-3-.8M40 29.5l3-.8"/></g>';
  var EAR = function (c) { return '<circle cx="20.4" cy="34" r="1.2" fill="' + c + '"/><circle cx="43.6" cy="34" r="1.2" fill="' + c + '"/>'; };
  function P(skin, shirt, back, front, extra, o, collar) { return (back || '') + base(skin, shirt, collar) + face(o) + (front || '') + (extra || ''); }
  var M = [
    ['p1', '短髮', '#dfe8f1', P('#f3cdb0', '#4a6c8c', '', '<path d="M20.6 28C19.8 18 25.5 15 32 15s12.4 3 11.6 13c-1.6-4.2-4-6.6-8-7.2-4.6 2-10.6 1.8-12.6.2-1.4 1.6-2.2 4-2.4 7z" fill="#3b2a22"/>')],
    ['p4', '眼鏡', '#e3e6f2', P('#e9bf9b', '#3f4a66', '', '<path d="M20.6 27.6C20 18 25.4 14.6 32.4 14.6c6.6 0 11.4 3.4 11 13-2.6-3.6-6.6-5.6-11.6-5.6-3 0-6 .6-8 2.2-1.4.8-2.4 2-3.2 3.4z" fill="#6b5446"/>', GLASS)],
    ['p6', '鬍子', '#e9e4dc', P('#d9a37c', '#5a5f52', '', '<path d="M20.6 27.4C20 18 25.4 15 32 15s12 3 11.4 12.4c-1.8-3.6-5.4-5.6-11.4-5.6s-9.6 2-11.4 5.6z" fill="#3a2b24"/>' +
      '<path d="M21.4 31c.6 8 5 13.6 10.6 13.6S42 39 42.6 31c-1.4 3.2-3.6 4.4-5.4 4.6-1.6-1.2-3.2-1.6-5.2-1.6s-3.6.4-5.2 1.6c-1.8-.2-4-1.4-5.4-4.6z" fill="#3a2b24"/><path d="M29.8 37.4q2.2 1.4 4.4 0" fill="none" stroke="#e9c0a4" stroke-width="1.2" stroke-linecap="round"/>', '', { mouth: '#3a2b24' })],
    ['p7', '捲髮', '#f2ece0', P('#b07a55', '#d8a641', '', '<g fill="#2b211d"><circle cx="22" cy="24" r="4.2"/><circle cx="25.6" cy="18.6" r="4.4"/><circle cx="31.4" cy="16" r="4.6"/><circle cx="37.6" cy="17.6" r="4.4"/><circle cx="42" cy="22.6" r="4.2"/><circle cx="43.2" cy="28" r="3"/><circle cx="20.8" cy="28.6" r="3"/><circle cx="28.6" cy="21" r="3.6"/><circle cx="34.8" cy="21" r="3.6"/></g>', '', { brow: '#2b211d' })],
    ['p9', '銀髮', '#e7e9ec', P('#efc7a8', '#7c6a8f', '', '<path d="M20.4 29C19.4 19 24.6 14.8 32 14.8S44.6 19 43.6 29c-.8-3.2-2-5.2-3.6-6.4-2.6 1.4-5 1.8-8 1.8s-5.4-.4-8-1.8c-1.6 1.2-2.8 3.2-3.6 6.4z" fill="#c9cdd3"/>', GLASS, { brow: '#9aa0a8' })],
    ['m1', '西裝', '#e2e6ee', P('#f0c8a6', '#2f3a52', '', '<path d="M20.8 27C20.4 18.4 25.6 15.2 32 15.2s11.6 3.2 11.2 11.8c-1.2-3.4-3.8-5.6-6.6-6.2-3 1.6-7.6 1.6-10 .2-2.8.8-4.6 3-5.8 6z" fill="#1f1b1c"/>',
      '<path d="M26.4 46.6 32 52l5.6-5.4L40 66H24z" fill="#fff"/><path d="M30.6 49h2.8l-.6 3 1.2 9-2 3-2-3 1.2-9z" fill="#b4343a"/>', null, false)],
    ['m2', '油頭', '#e4eef5', P('#e8b996', '#8fb2d4', '', '<path d="M20.6 26.6C20 17 26.6 14 33 14.4c6.2.4 10.8 4 10.4 12.6-1.2-3.4-3.4-6-6.8-6.8-4.6-.4-9.4.6-12.6 2.4-1.6 1-2.8 2.4-3.4 4z" fill="#5a3b28"/><path d="M27 16.6q5-1.6 10 .6" fill="none" stroke="#7a5640" stroke-width="1"/>')],
    ['m3', '平頭', '#e6ece2', P('#c99470', '#6f7d4e', '', '<path d="M21 25.6C21.4 18.6 26 16 32 16s10.6 2.6 11 9.6c-2.6-2.6-6.6-3.6-11-3.6s-8.4 1-11 3.6z" fill="#2c2624" opacity=".85"/>')],
    ['m4', '鴨舌帽', '#f3e4e1', P('#f1caa8', '#c4524b', '', '<path d="M20.4 25.4C20.6 17 25.6 13.2 32 13.2s11.4 3.8 11.6 12.2z" fill="#2f4b6e"/><path d="M20 25.4h28.4q-1 2.2-4 2.2H20z" fill="#24405f"/><circle cx="32" cy="13.6" r="1.4" fill="#24405f"/>')],
    ['m5', '中長髮', '#ece8e3', P('#e4b48c', '#8d8d8d',
      '<path d="M19.2 34C18 18 24.6 13.6 32 13.6S46 18 44.8 34l-2.4 2.4V27H21.6v9.4z" fill="#4b3427"/>',
      '<path d="M20.6 28c.2-8.6 5.4-12.8 11.6-12.8 6.4 0 11.2 4 11.2 12.4-2.6-4-5.4-5.4-9.6-6-2.6 2.6-8.6 3.6-13.2 6.4z" fill="#4b3427"/><path d="M24.4 36.6q7.6 4 15.2 0" fill="none" stroke="#4b3427" stroke-width=".9" opacity=".45"/>')]
  ];
  var F = [
    ['p2', '長髮', '#f4e3e6', P('#f5d3bc', '#c9757d', '<path d="M19.4 30C18 16 25 13 32.2 13S46.4 16 44.8 30l1.6 18H17.6z" fill="#4a2f25"/>',
      '<path d="M20.8 29c.4-9 6-13 12.4-13 6.4 0 10.4 4.4 10.4 12.6C39 26 34.6 22.4 31.6 19c-2.8 4.4-6.4 7.8-10.8 10z" fill="#4a2f25"/>', EAR('#e8c46a'), { f: 1 })],
    ['p3', '鮑伯頭', '#e6eedf', P('#eec3a1', '#6f8f5e', '<path d="M18.6 36C17 18 24 14.2 32 14.2S47 18 45.4 36l-3.6 2.4V27H22.2v11.4z" fill="#1f1d22"/>',
      '<path d="M20.6 27.4C21 19 26 15.4 32 15.4s11 3.6 11.4 12z" fill="#1f1d22"/>', '', { f: 1 })],
    ['p5', '包包頭', '#f3e7dc', P('#f2cfb3', '#b98b5e', '<circle cx="32" cy="12.4" r="5.6" fill="#2e2420"/>',
      '<path d="M20.6 28.4C20.4 19 25.6 15.6 32 15.6s11.6 3.4 11.4 12.8c-2.4-4.8-6.4-7.2-11.4-7.2s-9 2.4-11.4 7.2z" fill="#2e2420"/>', EAR('#d9d9e3'), { f: 1 })],
    ['p8', '馬尾', '#e4eef1', P('#f4d6c0', '#3f8a8f', '<path d="M41 18c8 2 10 10 6.6 20-1.2-6-3.6-9.4-7.4-11z" fill="#8a5a3a"/>',
      '<path d="M20.6 28C20.6 19 25.6 15.4 32 15.4c6.6 0 11.6 3.8 11.4 12.6-3.6-3.6-8.6-6-14.6-6.2-3.4 1.4-6.4 3.6-8.2 6.2z" fill="#8a5a3a"/><circle cx="42.6" cy="19.6" r="1.8" fill="#e46f6f"/>', '', { f: 1 })],
    ['f1', '俏麗短髮', '#fbe6df', P('#f3cfb5', '#e0806a', '', '<path d="M20.4 31C19 19 24.8 14.6 32 14.6c7.4 0 12.6 4.4 11.6 14-1.4-3.8-3.4-5.8-6.4-6.6-3.4 2.2-9.6 2.2-12.6 4.2-1.8 1.2-3.2 2.6-4.2 4.8z" fill="#3a2a2a"/>', EAR('#f0c64e'), { f: 1 })],
    ['f2', '長捲髮', '#ede4f5', P('#f0cbb0', '#8a6bb0', '<path d="M19 30c-2-14 5-17 13-17s15 3 13 17c2 4 1 9 3 12-2 3-4 5-6 6H22c-2-1-4-3-6-6 2-3 1-8 3-12z" fill="#6b3f2a"/>',
      '<path d="M20.8 29.4C21 19.6 26.4 15.6 32.6 15.6c6 0 10.8 4.2 10.6 13-2.6-3.4-6.6-5.4-10-8.4-2.6 4-7.4 7.2-12.4 9.2z" fill="#6b3f2a"/>', '', { f: 1 })],
    ['f3', '齊瀏海', '#e6f1ea', P('#f4d2b8', '#5d9a73', '<path d="M19 30C18 17 25 13.6 32 13.6S46 17 45 30l1.4 18H17.6z" fill="#231d1f"/>',
      '<path d="M20.6 27.2C20.8 19 25.8 15.2 32 15.2s11.2 3.8 11.4 12z" fill="#231d1f"/>', '', { f: 1 })],
    ['f4', '眼鏡女', '#f2ede4', P('#efc6a6', '#c9b28e', '<path d="M19.4 38C17.6 19 24.6 14.2 32 14.2S46.4 19 44.6 38l-3 1.2V27H22.4v12.2z" fill="#5c4033"/>',
      '<path d="M20.8 28c.6-8.4 5.4-12.4 11.6-12.4 6 0 10.6 3.8 11 12.2-3.4-2.8-7.6-4.6-12.4-5.2-3.6 1.4-7.2 3.2-10.2 5.4z" fill="#5c4033"/>', GLASS, { f: 1 })],
    ['f5', '半紮髮', '#e3ecf6', P('#f5d6c2', '#4f7fb5', '<path d="M19.4 30C18 17 25 13.4 32 13.4S46 17 44.6 30l1.4 16H18z" fill="#3d2b25"/><ellipse cx="32" cy="13.6" rx="4.6" ry="3" fill="#3d2b25"/>',
      '<path d="M20.8 28.4C20.6 19.6 25.8 15.8 32 15.8s11.4 3.8 11.2 12.6c-2.6-4.4-6.4-6.6-11.2-6.6s-8.6 2.2-11.2 6.6z" fill="#3d2b25"/><path d="M29.4 13.4h5.2" stroke="#e9a3b3" stroke-width="1.6" stroke-linecap="round"/>', '', { f: 1 })],
    ['f6', '低馬尾', '#f4e8ec', P('#ebbd9c', '#b97a8c', '<path d="M40.6 34c4 3 5.4 8 4.4 13-2.4-3-4.6-5.6-6.6-8z" fill="#2a2226"/>',
      '<path d="M20.6 28.2C20.4 19.2 25.6 15.4 32 15.4s11.6 3.8 11.4 12.8c-1.6-3.6-4.6-6.2-8.4-7-3.2 1-8.6 1.2-11.4 2.4-1.6.8-2.6 2.6-3 4.6z" fill="#2a2226"/>', EAR('#f4f1ea'), { f: 1 })]
  ];
  function robot(main, dark, eye, kind) {
    var s = '<path d="M10 66C10 54 20 48 32 48S54 54 54 66z" fill="' + dark + '"/><rect x="28" y="40" width="8" height="9" fill="#8d97a3"/>' +
      '<path d="M32 14V7" stroke="' + dark + '" stroke-width="2"/><circle cx="32" cy="6.4" r="2.6" fill="' + eye + '"/>' +
      '<rect x="15" y="25" width="4" height="10" rx="2" fill="' + dark + '"/><rect x="45" y="25" width="4" height="10" rx="2" fill="' + dark + '"/>';
    if (kind === 'box') s += '<rect x="18" y="14" width="28" height="27" rx="8" fill="' + main + '"/><rect x="22" y="21" width="20" height="11" rx="5.5" fill="#26303b"/>' +
      '<circle cx="27.5" cy="26.5" r="2.4" fill="' + eye + '"/><circle cx="36.5" cy="26.5" r="2.4" fill="' + eye + '"/><path d="M27 36.4h10" stroke="' + dark + '" stroke-width="1.6" stroke-linecap="round"/>';
    if (kind === 'dome') s += '<path d="M18 30a14 14 0 0 1 28 0v6a5 5 0 0 1-5 5H23a5 5 0 0 1-5-5z" fill="' + main + '"/><rect x="21" y="25" width="22" height="8" rx="4" fill="#26303b"/>' +
      '<rect x="24" y="27.4" width="16" height="3.2" rx="1.6" fill="' + eye + '"/><g fill="' + dark + '"><circle cx="28" cy="37" r="1"/><circle cx="32" cy="37" r="1"/><circle cx="36" cy="37" r="1"/></g>';
    if (kind === 'eye') s += '<rect x="19" y="13" width="26" height="28" rx="13" fill="' + main + '"/><circle cx="32" cy="26" r="7" fill="#26303b"/><circle cx="32" cy="26" r="3.6" fill="' + eye + '"/><circle cx="33.4" cy="24.6" r="1.1" fill="#fff"/>' +
      '<path d="M28 35.6q4 2.6 8 0" fill="none" stroke="' + dark + '" stroke-width="1.6" stroke-linecap="round"/>';
    if (kind === 'tv') s += '<rect x="16" y="15" width="32" height="25" rx="6" fill="' + main + '"/><rect x="20" y="19" width="24" height="17" rx="3" fill="#26303b"/>' +
      '<path d="M25 26q2-2.4 4 0M35 26q2-2.4 4 0" fill="none" stroke="' + eye + '" stroke-width="1.8" stroke-linecap="round"/><path d="M29 30.6q3 2.4 6 0" fill="none" stroke="' + eye + '" stroke-width="1.8" stroke-linecap="round"/>';
    return s;
  }
  var R = [
    ['r1', '機器人', '#e2ecf3', robot('#cfd9e3', '#5e7184', '#5fd3e8', 'box')],
    ['r2', '機器人', '#f6e8dc', robot('#f0a35e', '#8a5a36', '#ffe07a', 'dome')],
    ['r3', '機器人', '#e5f1e6', robot('#9fd09a', '#4c7a4a', '#7fe3c4', 'eye')],
    ['r4', '機器人', '#f3e6ef', robot('#e6a9c4', '#8a4f6b', '#9ff0ff', 'tv')]
  ];
  var flag = function (a) { a.push(true); return a; };
  return { people: M.concat(F).map(flag), robots: R.map(flag) };
  })();
  LIST = EXTRA.people.concat(LIST, EXTRA.robots);
  var MAP = {};
  LIST.forEach(function (a) { MAP[a[0]] = a; });
  var seq = 0;
  function svg(key, size) {
    var a = MAP[key];
    if (!a) return '';
    var id = 'avc' + (++seq);
    return '<svg class="ava" viewBox="0 0 64 64" width="' + (size || 32) + '" height="' + (size || 32) + '" aria-hidden="true">' +
      '<clipPath id="' + id + '"><circle cx="32" cy="32" r="32"/></clipPath><g clip-path="url(#' + id + ')">' +
      '<circle cx="32" cy="32" r="32" fill="' + a[2] + '"/><g' + (a[4] ? '' : ' transform="translate(0 2)"') + '>' + a[3] + '</g></g></svg>';
  }
  // o：{ avatar, photo }。avatar＝'photo' 時用自己上傳的照片（128×128 JPEG）；沒有頭像回傳空字串（用預設圖示）
  function html(o, size) {
    if (!o) return '';
    if (o.avatar === 'photo' && /^[A-Za-z0-9+/]+=*$/.test(o.photo || '')) {
      return '<img class="ava" src="data:image/jpeg;base64,' + o.photo + '" width="' + (size || 32) + '" height="' + (size || 32) + '" alt="">';
    }
    return MAP[o.avatar] ? svg(o.avatar, size) : '';
  }
  BM.avatars = { list: LIST.map(function (a) { return { key: a[0], name: a[1] }; }), svg: svg, html: html, has: function (k) { return !!MAP[k]; } };
})();
