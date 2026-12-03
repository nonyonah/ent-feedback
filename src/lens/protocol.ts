/** The message types Lens shares with the widget on the host page. */
export const LENS_START = 'ent:lens-start';
export const LENS_CAPTURED = 'ent:lens-captured';
export const LENS_CANCELLED = 'ent:lens-cancelled';

export type LensNetworkFailure = { method: string; path: string; status: number; durationMs: number };

export type LensElementBox = { x: number; y: number; width: number; height: number };

export type LensCapture = {
  pageUrl: string;
  viewport: { width: number; height: number };
  userAgent: string;
  selector: string;
  elementText: string;
  elementBox: LensElementBox;
  release: string;
  consoleErrors: string[];
  networkFailures: LensNetworkFailure[];
  image?: string;
  tag?: string;
  replayAvailable?: boolean;
};

/**
 * Host-page caps. The server repeats every one of them, so a tampered page
 * cannot store more than the schema allows.
 */
export const lensLimits = {
  consoleErrors: 20,
  errorLength: 500,
  networkFailures: 20,
  requestLength: 256,
  selector: 500,
  elementText: 300,
  release: 64,
  userAgent: 512,
  image: 2_700_000,
  pages: 2048,
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function trimmed(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

export function ring<T>(items: T[], limit: number) {
  return items.length > limit ? items.slice(items.length - limit) : items;
}

function finite(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validElementBox(value: unknown): value is LensElementBox {
  return isRecord(value) && finite(value.x) && finite(value.y) && finite(value.width) && finite(value.height) && (value.width as number) >= 0 && (value.height as number) >= 0;
}

export function validNetworkFailure(value: unknown): value is LensNetworkFailure {
  return isRecord(value) && typeof value.method === 'string' && typeof value.path === 'string' && finite(value.status) && finite(value.durationMs);
}

/**
 * What the host sends back after a pick. Anything over a cap, of the wrong
 * type, or with a field the widget does not recognise is rejected whole rather
 * than partially trusted.
 */
export function validCapture(value: unknown): value is LensCapture {
  if (!isRecord(value)) return false;
  if(value.replayAvailable!==undefined&&typeof value.replayAvailable!=='boolean')return false;
  if(value.tag!==undefined&&(typeof value.tag!=='string'||!/^[a-z][a-z0-9-]{0,31}$/.test(value.tag)))return false;
  const viewport = value.viewport;
  if (!isRecord(viewport) || !finite(viewport.width) || !finite(viewport.height)) return false;
  if ((viewport.width as number) < 1 || (viewport.width as number) > 10_000) return false;
  if ((viewport.height as number) < 1 || (viewport.height as number) > 10_000) return false;
  if (typeof value.pageUrl !== 'string' || value.pageUrl.length < 1 || value.pageUrl.length > lensLimits.pages) return false;
  if (typeof value.selector !== 'string' || value.selector.length > lensLimits.selector) return false;
  if (typeof value.elementText !== 'string' || value.elementText.length > lensLimits.elementText) return false;
  if (typeof value.release !== 'string' || value.release.length > lensLimits.release) return false;
  if (typeof value.userAgent !== 'string' || value.userAgent.length > lensLimits.userAgent) return false;
  if (!validElementBox(value.elementBox)) return false;
  if (!Array.isArray(value.consoleErrors) || value.consoleErrors.length > lensLimits.consoleErrors) return false;
  if (!value.consoleErrors.every(item => typeof item === 'string' && item.length <= lensLimits.errorLength)) return false;
  if (!Array.isArray(value.networkFailures) || value.networkFailures.length > lensLimits.networkFailures) return false;
  if (!value.networkFailures.every(item => validNetworkFailure(item) && item.path.length <= lensLimits.requestLength)) return false;
  if (value.image !== undefined && (typeof value.image !== 'string' || !value.image.startsWith('data:image/') || value.image.length > lensLimits.image)) return false;
  return true;
}

/** The host asks for a pick only when the widget tells it Lens is available. */
export function isLensStart(value: unknown) {
  return isRecord(value) && value.type === LENS_START;
}
