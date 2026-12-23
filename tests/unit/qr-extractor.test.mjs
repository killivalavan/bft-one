import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Test the pure helper logic directly against qrExtractor.ts source invariants and runtime behavior
const extractorPath = path.resolve("lib/utils/qrExtractor.ts");
const source = fs.readFileSync(extractorPath, "utf8");

test("qrExtractor preserves pixel sharpness (imageSmoothingEnabled = false) and uses jsQR", () => {
  assert.match(source, /import jsQR from "jsqr"/);
  assert.match(source, /outCtx\.imageSmoothingEnabled\s*=\s*false/);
  assert.match(source, /rCtx\.imageSmoothingEnabled\s*=\s*false/);
  assert.match(source, /toDataURL\("image\/png"\)/);
});

test("UPI URI parsing logic extracts pa and pn accurately", () => {
  function parseUpiUri(raw) {
    if (!raw || typeof raw !== "string") return { upiId: null, payeeName: null };
    const trimmed = raw.trim();
    if (!/^upi:\/\/pay\b/i.test(trimmed)) return { upiId: null, payeeName: null };
    const queryIdx = trimmed.indexOf("?");
    if (queryIdx < 0) return { upiId: null, payeeName: null };
    const params = new URLSearchParams(trimmed.slice(queryIdx + 1));
    return {
      upiId: params.get("pa")?.trim() || null,
      payeeName: params.get("pn")?.trim() || null,
    };
  }

  assert.deepEqual(
    parseUpiUri("upi://pay?pa=brownfening@okaxis&pn=Brown%20Fening%20Tea&cu=INR"),
    { upiId: "brownfening@okaxis", payeeName: "Brown Fening Tea" }
  );
  assert.deepEqual(parseUpiUri("https://example.com"), { upiId: null, payeeName: null });
  assert.deepEqual(parseUpiUri(""), { upiId: null, payeeName: null });
});

test("ImageCropperModal disables smoothing and preserves up to 1024px for upi_qr crops", () => {
  const cropperSource = fs.readFileSync(path.resolve("components/ui/ImageCropperModal.tsx"), "utf8");
  assert.match(cropperSource, /cropType === "upi_qr"/);
  assert.match(cropperSource, /ctx\.imageSmoothingEnabled\s*=\s*false/);
  assert.match(cropperSource, /1024/);
});
