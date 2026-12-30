'use strict';

// ─── Guard: don't inject twice ────────────────────────────────────────────────
if (window.__pixelTapeInjected) {
  // Already injected, just respond to messages
} else {
  window.__pixelTapeInjected = true;

  // ─── State ──────────────────────────────────────────────────────────────────
  let mode        = null; // 'ruler' | 'picker' | null
  let startPoint  = null; // { x, y } ruler başlangıcı — sayfa koordinatı (scroll dahil)
  let lastMouse   = null; // { x, y } son imleç konumu — viewport koordinatı
  let rootEl      = null;
  let overlayEl   = null;
  let selectionEl = null;
  let tooltipEl   = null;
  let escHintEl   = null;
  let startMarkerEl = null;
  let hintTimer   = null;

  // Popup, startRuler mesajıyla seçili dildeki metni gönderir
  let escHintText = 'Press ESC to cancel';

  const POINTER_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick'];

  // ─── Message listener ────────────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === 'ping') {
      sendResponse({ pong: true });
      return;
    }
    if (message.action === 'getStatus') {
      sendResponse({
        rulerActive: mode === 'ruler',
        outlineActive: !!document.getElementById('pt-pesticide-style'),
      });
      return;
    }
    if (message.action === 'startRuler') {
      if (message.escHint) escHintText = message.escHint;
      startRuler();
    }
    if (message.action === 'stopRuler')  stopAll();
    if (message.action === 'startPicker') {
      // EyeDropper yalnızca güvenli bağlamda var (HTTPS / localhost)
      const supported = 'EyeDropper' in window;
      if (supported) startPicker();
      sendResponse({ supported });
      return;
    }
    if (message.action === 'startOutline') startOutline();
    if (message.action === 'stopOutline')  stopOutline();
    sendResponse({});
  });

  // ─── OUTLINE (Pesticide-style) ───────────────────────────────────────────────
  const PESTICIDE_CSS = `
    body          { outline: 1px solid #9575cd !important; }
    article       { outline: 1px solid #ec407a !important; }
    nav           { outline: 1px solid #7e57c2 !important; }
    aside         { outline: 1px solid #a0357a !important; }
    section       { outline: 1px solid #f48fb1 !important; }
    header        { outline: 1px solid #b39ddb !important; }
    footer        { outline: 1px solid #d81b60 !important; }
    main          { outline: 1px solid #5c42a8 !important; }
    h1            { outline: 1px solid #4caf96 !important; }
    h2            { outline: 1px solid #66bb9a !important; }
    h3            { outline: 1px solid #26a69a !important; }
    h4            { outline: 1px solid #00897b !important; }
    h5            { outline: 1px solid #00695c !important; }
    h6            { outline: 1px solid #2d7d6a !important; }
    p             { outline: 1px solid #9b8dbf !important; }
    span          { outline: 1px solid #c4b8e0 !important; }
    div           { outline: 1px solid #b39ddb !important; }
    blockquote    { outline: 1px solid #7e57c2 !important; }
    pre, code     { outline: 1px solid #f48fb1 !important; }
    ul, ol, dl    { outline: 1px solid #ec407a !important; }
    li, dt, dd    { outline: 1px solid #fbbde8 !important; }
    a             { outline: 1px solid #7e57c2 !important; }
    button        { outline: 1px solid #ec407a !important; }
    input, textarea, select, option { outline: 1px solid #5c42a8 !important; }
    label, fieldset, legend, form   { outline: 1px solid #a0357a !important; }
    img, picture, video, svg, canvas { outline: 1px solid #4caf96 !important; }
    table         { outline: 1px solid #9575cd !important; }
    thead, tbody, tfoot { outline: 1px solid #b39ddb !important; }
    tr            { outline: 1px solid #c4b8e0 !important; }
    th            { outline: 1px solid #a0357a !important; }
    td            { outline: 1px solid #f48fb1 !important; }
    iframe, object, embed { outline: 1px solid #00897b !important; }
    #pt-root, #pt-overlay, #pt-selection, #pt-tooltip, #pt-esc-hint, #pt-start-marker { outline: none !important; }
  `;

  function startOutline() {
    if (document.getElementById('pt-pesticide-style')) return;
    const style = document.createElement('style');
    style.id = 'pt-pesticide-style';
    style.textContent = PESTICIDE_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function stopOutline() {
    const style = document.getElementById('pt-pesticide-style');
    if (style) style.remove();
  }

  // ─── DOM helpers ─────────────────────────────────────────────────────────────
  function createElement(id, parent) {
    const existing = document.getElementById(id);
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.id = id;
    parent.appendChild(el);
    return el;
  }

  // Açık modal <dialog> dışındaki her şey inert olur (tıklama almaz);
  // bu yüzden varsa en son açık modalın içine, yoksa body'ye eklenir.
  function getOverlayHost() {
    const modals = [...document.querySelectorAll('dialog[open]')]
      .filter((d) => d.matches(':modal'));
    return modals.find((d) => d.contains(document.activeElement) &&
                              !modals.some((o) => o !== d && d.contains(o)))
      || modals.pop()
      || document.body;
  }

  function createOverlayElements() {
    rootEl         = createElement('pt-root', getOverlayHost());
    overlayEl      = createElement('pt-overlay', rootEl);
    selectionEl    = createElement('pt-selection', rootEl);
    escHintEl      = createElement('pt-esc-hint', rootEl);
    startMarkerEl  = createElement('pt-start-marker', rootEl);
    // En son: ESC ipucuyla çakışırsa tooltip üstte kalsın
    tooltipEl      = createElement('pt-tooltip', rootEl);

    // Popover top layer'da çizilir: <dialog>, tam ekran ve z-index'in üstünde (Chrome 114+)
    if (rootEl.showPopover) {
      rootEl.popover = 'manual';
      rootEl.showPopover();
    }
    escHintEl.textContent = escHintText;
    escHintEl.style.display = 'block';
  }

  function removeOverlayElements() {
    document.getElementById('pt-root')?.remove();
    rootEl = overlayEl = selectionEl = tooltipEl = escHintEl = startMarkerEl = null;
  }

  // ─── RULER ───────────────────────────────────────────────────────────────────
  // Akış:
  //  1. startRuler → overlay + crosshair; startPoint = null
  //  2. 1. click   → startPoint set, marker göster, mousemove'da canlı kutu+tooltip
  //  3. 2. click   → ölçümü clipboard'a yaz, sayfada "✓ kopyalandı" göster,
  //                  selection/tooltip/marker temizle, startPoint = null
  //                  (mod aktif kalır, tekrar 1. click beklenir)
  //  4. ESC        → stopAll, popup'ı geri aç
  // Başlangıç noktası sayfa koordinatında tutulur; iki click arasında
  // scroll yapılırsa ölçüm doğru kalır, marker/kutu scroll'da yeniden çizilir.
  function startRuler() {
    stopAll();
    mode = 'ruler';
    startPoint = null;
    lastMouse = null;
    createOverlayElements();
    resetRulerVisuals();

    // Odak bir iframe'deyse ESC bize ulaşmaz
    if (document.activeElement?.tagName === 'IFRAME') document.activeElement.blur();

    // window + capture: sayfanın "dışarı tıklandı" dinleyicilerinden önce çalışır,
    // böylece ölçüm tıklaması açık modalı kapatmaz.
    POINTER_EVENTS.forEach((type) => window.addEventListener(type, onRulerPointer, true));
    window.addEventListener('mousemove', onRulerMove, true);
    window.addEventListener('scroll',    onRulerScroll, true);
    window.addEventListener('keydown',   onEscape, true);
  }

  // Ölçüm sırasında tıklamaları sayfaya ulaştırma
  function onRulerPointer(e) {
    // Script'in ya da klavyenin (Enter) tetiklediği click ölçüm değildir
    if (!e.isTrusted || (e.type === 'click' && e.detail === 0)) return;
    e.stopImmediatePropagation();
    // Odağın modaldan çıkmasını engelle
    if (e.type === 'mousedown' || e.type === 'click') e.preventDefault();
    if (e.type === 'click') onRulerClick(e);
  }

  // Canlı kutuyu, tooltip'i ve başlangıç noktası işaretini gizle
  function resetRulerVisuals() {
    if (selectionEl) {
      selectionEl.style.display = 'none';
      selectionEl.style.width  = '0px';
      selectionEl.style.height = '0px';
    }
    if (tooltipEl)     tooltipEl.style.display = 'none';
    if (startMarkerEl) startMarkerEl.style.display = 'none';
  }

  function onRulerClick(e) {
    const x = e.clientX + window.scrollX;
    const y = e.clientY + window.scrollY;

    if (!startPoint) {
      // 1. click — başlangıç noktasını set et
      startPoint = { x, y };
      lastMouse = null;
      drawRuler();
      return;
    }

    // 2. click — ölçümü bitir, clipboard'a yaz, görselleri temizle
    const w = Math.abs(x - startPoint.x);
    const h = Math.abs(y - startPoint.y);
    const text = `w: ${w}px - h: ${h}px`;
    writeClipboard(text);
    flashHint(`✓ ${text}`);

    // Ruler modunda kal — başlangıç noktasını sıfırla, kullanıcı tekrar başlasın
    startPoint = null;
    lastMouse = null;
    resetRulerVisuals();
  }

  function onRulerMove(e) {
    lastMouse = { x: e.clientX, y: e.clientY };
    if (startPoint) drawRuler();
  }

  function onRulerScroll() {
    if (startPoint) drawRuler();
  }

  // Marker'ı ve (imleç hareket ettiyse) canlı kutu + tooltip'i viewport'a göre çiz
  function drawRuler() {
    const sx = startPoint.x - window.scrollX;
    const sy = startPoint.y - window.scrollY;

    startMarkerEl.style.left    = sx + 'px';
    startMarkerEl.style.top     = sy + 'px';
    startMarkerEl.style.display = 'block';

    if (!lastMouse) return;
    const { x, y } = lastMouse;

    // Canlı seçim dikdörtgenini çiz
    const left   = Math.min(x, sx);
    const top    = Math.min(y, sy);
    const width  = Math.abs(x - sx);
    const height = Math.abs(y - sy);

    selectionEl.style.display = 'block';
    selectionEl.style.left    = left + 'px';
    selectionEl.style.top     = top  + 'px';
    selectionEl.style.width   = width  + 'px';
    selectionEl.style.height  = height + 'px';

    // Tooltip: "w: 20px - h: 15px"
    tooltipEl.style.display = 'block';
    tooltipEl.textContent   = `w: ${width}px - h: ${height}px`;
    tooltipEl.style.left = tooltipPos(x, x < sx, tooltipEl.offsetWidth,  rootEl.clientWidth)  + 'px';
    tooltipEl.style.top  = tooltipPos(y, y < sy, tooltipEl.offsetHeight, rootEl.clientHeight) + 'px';
  }

  // Tek eksende tooltip konumu: imlecin gittiği tarafa koy, sığmazsa karşı
  // tarafa geçir, o da olmazsa ekran kenarına yasla — hep görünür kalır.
  function tooltipPos(cursor, towardStart, size, viewport) {
    const GAP = 16, EDGE = 8;
    const before = cursor - GAP - size;
    const after  = cursor + GAP;
    const max    = viewport - size - EDGE;
    let pos = towardStart ? before : after;
    if (pos < EDGE) pos = after;
    else if (pos > max) pos = before;
    return Math.max(EDGE, Math.min(pos, max));
  }

  // ─── COLOR PICKER ─────────────────────────────────────────────────────────────
  function startPicker() {
    stopAll();
    mode = 'picker';

    // Native EyeDropper API (destek kontrolü mesaj handler'ında)
    const eyeDropper = new EyeDropper();
    eyeDropper.open()
      .then(async (result) => {
        const hex = result.sRGBHex.toUpperCase();
        const colorData = hexToAllFormats(hex);
        // Aktif formatı storage'dan oku ve sayfa odaktayken clipboard'a yaz.
        const { activeFormat = 'hex', colorHistory = [] } =
          await chrome.storage.local.get(['activeFormat', 'colorHistory']);
        writeClipboard(formatColorValue(colorData, activeFormat));

        // Saved colors listesini burada güncelle — background'a bağımlı değiliz.
        // Aynı hex varsa başa taşı, max 18 renk tut.
        const history = (Array.isArray(colorHistory) ? colorHistory : [])
          .filter((c) => c.hex !== colorData.hex);
        history.unshift({ ...colorData, ts: Date.now() });
        if (history.length > 18) history.length = 18;

        await chrome.storage.local.set({
          lastColor: colorData,
          colorHistory: history,
          pendingToast: true,
        });

        sendColorResult(colorData);
      })
      .catch(() => {
        // User cancelled — do nothing
      })
      .finally(() => {
        mode = null;
      });
  }

  // ─── STOP ────────────────────────────────────────────────────────────────────
  function stopAll() {
    mode = null;
    startPoint = null;
    lastMouse = null;
    clearTimeout(hintTimer);

    POINTER_EVENTS.forEach((type) => window.removeEventListener(type, onRulerPointer, true));
    window.removeEventListener('mousemove', onRulerMove, true);
    window.removeEventListener('scroll', onRulerScroll, true);
    window.removeEventListener('keydown', onEscape, true);
    removeOverlayElements();
  }

  function onEscape(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      stopAll();
      chrome.runtime.sendMessage({ action: 'rulerCancelled' });
    }
  }

  // ESC ipucu alanında kısa süreli mesaj göster, sonra eski metne dön
  function flashHint(text) {
    if (!escHintEl) return;
    escHintEl.textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      if (escHintEl) escHintEl.textContent = escHintText;
    }, 1500);
  }

  // ─── Color conversion ─────────────────────────────────────────────────────────
  function hexToAllFormats(hex) {
    // Normalize hex
    const cleanHex = hex.startsWith('#') ? hex : '#' + hex;
    const r = parseInt(cleanHex.slice(1, 3), 16);
    const g = parseInt(cleanHex.slice(3, 5), 16);
    const b = parseInt(cleanHex.slice(5, 7), 16);

    // RGB string
    const rgb = `${r}, ${g}, ${b}`;

    // RGBA string (full opacity)
    const rgba = `${r}, ${g}, ${b}, 1`;

    // HSL conversion
    const rNorm = r / 255;
    const gNorm = g / 255;
    const bNorm = b / 255;
    const max = Math.max(rNorm, gNorm, bNorm);
    const min = Math.min(rNorm, gNorm, bNorm);
    const delta = max - min;

    let h = 0;
    let s = 0;
    const l = (max + min) / 2;

    if (delta !== 0) {
      s = delta / (1 - Math.abs(2 * l - 1));
      if (max === rNorm) h = ((gNorm - bNorm) / delta) % 6;
      else if (max === gNorm) h = (bNorm - rNorm) / delta + 2;
      else h = (rNorm - gNorm) / delta + 4;
      h = Math.round(h * 60);
      if (h < 0) h += 360;
    }

    const hsl = `${h}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`;

    return {
      hex:  cleanHex.toUpperCase(),
      rgb,
      hsl,
      rgba,
    };
  }

  // ─── Clipboard (content script → page odakta olduğu için çalışır) ──────────
  function writeClipboard(text) {
    try {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    } catch {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }

  // ─── Messaging ───────────────────────────────────────────────────────────────
  function sendColorResult(colorData) {
    chrome.runtime.sendMessage({ action: 'colorResult', color: colorData });
  }
}
