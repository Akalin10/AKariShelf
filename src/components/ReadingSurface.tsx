import {PaperTurn} from '../lib/paper-turn';
import type {PendingTurn} from '../lib/paper-turn';
import { useEffect, useMemo, useRef } from 'react';
import type { ParsedChapter, ReadingLocation } from '../lib/db';
import type { Settings } from '../lib/settings';

import { documentHTML, applyReadingStyle, settleDocument, pageCount,contentHash } from '../lib/reading-document';
import { SourceMap } from '../lib/reading-location';
import { prepareTypography,constrainJustification,constrainJustificationAsync,changedParagraphs } from '../lib/reading-blocks';

export interface ReadingView {
  root: HTMLElement;
  capture: () => ReadingLocation;
  restore: (location: ReadingLocation) => void;
  go: (page:number) => void;
  refresh: () => void;
  reindex: () => void;
  scrollEnd: () => boolean;
  fragment: (id:string) => void;
}
interface Props {
  chapter: ParsedChapter; href:string; settings:Settings; dark:boolean;
  location?:ReadingLocation; end?:boolean;
  onReady:(view:ReadingView)=>void;
  onUpdate:(page:number,count:number,location:ReadingLocation)=>void;
  onNavigate:(direction:number)=>void; onToggle:()=>void;
  overlayOpen:boolean;canPrevious:boolean;canNext:boolean;loadNeighbor:(direction:number)=>Promise<ParsedChapter|undefined>;
  onLink:(href:string)=>void; onScrollNext:()=>void;
}

export default function ReadingSurface(props:Props) {
  const frame=useRef<HTMLIFrameElement>(null),latest=useRef(props),update=useRef<()=>void>();
  const turnRef=useRef<PaperTurn>(),pendingTurn=useRef<PendingTurn>();
  latest.current=props;
  useEffect(()=>{if(props.overlayOpen)turnRef.current?.pause();else turnRef.current?.warm();},[props.overlayOpen]);
  const html=useMemo(()=>documentHTML(props.chapter),[props.chapter]);
  useEffect(()=>{update.current?.();},[props.settings.fontSize,props.settings.lineHeightPreset,props.settings.lineHeightExact,props.settings.useExactLineHeight,props.settings.marginPreset,props.settings.layout,props.settings.preset,props.dark]);
  useEffect(()=>{
    const iframe=frame.current!;
    let dispose=()=>{};
    const load=async()=>{
      dispose();
      const doc=iframe.contentDocument!;
      const root=doc.body as HTMLElement;
      if(!root||!doc.defaultView||doc.documentElement.dataset.readerContent!==contentHash(props.chapter.html+(props.chapter.css??'')))return;
      let stopped=false,ready=false,currentPage=0,count=1,stride=1,width=1,height=1,raf=0;
      let styleVersion='';const dirty=new Set<HTMLElement>();
      let map:SourceMap,saved=latest.current.location;
      let lastLocation=saved;
      let turn:PaperTurn|undefined,pendingLayout=false,suppressClickUntil=0;
      let start:{x:number;y:number;selection:string;time:number;id:number;lastX:number;lastTime:number;velocity:number;direction?:number}|undefined,previousScroll=0;
      let touchStart:{x:number,y:number}|undefined;
      const scrolling=()=>doc.scrollingElement as HTMLElement;
      const capture=()=>map.capture(latest.current.chapter.index,latest.current.href);
      const emit=(location?:ReadingLocation)=>{
        if(!ready||stopped||turn?.active)return;
        lastLocation=location??capture();latest.current.onUpdate(currentPage,count,lastLocation);
      };
      const go=(p:number)=>{
        currentPage=Math.max(0,Math.min(count-1,p));
        turn?.warm();
        root.style.transform=latest.current.settings.layout==='page'?`translateX(${-currentPage*stride}px)`:'none';
        emit();
      };
      const restore=(loc:ReadingLocation)=>{
        const range=map.find(loc);if(!range)return;
        const rect=range.getBoundingClientRect();
        if(latest.current.settings.layout==='page')go(Math.floor((rect.left+currentPage*stride+.5)/stride));
        else scrolling().scrollTop+=rect.top;
        lastLocation=loc;
      };
      const layout=()=>{
        if(stopped||!doc.defaultView||!iframe.isConnected||iframe.contentDocument!==doc)return;
        if(turn?.active){pendingLayout=true;return;}
        const keep=ready ? lastLocation ?? capture() : saved;
        root.style.transform='none'; currentPage=0;
        width=iframe.clientWidth;height=iframe.clientHeight;
        if(!width||!height)return;
        ({stride}=applyReadingStyle(doc,latest.current.settings,latest.current.dark,width,height));
        const version=doc.getElementById('reader-style')!.textContent??'',changed=version!==styleVersion;
        if(changed)turn?.invalidate();constrainJustification(doc,dirty);styleVersion=version;dirty.clear();
        if(changed&&ready)void constrainJustificationAsync(doc,()=>stopped||styleVersion!==version).then(()=>{
          if(stopped||styleVersion!==version)return;
          if(turn?.active){pendingLayout=true;return;}
          count=latest.current.settings.layout==='page'?pageCount(doc,width,stride):1;
          if(lastLocation)restore(lastLocation);turn?.invalidate();emit(lastLocation);
        });
        const style=doc.defaultView!.getComputedStyle(root);
        doc.documentElement.dataset.font=style.fontFamily;
        count=latest.current.settings.layout==='page'?pageCount(doc,width,stride):1;
        ready=true;
        if(keep)restore(keep);else if(latest.current.end)go(count-1);else go(0);
        emit(keep);
      };
      const schedule=()=>{if(turn?.active){pendingLayout=true;return;}cancelAnimationFrame(raf);raf=requestAnimationFrame(layout);};
      update.current=schedule;
      const fragment=(id:string)=>{
        const el=doc.getElementById(id);if(!el)return;
        const rect=el.getBoundingClientRect();
        if(latest.current.settings.layout==='page')go(Math.floor((rect.left+currentPage*stride)/stride));
        else scrolling().scrollTop+=rect.top;
        emit();
      };
      const view:ReadingView={root,capture,restore,go,refresh:schedule,reindex:()=>{map=new SourceMap(root);},
        scrollEnd:()=>scrolling().scrollTop+height>=scrolling().scrollHeight-3,fragment};
      const click=(e:MouseEvent)=>{
        if(performance.now()<suppressClickUntil){e.preventDefault();e.stopPropagation();return;}
        const target=(e.target as Element).closest('a[data-epub-href]');
        if(target){e.preventDefault();latest.current.onLink(target.getAttribute('data-epub-href')!);}
      };
      const selectionText=()=>{const selection=doc.getSelection();return selection&&!selection.isCollapsed?selection.toString():'';};
      const down=(e:PointerEvent)=>{
        if((turn?.active&&!turn.acceptsInput)||(e.target as Element).closest('button,input,select,textarea')||e.isPrimary===false){start=undefined;return;}
        start={x:e.clientX,y:e.clientY,selection:selectionText(),time:performance.now(),id:e.pointerId,lastX:e.clientX,lastTime:performance.now(),velocity:0};
      };
      const move=(e:PointerEvent)=>{
        const from=start;if(!from||latest.current.settings.layout!=='page')return;
        const dx=e.clientX-from.x,dy=e.clientY-from.y,now=performance.now();
        from.velocity=(e.clientX-from.lastX)/Math.max(1,now-from.lastTime);from.lastX=e.clientX;from.lastTime=now;
        if(!from.direction){
          if(Math.abs(dy)>32&&Math.abs(dy)>Math.abs(dx)*1.8){start=undefined;return;}
          if(Math.abs(dx)<6||Math.abs(dx)<Math.abs(dy)*.9)return;
          if(selectionText()!==from.selection&&now-from.time>350)return;
          const direction=dx<0?1:-1;if(!turn?.begin(direction,from.y,from.x))return;from.direction=direction;
          if(!doc.getSelection()?.isCollapsed)doc.getSelection()?.removeAllRanges();doc.documentElement.setAttribute('data-page-dragging','');
          try{doc.documentElement.setPointerCapture(e.pointerId);}catch{/* synthetic/older pointer implementation */}
        }
        e.preventDefault();turn?.move(-from.direction*dx/Math.max(1,width),e.clientY);
      };
      const up=(e:PointerEvent)=>{
        const from=start;start=undefined;doc.documentElement.removeAttribute('data-page-dragging');if(!from)return;
        const dx=e.clientX-from.x,dy=e.clientY-from.y;
        if(from.direction){const distance=-from.direction*dx,progress=distance/Math.max(1,width),speed=distance/Math.max(1,performance.now()-from.time);suppressClickUntil=performance.now()+450;turn?.release(progress>=.14||distance>=48||(distance>=20&&(speed>=.18||(performance.now()-from.lastTime<100&&-from.direction*from.velocity>=.25))));return;}
        const selected=selectionText();if(selected&&selected!==from.selection)return;if(selected)doc.getSelection()?.removeAllRanges();
        if(Math.abs(dx)<8&&Math.abs(dy)<8){
          if(!(e.target as Element).closest('a,button,input,select,textarea'))latest.current.onToggle();
        }
      };
      const scroll=()=>{
        const top=scrolling().scrollTop;
        emit();if(top>previousScroll&&view.scrollEnd()&&latest.current.settings.layout==='scroll')latest.current.onScrollNext();
        previousScroll=top;
      };
      const wheel=(e:WheelEvent)=>{if(e.deltaY>0&&latest.current.settings.layout==='scroll'&&view.scrollEnd())latest.current.onScrollNext();};
      const touchDown=(e:TouchEvent)=>{const point=e.touches[0];if(point)touchStart={x:point.clientX,y:point.clientY};};
      const touchEnd=(e:TouchEvent)=>{
        const point=e.changedTouches[0],from=touchStart;touchStart=undefined;
        if(latest.current.settings.layout==='scroll'&&point&&from&&point.clientY-from.y < -60&&Math.abs(point.clientX-from.x)<80&&view.scrollEnd())latest.current.onScrollNext();
      };
      const cancelPointer=()=>{const dragging=!!start?.direction;start=undefined;doc.documentElement.removeAttribute('data-page-dragging');if(dragging)turn?.cancel();};
      const keys=(e:KeyboardEvent)=>{
        if(latest.current.settings.layout!=='page')return;
        if(e.key==='Escape'&&turn?.active){e.preventDefault();start=undefined;doc.documentElement.removeAttribute('data-page-dragging');turn.cancel();return;}
        if(['ArrowRight','PageDown',' '].includes(e.key)){e.preventDefault();turn?.tap(1,height*.5);}
        if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();turn?.tap(-1,height*.5);}
      };
      prepareTypography(doc);
      map=new SourceMap(root);
      // Set the page geometry before loading fonts/images, then measure their final layout.
      applyReadingStyle(doc,latest.current.settings,latest.current.dark,iframe.clientWidth,iframe.clientHeight);
      dispose=()=>{
        stopped=true;if(turnRef.current===turn)turnRef.current=undefined;turn?.destroy();cancelAnimationFrame(raf);observer.disconnect();mutations.disconnect();
        doc.removeEventListener('pointerdown',down);doc.removeEventListener('pointermove',move);doc.removeEventListener('pointerup',up);
        doc.removeEventListener('click',click);doc.removeEventListener('scroll',scroll);
        doc.removeEventListener('wheel',wheel);doc.removeEventListener('keydown',keys);
        doc.removeEventListener('touchstart',touchDown);doc.removeEventListener('touchend',touchEnd);doc.removeEventListener('pointercancel',cancelPointer);doc.removeEventListener('lostpointercapture',cancelPointer);
        doc.fonts.removeEventListener('loadingdone',schedule);
      };
      const observer=new ResizeObserver(()=>{if(turn?.active)turn.cancel();schedule();});observer.observe(iframe);
      const mutations=new MutationObserver(records=>{changedParagraphs(records,dirty);turn?.invalidate();schedule();});
      // Only document content mutations; exclude the flow transform updated by pagination.
      mutations.observe(root,{childList:true,subtree:true,characterData:true});
      await settleDocument(doc);if(stopped||iframe.contentDocument!==doc||!iframe.isConnected)return;
      doc.addEventListener('pointerdown',down);doc.addEventListener('pointermove',move,{passive:false});doc.addEventListener('pointerup',up);
      doc.addEventListener('click',click);doc.addEventListener('scroll',scroll,{passive:true});
      doc.addEventListener('wheel',wheel,{passive:true});doc.addEventListener('keydown',keys);
      doc.addEventListener('touchstart',touchDown,{passive:true});doc.addEventListener('touchend',touchEnd,{passive:true});doc.addEventListener('pointercancel',cancelPointer);doc.addEventListener('lostpointercapture',cancelPointer);
      doc.fonts.addEventListener('loadingdone',schedule);
      await constrainJustificationAsync(doc,()=>stopped);if(stopped)return;
      styleVersion=doc.getElementById('reader-style')!.textContent??'';
      layout();
      for(const previous of iframe.parentElement!.querySelectorAll('.paper-turn.holding'))previous.remove();
      if(latest.current.settings.layout==='page')turn=new PaperTurn({carry:gesture=>{pendingTurn.current=gesture;},host:iframe.parentElement!,source:iframe,canInteract:()=>!latest.current.overlayOpen&&latest.current.settings.layout==='page',page:()=>currentPage,count:()=>count,stride:()=>stride,
        canTurn:direction=>latest.current.settings.layout==='page'&&(direction<0?(currentPage>0||latest.current.canPrevious):(currentPage<count-1||latest.current.canNext)),
        preview:direction=>{root.style.transform=`translateX(${-(currentPage+direction)*stride}px)`;},
        restore:()=>{root.style.transform=`translateX(${-currentPage*stride}px)`;},
        commit:direction=>{if(currentPage+direction>=0&&currentPage+direction<count)go(currentPage+direction);else latest.current.onNavigate(direction);},
        settled:()=>{if(pendingLayout&&!turn?.active){pendingLayout=false;schedule();}},
        neighbor:async(target,direction)=>{
          const chapter=await latest.current.loadNeighbor(direction);if(!chapter||stopped)return false;
          const targetDoc=target.contentDocument;if(!targetDoc)return false;targetDoc.open();targetDoc.write(documentHTML(chapter));targetDoc.close();
          prepareTypography(targetDoc);const {stride:targetStride}=applyReadingStyle(targetDoc,latest.current.settings,latest.current.dark,width,height);
          await settleDocument(targetDoc);if(stopped)return false;await constrainJustificationAsync(targetDoc,()=>stopped);if(stopped)return false;
          const pages=pageCount(targetDoc,width,targetStride);targetDoc.body.style.transform=`translateX(${direction<0?-(pages-1)*targetStride:0}px)`;return true;
        }});
      turnRef.current=turn;latest.current.onReady(view);const queued=pendingTurn.current;pendingTurn.current=undefined;if(queued&&turn)requestAnimationFrame(()=>{if(!stopped&&turn?.begin(queued.direction,queued.y,queued.x)){turn.move(queued.progress,queued.fingerY);turn.release(true);}});
    };
    iframe.addEventListener('load',load);
    // A cached srcdoc may load before passive effects attach.
    if(iframe.contentDocument?.body?.hasChildNodes())void load();
    return()=>{iframe.removeEventListener('load',load);dispose();update.current=undefined;};
  },[html]);
  const margin='0px';
  return <div className="reading-surface" style={{left:margin,right:margin}}>
    <iframe ref={frame} title="EPUB 正文" sandbox="allow-same-origin allow-scripts" srcDoc={html} />
  </div>;
}
