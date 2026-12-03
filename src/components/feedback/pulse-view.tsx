"use client";

import * as React from "react";
import Link from "next/link";
import { CaretDownIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { loadPulseAction, savePulseConsentAction, savePulseOverrideAction, triggerPulseDigestAction } from "@/server/actions/pulse";

type PulseData = Extract<Awaited<ReturnType<typeof loadPulseAction>>, { ok: true }>["data"];
type PulseCluster = PulseData["clusters"][number];
type PulseDigest = NonNullable<PulseData["digest"]>;
type ClusterInputs = Record<string, number | string>;

type DigestTheme = { id: string; label: string; score: number; members: Array<{ id: string; title: string }> };
type DigestNarrative = { clusterId: string; label: string | null; explanation: string[] };
type DigestReportData = {
  period: { since: string; until: string } | null;
  points: string[];
  count: number | null;
  themes: DigestTheme[];
  narratives: DigestNarrative[];
  shipped: Array<{ id: string; title: string }>;
};

const STATUS: Record<string, { label: string; variant: "outline" | "secondary" | "info" | "success" }> = {
  open: { label: "Open", variant: "outline" },
  planned: { label: "Planned", variant: "secondary" },
  "in-progress": { label: "In progress", variant: "info" },
  shipped: { label: "Shipped", variant: "success" },
};

const dayMonth = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const moment = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" });

function count(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function word(value: unknown) {
  return typeof value === "string" ? value : "";
}

function plural(value: number, label: string) {
  return value === 1 ? label : `${label}s`;
}

function records(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function readReport(value: unknown): DigestReportData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const period = records([raw.period])[0];
  const metrics = records([raw.metrics])[0];
  const themes = records(raw.topClusters).map(item => ({
    id: word(item.id),
    label: word(item.label),
    score: count(item.score),
    members: records(item.members).map(member => ({ id: word(member.id), title: word(member.title) })).filter(member => member.id),
  })).filter(theme => theme.id);
  const narratives = records(raw.narratives).map(item => ({
    clusterId: word(item.clusterId),
    label: typeof item.label === "string" ? item.label : null,
    explanation: Array.isArray(item.explanation) ? item.explanation.filter((sentence): sentence is string => typeof sentence === "string") : [],
  })).filter(narrative => narrative.clusterId);
  if (!themes.length && !narratives.length) return null;
  return {
    period: period && typeof period.since === "string" && typeof period.until === "string" ? { since: period.since, until: period.until } : null,
    points: Array.isArray(metrics?.points) ? (metrics.points as unknown[]).filter((point): point is string => typeof point === "string") : [],
    count: typeof metrics?.count === "number" ? metrics.count : null,
    themes,
    narratives,
    shipped: records(raw.shipped).map(item => ({ id: word(item.id), title: word(item.title) })).filter(item => item.id),
  };
}

function percentage(current: number, previous: number) {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function range(period: { since: string; until: string } | null) {
  if (!period) return null;
  return `${dayMonth.format(new Date(period.since))} – ${dayMonth.format(new Date(period.until))}`;
}

function stripCitations(value: string) {
  return value.replace(/\[cite:[^\]\r\n]+\]/g, "").replace(/\s{2,}/g, " ").trim();
}

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS[status] ?? STATUS.open;
  return <Badge size="sm" variant={meta.variant}>{meta.label}</Badge>;
}

function Momentum({ inputs }: { inputs: ClusterInputs }) {
  const momentum = count(inputs.momentum) || 1;
  if (Math.abs(momentum - 1) < 0.15) return null;
  return <span className={cn("tabular-nums", momentum > 1 && "text-foreground/70")}>{momentum > 1 ? "up" : "down"} ×{momentum.toFixed(1)}</span>;
}

function ThemeRow({ cluster, rank, top, summary, canManage, busy, onSave }: { cluster: PulseCluster; rank: number; top: number; summary: string; canManage: boolean; busy: boolean; onSave: (effort: number, blocking: boolean) => void }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const inputs = cluster.inputs as ClusterInputs;
  const voters = count(inputs.uniqueVoters);
  const commenters = count(inputs.uniqueCommenters);
  const lens = count(inputs.uniqueLensReporters);
  const blocking = Boolean(count(inputs.blocking));
  const severity = count(inputs.severity) >= 2 ? "Blocking" : count(inputs.severity) >= 1.5 ? "Lens evidence" : "Standard";
  const effort = count(inputs.effort) || 2;
  const status = cluster.members.length > 0 && cluster.members.every(member => member.status === "shipped") ? "shipped" : cluster.members.some(member => member.status === "in-progress") ? "in-progress" : cluster.members.some(member => member.status === "planned") ? "planned" : "open";
  const meta = [
    `${cluster.members.length} ${plural(cluster.members.length, "request")}`,
    voters ? `${voters} ${plural(voters, "voter")}` : "",
    commenters ? `${commenters} ${plural(commenters, "commenter")}` : "",
    lens ? `${lens} Lens ${plural(lens, "report")}` : "",
  ].filter(Boolean).join(" · ");

  return <div className="border-t border-border/60 first:border-t-0">
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)} className="flex w-full items-start gap-3 px-4 py-3.5 text-start outline-none hover:bg-control-quiet/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <span aria-hidden="true" className="mt-0.5 w-3 shrink-0 text-[11px] leading-5 tabular-nums text-muted-foreground">{rank}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-medium leading-5 tracking-[-0.065px]">{cluster.label}</span>
          <StatusBadge status={status}/>
          {blocking && <Badge size="sm" variant="error">Blocking</Badge>}
        </span>
        {summary || cluster.evidence[0] ? <span className="mt-1 line-clamp-2 text-[13px] leading-5 text-muted-foreground">{summary || `“${cluster.evidence[0]?.body ?? ""}”`}</span> : null}
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className="tabular-nums">{meta}</span>
          <Momentum inputs={inputs}/>
        </span>
      </span>
      <span className="flex w-12 shrink-0 flex-col items-end gap-1.5 pt-0.5">
        <span className="text-[13px] font-medium leading-5 tabular-nums text-muted-foreground"><span className="sr-only">Priority score </span>{cluster.score.toFixed(1)}</span>
        <span aria-hidden="true" className="h-[3px] w-full overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-foreground/40" style={{ width: `${Math.max(6, Math.round((cluster.score / Math.max(top, 0.1)) * 100))}%` }}/></span>
      </span>
      <CaretDownIcon aria-hidden="true" className={cn("mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none", open && "rotate-180")}/>
    </button>
    <div id={id} inert={!open} className={cn("grid transition-[grid-template-rows] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
      <div className="overflow-hidden">
        <div className="space-y-5 px-4 pb-4 ps-10">
          {cluster.evidence.length > 0 && <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">In their words</p>
            <ul className="space-y-2">{cluster.evidence.map(quote => <li key={quote.body} className="border-s-2 border-border ps-3 text-[13px] leading-5 text-foreground/90">{quote.body}</li>)}</ul>
          </div>}
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Why it scores {cluster.score.toFixed(1)}</p>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px] leading-5 sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Demand</dt><dd className="tabular-nums">{count(inputs.demand).toFixed(2)}</dd></div>
              <div><dt className="text-muted-foreground">Momentum</dt><dd className="tabular-nums">{count(inputs.momentum).toFixed(2)}×</dd></div>
              <div><dt className="text-muted-foreground">Severity</dt><dd>{severity}</dd></div>
              <div><dt className="text-muted-foreground">Effort</dt><dd>÷ {effort}</dd></div>
            </dl>
            <p className="text-xs leading-5 text-muted-foreground">Demand counts voters, commenters and Lens reporters. Momentum compares votes from the last 14 days with the 14 before.</p>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Requests</p>
            <ul className="space-y-1.5">{cluster.members.slice(0, 6).map(member => <li key={member.id} className="flex items-center gap-2">
              <Link href={`/dashboard?request=${encodeURIComponent(member.id)}`} className="min-w-0 flex-1 truncate text-[13px] leading-5 text-foreground/80 underline-offset-4 hover:text-foreground hover:underline">{member.title}</Link>
              <span className="shrink-0 text-xs text-muted-foreground">{STATUS[member.status]?.label ?? "Open"}</span>
            </li>)}{cluster.members.length > 6 && <li className="text-xs text-muted-foreground">and {cluster.members.length - 6} more</li>}</ul>
          </div>
          {canManage && <Priorities defaults={{ effort, blocking }} busy={busy} onSave={onSave}/>}
        </div>
      </div>
    </div>
  </div>;
}

function Priorities({ defaults, busy, onSave }: { defaults: { effort: number; blocking: boolean }; busy: boolean; onSave: (effort: number, blocking: boolean) => void }) {
  const id = React.useId();
  return <form className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-3" onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onSave(Number(values.get("effort")), values.get("blocking") === "on");
  }}>
    <label htmlFor={id} className="text-[13px] leading-5 text-muted-foreground">Effort</label>
    <select id={id} name="effort" defaultValue={defaults.effort} disabled={busy} className="h-8 rounded-lg border border-border/60 bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <option value="1">Small</option><option value="2">Medium</option><option value="3">Large</option>
    </select>
    <label className="flex items-center gap-2 text-[13px] leading-5 text-muted-foreground"><input name="blocking" type="checkbox" defaultChecked={defaults.blocking} disabled={busy} className="size-3.5 accent-primary"/>Blocking</label>
    <Button type="submit" variant="outline" size="sm" disabled={busy}>Save</Button>
  </form>;
}

function WeekBand({ clusters }: { clusters: PulseCluster[] }) {
  const votes = clusters.reduce((sum, cluster) => sum + count(cluster.inputs.last14), 0);
  const previous = clusters.reduce((sum, cluster) => sum + count(cluster.inputs.prev14), 0);
  const change = percentage(votes, previous);
  const requests = clusters.reduce((sum, cluster) => sum + cluster.members.length, 0);
  const lens = clusters.reduce((sum, cluster) => sum + count(cluster.inputs.uniqueLensReporters), 0);
  const stats = [
    { label: "Themes", value: String(clusters.length), note: null as number | null },
    { label: "Requests in themes", value: String(requests), note: null },
    { label: "Votes, last 14 days", value: String(votes), note: change },
    { label: "Lens reports", value: String(lens), note: null },
  ];
  return <div className="grid grid-cols-2 rounded-[18px] border border-border/60 bg-background sm:grid-cols-4 dark:bg-card">
    {stats.map((stat, index) => <div key={stat.label} className={cn("px-4 py-3.5",
      index < 2 && "border-b border-border/60 sm:border-b-0",
      index % 2 === 1 && "border-s border-border/60",
      index > 0 && "sm:border-s sm:border-border/60")}>
      <p className="text-xs leading-5 text-muted-foreground">{stat.label}</p>
      <p className="mt-0.5 flex items-baseline gap-2">
        <span className="text-[17px] font-medium leading-6 tabular-nums tracking-[-0.2px]">{stat.value}</span>
        {stat.note !== null && <span className={cn("text-xs tabular-nums", stat.note > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{stat.note > 0 ? "+" : "−"}{Math.abs(stat.note)}%</span>}
      </p>
    </div>)}
  </div>;
}

function Cited({ text, cite }: { text: string; cite: (clusterId: string) => number | null }) {
  return <>{text.split(/(\[cite:[^\]\r\n]+\])/g).filter(Boolean).map((part, index) => {
    const match = /^\[cite:([^\]\r\n]+)\]$/.exec(part);
    if (!match) return <React.Fragment key={index}>{part}</React.Fragment>;
    const theme = cite(match[1]);
    return theme ? <sup key={index} className="ms-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">{theme}</sup> : null;
  })}</>;
}

function DigestReport({ digest, busy, canManage, onGenerate }: { digest: PulseDigest | null; busy: boolean; canManage: boolean; onGenerate: () => void }) {
  if (!digest) return <div className="rounded-[18px] border border-border/60 bg-background px-4 py-10 text-center dark:bg-card">
    <p className="text-[13px] font-medium leading-5">No digest yet</p>
    <p className="mx-auto mt-1 max-w-sm text-[13px] leading-5 text-muted-foreground">A digest reads this week&rsquo;s themes and writes a short briefing you can forward to the team. Nothing is written until a workspace admin generates one.</p>
    {canManage && <Button className="mt-4" size="sm" disabled={busy} onClick={onGenerate}>{busy ? "Writing…" : "Generate digest"}</Button>}
  </div>;

  const report = readReport(digest.payload);
  const generated = new Date(digest.createdAt);
  const cited = new Map((report?.themes ?? []).map((theme, index) => [theme.id, index + 1]));
  const cite = (clusterId: string) => cited.get(clusterId) ?? null;
  const fallback = digest.rendered.split(/\n{2,}/).map(stripCitations).filter(Boolean);

  return <article className="mx-auto max-w-2xl">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-[15px] font-medium leading-6 tracking-[-0.15px]">{report?.period ? `Week of ${range(report.period)}` : "This week"}</h2>
      {canManage && <Button variant="ghost" size="sm" disabled={busy} onClick={onGenerate} className="text-[13px] text-muted-foreground">{busy ? "Writing…" : "Regenerate"}</Button>}
    </div>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">
      {digest.status === "completed" ? `Generated ${moment.format(generated)} UTC` : digest.status === "failed" ? "This digest could not be completed" : "Preparing this digest…"}
      {report?.count ? ` · ${report.count} ${plural(report.count, "request")}` : ""}
      {digest.model && digest.model !== "template" ? " · AI written" : ""}
    </p>

    {report?.points.length ? <ul className="mt-5 space-y-1 border-t border-border/60 pt-4 text-[13px] leading-5">
      {report.points.map(point => <li key={point} className="flex gap-2"><span aria-hidden="true" className="text-muted-foreground">·</span><span>{point}</span></li>)}
    </ul> : null}

    {report?.narratives.length ? <div className="mt-6 space-y-5">
      {report.narratives.map(narrative => {
        const theme = report.themes.find(item => item.id === narrative.clusterId);
        return <section key={narrative.clusterId}>
          <h3 className="flex items-baseline gap-2 text-[13px] font-medium leading-5 tracking-[-0.065px]">
            <span aria-hidden="true" className="tabular-nums text-muted-foreground">{cite(narrative.clusterId)}</span>
            <span>{narrative.label ?? theme?.label ?? "Theme"}</span>
          </h3>
          {narrative.explanation.length > 0 && <p className="mt-1 text-[13px] leading-5 text-foreground/80">{narrative.explanation.map((sentence, index) => <React.Fragment key={index}><Cited text={sentence} cite={cite}/>{" "}</React.Fragment>)}</p>}
          {theme && <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {theme.members.length} {plural(theme.members.length, "request")} · {theme.score.toFixed(1)} priority{theme.members.length > 0 && <> · <Link href={`/dashboard?request=${encodeURIComponent(theme.members[0].id)}`} className="underline-offset-4 hover:text-foreground hover:underline">{theme.members[0].title.slice(0, 60)}</Link></>}
          </p>}
        </section>;
      })}
    </div> : fallback.length ? <div className="mt-5 space-y-3 border-t border-border/60 pt-4 text-[13px] leading-5">{fallback.map(paragraph => <p key={paragraph}>{paragraph}</p>)}</div> : null}

    {report?.shipped.length ? <section className="mt-6 border-t border-border/60 pt-4">
      <h3 className="text-xs font-medium text-muted-foreground">Shipped this week</h3>
      <ul className="mt-2 space-y-1.5">{report.shipped.map(item => <li key={item.id}><Link href={`/dashboard?request=${encodeURIComponent(item.id)}`} className="text-[13px] leading-5 text-foreground/80 underline-offset-4 hover:text-foreground hover:underline">{item.title}</Link></li>)}</ul>
    </section> : null}
  </article>;
}

export function PulseView({ workspaceId }: { workspaceId: string }) {
  return <PulseWorkspace key={workspaceId} workspaceId={workspaceId}/>;
}

function PulseWorkspace({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = React.useState<PulseData | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [tab, setTab] = React.useState<"themes" | "digest">("themes");

  React.useEffect(() => {
    let cancelled = false;
    void loadPulseAction(workspaceId).then(result => {
      if (cancelled) return;
      if (!result.ok) throw new Error(result.error.message);
      setData(result.data);
      setError("");
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Pulse could not be loaded."); });
    return () => { cancelled = true; };
  }, [workspaceId, attempt]);

  async function update(enabled?: boolean, override?: { clusterId: string; effort: number; blocking: boolean }) {
    if (busy || !data?.canManage) return;
    setBusy(true);
    setError("");
    try {
      const result = override ? await savePulseOverrideAction(workspaceId, override.clusterId, { effort: override.effort as 1 | 2 | 3, blocking: override.blocking }) : enabled === undefined ? await triggerPulseDigestAction(workspaceId) : await savePulseConsentAction(workspaceId, enabled);
      if (!result.ok) throw new Error(result.error.message);
      const refreshed = await loadPulseAction(workspaceId);
      if (!refreshed.ok) throw new Error(refreshed.error.message);
      setData(refreshed.data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pulse could not be updated.");
    } finally { setBusy(false); }
  }

  if (!data) return <div className="flex min-h-0 flex-1 flex-col">
    <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-border/60 px-4">
      <SidebarTrigger className="md:hidden"/>
      <h1 className="text-[13px] font-medium tracking-[-0.135px]">Pulse</h1>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        {error ? <ErrorNotice error={error} busy={busy} onRetry={() => setAttempt(value => value + 1)}/> : <div className="space-y-3" aria-busy="true" aria-label="Loading Pulse">
          <Skeleton className="h-4 w-24"/>
          <Skeleton className="h-[76px] w-full rounded-[18px]"/>
          <Skeleton className="h-40 w-full rounded-[18px]"/>
        </div>}
      </div>
    </div>
  </div>;

  return <PulseScreen data={data} error={error} busy={busy} tab={tab} onTabChange={setTab} onRetry={() => setAttempt(value => value + 1)}
    onConsent={enabled => void update(enabled)} onGenerate={() => void update()} onSave={(clusterId, effort, blocking) => void update(undefined, { clusterId, effort, blocking })}/>;
}

function ErrorNotice({ error, busy, onRetry }: { error: string; busy: boolean; onRetry: () => void }) {
  return <div role="alert" className="rounded-[18px] border border-border/60 bg-background px-4 py-4 text-[13px] leading-5 dark:bg-card">
    <p>{error}</p>
    <Button variant="outline" size="sm" className="mt-3" disabled={busy} onClick={onRetry}>Retry</Button>
  </div>;
}

export type PulseScreenProps = {
  data: PulseData;
  error: string;
  busy: boolean;
  tab: "themes" | "digest";
  onTabChange: (tab: "themes" | "digest") => void;
  onRetry: () => void;
  onConsent: (enabled: boolean) => void;
  onGenerate: () => void;
  onSave: (clusterId: string, effort: number, blocking: boolean) => void;
};

export function PulseScreen({ data, error, busy, tab, onTabChange, onRetry, onConsent, onGenerate, onSave }: PulseScreenProps) {
  const clusters = data.clusters;
  const report = data.digest ? readReport(data.digest.payload) : null;
  const week = range(report?.period ?? null);
  const summaries = new Map((report?.narratives ?? []).map(narrative => [narrative.clusterId, stripCitations(narrative.explanation[0] ?? narrative.label ?? "")]));

  return <div className="flex min-h-0 flex-1 flex-col">
    <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-border/60 px-4">
      <SidebarTrigger className="md:hidden"/>
      <h1 className="text-[13px] font-medium tracking-[-0.135px]">Pulse</h1>
      {data.enabled && data.entitled && data.canManage && <div className="ms-auto flex items-center gap-1.5">
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" size="sm" className="text-[13px] text-muted-foreground"/>}>Settings</PopoverTrigger>
          <PopoverPopup align="end" className="w-76">
            <PopoverTitle className="text-[13px] font-medium">Pulse</PopoverTitle>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Themes are rebuilt from requests, votes, comments and Lens reports every time Pulse refreshes. Once an AI provider is configured, a digest is written each week for this workspace, and on demand when you ask for one.</p>
            <label className="mt-3 flex items-center justify-between gap-3 text-[13px]">Process workspace feedback<Switch checked={data.enabled} disabled={busy} onCheckedChange={onConsent}/></label>
          </PopoverPopup>
        </Popover>
        <Button size="sm" disabled={busy} onClick={onGenerate}>{busy ? "Working…" : data.digest ? "Regenerate digest" : "Generate digest"}</Button>
      </div>}
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto w-full max-w-3xl px-4 pb-20 sm:px-6">
        {error && <div className="pt-6"><ErrorNotice error={error} busy={busy} onRetry={onRetry}/></div>}

        {!data.entitled && <div className="mx-auto max-w-md py-20 text-center">
          <h2 className="text-[13px] font-medium leading-5">Pulse is part of Essentials</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">Upgrade this workspace to group feedback into scored themes and generate weekly digests.</p>
          <Button className="mt-4" variant="outline" size="sm" render={<Link href="/dashboard/settings/billing"/>}>View plans</Button>
        </div>}

        {data.entitled && !data.enabled && <div className="mx-auto max-w-md py-20 text-center">
          <h2 className="text-[13px] font-medium leading-5">Turn feedback into a weekly briefing</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">Pulse groups this workspace&rsquo;s requests into themes, scores each one by demand, momentum and severity, and writes a weekly digest from the result, plus one whenever you ask. It reads requests, votes, comments and Lens reports. No model call is made while Pulse is off.</p>
          {data.canManage ? <Button className="mt-4" size="sm" disabled={busy} onClick={() => onConsent(true)}>{busy ? "Turning on…" : "Turn on Pulse"}</Button> : <p className="mt-3 text-xs leading-5 text-muted-foreground">Only workspace owners and admins can enable Pulse.</p>}
        </div>}

        {data.enabled && data.entitled && (clusters.length === 0 ? <div className="mx-auto max-w-md py-20 text-center">
          <h2 className="text-[13px] font-medium leading-5">No themes yet</h2>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">Pulse needs a handful of requests that share a problem before it can group them. Themes rebuild the next time this page loads.</p>
          <Button className="mt-4" variant="outline" size="sm" onClick={onRetry}>Refresh</Button>
        </div> : <Tabs value={tab} onValueChange={value => onTabChange(value === "digest" ? "digest" : "themes")} className="gap-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 pt-4">
            <TabsList variant="underline" aria-label="Pulse views"><TabsTab value="themes">Themes</TabsTab><TabsTab value="digest">Digest</TabsTab></TabsList>
            <p className="text-xs tabular-nums leading-5 text-muted-foreground">{week ? `Week of ${week}` : "Last 14 days"}</p>
          </div>
          <TabsPanel value="themes" className="space-y-6">
            <section className="space-y-3" aria-labelledby="pulse-week">
              <h2 id="pulse-week" className="px-4 text-[13px] font-medium leading-5 tracking-[-0.065px]">This week</h2>
              <WeekBand clusters={clusters}/>
            </section>
            <section className="space-y-3" aria-labelledby="pulse-themes">
              <h2 id="pulse-themes" className="px-4 text-[13px] font-medium leading-5 tracking-[-0.065px]">What customers are hitting</h2>
              <div className="rounded-[18px] border border-border/60 bg-background dark:bg-card">{clusters.map((cluster, index) => <ThemeRow key={cluster.id} cluster={cluster} rank={index + 1} top={clusters[0]?.score ?? 1} summary={summaries.get(cluster.id) ?? ""} canManage={data.canManage} busy={busy} onSave={(effort, blocking) => onSave(cluster.id, effort, blocking)}/>)}</div>
              <p className="px-4 text-xs leading-5 text-muted-foreground">Priority = demand × momentum × severity ÷ effort. Open a theme for its evidence, score breakdown and requests.</p>
            </section>
          </TabsPanel>
          <TabsPanel value="digest" className="pt-2"><DigestReport digest={data.digest} busy={busy} canManage={data.canManage} onGenerate={onGenerate}/></TabsPanel>
        </Tabs>)}
      </div>
    </div>
  </div>;
}
