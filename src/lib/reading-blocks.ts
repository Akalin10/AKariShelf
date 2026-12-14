import {sourceText} from './translation-dom';
export const BLOCK_SELECTOR='p, h1, h2, h3, h4, h5, h6, li, blockquote, pre';
export function readingBlockText(el:HTMLElement) {
  const walker=el.ownerDocument.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node:Node|null,result='';
  while((node=walker.nextNode()))if(!node.parentElement?.closest('.translation-line,.tr-spinner,[data-tr-run]'))result+=sourceText(node as Text);
  return result.trim();
}
export function readingBlocks(root:ParentNode):HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)).filter(el=>
    (el.textContent??'').trim().length>0 && !el.querySelector(BLOCK_SELECTOR) && !el.closest('.translation-line'));
}
export function prepareTypography(doc:Document) {
  if(!doc.defaultView)return;
  // Older WebViews get visual inline spacing without inserting source characters.
  if(!doc.defaultView!.CSS.supports('text-autospace','normal')) {
    const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT),texts:Text[]=[];
    let node:Node|null;while((node=walker.nextNode()))if(!node.parentElement?.closest('pre,code,.reader-autospace'))texts.push(node as Text);
    const cjk='\\u3400-\\u9fff\\u3040-\\u30ff';
    const boundary=new RegExp(`([${cjk}])(?=[A-Za-z0-9])|([A-Za-z0-9])(?=[${cjk}])`,'g');
    for(const text of texts) {
      const source=text.data,matches=[...source.matchAll(boundary)];if(!matches.length)continue;
      const fragment=doc.createDocumentFragment();let offset=0;
      for(const match of matches) {
        const end=match.index!+1;
        fragment.append(source.slice(offset,match.index));
        const span=doc.createElement('span');span.className='reader-autospace';span.textContent=source.slice(match.index,end);fragment.append(span);offset=end;
      }
      fragment.append(source.slice(offset));text.replaceWith(fragment);
    }
  }
  doc.body?.querySelectorAll('p').forEach(el=>{
    const text=el.textContent??'';
    if((text.match(/[\u3400-\u9fff\u3040-\u30ff]/g)??[]).length>text.length*.3)el.classList.add('reader-cjk');
  });
}

// Native hyphenation dictionaries are not present in every WebView. If a line's
// word spaces become conspicuously wide, use a ragged edge for that paragraph.
const justificationCache=new WeakMap<HTMLElement,string>();
export function constrainJustification(doc:Document,paragraphs:Iterable<HTMLElement>=doc.querySelectorAll<HTMLElement>('p')) {
  const updates:HTMLElement[]=[];
  for(const paragraph of paragraphs) {
    const signature=[paragraph.clientWidth,doc.defaultView!.getComputedStyle(paragraph).font,paragraph.textContent].join(':');
    if(justificationCache.get(paragraph)===signature)continue;justificationCache.set(paragraph,signature);
    if(paragraph.dataset.readerRagged==='1'){paragraph.style.removeProperty('text-align');delete paragraph.dataset.readerRagged;}
    const style=doc.defaultView!.getComputedStyle(paragraph);
    if(style.textAlign!=='justify')continue;
    const size=parseFloat(style.fontSize),walker=doc.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
    let node:Node|null,excess=false,samples=0;
    while((node=walker.nextNode())&&!excess&&samples<24) {
      if(node.parentElement?.closest('.translation-line,.reader-source-hidden'))continue;
      const text=node as Text;
      for(const match of text.data.matchAll(/\S( +)\S/g)) {
        if(samples++>=24)break;
        const at=match.index!+1,r=doc.createRange();r.setStart(text,at);r.setEnd(text,at+match[1].length);
        if(Array.from(r.getClientRects()).some(rect=>rect.width>size*.75*match[1].length)){excess=true;break;}
      }
    }
    if(excess)updates.push(paragraph);
  }
  for(const paragraph of updates){paragraph.style.setProperty('text-align','start');paragraph.dataset.readerRagged='1';}
}

export function changedParagraphs(records:MutationRecord[],dirty:Set<HTMLElement>) {
 for(const record of records){const element=record.target.nodeType===1?record.target as HTMLElement:record.target.parentElement;const paragraph=element?.closest<HTMLElement>('p');if(paragraph)dirty.add(paragraph);
  for(const node of record.addedNodes)if(node.nodeType===1){const el=node as HTMLElement;if(el.matches('p'))dirty.add(el);for(const p of el.querySelectorAll<HTMLElement>('p'))dirty.add(p);}
 }
}

// Background chapter measurement yields between small read/write batches. A
// pending menu-open event gets a turn before the next expensive range scan.
export async function constrainJustificationAsync(doc:Document,cancelled:()=>boolean=()=>false){
 const paragraphs=Array.from(doc.querySelectorAll<HTMLElement>('p'));
 for(let index=0;index<paragraphs.length;index+=12){
  if(cancelled())return;
  constrainJustification(doc,paragraphs.slice(index,index+12));
  await new Promise<void>(resolve=>setTimeout(resolve,0));
 }
}
