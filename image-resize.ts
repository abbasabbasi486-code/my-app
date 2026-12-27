/**
 * Client-side image resizing/compression helpers so photos and signatures stay small
 * and clear before being stored or embedded in minutes documents.
 */

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('فایل تصویری قابل خواندن نیست.'));
    };
    img.src = url;
  });
}

export async function resizePhotoFile(file: File, maxDim = 1100, quality = 0.78): Promise<string> {
  const img = await loadImageFromFile(file);
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('مرورگر از پردازش تصویر پشتیبانی نمی‌کند.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function resizeSignatureFile(file: File, maxDim = 360): Promise<string> {
  const img = await loadImageFromFile(file);
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('مرورگر از پردازش تصویر پشتیبانی نمی‌کند.');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

/** Generates a neat handwritten-style typed PNG signature fallback via canvas */
export function makeTypedSignaturePng(name: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 340;
  canvas.height = 100;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1d4ed8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 30px Tahoma, sans-serif';
  ctx.fillText(name || 'امضا', 170, 48, 300);
  ctx.strokeStyle = '#1d4ed8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(30, 80);
  ctx.quadraticCurveTo(170, 90, 310, 78);
  ctx.stroke();
  return canvas.toDataURL('image/png');
}
