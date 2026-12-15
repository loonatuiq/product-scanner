// Camera access and continuous barcode decoding.
// ZXing handles the full set of required formats. BarcodeDetector is a fallback.

const ZXING_FORMATS = [
  'EAN_13',
  'EAN_8',
  'UPC_A',
  'UPC_E',
  'DATA_MATRIX',
];

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'data_matrix'];

export class Scanner {
  constructor(videoEl, onCode) {
    this.video = videoEl;
    this.onCode = onCode;
    this.stream = null;
    this.timer = null;
    this.reader = null;
    this.decodeTask = null;
    this.mode = null;
  }

  get isRunning() {
    return Boolean(this.stream);
  }

  async start() {
    if (this.stream) return;

    if (!window.isSecureContext) {
      throw new Error('Для доступа к камере открой сайт через HTTPS.');
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Браузер не предоставляет доступ к камере. Проверь HTTPS и настройки разрешений сайта.');
    }

    try {
      this.stream = await this.openCamera();
      this.video.muted = true;
      this.video.autoplay = true;
      this.video.playsInline = true;
      this.video.setAttribute('muted', '');
      this.video.setAttribute('autoplay', '');
      this.video.setAttribute('playsinline', '');
      this.video.srcObject = this.stream;

      await this.waitForVideo();
      await this.video.play();
    } catch (error) {
      this.stop();
      throw new Error(this.cameraErrorMessage(error));
    }

    let zxingError = null;
    if (window.ZXing?.BrowserMultiFormatReader) {
      try {
        await this.startZxing();
        return;
      } catch (error) {
        zxingError = error;
        this.reader?.reset();
        this.reader = null;
      }
    }

    try {
      await this.startNative();
      return;
    } catch (nativeError) {
      this.stop();

      if (zxingError) {
        throw new Error(
          'Камера запущена, но декодер не заработал. ' +
          'ZXing: ' + (zxingError.message || 'ошибка запуска') +
          '. BarcodeDetector: ' + (nativeError.message || 'недоступен')
        );
      }

      throw new Error(nativeError.message || 'В этом браузере нет доступного декодера штрихкодов.');
    }
  }

  async openCamera() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
    } catch (error) {
      // Some desktop cameras do not accept a facingMode constraint.
      if (
        error.name === 'OverconstrainedError' ||
        error.name === 'ConstraintNotSatisfiedError'
      ) {
        return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      throw error;
    }
  }

  waitForVideo() {
    if (this.video.readyState >= 1) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('Не удалось получить видеопоток от камеры.'));
      }, 10000);

      const cleanup = () => {
        window.clearTimeout(timeout);
        this.video.removeEventListener('loadedmetadata', onReady);
        this.video.removeEventListener('error', onError);
      };
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Браузер не смог открыть видеопоток камеры.'));
      };

      this.video.addEventListener('loadedmetadata', onReady, { once: true });
      this.video.addEventListener('error', onError, { once: true });
    });
  }

  async startZxing() {
    const Z = window.ZXing;
    const formats = ZXING_FORMATS
      .map((name) => Z.BarcodeFormat[name])
      .filter(Boolean);

    const hints = new Map([
      [Z.DecodeHintType.POSSIBLE_FORMATS, formats],
      [Z.DecodeHintType.TRY_HARDER, true],
    ]);

    this.reader = new Z.BrowserMultiFormatReader(hints);

    // Important: decodeFromVideoElement() performs only one decode attempt.
    // The continuous method is required for live camera scanning.
    this.decodeTask = this.reader.decodeFromVideoElementContinuously(
      this.video,
      (result) => {
        if (result) this.onCode(result.getText());
      }
    );

    await this.decodeTask;
    this.mode = 'ZXing';
  }

  async startNative() {
    const Detector = window.BarcodeDetector;
    if (!Detector) {
      throw new Error('BarcodeDetector не поддерживается.');
    }

    let formats;
    if (typeof Detector.getSupportedFormats === 'function') {
      const supported = await Detector.getSupportedFormats();
      formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
      if (!formats.length) {
        throw new Error('Браузер не поддерживает нужные форматы штрихкодов.');
      }
    }

    // Do not request unsupported formats: some browsers reject the constructor.
    const detector = formats
      ? new Detector({ formats })
      : new Detector();

    let busy = false;
    this.timer = window.setInterval(async () => {
      if (busy || this.video.readyState < 2) return;
      busy = true;
      try {
        const codes = await detector.detect(this.video);
        if (codes.length) this.onCode(codes[0].rawValue);
      } catch (error) {
        // Ignore temporary frame-read errors. The next frame will be tried.
        if (error?.name !== 'InvalidStateError') {
          console.warn('Barcode detection error:', error);
        }
      } finally {
        busy = false;
      }
    }, 250);

    this.mode = 'BarcodeDetector';
  }

  cameraErrorMessage(error) {
    switch (error?.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Доступ к камере запрещён. Разреши использование камеры в настройках сайта и браузера.';
      case 'NotFoundError':
        return 'Камера не найдена. Проверь подключение камеры и её наличие в системе.';
      case 'NotReadableError':
        return 'Камера занята другой программой или не может быть запущена. Закрой приложения, которые её используют.';
      case 'SecurityError':
        return 'Браузер заблокировал камеру. Проверь разрешения сайта и открой его через HTTPS.';
      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        return 'Не удалось выбрать подходящую камеру.';
      case 'AbortError':
        return 'Запуск камеры был прерван. Попробуй ещё раз.';
      default:
        return error?.message || 'Неизвестная ошибка камеры.';
    }
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }

    try {
      this.reader?.reset();
    } catch {
      // Ignore decoder cleanup errors.
    }

    this.reader = null;
    this.decodeTask = null;
    this.mode = null;

    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    this.video.pause();
    this.video.srcObject = null;
  }
}
