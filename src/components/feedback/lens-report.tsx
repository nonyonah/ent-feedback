"use client";

import * as React from "react";
import { createLensReportAction, loadLensCaptureConfigAction } from "@/server/actions/lens";
import { useProject } from "@/components/feedback/project-provider";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Input } from "@/components/ui/input";
import { CameraIcon, CheckIcon, XIcon } from "@/components/icons";
import { validCapture, type LensCapture } from "@/lens/protocol";
import { visitorToken } from "@/lib/visitor-token";
import {compressReplay,requestHostReplay} from '@/lens/replay-client';
import {maskingProfile,recorderVersion} from '@/lens/replay-privacy';

function hostOrigin() {
  try {
    return document.referrer ? new URL(document.referrer).origin : "";
  } catch {
    return "";
  }
}

function postToHost(message: object) {
  const origin = hostOrigin();
  if (!origin || window.parent === window) return;
  window.parent.postMessage(message, origin);
}

function titleFrom(description: string) {
  const line = description.trim().split(/[\n.!?]/)[0]?.trim() ?? "";
  return line.slice(0, 120) || "Visual bug report";
}

/**
 * The Lens report, inside the widget iframe. The host page owns the picker and
 * the capture; this form only asks for it, shows what came back, and sends the
 * description with as much technical detail as the visitor agreed to share.
 */
export function LensReport({ onDone }: { onDone: () => void }) {
  const { project, activeBoard, publicUser, widgetSettings } = useProject();
  const collectName = widgetSettings?.details !== "none" && Boolean(widgetSettings?.name);
  const [phase, setPhase] = React.useState<"idle" | "picking" | "captured" | "sending" | "done">("idle");
  const [capture, setCapture] = React.useState<LensCapture | null>(null);
  const [description, setDescription] = React.useState("");
  const [email, setEmail] = React.useState(publicUser?.email ?? "");
  const [name,setName]=React.useState("");
  const [replayEnabled,setReplayEnabled]=React.useState(false);
  const [includeReplay,setIncludeReplay]=React.useState(false);
  const [replayReason,setReplayReason]=React.useState('');
  const pendingReplay=React.useRef<string|undefined>(undefined);
  const [consent, setConsent] = React.useState(true);
  const [error, setError] = React.useState("");
  const [captureConfig, setCaptureConfig] = React.useState<"loading" | "ready" | "off">("loading");
  const [masks, setMasks] = React.useState<string[]>([]);

  React.useEffect(() => {
    let active = true;
    void loadLensCaptureConfigAction(project.id).then(result => {
      if (!active) return;
      if (result.ok && result.data.enabled) { setMasks(result.data.maskSelectors);setReplayEnabled(result.data.replayEnabled);setIncludeReplay(result.data.replayDefaultChecked); setCaptureConfig("ready"); }
      else setCaptureConfig("off");
    }).catch(() => { if (active) setCaptureConfig("off"); });
    return () => { active = false; };
  }, [project.id]);

  React.useEffect(() => {
    const origin = hostOrigin();
    const handler = (event: MessageEvent) => {
      if (!origin || event.origin !== origin || event.source !== window.parent || !event.data) return;
      if (event.data.type === "ent:lens-cancelled") {
        setPhase(current => (current === "picking" ? "idle" : current));
        if(event.data.reason==='unavailable')setError('Capture could not start. Reload the page and try again.');
      }
      if (event.data.type === "ent:lens-captured" && validCapture(event.data)) {
        const payload = event.data as LensCapture & { type: string };
        setCapture({ ...payload });
        pendingReplay.current=undefined;
        setPhase("captured");
      }
      if(event.data.type==='ent:lens-replay-status'&&event.data.available===false){setCapture(current=>current?{...current,replayAvailable:false}:null);setIncludeReplay(false);setReplayReason(event.data.reason==='buffer-limit'?'The page exceeded the replay buffer limit.':event.data.reason==='mutation-limit'?'The page was changing too quickly.':event.data.reason==='dom-limit'?'The page is too large to record safely.':'Replay is unavailable for this report.');}
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  React.useEffect(() => {
    if (phase !== "picking") return;
    // A host that never answers would leave the form locked on "Click the broken part".
    const timer = setTimeout(() => {
      setPhase("idle");
      setError("The capture didn't finish. Try again, or send the report without a screenshot.");
    }, 24000);
    return () => clearTimeout(timer);
  }, [phase]);

  function start() {
    if (captureConfig !== "ready") {
      setError("Visual bug reports are not available right now.");
      return;
    }
    setError("");
    setPhase("picking");
    postToHost({ type: "ent:lens-start", maskSelectors: masks });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (phase === "sending" || phase === "picking" || !capture) return;
    if (description.trim().length < 4) {
      setError("Describe what went wrong in a few words.");
      return;
    }
    if (!activeBoard) {
      setError("Choose a board in this workspace first.");
      return;
    }
    setPhase("sending");
    setError("");
    try{
    if(includeReplay&&replayEnabled&&capture.replayAvailable&&!pendingReplay.current){
      const events=await requestHostReplay(hostOrigin(),window.parent);
      const file=await compressReplay(events);
      const form=new FormData();form.set('workspaceId',project.id);form.set('boardId',activeBoard.id);form.set('guestToken',visitorToken(project.id));form.set('recorderVersion',recorderVersion);form.set('maskingProfile',maskingProfile);form.set('file',file,'replay.json.gz');
      const response=await fetch('/api/lens/replay',{method:'POST',body:form});
      const uploaded=await response.json() as {ok:boolean;data?:{id:string};error?:{message:string}};
      if(!response.ok||!uploaded.ok||!uploaded.data?.id)throw Error(uploaded.error?.message??'Replay upload failed. Submit without replay or try again.');
      pendingReplay.current=uploaded.data.id;
    }
    const result = await createLensReportAction(project.id, {
      boardId: activeBoard.id,
      title: titleFrom(description).length>=4?titleFrom(description):"Visual bug report",
      description: description.trim(),
      pageUrl: capture.pageUrl,
      viewport: capture.viewport,
      userAgent: capture.userAgent,
      selector: capture.selector,
      elementText: capture.elementText,
      elementBox: capture.elementBox,
      release: capture.release,
      consoleErrors: consent ? capture.consoleErrors : [],
      networkFailures: consent ? capture.networkFailures : [],
      email: email.trim() || undefined,
      name:collectName ? name.trim() || undefined : undefined,
      replayId:includeReplay&&capture.replayAvailable?pendingReplay.current:undefined,
      imageData: capture.image,
      consentTechnical: consent,
    }, visitorToken(project.id));
    if (!result.ok) {
      setPhase("captured");
      setError(result.error.message);
      return;
    }
    setPhase("done");
    }catch(error){setPhase("captured");setError(error instanceof Error?error.message:"Your report could not be sent. Please try again.");}
  }

  if (phase === "done") {
    return (
      <section aria-label="Bug report sent" className="flex min-h-0 flex-1 flex-col items-start justify-center gap-3 px-6 pb-8">
        <span className="flex size-10 items-center justify-center rounded-full bg-control-quiet"><CheckIcon className="size-5" /></span>
        <h2 className="text-xl font-semibold tracking-[-0.4px]">Bug report sent</h2>
        <p className="text-[13px] leading-5 text-muted-foreground">Your report has been shared with the team.</p>
        <Button size="sm" variant="outline" onClick={onDone}>Back to feedback</Button>
      </section>
    );
  }

  return (
    <form onSubmit={submit} aria-label="Report a visual bug" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4 pt-4">
      <div className="px-1.5">
        <h2 className="text-[22px] font-semibold leading-7 tracking-[-0.5px]">Report a bug</h2>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">Capture the broken part, describe what happened, then send your report.</p>
      </div>
      {capture ? (
        <div className="flex items-start gap-3 rounded-[14px] border border-border bg-card p-2">
          <div className="relative size-24 shrink-0 overflow-hidden rounded-[10px] border border-border bg-control-quiet">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {capture.image ? <img src={capture.image} alt="Captured page" className="block size-full object-contain" /> : <div className="flex h-24 items-center justify-center text-center text-xs text-muted-foreground">No screenshot</div>}
            {capture.image&&<button type="button" disabled={phase==='sending'} onClick={() => setCapture(current=>current?{...current,image:undefined}:null)} aria-label="Remove screenshot" className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm">
              <XIcon className="size-3.5" />
            </button>}
          </div>
          <div className="min-w-0 flex-1 py-1"><dl className="grid min-w-0 gap-1 text-[11px] leading-4 text-muted-foreground">
            <div className="flex min-w-0 gap-1.5"><dt className="shrink-0">Page</dt><dd className="min-w-0 flex-1 truncate">{capture.pageUrl}</dd></div>
            <div className="flex min-w-0 gap-1.5"><dt className="shrink-0">Element</dt><dd className="min-w-0 flex-1 truncate">{capture.selector}</dd></div>
            <div className="flex min-w-0 gap-1.5"><dt className="shrink-0">Console</dt><dd className="min-w-0 flex-1">{capture.consoleErrors.length} · {capture.networkFailures.length} failed requests</dd></div>
          </dl>
          <Button type="button" variant="ghost" size="sm" onClick={start} disabled={phase==='sending'||phase==='picking'} className="-ml-2 mt-1 h-7 px-2 text-xs">{phase==='picking'?'Click the broken part…':'Capture again'}</Button></div>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={start} disabled={phase === "picking"||captureConfig!=="ready"}>
          <CameraIcon className="size-4" />
          {phase === "picking" ? "Click the broken part…" : "Capture the page"}
        </Button>
      )}
      {captureConfig==='off'&&<p role="status" className="text-[13px] leading-5 text-muted-foreground">Capture is unavailable. Check that Lens is enabled for this workspace, then reopen the widget.</p>}
      <Field>
        <FieldLabel htmlFor="lens-description">What went wrong?</FieldLabel>
        <textarea id="lens-description" disabled={phase==='sending'} required minLength={4} maxLength={3000} value={description} onChange={event => setDescription(event.target.value)} rows={3} className="w-full resize-none rounded-[10px] border border-border bg-background px-3 py-2 text-[13px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="The pay button does nothing on the checkout page." />
      </Field>
      {collectName && <Field>
        <FieldLabel htmlFor="lens-name">Name (optional)</FieldLabel>
        <Input id="lens-name" disabled={phase==='sending'} value={name} maxLength={80} autoComplete="name" onChange={event=>setName(event.target.value)} />
        <p className="text-xs text-muted-foreground">Your name will be public on the feedback post.</p>
      </Field>}
      <Field>
        <FieldLabel htmlFor="lens-email">Email (optional)</FieldLabel>
        <Input id="lens-email" disabled={phase==='sending'} type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@company.com" />
      </Field>
      <label className="flex items-start gap-2.5 text-[12px] leading-4 text-muted-foreground">
        <input type="checkbox" disabled={phase==='sending'} checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-0.5 size-3.5 accent-foreground" />
        <span>Include technical details: browser, console errors and failed requests.</span>
      </label>
      {replayEnabled&&<label className="flex items-start gap-2.5 text-[12px] leading-4 text-muted-foreground">
        <input type="checkbox" checked={includeReplay&&Boolean(capture?.replayAvailable)} disabled={!capture?.replayAvailable||phase==='sending'} onChange={event=>setIncludeReplay(event.target.checked)} className="mt-0.5 size-3.5 accent-foreground" />
        <span>Include a replay of the last 30 seconds? Text is hidden.{capture&&!capture.replayAvailable&&(' '+(replayReason||'Replay is unavailable for this report.'))}</span>
      </label>}
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-border/60 bg-background px-4 py-3">
        <Button type="submit" size="sm" disabled={!capture || phase === "sending" || phase==='picking' || description.trim().length<4}>
          {phase === "sending" ? "Sending…" : "Send report"}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={phase==='sending'} onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
