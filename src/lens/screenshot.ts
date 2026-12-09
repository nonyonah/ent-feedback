import {lensLimits} from './protocol';

export async function captureImage(maskSelectors:string[]=[]){
  try{
    const selectors=['[data-ent-mask]','[data-ent-lens-ignore]','#ent-feedback-widget','#ent-lens-overlay','input','textarea','select',...maskSelectors];
    for(const selector of selectors)document.querySelector(selector);
    const {domToCanvas}=await import('modern-screenshot');
    // A page whose root box is only viewport tall still scrolls, so the render is asked for the whole scrollable document.
    const documentWidth=Math.max(window.innerWidth,document.documentElement.scrollWidth),documentHeight=Math.max(window.innerHeight,document.documentElement.scrollHeight,document.body?.scrollHeight??0);
    const canvas=await domToCanvas(document.documentElement,{scale:1,width:documentWidth,height:documentHeight,backgroundColor:'#ffffff',filter:node=>!(node instanceof Element&&node.matches('#ent-feedback-widget,#ent-lens-overlay')),onCloneNode:clone=>{if(clone instanceof Element){const masked=[...(selectors.some(selector=>clone.matches(selector))?[clone]:[]),...clone.querySelectorAll(selectors.join(','))];for(const node of masked)if(node instanceof HTMLElement||node instanceof SVGElement)node.style.setProperty('opacity','0','important');}}});
    const width=Math.min(1600,window.innerWidth),height=Math.max(1,Math.round(window.innerHeight*width/window.innerWidth));
    const output=document.createElement('canvas');output.width=width;output.height=height;
    const context=output.getContext('2d');if(!context)return;
    context.fillStyle='#ffffff';context.fillRect(0,0,width,height);
    // The rendered canvas starts at the document origin, so the visitor's viewport is the window into it that the picked element box is relative to.
    const ratio=canvas.width/window.innerWidth||1;
    const sourceWidth=Math.min(canvas.width,window.innerWidth*ratio),sourceHeight=Math.min(canvas.height,window.innerHeight*ratio);
    const left=Math.max(0,Math.min(canvas.width-sourceWidth,window.scrollX*ratio)),top=Math.max(0,Math.min(canvas.height-sourceHeight,window.scrollY*ratio));
    context.drawImage(canvas,left,top,sourceWidth,sourceHeight,0,0,width,height);
    // Browsers without a webp encoder hand back a PNG instead, which is what an
    // iPhone does; fall back before deciding the capture failed.
    const webp=output.toDataURL('image/webp',0.82);
    const data=webp.startsWith('data:image/webp;')?webp:output.toDataURL('image/jpeg',0.85);
    const bytes=Math.floor((data.length-data.indexOf(',')-1)*3/4);
    return data.startsWith('data:image/')&&data.length<=lensLimits.image&&bytes<2000000?data:undefined;
  }catch{return undefined;}
}

(window as Window&{__entLensScreenshot?:typeof captureImage}).__entLensScreenshot=captureImage;
