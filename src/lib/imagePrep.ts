export const MAX_IMAGE_DIMENSION = 1024;
export const MAX_JPEG_BYTES = 1_350_000;

export interface RedactionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RedactionStroke {
  points: Array<{ x: number; y: number }>;
  radius: number;
}

export interface SanitizedImageResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/** Proportionally scale dimensions so neither side exceeds maxDim. */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxDim = MAX_IMAGE_DIMENSION,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDim) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode selected image file.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Decode an uploaded photo purely in browser RAM, scale to <= 1024px,
 * and redraw pixels onto a fresh canvas so all EXIF/GPS metadata is stripped.
 */
export async function loadAndSanitizeImage(file: File): Promise<SanitizedImageResult> {
  let source: ImageBitmap | HTMLImageElement;
  let naturalWidth: number;
  let naturalHeight: number;
  let shouldCloseBitmap = false;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      source = bitmap;
      naturalWidth = bitmap.width;
      naturalHeight = bitmap.height;
      shouldCloseBitmap = true;
    } catch {
      const img = await loadImageElement(file);
      source = img;
      naturalWidth = img.naturalWidth || img.width;
      naturalHeight = img.naturalHeight || img.height;
    }
  } else {
    const img = await loadImageElement(file);
    source = img;
    naturalWidth = img.naturalWidth || img.width;
    naturalHeight = img.naturalHeight || img.height;
  }

  try {
    const { width, height } = computeScaledDimensions(naturalWidth, naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return { canvas, width, height };
  } finally {
    if (shouldCloseBitmap && 'close' in source) {
      source.close();
    }
  }
}

/**
 * Permanently burn blackout rectangles and freehand strokes into a clean JPEG
 * before any bytes leave the user's device.
 */
export function burnRedactionsToJpeg(
  sourceCanvas: HTMLCanvasElement,
  boxes: readonly RedactionBox[],
  strokes: readonly RedactionStroke[],
): { dataUrl: string; base64: string } {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.drawImage(sourceCanvas, 0, 0);
  ctx.fillStyle = '#000000';
  for (const box of boxes) {
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }

  ctx.strokeStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.lineWidth = stroke.radius * 2;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    if (stroke.points.length === 1) {
      ctx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
    } else {
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
    }
    ctx.stroke();
  }

  const qualities = [0.85, 0.72, 0.58];
  let dataUrl = out.toDataURL('image/jpeg', qualities[0]);
  for (let i = 1; i < qualities.length && dataUrl.length > MAX_JPEG_BYTES; i++) {
    dataUrl = out.toDataURL('image/jpeg', qualities[i]);
  }
  const base64 = dataUrl.split(',')[1] ?? '';
  return { dataUrl, base64 };
}
