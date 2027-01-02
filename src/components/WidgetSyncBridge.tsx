import React, { useEffect, useMemo, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { db, DEFAULT_TARGETS, getActiveDbName } from '../lib/db';
import { toDateKey } from '../lib/date';
import {
  computeUnlimitedStreakDays,
  normalizeStreakIgnitions,
  STREAK_IGNITIONS_KV_KEY,
} from '../lib/streak';
import {
  drainDesktopWaterIntoDb,
  getReviewReminderConfig,
  sendTestReviewReminder,
  syncNativeWidgetSnapshot,
} from '../lib/widgetBridge';
import type { TaskItem, UserTargets } from '../types/models';
import { showToast } from '../lib/toast';

function extractStartTime(slot?: string): string {
  if (!slot) return '99:99';
  const m = slot.match(/(\d{1,2}):(\d{2})/);
  if (!m) return '99:99';
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function pickNextTask(tasks: TaskItem[]): { time: string; title: string } {
  const pending = tasks
    .filter((t) => !t.done)
    .sort((a, b) => {
      const ta = extractStartTime(a.timeSlot);
      const tb = extractStartTime(b.timeSlot);
      if (ta !== tb) return ta.localeCompare(tb);
      return a.order - b.order;
    });

  if (pending.length === 0) {
    if (tasks.length > 0) {
      return { time: '完成', title: '✓ 今日任务已全部清空' };
    }
    return { time: '今日', title: '点此安排今日重点任务' };
  }

  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  // 优先选即将到来或刚过不久的时段任务，否则取排在最前的待办
  const upcoming = pending.find((t) => {
    const st = extractStartTime(t.timeSlot);
    return st !== '99:99' && st >= nowHHMM;
  });
  const chosen = upcoming ?? pending[0];
  const st = extractStartTime(chosen.timeSlot);
  return {
    time: st === '99:99' ? '待办' : st,
    title: chosen.title,
  };
}

/** 构造桌面 4×2 小组件可滚动任务清单 JSON（未完成在前按时间升序，已完成在后，保证一打开桌面就先看到待办全文） */
function buildWidgetTasksJson(tasks: TaskItem[]): string {
  const sortByTime = (a: TaskItem, b: TaskItem) => {
    const ta = extractStartTime(a.timeSlot);
    const tb = extractStartTime(b.timeSlot);
    if (ta !== tb) return ta.localeCompare(tb);
    return a.order - b.order;
  };
  const pending = tasks.filter((t) => !t.done).sort(sortByTime);
  const done = tasks.filter((t) => t.done).sort(sortByTime);

  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  // 与首页一致的「当前/下一条」焦点项 ID
  let activeId = pending[0]?.id ?? '';
  const ongoing = pending.filter((t) => {
    const st = extractStartTime(t.timeSlot);
    return st !== '99:99' && st <= nowHHMM;
  });
  if (ongoing.length > 0) {
    activeId = ongoing[ongoing.length - 1].id;
  } else {
    const upcoming = pending.find((t) => {
      const st = extractStartTime(t.timeSlot);
      return st !== '99:99' && st >= nowHHMM;
    });
    if (upcoming) activeId = upcoming.id;
  }

  const ordered = [...pending, ...done].slice(0, 40).map((t) => {
    const st = extractStartTime(t.timeSlot);
    return {
      time: t.timeSlot || (st === '99:99' ? '待办' : st),
      title: t.title,
      done: Boolean(t.done),
      now: !t.done && t.id === activeId,
    };
  });
  return JSON.stringify(ordered);
}

/**
 * 全局静默同步桥接组件：
 * 1. 监听当前活跃账号（或游客）的任务、饮水、运动、复盘变动，毫秒级同步到手机桌面 4×2 / 2×2 小组件与未复盘催促引擎；
 * 2. App 启动或回到前台时，自动回收用户在手机桌面直接点的「+250ml 喝水」记录无损写入 IndexedDB；
 * 3. 纯网页端同样支持页面开启期间的定时未复盘温情提醒。
 */
export const WidgetSyncBridge: React.FC = () => {
  const today = toDateKey();
  const syncTimerRef = useRef<number | null>(null);
  const webNudgedSlotsRef = useRef<Set<string>>(new Set());

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const ignitionsRow = useLiveQuery(() => db.kv.get(STREAK_IGNITIONS_KV_KEY), []);
  const allTasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const allWater = useLiveQuery(() => db.waterLogs.toArray(), []) ?? [];
  const allWorkouts = useLiveQuery(() => db.workouts.toArray(), []) ?? [];
  const allReviews = useLiveQuery(() => db.reviews.toArray(), []) ?? [];

  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;
  const todayTasks = useMemo(() => allTasks.filter((t) => t.date === today), [allTasks, today]);
  const todayWaterMl = useMemo(
    () => allWater.filter((w) => w.date === today).reduce((sum, w) => sum + w.amount, 0),
    [allWater, today],
  );
  const todayReviewDone = useMemo(
    () => allReviews.some((r) => r.date === today),
    [allReviews, today],
  );

  // 计算连续自律天数（与「我的」页和「今日」页 100% 同源，无 14 天上限且纳入点火签到）
  const streakDays = useMemo(() => {
    const activeDates = new Set<string>(Object.keys(normalizeStreakIgnitions(ignitionsRow?.value)));
    for (const t of allTasks) if (t.done) activeDates.add(t.date);
    for (const w of allWater) if (w.amount > 0) activeDates.add(w.date);
    for (const wk of allWorkouts) if (wk.done) activeDates.add(wk.date);
    for (const r of allReviews) activeDates.add(r.date);
    return computeUnlimitedStreakDays(activeDates, today);
  }, [ignitionsRow, allTasks, allWater, allWorkouts, allReviews, today]);

  // 小组件快照派生字段稳定化：仅在数据真正变化时重建，避免每次渲染重置 180ms 防抖
  const widgetSnapshot = useMemo(() => {
    const nextTask = pickNextTask(todayTasks);
    return {
      nextTaskTime: nextTask.time,
      nextTaskTitle: nextTask.title,
      tasksJson: buildWidgetTasksJson(todayTasks),
      tasksDone: todayTasks.filter((t) => t.done).length,
      tasksTotal: todayTasks.length,
    };
  }, [todayTasks]);

  // 启动与每次回到前台时，立刻回收桌面免开 App 点的喝水记录
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void drainDesktopWaterIntoDb();

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void drainDesktopWaterIntoDb();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void drainDesktopWaterIntoDb();
      }
    }).then((h) => {
      if (disposed) h.remove().catch(() => undefined);
      else handle = h;
    });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      handle?.remove().catch(() => undefined);
    };
  }, []);

  // 数据变动后 180ms 防抖推送最新快照到 Android 桌面双小组件与未复盘多次提醒引擎
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      void syncNativeWidgetSnapshot({
        dateKey: today,
        waterMl: todayWaterMl,
        waterGoalMl: Math.max(500, targets.waterGoalMl || 1800),
        tasksDone: widgetSnapshot.tasksDone,
        tasksTotal: widgetSnapshot.tasksTotal,
        nextTaskTime: widgetSnapshot.nextTaskTime,
        nextTaskTitle: widgetSnapshot.nextTaskTitle,
        tasksJson: widgetSnapshot.tasksJson,
        streakDays,
        reviewDone: todayReviewDone,
        accountDbName: getActiveDbName(),
      });
    }, 180);

    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [
    today,
    todayWaterMl,
    targets.waterGoalMl,
    widgetSnapshot,
    streakDays,
    todayReviewDone,
  ]);

  // 网页版在线兜底：若网页保持打开且到达每日未复盘提醒时刻，温情弹窗提醒
  useEffect(() => {
    if (Capacitor.isNativePlatform() || todayReviewDone) return;
    const timer = window.setInterval(async () => {
      const cfg = await getReviewReminderConfig();
      if (!cfg.enabled) return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const slotKey = `${today}__${hhmm}`;
      if (cfg.times.includes(hhmm) && !webNudgedSlotsRef.current.has(slotKey)) {
        webNudgedSlotsRef.current.add(slotKey);
        showToast('🌙 记得写今日 3 分钟复盘，别让连续连击断掉哦！', 'info');
        void sendTestReviewReminder();
      }
    }, 25000);
    return () => window.clearInterval(timer);
  }, [today, todayReviewDone]);

  return null;
};
