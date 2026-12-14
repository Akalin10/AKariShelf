import JSZip from 'jszip';
import DOMPurify from 'dompurify';
import {resolvePublisherFonts} from './publisher-style';
import type { BookMeta, ChapterStub, ParsedChapter } from './db';

// ---------- 路径工具 ----------

function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(0, i + 1) : '';
}
function resolvePath(baseDir: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0]);
  const parts = (baseDir + clean).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '.' || p === '') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}
function fileName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1];
}

function xmlDoc(text: string): Document {
  return new DOMParser().parseFromString(text, 'application/xml');
}
function textOf(el: Element | null): string {
  return el?.textContent?.trim() ?? '';
}
/** 按本地名查元素（EPUB 的 XML 命名空间不统一，用本地名最稳） */
function byLocalName(root: ParentNode, name: string): Element[] {
  return Array.from(root.querySelectorAll('*')).filter((e) => e.localName === name);
}
function firstByLocalName(root: ParentNode, name: string): Element | null {
  return byLocalName(root, name)[0] ?? null;
}

// ---------- 导入：只存原文件 + 读元信息/封面/目录桩，立即完成 ----------

export interface ImportResult {
  meta: BookMeta;
  buffer: ArrayBuffer;
}

export async function importEpub(file: File, id: string): Promise<ImportResult> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) throw new Error('不是有效的 EPUB 文件（缺少 container.xml）');
  const container = xmlDoc(await containerFile.async('text'));
  const rootfile = firstByLocalName(container, 'rootfile');
  const opfPath = rootfile?.getAttribute('full-path') ?? 'OEBPS/content.opf';
  const opfDir = dirOf(opfPath);

  const opfFile = zip.file(opfPath);
  if (!opfFile) throw new Error('不是有效的 EPUB 文件（缺少 OPF）');
  const opf = xmlDoc(await opfFile.async('text'));

  const metadata = firstByLocalName(opf, 'metadata') ?? opf;
  const title = textOf(firstByLocalName(metadata, 'title')) || file.name.replace(/\.epub$/i, '');
  const author = textOf(firstByLocalName(metadata, 'creator')) || '未知作者';
  const language = textOf(firstByLocalName(metadata, 'language')) || '';

  // manifest: id -> {href, media-type, properties}
  const manifestItems = new Map<string, { href: string; type: string; props: string }>();
  for (const item of byLocalName(opf, 'item')) {
    const mid = item.getAttribute('id');
    if (!mid) continue;
    manifestItems.set(mid, {
      href: item.getAttribute('href') ?? '',
      type: item.getAttribute('media-type') ?? '',
      props: item.getAttribute('properties') ?? '',
    });
  }

  // 封面：先找 properties=cover-image，再找 meta name=cover
  let coverBlob: Blob | null = null;
  let coverItem: { href: string; type: string } | undefined;
  for (const it of manifestItems.values()) {
    if (it.props.includes('cover-image')) { coverItem = it; break; }
  }
  if (!coverItem) {
    const coverMeta = byLocalName(metadata, 'meta').find((m) => m.getAttribute('name') === 'cover');
    const cid = coverMeta?.getAttribute('content');
    if (cid && manifestItems.has(cid)) coverItem = manifestItems.get(cid);
  }
  if (coverItem) {
    const f = zip.file(resolvePath(opfDir, coverItem.href));
    if (f) coverBlob = await f.async('blob');
    if (coverBlob && coverItem.type) coverBlob = new Blob([coverBlob], { type: coverItem.type });
  }

  // 目录标题：优先 NCX，其次 EPUB3 nav
  const tocTitles = new Map<string, string>(); // 规范化后的文件名 -> 标题
  const ncxItem = [...manifestItems.values()].find((i) => i.type === 'application/x-dtbncx+xml');
  const navItem = [...manifestItems.values()].find((i) => i.props.includes('nav'));
  if (ncxItem) {
    const f = zip.file(resolvePath(opfDir, ncxItem.href));
    if (f) {
      const ncx = xmlDoc(await f.async('text'));
      for (const np of byLocalName(ncx, 'navPoint')) {
        const src = firstByLocalName(np, 'content')?.getAttribute('src') ?? '';
        const label = textOf(firstByLocalName(np, 'text'));
        if (src && label) tocTitles.set(fileName(resolvePath(opfDir, src)), label);
      }
    }
  } else if (navItem) {
    const f = zip.file(resolvePath(opfDir, navItem.href));
    if (f) {
      const navDoc = new DOMParser().parseFromString(await f.async('text'), 'text/html');
      navDoc.querySelectorAll('a[href]').forEach((a) => {
        const href = a.getAttribute('href') ?? '';
        const label = a.textContent?.trim() ?? '';
        if (href && label) tocTitles.set(fileName(href), label);
      });
    }
  }

  // spine -> 章节桩
  const chapters: ChapterStub[] = [];
  for (const ref of byLocalName(opf, 'itemref')) {
    const idref = ref.getAttribute('idref');
    if (!idref) continue;
    const item = manifestItems.get(idref);
    if (!item) continue;
    if (item.type !== 'application/xhtml+xml') continue;
    const href = resolvePath(opfDir, item.href);
    const idx = chapters.length;
    chapters.push({
      index: idx,
      title: tocTitles.get(fileName(href)) || `第 ${idx + 1} 章`,
      href,
      parsed: false,
    });
  }
  if (chapters.length === 0) throw new Error('EPUB 中没有找到可读章节');

  const meta: BookMeta = {
    id, title, author, language, coverBlob, chapters,
    cssText: '', currentChapter: 0, addedAt: Date.now(),
  };
  return { meta, buffer };
}

// ---------- 章节解析：打开书时才做，结果缓存进 IndexedDB ----------

const IMG_EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
};

export const CHAPTER_VERSION = 5;
const zipCache = new WeakMap<ArrayBuffer, Promise<JSZip>>();
function archive(buffer: ArrayBuffer) {
  let pending = zipCache.get(buffer);
  if (!pending) { pending = JSZip.loadAsync(buffer); zipCache.set(buffer, pending); }
  return pending;
}
const localResource = (url: string) => !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url);
const resourceCache=new WeakMap<JSZip,Promise<Set<string>>>();
function publicationResources(zip:JSZip):Promise<Set<string>> {
  let result=resourceCache.get(zip);if(result)return result;
  result=(async()=>{
    const container=xmlDoc(await zip.file('META-INF/container.xml')!.async('text'));
    const path=firstByLocalName(container,'rootfile')?.getAttribute('full-path');
    if(!path)throw new Error('EPUB 资源清单缺失');
    const opf=xmlDoc(await zip.file(path)!.async('text'));
    return new Set(byLocalName(opf,'item').map(item=>resolvePath(dirOf(path),item.getAttribute('href')??'')));
  })();resourceCache.set(zip,result);return result;
}
async function asset(zip: JSZip, allowed:Set<string>, base: string, url: string): Promise<string> {
  if (/^data:(?:image\/|font\/|application\/(?:font|x-font|vnd\.ms-fontobject))/i.test(url)) return url;
  if (url.startsWith('#')) return url;
  if (!localResource(url)) return '';
  const path = resolvePath(base, url);
  const file = zip.file(path);
  if (!file) return '';
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const mime = IMG_EXT_MIME[ext] ?? ({woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf'} as Record<string,string>)[ext] ?? 'application/octet-stream';
  return `data:${mime};base64,${await file.async('base64')}${url.includes('#') ? '#' + url.split('#')[1] : ''}`;
}
async function stylesheet(zip: JSZip, allowed:Set<string>, text: string, base: string, seen = new Set<string>()): Promise<string> {
  const imports = [...text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"'\s;)]+)["']?\s*\)?([^;]*);/gi)];
  for (const match of imports) {
    const path = resolvePath(base, match[1]);
    let replacement = '';
    if (localResource(match[1]) && !seen.has(path) && seen.size < 32) {
      seen.add(path);
      const file = zip.file(path);
      if (file) replacement = await stylesheet(zip, allowed, await file.async('text'), dirOf(path), seen);
      if (match[2].trim()) replacement = `@media ${match[2]} {${replacement}}`;
    }
    text = text.replace(match[0], replacement);
  }
  const urls = [...text.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)];
  for (const match of urls) text = text.replace(match[0], `url("${await asset(zip, allowed, base, match[2])}")`);
  return text.replace(/<\/style/gi, '<\\/style').replace(/expression\s*\([^)]*\)/gi, '');
}

export async function parseChapter(buffer: ArrayBuffer, meta: BookMeta, index: number): Promise<ParsedChapter> {
  const stub = meta.chapters[index];
  if (!stub) throw new Error('章节不存在');
  const zip = await archive(buffer);
  const file = zip.file(stub.href);
  if (!file) throw new Error(`章节文件缺失：${stub.href}`);
  const doc = new DOMParser().parseFromString(await file.async('text'), 'text/html');
  const base = dirOf(stub.href);
  const allowed=await publicationResources(zip);
  const styles: string[] = [];
  for (const el of doc.querySelectorAll('link[rel="stylesheet"], style')) {
    if (el.tagName.toLowerCase() === 'style') styles.push(await stylesheet(zip, allowed, el.textContent ?? '', base));
    else {
      const href = el.getAttribute('href') ?? '';
      if (!localResource(href)) continue;
      const path = resolvePath(base, href), css = zip.file(path);
      if (css) styles.push(await stylesheet(zip, allowed, await css.async('text'), dirOf(path)));
    }
    el.remove();
  }
  for (const el of doc.body.querySelectorAll('img, image, source')) {
    const src = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('xlink:href') || el.getAttribute('srcset')?.split(',')[0].trim().split(/\s+/)[0];
    el.removeAttribute('srcset');
    if (!src) continue;
    const url = await asset(zip, allowed, base, src);
    if(!url&&el.localName==='img'){el.setAttribute('data-reader-unavailable','missing');el.setAttribute('aria-label','书内图像资源缺失');el.setAttribute('src','data:image/png;base64,AA==');continue;}
    if (el.localName === 'image') { el.setAttribute('href', url); el.setAttribute('xlink:href', url); }
    else if(el.localName==='source')el.setAttribute('srcset',url);
    else el.setAttribute('src', url);
  }
  // Give picture images a local fallback as well: some older WebViews and HTML
  // sanitizers do not accept data URLs in source/srcset consistently.
  for(const picture of doc.body.querySelectorAll('picture')) {
    const image=picture.querySelector('img'),source=picture.querySelector('source[srcset]');
    if(image&&!image.getAttribute('src')&&source)image.setAttribute('src',source.getAttribute('srcset')!);
  }
  for (const el of doc.body.querySelectorAll('[style]')) {
    el.setAttribute('style', await stylesheet(zip, allowed, el.getAttribute('style') ?? '', base));
  }
  for (const link of doc.body.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') ?? '';
    if (localResource(href)) {
      const fragment = href.includes('#') ? '#' + href.split('#').slice(1).join('#') : '';
      link.setAttribute('data-epub-href', (href.startsWith('#') ? stub.href : resolvePath(base, href)) + fragment);
      link.setAttribute('href', '#');
    } else link.removeAttribute('href');
  }
  const resolvedCSS=resolvePublisherFonts(styles.join('\n'),doc.body);
  const html = DOMPurify.sanitize(doc.body.innerHTML, {
    FORBID_TAGS: ['script','iframe','object','embed','form','input','button','video','audio','link','meta','base','style'],
    ADD_ATTR: ['epub:type','xmlns:epub','data-epub-href'],
  });
  const bodyAttributes: Record<string,string> = {};
  for (const name of ['class','id','lang','dir']) {
    const value = doc.body.getAttribute(name); if (value) bodyAttributes[name] = value;
  }
  if(doc.body.hasAttribute('style'))bodyAttributes.style=await stylesheet(zip,allowed,doc.body.getAttribute('style')!,base);
  return {bookId:meta.id,index,title:stub.title,version:CHAPTER_VERSION,html,css:resolvedCSS,
    language:doc.documentElement.getAttribute('xml:lang') || doc.documentElement.lang || meta.language || 'en',
    direction:doc.documentElement.dir || doc.body.dir || 'ltr',bodyAttributes};
}
