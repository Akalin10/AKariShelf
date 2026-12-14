import {sourceText,visualText} from './translation-dom';
import type { ReadingLocation } from './db';

// Text nodes are indexed once in source order, independently of translation overlays.
export class SourceMap {
  readonly nodes: Text[]=[];
  readonly originals: string[]=[];
  readonly media: Element[];
  constructor(readonly root: HTMLElement) {
    this.media=Array.from(root.querySelectorAll('img,svg,hr,table')).filter(el=>!el.closest('.translation-line'));
    const walker=root.ownerDocument.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    let node:Node|null;
    while((node=walker.nextNode())) {
      if(!sourceText(node as Text).trim() || (node.parentElement?.closest('.translation-line,.tr-spinner,[data-tr-run]'))) continue;
      this.nodes.push(node as Text);this.originals.push(sourceText(node as Text));
    }
  }
  range(index:number,offset:number) {
    index=Math.min(Math.max(0,index),this.nodes.length-1);
    let node=this.nodes[index];
    if(!node?.isConnected)return null;
    if(node.length)offset=Math.round(offset/Math.max(1,this.originals[index]?.length??node.length)*node.length);
    ({node,offset}=visualText(node,offset));
    const range=node.ownerDocument.createRange();const start=Math.min(offset,node.length);
    range.setStart(node,start);range.setEnd(node,Math.min(start+1,node.length));return range;
  }
  capture(chapter:number,href:string,top=0,bottom=this.root.ownerDocument.defaultView!.innerHeight):ReadingLocation {
    const doc=this.root.ownerDocument, w=doc.defaultView!.innerWidth,h=doc.defaultView!.innerHeight;
    const visibleMedia=this.media.findIndex(el=>Array.from(el.getClientRects()).some(r=>r.right>0&&r.left<w&&r.bottom>top&&r.top<bottom));
    const mediaTop=visibleMedia>=0?this.media[visibleMedia].getBoundingClientRect().top:Infinity;
    for(let i=0;i<this.nodes.length;i++) {
      const node=this.nodes[i];if(!node.isConnected)continue;
      const visible=visualText(node,0).node;if(!visible.length)continue;
      const whole=doc.createRange();
      whole.selectNodeContents(visible.parentElement?.closest('[data-tr-run]')??visible);
      if(!Array.from(whole.getClientRects()).some(r=>r.right>0&&r.left<w&&r.bottom>top&&r.top<bottom))continue;
      if(mediaTop<whole.getBoundingClientRect().top)return {chapter,href,node:0,offset:0,quote:'',element:visibleMedia};
      // Binary search the first character on/after the visible page, including a paragraph spanning columns.
      let lo=0,hi=this.originals[i].length;
      while(lo<hi){const mid=(lo+hi)>>1;const r=this.range(i,mid)!.getBoundingClientRect();
        if(r.right<=0 || (r.left<w&&r.bottom<=top))lo=mid+1;else hi=mid;}
      return {chapter,href,node:i,offset:lo,quote:this.originals[i].slice(lo,lo+48)};
    }
    return {chapter,href,node:0,offset:0,quote:this.originals[0]?.slice(0,48)??'',...(visibleMedia>=0?{element:visibleMedia}:{})};
  }
  find(location:ReadingLocation) {
    if(location.element!==undefined){const el=this.media[location.element];if(el){const range=this.root.ownerDocument.createRange();range.selectNode(el);return range;}}
    let index=location.node,offset=location.offset;
    if(location.quote && !this.originals[index]?.slice(offset).startsWith(location.quote)) {
      const found=this.originals.findIndex(text=>text.includes(location.quote));
      if(found>=0){index=found;offset=this.originals[found].indexOf(location.quote);}
    }
    return this.range(index,offset);
  }
}
