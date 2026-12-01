'use client';
import {DemoStage,DemoWindow,Filler} from './foundation';
import {Row} from './kit/parts/Row';
import {Button} from '@/components/ui/button';
import {ArrowLeftIcon,ArrowUpIcon} from '@/components/icons';
import type {Act} from './kit/act';
type Scene={arrived:boolean;open:boolean;draft:string;sent:boolean};
const initial:Scene={arrived:false,open:false,draft:'',sent:false};
const answer='Not yet. I’ve linked your request to our roadmap so you can follow its progress.';
async function script(a:Act<Scene>){
 a.mark('opening');await a.wait(650);await a.set({arrived:true});a.mark('incoming');await a.wait(900);await a.click('open-conversation');await a.set({open:true});await a.wait(350);
 await a.click('reply-field');await a.type('draft',answer,{interval:30});await a.wait(350);await a.click('send-reply');await a.set({sent:true,draft:''});a.mark('reply');await a.wait(1500);
 await a.click('resolve-conversation');await a.wait(400);await a.set({open:false});await a.wait(350);await a.set({arrived:false});await a.wait(250);await a.snap({sent:false});await a.move(a.layout==='compact'?{x:333,y:415}:{x:690,y:415});await a.wait(450);
}
export function CustomerConversationsDemo(){return <DemoStage width={720} height={440} compact={{below:620,width:358,height:480}} initial={initial} poster={{arrived:true,open:true,draft:'',sent:true}} script={script} className="ent-conversations" cursor={{at:{wide:{x:690,y:415},compact:{x:333,y:415}}}}>{s=><DemoWindow title="Conversations"><div className="ent-conversation-app" data-open={s.open}><div className="ent-inbox"><div className="ent-inbox-tabs">Inbox <span>Unassigned</span></div><div className="ent-incoming" data-visible={s.arrived}><div data-target="open-conversation"><Row pad={14} selected={s.open} title="Maya Chen" subtitle="Can I export my feedback?" meta={<span className="ent-unread"/>}/></div></div>{[0,1,2].map(i=><div className="ent-inbox-filler" key={i}><Filler width={i===1?'55%':'70%'}/><Filler width="85%"/></div>)}</div><div className="ent-conversation-panel" data-visible={s.open}><div className="ent-chat-head"><Button variant="ghost" size="icon-sm" tabIndex={-1} data-target="back-inbox"><ArrowLeftIcon className="size-4"/></Button><span>Maya Chen</span><Button tabIndex={-1} variant="outline" size="sm" data-target="resolve-conversation">Resolve</Button></div><div className="ent-message ent-message-in">Can I export my feedback?</div><div className="ent-message ent-message-out" data-visible={s.sent}>{answer}</div><div className="ent-reply-composer"><div data-target="reply-field" data-cursor="ibeam" data-typing>{s.draft||<span className="ent-muted">Reply to Maya…</span>}</div><Button size="icon-sm" tabIndex={-1} data-target="send-reply" aria-label="Send reply"><ArrowUpIcon className="size-4"/></Button></div></div></div></DemoWindow>}</DemoStage>;}
