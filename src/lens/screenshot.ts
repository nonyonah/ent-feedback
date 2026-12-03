import { lensLimits } from './protocol';

const HIDDEN = 'data-ent-lens-hidden';
const OWN = '#ent-feedback-widget, #ent-lens-overlay';

function maskedNodes(maskSelectors: string[]) {
  const selectors = ['[data-ent-mask]', '[data-ent-lens-ignore]', OWN, ...maskSelectors].filter(Boolean);
  try {
    return Array.from(document.querySelectorAll(selectors.join(',')));
  } catch {
    return Array.from(document.querySelectorAll(['[data-ent-mask]', OWN].join(',')));
  }
}

/**
 * Mask, capture, restore. Anything masked for privacy is hidden in the copy the
 * screenshot library walks, not just blurred afterwards, and the page is put
 * back exactly as it was even when the capture fails.
 */
export async function captureImage(maskSelectors: string[] = []) {
  const hidden: { node: HTMLElement; visibility: string }[] = [];
  try {
    for (const node of maskedNodes(maskSelectors)) {
      if (!(node instanceof HTMLElement)) continue;
      hidden.push({ node, visibility: node.style.visibility });
      node.setAttribute(HIDDEN, '');
      node.style.visibility = 'hidden';
    }
    const { domToCanvas } = await import('modern-screenshot');
    const canvas = await domToCanvas(document.documentElement, {
      scale: 1,
      backgroundColor: '#ffffff',
      filter: node => !(node instanceof Element && node.hasAttribute(HIDDEN)),
    });
    const width = Math.min(1600, canvas.width || 1600);
    const ratio = width / (canvas.width || width);
    const scaled = document.createElement('canvas');
    scaled.width = Math.round((canvas.width || width) * ratio);
    scaled.height = Math.round((canvas.height || 1) * ratio);
    const context = scaled.getContext('2d');
    if (!context) return undefined;
    context.drawImage(canvas, 0, 0, scaled.width, scaled.height);
    const data = scaled.toDataURL('image/webp', 0.82);
    return data.startsWith('data:image/') && data.length <= lensLimits.image ? data : undefined;
  } catch {
    return undefined;
  } finally {
    for (const { node, visibility } of hidden) {
      node.style.visibility = visibility;
      node.removeAttribute(HIDDEN);
    }
  }
}
