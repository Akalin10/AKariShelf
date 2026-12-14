import DOMPurify from 'dompurify';
import type { BookMeta, ChapterStub, ParsedChapter } from './db';
import { CHAPTER_VERSION, type ImportResult } from './epub';

interface TxtChapterPayload {
  title: string;
  paragraphs: string[];
}

interface TxtBookPayload {
  format: 'akarishelf-txt-v1';
  language: 'zh' | 'en';
  chapters: TxtChapterPayload[];
}

const MAX_TXT_BYTES = 64 * 1024 * 1024;
const MAX_CHAPTER_CHARS = 18000;

const HEADING_PATTERNS = [
  /^\s*(第\s*[0-9零一二三四五六七八九十百千万两〇]+\s*[章节回卷集部篇话](?:[\s：:、.\-—].{0,60})?)\s*$/,
  /^\s*((?:序章?|楔子|引子|前言|后记|尾声|番外)(?:[\s：:、.\-—].{0,40})?)\s*$/,
  /^\s*((?:Chapter|Part)\s+[0-9IVXLCDM]+(?:[\s:.\-—].{0,60})?)\s*$/i,
  /^\s*((?:Prologue|Epilogue)(?:[\s:.\-—].{0,40})?)\s*$/i,
];

const payloadCache = new WeakMap<ArrayBuffer, TxtBookPayload>();

function decodeTextBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) throw new Error('TXT 文件为空');

  // UTF-16 LE / BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // Reject binary payloads containing NUL bytes
  const sampleLimit = Math.min(bytes.length, 4096);
  for (let i = 0; i < sampleLimit; i++) {
    if (bytes[i] === 0) throw new Error('不是有效的纯文本 TXT 文件');
  }

  // UTF-8 BOM or strict UTF-8
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

function isHeadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 72) return false;
  return HEADING_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function splitParagraphs(lines: string[]): string[] {
  const paragraphs: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs;
}

function chunkLongChapter(title: string, paragraphs: string[]): TxtChapterPayload[] {
  const totalChars = paragraphs.reduce((sum, p) => sum + p.length, 0);
  if (totalChars <= MAX_CHAPTER_CHARS) return [{ title, paragraphs }];

  const chunks: TxtChapterPayload[] = [];
  let current: string[] = [];
  let currentChars = 0;
  for (const paragraph of paragraphs) {
    if (current.length > 0 && currentChars + paragraph.length > MAX_CHAPTER_CHARS) {
      chunks.push({
        title: chunks.length === 0 ? title : `${title}（${chunks.length + 1}）`,
        paragraphs: current,
      });
      current = [];
      currentChars = 0;
    }
    current.push(paragraph);
    currentChars += paragraph.length;
  }
  if (current.length > 0) {
    chunks.push({
      title: chunks.length === 0 ? title : `${title}（${chunks.length + 1}）`,
      paragraphs: current,
    });
  }
  return chunks;
}

function stripLeadingMetadata(lines: string[]): string[] {
  let start = 0;
  while (start < Math.min(lines.length, 10)) {
    const trimmed = lines[start].trim();
    if (!trimmed || /^(?:书名|作者|Title|Author)\s*[：:]/i.test(trimmed)) {
      start++;
    } else {
      break;
    }
  }
  return lines.slice(start);
}

function splitIntoChapters(text: string): TxtChapterPayload[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = stripLeadingMetadata(normalized.split('\n'));
  const rawSections: { title: string; lines: string[] }[] = [];

  let currentTitle = '';
  let currentLines: string[] = [];

  for (const line of lines) {
    if (isHeadingLine(line)) {
      const body = splitParagraphs(currentLines);
      if (body.length > 0) {
        rawSections.push({ title: currentTitle || '序言', lines: currentLines });
      }
      currentTitle = line.trim();
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }
  const trailingBody = splitParagraphs(currentLines);
  if (trailingBody.length > 0) {
    rawSections.push({
      title: currentTitle || (rawSections.length === 0 ? '第 1 章' : `第 ${rawSections.length + 1} 章`),
      lines: currentLines,
    });
  }

  const chapters: TxtChapterPayload[] = [];
  for (const section of rawSections) {
    const paragraphs = splitParagraphs(section.lines);
    if (paragraphs.length === 0) continue;
    chapters.push(...chunkLongChapter(section.title, paragraphs));
  }
  return chapters;
}

function detectLanguage(text: string): 'zh' | 'en' {
  const sample = text.slice(0, 4000);
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (sample.match(/[a-zA-Z]/g) ?? []).length;
  return cjk >= latin / 3 ? 'zh' : 'en';
}

function extractAuthor(text: string): string {
  const head = text.slice(0, 1000).split(/\r?\n/).slice(0, 12);
  for (const line of head) {
    const m = line.trim().match(/^(?:作者|Author)\s*[：:]\s*(.{1,40})$/i);
    if (m?.[1]) return m[1].trim();
  }
  return '未知作者';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function importTxt(file: File, id: string): Promise<ImportResult> {
  if (file.size > MAX_TXT_BYTES) {
    throw new Error('TXT 文件超过 64 MB 限制，请拆分后再导入');
  }
  const rawBuffer = await file.arrayBuffer();
  const decoded = decodeTextBytes(rawBuffer);
  const chaptersData = splitIntoChapters(decoded);
  if (chaptersData.length === 0) {
    throw new Error('TXT 文件中没有找到可读正文');
  }

  const language = detectLanguage(decoded);
  const payload: TxtBookPayload = {
    format: 'akarishelf-txt-v1',
    language,
    chapters: chaptersData,
  };
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  payloadCache.set(buffer, payload);

  const title = file.name.replace(/\.txt$/i, '').trim() || '未命名文本';
  const author = extractAuthor(decoded);
  const chapters: ChapterStub[] = chaptersData.map((ch, index) => ({
    index,
    title: ch.title,
    href: `txt:chapter:${index}`,
    parsed: false,
  }));

  const meta: BookMeta = {
    id,
    title,
    author,
    language,
    coverBlob: null,
    chapters,
    cssText: '',
    currentChapter: 0,
    addedAt: Date.now(),
  };
  return { meta, buffer };
}

function readPayload(buffer: ArrayBuffer): TxtBookPayload {
  let payload = payloadCache.get(buffer);
  if (!payload) {
    const parsed = JSON.parse(new TextDecoder().decode(buffer)) as Partial<TxtBookPayload>;
    if (parsed.format !== 'akarishelf-txt-v1' || !Array.isArray(parsed.chapters)) {
      throw new Error('TXT 缓存数据格式无效');
    }
    payload = parsed as TxtBookPayload;
    payloadCache.set(buffer, payload);
  }
  return payload;
}

export async function parseTxtChapter(buffer: ArrayBuffer, meta: BookMeta, index: number): Promise<ParsedChapter> {
  const stub = meta.chapters[index];
  if (!stub) throw new Error('章节不存在');
  const payload = readPayload(buffer);
  const entry = payload.chapters[index];
  if (!entry) throw new Error('TXT 章节内容缺失');

  const rawHtml =
    `<section class="txt-chapter"><h1>${escapeHtml(entry.title)}</h1>` +
    entry.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('') +
    '</section>';
  const html = DOMPurify.sanitize(rawHtml, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'video', 'audio', 'link', 'meta', 'base', 'style'],
  });

  return {
    bookId: meta.id,
    index,
    title: stub.title,
    version: CHAPTER_VERSION,
    html,
    css: '.txt-chapter h1{font-size:1.35em;line-height:1.35;margin:0 0 1em}.txt-chapter p{text-indent:2em;margin:.55em 0}',
    language: payload.language || meta.language || 'zh',
    direction: 'ltr',
    bodyAttributes: {},
  };
}
