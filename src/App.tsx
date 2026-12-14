import { useCallback, useEffect, useState,useRef } from 'react';
import type { BookMeta } from './lib/db';
import { listBooks, saveBookMeta, saveBookFile, allReadingSeconds, deleteBookEverywhere } from './lib/db';
import { importBook } from './lib/book';
import { loadSettings,loadSettingsAsync, saveSettings,flushSettings, type Settings } from './lib/settings';
import { applyTheme, resolveDark } from './lib/themes';
import Shelf from './components/Shelf';
import Reader from './components/Reader';
import Presence from './components/Presence';
import GlobalSettings from './components/GlobalSettings';

export default function App() {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [secondsByBook, setSecondsByBook] = useState<Map<string, number>>(new Map());
  const [settings, setSettingsState] = useState<Settings>(() => loadSettings());
  const [homeTab,setHomeTab]=useState<'library'|'settings'>('library');
  const [lastSession,setLastSession]=useState<{bookId:string;seconds:number}>();
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [loading,setLoading]=useState(true);
  const [importError, setImportError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<BookMeta | null>(null);
  const [dark, setDark] = useState(() => resolveDark(settings.appearance));

  const refresh = useCallback(async () => {
    try {
      setBooks(await listBooks());
      setSecondsByBook(await allReadingSeconds());
    } catch (e) {
      setImportError(e instanceof Error ? e.message : '读取本地书架失败，请刷新或检查浏览器存储权限');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // 主题：外观/预设变化实时生效；跟随系统时监听系统外观变化
  useEffect(() => {
    applyTheme(settings.appearance, settings.preset);
    setDark(resolveDark(settings.appearance));
    if (settings.appearance !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyTheme('system', settings.preset);
      setDark(mq.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.appearance, settings.preset]);

  const settingsRevision=useRef(0);
  useEffect(()=>{
    let alive=true;void loadSettingsAsync().then(value=>{if(alive&&settingsRevision.current===0)setSettingsState(value);});
    const flush=()=>{void flushSettings();};
    document.addEventListener('visibilitychange',flush);window.addEventListener('pagehide',flush);
    return()=>{alive=false;flush();document.removeEventListener('visibilitychange',flush);window.removeEventListener('pagehide',flush);};
  },[]);
  const setSettings = (s: Settings) => {
    settingsRevision.current++;
    setSettingsState(s);
    saveSettings(s);
  };

  const handleImport = async (file: File) => {
    setImporting(true);
    setImportError('');
    try {
      const id = crypto.randomUUID();
      const { meta, buffer } = await importBook(file, id);
      await saveBookFile(id, buffer);
      await saveBookMeta(meta);
      await refresh();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : '导入失败，请确认文件是有效的 EPUB 或 TXT');
    } finally {
      setImporting(false);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteBookEverywhere(pendingDelete.id);
      setPendingDelete(null);
      await refresh();
    } catch (e) {
      setPendingDelete(null);
      setImportError(e instanceof Error ? e.message : '删除失败，请重试');
    }
  };

  const openBook = books.find((b) => b.id === openBookId) ?? null;
  const totalSeconds = [...secondsByBook.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="app">
      {openBook ? (
        <Reader
          book={openBook}
          settings={settings}
          onSettings={setSettings}
          dark={dark}
          onBack={seconds => {setLastSession({bookId:openBook.id,seconds});setOpenBookId(null);void refresh();}}
          onBookUpdate={(b) => setBooks((prev) => prev.map((x) => (x.id === b.id ? b : x)))}
        />
      ) : (
        <div className="home-shell"><section id="library-view" role="tabpanel" aria-labelledby="library-tab" hidden={homeTab!=='library'}><Shelf
          books={books}
          secondsByBook={secondsByBook}
          onImport={(f) => void handleImport(f)}
          onOpen={(b) => setOpenBookId(b.id)}
          onDelete={(b) => setPendingDelete(b)}
          onDismissError={() => setImportError('')}
          onOpenSettings={() => setHomeTab('settings')}
          importing={importing}
          loading={loading}
          importError={importError}
        /></section><section id="settings-view" role="tabpanel" aria-labelledby="settings-tab" hidden={homeTab!=='settings'}><GlobalSettings settings={settings} onSettings={setSettings} books={books} secondsByBook={secondsByBook} totalSeconds={totalSeconds} lastSession={lastSession}/></section>
        <nav className="home-tab-bar" aria-label="主导航"><div role="tablist" aria-label="首页导航" onKeyDown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();const next=homeTab==='library'?'settings':'library';setHomeTab(next);document.getElementById(`${next}-tab`)?.focus();}}}>
        <span className={`tab-selection ${homeTab}`} aria-hidden="true"/>
        <button id="library-tab" role="tab" aria-selected={homeTab==='library'} aria-controls="library-view" tabIndex={homeTab==='library'?0:-1} onClick={()=>setHomeTab('library')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v16H4zM14 4h6v16h-6zM7 7h1M17 7h1"/></svg><span>书架</span></button>
        <button id="settings-tab" role="tab" aria-selected={homeTab==='settings'} aria-controls="settings-view" tabIndex={homeTab==='settings'?0:-1} onClick={()=>{setHomeTab('settings');void refresh();}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 3-1 3-3 1-2 3 2 2-1 4 3 2 3-1 2 2 3-1 1-3 3-1 1-3-2-2 1-3-3-2-3 1-2-2Z"/><circle cx="11.5" cy="11" r="3"/></svg><span>设置</span></button>
        </div></nav></div>
      )}

      <Presence open={!!pendingDelete} onDismiss={()=>setPendingDelete(null)}>
      {pendingDelete && (
        <div className="dialog-backdrop" onClick={() => setPendingDelete(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">删除《{pendingDelete.title}》？</div>
            <p className="dialog-body">这本书的阅读记录和缓存译文也会一并删除，此操作无法撤销。</p>
            <div className="dialog-actions">
              <button className="dialog-btn" onClick={() => setPendingDelete(null)}>取消</button>
              <button className="dialog-btn danger" onClick={() => void handleDelete()}>删除</button>
            </div>
          </div>
        </div>
      )}
      </Presence>
    </div>
  );
}
