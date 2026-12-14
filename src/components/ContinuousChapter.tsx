import {useEffect,useMemo,useRef} from 'react';
import type {ParsedChapter} from '../lib/db';
import type {Settings} from '../lib/settings';
import {documentHTML,applyReadingStyle,settleDocument,contentHash} from '../lib/reading-document';
import {prepareTypography,constrainJustification,changedParagraphs} from '../lib/reading-blocks';
import {SourceMap} from '../lib/reading-location';
import {chapterContentHeight} from '../lib/content-bounds';

export interface ChapterHandle {index:number;frame:HTMLIFrameElement;root:HTMLElement;map:SourceMap;refresh:()=>void;}
interface Props {
  chapter:ParsedChapter;settings:Settings;dark:boolean;viewportHeight:number;
  onReady:(handle:ChapterHandle)=>void;onRemove:(index:number,handle:ChapterHandle)=>void;
  onHeight:(index:number,height:number)=>void;onToggle:()=>void;onLink:(href:string)=>void;
  onLayout:(index:number)=>void;
}
export default function ContinuousChapter(props:Props) {
  const frame=useRef<HTMLIFrameElement>(null),latest=useRef(props),refresh=useRef<()=>void>();latest.current=props;
  const html=useMemo(()=>documentHTML(props.chapter),[props.chapter]);
  useEffect(()=>{refresh.current?.();},[props.settings.fontSize,props.settings.lineHeightPreset,props.settings.lineHeightExact,props.settings.useExactLineHeight,props.settings.marginPreset,props.settings.preset,props.dark,props.viewportHeight]);
  useEffect(()=>{
    const iframe=frame.current!;let dispose=()=>{};
    const loaded=async()=>{
      dispose();const doc=iframe.contentDocument;if(!doc?.body||!doc.defaultView||doc.documentElement.dataset.readerContent!==contentHash(props.chapter.html+(props.chapter.css??'')))return;
      let alive=true,ready=false,raf=0,lastHeight=0;
      let styleVersion='';const dirty=new Set<HTMLElement>();
      const root=doc.body;
      const style=doc.createElement('style');style.textContent='html{height:auto!important;overflow:hidden!important}body{display:flow-root;min-height:0!important;overflow:visible!important;transform:none!important;}';doc.head.append(style);
      prepareTypography(doc);
      const handle:ChapterHandle={index:latest.current.chapter.index,frame:iframe,root,map:new SourceMap(root),refresh:()=>schedule()};
      const measure=()=>{
        if(!alive||!iframe.isConnected||iframe.contentDocument!==doc||!doc.defaultView)return;
        applyReadingStyle(doc,{...latest.current.settings,layout:'scroll'},latest.current.dark,iframe.clientWidth,latest.current.viewportHeight,true);
        const version=doc.getElementById('reader-style')!.textContent??'';constrainJustification(doc,version!==styleVersion?undefined:dirty);styleVersion=version;dirty.clear();
        const height=chapterContentHeight(root);
        if(Math.abs(height-lastHeight)>1){lastHeight=height;latest.current.onHeight(handle.index,height);}
        latest.current.onLayout(handle.index);
      };
      const schedule=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{measure();});};
      refresh.current=schedule;
      let start:{x:number;y:number;selection:string}|undefined;
      const down=(e:PointerEvent)=>{start={x:e.clientX,y:e.clientY,selection:doc.getSelection()?.toString()??''};};
      const up=(e:PointerEvent)=>{
        const from=start;start=undefined;
        if(!from||(e.target as Element).closest('a'))return;
        const selected=doc.getSelection()?.toString();if(selected&&selected!==from.selection)return;
        if(selected)doc.getSelection()?.removeAllRanges();
        if(Math.abs(e.clientX-from.x)<8&&Math.abs(e.clientY-from.y)<8)latest.current.onToggle();
      };
      const cancel=()=>{start=undefined;};
      const click=(e:MouseEvent)=>{const link=(e.target as Element).closest('a[data-epub-href]');if(link){e.preventDefault();latest.current.onLink(link.getAttribute('data-epub-href')!);}};
      const resize=new ResizeObserver(()=>{if(ready)schedule();});resize.observe(iframe);resize.observe(root);
      const mutation=new MutationObserver(records=>{changedParagraphs(records,dirty);if(ready)schedule();});mutation.observe(root,{childList:true,characterData:true,subtree:true});
      dispose=()=>{
        alive=false;cancelAnimationFrame(raf);resize.disconnect();mutation.disconnect();
        doc.removeEventListener('pointerdown',down);doc.removeEventListener('pointerup',up);doc.removeEventListener('pointercancel',cancel);
        doc.removeEventListener('click',click);doc.fonts.removeEventListener('loadingdone',schedule);
        latest.current.onRemove(handle.index,handle);
      };
      applyReadingStyle(doc,{...latest.current.settings,layout:'scroll'},latest.current.dark,iframe.clientWidth,latest.current.viewportHeight,true);
      await settleDocument(doc);if(!alive||iframe.contentDocument!==doc||!iframe.isConnected)return;
      ready=true;measure();
      doc.addEventListener('pointerdown',down);doc.addEventListener('pointerup',up);doc.addEventListener('pointercancel',cancel);doc.addEventListener('click',click);
      doc.fonts.addEventListener('loadingdone',schedule);latest.current.onReady(handle);
    };
    iframe.addEventListener('load',loaded);if(iframe.contentDocument?.body?.hasChildNodes())void loaded();
    return()=>{iframe.removeEventListener('load',loaded);dispose();refresh.current=undefined;};
  },[html]);
  return <iframe ref={frame} className="continuous-chapter" title={`EPUB 正文 ${props.chapter.index+1}`} sandbox="allow-same-origin allow-scripts" srcDoc={html} />;
}
