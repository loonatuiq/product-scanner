// Camera access and barcode decoding.
// ZXing is preferred because it supports both 1D barcodes and GS1 DataMatrix.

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
    this.scanTimer = null;
    this.reader = null;
    this.scanActive = false;
    this.mode = null;
    this.lastDecoderWarning = '';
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

    // Prefer ZXing: it can decode EAN/UPC and GS1 DataMatrix on both desktop
    // and Android browsers. Native BarcodeDetector is the fallback.
    if (window.ZXing?.BrowserMultiFormatReader) {
      try {
        this.startZxing();
        return;
      } catch (error) {
        console.warn('ZXing could not start:', error);
      }
    }

    try {
      await this.startNative();
    } catch (error) {
      this.stop();
      throw new Error(error.message || 'Не удалось запустить распознавание штрихкодов.');
    }
  }

  async openCamera() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
    } catch (error) {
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
    if (this.video.readyState >= 1 && this.video.videoWidth > 0) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('Камера не передала изображение.'));
      }, 10000);

      const cleanup = () => {
        window.clearTimeout(timeout);
        this.video.removeEventListener('loadedmetadata', onReady);
        this.video.removeEventListener('error', onError);
      };
      const onReady = () => {
        if (this.video.videoWidth <= 0) return;
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Браузер не смог открыть видеопоток камеры.'));
      };

      this.video.addEventListener('loadedmetadata', onReady);
      this.video.addEventListener('error', onError, { once: true });
    });
  }

  startZxing() {
    const Z = window.ZXing;
    const formats = ZXING_FORMATS
      .map((name) => Z.BarcodeFormat[name])
      .filter(Boolean);

    if (!formats.length) {
      throw new Error('В загруженной версии ZXing нет нужных форматов.');
    }

    const hints = new Map([
      [Z.DecodeHintType.POSSIBLE_FORMATS, formats],
      [Z.DecodeHintType.TRY_HARDER, true],
    ]);

    // Use the reader's single-frame decode method in our own retry loop.
    // ZXing's built-in continuous loop stops retrying after unexpected errors.
    this.reader = new Z.BrowserMultiFormatReader(hints, 180);
    this.scanActive = true;
    this.mode = 'ZXing';

    const scanFrame = () => {
      if (!this.scanActive || !this.reader) return;

      if (this.video.readyState >= 2 && this.video.videoWidth > 0) {
        try {
          const result = this.reader.decode(this.video);
          if (result) this.onCode(result.getText());
          this.lastDecoderWarning = '';
        } catch (error) {
          const name = error?.name || 'UnknownError';
          const expected = [
            'NotFoundException',
            'ChecksumException',
            'FormatException',
          ];

          // Not finding a code in a frame is normal. Continue scanning.
          // Unexpected errors are logged once per error type, not every frame.
          if (!expected.includes(name) && this.lastDecoderWarning !== name) {
            this.lastDecoderWarning = name;
            console.warn('Barcode decode frame failed:', error);
          }
        }
      }

      if (this.scanActive) {
        this.scanTimer = window.setTimeout(scanFrame, 180);
      }
    };

    scanFrame();
  }

  async startNative() {
    const Detector = window.BarcodeDetector;
    if (!Detector) {
      throw new Error('Декодер ZXing не загрузился, а BarcodeDetector не поддерживается.');
    }

    let formats;
    if (typeof Detector.getSupportedFormats === 'function') {
      const supported = await Detector.getSupportedFormats();
      formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
      if (!formats.length) {
        throw new Error('Браузер не поддерживает распознавание нужных форматов.');
      }
    }

    const detector = formats ? new Detector({ formats }) : new Detector();

    this.scanActive = true;
    this.mode = 'BarcodeDetector';

    const scanFrame = async () => {
      if (!this.scanActive) return;

      try {
        if (this.video.readyState >= 2 && this.video.videoWidth > 0) {
          const codes = await detector.detect(this.video);
          if (codes.length) this.onCode(codes[0].rawValue);
        }
      } catch (error) {
        if (error?.name !== 'InvalidStateError') {
          console.warn('Barcode detection error:', error);
        }
      } finally {
        if (this.scanActive) {
          this.scanTimer = window.setTimeout(scanFrame, 220);
        }
      }
    };

    scanFrame();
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
    this.scanActive = false;

    if (this.scanTimer !== null) {
      window.clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }

    try {
      this.reader?.reset();
    } catch {
      // Ignore decoder cleanup errors.
    }

    this.reader = null;
    this.mode = null;
    this.lastDecoderWarning = '';

    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    this.video.pause();
    this.video.srcObject = null;
  }
}
