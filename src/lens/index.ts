import { installCollector } from './collector';
import { startPicker, type LensPick } from './picker';
import { lensLimits, trimmed, type LensCapture } from './protocol';

export type LensStartOptions = {
  maskSelectors?: string[];
  release?: string;
  screenshot?: boolean;
  onCaptured: (capture: LensCapture) => void;
  onCancel?: () => void;
};

type Host = Window & typeof globalThis & { __entLensScreenshot?: (masks:string[])=>Promise<string|undefined>; __entLens?: { start: (options: LensStartOptions) => void; cancel: () => void;configure:(options:{console:boolean;network:boolean})=>void;teardown:()=>void } };

let collector:ReturnType<typeof installCollector>|null=null;
let active: ReturnType<typeof startPicker> | null = null;
const assetOrigin=new URL((document.currentScript as HTMLScriptElement).src).origin;
let screenshotLoader:Promise<void>|null=null;

async function screenshot(masks:string[]){
  try{
    screenshotLoader??=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=assetOrigin+'/lens-screenshot.js';script.onload=()=>resolve();script.onerror=()=>reject(Error('Screenshot unavailable'));document.head.append(script);setTimeout(()=>reject(Error('Screenshot timeout')),10000);});
    await screenshotLoader;
    // A browser that never settles its render must not hold the report form open: the visitor keeps the selection and loses only the image.
    return await Promise.race([(window as Host).__entLensScreenshot?.(masks),new Promise<undefined>(resolve=>setTimeout(()=>resolve(undefined),20000))]);
  }catch{return undefined;}
}

/** The page's own address, never its query string or fragment. */
function pageAddress() {
  const { origin, pathname } = window.location;
  return trimmed(origin + (pathname || '/'), lensLimits.pages);
}

async function buildCapture(pick: LensPick, options: LensStartOptions): Promise<LensCapture> {
  const snapshot = collector?.snapshot()??{consoleErrors:[],networkFailures:[]};
  const image = options.screenshot===false?undefined:await screenshot(options.maskSelectors??[]);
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
    tag:pick.tag,
  };
}

function start(options: LensStartOptions) {
  if (active||!collector||collector.broken()) {options.onCancel?.();return;}
  try{
  active = startPicker({
    host: window as Host,
    maskSelectors: options.maskSelectors,
    onPick: async pick => {
      active = null;
      try{options.onCaptured(await buildCapture(pick, options));}catch{options.onCancel?.();}
    },
    onCancel: () => {
      active = null;
      options.onCancel?.();
    },
  });
  }catch{active=null;options.onCancel?.();}
}

function cancel() {
  const picker = active;
  active = null;
  picker?.cancel();
}

(window as Host).__entLens = { start, cancel,configure:options=>{collector?.teardown();collector=installCollector(window as Host,options);},teardown:()=>{cancel();collector?.teardown();} };
