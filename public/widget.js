(() => {
  "use strict";
  const script = document.currentScript;
  if (!script || document.getElementById("ent-feedback-widget")) return;
  const origin = new URL(script.src).origin;
  const project = script.dataset.project || "ent";
  const surface = script.dataset.surface === "board" ? "board" : "widget";
  const lensEnabled = script.dataset.lens === "on";
  const lensRelease = (script.dataset.release || "").slice(0, 64);
  const visitorKey = "ent-analytics-visitor:" + project;
  function randomVisitorId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID().replace(/-/g, "");
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }
  let visitorId = "";
  let frameLoaded = false;
  let analyticsConsent = false;
  let reportedLoad = false;
  function privacyBlocked() { return navigator.doNotTrack === "1" || navigator.globalPrivacyControl === true; }
  function publicEvent(type, board) {
    if (!analyticsConsent || privacyBlocked() || !visitorId) return;
    const boardKey = typeof board === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(board) && board.length <= 40 ? board : script.dataset.board || "product";
    const payload = JSON.stringify({projectKey:project,boardKey,visitorId,type,surface,consent:true});
    if (navigator.sendBeacon) {
      if (navigator.sendBeacon(origin + "/api/public/events", new Blob([payload], {type:"text/plain"}))) return;
    }
    void fetch(origin + "/api/public/events", {method:"POST",body:payload,headers:{"Content-Type":"text/plain"},mode:"no-cors",keepalive:true,credentials:"omit"}).catch(() => {});
  }
  function setAnalyticsConsent(granted) {
    analyticsConsent = granted === true && !privacyBlocked();
    if (analyticsConsent) {
      try {
        visitorId = localStorage.getItem(visitorKey) || "";
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitorId)) { visitorId = randomVisitorId(); localStorage.setItem(visitorKey, visitorId); }
      } catch { try { visitorId = randomVisitorId(); } catch { visitorId = ""; analyticsConsent = false; } }
      if (visitorId && frameLoaded && !reportedLoad) { reportedLoad = true; publicEvent("widget_loaded"); }
    } else {
      visitorId = ""; reportedLoad = false;
      try { localStorage.removeItem(visitorKey); } catch {}
    }
    if (frame.contentWindow) frame.contentWindow.postMessage({type:"ent:visibility",open,visitorId,analyticsConsent,lens:lensEnabled},origin);
  }
  const root = document.createElement("div");
  root.id = "ent-feedback-widget";
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Submit feedback");
  button.setAttribute("aria-expanded", "false");
  button.style.cssText = "position:fixed;right:16px;bottom:20px;height:40px;padding:0 16px;border:0;outline:0;border-radius:9999px;background:#fff;color:#171717;font:500 13px/20px var(--font-sans, system-ui),sans-serif;cursor:pointer;box-shadow:0 4px 20px #00000014;z-index:2147483000;display:flex;align-items:center;justify-content:center;appearance:none;white-space:nowrap";
  button.textContent = "Submit feedback";
  function applyTheme(theme) {
    const dark = theme === "dark";
    button.style.background = dark ? "#242424" : "#ffffff";
    button.style.color = dark ? "#f5f5f5" : "#171717";
    if (document.getElementById("ent-feedback-panel")) document.getElementById("ent-feedback-panel").style.background = dark ? "#242424" : "#ffffff";
  }
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const themeMode = ["light", "dark"].includes(script.dataset.theme) ? script.dataset.theme : "system";
  const hostTheme = () => {
    const html = document.documentElement;
    const value = html.dataset.theme || html.dataset.colorScheme;
    if (value === "light" || value === "dark") return value;
    if (html.classList.contains("dark")) return "dark";
    if (html.classList.contains("light")) return "light";
    return media.matches ? "dark" : "light";
  };
  const followSystem = () => { applyTheme(themeMode === "system" ? hostTheme() : themeMode); };
  followSystem();
  media.addEventListener("change", followSystem);
  const themeObserver = new MutationObserver(followSystem);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "data-color-scheme"] });
  window.addEventListener("pageshow", followSystem);
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) button.style.outline = "2px solid " + button.style.color; });
  button.addEventListener("blur", () => { button.style.outline = "0"; });
  const frame = document.createElement("iframe");
  frame.id = "ent-feedback-panel";
  frame.title = "Feedback board";
  frame.src = origin + "/embed?project=" + encodeURIComponent(project) + "&board=" + encodeURIComponent(script.dataset.board || "product");
  frame.addEventListener("load", () => {
    frameLoaded = true;
    if (analyticsConsent && visitorId && !reportedLoad) { reportedLoad = true; publicEvent("widget_loaded"); }
  });
  frame.style.cssText = "display:none;position:fixed;right:16px;bottom:80px;width:min(384px,calc(100vw - 32px));height:min(693px,calc(100vh - 112px));height:min(693px,calc(100dvh - 112px));border:0;outline:0;border-radius:20px;background:white;box-shadow:0 12px 32px #0002;z-index:2147483000";
  button.setAttribute("aria-controls", frame.id);
  frame.style.transformOrigin = "bottom right";
  let open = false;
  let activeAnimation = null;
  function positionLauncher() {
    let bottom = 20;
    if (!open && window.innerWidth <= 640) {
      for (const composer of document.querySelectorAll('[data-slot="composer"]')) {
        const rect = composer.getBoundingClientRect();
        if (rect.width > 0 && rect.top < window.innerHeight && rect.bottom > 0) {
          bottom = Math.max(bottom, window.innerHeight - rect.top + 12);
        }
      }
    }
    button.style.bottom = bottom + 'px';
  }
  let positionFrame = 0;
  function schedulePosition() {
    if (positionFrame) return;
    positionFrame = requestAnimationFrame(() => { positionFrame = 0; positionLauncher(); });
  }
  new MutationObserver(schedulePosition).observe(document.body, {childList:true,subtree:true});
  window.addEventListener('resize', schedulePosition);
  window.addEventListener('scroll', schedulePosition, true);
  window.visualViewport?.addEventListener('resize', schedulePosition);
  function setOpen(value, instant = false, restoreFocus = true) {
    const visible = frame.style.display !== "none";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const closed = { opacity: "0", transform: reduced ? "none" : "translateY(8px) scale(.97)" };
    const computed = window.getComputedStyle(frame);
    const from = visible ? { opacity: computed.opacity, transform: computed.transform } : closed;
    if (activeAnimation) { activeAnimation.cancel(); activeAnimation = null; }
    open = value;
    positionLauncher();
    if (frame.contentWindow) frame.contentWindow.postMessage({type:"ent:visibility",open:open,lens:lensEnabled},new URL(frame.src).origin);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Close feedback" : "Submit feedback");
    button.textContent = open ? "Close feedback" : "Submit feedback";
    if (open) { frame.style.display = "block"; frame.focus(); } else if (restoreFocus) button.focus();
    const to = open ? { opacity: "1", transform: "none" } : closed;
    if (instant || typeof frame.animate !== "function") {
      Object.assign(frame.style, to);
      if (!open) frame.style.display = "none";
      return;
    }
    const animation = frame.animate([from, to], {
      duration: reduced || !open ? 125 : 250,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      fill: "both"
    });
    activeAnimation = animation;
    animation.onfinish = () => {
      if (activeAnimation !== animation) return;
      Object.assign(frame.style, to);
      if (!open) frame.style.display = "none";
      animation.cancel();
      activeAnimation = null;
    };
  }
  // Lens: the host page picks the broken element and captures it; the iframe
  // only ever receives the result.
  let lensState = "idle";
  let lensConfig = null;
  let frozenReplay = null;
  function loadReplay() {
    if(!lensConfig?.replay||typeof CompressionStream==='undefined'||document.querySelector('script[data-ent-lens-replay]'))return;
    try{const tag=document.createElement('script');tag.src=origin+'/lens-replay.js';tag.setAttribute('data-ent-lens-replay','');tag.onload=()=>{const start=()=>{try{window.__entLensReplay?.start(lensConfig.mask_selectors);}catch{}};if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(start);else setTimeout(start,200);};document.head.append(tag);}catch{}
  }
  window.addEventListener('ent:lens-replay-unavailable',event=>{frozenReplay=null;postToFrame({type:'ent:lens-replay-status',available:false,reason:event.detail?.reason});});
  function postToFrame(message) { if (frame.contentWindow) frame.contentWindow.postMessage(message, origin); }
  function stopLens(reason) { lensState = "idle"; setOpen(true, true); postToFrame({type:"ent:lens-cancelled",reason:reason}); }
  function loadLens() {
    if (window.__entLens || document.querySelector("script[data-ent-lens]")) return;
    const tag = document.createElement("script");
    tag.src = origin + "/lens.js";
    tag.async = true;
    tag.setAttribute("data-ent-lens", "");
    tag.onload = () => { try { window.__entLens?.configure({console:lensConfig.console,network:lensConfig.network}); } catch {} };
    document.head.append(tag);
  }
  function startLens(request) {
    if (!lensEnabled || !lensConfig?.lens) return stopLens("unavailable");
    if (lensState === "picking") return;
    lensState = "picking";
    try{frozenReplay=lensConfig.replay?window.__entLensReplay?.snapshot()??null:null;}catch{frozenReplay=null;}
    setOpen(false, true, false);
    loadLens();
    let attempts = 0;
    (function begin() {
      const api = window.__entLens;
      if (!api) { if (attempts++ < 50) { setTimeout(begin, 60); return; } return stopLens("unavailable"); }
      const masks = lensConfig.mask_selectors;
      try { api.start({
        screenshot: lensConfig.screenshot,
        release: typeof request?.release === "string" ? request.release.slice(0, 64) : lensRelease,
        maskSelectors: masks,
        onCaptured: capture => { lensState = "idle"; setOpen(true, true); postToFrame(Object.assign({type:"ent:lens-captured",replayAvailable:Boolean(frozenReplay)}, capture)); },
        onCancel: () => stopLens()
      }); } catch { stopLens("unavailable"); }
    })();
  }
  button.addEventListener("click", event => {if(!open)publicEvent("widget_opened");setOpen(!open, event.detail === 0);});
  button.addEventListener("keydown", event => { if (event.key === "Escape") setOpen(false, true); });
  window.addEventListener("message", event => {
    if (event.source !== frame.contentWindow || event.origin !== origin || !event.data) return;
    if (event.data.type === "ent:ready") frame.contentWindow.postMessage({type:"ent:visibility",open:open,visitorId:visitorId,analyticsConsent:analyticsConsent,lens:lensEnabled},new URL(frame.src).origin);
    if (event.data.type === "ent:analytics-event" && ["roadmap_viewed","feedback_submitted","vote_cast","comment_submitted","chat_started","chat_escalated"].includes(event.data.event)) publicEvent(event.data.event,event.data.board);
    if (event.data.type === "ent:close") setOpen(false, event.data.inputModality === "keyboard");
    if (event.data.type === "ent:lens-start") startLens(event.data);
    if (event.data.type === 'ent:lens-replay-request' && typeof event.data.requestId==='string' && /^[0-9a-f-]{36}$/i.test(event.data.requestId))postToFrame(Object.assign({type:'ent:lens-replay-data',requestId:event.data.requestId},frozenReplay??{}));
    if (event.data.type === "ent:appearance" && /^#[0-9a-f]{6}$/i.test(event.data.accent)) {
      followSystem();
      frame.style.background = button.style.background;
    }
  });
  window.addEventListener("keydown", event => { if (event.key === "Escape" && open) setOpen(false, true); });
  // SPA hosts can hide the launcher on auth/embed routes without creating a second widget.
  window.addEventListener("ent:host-visibility", event => {
    if (!event.detail || typeof event.detail.visible !== "boolean") return;
    if (!event.detail.visible) setOpen(false, true, false);
    root.hidden = !event.detail.visible;
  });
  window.addEventListener("ent:analytics-consent", event => { if (typeof event.detail?.granted === "boolean") setAnalyticsConsent(event.detail.granted); });
  setAnalyticsConsent(script.dataset.analyticsConsent === "granted");
  root.append(frame, button);
  document.body.append(root);
  if (lensEnabled) {
    try {
    fetch(origin + "/api/public/lens-config?project=" + encodeURIComponent(project), {signal:AbortSignal.timeout(8000)})
      .then(response => response.ok ? response.json() : null)
      .then(config => { if (!config?.lens || ["lens","screenshot","console","network","replay"].some(key=>typeof config[key]!=="boolean") || !Array.isArray(config.mask_selectors) || !config.mask_selectors.every(item=>typeof item==="string"&&item.length<=200) || config.mask_selectors.length>50) return;
        lensConfig=config;loadLens();
        if(config.replay){if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(loadReplay);else setTimeout(loadReplay,200);}
      }).catch(()=>{});
    } catch {}
  }
  followSystem();
})();
