import {cacheSource} from '../lib/glossary';
import {sourceMarkup} from '../lib/translation-dom';
import {restoreTranslation,translateBlock,prepareTranslationBlocks} from '../lib/translation-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookMeta, ParsedChapter, ReadingLocation } from '../lib/db';
import { getChapter, saveChapter, getBookFile, saveBookMeta, addReadingSeconds, getLocation, saveLocation, translationKey } from '../lib/db';
import { parseBookChapter, CHAPTER_VERSION } from '../lib/book';
import type { Settings, DisplayMode } from '../lib/settings';
import ReadingSurface, { type ReadingView } from './ReadingSurface';
import { progressivePagination } from '../lib/pagination-service';
import { readingBlocks,readingBlockText } from '../lib/reading-blocks';
import ContinuousSurface,{type ContinuousController} from './ContinuousSurface';
import {setNativeImmersive} from '../lib/native-chrome';
import { TranslationEngine } from '../lib/translate';
import SettingsPanel from './SettingsPanel';
import Presence from './Presence';

interface Props {
  book: BookMeta;
  settings: Settings;
  onSettings: (s: Settings) => void;
  dark: boolean;
  onBack: (seconds:number) => void;
  onBookUpdate: (b: BookMeta) => void;
}

const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, pre';
const PRE_AHEAD = 100;
const PRE_BEHIND = 4;

interface BlockInfo {
  el: HTMLElement;
  index: number;
  text: string;
  originalHtml: string;
}

export default function Reader({ book, settings, onSettings, dark, onBack, onBookUpdate }: Props) {
  const [chapterIndex, setChapterIndex] = useState(book.currentChapter);
  const [chapter, setChapter] = useState<ParsedChapter | null>(null);
  const [auxiliary,setAuxiliary]=useState<{chapter:ParsedChapter;href:string}>();
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState<DisplayMode>('original');
  const [chrome, setChrome] = useState(true);
  const [overlay,setOverlay]=useState<'toc'|'settings'|null>(null);
  const tocOpen=overlay==='toc',panelOpen=overlay==='settings';
  const setTocOpen=(open:boolean)=>setOverlay(open?'toc':null);
  const setPanelOpen=(open:boolean)=>setOverlay(open?'settings':null);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [trError, setTrError] = useState('');

  const viewRef = useRef<ReadingView | null>(null);
  const continuousRef=useRef<ContinuousController|null>(null);
  const activeChapter=useRef(chapterIndex);
  useEffect(()=>{void setNativeImmersive(true).catch(()=>{});return()=>{void setNativeImmersive(false).catch(()=>{});};},[]);
  const blocksRef = useRef<BlockInfo[]>([]);
  const anchorRef = useRef(0);
  const engineRef = useRef<TranslationEngine | null>(null);
  const sessionRef = useRef(0);
  const pendingRef = useRef(0);
  const chapterLoadingRef = useRef(true);
  const generation = useRef(0);
  const [location, setLocation] = useState<ReadingLocation>();
  const pendingFragment = useRef('');
  const endRef = useRef(false);
  const latestBook = useRef(book); latestBook.current = book;
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [geometry, setGeometry] = useState({width:0,height:0});
  const [renderSettings,setRenderSettings]=useState(settings);
  const paper=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const surface=paper.current;
    if(settings===renderSettings)return;
    if(!surface||window.matchMedia('(prefers-reduced-motion: reduce)').matches){setRenderSettings(settings);return;}
    const fade=surface.animate([{opacity:getComputedStyle(surface).opacity},{opacity:.82}],{duration:90,fill:'forwards',easing:'ease-out'});
    const timer=window.setTimeout(()=>{
      setRenderSettings(settings);
      fade.cancel();
      surface.animate([{opacity:.82},{opacity:1}],{duration:220,easing:'cubic-bezier(.2,.65,.3,1)'});
    },90);
    return()=>{clearTimeout(timer);fade.cancel();};
  },[settings]);
  const saveTimer = useRef<number>();
  const currentLocation = useRef<ReadingLocation>();
  const auxiliaryReturn=useRef<ReadingLocation>();
  const linkGeneration=useRef(0);
  const returnFromNote=()=>{
    setLocation(auxiliaryReturn.current??currentLocation.current);
    setAuxiliary(undefined);linkGeneration.current++;
    if(settings.layout==='scroll')requestAnimationFrame(()=>{if(pendingFragment.current){continuousRef.current?.seek(activeChapter.current,undefined,pendingFragment.current);pendingFragment.current='';}else if(auxiliaryReturn.current)continuousRef.current?.seek(auxiliaryReturn.current.chapter,auxiliaryReturn.current);continuousRef.current?.activate();});
  };

  const persistLocation = (loc: ReadingLocation) => {
    currentLocation.current = loc;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveLocation(book.id, loc), 180);
  };
  useEffect(() => {
    const flush = () => { if(currentLocation.current) void saveLocation(book.id,currentLocation.current); };
    document.addEventListener('visibilitychange',flush);
    return () => { window.clearTimeout(saveTimer.current); flush(); document.removeEventListener('visibilitychange',flush); };
  }, [book.id]);
  useEffect(() => {
    if(!geometry.width || renderSettings.layout !== 'page'||overlay)return;
    return progressivePagination({...book,currentChapter:chapterIndex},renderSettings,dark,geometry.width,geometry.height,setCounts);
  }, [book.id,renderSettings.fontSize,renderSettings.lineHeightPreset,renderSettings.lineHeightExact,renderSettings.useExactLineHeight,renderSettings.marginPreset,renderSettings.layout,renderSettings.preset,geometry.width,geometry.height,overlay]);

  if (!engineRef.current) engineRef.current = new TranslationEngine(settings);
  const engine = engineRef.current;
  const overlayRef=useRef(overlay);overlayRef.current=overlay;
  const modeRef=useRef(mode);modeRef.current=mode;
  useEffect(()=>{engine.setPaused(!!overlay||mode==='original'||document.visibilityState!=='visible');},[engine,overlay,mode]);
  useEffect(() => { engine.updateSettings(settings); }, [engine, settings]);

  // ---------- 章节加载（缓存优先，否则从原文件解析）+ 后台预解析后两章 ----------
  const loadChapter = useCallback(async (idx: number, retry = false) => {
    const ticket = ++generation.current;
    linkGeneration.current++;
    chapterLoadingRef.current = true;
    setAuxiliary(undefined);
    viewRef.current = null; blocksRef.current = [];
    setLoadError(''); setPage(0); setTotalPages(1); anchorRef.current = 0;
    try {
      const current = latestBook.current;
      const storedLocation = await getLocation(current.id);
      if(ticket !== generation.current)return;
      setLocation(storedLocation?.chapter === idx ? storedLocation : undefined);
      let ch = retry ? undefined : await getChapter(current.id, idx);
      const buf = await getBookFile(current.id);
      if(!buf)throw new Error('原文件缺失，无法解析章节');
      if (ch?.version !== CHAPTER_VERSION) {
        ch = await parseBookChapter(buf, current, idx); await saveChapter(ch);
      }
      if(ticket !== generation.current)return;
      setChapter(ch!);
      const updated = {...latestBook.current,currentChapter:idx};
      onBookUpdate(updated); void saveBookMeta(updated);
      void (async () => {
        for (const n of [idx + 1, idx - 1]) {
          if(ticket !== generation.current)return;
          if(n<0 || n>=current.chapters.length)continue;
          if((await getChapter(current.id,n))?.version === CHAPTER_VERSION)continue;
          try {const next=await parseBookChapter(buf,current,n); if(ticket===generation.current)await saveChapter(next);}catch{}
        }
      })();
    } catch(e) { if(ticket === generation.current)setLoadError(e instanceof Error ? e.message : '章节解析失败'); }
  }, [book.id]);
  useEffect(() => {
    if(settings.layout==='page')void loadChapter(chapterIndex);
    return()=>{generation.current++;linkGeneration.current++;};
  }, [loadChapter,chapterIndex,settings.layout]);

  // ---------- 阅读计时：只计前台可见，约 15 秒落库，隐藏/退出时落库 ----------
  useEffect(() => {
    const flush = () => {
      if (pendingRef.current > 0) {
        const d = pendingRef.current;
        pendingRef.current = 0;
        void addReadingSeconds(book.id, d).catch(()=>{});
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sessionRef.current += 1;
        pendingRef.current += 1;
        if (pendingRef.current >= 15) flush();
      }
    }, 1000);
    const onVis = () => {
      engine.setPaused(document.visibilityState !== 'visible'||!!overlayRef.current||modeRef.current==='original');
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      engine.setPaused(true);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  const setupBlocks = (view: ReadingView, index=chapterIndex) => {
    activeChapter.current=index;
    viewRef.current=view;
    const win=view.root.ownerDocument.defaultView!;
    setGeometry({width:win.innerWidth,height:win.innerHeight});
    const els=readingBlocks(view.root);
    blocksRef.current=els.map((el,index)=>({el,index,text:readingBlockText(el),originalHtml:el.innerHTML}));
    if(mode==='original')blocksRef.current.forEach(clearBlockOverlay);
    chapterLoadingRef.current=false;
    if(pendingFragment.current){view.fragment(pendingFragment.current);pendingFragment.current='';}
    requestWindow();
  };

  // ---------- 翻译：锚点窗口请求 + 状态回写 ----------
  const requestWindow = useCallback(() => {
    if (mode === 'original') return;
    const blocks = blocksRef.current;
    if (blocks.length === 0) return;
    const anchor = anchorRef.current;
    const from = Math.max(0, anchor - PRE_BEHIND);
    const to = Math.min(blocks.length - 1, anchor + PRE_AHEAD);
    prepareTranslationBlocks(blocks.slice(from,to+1).map(block=>block.el),mode==='bilingual');
    for (let i = from; i <= to; i++) {
      const b = blocks[i];
      void engine.request(
        { bookId: book.id, chapterIndex:activeChapter.current, blockIndex: b.index, text: b.text,markup:sourceMarkup(b.el) },
        Math.abs(i - anchor),
      );
    }
    // 跨章预热：读到本章后段时，预热下一章开头
    const nextIndex=activeChapter.current+1;
    if (anchor > blocks.length - 30 && nextIndex < book.chapters.length) {
      void (async () => {
        const next = await getChapter(book.id, nextIndex);
        if (!next) return;
        const tmp = document.createElement('div');
        tmp.innerHTML = next.html;
        const els = readingBlocks(tmp);
        for (let i = 0; i < Math.min(30, els.length); i++) {
          await engine.request(
            { bookId: book.id, chapterIndex: nextIndex, blockIndex: i, text: readingBlockText(els[i]),markup:sourceMarkup(els[i]) },
            200 + i,
          );
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, chapterIndex, book.id]);

  const pendingUpdates=useRef(new Map<BlockInfo,{status:string;text?:string}>());
  const updateFrame=useRef(0);
  useEffect(() => {
    const flush=()=>{
      updateFrame.current=0;const batch=[...pendingUpdates.current].slice(0,4);
      prepareTranslationBlocks(batch.filter(([,value])=>value.status==='done').map(([block])=>block.el),mode==='bilingual');
      for(const [block,value] of batch){pendingUpdates.current.delete(block);if(block.el.isConnected&&blocksRef.current.includes(block))applyBlockStatus(block,value.status,value.text);}
      if(pendingUpdates.current.size)updateFrame.current=requestAnimationFrame(flush);
    };
    const off = engine.onUpdate((key, status, text) => {
      if(mode==='original')return;
      const index=activeChapter.current;
      const prefix = `${book.id}:${index}:`;
      if (!key.startsWith(prefix) || !key.endsWith(`:${settings.targetLang}`)) return;
      const blockIdx = Number(key.split(':')[2]);
      const block = blocksRef.current[blockIdx];
      if (!block) return;
      if(key!==translationKey(book.id,index,blockIdx,settings.targetLang,cacheSource(block.text,settings)))return;
      const pending=pendingUpdates.current.get(block);
      if(pending?.status==='done'&&status!=='done')return;
      pendingUpdates.current.set(block,{status,text});
      if(!updateFrame.current)updateFrame.current=requestAnimationFrame(flush);
      if (status === 'error') {
        setTrError('部分段落翻译失败，已翻译的段落已保存到缓存，可稍后重试。');
      }
    });
    return()=>{off();cancelAnimationFrame(updateFrame.current);updateFrame.current=0;pendingUpdates.current.clear();};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, mode, settings.targetLang,settings.glossaryEnabled,settings.glossary]);

  const clearBlockOverlay = (block: BlockInfo) => {
    block.el.querySelectorAll('.tr-spinner').forEach(n=>n.remove());
    delete block.el.dataset.readerTranslationStatus;restoreTranslation(block.el);
  };
  const applyBlockStatus = (block: BlockInfo, status: string, text?: string) => {
    const el=block.el;
    if(el.dataset.readerTranslationStatus==='done'&&status!=='done')return;
    el.dataset.readerTranslationStatus=status;
    el.querySelectorAll('.tr-spinner').forEach(n=>n.remove());
    if(status==='queued'||status==='loading') {
      return;
    }
    if(status==='done'&&text&&mode!=='original') {
      translateBlock(el,text,mode==='bilingual');
    }
  };

  // 模式/语言切换：清掉旧覆盖层，按新模式重新请求（缓存命中会立即回填）
  useEffect(() => {
    setTrError('');
    for(const view of continuousRef.current?.views()??[]) {
      for(const el of readingBlocks(view.root))clearBlockOverlay({el,index:0,text:'',originalHtml:''});
      view.refresh();
    }
    blocksRef.current.forEach(clearBlockOverlay);
    if (mode !== 'original') requestWindow();
    viewRef.current?.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, settings.targetLang,settings.glossaryEnabled,settings.glossary]);

  const translateWholeChapter = useCallback(() => {
    const blocks = blocksRef.current;
    void engine.requestChapter(
      book.id, activeChapter.current,
      blocks.map((b) => ({ index: b.index, text: b.text,markup:sourceMarkup(b.el) })),
    );
    if (mode === 'original') setMode('bilingual');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, chapterIndex, mode]);

  const changeChapter = (index:number, end=false, manual=false) => {
    if(settings.layout==='scroll') {
      if(index<0||index>=book.chapters.length)return;
      setAuxiliary(undefined);linkGeneration.current++;
      continuousRef.current?.seek(index,undefined,pendingFragment.current||undefined);pendingFragment.current='';return;
    }
    if(index===chapterIndex||index<0||index>=book.chapters.length||(!manual&&chapterLoadingRef.current))return;
    if(currentLocation.current) void saveLocation(book.id,currentLocation.current);
    window.clearTimeout(saveTimer.current);
    endRef.current=end;
    chapterLoadingRef.current=true;
    setChapterIndex(index);
  };
  const gotoPage = (p:number) => {
    if(auxiliary && (p<0||p>=totalPages))return;
    if(p>=totalPages){changeChapter(chapterIndex+1);return;}
    if(p<0){changeChapter(chapterIndex-1,true);return;}
    viewRef.current?.go(p);
  };
  const advanceScrollChapter=()=>{
    if(!auxiliary&&settings.layout==='scroll'&&viewRef.current?.scrollEnd())changeChapter(chapterIndex+1);
  };
  const followLink=async(href:string)=>{
    const [path,fragment]=href.split('#');
    const index=book.chapters.findIndex(ch=>ch.href===path);
    if(index<0){
      if(auxiliary?.href===path){if(fragment)viewRef.current?.fragment(decodeURIComponent(fragment));return;}
      try {
        const ticket=++linkGeneration.current;
        if(!auxiliary)auxiliaryReturn.current=viewRef.current?.capture();
        const buf=await getBookFile(book.id);if(!buf)return;
        const ch=await parseBookChapter(buf,{...book,chapters:[{index:0,title:'脚注',href:path,parsed:false}]},0);
        if(ticket!==linkGeneration.current)return;
        pendingFragment.current=decodeURIComponent(fragment||'');
        setAuxiliary({chapter:{...ch,index:chapterIndex},href:path});
      }catch{setTrError('无法打开此书内链接。');}
      return;
    }
    if(settings.layout==='scroll'&&!auxiliary){continuousRef.current?.seek(index,undefined,decodeURIComponent(fragment||''));return;}
    if(index===chapterIndex){
      if(auxiliary){pendingFragment.current=decodeURIComponent(fragment||'');returnFromNote();}
      else if(fragment)viewRef.current?.fragment(decodeURIComponent(fragment));
    }
    else {pendingFragment.current=decodeURIComponent(fragment||'');changeChapter(index);}
  };

  const updateVisibleLocation=(loc:ReadingLocation)=>{
    if(!auxiliary)persistLocation(loc);
    const win=viewRef.current?.root.ownerDocument.defaultView;
    if(win&&settings.layout==='page')setGeometry(old=>old.width===win.innerWidth&&old.height===win.innerHeight?old:{width:win.innerWidth,height:win.innerHeight});
    const visible=blocksRef.current.findIndex(block=>Array.from(block.el.getClientRects()).some(rect=>{
      if(settings.layout==='scroll') {
        const iframe=win?.frameElement as HTMLIFrameElement|null;
        const parent=iframe?.closest('.continuous-surface');
        if(!iframe||!parent)return false;
        const top=iframe.getBoundingClientRect().top+rect.top,bottom=iframe.getBoundingClientRect().top+rect.bottom;
        const bounds=parent.getBoundingClientRect();return bottom>bounds.top&&top<bounds.bottom;
      }
      return rect.right>0&&rect.left<(win?.innerWidth??0)&&rect.bottom>0;
    }));
    if(visible>=0&&visible!==anchorRef.current){anchorRef.current=visible;requestWindow();}
  };

  return (
    <div className={`reader${chrome?'':' immersive'}`} style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      {/* 顶部工具栏：瘦身、无圆底衬、无分割线，浮层显隐不挤压正文 */}
      <header className={`reader-topbar${chrome ? '' : ' hidden'}`} aria-hidden={!chrome}>
        <button className="icon-btn" aria-label="返回书架" onClick={async()=>{const pending=pendingRef.current;pendingRef.current=0;if(pending)await addReadingSeconds(book.id,pending).catch(()=>{});onBack(sessionRef.current);}}>‹</button>
        <div className="reader-title">
          <div className="reader-book-title">{book.title}</div>
          <div className="reader-chapter-title">{chapter?.title ?? book.chapters[chapterIndex]?.title ?? ''}</div>
        </div>
        <button className="icon-btn" aria-label="翻译本章" title="翻译本章" onClick={translateWholeChapter}><span className="translate-chapter-symbol">文</span></button>
        <button className="icon-btn" aria-label="目录" onClick={event => {event.currentTarget.focus({preventScroll:true});setTocOpen(true);}}>☰</button>
        <button className="icon-btn aa" aria-label="阅读设置" onClick={event => {event.currentTarget.focus({preventScroll:true});setPanelOpen(true);}}>AA</button>
      </header>

      <div ref={paper} className={`reader-viewport ${settings.layout}`}>
        {settings.layout==='scroll' && <ContinuousSurface book={book} settings={renderSettings} dark={dark}
          controller={continuousRef} suspended={!!auxiliary} onToggle={()=>setChrome(value=>!value)} onLink={followLink}
          onActive={(index,view)=>{
            activeChapter.current=index;setChapterIndex(index);setupBlocks(view,index);
            const updated={...latestBook.current,currentChapter:index};onBookUpdate(updated);void saveBookMeta(updated);
          }} onPosition={updateVisibleLocation} />}
        {settings.layout==='scroll'&&!auxiliary?null:loadError ? <div className="reader-error"><p>{loadError}</p>
          <button className="action-row inline" onClick={()=>void loadChapter(chapterIndex,true)}>重试解析</button></div>
          : !(auxiliary?.chapter??chapter) ? <div className="reader-loading">正在解析本章…</div>
          : <ReadingSurface chapter={(auxiliary?.chapter??chapter)!} href={auxiliary?.href??book.chapters[chapterIndex].href}
              settings={renderSettings} dark={dark} location={auxiliary?undefined:location} end={auxiliary?false:endRef.current}
              overlayOpen={!!overlay} canPrevious={!auxiliary&&chapterIndex>0} canNext={!auxiliary&&chapterIndex<book.chapters.length-1}
              loadNeighbor={async direction=>{const index=chapterIndex+direction;if(auxiliary||index<0||index>=book.chapters.length)return undefined;let cached=await getChapter(book.id,index);if(cached?.version!==CHAPTER_VERSION){const buffer=await getBookFile(book.id);if(!buffer)return undefined;cached=await parseBookChapter(buffer,book,index);await saveChapter(cached);}return cached;}}
              onReady={view=>setupBlocks(view)} onNavigate={direction=>gotoPage(page+direction)}
              onToggle={()=>setChrome(value=>!value)} onLink={followLink} onScrollNext={()=>{}}
              onUpdate={(p,count,loc)=>{setPage(p);setTotalPages(count);updateVisibleLocation(loc);}} />}
      </div>
      {auxiliary && <button className="footnote-return" onClick={returnFromNote}>返回正文</button>}

      {/* 底部：紧凑 iOS 分段控件 */}
      <footer className={`reader-bottombar${chrome ? '' : ' hidden'}`} aria-hidden={!chrome}>
        <div className="seg mode-seg">
          {([['original', '原文'], ['bilingual', '双语'], ['translation', '译文']] as const).map(([v, label]) => (
            <button key={v} className={mode === v ? 'on' : ''} onClick={() => setMode(v as DisplayMode)}>{label}</button>
          ))}
        </div>
        {settings.layout === 'page' && (
          <span className="page-indicator" title={`全书已计算 ${Object.keys(counts).length}/${book.chapters.length} 章`}>{page + 1} / {totalPages}</span>
        )}
        <span className="chapter-indicator">{chapterIndex + 1} / {book.chapters.length}</span>
      </footer>

      {trError && <div className="tr-toast" onClick={() => setTrError('')}>{trError}</div>}

      <Presence open={tocOpen} onDismiss={()=>setTocOpen(false)}>
        <div className="toc-backdrop" onClick={() => setTocOpen(false)}>
          <div className="toc-panel" role="dialog" aria-modal="true" aria-label="书籍目录" onClick={(e) => e.stopPropagation()}>
            <div className="toc-title">{book.title}</div>
            <ul>
              {book.chapters.map((c) => (
                <li key={c.index}>
                  <button
                    className={c.index === chapterIndex ? 'current' : ''}
                    onClick={() => { changeChapter(c.index,false,true); setTocOpen(false); }}
                  >
                    {c.title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Presence>

      <Presence open={panelOpen} onDismiss={()=>setPanelOpen(false)}>
        <SettingsPanel
          settings={settings}
          onSettings={onSettings}
          onClose={() => setPanelOpen(false)}
          dark={dark}
        />
      </Presence>
    </div>
  );
}
