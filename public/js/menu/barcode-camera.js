// Part of menu.html. All files under js/menu/ are plain scripts that share one global scope;
// they are loaded in the order listed at the bottom of menu.html.

// Reads the label barcode with the device camera (the floating "Scan barcode" button of OQC Data Information).
// Browsers allow live video only on https or localhost. On plain http a phone opens its own camera app instead
// and the barcode is read from the photo.

// Label barcode "26-0700394/8802/4500/002" = LotNo / ItemCode / Qty / BoxNO
const LABEL_CODE = /^\*?([^/*]+)\/([^/]*)\/([^/]*)\/([^/*]+)\*?$/;

// The decoder (public/vendor/zxing, zxing-wasm 3.1.9) is about 1 MB, so it is loaded the first time it is needed
let zxingReady = null;
function loadZxing() {
  return zxingReady ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/zxing/zxing_reader.js';
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error(t('e.server'))); };
    document.head.appendChild(s);
  }).then(() => ZXingWASM.prepareZXingModule({
    overrides: { locateFile: p => '/vendor/zxing/' + p }, fireImmediately: true
  })).catch(err => { zxingReady = null; throw err; });
}

// Barcode texts found in a video frame or picture, scaled down to at most `max` pixels.
// band: read only that part of the height (fractions 0-1), e.g. the strip behind the green frame
const scanCanvas = document.createElement('canvas');
async function readCodes(src, w, h, max, band = [0, 1]) {
  const sy = Math.round(h * band[0]), sh = Math.round(h * (band[1] - band[0]));
  const k = Math.min(1, max / Math.max(w, sh));
  scanCanvas.width = Math.round(w * k); scanCanvas.height = Math.round(sh * k);
  const ctx = scanCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, sy, w, sh, 0, 0, scanCanvas.width, scanCanvas.height);
  const found = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, scanCanvas.width, scanCanvas.height), { maxNumberOfSymbols: 20 });
  return found.map(r => r.text.trim()).filter(Boolean);
}

async function readPhoto(file) {
  setBusy(true);
  try {
    await loadZxing();
    const bmp = await createImageBitmap(file);
    try {
      const codes = await readCodes(bmp, bmp.width, bmp.height, 2600);
      return codes.find(c => LABEL_CODE.test(c)) || codes[0] || '';
    } finally { bmp.close(); }
  } finally { setBusy(false); }
}

// Resolves the label's code, or null when closed
function scanWithCamera() {
  const live = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  return new Promise(resolve => {
    const back = document.activeElement;
    const scrim = document.createElement('div');
    scrim.className = 'dlg-scrim';
    scrim.innerHTML = `<div class="dlg cam-dlg" role="dialog" aria-modal="true" aria-labelledby="camTitle">
        <h2 id="camTitle">${esc(t('cam.title'))}</h2>
        <div class="cam-view" hidden><video playsinline muted></video><span class="cam-frame" aria-hidden="true"></span></div>
        <p class="cam-msg" role="status"></p>
        <input type="file" accept="image/*" capture="environment" hidden>
        <div class="dlg-actions">
          <button type="button" class="dlg-btn ghost" data-cancel>${esc(t('b.cancel'))}</button>
          <button type="button" class="dlg-btn go" data-photo hidden>${ico('camera')}${esc(t('cam.photo'))}</button>
        </div>
      </div>`;
    document.body.appendChild(scrim);
    const q = s => scrim.querySelector(s);
    const video = q('video'), file = q('input'), photo = q('[data-photo]');
    let stream = null, done = false;
    const say = text => { if (q('.cam-msg').textContent !== text) q('.cam-msg').textContent = text; };
    const stop = () => { if (stream) stream.getTracks().forEach(x => x.stop()); stream = null; };
    const close = code => {
      if (done) return;
      done = true;
      stop();
      document.removeEventListener('keydown', onKey, true);
      scrim.classList.remove('show');
      setTimeout(() => scrim.remove(), 180);
      if (back && back.focus) back.focus({ preventScroll: true });
      if (code && navigator.vibrate) navigator.vibrate(60);
      resolve(code);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      else if (e.key === 'Tab') {   // keep focus inside the dialog
        e.preventDefault();
        const btns = [...scrim.querySelectorAll('.dlg-btn:not([hidden])')];
        btns[(btns.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    q('[data-cancel]').onclick = () => close(null);
    photo.onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files[0];
      file.value = '';   // the same picture can be chosen again
      if (!f) return;
      say(t('cam.reading'));
      try {
        const code = await readPhoto(f);
        if (LABEL_CODE.test(code)) return close(code);
        say(code ? t('cam.other', { code }) : t('cam.none'));
      } catch (err) { say(t('cam.none')); console.error('Barcode photo:', err); }
    };
    // Photo instead of live video
    const usePhoto = text => { stop(); q('.cam-view').hidden = true; photo.hidden = false; say(text); };

    async function startLive() {
      say(t('cam.starting'));
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (done) return s.getTracks().forEach(x => x.stop());
        stream = s;
        video.srcObject = s;
        q('.cam-view').hidden = false;
        await Promise.all([video.play(), loadZxing()]);
        say(t('cam.aim'));
        for (let n = 0; !done; n++) {
          if (video.videoWidth) {
            // mostly the band around the green frame, in full detail; every 4th try the whole picture
            const codes = await readCodes(video, video.videoWidth, video.videoHeight, 1920, n % 4 === 3 ? [0, 1] : [0.25, 0.75]);
            const code = codes.find(c => LABEL_CODE.test(c));
            if (code) return close(code);
            // another barcode is in view: say so and keep looking for the label's own
            if (codes.length) say(t('cam.other', { code: codes[0] }));
          }
          await new Promise(r => setTimeout(r, 120));
        }
      } catch (err) {
        if (done) return;
        console.error('Barcode camera:', err);
        usePhoto(t(err.name === 'NotAllowedError' ? 'cam.denied' : 'cam.noCamera'));
      }
    }

    requestAnimationFrame(() => scrim.classList.add('show'));
    q('[data-cancel]').focus();
    if (live) return startLive();
    const phone = matchMedia('(pointer: coarse)').matches;
    usePhoto(t(phone ? 'cam.takePhoto' : 'cam.http'));
    if (phone) file.click();   // still inside the tap, so the phone's camera opens right away
  });
}
