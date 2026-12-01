'use client';

import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Button} from '@/components/ui/button';
import {StillContext} from './kit/reduced-motion';
import {installVirtualClock} from './kit/clock';
import {createPlayback,createFrameDriver} from './kit/playback';
import {FeedbackVotingDemo} from './feedback-voting';
import {SubmitFeedbackDemo} from './submit-feedback';
import {ProductRoadmapDemo} from './product-roadmap';
import {CustomerConversationsDemo} from './customer-conversations';
import {EmbeddedWidgetDemo} from './embedded-widget';
import {SlackIntegrationDemo} from './slack-integration';
import {ManageFeedbackDemo} from './manage-feedback';

export const demos=[
 {id:'voting',title:'Collect and prioritize feedback',Component:FeedbackVotingDemo,description:'One vote makes customer demand visible.',height:560},
 {id:'submit',title:'Submit feedback',Component:SubmitFeedbackDemo,description:'An idea becomes a request on your board.',height:460},
 {id:'roadmap',title:'Product roadmaps',Component:ProductRoadmapDemo,description:'Move a feature to Shipped and confirm the update.',height:440},
 {id:'conversations',title:'Customer conversations',Component:CustomerConversationsDemo,description:'A customer question meets a thoughtful human reply.',height:480},
 {id:'widget',title:'Embedded widget',Component:EmbeddedWidgetDemo,description:'Feedback without leaving your product.',height:520},
 {id:'slack',title:'Slack integration',Component:SlackIntegrationDemo,description:'A new request reaches the team’s feedback channel.',height:480},
 {id:'manage',title:'Manage customer feedback',Component:ManageFeedbackDemo,description:'Turn an open request into a planned improvement.',height:460},
] as const;

function ScenePlayer({id,capture}:{id:string;capture:boolean}){
 const demo=demos.find(item=>item.id===id)??demos[0];
 const [ready,setReady]=useState(capture),[reduced,setReduced]=useState(false),[replay,setReplay]=useState(0);
 const nativeRef=useRef<{request:typeof requestAnimationFrame;cancel:typeof cancelAnimationFrame;now:()=>number}|null>(null);
 useEffect(()=>{
  if(capture)return;
  nativeRef.current??={request:window.requestAnimationFrame.bind(window),cancel:window.cancelAnimationFrame.bind(window),now:performance.now.bind(performance)};
  const native=nativeRef.current;
  const clock=installVirtualClock();
  const playback=createPlayback(clock,{now:native.now,hidden:()=>document.hidden,onFrame:()=>{},onError:error=>console.error(error)});
  const driver=createFrameDriver({running:playback.isPlaying,tick:playback.tick,request:native.request,cancel:native.cancel});
  playback.set({visible:true});
  const receive=(event:MessageEvent)=>{
   if(event.origin!==location.origin||event.source!==parent)return;
   if(event.data?.type==='ent-demo-play'){playback.set({playing:event.data.playing});driver.sync();}
   if(event.data?.type==='ent-demo-replay'){setReplay(value=>value+1);playback.set({playing:true});driver.sync();}
   if(event.data?.type==='ent-demo-reduced'){setReduced(Boolean(event.data.reduced));playback.set({playing:!event.data.reduced});void playback.place();driver.sync();}
  };
  const visible=()=>{playback.set({visible:!document.hidden});driver.sync();};
  window.addEventListener('message',receive);document.addEventListener('visibilitychange',visible);
  const mounted=native.request(()=>{setReady(true);driver.sync();});
  return()=>{native.cancel(mounted);driver.dispose();window.removeEventListener('message',receive);document.removeEventListener('visibilitychange',visible);};
 },[capture]);
 useEffect(()=>{if(ready&&!capture)window.parent.postMessage({type:'ent-demo-ready'},location.origin);},[ready,capture]);
 const Component=demo.Component;
 return <div className="ent-scene-root" aria-label={demo.title}>{ready&&<StillContext.Provider value={reduced}><Component key={replay}/></StillContext.Provider>}</div>;
}

const subscribe=()=>()=>{};
export function DemoShowcase(){
 const queryString=useSyncExternalStore(subscribe,()=>location.search,()=>null);
 const query=queryString===null?null:new URLSearchParams(queryString);
 const [selected,setSelected]=useState('voting'),[playing,setPlaying]=useState(true),[reduced,setReduced]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const send=(data:object)=>frame.current?.contentWindow?.postMessage(data,location.origin);
 useEffect(()=>{
  const ready=(event:MessageEvent)=>{if(event.origin===location.origin&&event.source===frame.current?.contentWindow&&event.data?.type==='ent-demo-ready'){send({type:'ent-demo-play',playing});send({type:'ent-demo-reduced',reduced});}};
  window.addEventListener('message',ready);return()=>window.removeEventListener('message',ready);
 },[playing,reduced]);
 if(!query)return null;
 if(query.has('scene'))return <ScenePlayer id={query.get('scene')!} capture={query.has('capture')}/>;
 const demo=demos.find(item=>item.id===selected)!;
 return <main className="ent-showcase mx-auto w-full max-w-5xl px-4 py-10"><div className="text-xs text-muted-foreground">Ent / Product demonstrations</div><h1 className="mt-3 text-3xl font-semibold tracking-tight">A closer look at the product.</h1><p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">Seven independent scenes, built from Ent’s real visual language. Fictional customer data. No live product requests.</p><div role="tablist" aria-label="Product demonstrations" className="mt-8 flex flex-wrap gap-2">{demos.map((item,index)=><Button key={item.id} role="tab" aria-selected={item.id===selected} variant={item.id===selected?'secondary':'ghost'} size="sm" onClick={()=>{setSelected(item.id);setPlaying(true);}}>{String(index+1).padStart(2,'0')} {item.title}</Button>)}</div><section className="mt-8" aria-label={demo.title}><div className="mb-5 flex flex-wrap items-center gap-2"><h2 className="mr-auto text-lg font-medium">{demo.title}</h2><Button size="sm" variant="outline" onClick={()=>{send({type:'ent-demo-replay'});setPlaying(true);}}>Replay</Button><Button size="sm" variant="outline" disabled={reduced} aria-pressed={!playing} onClick={()=>{send({type:'ent-demo-play',playing:!playing});setPlaying(!playing);}}>{playing?'Pause':'Resume'}</Button><Button size="sm" variant="outline" aria-pressed={reduced} onClick={()=>{send({type:'ent-demo-reduced',reduced:!reduced});setReduced(!reduced);setPlaying(reduced);}}>Reduced motion</Button></div><iframe ref={frame} key={selected} src={'?scene='+selected} title={demo.title+' animated preview'} className="w-full border-0" style={{height:demo.height+24}}/><p className="mt-3 text-sm text-muted-foreground">{demo.description}</p></section><p className="mt-8 text-xs text-muted-foreground">Review controls are outside the stage. Nothing has been added to the landing page.</p></main>;
}
