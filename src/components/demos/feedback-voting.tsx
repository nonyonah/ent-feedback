'use client';

import {DemoStage,DemoWindow,RequestRow,Filler} from './foundation';
import type {Act} from './kit/act';

type Scene={voted:boolean;ranked:boolean};
const initial:Scene={voted:false,ranked:false};
const poster:Scene={voted:true,ranked:true};
const rest={x:690,y:455};

async function script(a:Act<Scene>){
 a.mark('opening');await a.wait(1100);
 await a.click({at:'vote-dark',x:0.8,y:0.2});await a.set({voted:true});a.mark('vote');await a.wait(550);
 await a.set({ranked:true});a.mark('ranked');await a.wait(2600);
 await a.move({at:'vote-dark',x:0.8,y:0.2});await a.wait(350);
 await a.click({at:'vote-dark',x:0.8,y:0.2});await a.set({voted:false});await a.wait(500);
 await a.set({ranked:false});a.mark('undo');await a.wait(650);
 await a.move(a.layout==='compact'?{x:336,y:455}:rest);await a.wait(1100);
}

export function FeedbackVotingDemo(){
 return <DemoStage width={720} height={480} compact={{below:600,width:358,height:520}} initial={initial} poster={poster} script={script} cursor={{at:{wide:rest,compact:{x:336,y:455}}}}>
  {s=><DemoWindow title="Feature requests"><div className="ent-board-intro"><div>Help shape what’s next.</div><span>Vote for the ideas that matter to you.</span><span className="ent-sort">Most voted</span></div><div className="ent-voting-list">
   <div className="ent-vote-slot" style={{transform:`translateY(${s.ranked?100:0}px)`}}><RequestRow title="Custom email templates" votes={24} description="Make every message feel like us." target="vote-email" status="planned"/></div>
   <div className="ent-vote-slot" style={{transform:`translateY(${s.ranked?0:100}px)`}}><RequestRow title="Dark mode support" votes={s.voted?25:24} description="A little easier on the eyes." voted={s.voted} target="vote-dark"/></div>
   <div className="ent-vote-slot" style={{transform:'translateY(200px)'}}><RequestRow title="Keyboard shortcuts" votes={18} description="Keep the work moving." target="vote-shortcuts" status="in-progress"/></div>
   <div className="ent-vote-slot ent-bottom-filler" style={{transform:'translateY(300px)'}}><Filler/><Filler width="45%"/></div>
  </div></DemoWindow>}
 </DemoStage>;
}
