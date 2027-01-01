import { Capacitor, registerPlugin } from '@capacitor/core';
import { db, getActiveDbName, NexusLifeDB } from './db';
import { ensureRestNotificationPermission } from './restTimer';
import { uid } from './date';
import { showToast } from './toast';

export interface WidgetSnapshotPayload {
  dateKey: string;
  waterMl: number;
  waterGoalMl: number;
  tasksDone: number;
  tasksTotal: number;
  nextTaskTime: string;
  nextTaskTitle: string;
  /** 今日全部任务精简 JSON（供桌面 4×2 小组件可滚动列表完整展示，不截断） */
  tasksJson: string;
  streakDays: number;
  reviewDone: boolean;
  accountDbName: string;
}

export interface PendingDesktopWaterLog {
  date: string;
  amount: number;
  time: string;
  dbName?: string;
}

export interface ReviewReminderConfig {
  enabled: boolean;
  times: string[];
  nextAlarmAt: number;
  notificationsEnabled: boolean;
  isNative: boolean;
}

interface NativeWidgetBridgePlugin {
  syncSnapshot(payload: WidgetSnapshotPayload): Promise<{ ok: boolean; nextReviewAlarmAt: number }>;
  drainPendingWaterLogs(): Promise<{ logs: PendingDesktopWaterLog[] }>;
  requestPinWidget(options: { size: '4x2' | '2x2' }): Promise<{ supported: boolean; requested: boolean }>;
  getReviewReminderConfig(): Promise<{
    enabled: boolean;
    timesCsv: string;
    nextAlarmAt: number;
    lastReviewedDate: string;
    notificationsEnabled: boolean;
  }>;
  setReviewReminderConfig(options: {
    enabled: boolean;
    timesCsv: string;
  }): Promise<{
    enabled: boolean;
    timesCsv: string;
    nextAlarmAt: number;
    notificationsEnabled: boolean;
  }>;
  testReviewReminder(): Promise<{ sent: boolean; notificationsEnabled: boolean }>;
}

const NativeWidgetBridge = registerPlugin<NativeWidgetBridgePlugin>('WidgetBridge');

const WEB_REVIEW_CFG_KEY = 'roseonly-review-reminder-web-v1';
export const DEFAULT_REVIEW_TIMES = ['21:00', '22:00', '23:00'];

function parseTimesCsv(csv?: string): string[] {
  if (!csv) return [...DEFAULT_REVIEW_TIMES];
  const valid = csv
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{1,2}:\d{2}$/.test(s))
    .map((s) => {
      const [h, m] = s.split(':').map(Number);
      return `${String(Math.max(0, Math.min(23, h))).padStart(2, '0')}:${String(Math.max(0, Math.min(59, m))).padStart(2, '0')}`;
    });
  return valid.length > 0 ? Array.from(new Set(valid)).sort() : [...DEFAULT_REVIEW_TIMES];
}

function readWebReviewCfg(): { enabled: boolean; times: string[] } {
  try {
    const raw = localStorage.getItem(WEB_REVIEW_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { enabled?: boolean; times?: string[] };
      return {
        enabled: parsed.enabled !== false,
        times:
          Array.isArray(parsed.times) && parsed.times.length > 0
            ? parseTimesCsv(parsed.times.join(','))
            : [...DEFAULT_REVIEW_TIMES],
      };
    }
  } catch {
    // 忽略读取异常
  }
  return { enabled: true, times: [...DEFAULT_REVIEW_TIMES] };
}

/** 将 App 实时状态推送到手机桌面 4×2 / 2×2 小组件，并同步今日复盘完成状态给多次提醒引擎 */
export async function syncNativeWidgetSnapshot(payload: WidgetSnapshotPayload): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await NativeWidgetBridge.syncSnapshot(payload);
  } catch {
    // 忽略极早启动时的桥接异常
  }
}

/** 原子取出用户在手机桌面上免开 App 点击「+250ml 喝水」产生的记录，精准合入对应账号库 */
export async function drainDesktopWaterIntoDb(): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  try {
    const res = await NativeWidgetBridge.drainPendingWaterLogs();
    const logs = Array.isArray(res?.logs) ? res.logs : [];
    if (logs.length === 0) return 0;

    const currDbName = getActiveDbName();
    let totalAdded = 0;

    for (const item of logs) {
      const amount = Math.max(50, Number(item.amount) || 250);
      const date = typeof item.date === 'string' && item.date ? item.date : '';
      const time = typeof item.time === 'string' && item.time ? item.time : '12:00';
      if (!date) continue;

      const targetDbName = item.dbName || currDbName;
      if (targetDbName === currDbName) {
        await db.waterLogs.add({ id: uid('w'), date, amount, time });
      } else {
        const other = new NexusLifeDB(targetDbName);
        try {
          await other.open();
          await other.waterLogs.add({ id: uid('w'), date, amount, time });
        } finally {
          other.close();
        }
      }
      totalAdded += amount;
    }

    if (totalAdded > 0) {
      showToast(`💧 已同步手机桌面喝水记录 +${totalAdded} ml`);
    }
    return totalAdded;
  } catch {
    return 0;
  }
}

/** 请求 Android 桌面一键添加 4×2 或 2×2 Roseonly💐 小组件 */
export async function requestPinHomeWidget(
  size: '4x2' | '2x2',
): Promise<'pinned' | 'manual' | 'web'> {
  if (!Capacitor.isNativePlatform()) return 'web';
  try {
    const res = await NativeWidgetBridge.requestPinWidget({ size });
    return res.supported && res.requested ? 'pinned' : 'manual';
  } catch {
    return 'manual';
  }
}

/** 获取每日未复盘多次提醒配置 */
export async function getReviewReminderConfig(): Promise<ReviewReminderConfig> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeWidgetBridge.getReviewReminderConfig();
      return {
        enabled: Boolean(res.enabled),
        times: parseTimesCsv(res.timesCsv),
        nextAlarmAt: Number(res.nextAlarmAt) || 0,
        notificationsEnabled: Boolean(res.notificationsEnabled),
        isNative: true,
      };
    } catch {
      return {
        enabled: true,
        times: [...DEFAULT_REVIEW_TIMES],
        nextAlarmAt: 0,
        notificationsEnabled: false,
        isNative: true,
      };
    }
  }

  const web = readWebReviewCfg();
  return {
    enabled: web.enabled,
    times: web.times,
    nextAlarmAt: 0,
    notificationsEnabled: typeof Notification !== 'undefined' && Notification.permission === 'granted',
    isNative: false,
  };
}

/** 保存每日未复盘多次提醒配置并立即重排系统真闹钟 */
export async function saveReviewReminderConfig(
  enabled: boolean,
  times: string[],
): Promise<ReviewReminderConfig> {
  const cleanTimes = parseTimesCsv(times.join(','));
  const timesCsv = cleanTimes.join(',');

  if (enabled) {
    await ensureRestNotificationPermission().catch(() => undefined);
  }

  if (Capacitor.isNativePlatform()) {
    const res = await NativeWidgetBridge.setReviewReminderConfig({ enabled, timesCsv });
    return {
      enabled: Boolean(res.enabled),
      times: parseTimesCsv(res.timesCsv),
      nextAlarmAt: Number(res.nextAlarmAt) || 0,
      notificationsEnabled: Boolean(res.notificationsEnabled),
      isNative: true,
    };
  }

  try {
    localStorage.setItem(WEB_REVIEW_CFG_KEY, JSON.stringify({ enabled, times: cleanTimes }));
  } catch {
    // 忽略
  }
  return {
    enabled,
    times: cleanTimes,
    nextAlarmAt: 0,
    notificationsEnabled: typeof Notification !== 'undefined' && Notification.permission === 'granted',
    isNative: false,
  };
}

/** 立即发送一条未复盘催促测试通知（验证弹窗、铃声与震动） */
export async function sendTestReviewReminder(): Promise<{
  ok: boolean;
  notificationsEnabled: boolean;
}> {
  await ensureRestNotificationPermission().catch(() => undefined);

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeWidgetBridge.testReviewReminder();
      return {
        ok: Boolean(res.sent),
        notificationsEnabled: Boolean(res.notificationsEnabled),
      };
    } catch {
      return { ok: false, notificationsEnabled: false };
    }
  }

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    const title = '🌙 该写今日 3 分钟复盘了';
    const body = '趁记忆还热，花 3 分钟记下今天的收获与明日重点（点我直达复盘页）';
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => {
          if (reg.active) {
            reg.active.postMessage({
              type: 'nexus-notify',
              title,
              body,
              tag: 'roseonly-review-nudge',
              route: './#/growth?tab=review',
            });
          } else {
            new Notification(title, { body, icon: './icons/icon-192.png' });
          }
        })
        .catch(() => {
          try {
            new Notification(title, { body, icon: './icons/icon-192.png' });
          } catch {
            // 忽略
          }
        });
    } else {
      try {
        new Notification(title, { body, icon: './icons/icon-192.png' });
      } catch {
        // 忽略
      }
    }
    return { ok: true, notificationsEnabled: true };
  }

  return { ok: false, notificationsEnabled: false };
}

/** 格式化下一次复盘提醒时刻为易读中文（例如「今天 21:00」或「明天 21:00」） */
export function formatNextReminderText(nextAlarmAt: number): string {
  if (!nextAlarmAt || nextAlarmAt <= 0) return '暂未安排';
  const d = new Date(nextAlarmAt);
  const now = new Date();
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${isSameDay ? '今天' : '明天'} ${hh}:${mm}`;
}
