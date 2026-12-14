import {createPortal} from 'react-dom';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';

const overlayStack:HTMLElement[]=[];

/** Retain an overlay until its exit transition finishes, including rapid reopen. */
export default function Presence({open,children,onDismiss}:{open:boolean;children:ReactNode;onDismiss?:()=>void}) {
  const [present,setPresent]=useState(open),[phase,setPhase]=useState(open?'enter':'exit'),[cycle,setCycle]=useState(0);
  const root=useRef<HTMLDivElement>(null),wasOpen=useRef(false);
  const content=useRef(children),dismiss=useRef(onDismiss);dismiss.current=onDismiss;if(open)content.current=children;
  useLayoutEffect(()=>{
    const container=root.current;if(!container||phase!=='exit')return;
    container.setAttribute('inert','');
    const controls=Array.from(container.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex],[contenteditable="true"]'));
    const saved=controls.map(element=>[element,element.getAttribute('tabindex')] as const);
    controls.forEach(element=>element.tabIndex=-1);
    return()=>{container.removeAttribute('inert');for(const [element,value] of saved){if(value===null)element.removeAttribute('tabindex');else element.setAttribute('tabindex',value);}};
  },[phase,present,cycle]);
  useEffect(()=>{
    let timer:number|undefined,first=0,second=0;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(open){
      setPresent(true);setPhase('enter');if(!wasOpen.current)setCycle(value=>value+1);
      first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>setPhase('open'));});
    }else {setPhase('exit');timer=window.setTimeout(()=>setPresent(false),reduced?0:220);}
    wasOpen.current=open;
    return()=>{clearTimeout(timer);cancelAnimationFrame(first);cancelAnimationFrame(second);};
  },[open]);
  useEffect(()=>{
    if(!open||!onDismiss)return;
    const previous=document.activeElement as HTMLElement|null,container=root.current;if(!container)return;
    overlayStack.push(container);
    const key=(event:KeyboardEvent)=>{
      if(overlayStack[overlayStack.length-1]!==container)return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss.current?.();}
      if(event.key==='Tab'){
        const controls=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select,a[href]')??[]).filter(el=>el.getClientRects().length);
        const first=controls[0],last=controls[controls.length-1];if(!first)return;
        if(event.shiftKey&&(document.activeElement===first||!root.current?.contains(document.activeElement))){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&(document.activeElement===last||!root.current?.contains(document.activeElement))){event.preventDefault();first.focus();}
      }
    };
    const documents=[document];
    for(const frame of document.querySelectorAll('iframe')){try{if(frame.contentDocument)documents.push(frame.contentDocument);}catch{/* cross-origin frames do not belong to the reader */}}
    documents.forEach(doc=>doc.addEventListener('keydown',key,true));
    const focus=requestAnimationFrame(()=>container.querySelector<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]')?.focus({preventScroll:true}));
    return()=>{cancelAnimationFrame(focus);documents.forEach(doc=>doc.removeEventListener('keydown',key,true));const index=overlayStack.indexOf(container);if(index>=0)overlayStack.splice(index,1);if(!overlayStack.length&&previous?.isConnected)previous.focus({preventScroll:true});};
  },[open,!!onDismiss,present,cycle]);
  if(!present)return null;
  return createPortal(<div ref={root} className="presence-root" data-presence={phase} aria-hidden={phase==='exit'?true:undefined} key={cycle}>{open?children:content.current}</div>,document.body);
}
