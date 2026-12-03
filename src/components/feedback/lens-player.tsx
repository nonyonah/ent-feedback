"use client";

import * as React from "react";
import type { Replayer } from "@rrweb/replay";
import { scrubReplay, replayCompressedLimit, replayRawLimit } from "@/lens/replay-privacy";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "@/components/ui/select";

export default function LensPlayer({ workspaceId, replayId, cursor }: { workspaceId: string; replayId: string; cursor: { label: string; email: string | null; color: string } }) {
  const panel = React.useRef<HTMLElement>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const viewport = React.useRef<HTMLDivElement>(null);
  const pointer = React.useRef<HTMLDivElement>(null);
  const label = React.useRef<HTMLSpanElement>(null);
  const updateCursor = React.useRef<() => void>(() => {});
  const player = React.useRef<Replayer | null>(null);
  const [status, setStatus] = React.useState("Load private replay");
  const [loaded, setLoaded] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [time, setTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [marker, setMarker] = React.useState<number | null>(null);
  const [trail, setTrail] = React.useState(false);
  const [speed, setSpeed] = React.useState(1);
  const [full, setFull] = React.useState(false);
  React.useEffect(() => { const sync = () => setFull(document.fullscreenElement === panel.current); document.addEventListener("fullscreenchange", sync); return () => document.removeEventListener("fullscreenchange", sync); }, []);
  const toggleFull = React.useCallback(() => { if (document.fullscreenElement) void document.exitFullscreen(); else void panel.current?.requestFullscreen().catch(() => setFull(false)); }, []);
  React.useEffect(() => {
    if (!loaded || !root.current) return;
    const controller = new AbortController();
    let instance: Replayer | null = null;
    let observer: ResizeObserver | null = null;
    let mouseObserver: MutationObserver | null = null;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const motionChanged = () => { if (reduced.matches) setTrail(false); };
    reduced.addEventListener("change", motionChanged);
    void (async () => {
      try {
        const response = await fetch(`/api/lens/replay/${encodeURIComponent(replayId)}?workspace=${encodeURIComponent(workspaceId)}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal });
        if (!response.ok || !response.body) throw Error();
        const compressedReader = response.body.getReader();
        const compressedChunks: Uint8Array[] = [];
        let compressedSize = 0;
        for (;;) {
          const { done, value } = await compressedReader.read();
          if (done) break;
          compressedSize += value.byteLength;
          if (compressedSize > replayCompressedLimit) { await compressedReader.cancel(); throw Error(); }
          compressedChunks.push(value);
        }
        const compressed = new Uint8Array(compressedSize);
        let compressedOffset = 0;
        for (const chunk of compressedChunks) { compressed.set(chunk, compressedOffset); compressedOffset += chunk.length; }
        const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > replayRawLimit || controller.signal.aborted) { await reader.cancel(); throw Error(); }
          chunks.push(value);
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        const events = scrubReplay(JSON.parse(new TextDecoder().decode(bytes)));
        const { Replayer } = await import("@rrweb/replay");
        if (controller.signal.aborted || !root.current) return;
        instance = new Replayer(events as ConstructorParameters<typeof Replayer>[0], { root: root.current, mouseTail: false, triggerFocus: false, showWarning: false, UNSAFE_replayCanvas: false });
        if (instance.iframe.getAttribute("sandbox") !== "allow-same-origin") { instance.destroy(); instance = null; throw Error(); }
        player.current = instance;
        instance.pause(0);
        const total = instance.getMetaData().totalTime;
        setDuration(total);
        const report = events.find(event => event.type === 5 && event.data?.tag === "ent:report");
        setMarker(report ? report.timestamp - events[0].timestamp : null);
        setStatus("");
        instance.on("finish", () => setPlaying(false));
        const mouse = root.current.querySelector<HTMLElement>(".replayer-mouse");
        const firstPointerAt = events.reduce((first, event) => {
          if (event.type !== 3 || !Array.isArray(event.data?.positions)) return first;
          return event.data.positions.reduce((earliest: number, point: { timeOffset: number }) => Math.min(earliest, event.timestamp + point.timeOffset - events[0].timestamp), first);
        }, Infinity);
        let scale = 1;
        let width = 0;
        let height = 0;
        updateCursor.current = () => {
          if (!mouse || !pointer.current || !label.current || !mouse.style.left || !mouse.style.top) return;
          if (!instance || instance.getCurrentTime() < firstPointerAt) { pointer.current.style.visibility = "hidden"; return; }
          const x = Math.max(0, Math.min(width, parseFloat(mouse.style.left) * scale));
          const y = Math.max(0, Math.min(height, parseFloat(mouse.style.top) * scale));
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          pointer.current.style.visibility = "visible";
          pointer.current.style.transform = `translate3d(${x}px,${y}px,0)`;
          label.current.style.maxWidth = `${Math.max(0, Math.min(240, width - 8))}px`;
          const left = Math.max(-x, Math.min(12, width - x - label.current.offsetWidth));
          const top = Math.max(-y, Math.min(20, height - y - label.current.offsetHeight));
          label.current.style.transform = `translate(${left}px,${top}px)`;
        };
        const resize = () => {
          if (!instance || !viewport.current || !root.current) return;
          const recordedWidth = Number(instance.iframe.getAttribute("width")) || instance.iframe.offsetWidth;
          const recordedHeight = Number(instance.iframe.getAttribute("height")) || instance.iframe.offsetHeight;
          scale = Math.min(1, viewport.current.clientWidth / Math.max(1, recordedWidth));
          width = recordedWidth * scale;
          height = recordedHeight * scale;
          root.current.style.width = `${recordedWidth}px`;
          root.current.style.height = `${recordedHeight}px`;
          root.current.style.transform = `scale(${scale})`;
          viewport.current.style.height = `${height}px`;
          updateCursor.current();
        };
        observer = new ResizeObserver(resize);
        observer.observe(viewport.current!);
        observer.observe(instance.iframe);
        if (mouse) {
          mouseObserver = new MutationObserver(() => updateCursor.current());
          mouseObserver.observe(mouse, { attributes: true, attributeFilter: ["style"] });
        }
        resize();
        updateCursor.current();
      } catch { if (!controller.signal.aborted) setStatus("Replay unavailable. It may have expired or you may no longer have access."); }
    })();
    return () => { controller.abort(); observer?.disconnect(); mouseObserver?.disconnect(); reduced.removeEventListener("change", motionChanged); updateCursor.current = () => {}; instance?.destroy(); player.current = null; };
  }, [loaded, replayId, workspaceId]);
  React.useEffect(() => {
    if (!playing) { updateCursor.current(); return; }
    const timer = setInterval(() => { if (player.current) setTime(Math.min(duration, player.current.getCurrentTime())); }, 100);
    return () => clearInterval(timer);
  }, [playing, duration]);
  React.useEffect(() => { updateCursor.current(); }, [time]);
  React.useEffect(() => { player.current?.setConfig({ speed, mouseTail: trail && !matchMedia("(prefers-reduced-motion: reduce)").matches ? { duration: 400, strokeStyle: cursor.color } : false }); }, [speed, trail, cursor.color]);
  return <section ref={panel} aria-label="Private replay" className="lens-replay-panel mt-3 space-y-2">
    {!loaded ? <Button size="sm" variant="outline" onClick={() => { setLoaded(true); setStatus("Loading private replay…"); }}>Load private replay</Button> : null}
    {status && loaded ? <p role="status" className="text-xs text-muted-foreground">{status}</p> : null}
    <div ref={viewport} className="lens-replay-viewport relative overflow-hidden rounded-lg bg-control-quiet" hidden={!loaded}>
      <style>{`.lens-replay .replayer-wrapper{position:relative}.lens-replay iframe{border:0;pointer-events:none}.lens-replay .replayer-mouse{position:absolute;visibility:hidden;transition:none!important}.lens-replay .replayer-mouse-tail{position:absolute;inset:0;pointer-events:none}.lens-replay-cursor{transition:transform 100ms linear}.lens-replay-cursor[data-playing="false"]{transition:none}.lens-replay-panel:fullscreen{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:24px;background:var(--background)}.lens-replay-panel:fullscreen .lens-replay-viewport{align-self:center;max-width:100%}@media(prefers-reduced-motion:reduce){.lens-replay-cursor{transition:none}}`}</style>
      <div ref={root} className="lens-replay relative origin-top-left" />
      <div ref={pointer} data-playing={playing} className="lens-replay-cursor pointer-events-none invisible absolute left-0 top-0 z-10" style={{ color: cursor.color }}>
        <svg aria-hidden="true" width="22" height="28" viewBox="0 0 24 28" style={{ display: "block", overflow: "visible" }}><path d="M2 2L21 15L12 17L8 26L2 2Z" fill="currentColor" stroke="white" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        <span ref={label} data-lens-cursor-label className="absolute left-0 top-0 whitespace-nowrap text-white" style={{ backgroundColor: cursor.color, borderRadius: "3px 8px 8px 8px", padding: "4px 8px", fontSize: 12, lineHeight: "16px", fontWeight: 500, maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis" }}>{cursor.label}{cursor.email ? ` · ${cursor.email}` : ""}</span>
      </div>
    </div>
    {duration > 0 ? <>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <Button size="sm" variant="outline" onClick={() => { if (playing) player.current?.pause(); else player.current?.play(time >= duration ? 0 : time); setPlaying(!playing); }}>{playing ? "Pause" : "Play"}</Button>
        <Select value={speed} onValueChange={value => { if (value) setSpeed(value); }} items={[0.5, 1, 1.5, 2].map(value => ({ value, label: `${value}×` }))}><SelectTrigger aria-label="Replay speed" size="sm" className="w-20 min-w-0"><SelectValue /></SelectTrigger><SelectPopup>{[0.5, 1, 1.5, 2].map(value => <SelectItem key={value} value={value}>{value}×</SelectItem>)}</SelectPopup></Select>
        <label className="flex items-center gap-1.5"><Switch aria-label="Cursor trail" checked={trail} onCheckedChange={value => setTrail(value && !matchMedia("(prefers-reduced-motion: reduce)").matches)} />Cursor trail</label>
        <Button size="xs" variant="ghost" aria-pressed={full} onClick={toggleFull}>{full ? "Exit full screen" : "Full screen"}</Button>
        <span className="tabular-nums text-muted-foreground">{(time / 1000).toFixed(1)} / {(duration / 1000).toFixed(1)}s</span>
      </div>
      <Slider getAriaLabel={() => "Replay position"} min={0} max={duration} step={100} value={time} onValueChange={value => { const position = Array.isArray(value) ? value[0] : value; player.current?.pause(position); setPlaying(false); setTime(position); updateCursor.current(); }} />
      {marker !== null ? <Button size="xs" variant="ghost" onClick={() => { player.current?.pause(marker); setTime(marker); setPlaying(false); }}>Report · {(marker / 1000).toFixed(1)}s</Button> : null}
    </> : null}
  </section>;
}
