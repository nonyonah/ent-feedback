import {replayRawLimit,type ReplayEvent} from './replay-privacy';

export class ReplayBuffer{
  private events:{event:ReplayEvent;bytes:number}[]=[];
  private bytes=2;
  private second=0;
  private mutations=0;
  unavailable=false;
  reason:'buffer-limit'|'mutation-limit'|'dom-limit'|'recorder-errors'|null=null;
  add(event:ReplayEvent){
    if(this.unavailable)return false;
    const second=Math.floor(event.timestamp/1000);if(second!==this.second){this.second=second;this.mutations=0;}
    if(event.type===3&&event.data?.source===0){for(const key of ['adds','removes','texts','attributes'])if(Array.isArray(event.data[key]))this.mutations+=event.data[key].length;}
    const bytes=new TextEncoder().encode(JSON.stringify(event)).length+1;
    this.events.push({event,bytes});this.bytes+=bytes;
    let start=-1;
    this.events.forEach((row,index)=>{if(row.event.type===2&&row.event.timestamp<=event.timestamp-30000)start=index;});
    if(start>0){const meta=this.events.slice(0,start).findLast(row=>row.event.type===4);const retained=this.events.slice(start);this.events=meta?[meta,...retained]:retained;this.bytes=this.events.reduce((sum,row)=>sum+row.bytes,2);}
    if(this.bytes>replayRawLimit||this.mutations>500||this.events.length>20000){this.reason=this.mutations>500?'mutation-limit':'buffer-limit';this.clear();this.unavailable=true;return false;}
    return true;
  }
  snapshot(){if(this.unavailable||!this.events.some(row=>row.event.type===2))return null;return this.events.map(row=>row.event);}
  clear(){this.events=[];this.bytes=2;}
}
