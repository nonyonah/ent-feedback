"use client";

import * as React from "react";
import { loadLensReportAction } from "@/server/actions/lens";
import { useProject } from "@/components/feedback/project-provider";
import { features } from "@/lib/features";
import { CameraIcon } from "@/components/icons";

type Report = {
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
export function LensContext({ feedbackId }: { feedbackId: string }) {
  const { project } = useProject();
  const [report, setReport] = React.useState<Report | null | undefined>(undefined);
  React.useEffect(() => {
    if (!features.lens) return;
    let cancelled = false;
    void loadLensReportAction(project.id, feedbackId).then(result => {
      if (!cancelled) setReport(result.ok ? (result.data as Report | null) : null);
    });
    return () => {
      cancelled = true;
    };
  }, [feedbackId, project.id]);
  if (!features.lens || report === undefined || report === null) return null;
  const environment = [
    `${report.viewportW}×${report.viewportH}`,
    report.release ? `release ${report.release}` : "",
    `captured ${new Date(report.createdAt).toLocaleDateString()}`,
  ].filter(Boolean);
  return (
    <section aria-label="Lens context" className="mt-4 rounded-xl border border-border bg-card p-3.5">
      <header className="flex items-center gap-2">
        <CameraIcon className="size-4 text-muted-foreground" />
        <h3 className="text-[13px] font-semibold">Lens capture</h3>
        <span className="ml-auto text-[11px] text-muted-foreground">{environment.join(" · ")}</span>
      </header>
      <dl className="mt-2.5 grid gap-1.5 text-[12px] leading-4">
        <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Page</dt><dd className="truncate font-mono text-[11px]">{report.pagePath}</dd></div>
        {report.selector ? <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Element</dt><dd className="truncate font-mono text-[11px]">{report.selector}</dd></div> : null}
        {report.elementText ? <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Text</dt><dd className="truncate">{report.elementText}</dd></div> : null}
      </dl>
      {report.consentTechnical && report.consoleErrors.length > 0 ? (
        <div className="mt-3">
          <p className="text-[11px] font-medium text-muted-foreground">Console</p>
          <ul className="mt-1 grid gap-1">
            {report.consoleErrors.slice(0, 5).map((error, index) => (
              <li key={index} className="rounded-md bg-control-quiet px-2 py-1 font-mono text-[11px] leading-4 break-words">{error}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.consentTechnical && report.networkFailures.length > 0 ? (
        <div className="mt-3">
          <p className="text-[11px] font-medium text-muted-foreground">Failed requests</p>
          <ul className="mt-1 grid gap-1">
            {report.networkFailures.slice(0, 5).map((failure, index) => (
              <li key={index} className="flex items-center gap-2 rounded-md bg-control-quiet px-2 py-1 font-mono text-[11px] leading-4">
                <span className="font-semibold">{failure.method}</span>
                <span className="truncate">{failure.path}</span>
                <span className="ml-auto text-muted-foreground">{failure.status || "network"}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!report.consentTechnical ? <p className="mt-3 text-[11px] text-muted-foreground">The visitor did not include technical details.</p> : null}
    </section>
  );
}
