export const maintenanceStages=['lifecycleQueue','prepaidQueue','notifications','chat','lifecycle','trial','integrations','roadmap','changelog','weekly','classification','cleanup','workspaceFiles','chatUploads'] as const;
export type MaintenanceStage=typeof maintenanceStages[number];
export function parseMaintenanceStage(value:unknown):MaintenanceStage{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Expected a stage object');
 const input=value as Record<string,unknown>;
 if(Object.keys(input).length!==1||typeof input.stage!=='string'||!maintenanceStages.includes(input.stage as MaintenanceStage))throw Error('Unknown maintenance stage');
 return input.stage as MaintenanceStage;
}
export function maintenanceProgress(result:unknown){
 const value=(result??{}) as Record<string,unknown>,ai=(value.ai??{}) as Record<string,unknown>;
 return ['queued','processed','deleted','succeeded','sent','accepted','suppressed','published'].some(key=>Number(value[key])>0)||Number(ai.processed)>0;
}
