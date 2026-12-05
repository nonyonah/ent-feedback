import {record} from '@rrweb/record';
import {ReplayBuffer} from './replay-buffer';
import {maskingProfile,recorderVersion,scrubReplayEvent} from './replay-privacy';

type Host=Window&{__entLensReplay?:{start:(masks:string[])=>void;snapshot:()=>{events:unknown[];recorderVersion:string;maskingProfile:string}|null;stop:()=>void}};
let buffer=new ReplayBuffer(),stopRecording:(()=>void)|undefined,timer:ReturnType<typeof setInterval>|undefined,observer:MutationObserver|undefined,errors=0;
function stop(){observer?.disconnect();observer=undefined;try{stopRecording?.();}catch{}stopRecording=undefined;clearInterval(timer);buffer.clear();if(buffer.unavailable)window.dispatchEvent(new CustomEvent('ent:lens-replay-unavailable',{detail:{reason:buffer.reason??'recorder-errors'}}));}
function styleNodes(event:Record<string,unknown>){
  let count=0;
  function visit(node:Record<string,unknown>,depth=0){
    if(++count>10000||depth>100){buffer.unavailable=true;buffer.reason='dom-limit';stop();throw new RangeError('Replay DOM limit');}
    if(node.type===2){const original=record.mirror.getNode(node.id as number);if(original instanceof Element){const style=getComputedStyle(original);node.attributes={...node.attributes as object,style:['display','position','width','height','padding','margin','gap','flex-direction','align-items','justify-content','box-sizing','font-size','font-family','line-height','letter-spacing','text-align','text-transform','color','background-color','background-image','border-width','border-color','border-style','border-radius','box-shadow','opacity','transform'].map(key=>key+':'+style.getPropertyValue(key)).join(';')};}}
    for(const child of (node.childNodes??[]) as Record<string,unknown>[])visit(child,depth+1);
  }
  const data=event.data as Record<string,unknown>|undefined;
  if(event.type===2)visit(data!.node as Record<string,unknown>);
  if(event.type===3&&data?.source===0){const changes=['adds','removes','texts','attributes'].reduce((sum,key)=>sum+((data[key]??[]) as unknown[]).length,0);if(changes>500)throw new RangeError('Replay mutation limit');for(const added of (data.adds??[]) as {node:Record<string,unknown>}[])visit(added.node);for(const attr of (data.attributes??[]) as {id:number;attributes:Record<string,unknown>}[]){const original=record.mirror.getNode(attr.id);if(original instanceof Element){const style=getComputedStyle(original);attr.attributes.style=['display','position','width','height','color','background-color','transform'].map(key=>key+':'+style.getPropertyValue(key)).join(';');}}}
}
function start(masks:string[]){
  if(stopRecording)return;
  try{
    for(const selector of masks)document.querySelector(selector);
    buffer=new ReplayBuffer();errors=0;
    const tree=document.createTreeWalker(document.documentElement);let nodes=0;while(tree.nextNode())if(++nodes>10000)throw new RangeError('Replay DOM limit');
    let second=0,mutations=0;
    observer=new MutationObserver(records=>{
      try{
        const current=Math.floor(Date.now()/1000);if(current!==second){second=current;mutations=0;}
        for(const mutation of records){mutations+=1+mutation.removedNodes.length;for(const node of mutation.addedNodes){if(mutations>500)break;const added=document.createTreeWalker(node);mutations++;while(mutations<=500&&added.nextNode())mutations++;}if(mutations>500){buffer.unavailable=true;buffer.reason='mutation-limit';stop();return;}}
      }catch{if(++errors>=3){buffer.unavailable=true;stop();}}
    });
    observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
    stopRecording=record({emit:event=>{try{styleNodes(event as unknown as Record<string,unknown>);const safe=scrubReplayEvent(event);if(safe&&!buffer.add(safe))stop();}catch(error){if(error instanceof RangeError||++errors>=3){buffer.unavailable=true;buffer.reason=error instanceof RangeError?(error.message.includes('mutation')?'mutation-limit':'dom-limit'):'recorder-errors';stop();}}},maskAllInputs:true,maskTextSelector:'[data-ent-mask]',blockSelector:['img','video','canvas','iframe','svg','input','textarea','select','[contenteditable]','[data-ent-mask]','#ent-feedback-widget','#ent-lens-overlay',...masks].join(','),recordCanvas:false,recordCrossOriginIframes:false,inlineStylesheet:false,collectFonts:false,checkoutEveryNth:100,errorHandler:()=>{if(++errors>=3){buffer.unavailable=true;stop();}return true;}});
    if(buffer.unavailable){stop();return;}
    timer=setInterval(()=>{try{record.takeFullSnapshot(true);}catch{if(++errors>=3){buffer.unavailable=true;stop();}}},5000);
  }catch(error){buffer.unavailable=true;buffer.reason=error instanceof RangeError?'dom-limit':'recorder-errors';stop();}
}
(window as Host).__entLensReplay={start,stop,snapshot:()=>{if(!stopRecording||buffer.unavailable)return null;try{record.addCustomEvent('ent:report',{});const events=buffer.snapshot();return events?{events,recorderVersion,maskingProfile}:null;}catch{return null;}}};
window.addEventListener('pagehide',stop);
