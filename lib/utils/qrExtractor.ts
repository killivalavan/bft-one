import jsQR from "jsqr";

export interface QrPoint {
  x: number;
  y: number;
}

export interface QrCropBounds {
  /** Exact integer source rect in natural image pixels */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Quiet-zone padding in pixels around the extracted square */
  pad: number;
  /** Final output square canvas size (sw/sh centered inside) */
  outputSize: number;
}

export interface ExtractedQrResult {
  detected: boolean;
  croppedDataUrl: string | null;
  decodedText: string | null;
  upiId: string | null;
  payeeName: string | null;
  bounds: QrCropBounds | null;
}

const MAX_QR_DATA_URI_CHARS = 650_000; // Safely under /api/business/profile 700_000 char limit

/**
 * Parse UPI ID (`pa`) and Payee Name (`pn`) from a decoded `upi://pay?...` string.
 */
export function parseUpiUri(raw: string | null | undefined): { upiId: string | null; payeeName: string | null } {
  if (!raw || typeof raw !== "string") return { upiId: null, payeeName: null };
  const trimmed = raw.trim();
  if (!/^upi:\/\/pay\b/i.test(trimmed)) return { upiId: null, payeeName: null };
  try {
    const queryIdx = trimmed.indexOf("?");
    if (queryIdx < 0) return { upiId: null, payeeName: null };
    const params = new URLSearchParams(trimmed.slice(queryIdx + 1));
    const pa = params.get("pa")?.trim() || null;
    const pn = params.get("pn")?.trim() || null;
    return { upiId: pa, payeeName: pn };
  } catch {
    return { upiId: null, payeeName: null };
  }
}

/**
 * Compute an integer, pixel-aligned square bounding box from the 4 QR corner points,
 * plus a clean white quiet-zone margin so scanners read it reliably.
 */
export function computeQrSquareBounds(
  corners: [QrPoint, QrPoint, QrPoint, QrPoint],
  imgWidth: number,
  imgHeight: number,
  quietZoneRatio = 0.06
): QrCropBounds {
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);

  const minX = Math.max(0, Math.floor(Math.min(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys)));
  const maxX = Math.min(imgWidth, Math.ceil(Math.max(...xs)));
  const maxY = Math.min(imgHeight, Math.ceil(Math.max(...ys)));

  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);

  // Expand slightly around the shorter dimension so the extracted QR stays centered and square
  const side = Math.max(rawW, rawH);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const sx = Math.max(0, Math.min(imgWidth - 1, Math.floor(cx - side / 2)));
  const sy = Math.max(0, Math.min(imgHeight - 1, Math.floor(cy - side / 2)));
  const sw = Math.max(1, Math.min(imgWidth - sx, Math.ceil(side)));
  const sh = Math.max(1, Math.min(imgHeight - sy, Math.ceil(side)));

  const finalSide = Math.max(sw, sh);
  const pad = Math.max(8, Math.round(finalSide * quietZoneRatio));
  const outputSize = finalSide + pad * 2;

  return { sx, sy, sw, sh, pad, outputSize };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = src;
  });
}

function detectQrAtScale(
  img: HTMLImageElement,
  maxDimension: number
): { data: string; corners: [QrPoint, QrPoint, QrPoint, QrPoint] } | null {
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  if (!natW || !natH) return null;

  const scale = Math.min(1, maxDimension / Math.max(natW, natH));
  const scanW = Math.max(1, Math.round(natW * scale));
  const scanH = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = scanW;
  canvas.height = scanH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(img, 0, 0, scanW, scanH);

  const imageData = ctx.getImageData(0, 0, scanW, scanH);
  const code = jsQR(imageData.data, scanW, scanH, {
    inversionAttempts: "attemptBoth",
  });
  if (!code) return null;

  const invX = natW / scanW;
  const invY = natH / scanH;
  const mapPt = (pt: QrPoint): QrPoint => ({
    x: pt.x * invX,
    y: pt.y * invY,
  });

  return {
    data: code.data,
    corners: [
      mapPt(code.location.topLeftCorner),
      mapPt(code.location.topRightCorner),
      mapPt(code.location.bottomRightCorner),
      mapPt(code.location.bottomLeftCorner),
    ],
  };
}

/**
 * Automatically locate and losslessly crop only the QR code from a full screenshot
 * without blurring or degrading the original pixels.
 */
export async function extractQrFromImage(dataUrl: string): Promise<ExtractedQrResult> {
  try {
    const img = await loadImage(dataUrl);
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;

    // Try high-res first, then smaller scan passes for dense/huge 4K phone screenshots
    const scanPasses = [1600, 1000, 700];
    let hit: { data: string; corners: [QrPoint, QrPoint, QrPoint, QrPoint] } | null = null;
    for (const maxDim of scanPasses) {
      hit = detectQrAtScale(img, maxDim);
      if (hit) break;
    }

    if (!hit) {
      return {
        detected: false,
        croppedDataUrl: null,
        decodedText: null,
        upiId: null,
        payeeName: null,
        bounds: null,
      };
    }

    const bounds = computeQrSquareBounds(hit.corners, natW, natH, 0.06);

    // Copy exact native pixels 1:1 with zero smoothing onto a clean white square canvas
    const outCanvas = document.createElement("canvas");
    outCanvas.width = bounds.outputSize;
    outCanvas.height = bounds.outputSize;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) {
      return {
        detected: false,
        croppedDataUrl: null,
        decodedText: hit.data,
        ...parseUpiUri(hit.data),
        bounds,
      };
    }

    outCtx.fillStyle = "#FFFFFF";
    outCtx.fillRect(0, 0, bounds.outputSize, bounds.outputSize);
    outCtx.imageSmoothingEnabled = false;

    const offsetX = Math.floor((bounds.outputSize - bounds.sw) / 2);
    const offsetY = Math.floor((bounds.outputSize - bounds.sh) / 2);
    outCtx.drawImage(
      img,
      bounds.sx,
      bounds.sy,
      bounds.sw,
      bounds.sh,
      offsetX,
      offsetY,
      bounds.sw,
      bounds.sh
    );

    let croppedDataUrl = outCanvas.toDataURL("image/png");

    // Safety cap for backend 512KB limit: if huge native crop exceeds limit, step down using nearest-neighbor (no blur)
    let currentSize = bounds.outputSize;
    while (croppedDataUrl.length > MAX_QR_DATA_URI_CHARS && currentSize > 320) {
      currentSize = Math.max(320, Math.round(currentSize * 0.8));
      const resized = document.createElement("canvas");
      resized.width = currentSize;
      resized.height = currentSize;
      const rCtx = resized.getContext("2d");
      if (!rCtx) break;
      rCtx.fillStyle = "#FFFFFF";
      rCtx.fillRect(0, 0, currentSize, currentSize);
      rCtx.imageSmoothingEnabled = false;
      rCtx.drawImage(outCanvas, 0, 0, currentSize, currentSize);
      croppedDataUrl = resized.toDataURL("image/png");
    }

    const { upiId, payeeName } = parseUpiUri(hit.data);
    return {
      detected: true,
      croppedDataUrl,
      decodedText: hit.data,
      upiId,
      payeeName,
      bounds,
    };
  } catch {
    return {
      detected: false,
      croppedDataUrl: null,
      decodedText: null,
      upiId: null,
      payeeName: null,
      bounds: null,
    };
  }
}
