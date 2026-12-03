import { lensLimits, trimmed, type LensElementBox } from './protocol';

export type LensPick = {
  tag:string;
  selector: string;
  elementText: string;
  elementBox: LensElementBox;
};

type Host = Window & typeof globalThis;

/** Inputs are never read: the visitor's typing is not Lens business. */
const INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const OWN_IDS = ['ent-feedback-widget', 'ent-lens-overlay'];

/** The widget's own nodes and anything the workspace masked are out of reach. */
export function isSkippable(element: Element, maskSelectors: string[] = []) {
  for (const id of OWN_IDS) if (element.closest('#' + id)) return true;
  if (element.closest('[data-ent-mask], [data-ent-lens-ignore]')) return true;
  for (const selector of maskSelectors) {
    try {
      if (element.closest(selector)) return true;
    } catch {}
  }
  return false;
}

/** A short, stable path: the id when it is unique, otherwise tag and position. */
export function lensSelector(element: Element) {
  if (element.id && !OWN_IDS.includes(element.id)) return trimmed('#' + CSS.escape(element.id),lensLimits.selector);
  const parts: string[] = [];
  let node: Element | null = element;
  for (let depth = 0; node && depth < 4; depth++) {
    const tag = node.tagName.toLowerCase();
    const parent: Element | null = node.parentElement;
    if (!parent) {
      parts.unshift(tag);
      break;
    }
    const siblings = Array.from(parent.children).filter(child => child.tagName === node!.tagName);
    parts.unshift(siblings.length > 1 ? tag + ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')' : tag);
    if (parent === document.body) break;
    node = parent;
  }
  return trimmed(parts.join(' > '), lensLimits.selector);
}

/** Visible text only, never the value of a field, and never anything masked inside the element. */
export function lensText(element: Element, maskSelectors: string[] = []) {
  if (INPUT_TAGS.has(element.tagName)) return '';
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('script, style, textarea, option')) continue;
    if (isSkippable(parent, maskSelectors)) continue;
    if (node.nodeValue) parts.push(node.nodeValue);
  }
  return trimmed(parts.join(' '), lensLimits.elementText).replace(/\s+/g, ' ');
}

export function lensBox(element: Element): LensElementBox {
  const rect = element.getBoundingClientRect();
  return { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
}

const OVERLAY_CSS = ':host{all:initial}div{position:fixed;inset:0;pointer-events:none;z-index:2147483001;font:500 12px/16px system-ui,sans-serif}i{position:absolute;border:2px solid #6366f1;border-radius:4px;background:rgba(99,102,241,.12);box-shadow:0 0 0 1px rgba(0,0,0,.06)}b{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:8px 14px;border-radius:999px;background:#18181b;color:#fff;font:500 12px/16px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.24)}';

/**
 * The picker sits above the page in a shadow root so the host's styles cannot
 * touch it and its styles cannot touch the host. Escape, or a second click on
 * the hint, cancels without capturing.
 */
export function startPicker(options: { host: Host; maskSelectors?: string[]; onPick: (pick: LensPick) => void; onCancel: () => void }) {
  const { host } = options;
  const maskSelectors = options.maskSelectors ?? [];
  for(const selector of maskSelectors)host.document.querySelector(selector);
  const container = host.document.createElement('div');
  container.id = 'ent-lens-overlay';
  const shadow = container.attachShadow({ mode: 'closed' });
  const style = host.document.createElement('style');
  style.textContent = OVERLAY_CSS;
  const layer = host.document.createElement('div');
  const outline = host.document.createElement('i');
  const hint = host.document.createElement('b');
  hint.textContent = 'Click the broken part · Esc to cancel';
  layer.append(outline, hint);
  shadow.append(style, layer);
  host.document.body.append(container);
  let finished = false;
  const move = (event: PointerEvent) => {
    try{
    const element = host.document.elementFromPoint(event.clientX, event.clientY);
    if (!element || isSkippable(element, maskSelectors)) {
      outline.style.display = 'none';
      return;
    }
    const rect = element.getBoundingClientRect();
    outline.style.display = 'block';
    outline.style.left = rect.left + 'px';
    outline.style.top = rect.top + 'px';
    outline.style.width = rect.width + 'px';
    outline.style.height = rect.height + 'px';
    }catch{if(!stop())options.onCancel();}
  };
  const stop = () => {
    if (finished) return true;
    finished = true;
    host.document.removeEventListener('pointermove', move, true);
    host.document.removeEventListener('click', click, true);
    host.document.removeEventListener('keydown', key, true);
    container.remove();
    return false;
  };
  const click = (event: MouseEvent) => {
    if (stop()) return;
    event.preventDefault();
    event.stopPropagation();
    try{
    const element = (event.target instanceof Element ? event.target : null)
      ?? host.document.elementFromPoint(event.clientX, event.clientY);
    if (!(element instanceof Element) || isSkippable(element, maskSelectors)) {
      options.onCancel();
      return;
    }
    options.onPick({ tag:element.tagName.toLowerCase(),selector: lensSelector(element), elementText: lensText(element, maskSelectors), elementBox: lensBox(element) });
    }catch{options.onCancel();}
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (stop()) return;
    event.preventDefault();
    event.stopPropagation();
    options.onCancel();
  };
  host.document.addEventListener('pointermove', move, true);
  host.document.addEventListener('click', click, true);
  host.document.addEventListener('keydown', key, true);
  return {
    cancel: () => {
      if (stop()) return;
      options.onCancel();
    },
  };
}
