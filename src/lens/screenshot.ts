import {lensLimits} from './protocol';

export async function captureImage(maskSelectors:string[]=[]){
  try{
    const selectors=['[data-ent-mask]','[data-ent-lens-ignore]','#ent-feedback-widget','#ent-lens-overlay','input','textarea','select',...maskSelectors];
    for(const selector of selectors)document.querySelector(selector);
    const {domToCanvas}=await import('modern-screenshot');
    const canvas=await domToCanvas(document.documentElement,{scale:1,backgroundColor:'#ffffff',filter:node=>!(node instanceof Element&&node.matches('#ent-feedback-widget,#ent-lens-overlay')),onCloneNode:clone=>{if(clone instanceof Element){const masked=[...(selectors.some(selector=>clone.matches(selector))?[clone]:[]),...clone.querySelectorAll(selectors.join(','))];for(const node of masked)if(node instanceof HTMLElement||node instanceof SVGElement)node.style.setProperty('opacity','0','important');}}});
    const width=Math.min(1600,window.innerWidth),scale=width/window.innerWidth;
    const output=document.createElement('canvas');output.width=width;output.height=Math.max(1,Math.round(window.innerHeight*scale));
    const context=output.getContext('2d');if(!context)return;
    context.fillStyle='#ffffff';context.fillRect(0,0,output.width,output.height);
    context.scale(scale,scale);context.drawImage(canvas,-window.scrollX,-window.scrollY);
    const data=output.toDataURL('image/webp',0.82);
    const bytes=Math.floor((data.length-data.indexOf(',')-1)*3/4);
    return data.startsWith('data:image/webp;')&&data.length<=lensLimits.image&&bytes<2000000?data:undefined;
  }catch{return undefined;}
}

(window as Window&{__entLensScreenshot?:typeof captureImage}).__entLensScreenshot=captureImage;
