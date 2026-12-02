import { installCollector } from './collector';
import { startPicker, type LensPick } from './picker';
import { captureImage } from './screenshot';
import { lensLimits, trimmed, type LensCapture } from './protocol';

export type LensStartOptions = {
  maskSelectors?: string[];
  release?: string;
  onCaptured: (capture: LensCapture) => void;
  onCancel?: () => void;
};

type Host = Window & typeof globalThis & { __entLens?: { start: (options: LensStartOptions) => void; cancel: () => void } };

const collector = installCollector(window as Host);
let active: ReturnType<typeof startPicker> | null = null;

/** The page's own address, never its query string or fragment. */
function pageAddress() {
  const { origin, pathname } = window.location;
  return trimmed(origin + (pathname || '/'), lensLimits.pages);
}

async function buildCapture(pick: LensPick, options: LensStartOptions): Promise<LensCapture> {
  const snapshot = collector.snapshot();
  const image = await captureImage(options.maskSelectors);
  return {
    pageUrl: pageAddress(),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    userAgent: trimmed(navigator.userAgent, lensLimits.userAgent),
    selector: pick.selector,
    elementText: pick.elementText,
    elementBox: pick.elementBox,
    release: trimmed(options.release ?? '', lensLimits.release),
    consoleErrors: snapshot.consoleErrors,
    networkFailures: snapshot.networkFailures,
    image,
  };
}

function start(options: LensStartOptions) {
  if (active) return;
  active = startPicker({
    host: window as Host,
    maskSelectors: options.maskSelectors,
    onPick: async pick => {
      active = null;
      options.onCaptured(await buildCapture(pick, options));
    },
    onCancel: () => {
      active = null;
      options.onCancel?.();
    },
  });
}

function cancel() {
  const picker = active;
  active = null;
  picker?.cancel();
}

(window as Host).__entLens = { start, cancel };
