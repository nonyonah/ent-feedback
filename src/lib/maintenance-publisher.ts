import type {MaintenanceStage} from './maintenance-stages';

export async function publishMaintenanceWake(stage:MaintenanceStage,env:Record<string,string|undefined>,transport:typeof fetch=fetch){
 if(!env.MAINTENANCE_ENQUEUE_URL&&!env.MAINTENANCE_ENQUEUE_TOKEN)return false;
 try{
  const url=new URL(env.MAINTENANCE_ENQUEUE_URL??'');
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/enqueue'||url.search||url.hash||!env.MAINTENANCE_ENQUEUE_TOKEN||env.MAINTENANCE_ENQUEUE_TOKEN.length<32)throw Error('Invalid publisher configuration');
  const response=await transport(url,{method:'POST',headers:{Authorization:'Bearer '+env.MAINTENANCE_ENQUEUE_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({stage}),redirect:'error',signal:AbortSignal.timeout(2000)});
  await response.body?.cancel();
  if(response.status!==202)throw Error('Wake not accepted');
  return true;
 }catch{console.error('Maintenance wake not confirmed; database recovery required',{stage});return false;}
}
