/** 返回本地日期键 YYYY-MM-DD */
export function toDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 将 YYYY-MM-DD 偏移指定天数 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return toDateKey(dt);
}

/** 返回最近 N 天（包含基准日，按时间升序） */
export function recentDateKeys(days: number, baseDate: Date = new Date()): string[] {
  const baseKey = toDateKey(baseDate);
  const res: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    res.push(shiftDateKey(baseKey, -i));
  }
  return res;
}

/** 当前 HH:mm 时间 */
export function nowTimeStr(d: Date = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 当前 YYYY-MM 月份键 */
export function toMonthKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** 计算距目标日期的天数差（正数=还剩，0=今天，负数=已过） */
export function daysUntil(targetDateKey: string, baseDate: Date = new Date()): number {
  const [ty, tm, td] = targetDateKey.split('-').map(Number);
  const target = new Date(ty, (tm || 1) - 1, td || 1);
  const today = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

/** 格式化中文日期与星期 */
export function formatZhDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dt.getDay()];
  return `${m}月${d}日 · ${week}`;
}

/** 短格式 MM/DD 与星期首字 */
export function formatShortDay(dateKey: string): { md: string; wk: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const wk = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
  return { md: `${m}/${d}`, wk };
}

const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

let cachedLunarFormatter: Intl.DateTimeFormat | null = null;
let cachedLunarDateKey = '';
let cachedLunarText = '';

/** 使用浏览器原生中国农历历法 Intl 计算精准农历字符串（按日期缓存，避免重复构造 Intl 实例） */
export function getLunarText(d: Date = new Date()): string {
  const dateKey = toDateKey(d);
  if (dateKey === cachedLunarDateKey && cachedLunarText) return cachedLunarText;
  try {
    if (!cachedLunarFormatter) {
      cachedLunarFormatter = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
        month: 'long',
        day: 'numeric',
      });
    }
    const parts = cachedLunarFormatter.formatToParts(d);
    const month = parts.find((p) => p.type === 'month')?.value ?? '';
    const dayNum = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
    const dayStr = LUNAR_DAY_NAMES[dayNum] || `${dayNum}日`;
    const text = `农历${month}${dayStr}`;
    cachedLunarDateKey = dateKey;
    cachedLunarText = text;
    return text;
  } catch {
    return '';
  }
}

/** 根据时段返回温暖问候 */
export function getGreeting(d: Date = new Date()): string {
  const h = d.getHours();
  if (h < 6) return '夜深了，早点休息';
  if (h < 11) return '早安，轻装出发';
  if (h < 14) return '午安，记得喝水休整';
  if (h < 18) return '下午好，稳步推进';
  if (h < 22) return '晚上好，准备收尾复盘';
  return '晚安，感谢今天努力的自己';
}

/** 每日共勉金句库（按日期稳定轮换，也支持手动切换） */
export const DAILY_QUOTES: string[] = [
  '完成比完美更重要，先动起来，一切才会发生。',
  '把今天最重要的 1 件事做完，这一天就已经赢了一大半。',
  '留出余量的计划，才是真正能坚持下去的计划。',
  '自律不是自我折磨，而是把注意力留给真正值得的事。',
  '喝够水、睡好觉、动一动，身体稳了，心态就稳了。',
  '每一笔消费和每一段专注，都在为未来的你投票。',
  '微小的复利在今天看不见，但在 90 天后震耳欲聋。',
  '允许偶尔慢下来，但别断掉明天重新开始的节律。',
  '记录不是为了形式，而是为了让时间留下痕迹。',
  '少即是多：聚焦三件大事，其余皆可优雅放弃。',
];

export function getQuoteForDate(dateKey: string, offset = 0): string {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return DAILY_QUOTES[(hash + offset) % DAILY_QUOTES.length];
}

/** 生成轻量唯一 ID */
export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
