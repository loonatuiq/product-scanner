// Live camera scanner powered by ZXing-C++ WebAssembly (zxing-wasm).
// It decodes EAN/UPC and GS1 DataMatrix from full-resolution camera frames.
import { loadDecoder } from './decoder.js';

const READER_OPTIONS = {
  formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'DataMatrix'],
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  maxNumberOfSymbols: 1,
  textMode: 'HRI',
  returnErrors: false,
};

const MAX_FRAME_SIZE = 1920;
const FRAME_INTERVAL_MS = 180;

export class Scanner {
  constructor(videoEl, onCode, onStatus = () => {}) {
    this.video = videoEl;
    this.onCode = onCode;
    this.onStatus = onStatus;
    this.stream = null;
    this.scanTimer = null;
    this.scanActive = false;
    this.busy = false;
    this.mode = null;
    this.canvas = document.createElement('canvas');
    this.context = this.canvas.getContext('2d', { willReadFrequently: true });
    this.lastDecoderError = '';
    this.decoder = null;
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
      throw new Error('Браузер не предоставляет доступ к камере. Проверь HTTPS и разрешения сайта.');
    }

    if (!this.context) {
      throw new Error('Браузер не смог создать область обработки изображения.');
    }

    try {
      this.decoder = await loadDecoder();
    } catch (error) {
      throw new Error('Не загрузился декодер штрихкодов. ' + (error?.message || ''));
    }

    // Force the lazy WebAssembly module to load before requesting camera access.
    // This prevents a live camera preview from appearing while the decoder is still unavailable.
    try {
      await this.decoder.readBarcodes(
        this.context.createImageData(2, 2),
        READER_OPTIONS
      );
    } catch (error) {
      throw new Error(
        'Не удалось загрузить WebAssembly-модуль распознавания. ' +
        'Проверь доступ к CDN. Подробности: ' +
        (error?.message || String(error))
      );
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
      await this.enableContinuousFocus();
    } catch (error) {
      this.stop();
      throw new Error(this.cameraErrorMessage(error));
    }

    this.scanActive = true;
    this.mode = 'ZXing-C++ WebAssembly';
    this.lastDecoderError = '';
    this.scanFrame();
  }

  async openCamera() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30, max: 30 },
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

  async enableContinuousFocus() {
    const track = this.stream?.getVideoTracks?.()[0];
    if (!track?.getCapabilities || !track.applyConstraints) return;

    try {
      const capabilities = track.getCapabilities();
      if (capabilities.focusMode?.includes('continuous')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'continuous' }],
        });
      }
    } catch {
      // Continuous autofocus is optional and not supported by every camera.
    }
  }

  async scanFrame() {
    if (!this.scanActive || this.busy) return;
    this.busy = true;

    try {
      if (this.video.readyState >= 2 && this.video.videoWidth > 0) {
        const sourceWidth = this.video.videoWidth;
        const sourceHeight = this.video.videoHeight;
        const scale = Math.min(1, MAX_FRAME_SIZE / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));

        if (this.canvas.width !== width || this.canvas.height !== height) {
          this.canvas.width = width;
          this.canvas.height = height;
        }

        // Decode the complete frame, not only the decorative viewfinder.
        // This leaves enough room for both long EAN/UPC bars and square DataMatrix.
        this.context.drawImage(this.video, 0, 0, width, height);
        const imageData = this.context.getImageData(0, 0, width, height);

        const results = await this.decoder.readBarcodes(
          imageData,
          READER_OPTIONS
        );

        const found = results.find((result) =>
          result && result.isValid && result.text
        );

        if (found) {
          this.lastDecoderError = '';
          this.onCode(found.text, found);
        }
      }
    } catch (error) {
      const message = error?.message || String(error);
      if (message !== this.lastDecoderError) {
        this.lastDecoderError = message;
        console.error('ZXing-C++ frame decode failed:', error);
        this.onStatus('Ошибка распознавания кадра: ' + message);
      }
    } finally {
      this.busy = false;
      if (this.scanActive) {
        this.scanTimer = window.setTimeout(
          () => this.scanFrame(),
          FRAME_INTERVAL_MS
        );
      }
    }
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

    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    this.video.pause();
    this.video.srcObject = null;
    this.busy = false;
    this.mode = null;
    this.lastDecoderError = '';
  }
}
