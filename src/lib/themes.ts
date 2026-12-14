// ---------- 主题系统：外观（跟随系统/浅色/深色） × Apple Books 六预设 ----------
// 使用 iOS 语义色思路：每套预设提供浅/深两组语义令牌（背景/文字/次级文字/强调/材质），
// 应用外壳与阅读区都读同一组 CSS 变量，切换时只换变量、不重排版面。

export type Appearance = 'system' | 'light' | 'dark';
export type PresetId = 'original' | 'quiet' | 'paper' | 'bold' | 'calm' | 'focus';

export interface PresetDef {
  id: PresetId;
  name: string;
  /** 预设卡上 Aa 预览用色（浅色外观） */
  previewLight: { bg: string; fg: string };
  previewDark: { bg: string; fg: string };
  boldBody?: boolean;
  light: SemanticColors;
  dark: SemanticColors;
}

export interface SemanticColors {
  bg: string; // 阅读区/页面背景
  text: string; // 正文
  secondary: string; // 次级文字
  accent: string; // 强调（系统蓝）
  surface: string; // 卡片/面板材质底色
  surfaceGlass: string; // 毛玻璃材质（半透明）
  chip: string; // 轻填充
  separator: string;
  shellBg: string; // 应用外壳（书架）背景
}

const ACCENT = '#0A84FF';

function sem(partial: Partial<SemanticColors> & { bg: string; text: string }): SemanticColors {
  return {
    secondary: '#8E8E93',
    accent: ACCENT,
    surface: '#FFFFFF',
    surfaceGlass: 'rgba(255,255,255,0.72)',
    chip: 'rgba(120,120,128,0.12)',
    separator: 'rgba(60,60,67,0.12)',
    shellBg: '#F2F2F7',
    ...partial,
  };
}
function semDark(partial: Partial<SemanticColors> & { bg: string; text: string }): SemanticColors {
  return {
    secondary: '#98989F',
    accent: ACCENT,
    surface: '#1C1C1E',
    surfaceGlass: 'rgba(28,28,30,0.72)',
    chip: 'rgba(120,120,128,0.24)',
    separator: 'rgba(84,84,88,0.35)',
    shellBg: '#000000',
    ...partial,
  };
}

export const PRESETS: PresetDef[] = [
  {
    id: 'original', name: '原始',
    previewLight: { bg: '#FFFFFF', fg: '#1C1C1E' },
    previewDark: { bg: '#000000', fg: '#E5E5EA' },
    light: sem({ bg: '#FFFFFF', text: '#1C1C1E' }),
    dark: semDark({ bg: '#000000', text: '#E5E5EA' }),
  },
  {
    id: 'quiet', name: '安静',
    previewLight: { bg: '#F7F7F5', fg: '#3A3A3C' },
    previewDark: { bg: '#101012', fg: '#D1D1D6' },
    light: sem({ bg: '#F7F7F5', text: '#3A3A3C', shellBg: '#EFEFEc'.toLowerCase() }),
    dark: semDark({ bg: '#101012', text: '#D1D1D6' }),
  },
  {
    id: 'paper', name: '纸张',
    previewLight: { bg: '#F6F1E7', fg: '#43372A' },
    previewDark: { bg: '#171310', fg: '#D8CBB8' },
    light: sem({ bg: '#F6F1E7', text: '#43372A', shellBg: '#EFE9DC', surface: '#FFFDF7' }),
    dark: semDark({ bg: '#171310', text: '#D8CBB8' }),
  },
  {
    id: 'bold', name: '粗体', boldBody: true,
    previewLight: { bg: '#FFFFFF', fg: '#000000' },
    previewDark: { bg: '#000000', fg: '#E5E5EA' },
    light: sem({ bg: '#FFFFFF', text: '#000000' }),
    dark: semDark({ bg: '#000000', text: '#E5E5EA' }),
  },
  {
    id: 'calm', name: '平静',
    previewLight: { bg: '#F3EFE4', fg: '#4A4438' },
    previewDark: { bg: '#14120E', fg: '#CFC7B4' },
    light: sem({ bg: '#F3EFE4', text: '#4A4438', shellBg: '#EAE4D3', surface: '#FBF8F0' }),
    dark: semDark({ bg: '#14120E', text: '#CFC7B4' }),
  },
  {
    id: 'focus', name: '专注',
    previewLight: { bg: '#FBF6EC', fg: '#2F2A24' },
    previewDark: { bg: '#0D0B08', fg: '#E8DFCE' },
    light: sem({ bg: '#FBF6EC', text: '#2F2A24', shellBg: '#F1EADA', surface: '#FFFEF9' }),
    dark: semDark({ bg: '#0D0B08', text: '#E8DFCE' }),
  },
];

export function getPreset(id: PresetId): PresetDef {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

/** 当前外观实际生效的是浅还是深 */
export function resolveDark(appearance: Appearance): boolean {
  if (appearance === 'dark') return true;
  if (appearance === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/** 把语义色写进 CSS 变量（挂在 :root 上，外壳与阅读区共用） */
export function applyTheme(appearance: Appearance, presetId: PresetId): void {
  const dark = resolveDark(appearance);
  const c = dark ? getPreset(presetId).dark : getPreset(presetId).light;
  const r = document.documentElement.style;
  r.setProperty('--bg', c.bg);
  r.setProperty('--text', c.text);
  r.setProperty('--secondary', c.secondary);
  r.setProperty('--accent', c.accent);
  r.setProperty('--surface', c.surface);
  r.setProperty('--surface-glass', c.surfaceGlass);
  r.setProperty('--chip', c.chip);
  r.setProperty('--separator', c.separator);
  r.setProperty('--shell-bg', c.shellBg);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
