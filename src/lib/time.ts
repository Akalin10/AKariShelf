// ---------- 阅读时长：格式化与小黑盒式动态色阶 ----------

/** 秒 -> 「X 小时 Y 分」/「Y 分钟」/「不足 1 分钟」 */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
  if (m > 0) return `${m} 分钟`;
  return '不足 1 分钟';
}

/** 秒 -> 秒表样式 mm:ss / hh:mm:ss（本次阅读用） */
export function formatStopwatch(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface Tier {
  minHours: number; // 含下限
  color: string;
}

// 单本：0-1 灰 / 1-5 绿 / 5-15 蓝 / 15-30 紫 / 30-60 橙 / 60+ 红
const BOOK_TIERS: Tier[] = [
  { minHours: 60, color: '#EF4444' },
  { minHours: 30, color: '#F59E0B' },
  { minHours: 15, color: '#A855F7' },
  { minHours: 5, color: '#3B82F6' },
  { minHours: 1, color: '#22C55E' },
  { minHours: 0, color: '#9CA3AF' },
];

// 总时长：0-10 灰 / 10-50 绿 / 50-100 蓝 / 100-300 紫 / 300-1000 橙 / 1000+ 红
const TOTAL_TIERS: Tier[] = [
  { minHours: 1000, color: '#EF4444' },
  { minHours: 300, color: '#F59E0B' },
  { minHours: 100, color: '#A855F7' },
  { minHours: 50, color: '#3B82F6' },
  { minHours: 10, color: '#22C55E' },
  { minHours: 0, color: '#9CA3AF' },
];

function pick(tiers: Tier[], seconds: number): string {
  const hours = seconds / 3600;
  for (const t of tiers) {
    if (hours >= t.minHours) return t.color; // 含下限、不含上限
  }
  return tiers[tiers.length - 1].color;
}

/** 单本小说时长条颜色 */
export function bookTierColor(seconds: number): string {
  return pick(BOOK_TIERS, seconds);
}

/** 总阅读时长条颜色（与单本独立计算） */
export function totalTierColor(seconds: number): string {
  return pick(TOTAL_TIERS, seconds);
}
