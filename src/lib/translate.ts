import {protect,cacheSource} from './glossary';
import { getTranslation, saveTranslation, translationKey } from './db';
import { TARGET_LANGS, type Settings } from './settings';

// ---------- 翻译引擎 ----------
// 按阅读位置锚点优先排队；小批次（≤600 字符、≤6 段）；3 路并发；在途去重；
// 不可译段落跳过；译文永久缓存（IndexedDB）；失败自动重试 3 次。

export interface BlockRef {
  bookId: string;
  chapterIndex: number;
  blockIndex: number;
  text: string;
  markup?:string;
}

export type BlockStatus = 'queued' | 'loading' | 'done' | 'error' | 'skip';

const MAX_CHARS = 600;
const MAX_BLOCKS = 6;
const CONCURRENCY = 3;
const MAX_RETRIES = 3;

/** 不可译：纯数字/标点、裸 URL/邮箱、或已是目标语言 */
export function isUntranslatable(text: string, targetLang: string): boolean {
  const t = text.trim();
  if (t.length < 2) return true;
  if (!/[\p{L}]/u.test(t)) return true; // 没有任何字母（纯数字标点符号）
  if (/^https?:\/\/\S+$/i.test(t) || /^\S+@\S+\.\S+$/.test(t)) return true;
  const hasCJK = /[\u4e00-\u9fff]/.test(t);
  const hasKana = /[\u3040-\u30ff]/.test(t);
  const hasHangul = /[\uac00-\ud7af]/.test(t);
  const hasLatin = /[a-zA-Z]/.test(t);
  switch (targetLang) {
    case 'zh':
    case 'zh-TW':
      return hasCJK && !hasLatin && !hasKana && !hasHangul;
    case 'en':
      return hasLatin && !hasCJK && !hasKana && !hasHangul;
    case 'ja':
      return hasKana;
    case 'ko':
      return hasHangul && !hasCJK;
    default:
      return false;
  }
}

interface Job {
  ref: BlockRef;
  key: string;
  priority: number; // 越小越优先（距锚点距离）
  attempts: number;
  settings: Settings; // 排队时固定语言与接口，避免设置变化污染旧语言缓存
}

type Listener = (key: string, status: BlockStatus, text?: string) => void;

export class TranslationEngine {
  private queue: Job[] = [];
  private inFlight = new Map<string, Job>();
  private statuses = new Map<string, BlockStatus>();
  private running = 0;
  private lookups=new Map<string,Promise<void>>();
  private completed=new Map<string,string>();
  private listeners = new Set<Listener>();
  private paused = false;
  private settings: Settings;

  constructor(settings: Settings) {
    this.settings = settings;
  }

  updateSettings(s: Settings) {
    this.settings = s;
  }
  setPaused(p: boolean) {
    this.paused = p;
    if (!p) this.pump();
  }
  onUpdate(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  statusOf(key: string): BlockStatus | undefined {
    return this.statuses.get(key);
  }

  private emit(key: string, status: BlockStatus, text?: string) {
    if(this.statuses.get(key)==='done'&&status!=='done')return;
    this.statuses.set(key, status);
    this.listeners.forEach((fn) => fn(key, status, text));
  }

  /** 请求翻译一段：先查缓存，命中直接回调 done */
  async request(ref: BlockRef, priority: number): Promise<void> {
    const settings={...this.settings};
    const key=translationKey(ref.bookId,ref.chapterIndex,ref.blockIndex,settings.targetLang,cacheSource(ref.text,settings));
    const done=this.completed.get(key);if(done!==undefined){this.emit(key,'done',done);return;}
    if(isUntranslatable(ref.text,settings.targetLang)){this.emit(key,'skip');return;}
    if(this.inFlight.has(key))return;
    const queued=this.queue.find(job=>job.key===key);if(queued){queued.priority=Math.min(queued.priority,priority);return;}
    const pending=this.lookups.get(key);if(pending)return pending;
    const lookup=(async()=>{
      const cached=await getTranslation(key);
      if(cached!==undefined){this.completed.set(key,cached);this.emit(key,'done',cached);return;}
      if(this.inFlight.has(key)||this.queue.some(job=>job.key===key))return;
      this.queue.push({ref,key,priority,attempts:0,settings});this.emit(key,'queued');this.pump();
    })();
    this.lookups.set(key,lookup);
    try{await lookup;}finally{if(this.lookups.get(key)===lookup)this.lookups.delete(key);}
  }

  /** 整章翻译：把一章所有段落按顺序入队 */
  async requestChapter(bookId: string, chapterIndex: number, blocks: { index: number; text: string; markup?:string }[]): Promise<void> {
    for (const b of blocks) {
      await this.request({ bookId, chapterIndex, blockIndex: b.index, text: b.text,markup:b.markup }, b.index);
    }
  }

  private pump() {
    if (this.paused) return;
    while (this.running < CONCURRENCY && this.queue.length > 0) {
      this.queue.sort((a, b) => a.priority - b.priority);
      // 攒一个小批次：同书同章优先，总字符 ≤600、段数 ≤6
      const batch: Job[] = [];
      let chars = 0;
      const rest: Job[] = [];
      for (const job of this.queue) {
        const sameGroup =
          batch.length === 0 ||
          (job.ref.bookId === batch[0].ref.bookId && job.ref.chapterIndex === batch[0].ref.chapterIndex &&
           job.settings.targetLang === batch[0].settings.targetLang &&
           job.settings.apiBase === batch[0].settings.apiBase &&
           job.settings.apiModel === batch[0].settings.apiModel &&
           job.settings.apiKey === batch[0].settings.apiKey);
        if (sameGroup && batch.length < MAX_BLOCKS &&
            (chars + job.ref.text.length <= MAX_CHARS || batch.length === 0)) {
          batch.push(job);
          chars += job.ref.text.length;
        } else {
          rest.push(job);
        }
      }
      this.queue = rest;
      if (batch.length === 0) break;
      for (const j of batch) {
        this.inFlight.set(j.key, j);
        this.emit(j.key, 'loading');
      }
      this.running++;
      void this.runBatch(batch);
    }
  }

  private async runBatch(batch: Job[]) {
    try {
      const protectedTexts=batch.map(({ref,settings})=>{
        const plain=protect(ref.text,settings);
        if(!ref.markup)return plain;
        const styled=protect(ref.markup,settings);
        // A term can span two publisher nodes. Keep the complete name intact.
        return JSON.stringify(styled.hits)===JSON.stringify(plain.hits)?styled:plain;
      });
      const texts=protectedTexts.map(item=>item.input);
      let results: (string | null)[];
      if (texts.length === 1 && texts[0].length > MAX_CHARS) {
        // 长段落单独分片请求，仍遵守每次最多600字符；整段完成才写缓存。
        const parts: string[] = [];
        for (let offset = 0; offset < texts[0].length;) {
          let end = Math.min(offset + MAX_CHARS, texts[0].length);
          if(end<texts[0].length){
            const start=texts[0].lastIndexOf('⟦',end-1);
            if(start>offset&&texts[0].indexOf('⟧',start)>=end)end=start;
            const tag=texts[0].lastIndexOf('<',end-1);
            if(tag>offset&&texts[0].indexOf('>',tag)>=end)end=tag;
          }
          const code = texts[0].charCodeAt(end - 1);
          if (code >= 0xd800 && code <= 0xdbff) end--;
          const [part] = await this.callApi([texts[0].slice(offset, end)], batch[0].settings);
          if (!part) throw new Error('服务商返回为空');
          parts.push(part);
          offset = end;
        }
        results = [parts.join('')];
      } else {
        results = await this.callApi(texts, batch[0].settings);
      }
      for (let i = 0; i < batch.length; i++) {
        const job = batch[i];
        let text=results[i]?.trim();
        if(text)try{text=protectedTexts[i].restore(text);}catch{text=undefined;}
        if (text) {
          this.completed.set(job.key,text);this.emit(job.key,'done',text);
          await saveTranslation(job.key,text).catch(()=>{});
          this.inFlight.delete(job.key);
        } else {
          this.inFlight.delete(job.key);
          this.handleFailure(job, '服务商返回为空');
        }
      }
    } catch (e) {
      for (const job of batch) {
        this.inFlight.delete(job.key);
        this.handleFailure(job, e instanceof Error ? e.message : String(e));
      }
    } finally {
      this.running--;
      this.pump();
    }
  }

  private handleFailure(job: Job, _msg: string) {
    if(this.completed.has(job.key))return;
    job.attempts++;
    if (job.attempts < MAX_RETRIES) {
      this.queue.push(job);
      this.emit(job.key, 'queued');
    } else {
      this.emit(job.key, 'error');
    }
  }

  /** 调 OpenAI 兼容接口：要求返回 JSON 数组，逐段对应 */
  private async callApi(texts: string[], settings: Settings): Promise<(string | null)[]> {
    const { apiBase, apiModel, apiKey, targetLang } = settings;
    if (!apiKey.trim()) {
      throw new Error('尚未填写翻译 API 密钥（请在 设置 → 翻译设置 中填写）');
    }
    const base = validateApiBase(apiBase);
    const langName = TARGET_LANGS.find((l) => l.code === targetLang)?.promptName ?? 'Simplified Chinese';
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: apiModel.trim(),
        messages: [
          {
            role: 'system',
            content:
              `You are a professional literary translator. Translate each input paragraph into ${langName}. ` +
              'Return ONLY a JSON array of strings, one translated string per input paragraph, in the same order. No markdown fences, no explanations. Preserve each ⟦Gnumber⟧ placeholder exactly once in its original paragraph. Keep <em> and <strong> around the corresponding translated words. Do not add emphasis. Use natural spacing.',
          },
          { role: 'user', content: JSON.stringify(texts) },
        ],
        temperature: 0.3,
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      throw new Error(formatApiHttpError(res.status));
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content ?? '';
    const cleaned = content.replace(/```json|```/g, '').trim();
    try {
      const arr = JSON.parse(cleaned) as unknown;
      if (Array.isArray(arr)&&arr.length===texts.length) {
        return texts.map((_, i) => (typeof arr[i] === 'string' ? (arr[i] as string) : null));
      }
    } catch {
      /* 落到单段兜底 */
    }
    // 兜底：只有一段时直接把整段文本当译文
    if (texts.length === 1 && cleaned && !cleaned.startsWith('[')&&!cleaned.startsWith('{')) return [cleaned];
    return texts.map(() => null);
  }
}

export function validateApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('请填写翻译 API 地址');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('API 地址格式不正确，请以 https:// 开头');
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new Error('出于安全考虑，远程翻译接口必须使用 HTTPS 协议（仅本机 localhost 允许 HTTP）');
  }
  return trimmed;
}

function formatApiHttpError(status: number): string {
  if (status === 401 || status === 403) return `接口鉴权失败（${status}），请检查 API 密钥是否正确`;
  if (status === 404) return '接口地址或模型名称不存在（404），请检查 API 地址末尾及模型名';
  if (status === 429) return '翻译请求过于频繁或额度不足（429），请稍后重试';
  return `翻译接口返回 ${status}，请检查地址、模型与密钥`;
}

/** 测试连接：发一条最小请求确认地址/模型/密钥可用 */
export async function testConnection(s: Settings): Promise<string> {
  if (!s.apiKey.trim()) throw new Error('尚未填写翻译 API 密钥（请在 设置 → 翻译设置 中填写）');
  const base = validateApiBase(s.apiBase);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey.trim()}` },
      body: JSON.stringify({
        model: s.apiModel.trim(),
        messages: [{ role: 'user', content: 'Reply with the single word: OK' }],
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(formatApiHttpError(res.status));
    return '连接成功，接口可用';
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('无法连接接口（请检查网络或确认服务商允许浏览器/WebView 跨域请求）');
    }
    throw err;
  }
}
