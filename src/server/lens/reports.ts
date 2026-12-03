import { createHash } from 'node:crypto';
import { z } from 'zod';

export function lensReporterKey(workspaceId: string, actor: {userId?: string | null; guestId?: string | null}) {
  const identity = actor.userId ? 'user:' + actor.userId : actor.guestId ? 'guest:' + actor.guestId : null;
  return identity ? createHash('sha256').update(workspaceId + ':' + identity).digest('hex') : null;
}

export function lensVisitorLabel(token?:string) {
  return token ? createHash('sha256').update(token).digest('hex').slice(-4) : null;
}

/**
 * Every bound here is enforced twice: once by this schema when a widget submits
 * and once by a column check in `lens_reports`, so a stored capture is small
 * even if a caller bypasses the action.
 */
export const lensCaps = {
  pageUrl: 2048,
  pagePath: 512,
  selector: 500,
  elementText: 300,
  release: 64,
  userAgent: 512,
  consoleErrors: 20,
  consoleMessage: 500,
  networkFailures: 20,
  title: 160,
  description: 3000,
} as const;

const pageAddress = z
  .string()
  .trim()
  .min(1)
  .max(lensCaps.pageUrl)
  .refine(value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' || url.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Enter the page the bug happened on.');

export const lensSubmission = z.object({
  boardId: z.uuid().optional(),
  title: z.string().trim().min(4).max(lensCaps.title),
  description: z.string().trim().min(1).max(lensCaps.description),
  pageUrl: pageAddress,
  viewport: z.object({
    width: z.number().int().min(1).max(10_000),
    height: z.number().int().min(1).max(10_000),
  }),
  userAgent: z.string().trim().max(lensCaps.userAgent).optional(),
  selector: z.string().trim().min(1).max(lensCaps.selector).optional(),
  elementText: z.string().trim().max(lensCaps.elementText).optional(),
  elementBox: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().finite().nonnegative(),
      height: z.number().finite().nonnegative(),
    })
    .optional(),
  release: z.string().trim().max(lensCaps.release).optional(),
  consoleErrors: z
    .array(z.string().trim().min(1).max(lensCaps.consoleMessage))
    .max(lensCaps.consoleErrors)
    .default([]),
  networkFailures: z
    .array(
      z.object({
        method: z.string().trim().min(1).max(10),
        path: z.string().trim().min(1).max(lensCaps.pageUrl),
        status: z.number().int().min(0).max(599),
        durationMs: z.number().int().min(0).max(600_000),
      }),
    )
    .max(lensCaps.networkFailures)
    .default([]),
  image: z.uuid().optional(),
  replayId: z.uuid().optional(),
  imageData: z.string().max(2_800_000).refine(value => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value), 'Choose a supported image.').optional(),
  name: z.string().trim().max(80).optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine(value => !value || z.email().safeParse(value).success, 'Enter a valid email address.')
    .optional(),
  consentTechnical: z.boolean().default(true),
}).refine(value=>!(value.image&&value.imageData),'Include only one screenshot.');

export type LensSubmission = z.infer<typeof lensSubmission>;

const identifierSegment =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Ids in a route collapse so every visit to the same screen fingerprints alike. */
export function lensPath(pathname: string) {
  const trimmed = pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
  return trimmed
    .split('/')
    .map(segment => (identifierSegment.test(segment) ? ':id' : segment))
    .join('/');
}

/** The page identity Lens keeps: no query string, no fragment. */
export function lensPage(value: string) {
  const url = new URL(value);
  const pagePath = lensPath(url.pathname || '/');
  const pageUrl = (url.origin + (url.pathname || '/')).slice(0, lensCaps.pageUrl);
  return { pageUrl, pagePath: pagePath.slice(0, lensCaps.pagePath) };
}

const digitsAndHashes = /[0-9a-f]{8,}|\d+/g;
const whitespace = /\s+/g;

function scrubbed(value: string) {
  return value.toLowerCase().replace(digitsAndHashes, '#').replace(whitespace, ' ').trim();
}

export type LensNetworkFailure = LensSubmission['networkFailures'][number];

/** Failed requests keep the route and status, never the query string. */
export function lensNetworkFailures(failures: LensNetworkFailure[]) {
  return failures.map(failure => ({
    method: failure.method.toUpperCase(),
    path: lensPath(new URL(failure.path, 'https://lens.invalid').pathname || '/').slice(0, lensCaps.pagePath),
    status: failure.status,
    durationMs: failure.durationMs,
  }));
}

/**
 * One bug, one identity: the normalized route plus the first console error and
 * the first failed request, with numbers and hashes removed so two visits to the
 * same broken screen group together.
 */
export function lensFingerprint(input: {
  pagePath: string;
  consoleErrors?: string[];
  networkFailures?: { method: string; path: string; status: number }[];
}) {
  const error = scrubbed(input.consoleErrors?.[0] ?? '');
  const failure = input.networkFailures?.[0];
  const request = failure ? `${lensPath(new URL(failure.path,'https://lens.invalid').pathname)} ${failure.status}` : '';
  return createHash('sha256').update([lensPath(new URL(input.pagePath,'https://lens.invalid').pathname), error, request].join('\n')).digest('hex');
}

export function lensExpiry(createdAt: Date, retentionDays: number) {
  const days = Math.min(365, Math.max(1, Math.trunc(retentionDays) || 1));
  return new Date(createdAt.getTime() + days * 86_400_000);
}
