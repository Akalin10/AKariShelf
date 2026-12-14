import {get,set} from 'idb-keyval';
import type { Appearance, PresetId } from './themes';

// ---------- 阅读与翻译设置（localStorage 持久化，缺失给默认值） ----------

export type DisplayMode = 'original' | 'bilingual' | 'translation';
export type LayoutMode = 'page' | 'scroll';
export type LineHeightPreset = 'compact' | 'standard' | 'loose';
export type MarginPreset = 'narrow' | 'standard' | 'wide';

export interface Settings {
  glossaryEnabled?:boolean;
  glossary?:[string,string][];
  appearance: Appearance;
  preset: PresetId;
  fontSize: number; // 15–26 px
  lineHeightPreset: LineHeightPreset;
  lineHeightExact: number; // 1.5–2.6（高级设置精确值，与预设互斥使用：exact 非 null 时优先）
  useExactLineHeight: boolean;
  marginPreset: MarginPreset;
  layout: LayoutMode;
  targetLang: string; // 译文语言代码
  // 翻译 API（OpenAI 兼容；独立版没有平台内置 AI，必须自填）
  apiBase: string;
  apiModel: string;
  apiKey: string;
}

export const TARGET_LANGS: { code: string; name: string; promptName: string }[] = [
  { code: 'zh', name: '简体中文', promptName: 'Simplified Chinese' },
  { code: 'zh-TW', name: '繁體中文', promptName: 'Traditional Chinese' },
  { code: 'en', name: 'English', promptName: 'English' },
  { code: 'ja', name: '日本語', promptName: 'Japanese' },
  { code: 'ko', name: '한국어', promptName: 'Korean' },
];

export const DEFAULT_SETTINGS: Settings = {
  appearance: 'system',
  preset: 'original',
  fontSize: 19,
  lineHeightPreset: 'standard',
  lineHeightExact: 1.65,
  useExactLineHeight: false,
  marginPreset: 'standard',
  layout: 'page',
  targetLang: 'zh',
  apiBase: 'https://api.deepseek.com',
  apiModel: 'deepseek-v4-flash',
  apiKey: '',
};

const KEY = 'akarishelf-settings-v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

const ASYNC_KEY='akarishelf:settings:v2';
let pendingSettings:Settings|undefined,saveTimer:ReturnType<typeof setTimeout>|undefined;
let writing=Promise.resolve();
/** UI updates immediately; IndexedDB writes are serialized and coalesced. */
export function saveSettings(s:Settings):void {
 pendingSettings={...s};clearTimeout(saveTimer);saveTimer=setTimeout(()=>{void flushSettings();},180);
}
export function flushSettings():Promise<void> {
 clearTimeout(saveTimer);const value=pendingSettings;pendingSettings=undefined;
 if(value)writing=writing.catch(()=>{}).then(()=>set(ASYNC_KEY,value)).catch(()=>{});
 return writing;
}
export async function loadSettingsAsync():Promise<Settings> {
 try{return {...loadSettings(),...await get<Settings>(ASYNC_KEY)};}catch{return loadSettings();}
}

/** 阅读行距：精确设置优先，否则采用统一的正文节奏。 */
export function effectiveLineHeight(s: Settings): number {
  if (s.useExactLineHeight) return s.lineHeightExact;
  switch (s.lineHeightPreset) {
    case 'compact': return 1.35;
    case 'loose': return 1.8;
    default: return 1.5;
  }
}

/** 页边距实际值（px）：窄 12 / 标准 20 / 宽 32 */
export function effectiveMargin(s: Settings): number {
  switch (s.marginPreset) {
    case 'narrow': return 12;
    case 'wide': return 32;
    default: return 20;
  }
}
