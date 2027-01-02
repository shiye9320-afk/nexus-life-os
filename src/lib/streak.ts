import { db } from './db';
import { shiftDateKey, toDateKey } from './date';

export const STREAK_IGNITIONS_KV_KEY = 'streak-ignitions-v1';

export interface DayIgnitionInfo {
  /** 首次点燃或最近加柴 ISO 时间 */
  ignitedAt: string;
  /** 当日点火打气加柴次数 */
  clicks: number;
}

export type StreakIgnitionsMap = Record<string, DayIgnitionInfo>;

/** 安全解析本地或云端存储的点火记录表 */
export function normalizeStreakIgnitions(raw: unknown): StreakIgnitionsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: StreakIgnitionsMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
    const obj = v as Partial<DayIgnitionInfo>;
    const clicks = Math.max(1, Math.round(Number(obj.clicks) || 1));
    const ignitedAt = typeof obj.ignitedAt === 'string' && obj.ignitedAt ? obj.ignitedAt : new Date().toISOString();
    out[k] = { ignitedAt, clicks };
  }
  return out;
}

/** 合并两端点火记录表（用于私人云跨设备同步，按日期键并集保留更高加柴次数） */
export function mergeStreakIgnitions(
  localRaw: unknown,
  remoteRaw: unknown,
): StreakIgnitionsMap {
  const merged = normalizeStreakIgnitions(remoteRaw);
  const local = normalizeStreakIgnitions(localRaw);
  for (const [dk, info] of Object.entries(local)) {
    const prev = merged[dk];
    if (!prev) {
      merged[dk] = info;
    } else {
      merged[dk] = {
        ignitedAt: info.ignitedAt >= prev.ignitedAt ? info.ignitedAt : prev.ignitedAt,
        clicks: Math.max(info.clicks, prev.clicks),
      };
    }
  }
  return merged;
}

/**
 * 持久化记录「今日点火打气」：
 * - 当日首次点击：将今日正式点亮计入连续自律天数（昨天打卡 + 今日点火 -> 连击立刻 +1）；
 * - 当日后续点击：累加今日加柴火力次数，驱动火焰狂燃升级与火花连爆。
 */
export async function igniteTodayStreak(dateKey: string = toDateKey()): Promise<{
  isFirstToday: boolean;
  clicks: number;
  map: StreakIgnitionsMap;
}> {
  const row = await db.kv.get(STREAK_IGNITIONS_KV_KEY);
  const map = normalizeStreakIgnitions(row?.value);
  const existing = map[dateKey];
  const isFirstToday = !existing;
  const nextClicks = (existing?.clicks ?? 0) + 1;
  map[dateKey] = {
    ignitedAt: new Date().toISOString(),
    clicks: nextClicks,
  };
  await db.kv.put({ key: STREAK_IGNITIONS_KV_KEY, value: map });
  return { isFirstToday, clicks: nextClicks, map };
}

/**
 * 无天数上限的连续自律连击统计：
 * - 若今天已有任意活跃打卡（完成任务 / 喝水 / 运动 / 复盘 / 点火打气），从今天起向前连续计数；
 * - 若今天刚打开还未打卡，暂不中断，从昨天起向前续算，直到今天首次打卡/点火立刻 +1。
 */
export function computeUnlimitedStreakDays(activeDates: Set<string>, todayKey: string = toDateKey()): number {
  let cursor = todayKey;
  if (!activeDates.has(cursor)) {
    cursor = shiftDateKey(todayKey, -1);
    if (!activeDates.has(cursor)) return 0;
  }

  let streak = 0;
  // 最多回溯 3650 天防止极端死循环
  for (let i = 0; i < 3650; i += 1) {
    if (activeDates.has(cursor)) {
      streak += 1;
      cursor = shiftDateKey(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}
