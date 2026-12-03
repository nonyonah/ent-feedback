"use client";

import * as React from "react";
import Link from "next/link";
import { loadLensSettingsAction, saveLensSettingsAction } from "@/server/actions/lens";
import { useProject } from "@/components/feedback/project-provider";
import { SettingsLoading, SettingsSaveFeedback } from "@/components/feedback/settings-layout";
import { SettingGroup, SettingRow } from "@/components/feedback/settings-layout";
import { LoadFailure } from "@/components/ui/load-failure";
import { features } from "@/lib/features";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ErrorNotice } from "@/components/ui/error-notice";

type LensForm = {
  enabled: boolean;
  screenshotEnabled: boolean;
  consoleEnabled: boolean;
  networkEnabled: boolean;
  maskSelectors: string[];
  retentionDays: number;
  replayEnabled: boolean;
  replayDefaultChecked: boolean;
  replayRetentionDays: number;
};

const DEFAULTS: LensForm = { enabled: false, screenshotEnabled: true, consoleEnabled: true, networkEnabled: true, maskSelectors: [], retentionDays: 90, replayEnabled: false, replayDefaultChecked: false, replayRetentionDays: 30 };

export function LensSettings() {
  const { project } = useProject();
  if (!features.lens) return null;
  if (project.role === "member") return null;
  return <section id="lens" aria-label="Lens settings" className="flex min-w-0 flex-col gap-8"><LensSettingsForm key={project.id} /></section>;
}

function LensSettingsForm() {
  const { project } = useProject();
  const [form, setForm] = React.useState<LensForm | null>(null);
  const [masks, setMasks] = React.useState("");
  const [savedValue, setSavedValue] = React.useState("");
  const [state, setState] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = React.useState("");
  const [loadError, setLoadError] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    void loadLensSettingsAction(project.id).then(result => {
      if (cancelled) return;
      if (!result.ok) { setLoadError(true); return; }
      const value = result.data as LensForm;
      setLoadError(false);
      setForm({ ...DEFAULTS, ...value });
      setMasks(value.maskSelectors.join("\n"));
      setSavedValue(JSON.stringify({ ...DEFAULTS, ...value }));
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => {
      cancelled = true;
    };
  }, [project.id, attempt]);

  if (loadError) return <LoadFailure resource="Lens settings" onRetry={() => setAttempt(value => value + 1)} />;
  if (!form) return <SettingsLoading />;
  const maskSelectors = masks.split("\n").map(line => line.trim()).filter(Boolean).slice(0, 50);
  const dirty = JSON.stringify({ ...form, maskSelectors }) !== savedValue;
  const set = <K extends keyof LensForm>(key: K, value: LensForm[K]) => {
    setState("idle");
    setError("");
    setForm(current => (current ? { ...current, [key]: value } : current));
  };
  const save = async () => {
    setState("saving");
    setError("");
    const maskSelectors = masks
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean)
      .slice(0, 50);
    try {
      const result = await saveLensSettingsAction(project.id, { ...form, maskSelectors });
      if (!result.ok) {
        setState("error");
        setError(result.error.message);
        return;
      }
      setState("saved");
      setSavedValue(JSON.stringify({ ...form, maskSelectors }));
    } catch {
      setState("error");
      setError("Lens settings couldn’t be saved. Please try again.");
    }
  };

  return (
    <fieldset disabled={state === "saving"} className="flex min-w-0 flex-col gap-6 border-t border-border/60 pt-8 [&_[data-slot=settings-card]>[data-slot=settings-row]+[data-slot=settings-row]]:border-t [&_[data-slot=settings-card]>[data-slot=settings-row]+[data-slot=settings-row]]:border-border/60">
      <div className="flex items-start justify-between gap-4 px-4"><div><p className="text-sm font-semibold">Visual bug reports</p><p className="mt-1 text-[13px] leading-5 text-muted-foreground">Capture the context your team needs, with privacy controls built in.</p></div><span className="shrink-0 rounded-full bg-control-quiet px-2.5 py-1 text-xs font-medium">{form.enabled ? "Lens enabled" : "Lens off"}</span></div>
      <SettingGroup title="Lens · Visual bug reports">
        <SettingRow title="Enable Lens" description="Let visitors capture the page when they report a bug. Off by default.">
          <Switch checked={form.enabled} onCheckedChange={value => set("enabled", value)} aria-label="Enable Lens" />
        </SettingRow>
        <SettingRow title="Screenshots" description="Capture a picture of the page with anything masked hidden.">
          <Switch checked={form.screenshotEnabled} onCheckedChange={value => set("screenshotEnabled", value)} disabled={!form.enabled} aria-label="Allow screenshots" />
        </SettingRow>
        <SettingRow title="Console errors" description="Keep the last 20 console errors the page produced.">
          <Switch checked={form.consoleEnabled} onCheckedChange={value => set("consoleEnabled", value)} disabled={!form.enabled} aria-label="Collect console errors" />
        </SettingRow>
        <SettingRow title="Failed requests" description="Keep the last 20 failed requests, without their query strings.">
          <Switch checked={form.networkEnabled} onCheckedChange={value => set("networkEnabled", value)} disabled={!form.enabled} aria-label="Collect failed requests" />
        </SettingRow>
      </SettingGroup>
      <div className="rounded-xl border border-border/60 bg-control-quiet p-4 text-[13px] leading-5"><p className="font-medium">Installation required</p><p className="mt-1 text-muted-foreground">Turn Lens on here, then add <code className="rounded bg-background px-1 py-0.5 text-xs">{'data-lens="on"'}</code> to your installed widget script to capture the host page.</p><Link href="/dashboard/share#widget-embed" className="mt-2 inline-block font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">View installation instructions →</Link></div>
      <SettingGroup title="Private replay">
        <SettingRow title="Enable replay" description="Let visitors include the last 30 seconds with text hidden. Replay stays private to your workspace.">
          <Switch checked={form.replayEnabled} onCheckedChange={value => set("replayEnabled", value)} disabled={!form.enabled} aria-label="Enable replay" />
        </SettingRow>
        <SettingRow title="Include by default" description="Preselect the replay checkbox. Visitors can still turn it off before submitting.">
          <Switch checked={form.replayDefaultChecked} onCheckedChange={value => set("replayDefaultChecked", value)} disabled={!form.enabled || !form.replayEnabled} aria-label="Include replay by default" />
        </SettingRow>
        <SettingRow title="Replay retention" description="Days before a private replay is deleted. Capture retention may delete it sooner.">
          <Input aria-label="Replay retention in days" type="number" min={1} max={365} value={form.replayRetentionDays} disabled={!form.enabled || !form.replayEnabled} onChange={event => set("replayRetentionDays", Math.min(365, Math.max(1, Number(event.target.value) || 30)))} className="w-24" />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Lens privacy">
        <SettingRow title="Masked selectors" description="One CSS selector per line. These elements are hidden in the screenshot and cannot be picked.">
          <textarea
            aria-label="Masked selectors"
            value={masks}
            onChange={event => { setMasks(event.target.value); setState("idle"); setError(""); }}
            rows={4}
            placeholder="[data-private]&#10;.billing-total"
            className="w-full min-w-56 resize-none rounded-lg border border-border bg-background px-3 py-2 font-mono text-[12px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </SettingRow>
        <SettingRow title="Retention" description="How many days a capture is kept before it and its screenshot are deleted.">
          <Input
            aria-label="Retention in days"
            type="number"
            min={1}
            max={365}
            value={form.retentionDays}
            onChange={event => set("retentionDays", Math.min(365, Math.max(1, Number(event.target.value) || 90)))}
            className="w-24"
          />
        </SettingRow>
      </SettingGroup>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      <div className="flex flex-wrap items-center justify-end gap-3 px-4">
        <span role="status" className="mr-auto text-xs text-muted-foreground">{state === "saving" ? "Saving…" : dirty ? "Unsaved Lens changes" : state === "saved" ? "Lens settings saved" : "No unsaved changes"}</span>
        <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => { const value = JSON.parse(savedValue) as LensForm; setForm(value); setMasks(value.maskSelectors.join("\n")); setState("idle"); setError(""); }}>Discard Lens changes</Button>
        <Button size="sm" onClick={save} disabled={state === "saving" || !dirty}>Save Lens settings</Button>
        <SettingsSaveFeedback error={state === "error" ? error : undefined} />
      </div>
    </fieldset>
  );
}
