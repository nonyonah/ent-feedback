'use client';

import type {ReactNode} from 'react';
import {Stage,type StageProps,type LookTokens} from './kit/stage';
import {Window} from './kit/window';
import {Row} from './kit/parts/Row';
import {useLook} from './kit/looks';
import {Roll} from './kit/motion/Roll';
import {Button} from '@/components/ui/button';
import {CaretUpIcon,ChatCircleIcon} from '@/components/icons';
import {StatusLabel} from '@/components/feedback/status-label';
import type {FeedbackStatus} from '@/lib/feedback-data';
import './demos.css';

const tokens:LookTokens={
 '--ss-font':'var(--font-sans)',
 '--ss-canvas':'var(--background)',
 '--ss-surface':'var(--card)',
 '--ss-chrome':'var(--background)',
 '--ss-well':'var(--control-quiet)',
 '--ss-line':'var(--border)',
 '--ss-text':'var(--muted-foreground)',
 '--ss-text-strong':'var(--foreground)',
 '--ss-text-faint':'var(--muted-foreground)',
 '--ss-accent':'var(--primary)',
 '--ss-radius-md':'8px',
 '--ss-radius-lg':'10px',
 '--ss-shadow-window':'0 8px 28px color-mix(in srgb,var(--foreground) 5%,transparent)',
};

export function DemoStage<S extends object>(props:StageProps<S>){
 return <Stage {...props} tokens={tokens} fidelity="standard" palette="mono" className={'ent-demo '+(props.className??'')}/>;
}
export function DemoWindow({children,title='Feedback',className=''}:{children:ReactNode;title?:string;className?:string}){
 const {layout}=useLook();
 const content=<><div className="ent-demo-toolbar"><strong>{title}</strong><span>Acme workspace</span></div>{children}</>;
 return layout==='compact'?<div className={'ent-demo-mobile '+className}>{content}</div>:<Window title="Ent Feedback" lights="grey" className={'ent-demo-window '+className}>{content}</Window>;
}
export function DemoVote({votes,voted=false,target}:{votes:number;voted?:boolean;target:string}){
 return <Button tabIndex={-1} aria-label={voted?'Remove your vote':'Upvote request'} aria-pressed={voted} data-target={target} data-cursor="pointer" variant="outline" className={'ent-demo-vote '+(voted?'ent-demo-vote-on':'')}><CaretUpIcon className="size-4"/><Roll>{String(votes)}</Roll></Button>;
}
export function RequestRow({title,votes,description,status='open',voted=false,target='vote'}:{title:string;votes:number;description:string;status?:FeedbackStatus;voted?:boolean;target?:string}){
 return <Row pad={16} className="ent-request-row" lead={<DemoVote votes={votes} voted={voted} target={target}/>} title={<span>{title}</span>} subtitle={<span>{description}</span>}><span className="ent-row-meta"><StatusLabel status={status}/><span className="ent-comments"><ChatCircleIcon className="size-3"/>3</span></span></Row>;
}
export function Filler({width='70%'}:{width?:string}){return <span aria-hidden="true" className="ent-filler" style={{width}}/>;}
