// Camera and decoding. Uses the native BarcodeDetector when available (Chrome on Android),
// otherwise falls back to ZXing loaded in index.html.

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'data_matrix'];

export class Scanner {
  constructor(videoEl, onCode) {
    this.video = videoEl;
    this.onCode = onCode;
    this.stream = null;
    this.timer = null;
    this.zxing = null;
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();

    if ('BarcodeDetector' in window) this.startNative();
    else if (window.ZXing) this.startZxing();
    else throw new Error('no barcode decoder available (offline?)');
  }

  startNative() {
    const detector = new BarcodeDetector({ formats: NATIVE_FORMATS });
    let busy = false;
    this.timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const codes = await detector.detect(this.video);
        if (codes.length) this.onCode(codes[0].rawValue);
      } catch {
        // frame not ready yet
      } finally {
        busy = false;
      }
    }, 200);
  }

  startZxing() {
    const Z = window.ZXing;
    const hints = new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8,
      Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.DATA_MATRIX,
    ]]]);
    this.zxing = new Z.BrowserMultiFormatReader(hints);
    this.zxing.decodeFromVideoElement(this.video, (result) => {
      if (result) this.onCode(result.getText());
    });
  }

  stop() {
    clearInterval(this.timer);
    this.zxing?.reset();
    this.stream?.getTracks().forEach((t) => t.stop());
  }
}
