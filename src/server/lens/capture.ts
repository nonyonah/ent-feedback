import 'server-only';
import sharp from 'sharp';

export type SelectionBox = { x: number; y: number; width: number; height: number };

/**
 * The element a visitor selected, with enough of the page around it to read.
 * Delivery channels show one image inline, so the element has to be legible on
 * its own; the full page stays available in the app.
 */
export async function selectionCapture(bytes: Uint8Array, input: { box: SelectionBox | null; viewportW: number; viewportH: number }): Promise<Buffer> {
  const original = Buffer.from(bytes);
  const box = input.box;
  if (!box || !(box.width > 0) || !(box.height > 0) || !(input.viewportW > 0) || !(input.viewportH > 0)) return original;
  try {
    const image = sharp(original);
    const { width, height } = await image.metadata();
    if (!width || !height) return original;
    const scaleX = width / input.viewportW;
    const scaleY = height / input.viewportH;
    const padding = Math.max(48, Math.min(240, Math.max(box.width, box.height) * 0.35));
    const left = Math.max(0, Math.round((box.x - padding) * scaleX));
    const top = Math.max(0, Math.round((box.y - padding) * scaleY));
    const right = Math.min(width, Math.round((box.x + box.width + padding) * scaleX));
    const bottom = Math.min(height, Math.round((box.y + box.height + padding) * scaleY));
    const cropWidth = right - left;
    const cropHeight = bottom - top;
    if (cropWidth < 32 || cropHeight < 32) return original;
    if (cropWidth >= width * 0.92 && cropHeight >= height * 0.92) return original;
    return await image.extract({ left, top, width: cropWidth, height: cropHeight }).webp({ quality: 78 }).toBuffer();
  } catch {
    return original;
  }
}
