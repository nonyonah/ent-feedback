export const recorderVersion='2.2.2';
export const maskingProfile='lens-redacted-v2';
export const replayRawLimit=4*1024*1024;
export const replayCompressedLimit=2000000;
export type ReplayEvent={type:number;timestamp:number;data?:Record<string,unknown>};
const tags=new Set('html head body div span p main section article header footer nav aside h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tr td th button label input textarea select option form a b i strong em small br hr pre code details summary'.split(' '));
/**
 * Every declaration the recorder copies off getComputedStyle. A replay paints
 * from these alone, so anything that positions a box has to be here: leaving out
 * a shorthand or a min/max bound is what turns a page into a pile of text.
 */
export const replayStyleProperties='display position float clear visibility inset top right bottom left z-index box-sizing width height min-width min-height max-width max-height aspect-ratio margin padding gap row-gap column-gap flex flex-direction flex-wrap flex-grow flex-shrink flex-basis order align-content align-items align-self justify-content justify-items justify-self grid-template-columns grid-template-rows grid-auto-flow grid-column grid-row overflow overflow-x overflow-y object-fit object-position font-family font-size font-weight font-style line-height letter-spacing word-spacing text-align text-transform text-decoration-line white-space text-overflow overflow-wrap word-break vertical-align list-style-type color background-color background-image background-position background-size background-repeat border-width border-style border-color border-radius outline-style box-shadow opacity transform transform-origin filter mix-blend-mode'.split(' ');
const properties=new Set(replayStyleProperties);
const number=(value:unknown,min=-10000000,max=1000000000000000)=>{if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('Invalid replay number');return value;};
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid replay object');return value as Record<string,unknown>;};
const array=(value:unknown):unknown[]=>{if(!Array.isArray(value)||value.length>50000)throw Error('Invalid replay array');return value;};
const bearer=/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi;
const credential=/([\w-]*(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|passwd|secret|authorization|cookie|session[_ -]?id)[\w-]*["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
/** Page text stays readable; only the value behind a credential key becomes asterisks. */
const masked=(value:unknown)=>typeof value==='string'?value.slice(0,10000).replace(bearer,'Bearer ********').replace(credential,(_match:string,prefix:string)=>prefix+'********'):'';

/**
 * Values arrive from getComputedStyle, so they are plain CSS already computed:
 * no var(), no selectors, no style blocks. What must never get through is a way
 * to fetch anything (url()), a script channel, or a way to close the declaration
 * and add another. Quotes are only meaningful in a font stack.
 */
const forbidden=/url\(|image-set|@import|expression\(|javascript:|-moz-binding|behavior\s*:|[;{}<>\\]/i;

function safeValue(key:string,value:string){
  if(!value||value.length>400||forbidden.test(value))return false;
  if(key==='font-family')return /^[a-z0-9 ,"'.-]+$/i.test(value);
  return /^[a-z0-9 #(),.%/'"!+\-*]*$/i.test(value);
}
export function safeReplayStyle(value:unknown){
  if(typeof value!=='string'||value.length>10000)return '';
  return value.split(';').flatMap(declaration=>{
    const colon=declaration.indexOf(':'),key=declaration.slice(0,colon).trim().toLowerCase(),content=declaration.slice(colon+1).trim().toLowerCase();
    if(colon<0||!properties.has(key)||content.length>200)return [];
    const safe=safeValue(key,content);
    return safe?[key+':'+content]:[];
  }).join(';');
}

export function scrubReplayEvent(input:unknown):ReplayEvent|null{
  const event=object(input),type=number(event.type,0,6),timestamp=number(event.timestamp,0);
  let count=0,budget=0;
  function charge(value:unknown){budget+=new TextEncoder().encode(JSON.stringify(value)).length+128;if(budget>replayRawLimit)throw new RangeError('Replay DOM limit');}
  function text(value:unknown){const result=masked(value);charge(result);return result;}
  function node(value:unknown,depth=0):Record<string,unknown>{
    if(depth>100||++count>50000)throw new RangeError('Replay DOM limit');
    charge(null);
    const source=object(value),kind=number(source.type,0,5),id=number(source.id,-1);
    if(kind===0)return {type:0,id,childNodes:array(source.childNodes??[]).map(child=>node(child,depth+1))};
    if(kind===1)return {type:1,id,name:'html',publicId:'',systemId:''};
    if(kind!==2)return {type:kind,id,textContent:text(source.textContent)};
    const tag=typeof source.tagName==='string'&&tags.has(source.tagName)?source.tagName:'div';
    const attributes=attrs(source.attributes);
    const children=['script','style','iframe','svg','canvas','video','img','link'].includes(String(source.tagName))?[]:array(source.childNodes??[]).map(child=>node(child,depth+1));
    return {type:2,id,tagName:tag,attributes,childNodes:children};
  }
  function attrs(value:unknown){
    const source=object(value??{}),result:Record<string,unknown>={};
    const style=safeReplayStyle(source.style);if(style)result.style=style;
    for(const key of ['width','height','colspan','rowspan'])if(typeof source[key]==='string'&&/^\d{1,5}$/.test(source[key] as string))result[key]=source[key];
    if(typeof source.checked==='boolean')result.checked=source.checked;
    charge(result);
    return result;
  }
  const result:ReplayEvent={type,timestamp};
  if(type===0||type===1)return result;
  const data=object(event.data);
  if(type===4)return {...result,data:{href:'about:blank',width:number(data.width,1,10000),height:number(data.height,1,10000)}};
  if(type===2){const offset=object(data.initialOffset??{top:0,left:0});return {...result,data:{node:node(data.node),initialOffset:{top:number(offset.top),left:number(offset.left)}}};}
  if(type===5)return data.tag==='ent:report'?{...result,data:{tag:'ent:report',payload:{}}}:null;
  if(type!==3)return null;
  const source=number(data.source,0,20);
  if(source===0)return {...result,data:{source,texts:array(data.texts??[]).map(item=>{const changed=object(item);return {id:number(changed.id),value:text(changed.value)};}),attributes:array(data.attributes??[]).map(item=>{const attr=object(item);return {id:number(attr.id),attributes:attrs(attr.attributes)};}),removes:array(data.removes??[]).map(item=>{const removed=object(item);return {parentId:number(removed.parentId),id:number(removed.id)};}),adds:array(data.adds??[]).map(item=>{const added=object(item);return {parentId:number(added.parentId),nextId:added.nextId===null?null:number(added.nextId),node:node(added.node)};})}};
  if(source===1||source===6||source===12)return {...result,data:{source,positions:array(data.positions).map(item=>{const position=object(item);return {id:number(position.id),x:number(position.x),y:number(position.y),timeOffset:number(position.timeOffset,-40000,40000)};})}};
  if(source===2)return {...result,data:{source,type:number(data.type,0,10),id:number(data.id),x:number(data.x??0),y:number(data.y??0)}};
  if(source===3)return {...result,data:{source,id:number(data.id),x:number(data.x),y:number(data.y)}};
  if(source===4)return {...result,data:{source,width:number(data.width,1,10000),height:number(data.height,1,10000)}};
  if(source===5)return {...result,data:{source,id:number(data.id),text:text(data.text),isChecked:Boolean(data.isChecked)}};
  return null;
}

export function scrubReplay(events:unknown):ReplayEvent[]{
  const input=array(events);if(input.length>20000)throw Error('Replay event limit');
  const result=input.map(scrubReplayEvent).filter((event):event is ReplayEvent=>event!==null);
  const full=result.findIndex(event=>event.type===2);
  if(full<0||!result.some(event=>event.type===4))throw Error('Replay needs metadata and a full snapshot');
  let previous=0;for(const event of result){if(event.timestamp<previous)throw Error('Unordered replay');previous=event.timestamp;}
  if(result.at(-1)!.timestamp-result[full].timestamp>40000)throw Error('Replay duration limit');
  const metadata=result.slice(0,full).findLast(event=>event.type===4);
  if(!metadata)throw Error('Replay metadata must precede its full snapshot');
  return [{...metadata,timestamp:result[full].timestamp},...result.slice(full).filter(event=>event.type!==0&&event.type!==1)];
}
