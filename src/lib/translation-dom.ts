import {inlineRuns} from './rich-text';
const fragments=new WeakMap<Text,HTMLElement>();
export function sourceMarkup(root:HTMLElement){
 const walk=(node:Node):string=>{
  if(node.nodeType===3)return sourceText(node as Text);
  const el=node as HTMLElement;
  if(el.matches('.tr-spinner,.translation-line,[data-tr-run]'))return '';
  const value=Array.from(el.childNodes,walk).join('');
  if(el.matches('br'))return ' ';
  if(el.matches('b,strong'))return '<strong>'+value+'</strong>';
  if(el.matches('i,em'))return '<em>'+value+'</em>';
  return value;
 };
 return walk(root).trim();
}
// Keep source nodes and author styling intact across translation modes.
const originals=new WeakMap<Text,string>();
const runStyles=new WeakMap<HTMLElement,Map<HTMLElement,string>>();
function unifyTranslatedRuns(root:HTMLElement){
 root.classList.add('reader-translated');let saved=runStyles.get(root);if(!saved){saved=new Map();runStyles.set(root,saved);}
 for(const el of root.querySelectorAll<HTMLElement>('*'))for(const property of ['font-weight','font-family'])if(el.style.getPropertyPriority(property)==='important'){
  if(!saved.has(el))saved.set(el,el.getAttribute('style')??'');el.style.setProperty(property,'inherit','important');
 }
}

const copies=new WeakMap<HTMLElement,HTMLElement>();
const translated=new WeakMap<HTMLElement,{value:string;bilingual:boolean}>();
const locks=new WeakMap<HTMLElement,{value:string;priority:string}>();
const copyStyleVersions=new WeakMap<Document,string>();
const documentCopies=new WeakMap<Document,Set<HTMLElement>>();
function cloneSource(root:HTMLElement) {
 const copy=root.cloneNode(true) as HTMLElement;copy.removeAttribute('id');copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
 copy.style.removeProperty('min-height');copy.classList.add('translation-line');copy.querySelectorAll('.tr-spinner').forEach(el=>el.remove());return copy;
}
/** Read all block geometry before any writes. Reservations are scroll-only:
 * a fragmented native CSS column must not be turned into an unbreakable box. */
export function prepareTranslationBlocks(roots:HTMLElement[],bilingual=false) {
 const measured=roots.filter(root=>root.ownerDocument.documentElement.dataset.readerLayout==='scroll'&&!locks.has(root)&&!translated.has(root)).map(root=>{
  const style=root.ownerDocument.defaultView!.getComputedStyle(root),rect=root.getBoundingClientRect();
  const extra=style.boxSizing==='border-box'?0:['padding-top','padding-bottom','border-top-width','border-bottom-width'].reduce((n,p)=>n+(parseFloat(style.getPropertyValue(p))||0),0);
  return {root,height:Math.max(parseFloat(style.minHeight)||0,rect.height-extra)};
 });
 for(const {root,height} of measured){locks.set(root,{value:root.style.getPropertyValue('min-height'),priority:root.style.getPropertyPriority('min-height')});root.style.setProperty('min-height',`${height}px`,'important');}
 if(bilingual)for(const root of roots){if(copies.has(root))continue;const copy=cloneSource(root);copy.style.setProperty('visibility','hidden','important');root.after(copy);copies.set(root,copy);let set=documentCopies.get(root.ownerDocument);if(!set){set=new Set();documentCopies.set(root.ownerDocument,set);}set.add(root);}
}
export const sourceText=(node:Text)=>originals.get(node)??node.data;
function texts(root:HTMLElement) {
 const walker=root.ownerDocument.createTreeWalker(root,NodeFilter.SHOW_TEXT),result:Text[]=[];
 let node:Node|null;while((node=walker.nextNode())){const excluded=node.parentElement?.closest('[data-tr-run],.translation-line,.tr-spinner,script,style');if(!excluded||excluded===root)result.push(node as Text);}
 return result;
}
export function restoreTranslation(root:HTMLElement,release=true) {
 if(release){for(const [el,style] of runStyles.get(root)??[])el.setAttribute('style',style);runStyles.delete(root);root.classList.remove('reader-translated');if(!root.className)root.removeAttribute('class');copies.get(root)?.remove();copies.delete(root);documentCopies.get(root.ownerDocument)?.delete(root);translated.delete(root);
  const lock=locks.get(root);if(lock){if(lock.value)root.style.setProperty('min-height',lock.value,lock.priority);else root.style.removeProperty('min-height');locks.delete(root);}}
 for(const node of texts(root)){fragments.get(node)?.remove();fragments.delete(node);const original=originals.get(node);if(original!==undefined&&node.data!==original)node.data=original;}
}
// Keep the initial reservation through the async batch, then let the
// continuous reader restore its source anchor against natural paragraph heights.
const settling=new WeakMap<Document,{blocks:Set<HTMLElement>;timer:number}>();
function settleHeight(root:HTMLElement){
 if(!locks.has(root))return;
 const doc=root.ownerDocument;
 let batch=settling.get(doc);
 if(!batch){
  const blocks=new Set<HTMLElement>();
  batch={blocks,timer:window.setTimeout(()=>{
   settling.delete(doc);
   for(const el of blocks){
    const lock=locks.get(el);if(!lock||!translated.has(el))continue;
    if(lock.value)el.style.setProperty('min-height',lock.value,lock.priority);
    else el.style.removeProperty('min-height');
    locks.delete(el);
   }
  },900)};
  settling.set(doc,batch);
 }
 batch.blocks.add(root);
}
function replace(root:HTMLElement,raw:string) {
 const {text:value,runs}=inlineRuns(raw);
 const segments=typeof Intl!=='undefined'&&'Segmenter' in Intl
  ?[...new (Intl as unknown as {Segmenter:new(locale:undefined,options:{granularity:string})=>{segment:(value:string)=>Iterable<{index:number;segment:string}>}}).Segmenter(undefined,{granularity:'grapheme'}).segment(value)].map(segment=>segment.segment)
  :Array.from(value);
 let position=0;const boundaries=[0,...segments.map(segment=>(position+=segment.length))];
 const nodes=texts(root),total=nodes.reduce((n,node)=>n+sourceText(node).length,0);let consumed=0,weight=0;
 nodes.forEach((node,index)=>{
  const original=sourceText(node);originals.set(node,original);weight+=original.length;
  let end=index===nodes.length-1?value.length:Math.round(value.length*weight/Math.max(1,total));
  // Prefer a word boundary for western translations while keeping all characters.
  if(end>consumed&&/\w/.test(value[end-1]??'')&&/\w/.test(value[end]??'')){
   const boundary=value.indexOf(' ',end);if(boundary>=0&&boundary-end<16)end=boundary;
  }
  // Never split a surrogate pair, combining sequence or joined emoji across runs.
  end=boundaries.find(boundary=>boundary>=Math.max(consumed,end))??value.length;
  fragments.get(node)?.remove();fragments.delete(node);
  const part=value.slice(consumed,end);
  if(part&&(runs.some(r=>r.bold||r.italic)||node.parentElement?.closest('em,i,[style*="font-style"]'))){
   const wrapper=root.ownerDocument.createElement('span');wrapper.dataset.trRun='';
   for(const run of runs){
    const start=Math.max(run.start,consumed),stop=Math.min(run.end,end);if(start>=stop)continue;
    const span=root.ownerDocument.createElement('span');
    span.style.setProperty('font-style',run.italic?'italic':'normal','important');
    if(run.bold)span.style.setProperty('font-weight','700','important');
    span.textContent=value.slice(start,stop);wrapper.append(span);
   }
   node.data='';node.after(wrapper);fragments.set(node,wrapper);
  }else node.data=part;
  consumed=end;
 });
}
const typography=['color','font-family','font-size','font-weight','font-style','font-stretch','font-variant','font-feature-settings','font-kerning','line-height','letter-spacing','word-spacing','text-align','text-align-last','text-indent','text-decoration','text-transform','white-space'];
function syncCopy(root:HTMLElement,copy:HTMLElement) {
 const sources=[root,...root.querySelectorAll<HTMLElement>('*')],targets=[copy,...Array.from(copy.querySelectorAll<HTMLElement>('*')).filter(e=>!e.closest('[data-tr-run]'))];
 sources.forEach((source,index)=>{const target=targets[index];if(!target)return;const style=root.ownerDocument.defaultView!.getComputedStyle(source);
  typography.forEach(prop=>{
   let value=style.getPropertyValue(prop);
   if(index>0&&['font-weight','font-family'].includes(prop))value='inherit';
   if(prop==='word-spacing'||prop==='letter-spacing')value='normal';
   if(prop==='text-align'&&value==='justify')value='start';
   target.style.setProperty(prop,value,'important');
  });
 });
}
export function refreshTranslationStyles(root:HTMLElement) {
 const css=root.ownerDocument.getElementById('reader-style')?.textContent??'';if(copyStyleVersions.get(root.ownerDocument)===css)return;copyStyleVersions.set(root.ownerDocument,css);
 for(const source of documentCopies.get(root.ownerDocument)??[]){const copy=copies.get(source);if(copy?.isConnected)syncCopy(source,copy);}
}
export function translateBlock(root:HTMLElement,value:string,bilingual:boolean) {
 const previous=translated.get(root);if(previous?.value===value&&previous.bilingual===bilingual)return;
 prepareTranslationBlocks([root],bilingual);settleHeight(root);
 if(!bilingual){unifyTranslatedRuns(root);replace(root,value);translated.set(root,{value,bilingual});return;}
 const copy=copies.get(root)??cloneSource(root);copy.classList.add('reader-translated');
 copy.style.removeProperty('visibility');if(!copy.isConnected)root.after(copy);copies.set(root,copy);syncCopy(root,copy);replace(copy,value);translated.set(root,{value,bilingual});
}

/** A short translation may leave a styled source run empty. Anchor it to the
 * nearest visible run in the same block rather than a zero-sized DOM range. */
export function visualText(node:Text,offset:number):{node:Text;offset:number} {
 const wrapper=fragments.get(node);
 if(wrapper){
  const walker=wrapper.ownerDocument.createTreeWalker(wrapper,NodeFilter.SHOW_TEXT);
  let remaining=Math.round(offset/Math.max(1,sourceText(node).length)*(wrapper.textContent?.length??0));
  let child:Node|null;while((child=walker.nextNode())){const text=child as Text;if(remaining<text.length)return {node:text,offset:remaining};remaining-=text.length;}
  const first=wrapper.firstChild?.firstChild;if(first)return {node:first as Text,offset:0};
 }
 if(node.length||!originals.has(node))return {node,offset};
 const block=node.parentElement?.closest<HTMLElement>('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre');
 if(!block)return {node,offset};
 const nodes=texts(block),index=nodes.indexOf(node);
 for(let distance=1;distance<nodes.length;distance++) {
  const next=nodes[index+distance];if(next&&fragments.has(next))return visualText(next,0);if(next?.length)return {node:next,offset:0};
  const previous=nodes[index-distance];if(previous&&fragments.has(previous))return visualText(previous,0);if(previous?.length)return {node:previous,offset:previous.length-1};
 }
 return {node,offset};
}
