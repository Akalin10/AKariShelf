import type { BookMeta, ParsedChapter } from './db';
import { getChapter,saveChapter,getBookFile,getPageCount,savePageCount } from './db';
import { parseBookChapter,CHAPTER_VERSION } from './book';
import type { Settings } from './settings';
import { applyReadingStyle,documentHTML,layoutKey,pageCount,settleDocument } from './reading-document';
import { prepareTypography,constrainJustificationAsync } from './reading-blocks';

// One reusable measurement document; work yields between chapters and is cancelled on settings changes.
export function progressivePagination(book:BookMeta,settings:Settings,dark:boolean,width:number,height:number,
  onProgress:(counts:Record<number,number>)=>void) {
  let cancelled=false,frame:HTMLIFrameElement|undefined;
  const counts:Record<number,number>={};
  const pause=()=>new Promise<void>(resolve=>{
    if('requestIdleCallback' in window)(window as Window & {requestIdleCallback:(cb:()=>void,options:{timeout:number})=>number}).requestIdleCallback(resolve,{timeout:1500});
    else setTimeout(resolve,500);
  });
  void(async()=>{
    const buffer=await getBookFile(book.id);if(!buffer||cancelled)return;
    for(let distance=0;distance<book.chapters.length;distance++) {
      const index=(book.currentChapter+distance)%book.chapters.length;
      await pause();if(cancelled)return;
      if(document.visibilityState==='hidden'){await new Promise<void>(resolve=>setTimeout(resolve,1500));if(cancelled)return;}
      let chapter=await getChapter(book.id,index);
      if(chapter?.version!==CHAPTER_VERSION) {
        chapter=await parseBookChapter(buffer,book,index);if(cancelled)return;await saveChapter(chapter);
      }
      const key=layoutKey(chapter!,settings,width,height,navigator.userAgent);
      let count=await getPageCount(book.id,key);
      if(!count) {
        if(!frame){frame=document.createElement('iframe');frame.sandbox.add('allow-same-origin','allow-scripts');
          frame.style.cssText=`position:fixed;left:-100000px;top:0;width:${width}px;height:${height}px;border:0;visibility:hidden;`;document.body.append(frame);}
        await new Promise<void>(resolve=>{frame!.onload=()=>resolve();frame!.srcdoc=documentHTML(chapter as ParsedChapter);});
        if(cancelled)return;
        const doc=frame.contentDocument!;
        prepareTypography(doc);
        const {stride}=applyReadingStyle(doc,settings,dark,width,height);
        await settleDocument(doc);if(cancelled)return;
        await constrainJustificationAsync(doc,()=>cancelled);if(cancelled)return;
        count=pageCount(doc,width,stride);await savePageCount(book.id,key,count);
      }
      counts[index]=count!;if(!cancelled)onProgress({...counts});
    }
    frame?.remove();frame=undefined;
  })().catch(()=>{frame?.remove();});
  return()=>{cancelled=true;frame?.remove();};
}
