import {lensLimits,ring,trimmed,type LensNetworkFailure} from './protocol';

export type CollectorSnapshot={consoleErrors:string[];networkFailures:LensNetworkFailure[]};
export type Collector={snapshot:()=>CollectorSnapshot;teardown:()=>void;broken:()=>boolean;failures:()=>number};
type Host=Window&typeof globalThis;

export function installCollector(target:Host,options={console:true,network:true}){
  const consoleErrors:string[]=[],networkFailures:LensNetworkFailure[]=[],restores:(()=>void)[]=[];
  let installed=true,errors=0;
  function teardown(){if(!installed)return;installed=false;for(const restore of restores.splice(0)){try{restore();}catch{}}}
  function guard(run:()=>void){if(!installed)return;try{run();}catch{if(++errors>=3)teardown();}}
  function note(value:unknown){const text=trimmed(value instanceof Error?value.message:String(value??''),lensLimits.errorLength);if(text)consoleErrors.push(text);if(consoleErrors.length>20)consoleErrors.shift();}
  function failure(method:string,url:string,status:number,started:number){
    const path=new URL(url,target.location.href).pathname;
    networkFailures.push({method:method.toUpperCase().slice(0,10),path:trimmed(path,lensLimits.requestLength),status,durationMs:Math.min(600000,Math.max(0,Date.now()-started))});
    if(networkFailures.length>20)networkFailures.shift();
  }
  if(options.console)guard(()=>{
    const original=target.console.error;
    const wrapped=(...args:unknown[])=>{guard(()=>note(args[0]));return original.apply(target.console,args);};
    target.console.error=wrapped;
    restores.push(()=>{if(target.console.error===wrapped)target.console.error=original;});
    const onError=(event:ErrorEvent)=>guard(()=>note(event.message));
    const onRejection=(event:PromiseRejectionEvent)=>guard(()=>note(event.reason));
    restores.push(()=>{target.removeEventListener('error',onError);target.removeEventListener('unhandledrejection',onRejection);});
    target.addEventListener('error',onError);target.addEventListener('unhandledrejection',onRejection);
  });
  if(options.network&&typeof target.fetch==='function')guard(()=>{
    const original=target.fetch;
    const wrapped:typeof fetch=async(input,init)=>{
      const started=Date.now();let method='GET',url='';
      guard(()=>{method=init?.method??(typeof input==='object'&&'method' in input?input.method:'GET');url=typeof input==='string'?input:input instanceof URL?input.href:input.url;});
      try{const response=await original.call(target,input,init);if(!response.ok)guard(()=>failure(method,url,response.status,started));return response;}
      catch(error){guard(()=>failure(method,url,0,started));throw error;}
    };
    target.fetch=wrapped;restores.push(()=>{if(target.fetch===wrapped)target.fetch=original;});
  });
  if(options.network&&target.XMLHttpRequest?.prototype)guard(()=>{
    const proto=target.XMLHttpRequest.prototype,originalOpen=proto.open,originalSend=proto.send;
    const metadata=new WeakMap<XMLHttpRequest,{method:string;url:string}>();
    const open=function(this:XMLHttpRequest,method:string,url:string|URL,...rest:unknown[]){const result=originalOpen.apply(this,[method,url,...rest] as never);guard(()=>{metadata.set(this,{method,url:String(url)});});return result;} as typeof proto.open;
    const send=function(this:XMLHttpRequest,...args:unknown[]){const started=Date.now();guard(()=>{const seen=metadata.get(this);this.addEventListener('loadend',()=>guard(()=>{if(seen&&(!this.status||this.status>=400))failure(seen.method,seen.url,this.status,started);}),{once:true});});return originalSend.apply(this,args as never);};
    proto.open=open;restores.push(()=>{if(proto.open===open)proto.open=originalOpen;});
    proto.send=send;restores.push(()=>{if(proto.send===send)proto.send=originalSend;});
  });
  guard(()=>{
    const reset=()=>guard(()=>{consoleErrors.length=0;networkFailures.length=0;});
    target.addEventListener('popstate',reset);restores.push(()=>target.removeEventListener('popstate',reset));
    if(!target.history)return;
    for(const name of ['pushState','replaceState'] as const){
      const original=target.history[name];
      const wrapped:History[typeof name]=function(...args){const result=original.apply(target.history,args);reset();return result;};
      target.history[name]=wrapped;restores.push(()=>{if(target.history[name]===wrapped)target.history[name]=original;});
    }
  });
  return {snapshot:()=>({consoleErrors:ring([...consoleErrors],20),networkFailures:ring([...networkFailures],20)}),teardown,broken:()=>!installed,failures:()=>errors} satisfies Collector;
}
