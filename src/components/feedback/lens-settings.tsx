"use client";

import * as React from "react";
import Link from "next/link";
import type {LensSettingsValue} from "@/components/feedback/project-provider";
import { SettingGroup, SettingRow } from "@/components/feedback/settings-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

/**
 * The Lens fields. They render inside the Widget page's single form, so the
 * whole page loads and saves together instead of each section owning a save.
 */
export function LensSettingsFields({ value, masks, disabled, onChange, onMasks }: { value: LensSettingsValue; masks: string; disabled: boolean; onChange: <K extends keyof LensSettingsValue>(key: K, next: LensSettingsValue[K]) => void; onMasks: (next: string) => void }) {
  const locked = disabled || !value.enabled;
  return <>
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4 px-4"><div><p className="text-sm font-semibold">Visual bug reports</p><p className="mt-1 text-[13px] leading-5 text-muted-foreground">Capture the context your team needs, with privacy controls built in.</p></div><span className="shrink-0 rounded-full bg-control-quiet px-2.5 py-1 text-xs font-medium">{value.enabled ? "Lens enabled" : "Lens off"}</span></div>
      <SettingGroup title="Lens · Visual bug reports">
        <SettingRow title="Enable Lens" description="Let visitors capture the page when they report a bug. Off by default.">
          <Switch checked={value.enabled} onCheckedChange={next => onChange("enabled", next)} disabled={disabled} aria-label="Enable Lens" />
        </SettingRow>
        <SettingRow title="Screenshots" description="Capture a picture of the page with anything masked hidden.">
          <Switch checked={value.screenshotEnabled} onCheckedChange={next => onChange("screenshotEnabled", next)} disabled={locked} aria-label="Allow screenshots" />
        </SettingRow>
        <SettingRow title="Console errors" description="Keep the last 20 console errors the page produced.">
          <Switch checked={value.consoleEnabled} onCheckedChange={next => onChange("consoleEnabled", next)} disabled={locked} aria-label="Collect console errors" />
        </SettingRow>
        <SettingRow title="Failed requests" description="Keep the last 20 failed requests, without their query strings.">
          <Switch checked={value.networkEnabled} onCheckedChange={next => onChange("networkEnabled", next)} disabled={locked} aria-label="Collect failed requests" />
        </SettingRow>
      </SettingGroup>
      <div className="rounded-xl border border-border/60 bg-control-quiet/40 p-4 text-[13px] leading-5"><p className="font-medium">Installation required</p><p className="mt-1 text-muted-foreground">Turn Lens on here, then add <code className="rounded bg-background px-1 py-0.5 text-xs">{'data-lens="on"'}</code> to your installed widget script to capture the host page.</p><Link href="/dashboard/share#widget-embed" className="mt-2 inline-block font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">View installation instructions →</Link></div>
    </div>
    <div className="flex flex-col gap-3">
      <SettingGroup title="Private replay">
        <SettingRow title="Enable replay" description="Let visitors include the last 30 seconds with text hidden. Replay stays private to your workspace.">
          <Switch checked={value.replayEnabled} onCheckedChange={next => onChange("replayEnabled", next)} disabled={locked} aria-label="Enable replay" />
        </SettingRow>
        <SettingRow title="Include by default" description="Preselect the replay checkbox. Visitors can still turn it off before submitting.">
          <Switch checked={value.replayDefaultChecked} onCheckedChange={next => onChange("replayDefaultChecked", next)} disabled={locked || !value.replayEnabled} aria-label="Include replay by default" />
        </SettingRow>
        <SettingRow title="Replay retention" description="Days before a private replay is deleted. Capture retention may delete it sooner.">
          <Input aria-label="Replay retention in days" type="number" min={1} max={365} value={value.replayRetentionDays} disabled={locked || !value.replayEnabled} onChange={event => onChange("replayRetentionDays", Math.min(365, Math.max(1, Number(event.target.value) || 30)))} className="w-24" />
        </SettingRow>
      </SettingGroup>
      <p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">Replays stay private to this workspace. Only members signed in to Ent can open one.</p>
    </div>
    <div className="flex flex-col gap-3">
      <SettingGroup title="Lens privacy">
        <SettingRow title="Masked selectors" description="One CSS selector per line. These elements are hidden in the screenshot and cannot be picked.">
          <textarea aria-label="Masked selectors" value={masks} disabled={locked} onChange={event => onMasks(event.target.value)} rows={4} placeholder="[data-private]&#10;.billing-total" className="w-full min-w-56 resize-none rounded-lg border border-border bg-background px-3 py-2 font-mono text-[12px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" />
        </SettingRow>
        <SettingRow title="Retention" description="How many days a capture is kept before it and its screenshot are deleted.">
          <Input aria-label="Retention in days" type="number" min={1} max={365} value={value.retentionDays} disabled={locked} onChange={event => onChange("retentionDays", Math.min(365, Math.max(1, Number(event.target.value) || 90)))} className="w-24" />
        </SettingRow>
      </SettingGroup>
      <p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">Details are self-declared and are not a verified sign-in.</p>
    </div>
  </>;
}
