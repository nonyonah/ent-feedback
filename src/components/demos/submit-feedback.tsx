'use client';
import {DemoStage,DemoWindow,RequestRow} from './foundation';
import {Button} from '@/components/ui/button';
import type {Act} from './kit/act';
type Scene={form:boolean;title:string;sent:boolean};
const initial:Scene={form:false,title:'',sent:false};
async function script(a:Act<Scene>){
 a.mark('opening');await a.wait(900);await a.click('new-request');await a.set({form:true});a.mark('form');await a.wait(500);
 await a.click('request-title');await a.type('title','Export reports as CSV',{interval:65});await a.wait(450);await a.click('submit-request');
 await a.set({sent:true,form:false});a.mark('submitted');await a.wait(2600);
 await a.click('new-request');await a.set({form:true});await a.wait(500);await a.snap({sent:false,title:''});await a.wait(400);
 await a.click('cancel-request');await a.set({form:false});await a.wait(650);await a.move(a.layout==='compact'?{x:334,y:400}:{x:535,y:400});await a.wait(700);
}
export function SubmitFeedbackDemo(){return <DemoStage width={560} height={440} compact={{below:540,width:358,height:460}} initial={initial} poster={{form:false,title:'Export reports as CSV',sent:true}} script={script} className="ent-submit" cursor={{at:{wide:{x:535,y:400},compact:{x:334,y:400}}}}>{s=><DemoWindow title="Feature requests"><div className="ent-submit-head"><div>Have something in mind?</div><Button tabIndex={-1} size="sm" data-target="new-request">Submit feedback</Button></div><div className="ent-submit-list"><div className="ent-new-request" data-visible={s.sent}><RequestRow title="Export reports as CSV" votes={1} description="Shared just now by Maya" target="new-vote"/></div><div style={{transform:`translateY(${s.sent?100:0}px)`}} className="ent-shifting-request"><RequestRow title="Dark mode support" votes={25} description="A calmer workspace after hours." target="dark-vote"/></div></div><div className="ent-demo-overlay" data-visible={s.form}><div className="ent-submit-form"><div className="ent-pane-heading">Submit feedback</div><div className="ent-field-label">Title</div><div className="ent-demo-field" data-target="request-title" data-cursor="ibeam" data-typing>{s.title||<span className="ent-muted">Submission title</span>}</div><div className="ent-field-label">Details</div><div className="ent-form-detail">Download a report to share with my team.</div><div className="ent-form-actions"><Button tabIndex={-1} variant="ghost" size="sm" data-target="cancel-request">Cancel</Button><Button tabIndex={-1} size="sm" data-target="submit-request">Post</Button></div></div></div></DemoWindow>}</DemoStage>;}
