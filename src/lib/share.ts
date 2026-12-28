import { apiRequest } from './api';

export interface TelegramSendPhotoResponse {
  ok: boolean;
  message_id: number | null;
  destination: string;
  photo_url: string;
}

function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image blocked by CORS or failed to load.'));
    img.src = url;
  });
}

async function renderUrlToBlob(url: string, mime: 'image/jpeg' | 'image/png'): Promise<Blob> {
  const img = await loadCorsImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 800;
  canvas.height = img.naturalHeight || 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, mime, 0.92));
  if (!blob) throw new Error('Could not encode image.');
  return blob;
}

/**
 * Fetch/convert a product photo into a standard JPEG File so mobile Telegram & WhatsApp
 * native Share Sheets attach it as an inline compressed photo rather than a .webp sticker.
 */
export async function prepareProductImageFile(photoUrl: string, filenameBase = 'product-photo'): Promise<File | null> {
  const cleanName = filenameBase.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'product-photo';
  try {
    const resp = await fetch(photoUrl, { mode: 'cors' });
    if (resp.ok) {
      const raw = await resp.blob();
      if (raw.type === 'image/jpeg' || raw.type === 'image/png') {
        const ext = raw.type === 'image/png' ? 'png' : 'jpg';
        return new File([raw], `${cleanName}.${ext}`, { type: raw.type });
      }
      const objUrl = URL.createObjectURL(raw);
      try {
        const jpgBlob = await renderUrlToBlob(objUrl, 'image/jpeg');
        return new File([jpgBlob], `${cleanName}.jpg`, { type: 'image/jpeg' });
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
  } catch {
    // Fallback to CORS image element conversion below
  }

  try {
    const jpgBlob = await renderUrlToBlob(photoUrl, 'image/jpeg');
    return new File([jpgBlob], `${cleanName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export async function copyImageToClipboard(photoUrl: string): Promise<boolean> {
  if (!photoUrl || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return false;
  }
  try {
    const pngBlob = await renderUrlToBlob(photoUrl, 'image/png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

export async function downloadPhotoFile(photoUrl: string, filenameBase = 'product-photo'): Promise<void> {
  const file = await prepareProductImageFile(photoUrl, filenameBase);
  if (file) {
    const objUrl = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objUrl);
    return;
  }
  window.open(photoUrl, '_blank', 'noopener,noreferrer');
}

export async function sendPhotoToTelegramViaBot(input: {
  productId: string;
  imageId?: string;
  orderId?: string;
  saleId?: string;
  destination: 'my-telegram' | 'owner-group' | 'chat';
  chatId?: string;
  caption?: string;
}): Promise<TelegramSendPhotoResponse> {
  return apiRequest<TelegramSendPhotoResponse>('/integrations/telegram/send-photo/', {
    method: 'POST',
    body: JSON.stringify({
      product: input.productId,
      ...(input.imageId ? { image_id: input.imageId } : {}),
      ...(input.orderId ? { order: input.orderId } : {}),
      ...(input.saleId ? { sale: input.saleId } : {}),
      destination: input.destination,
      ...(input.chatId ? { chat_id: input.chatId } : {}),
      ...(input.caption !== undefined ? { caption: input.caption } : {}),
    }),
  });
}

export function buildTelegramShareUrl(photoUrl: string, caption: string): string {
  const target = photoUrl && /^https?:\/\//i.test(photoUrl) ? photoUrl : window.location.origin;
  return `https://t.me/share/url?url=${encodeURIComponent(target)}&text=${encodeURIComponent(caption)}`;
}
