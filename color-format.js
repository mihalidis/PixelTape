'use strict';

// Popup ve content script tarafından ortak kullanılır.
// Renk verisini seçili formatta CSS'e yapıştırılabilir string'e çevirir.
function formatColorValue(colorData, fmt) {
  switch (fmt) {
    case 'rgb':  return `rgb(${colorData.rgb})`;
    // Eski sürümler hsl'i "210°, ..." diye kaydediyordu; ° geçerli CSS değil.
    case 'hsl':  return `hsl(${colorData.hsl.replace('°', '')})`;
    case 'rgba': return `rgba(${colorData.rgba})`;
    default:     return colorData.hex;
  }
}
