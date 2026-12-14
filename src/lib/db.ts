import { get, set, del, keys, type UseStore } from 'idb-keyval';

// ---------- 数据模型 ----------

export interface ChapterStub {
  index: number;
  title: string;
  href: string; // 在 OPF 所在目录下的相对路径
  parsed: boolean;
}

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  language: string;
  coverBlob: Blob | null;
  chapters: ChapterStub[];
  cssText: string; // 书籍自带样式（已作用域化前的原始文本，渲染时处理）
  currentChapter: number;
  addedAt: number;
}

export interface ParsedChapter {
  version?: number;
  css?: string;
  language?: string;
  direction?: string;
  bodyAttributes?: Record<string, string>;
  bookId: string;
  index: number;
  title: string;
  html: string; // 消毒后的 XHTML body 内容（图片已换成 object URL 占位符在渲染时处理）
}

// ---------- IndexedDB 分区 ----------

// 同一数据库的全部分区必须在同一次版本升级中创建；createStore 只会在首次
// 建库时创建单个分区。版本 2 同时补齐旧版本遗漏的分区，保留已有书籍。
const STORE_NAMES = ['books', 'files', 'chapters', 'translations', 'reading-time'];
let database: Promise<IDBDatabase> | undefined;
function useStore(name: string): UseStore {
  return (mode, callback) => {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open('akarishelf', 2);
        request.onupgradeneeded = () => {
          for (const store of STORE_NAMES) {
            if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
          }
        };
        request.onerror = () => { database = undefined; reject(request.error); };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); database = undefined; };
          db.onclose = () => { database = undefined; };
          resolve(db);
        };
      });
    }
    return database.then((db) => callback(db.transaction(name, mode).objectStore(name)));
  };
}
const booksStore = useStore('books'); // id -> BookMeta（不含原文件）
const filesStore = useStore('files'); // id -> ArrayBuffer（EPUB 原文件）
const chaptersStore = useStore('chapters'); // `${bookId}:${index}` -> ParsedChapter
const translationsStore = useStore('translations'); // `${bookId}:${chIdx}:${blockIdx}:${lang}` -> string
const readingTimeStore = useStore('reading-time'); // bookId -> 累计秒数

export interface ReadingLocation {
  chapter: number;
  href: string;
  node: number;
  offset: number;
  quote: string;
  element?: number;
}
export const getLocation = (id: string) => get<ReadingLocation>(`location:${id}`, chaptersStore);
export const saveLocation = (id: string, location: ReadingLocation) => set(`location:${id}`, location, chaptersStore);
export const getPageCount = (id: string, key: string) => get<number>(`layout:${id}:${key}`, chaptersStore);
export async function savePageCount(id: string, key: string, count: number) {
  await set(`layout:${id}:${key}`, count, chaptersStore);
  const cached=(await keys(chaptersStore)).filter(k=>String(k).startsWith(`layout:${id}:`));
  for(const stale of cached.slice(0,Math.max(0,cached.length-512)))await del(stale,chaptersStore);
}

export async function saveBookMeta(meta: BookMeta): Promise<void> {
  // Some WebKit ports reject Blob structured clones in IndexedDB; portable bytes
  // also keep native/web storage migration independent of Blob implementation.
  const coverBytes=meta.coverBlob ? await meta.coverBlob.arrayBuffer() : undefined;
  await set(meta.id, {...meta,coverBlob:null,coverBytes,coverType:meta.coverBlob?.type}, booksStore);
}
type StoredMeta=BookMeta & {coverBytes?:ArrayBuffer;coverType?:string};
function hydrate(meta:StoredMeta|undefined):BookMeta|undefined {
  if(!meta)return undefined;
  if(meta.coverBytes) return {...meta,coverBlob:new Blob([meta.coverBytes],{type:meta.coverType||'image/jpeg'})};
  return meta;
}
export async function getBookMeta(id: string): Promise<BookMeta | undefined> {
  return hydrate(await get<StoredMeta>(id, booksStore));
}
export async function listBooks(): Promise<BookMeta[]> {
  const ks = await keys(booksStore);
  const out: BookMeta[] = [];
  for (const k of ks) {
    const m = hydrate(await get<StoredMeta>(k as string, booksStore));
    if (m) out.push(m);
  }
  return out.sort((a, b) => a.addedAt - b.addedAt);
}

export async function saveBookFile(id: string, buf: ArrayBuffer): Promise<void> {
  await set(id, buf, filesStore);
}
export async function getBookFile(id: string): Promise<ArrayBuffer | undefined> {
  return get<ArrayBuffer>(id, filesStore);
}

export async function saveChapter(ch: ParsedChapter): Promise<void> {
  await set(`${ch.bookId}:${ch.index}`, ch, chaptersStore);
}
export async function getChapter(bookId: string, index: number): Promise<ParsedChapter | undefined> {
  return get<ParsedChapter>(`${bookId}:${index}`, chaptersStore);
}

export function translationKey(bookId: string, chIdx: number, blockIdx: number, lang: string, text?:string): string {
  let hash=2166136261;
  if(text)for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return `${bookId}:${chIdx}:${blockIdx}:${text?'s'+(hash>>>0).toString(36)+':':''}${lang}`;
}
export async function getTranslation(key: string): Promise<string | undefined> {
  return get<string>(key, translationsStore);
}
export async function saveTranslation(key: string, text: string): Promise<void> {
  await set(key, text, translationsStore);
}

export async function getReadingSeconds(bookId: string): Promise<number> {
  return (await get<number>(bookId, readingTimeStore)) ?? 0;
}
export async function addReadingSeconds(bookId: string, delta: number): Promise<number> {
  const cur = await getReadingSeconds(bookId);
  const next = cur + delta;
  await set(bookId, next, readingTimeStore);
  return next;
}
export async function allReadingSeconds(): Promise<Map<string, number>> {
  const ks = await keys(readingTimeStore);
  const map = new Map<string, number>();
  for (const k of ks) {
    const v = await get<number>(k as string, readingTimeStore);
    map.set(k as string, v ?? 0);
  }
  return map;
}

/** 删除一本书的全部数据：元信息、原文件、已解析章节、缓存译文、阅读时长 */
export async function deleteBookEverywhere(id: string): Promise<void> {
  await del(`location:${id}`, chaptersStore);
  for (const key of await keys(chaptersStore)) {
    if (String(key).startsWith(`layout:${id}:`)) await del(key, chaptersStore);
  }
  await del(id, booksStore);
  await del(id, filesStore);
  await del(id, readingTimeStore);
  const chKeys = (await keys(chaptersStore)).filter((k) => String(k).startsWith(`${id}:`));
  for (const k of chKeys) await del(k, chaptersStore);
  const trKeys = (await keys(translationsStore)).filter((k) => String(k).startsWith(`${id}:`));
  for (const k of trKeys) await del(k, translationsStore);
}
