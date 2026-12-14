import { useEffect, useMemo, useRef, useState } from 'react';
import type { BookMeta } from '../lib/db';
import { formatDuration, bookTierColor, totalTierColor } from '../lib/time';

interface Props {
  books: BookMeta[];
  secondsByBook: Map<string, number>;
  onImport: (file: File) => void;
  onOpen: (book: BookMeta) => void;
  onDelete: (book: BookMeta) => void;
  onDismissError?: () => void;
  onOpenSettings?: () => void;
  importing: boolean;
  loading?:boolean;
  importError: string;
}

function ClockIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function BookCard({ book, seconds, onOpen, onDelete }: {
  book: BookMeta;
  seconds: number;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const [coverUrl, setCoverUrl] = useState<string>('');
  const timer = useRef<number | null>(null);
  const longPressed = useRef(false);

  useEffect(() => {
    if (!book.coverBlob) return;
    const url = URL.createObjectURL(book.coverBlob);
    setCoverUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [book.coverBlob]);

  const startPress = () => {
    longPressed.current = false;
    timer.current = window.setTimeout(() => {
      longPressed.current = true;
      onDelete();
    }, 550); // 长按约 0.55 秒
  };
  const cancelPress = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const handleClick = () => {
    if (longPressed.current) { longPressed.current = false; return; } // 吞掉长按后的 click
    onOpen();
  };

  const color = bookTierColor(seconds);
  const totalChapters = book.chapters.length;
  const pct = totalChapters > 0 ? Math.min(100, (seconds / 3600 / Math.max(1, totalChapters)) * 100) : 0;

  return (
    <li className="glass-card book-card">
      <button
        className="book-card-main"
        onClick={handleClick}
        onPointerDown={startPress}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onContextMenu={(e) => e.preventDefault()}
      >
        {coverUrl ? (
          <img className="book-cover" src={coverUrl} alt="" />
        ) : (
          <div className="book-cover book-cover-placeholder">{book.title.slice(0, 2)}</div>
        )}
        <div className="book-info">
          <div className="book-title">{book.title}</div>
          <div className="book-author">{book.author}</div>
          <div className="book-chips">
            <span className="chip">{totalChapters} 章</span>
            {book.language && <span className="chip">{book.language}</span>}
            <span className="chip">读到第 {Math.min(book.currentChapter + 1, totalChapters)} 章</span>
          </div>
          {seconds >= 60 && (
            <div className="read-badge" style={{ color }}>
              <ClockIcon /> 已读 {formatDuration(seconds)}
            </div>
          )}
          <div className="duration-bar-track">
            <div
              className="duration-bar-fill"
              style={{ width: `${Math.max(4, pct)}%`, backgroundColor: color }}
            />
          </div>
        </div>
      </button>
    </li>
  );
}

export default function Shelf({ books, secondsByBook, onImport, onOpen, onDelete, onDismissError, onOpenSettings, importing, importError,loading=false }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [displayTotal, setDisplayTotal] = useState(0);

  const totalSeconds = useMemo(
    () => books.reduce((sum, b) => sum + (secondsByBook.get(b.id) ?? 0), 0),
    [books, secondsByBook],
  );

  // 总时长数字滚动动画
  useEffect(() => {
    const from = displayTotal;
    const to = totalSeconds;
    if (from === to) return;
    const start = performance.now();
    const dur = 600;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      setDisplayTotal(Math.round(from + (to - from) * t));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalSeconds]);

  const groups = useMemo(() => {
    const map = new Map<string, BookMeta[]>();
    for (const b of books) {
      const arr = map.get(b.author) ?? [];
      arr.push(b);
      map.set(b.author, arr);
    }
    return [...map.entries()];
  }, [books]);

  const totalColor = totalTierColor(totalSeconds);
  const withTime = books
    .map((b) => ({ book: b, sec: secondsByBook.get(b.id) ?? 0 }))
    .filter((x) => x.sec > 0)
    .sort((a, b) => b.sec - a.sec);

  return (
    <div className="shelf">
      <header className="shelf-header">
        <h1>AKariShelf</h1>
        <button
          className="import-btn"
          aria-label="导入 EPUB 或 TXT"
          title="导入 EPUB 或 TXT"
          onClick={() => fileRef.current?.click()}
          disabled={importing}
        >
          +
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".epub,.txt,application/epub+zip,text/plain"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport(f);
            e.target.value = '';
          }}
        />
      </header>

      {importError && (
        <div className="error-banner" role="alert">
          <span>{importError}</span>
          {onDismissError && (
            <button type="button" className="banner-close" aria-label="关闭提示" onClick={onDismissError}>×</button>
          )}
        </div>
      )}
      {importing && <div className="info-banner" role="status">正在导入…<div className="import-skeleton" aria-hidden="true"><span/><span/></div></div>}

      <section className="glass-card stats-card">
        <div className="stats-label">
          <ClockIcon size={15} /> 累计阅读时长
        </div>
        <div className="stats-total" style={{ color: totalColor }}>
          {formatDuration(displayTotal)}
        </div>
        <div className="duration-bar-track tall">
          <div
            className="duration-bar-fill"
            style={{
              width: `${Math.min(100, (totalSeconds / 36000) * 100)}%`,
              backgroundColor: totalColor,
            }}
          />
        </div>
        {withTime.length > 0 && (
          <>
            <div className="dist-bar">
              {withTime.map(({ book, sec }) => (
                <div
                  key={book.id}
                  className="dist-seg"
                  style={{
                    width: `${(sec / Math.max(1, totalSeconds)) * 100}%`,
                    backgroundColor: bookTierColor(sec),
                  }}
                />
              ))}
            </div>
            <div className="dist-legend">
              {withTime.map(({ book, sec }) => (
                <div key={book.id} className="legend-row">
                  <span className="legend-dot" style={{ backgroundColor: bookTierColor(sec) }} />
                  <span className="legend-name">{book.title}</span>
                  <span className="legend-time">{formatDuration(sec)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {loading&&books.length===0&&<div className="shelf-skeleton" role="status" aria-label="正在读取书架"><div className="import-skeleton"><span/><span/></div></div>}
      {books.length === 0&&!loading&&!importing && (
        <section className="glass-card empty-onboarding" aria-label="首次使用指引">
          <h2>欢迎使用 AKariShelf</h2>
          <p className="empty-desc">
            支持导入本地 <strong>EPUB</strong> 与 <strong>TXT</strong> 电子书。书籍文件、阅读进度与时长统计均仅保存在当前设备，离线即可阅读。
          </p>
          <div className="empty-actions">
            <button type="button" className="onboarding-primary" onClick={() => fileRef.current?.click()}>
              导入第一本书
            </button>
            {onOpenSettings && (
              <button type="button" className="onboarding-secondary" onClick={onOpenSettings}>
                配置 AI 翻译
              </button>
            )}
          </div>
          <p className="empty-tip">提示：长按书卡可移除书籍；阅读时轻点屏幕中央呼出工具栏与 AA 排版设置。</p>
        </section>
      )}

      {groups.map(([author, list]) => (
        <section key={author} className="author-group">
          <div className="author-head">
            <span className="author-name">{author}</span>
            <span className="author-count">{list.length} 本</span>
            <span className="author-line" />
          </div>
          <ul className="book-list">
            {list.map((b) => (
              <BookCard
                key={b.id}
                book={b}
                seconds={secondsByBook.get(b.id) ?? 0}
                onOpen={() => onOpen(b)}
                onDelete={() => onDelete(b)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
