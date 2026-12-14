import {useEffect,useLayoutEffect,useRef,useState,type MutableRefObject} from 'react';
import type {BookMeta,ParsedChapter,ReadingLocation} from '../lib/db';
import {getBookFile,getChapter,getLocation,saveChapter} from '../lib/db';
import {parseBookChapter,CHAPTER_VERSION} from '../lib/book';
import type {Settings} from '../lib/settings';
import {effectiveMargin} from '../lib/settings';
import type {ReadingView} from './ReadingSurface';
import ContinuousChapter,{type ChapterHandle} from './ContinuousChapter';
import {chapterContentHeight} from '../lib/content-bounds';

export interface ContinuousController {seek:(index:number,location?:ReadingLocation,fragment?:string)=>void;activate:()=>void;views:()=>ReadingView[];}
interface Props {
  book:BookMeta;settings:Settings;dark:boolean;suspended:boolean;
  controller:MutableRefObject<ContinuousController|null>;
  onActive:(index:number,view:ReadingView)=>void;onPosition:(location:ReadingLocation)=>void;
  onToggle:()=>void;onLink:(href:string)=>void;
}
interface Slot {index:number;chapter?:ParsedChapter;height:number;error?:string;}
interface Anchor {location:ReadingLocation;y:number;}
export default function ContinuousSurface(props:Props) {
  const viewport=useRef<HTMLDivElement>(null),latest=useRef(props);latest.current=props;
  const [slots,setSlots]=useState<Slot[]>([]),slotsRef=useRef(slots);slotsRef.current=slots;
  const handles=useRef(new Map<number,ChapterHandle>()),wrappers=useRef(new Map<number,HTMLDivElement>());
  const active=useRef(props.book.currentChapter),activeHandle=useRef<ChapterHandle>();
  const anchor=useRef<Anchor>(),pendingAnchor=useRef<Anchor>();
  const reflowAnchor=useRef<Anchor>(),reflowPending=useRef(new Set<number>()),reflowFrame=useRef(0);
  const pendingSeek=useRef<{index:number;location?:ReadingLocation;fragment?:string}>();
  const [height,setHeight]=useState(600);
  const pending=useRef(new Map<number,Promise<ParsedChapter>>());
  const buffer=useRef<Promise<ArrayBuffer|undefined>>();
  const alive=useRef(true),generation=useRef(0),scrollRaf=useRef(0);
  const preserve=()=>{const saved=reflowAnchor.current??anchor.current;if(saved&&!pendingSeek.current)pendingAnchor.current=saved;};
  const moveTo=(index:number,y:number)=>{
    const vp=viewport.current,handle=handles.current.get(index);if(!vp||!handle)return;
    vp.scrollTop+=handle.frame.getBoundingClientRect().top+y-vp.getBoundingClientRect().top;
  };
  const restoreAnchor=(saved:Anchor)=>{
    const handle=handles.current.get(saved.location.chapter),vp=viewport.current;
    const range=handle?.map.find(saved.location);
    if(!handle||!range||!vp)return;
    const y=handle.frame.getBoundingClientRect().top+range.getBoundingClientRect().top-vp.getBoundingClientRect().top;
    vp.scrollTop+=y-saved.y;
  };
  const getView=(handle:ChapterHandle):ReadingView=>({
    root:handle.root,
    capture:()=>capture(handle).location,
    restore:location=>{const range=handle.map.find(location);if(range)moveTo(handle.index,range.getBoundingClientRect().top);},
    go:()=>{},refresh:handle.refresh,reindex:()=>{},scrollEnd:()=>false,
    fragment:id=>{const el=handle.root.ownerDocument.getElementById(id);if(el)moveTo(handle.index,el.getBoundingClientRect().top);},
  });
  const capture=(handle:ChapterHandle):Anchor=>{
    const vp=viewport.current!,rect=vp.getBoundingClientRect(),frame=handle.frame.getBoundingClientRect();
    const location=handle.map.capture(handle.index,latest.current.book.chapters[handle.index].href,
      Math.max(0,rect.top-frame.top),Math.min(frame.height,rect.bottom-frame.top));
    const range=handle.map.find(location);
    return {location,y:frame.top+(range?.getBoundingClientRect().top??0)-rect.top};
  };
  const load=(index:number)=>{
    let job=pending.current.get(index);if(job)return job;
    job=(async()=>{
      let chapter=await getChapter(props.book.id,index);
      if(chapter?.version!==CHAPTER_VERSION) {
        buffer.current??=getBookFile(props.book.id);const file=await buffer.current;
        if(!file)throw new Error('原文件缺失，无法解析章节');
        chapter=await parseBookChapter(file,latest.current.book,index);await saveChapter(chapter);
      }
      return chapter!;
    })();
    pending.current.set(index,job);void job.finally(()=>pending.current.delete(index)).catch(()=>{});return job;
  };
  const ensure=(center:number,reset=false)=>{
    if(!alive.current)return;
    const indices=Array.from({length:5},(_,n)=>center+n-2).filter(i=>i>=0&&i<latest.current.book.chapters.length);
    preserve();
    setSlots(old=>{
      const map=new Map(old.map(slot=>[slot.index,slot]));
      for(const index of indices)if(!map.has(index))map.set(index,{index,height:height});
      return [...map.values()].sort((a,b)=>a.index-b.index).map(slot=>slot.index<center-2||slot.index>center+12?{...slot,chapter:undefined}:slot);
    });
    for(const index of indices) {
      if(!reset&&(handles.current.has(index)||slotsRef.current.find(slot=>slot.index===index)?.chapter))continue;
      const ticket=generation.current;
      void load(index).then(chapter=>{
        if(!alive.current||ticket!==generation.current||Math.abs(index-active.current)>2)return;
        preserve();setSlots(old=>old.map(slot=>slot.index===index?{...slot,chapter,error:undefined}:slot));
      }).catch(error=>{
        if(alive.current&&ticket===generation.current)setSlots(old=>old.map(slot=>slot.index===index?{...slot,error:String(error)}:slot));
      });
    }
  };
  const position=()=>{
    if(!alive.current||latest.current.suspended||pendingSeek.current||reflowAnchor.current)return;
    const vp=viewport.current;if(!vp)return;
    const rect=vp.getBoundingClientRect();
    const first=slotsRef.current.find(slot=>{
      const bounds=wrappers.current.get(slot.index)?.getBoundingClientRect();return bounds&&bounds.bottom>rect.top+1&&bounds.top<rect.bottom;
    });
    if(!first)return;
    const handle=handles.current.get(first.index);
    if(!handle){active.current=first.index;ensure(first.index);return;}
    const changed=activeHandle.current!==handle;
    active.current=first.index;activeHandle.current=handle;
    anchor.current=capture(handle);
    if(changed){latest.current.onActive(handle.index,getView(handle));ensure(handle.index);}
    latest.current.onPosition(anchor.current.location);
    // Short chapters can share the viewport: extend before the reader reaches the edge.
    if(vp.scrollHeight-vp.scrollTop-vp.clientHeight<vp.clientHeight*2&&handles.current.size<15) {
      const last=slotsRef.current[slotsRef.current.length-1]?.index;
      if(last!==undefined&&last<latest.current.book.chapters.length-1&&!pending.current.has(last+1)) {
        const next=last+1,ticket=generation.current;
        setSlots(old=>[...old,{index:next,height}]);
        void load(next).then(chapter=>{if(alive.current&&ticket===generation.current)setSlots(old=>old.map(s=>s.index===next?{...s,chapter}:s));}).catch(()=>{});
      }
    }
  };
  const schedulePosition=()=>{cancelAnimationFrame(scrollRaf.current);scrollRaf.current=requestAnimationFrame(position);};
  const finishSeek=(_handle:ChapterHandle)=>{
    const seek=pendingSeek.current;if(!seek)return;
    const handle=handles.current.get(seek.index);if(!handle)return;
    // Heights above the target must be committed before scrolling; otherwise the
    // browser clamps scrollTop against temporary placeholders and loses the anchor.
    for(const slot of slotsRef.current.filter(s=>s.index>=seek.index-2&&s.index<=seek.index)) {
      if(slot.error)continue;
      const ready=handles.current.get(slot.index),wrapper=wrappers.current.get(slot.index);
      if(!ready||!wrapper||Math.abs(wrapper.clientHeight-chapterContentHeight(ready.root))>2)return;
    }
    const range=seek.location?handle.map.find(seek.location):undefined;
    const el=seek.fragment?handle.root.ownerDocument.getElementById(seek.fragment):undefined;
    moveTo(handle.index,el?.getBoundingClientRect().top??range?.getBoundingClientRect().top??0);
    pendingSeek.current=undefined;anchor.current=capture(handle);activeHandle.current=undefined;
    viewport.current?.setAttribute('aria-busy','false');
    schedulePosition();
  };
  const seek=(index:number,location?:ReadingLocation,fragment?:string)=>{
    if(index<0||index>=latest.current.book.chapters.length)return;
    active.current=index;pendingAnchor.current=undefined;pendingSeek.current={index,location,fragment};
    viewport.current?.setAttribute('aria-busy','true');
    const existing=handles.current.get(index);
    if(existing){finishSeek(existing);ensure(index);return;}
    const ticket=++generation.current;activeHandle.current=undefined;
    setSlots([{index,height}]);
    void load(index).then(chapter=>{
      if(!alive.current||ticket!==generation.current)return;
      // Show/restore the requested document first. Neighbors are inserted by the
      // first active-position callback, preserving this source anchor as they load.
      setSlots([{index,height,chapter}]);
    }).catch(error=>{if(alive.current&&ticket===generation.current)setSlots([{index,height,error:String(error)}]);});
  };
  useLayoutEffect(()=>{
    const target=pendingSeek.current;
    if(target){const handle=handles.current.get(target.index);if(handle)finishSeek(handle);}
    if(pendingAnchor.current){restoreAnchor(pendingAnchor.current);pendingAnchor.current=undefined;}
  },[slots]);
  const finishReflow=()=>{
    if(!reflowAnchor.current||reflowPending.current.size)return;
    cancelAnimationFrame(reflowFrame.current);
    reflowFrame.current=requestAnimationFrame(()=>{
      if(!alive.current||!reflowAnchor.current||reflowPending.current.size)return;
      // A continuous viewport may start halfway through a glyph. After changing
      // typography, keep that source character and bring its full first line in.
      const saved={...reflowAnchor.current,y:Math.max(0,reflowAnchor.current.y)};
      restoreAnchor(saved);anchor.current=saved;
      reflowAnchor.current=undefined;pendingAnchor.current=undefined;schedulePosition();
    });
  };
  useLayoutEffect(()=>{
    if(!anchor.current||pendingSeek.current)return;
    reflowAnchor.current=reflowAnchor.current??anchor.current;
    reflowPending.current=new Set(handles.current.keys());
    finishReflow();
  },[props.settings.fontSize,props.settings.lineHeightPreset,props.settings.lineHeightExact,props.settings.useExactLineHeight,props.settings.marginPreset,props.settings.preset,props.dark,height]);
  useEffect(()=>{
    alive.current=true;
    const ticket=generation.current;
    props.controller.current={seek,activate:()=>{activeHandle.current=undefined;schedulePosition();},views:()=>[...handles.current.values()].map(getView)};
    const observer=new ResizeObserver(()=>{const h=viewport.current?.clientHeight;if(h)setHeight(h);});observer.observe(viewport.current!);
    void getLocation(props.book.id).then(location=>{
      if(alive.current&&ticket===generation.current)seek(location?.chapter??props.book.currentChapter,location);
    });
    return()=>{alive.current=false;generation.current++;observer.disconnect();cancelAnimationFrame(scrollRaf.current);cancelAnimationFrame(reflowFrame.current);props.controller.current=null;};
  },[props.book.id]);
  useEffect(()=>{if(!props.suspended){activeHandle.current=undefined;schedulePosition();}},[props.suspended]);
  return <div ref={viewport} className="continuous-surface" onScroll={schedulePosition}
    onClick={event=>{if(event.target===event.currentTarget)props.onToggle();}}
    style={{left:0,right:0,paddingInline:`calc(${effectiveMargin(props.settings)}px + 5%)`,visibility:props.suspended?'hidden':'visible',
      paddingBottom:slots[slots.length-1]?.index===props.book.chapters.length-1?Math.max(0,height-slots[slots.length-1].height):0}}>
    {slots.map(slot=><div key={slot.index} ref={el=>{if(el)wrappers.current.set(slot.index,el);else wrappers.current.delete(slot.index);}}
      className="chapter-slot" data-chapter={slot.index} style={{height:slot.height}}>
      {slot.chapter?<ContinuousChapter chapter={slot.chapter} settings={props.settings} dark={props.dark} viewportHeight={height}
        onToggle={props.onToggle} onLink={props.onLink}
        onLayout={index=>{reflowPending.current.delete(index);finishReflow();}}
        onHeight={(index,value)=>{
          if(!alive.current)return;
          preserve();setSlots(old=>old.map(s=>s.index===index?{...s,height:value}:s));
          schedulePosition();
        }} onReady={handle=>{handles.current.set(handle.index,handle);requestAnimationFrame(()=>{if(alive.current){finishSeek(handle);schedulePosition();}});}}
        onRemove={(index,handle)=>{if(handles.current.get(index)===handle)handles.current.delete(index);reflowPending.current.delete(index);finishReflow();}} />
        :slot.error?<button className="chapter-retry" onClick={()=>{pending.current.delete(slot.index);ensure(active.current);}}>{slot.error} · 重试</button>
        :<div className="chapter-placeholder" aria-label={`第 ${slot.index+1} 章占位`} />}
    </div>)}
  </div>;
}
