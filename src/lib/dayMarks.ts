import { db } from './db';
import type { DayMarkColor, DayMarkInfo, DayMarksMap } from '../types/models';

export const DAY_MARKS_KV_KEY = 'day-marks-v1';

export interface DayMarkPreset {
  color: DayMarkColor;
  name: string;
  defaultLabel: string;
  bg: string;
  ink: string;
  ring: string;
}

/** 5 种包豪斯高辨识度重要日标注色 */
export const DAY_MARK_PRESETS: DayMarkPreset[] = [
  {
    color: 'red',
    name: '警示红',
    defaultLabel: '重要纪念',
    bg: '#ff2e2e',
    ink: '#ffffff',
    ring: '#ff2e2e',
  },
  {
    color: 'yellow',
    name: '柠檬黄',
    defaultLabel: '高光突破',
    bg: '#ffe600',
    ink: '#0a0a0a',
    ring: '#0a0a0a',
  },
  {
    color: 'blue',
    name: '电光蓝',
    defaultLabel: '深度专注',
    bg: '#1a56ff',
    ink: '#ffffff',
    ring: '#1a56ff',
  },
  {
    color: 'green',
    name: '自律绿',
    defaultLabel: '满分自律',
    bg: '#00b35c',
    ink: '#ffffff',
    ring: '#00b35c',
  },
  {
    color: 'black',
    name: '工业黑',
    defaultLabel: '特别节点',
    bg: '#0a0a0a',
    ink: '#ffe600',
    ring: '#0a0a0a',
  },
];

export function getDayMarkPreset(color?: DayMarkColor | null): DayMarkPreset | null {
  if (!color) return null;
  return DAY_MARK_PRESETS.find((p) => p.color === color) ?? null;
}

export function normalizeDayMarks(raw: unknown): DayMarksMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as DayMarksMap;
}

/** 给指定日期设置或更新颜色标注与短标签（存入当前账号物理隔离库 db.kv） */
export async function saveDayMark(
  dateKey: string,
  color: DayMarkColor,
  label?: string,
): Promise<DayMarksMap> {
  const row = await db.kv.get(DAY_MARKS_KV_KEY);
  const current = normalizeDayMarks(row?.value);
  const cleanLabel = (label ?? '').trim().slice(0, 14);
  const next: DayMarksMap = {
    ...current,
    [dateKey]: {
      color,
      label: cleanLabel || undefined,
      updatedAt: new Date().toISOString(),
    } satisfies DayMarkInfo,
  };
  await db.kv.put({ key: DAY_MARKS_KV_KEY, value: next });
  return next;
}

/** 清除指定日期的颜色标注 */
export async function clearDayMark(dateKey: string): Promise<DayMarksMap> {
  const row = await db.kv.get(DAY_MARKS_KV_KEY);
  const current = normalizeDayMarks(row?.value);
  if (!(dateKey in current)) return current;
  const next: DayMarksMap = { ...current };
  delete next[dateKey];
  await db.kv.put({ key: DAY_MARKS_KV_KEY, value: next });
  return next;
}
