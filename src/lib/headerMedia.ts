import type { LocaleCode } from '../types/user';

export const HERO_BANNER_STORE_KEY = 'hero_banner_v1';

export interface StoredHeroBanner {
  mode: 'default' | 'custom' | 'hidden';
  dataUrl?: string;
  /** Horizontal focal point percentage (0..100, default 50). */
  positionX?: number;
  /** Vertical focal point percentage (0..100, default 50). */
  positionY?: number;
  /** Zoom scale multiplier (1..2, default 1). */
  zoom?: number;
  /** Client epoch ms for last-write-wins cross-device sync. */
  updatedAt?: number;
}

export function clampBannerPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

export function clampBannerZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(2, Math.round(value * 100) / 100));
}

/**
 * Compresses any user-selected image file client-side via Canvas to a crisp JPEG.
 * Preserves high horizontal resolution even on tall portrait photos (up to 1440x2160)
 * so vertical panning and zooming inside the hero banner stays sharp, while stepping
 * down quality adaptively so the result persists safely in localStorage.
 */
export async function compressHeaderImageFile(
  file: File,
  locale: LocaleCode = 'ar'
): Promise<string> {
  const isEn = locale === 'en';
  if (!file.type.startsWith('image/')) {
    throw new Error(
      isEn ? 'Please select a valid image file.' : 'يرجى اختيار ملف صورة صالح.'
    );
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            isEn ? 'Could not read the selected image.' : 'تعذر قراءة الصورة المختارة.'
          )
        );
      el.src = objectUrl;
    });

    const maxWidth = 1440;
    const maxHeight = 2160;
    let width = img.naturalWidth || 1200;
    let height = img.naturalHeight || 500;

    if (width > maxWidth) {
      height = Math.round((height * maxWidth) / width);
      width = maxWidth;
    }
    if (height > maxHeight) {
      width = Math.round((width * maxHeight) / height);
      height = maxHeight;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(
        isEn
          ? 'Could not process the image on this browser.'
          : 'تعذر معالجة الصورة على هذا المتصفح.'
      );
    }

    const encodeAt = (w: number, h: number, quality: number): string => {
      canvas.width = Math.max(1, Math.round(w));
      canvas.height = Math.max(1, Math.round(h));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality);
    };

    const maxDataUrlLength = 650_000; // Fits safely inside Firestore 1MB doc limit & localStorage
    const qualitySteps = [0.82, 0.72, 0.62, 0.52];
    let dataUrl = encodeAt(width, height, qualitySteps[0]);

    for (let i = 1; i < qualitySteps.length && dataUrl.length > maxDataUrlLength; i += 1) {
      dataUrl = encodeAt(width, height, qualitySteps[i]);
    }

    let currentWidth = width;
    let currentHeight = height;
    for (let step = 0; step < 5 && dataUrl.length > maxDataUrlLength; step += 1) {
      const scaleDown = Math.max(0.5, Math.sqrt(maxDataUrlLength / dataUrl.length) * 0.9);
      currentWidth = Math.max(240, currentWidth * scaleDown);
      currentHeight = Math.max(120, currentHeight * scaleDown);
      dataUrl = encodeAt(currentWidth, currentHeight, 0.65);
    }

    if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.length > maxDataUrlLength) {
      throw new Error(
        isEn ? 'Could not save the compressed image within sync size limit.' : 'تعذر ضغط الصورة ضمن الحد المسموح للمزامنة السحابية.'
      );
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
