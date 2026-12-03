"use client";

import * as React from "react";
import { loadLensReportAction, loadSimilarLensReportsAction } from "@/server/actions/lens";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useProject } from "@/components/feedback/project-provider";
import { features } from "@/lib/features";
import { CameraIcon } from "@/components/icons";
import {lensAgentPrompt} from '@/lib/lens-agent-prompt';

type Report = {
  screenshotId: string | null;
  elementBox: { x: number; y: number; width: number; height: number } | null;
  browser: string | null;
  replay: { id: string; durationMs: number } | null;
  cursor: { label: string; email: string | null; color: string };
  id: string;
  pageUrl: string;
  pagePath: string;
  viewportW: number;
  viewportH: number;
  selector: string | null;
  elementText: string | null;
  release: string | null;
  consoleErrors: string[];
  networkFailures: { method: string; path: string; status: number; durationMs: number }[];
  consentTechnical: boolean;
  createdAt: string | Date;
  expiresAt: string | Date;
};

/**
 * What Lens saw when the report was filed, read-only: the page without its
 * query string, the element, the environment, and the console and network
 * evidence the visitor agreed to share.
 */
const LensPlayer = dynamic(() => import("./lens-player"), { ssr: false });

export function LensContext({ feedbackId, feedback, onOpenRequest }: { feedbackId: string; feedback?: {title: string; description: string}; onOpenRequest?: (id: string) => void }) {
  const { project } = useProject();
  return <LensContextContent key={project.id + feedbackId} feedbackId={feedbackId} feedback={feedback} workspaceId={project.id} workspaceName={project.name} onOpenRequest={onOpenRequest} />;
}

function LensContextContent({ feedbackId, feedback, workspaceId, workspaceName, onOpenRequest }: { feedbackId: string; feedback?: {title: string; description: string}; workspaceId: string; workspaceName: string; onOpenRequest?: (id: string) => void }) {
  const [report, setReport] = React.useState<Report | null | undefined>(undefined);
  const [similar, setSimilar] = React.useState<{ id: string; title: string; createdAt: Date }[]>([]);
  const [copyStatus, setCopyStatus] = React.useState("");
  React.useEffect(() => {
    if (!features.lens) return;
    let cancelled = false;
    void loadSimilarLensReportsAction(workspaceId, feedbackId).then(result => { if (!cancelled) setSimilar(result.ok ? result.data.items : []); }).catch(() => { if (!cancelled) setSimilar([]); });
    void loadLensReportAction(workspaceId, feedbackId).then(result => {
      if (!cancelled) setReport(result.ok ? (result.data as Report | null) : null);
    }).catch(() => { if (!cancelled) setReport(null); });
    return () => {
      cancelled = true;
    };
  }, [feedbackId, workspaceId]);
  if (!features.lens || report === undefined || report === null) return null;
  const environment = [
    `${report.viewportW}×${report.viewportH}`,
    report.browser ?? "",
    report.release ? `release ${report.release}` : "",
    `captured ${new Date(report.createdAt).toLocaleDateString()}`,
  ].filter(Boolean);
  const percent = (value: number, dimension: number) => Number.isFinite(value) ? Math.max(0, Math.min(100, value / dimension * 100)) : 0;
  const box = report.elementBox;
  const outline = box ? { left: percent(box.x, report.viewportW), top: percent(box.y, report.viewportH), right: percent(box.x + box.width, report.viewportW), bottom: percent(box.y + box.height, report.viewportH) } : null;
  return (
    <section aria-label="Lens context" className="mt-4 min-w-0 rounded-xl border border-border bg-card p-3.5">
      <header className="flex flex-wrap items-center gap-2">
        <CameraIcon className="size-4 text-muted-foreground" />
        <h3 className="text-[13px] font-semibold">Lens capture</h3>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap gap-1">{environment.map(value => <Badge key={value} size="sm" variant="secondary" className="max-w-full truncate">{value}</Badge>)}</div>
      </header>
      {report.screenshotId ? <div className="relative mt-3 overflow-hidden rounded-lg border border-border" style={{ aspectRatio: `${report.viewportW} / ${report.viewportH}` }}>
        <Image unoptimized width={report.viewportW} height={report.viewportH} src={`/api/attachments/${encodeURIComponent(report.screenshotId)}`} alt="Masked page captured by Lens" className="block h-full w-full object-fill" />
        {outline ? <span aria-label="Selected element" className="pointer-events-none absolute border-2 border-primary bg-primary/10" style={{ left: `${outline.left}%`, top: `${outline.top}%`, width: `${Math.max(0, outline.right - outline.left)}%`, height: `${Math.max(0, outline.bottom - outline.top)}%` }} /> : null}
      </div> : null}
      {report.replay ? <LensPlayer key={report.replay.id} workspaceId={workspaceId} replayId={report.replay.id} cursor={report.cursor} /> : <p className="mt-3 text-[12px] leading-5 text-muted-foreground">No replay was attached to this report. Enable replay in Widget settings and include it when sending a new report.</p>}
      <dl className="mt-2.5 grid min-w-0 gap-1.5 text-[12px] leading-4">
        <div className="flex min-w-0 gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Page</dt><dd className="min-w-0 flex-1 break-words font-mono text-[11px] [overflow-wrap:anywhere]">{report.pagePath}</dd></div>
        {report.selector ? <div className="flex min-w-0 gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Element</dt><dd className="min-w-0 flex-1 break-words font-mono text-[11px] [overflow-wrap:anywhere]">{report.selector}</dd></div> : null}
        {report.elementText ? <div className="flex min-w-0 gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Text</dt><dd className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{report.elementText}</dd></div> : null}
      </dl>
      {report.consentTechnical && report.consoleErrors.length > 0 ? (
        <div className="mt-3">
          <p className="text-[11px] font-medium text-muted-foreground">Console</p>
          <ul className="mt-1 grid gap-1">
            {report.consoleErrors.slice(0, 5).map((error, index) => (
              <li key={index} className="rounded-md bg-control-quiet px-2 py-1 font-mono text-[11px] leading-4 break-words [overflow-wrap:anywhere]">{error}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.consentTechnical && report.networkFailures.length > 0 ? (
        <div className="mt-3">
          <p className="text-[11px] font-medium text-muted-foreground">Failed requests</p>
          <ul className="mt-1 grid gap-1">
            {report.networkFailures.slice(0, 5).map((failure, index) => (
              <li key={index} className="flex min-w-0 items-center gap-2 rounded-md bg-control-quiet px-2 py-1 font-mono text-[11px] leading-4">
                <span className="shrink-0 font-semibold">{failure.method}</span>
                <span className="min-w-0 flex-1 truncate">{failure.path}</span>
                <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{failure.status || "network"}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!report.consentTechnical ? <p className="mt-3 text-[11px] text-muted-foreground">The visitor did not include technical details.</p> : null}
      <div className="mt-3 flex flex-wrap items-center gap-2"><Button size="xs" variant="outline" onClick={async () => {
        try { await navigator.clipboard.writeText(lensAgentPrompt(feedback, report, {workspaceName})); setCopyStatus("Prompt copied"); } catch { setCopyStatus("Could not copy"); }
      }}>Copy for agent</Button><span role="status" className="text-xs text-muted-foreground">{copyStatus}</span></div>
      {onOpenRequest && similar.length ? <div className="mt-3"><p className="text-[11px] font-medium text-muted-foreground">Similar reports</p><ul className="grid min-w-0 gap-1">{similar.map(item => <li key={item.id} className="min-w-0"><Button variant="link" size="xs" className="max-w-full justify-start truncate" onClick={() => onOpenRequest(item.id)}>{item.title}</Button></li>)}</ul></div> : null}
    </section>
  );
}
