type Wake={stage:string;hops?:number};
export type SchedulerEnv={APP_ORIGIN:string;ENABLED:string;CRON_SECRET:string;ENQUEUE_TOKEN:string;JOBS:Queue<Wake>};
const stages=['lifecycleQueue','prepaidQueue','notifications','chat','lifecycle','trial','integrations','roadmap','changelog','weekly','classification','cleanup','workspaceFiles','chatUploads'];
const delivery=['notifications','chat','integrations','roadmap','trial'];
const nightly=['classification','changelog'];
const sweep=stages.filter(stage=>!delivery.includes(stage));
/** Delivery stages re-run every cycle, so their successor is only worth queueing when the work comes due inside one cycle; chaining past it stacks a chain per tick. */
const cycle=1800;
/** A successor that reaches ahead to a due time the daily schedule would miss is bounded, so a chain cannot renew itself indefinitely. One that just clears work the last run made progress on is not: draining a backlog stops when the work does. */
const maxHops=3;

/** Whether the run cleared at least one item, which is what makes another drain worth queueing. */
function madeProgress(result:unknown){
 const value=(result??{}) as Record<string,unknown>;
 return ['deleted','processed','queued','succeeded','published'].some(key=>Number(value[key])>0);
}

/** Seconds until the schedule itself next runs this stage, so a successor is queued only when it comes due sooner than the trigger already will. */
function nextRun(stage:string,from:Date){
 const at=new Date(Date.UTC(from.getUTCFullYear(),from.getUTCMonth(),from.getUTCDate(),stage==='weekly'?2:nightly.includes(stage)?1:3));
 if(stage==='weekly'){at.setUTCDate(at.getUTCDate()+(8-from.getUTCDay())%7);if(at.getTime()<=from.getTime())at.setUTCDate(at.getUTCDate()+7);}
 else if(at.getTime()<=from.getTime())at.setUTCDate(at.getUTCDate()+1);
 return (at.getTime()-from.getTime())/1000;
}

/** One trigger keeps the account inside Free's five-cron cap; the clock decides the work. */
export function stagesFor(date:Date){
 const selected=[...delivery];
 const hour=date.getUTCHours(),atHourStart=date.getUTCMinutes()<30,day=date.getUTCDay();
 if(hour===1&&atHourStart)selected.push(...nightly);
 if(day===1&&hour===2&&atHourStart)selected.push('weekly');
 if(hour===3&&atHourStart)selected.push(...sweep);
 return selected;
}

export function validMessage(value:unknown):value is Wake{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const {stage,hops}=value as {stage?:unknown;hops?:unknown};
 if(typeof stage!=='string'||!stages.includes(stage))return false;
 if(Object.keys(value).some(key=>key!=='stage'&&key!=='hops'))return false;
 return hops===undefined||typeof hops==='number'&&Number.isInteger(hops)&&hops>=0&&hops<=maxHops;
}

export async function callStage(env:SchedulerEnv,message:Wake,transport:typeof fetch=fetch){
 if(!validMessage(message))throw Error('Invalid stage');
 const origin=new URL(env.APP_ORIGIN);
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Invalid app origin');
 if(!env.CRON_SECRET||env.CRON_SECRET.length<32)throw Error('Missing maintenance secret');
 const response=await transport(new URL('/api/internal/notification-jobs',origin),{method:'POST',headers:{Authorization:`Bearer ${env.CRON_SECRET}`,'Content-Type':'application/json'},body:JSON.stringify({stage:message.stage}),redirect:'error',signal:AbortSignal.timeout(55000)});
 if(!response.ok){await response.body?.cancel();throw Error('Maintenance request failed');}
 const result=await response.json() as {stage?:string;retryAfterSeconds?:number|null;result?:unknown};
 const delay=result.retryAfterSeconds;
 if(result.stage!==message.stage||!(delay===null||typeof delay==='number'&&Number.isInteger(delay)&&delay>=30&&delay<=43200))throw Error('Invalid maintenance response');
 return {stage:message.stage,retryAfterSeconds:delay,result:result.result};
}

export async function scheduled(controller:Pick<ScheduledController,'cron'|'scheduledTime'>,env:SchedulerEnv){
 if(env.ENABLED!=='true')return;
 if(controller.cron!=='*/30 * * * *')throw Error('Unknown schedule');
 await env.JOBS.sendBatch(stagesFor(new Date(controller.scheduledTime)).map(stage=>({body:{stage}})));
}

export async function queue(batch:MessageBatch<unknown>,env:SchedulerEnv,transport:typeof fetch=fetch,now=new Date()){
 if(env.ENABLED!=='true'){batch.retryAll({delaySeconds:3600});return;}
 for(const message of batch.messages){
  if(!validMessage(message.body)){console.error('Invalid maintenance queue message');message.ack();continue;}
  try{
   const result=await callStage(env,message.body,transport);
   const stage=message.body.stage,delay=result.retryAfterSeconds,hops=message.body.hops??0;
   if(delay!==null&&delay<cycle&&madeProgress(result.result))await env.JOBS.send(hops?{stage,hops}:{stage},{delaySeconds:delay});
   else if(delay!==null&&!delivery.includes(stage)&&hops<maxHops&&delay<nextRun(stage,now))await env.JOBS.send({stage,hops:hops+1},{delaySeconds:delay});
   if(message.body.stage==='lifecycleQueue')await env.JOBS.send({stage:'lifecycle'});
   if(message.body.stage==='prepaidQueue')await env.JOBS.send({stage:'trial'});
   message.ack();
  }catch{console.error('Maintenance delivery deferred');message.retry({delaySeconds:300});}
 }
}

export async function enqueue(request:Request,env:SchedulerEnv){
 if(env.ENABLED!=='true')return new Response('Disabled',{status:503});
 const token=env.ENQUEUE_TOKEN;
 if(!token||token.length<32)return new Response('Not configured',{status:503});
 const digest=async(value:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
 const [expected,received]=await Promise.all([digest('Bearer '+token),digest(request.headers.get('authorization')??'')]);
 let mismatch=0;for(let i=0;i<expected.length;i++)mismatch|=expected[i]^received[i];
 if(mismatch)return new Response('Unauthorized',{status:401});
 if(request.method!=='POST'||new URL(request.url).pathname!=='/enqueue')return new Response('Not found',{status:404});
 const reader=request.body?.getReader();if(!reader)return new Response('Invalid message',{status:400});
 let text='',size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024){await reader.cancel();return new Response('Too large',{status:413});}text+=decoder.decode(value,{stream:true});}
 try{const message=JSON.parse(text+decoder.decode());if(!validMessage(message))return new Response('Invalid message',{status:400});await env.JOBS.send(message);return new Response(null,{status:202});}catch{return new Response('Enqueue failed',{status:503});}
}
