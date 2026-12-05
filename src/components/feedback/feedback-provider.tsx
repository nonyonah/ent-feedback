"use client";
import {emitWidgetAnalytics} from '@/lib/widget-analytics';
import {mergeFeedbackItem} from '@/lib/merge-feedback';

import * as React from 'react';
import {usePathname} from 'next/navigation';
import {useUser} from '@clerk/nextjs';
import {useProject} from '@/components/feedback/project-provider';
import {loadFeedbackActivityAction,loadFeedbackAction,loadWorkspaceFeedbackAction,mutateFeedbackAction,type FeedbackCommand} from '@/server/actions/feedback';
import {getTrendingIds} from '@/lib/feedback-sort';
import {createMutationQueue} from '@/lib/mutation-queue';
import {createFeedbackUploader} from '@/lib/feedback-uploads';
import {rememberVisitorToken,visitorToken} from '@/lib/visitor-token';
import {toastManager} from '@/components/ui/toast';
import type {FeedbackItemData,FeedbackStatus,FeedbackCategory} from '@/lib/feedback-data';

type MutationData=Extract<Awaited<ReturnType<typeof mutateFeedbackAction>>,{ok:true}>['data'];
type NewFeedbackInput={conversation?:{id:string;token?:string;messageId?:string};category?:FeedbackCategory;title:string;description:string;images?:string[];email?:string;name?:string;channel?:'board'|'widget';source?:'widget'|'board'|'roadmap'};
type FeedbackContextValue={
 trendingIds:ReadonlySet<string>;items:FeedbackItemData[];loading:boolean;error:string;pending:boolean;retry:()=>void;
 loadMoreActivity:(id:string)=>Promise<void>;
 vote:(id:string)=>void;
 toggleFollow:(id:string)=>Promise<void>;
 addFeedback:(input:NewFeedbackInput)=>Promise<FeedbackItemData>;
 addComment:(id:string,body:string,images?:string[],parentCommentId?:string)=>Promise<void>;
 toggleCommentLike:(id:string,commentId:string)=>void;
 updateStatus:(id:string,status:FeedbackStatus)=>void;
 deleteItem:(id:string)=>Promise<void>;
 archiveItem:(id:string,archived:boolean)=>Promise<void>;
 removeItems:(ids:string[])=>void;
 updateItem:(id:string,patch:Partial<FeedbackItemData>)=>void;
 updateCategory:(id:string,category:FeedbackCategory)=>Promise<void>;
 classify:(id:string,category:FeedbackCategory,tagIds:string[])=>Promise<void>;
};
const FeedbackContext=React.createContext<FeedbackContextValue|null>(null);
const isId=(value:string)=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
export function FeedbackProvider({children}:{children:React.ReactNode}){
 const {project,boards,activeBoard,workspaceReady,publicUser}=useProject();const {user,isLoaded}=useUser();
  const pathname=usePathname();const workspaceInbox=pathname.startsWith('/dashboard');const interactionSource=pathname.includes('/roadmap')?'roadmap':pathname.startsWith('/embed')?'widget':'board';
 const wid=project.id,bid=activeBoard?.id??'';const key=wid+':'+(workspaceInbox?'inbox':bid)+':'+(user?.id??'guest');
 const valid=pathname!=="/"&&pathname!=="/landing-v2"&&workspaceReady&&(!workspaceInbox||isLoaded)&&isId(wid)&&isId(bid);
 const [snapshot,setSnapshot]=React.useState<{key:string;items:FeedbackItemData[]}>({key:'',items:[]});
 const [failure,setFailure]=React.useState<{key:string;message:string}>({key:'',message:''});
 const uploader=React.useRef<ReturnType<typeof createFeedbackUploader>|null>(null);
 if(uploader.current === null){uploader.current=createFeedbackUploader();}
 const retries=React.useRef(new Map<string,string>());
 const queue=React.useRef(createMutationQueue());
 const queued=React.useRef(new Map<string,Promise<MutationData>>());
 const queuedCount=React.useRef(0);
 const [pending,setPending]=React.useState(false);const busy=React.useRef(false);const token=React.useRef<string|undefined>(undefined);const scope=React.useRef(key);const generation=React.useRef(0);
 React.useLayoutEffect(()=>{scope.current=key;},[key]);
 const items=snapshot.key===key?snapshot.items.filter(item=>!item.boardId||boards.some(board=>board.id===item.boardId)):[];
 const failureMessage=failure.key===key?failure.message:'';
 const error=snapshot.key===key?'':failureMessage;
 const loading=valid&&snapshot.key!==key&&!error;
 const readBoardId=workspaceInbox?'':bid;
  const reload=React.useCallback(async(cancelled:()=>boolean=()=>false)=>{
   if(!valid)return;const version=++generation.current;
   // Present one stable visitor token so parallel loads resolve to a single
   // guest identity instead of creating one per request.
   const saved=visitorToken(wid);
   try{
    let cursor:string|undefined;const all:FeedbackItemData[]=[];let guestToken:string|undefined;
    do{const page=await (workspaceInbox?loadWorkspaceFeedbackAction(wid,cursor):loadFeedbackAction(wid,readBoardId,saved,cursor));if(cancelled()||busy.current||scope.current!==key||generation.current!==version)return;if(!page.ok)throw Error(page.error.message);all.push(...page.data.items);guestToken=page.data.guestToken??guestToken;cursor=page.data.nextCursor??undefined;}while(cursor);
    const result={ok:true as const,data:{items:all,guestToken}};
    if(cancelled()||busy.current||scope.current!==key||generation.current!==version)return;
    token.current=result.data.guestToken??saved;
    rememberVisitorToken(wid,result.data.guestToken);
    setFailure({key,message:''});setSnapshot(previous=>({key,items:result.data.items.map(next=>mergeFeedbackItem(previous.key===key?previous.items.find(old=>old.id===next.id):undefined,next))}));
   }catch(error){if(!cancelled()&&scope.current===key&&generation.current===version)setFailure({key,message:error instanceof Error?error.message:'Feedback could not be loaded. Try again.'});}
  },[valid,key,wid,readBoardId,workspaceInbox]);
 React.useEffect(()=>{
  const controller=new AbortController();
  // Skip an already-cleaned-up Strict Mode pass before starting visitor bootstrap.
  queueMicrotask(()=>{if(!controller.signal.aborted)void reload(()=>controller.signal.aborted);});
  return()=>controller.abort();
 },[reload]);
 React.useEffect(()=>{
  const refresh=()=>{if(!busy.current&&document.visibilityState==='visible')void reload();};
  window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
  const changed=(event:Event)=>{if(event instanceof StorageEvent?event.key==='ent-feedback-updated:'+wid:(event as CustomEvent).detail===wid)refresh();};
  window.addEventListener('storage',changed);window.addEventListener('ent-feedback-updated',changed);
  let lastActivity=Date.now();const active=()=>{lastActivity=Date.now();};
  for(const type of ['pointerdown','keydown','wheel'] as const)window.addEventListener(type,active,{passive:true});
  const timer=window.setInterval(()=>{if(Date.now()-lastActivity<300000)refresh();},60000);
  return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('storage',changed);window.removeEventListener('ent-feedback-updated',changed);for(const type of ['pointerdown','keydown','wheel'] as const)window.removeEventListener(type,active);window.clearInterval(timer);};
 },[reload,wid]);
 function retry(){setFailure({key,message:''});void reload();}
 function mutate(input:FeedbackCommand):Promise<MutationData>{
  const fingerprint=key+(input.type==='create'?':'+bid:'')+JSON.stringify(input),existing=queued.current.get(fingerprint);
  if(existing)return existing;
  queuedCount.current++;setPending(true);
  const task=queue.current.run(async()=>{
   if(scope.current!==key)throw Error('The workspace changed. Return to the original workspace to try again.');
   return executeMutation(input);
  }).finally(()=>{queued.current.delete(fingerprint);queuedCount.current--;setPending(queuedCount.current>0);});
  queued.current.set(fingerprint,task);
  return task;
 }
 async function executeMutation(input:FeedbackCommand){
  if(!valid||snapshot.key!==key)throw Error('Wait for this board to load, then try again.');
  const targetBoard=input.type==='create'?bid:items.find(item=>item.id===input.id)?.boardId??bid;
  const fingerprint=key+(input.type==='create'?':'+bid:'')+JSON.stringify(input);
  let command=input;
  if(input.type==='create'||input.type==='comment'){
   const requestId=retries.current.get(fingerprint)??crypto.randomUUID();
   retries.current.set(fingerprint,requestId);
   if(retries.current.size>20)retries.current.delete(retries.current.keys().next().value!);
   command={...input,requestId};
  }
  busy.current=true;generation.current++;
  try{
   if(command.type==='create'||command.type==='comment'){const images=await uploader.current!.upload(command.images,{workspaceId:wid,boardId:targetBoard,actorKey:key+":"+command.requestId,guestToken:token.current});if(scope.current!==key)throw Error('The board changed. Return to your draft to submit it.');command={...command,images};}
   const result=await new Promise<Awaited<ReturnType<typeof mutateFeedbackAction>>>((resolve,reject)=>React.startTransition(async()=>{try{resolve(await mutateFeedbackAction(wid,targetBoard,command,token.current,workspaceInbox));}catch(error){reject(error);}}));
   if(!result.ok)throw Error(Object.values(result.error.fieldErrors??{})[0]?.[0]??result.error.message);
    retries.current.delete(fingerprint);
    if(command.type==='create'||command.type==='comment')uploader.current!.clear({workspaceId:wid,boardId:targetBoard,actorKey:key+':'+command.requestId});
   const reaction=command.type==='reaction'?command:undefined;
   if(scope.current===key)setSnapshot(previous=>({key,items:[...previous.items.filter(item=>item.id!==result.data.deletedId&&!result.data.items.some(next=>next.id===item.id)),...result.data.items.map(next=>{const old=previous.items.find(item=>item.id===next.id);const merged=mergeFeedbackItem(old,next);if(reaction&&!next.comments.some(c=>c.id===reaction.commentId))merged.comments=merged.comments.map(comment=>comment.id===reaction.commentId?{...comment,liked:reaction.active,likes:Math.max(0,(comment.likes??0)+(comment.liked===reaction.active?0:reaction.active?1:-1))}:comment);return merged;})]}));
   try{localStorage.setItem('ent-feedback-updated:'+wid,crypto.randomUUID());}catch{}
   window.dispatchEvent(new CustomEvent('ent-feedback-updated',{detail:wid}));
   if(interactionSource==='widget'){if(command.type==='create')emitWidgetAnalytics('feedback_submitted',targetBoard);else if(command.type==='vote'&&command.active)emitWidgetAnalytics('vote_cast',targetBoard);else if(command.type==='comment')emitWidgetAnalytics('comment_submitted',targetBoard);}
   return result.data;
  }finally{busy.current=false;}
 }
 function report(operation:Promise<unknown>,title='Change wasn’t saved'){void operation.catch(error=>toastManager.add({title,description:error instanceof Error?error.message:'Try again.',type:'error'}));}
 async function addFeedback(input:NewFeedbackInput){
  const result=await mutate({type:'create',conversation:input.conversation,category:input.category,channel:input.channel,source:input.source??(input.channel==='widget'?'widget':'board'),title:input.title,description:input.description,name:input.name,email:input.email,anonymous:!publicUser,images:input.images});
  const created=result.items.find(item=>item.id===result.createdId);if(!created)throw Error('Feedback was saved. Refresh the board to view it.');return created;
 }
 async function loadMoreActivity(id:string){const item=items.find(item=>item.id===id);if(!item)return;const result=await loadFeedbackActivityAction(wid,item.boardId??bid,id,token.current,item.nextCommentCursor??undefined,item.nextHistoryCursor??undefined);if(!result.ok)throw Error(result.error.message);if(scope.current!==key)return;const next=result.data.items[0];if(next)setSnapshot(previous=>({...previous,items:previous.items.map(current=>current.id!==id?current:{...current,comments:item.nextCommentCursor?[...new Map([...current.comments,...next.comments].map(c=>[c.id,c])).values()]:current.comments,statusHistory:item.nextHistoryCursor?[...new Map([...(current.statusHistory??[]),...(next.statusHistory??[])].map(e=>[e.id,e])).values()]:current.statusHistory,nextCommentCursor:item.nextCommentCursor?next.nextCommentCursor:current.nextCommentCursor,nextHistoryCursor:item.nextHistoryCursor?next.nextHistoryCursor:current.nextHistoryCursor})}));}
 const value:FeedbackContextValue={loadMoreActivity,trendingIds:getTrendingIds(items),items,loading,error,pending,retry,
   vote:id=>{const item=items.find(item=>item.id===id);if(item)report(mutate({type:'vote',id,active:!item.voted,source:interactionSource}),'Vote wasn’t saved');},
  toggleFollow:async id=>{const item=items.find(item=>item.id===id);if(item)await mutate({type:'follow',id,active:!item.following});},
   addFeedback,addComment:async(id,body,images,parentCommentId)=>{await mutate({type:'comment',id,body,images,parentCommentId,source:interactionSource});},
  toggleCommentLike:(id,commentId)=>{const comment=items.find(item=>item.id===id)?.comments.find(comment=>comment.id===commentId);if(comment)report(mutate({type:'reaction',id,commentId,active:!comment.liked}),'Reaction wasn’t saved');},
  updateStatus:(id,status)=>report(mutate({type:'status',id,status}),'Status wasn’t updated'),
   removeItems:ids=>{const gone=new Set(ids);setSnapshot(previous=>({...previous,items:previous.items.filter(item=>!gone.has(item.id))}));},
   updateItem:(id,patch)=>setSnapshot(previous=>({...previous,items:previous.items.map(item=>item.id===id?{...item,...patch}:item)})),
  updateCategory:async(id,category)=>{await mutate({type:'category',id,category});},
  classify:async(id,category,tagIds)=>{await mutate({type:'classification',id,category,tagIds});},
  deleteItem:async id=>{await mutate({type:'delete',id});},
  archiveItem:async(id,archived)=>{await mutate({type:'archive',id,archived});},
 };
 return <FeedbackContext.Provider value={value}>{valid&&failureMessage&&<div role={snapshot.key===key?"status":"alert"} className="flex flex-wrap items-center justify-center gap-3 border-b border-border px-4 py-3 text-sm"><span>{snapshot.key===key?"Couldn’t refresh feedback. Showing the last saved version. ":""}{failureMessage}</span><button type="button" disabled={pending} className="rounded-md underline underline-offset-4 focus-visible:outline-2" onClick={retry}>Retry loading feedback</button></div>}{children}</FeedbackContext.Provider>;
}
export function useFeedback(){const context=React.useContext(FeedbackContext);if(!context)throw Error('useFeedback must be used within a FeedbackProvider.');return context;}
