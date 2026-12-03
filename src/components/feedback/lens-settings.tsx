"use client";

import * as React from "react";
import { loadLensSettingsAction, saveLensSettingsAction } from "@/server/actions/lens";
import { useProject } from "@/components/feedback/project-provider";
import { SettingsLoading, SettingsSaveFeedback } from "@/components/feedback/settings-layout";
import { SettingsPage, SettingGroup, SettingRow } from "@/components/feedback/settings-layout";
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
  const [form, setForm] = React.useState<LensForm | null>(null);
  const [masks, setMasks] = React.useState("");
  const [state, setState] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    void loadLensSettingsAction(project.id).then(result => {
      if (cancelled) return;
      const value = result.ok ? (result.data as LensForm) : DEFAULTS;
      setForm({ ...DEFAULTS, ...value });
      setMasks(value.maskSelectors.join("\n"));
    });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  if (!form) return <SettingsLoading />;
  const set = <K extends keyof LensForm>(key: K, value: LensForm[K]) => setForm(current => (current ? { ...current, [key]: value } : current));
  const save = async () => {
    setState("saving");
    setError("");
    const maskSelectors = masks
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean)
      .slice(0, 50);
    const result = await saveLensSettingsAction(project.id, { ...form, maskSelectors });
    if (!result.ok) {
      setState("error");
      setError(result.error.message);
      return;
    }
    setState("saved");
  };

  return (
    <SettingsPage title="Lens">
      <SettingGroup title="Visual bug reports">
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
      <SettingGroup title="Privacy">
        <SettingRow title="Masked selectors" description="One CSS selector per line. These elements are hidden in the screenshot and cannot be picked.">
          <textarea
            aria-label="Masked selectors"
            value={masks}
            onChange={event => setMasks(event.target.value)}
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
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={state === "saving"}>Save Lens settings</Button>
        <SettingsSaveFeedback error={state === "error" ? error : undefined} />{state === "saved" ? <span className="text-xs text-muted-foreground">Saved</span> : null}
      </div>
    </SettingsPage>
  );
}
