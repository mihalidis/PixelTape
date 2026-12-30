'use strict';

// PixelTape background service worker
// Sonuç geldiğinde popup'ı tekrar aç. Storage'a content.js yazar.

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'colorResult') {
    tryOpenPopup();
  }

  if (message.action === 'rulerCancelled') {
    tryOpenPopup();
  }

  sendResponse({});
});

// Ölçüm/renk seçimi sonrası action popup'ını tekrar aç.
// Not: chrome.action.openPopup() MV3 service worker'dan yalnızca
// kullanıcı etkileşimi taze iken (onMessage dahil) çalışır. Gecikme eklersen
// "user gesture" düşer ve sessizce başarısız olur — bu yüzden mesaj handler
// içinde anında (await yok) çağırıyoruz.
function tryOpenPopup() {
  if (!chrome.action || !chrome.action.openPopup) return;
  chrome.action.openPopup().catch((err) => {
    console.warn('PixelTape: openPopup failed', err);
  });
}
