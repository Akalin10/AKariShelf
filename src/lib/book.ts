import type { BookMeta, ParsedChapter } from './db';
import { CHAPTER_VERSION, importEpub, parseChapter, type ImportResult } from './epub';
import { importTxt, parseTxtChapter } from './txt';

export { CHAPTER_VERSION, type ImportResult };

export async function importBook(file: File, id: string): Promise<ImportResult> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.txt') || file.type === 'text/plain') {
    return importTxt(file, id);
  }
  if (name.endsWith('.epub') || file.type === 'application/epub+zip') {
    return importEpub(file, id);
  }
  throw new Error('不支持的文件格式，请选择 .epub 或 .txt 文件');
}

export async function parseBookChapter(buffer: ArrayBuffer, meta: BookMeta, index: number): Promise<ParsedChapter> {
  const stub = meta.chapters[index];
  if (stub?.href.startsWith('txt:')) {
    return parseTxtChapter(buffer, meta, index);
  }
  return parseChapter(buffer, meta, index);
}
