import { lensLimits, ring, trimmed, type LensNetworkFailure } from './protocol';

export type CollectorSnapshot = { consoleErrors: string[]; networkFailures: LensNetworkFailure[] };

export type Collector = {
  snapshot: () => CollectorSnapshot;
  teardown: () => void;
  broken: () => boolean;
  failures: () => number;
};

type Host = Window & typeof globalThis;

/**
 * Every capture is taken from memory and nothing leaves the page until the
 * visitor submits. A host page that breaks on console or fetch wrapping gets
 * Lens switched off rather than a broken site: after three internal errors the
 * wrappers restore themselves and the snapshot stops growing.
 */
export function installCollector(target: Host) {
  const consoleErrors: string[] = [];
  const networkFailures: LensNetworkFailure[] = [];
  let internalErrors = 0;
  let installed = true;
  const patches: (() => void)[] = [];
  const guard = (run: () => void) => {
    try {
      run();
    } catch {
      internalErrors += 1;
      if (internalErrors >= 3) teardown();
    }
  };
  const note = (message: unknown) => {
    const text = typeof message === 'string' ? message : message instanceof Error ? message.message : String(message ?? '');
    const value = trimmed(text, lensLimits.errorLength);
    if (value) consoleErrors.push(value);
    if (consoleErrors.length > lensLimits.consoleErrors) consoleErrors.splice(0, consoleErrors.length - lensLimits.consoleErrors);
  };
  const failure = (method: unknown, url: unknown, status: unknown, durationMs: unknown) => {
    if (typeof url !== 'string' || !url) return;
    let path = url;
    try {
      path = new URL(url, target.location.href).pathname || '/';
    } catch {}
    networkFailures.push({
      method: String(method ?? 'GET').toUpperCase().slice(0, 10) || 'GET',
      path: trimmed(path, lensLimits.requestLength),
      status: Number.isFinite(Number(status)) ? Math.trunc(Number(status)) : 0,
      durationMs: Number.isFinite(Number(durationMs)) ? Math.max(0, Math.trunc(Number(durationMs))) : 0,
    });
    if (networkFailures.length > lensLimits.networkFailures) networkFailures.splice(0, networkFailures.length - lensLimits.networkFailures);
  };
  const originalConsoleError = target.console.error;
  guard(() => {
    target.console.error = (...args: unknown[]) => {
      guard(() => note(args[0]));
      return originalConsoleError.apply(target.console, args);
    };
    patches.push(() => {
      target.console.error = originalConsoleError;
    });
  });
  const onError = (event: ErrorEvent) => guard(() => note(event.message));
  const onRejection = (event: PromiseRejectionEvent) => guard(() => note(event.reason instanceof Error ? event.reason.message : event.reason));
  guard(() => {
    target.addEventListener('error', onError as EventListener);
    target.addEventListener('unhandledrejection', onRejection as EventListener);
    patches.push(() => {
      target.removeEventListener('error', onError as EventListener);
      target.removeEventListener('unhandledrejection', onRejection as EventListener);
    });
  });
  const originalFetch = target.fetch;
  if (typeof originalFetch === 'function') {
    guard(() => {
      const wrapped = async (input: RequestInfo | URL, init?: RequestInit) => {
        const started = Date.now();
        const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET');
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        try {
          const response = await originalFetch.call(target, input as RequestInfo, init);
          if (!response.ok) failure(method, url, response.status, Date.now() - started);
          return response;
        } catch (error) {
          failure(method, url, 0, Date.now() - started);
          throw error;
        }
      };
      target.fetch = wrapped as typeof target.fetch;
      patches.push(() => {
        target.fetch = originalFetch;
      });
    });
  }
  const request = target.XMLHttpRequest?.prototype;
  if (request && typeof request.open === 'function' && typeof request.send === 'function') {
    guard(() => {
      const originalOpen = request.open;
      const originalSend = request.send;
      request.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
        (this as XMLHttpRequest & { __lens?: { method: string; url: string } }).__lens = { method, url: String(url) };
        return originalOpen.apply(this, [method, url, ...rest] as never);
      } as typeof request.open;
      request.send = function (this: XMLHttpRequest, ...args: unknown[]) {
        const started = Date.now();
        const seen = (this as XMLHttpRequest & { __lens?: { method: string; url: string } }).__lens;
        this.addEventListener('loadend', () => {
          guard(() => {
            if (seen && (!this.status || this.status >= 400)) failure(seen.method, seen.url, this.status, Date.now() - started);
          });
        });
        return originalSend.apply(this, args as never);
      } as typeof request.send;
      patches.push(() => {
        request.open = originalOpen;
        request.send = originalSend;
      });
    });
  }
  function teardown() {
    if (!installed) return;
    installed = false;
    for (const restore of patches.splice(0)) {
      try {
        restore();
      } catch {}
    }
  }
  return {
    snapshot: () => ({ consoleErrors: ring([...consoleErrors], lensLimits.consoleErrors), networkFailures: ring([...networkFailures], lensLimits.networkFailures) }),
    teardown,
    broken: () => !installed,
    failures: () => internalErrors,
  } satisfies Collector;
}
