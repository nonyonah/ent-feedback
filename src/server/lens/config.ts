import {z} from 'zod';

export const lensSettingsInput=z.object({
  enabled:z.boolean(),
  screenshotEnabled:z.boolean(),
  consoleEnabled:z.boolean(),
  networkEnabled:z.boolean(),
  replayEnabled:z.boolean().optional(),
  replayDefaultChecked:z.boolean().optional(),
  replayRetentionDays:z.number().int().min(1).max(365).optional(),
  maskSelectors:z.array(z.string().trim().min(1).max(200)).max(50),
  retentionDays:z.number().int().min(1).max(365),
});

type Settings={enabled:boolean;screenshotEnabled:boolean;consoleEnabled:boolean;networkEnabled:boolean;replayEnabled:boolean;maskSelectors:string[]};

export function publicLensConfig(flag:boolean,settings?:Settings){
  const enabled=flag&&Boolean(settings?.enabled);
  return {lens:enabled,screenshot:enabled&&Boolean(settings?.screenshotEnabled),console:enabled&&Boolean(settings?.consoleEnabled),network:enabled&&Boolean(settings?.networkEnabled),replay:enabled&&Boolean(settings?.replayEnabled),mask_selectors:enabled?settings!.maskSelectors:[]};
}
