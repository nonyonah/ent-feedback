import 'server-only';
import {after} from 'next/server';
import {cache} from 'react';
import {publishMaintenanceWake} from '@/lib/maintenance-publisher';
import type {MaintenanceStage} from '@/lib/maintenance-stages';

const requestStages=cache(()=>new Set<MaintenanceStage>());
export function wakeMaintenance(stage:MaintenanceStage){
 if(!process.env.MAINTENANCE_ENQUEUE_URL&&!process.env.MAINTENANCE_ENQUEUE_TOKEN)return;
 try{
  const stages=requestStages();
  if(stages.has(stage))return;
  stages.add(stage);
  after(async()=>{await publishMaintenanceWake(stage,process.env);});
 }catch{console.error('Maintenance wake registration failed; database recovery required',{stage});}
}
