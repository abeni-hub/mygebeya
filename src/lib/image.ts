/**
 * Resize and compress a local image file on the client before uploading so mobile
 * camera photos (2-6 MB) upload quickly over mobile data and load rapidly.
 */
export async function optimizeImageForUpload(
  file: File,
  opts: { maxDimension?: number; quality?: number } = {},
): Promise<File> {
  const { maxDimension = 1400, quality = 0.82 } = opts;
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;
  if (!file.type.startsWith('image/')) return file;
  if (file.size <= 110 * 1024 && file.type === 'image/webp') return file;

  try {
    let source: CanvasImageSource;
    let width = 0;
    let height = 0;
    let cleanup: () => void = () => {};

    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      source = bmp;
      width = bmp.width;
      height = bmp.height;
      cleanup = () => bmp.close();
    } else {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      source = img;
      width = img.naturalWidth;
      height = img.naturalHeight;
      cleanup = () => URL.revokeObjectURL(url);
    }

    try {
      if (!width || !height) return file;
      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      if (scale === 1 && file.size <= 160 * 1024) return file;

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(source, 0, 0, targetW, targetH);

      const toBlob = (mime: string, q: number) =>
        new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q));

      let blob = await toBlob('image/webp', quality);
      let outMime = 'image/webp';
      let ext = 'webp';
      if (!blob || blob.type !== 'image/webp') {
        blob = await toBlob('image/jpeg', quality);
        outMime = 'image/jpeg';
        ext = 'jpg';
      }
      if (!blob || (scale === 1 && blob.size >= file.size)) return file;

      const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
      return new File([blob], `${base}.${ext}`, { type: outMime, lastModified: Date.now() });
    } finally {
      cleanup();
    }
  } catch {
    return file;
  }
}
