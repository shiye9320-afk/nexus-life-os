import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { db, readDeletedTombstones } from '../lib/db';
import { getAuthSession, subscribeAuthSession } from '../lib/auth';
import {
  getCloudSyncState,
  isCloudConfigured,
  subscribeCloudSync,
  syncCurrentAccountWithCloud,
} from '../lib/cloudSync';

/**
 * 私人云自动双向同步守护桥接组件（零视觉干扰）：
 * 1. 已绑定 GitHub 私人云且处于正式账号、开启自动同步时生效；
 * 2. 冷启动 / 切回前台时（>= 45 秒节流）静默双向合并云端最新记录；
 * 3. 本机任意数据变化（任务/喝水/饮食/健身/复盘/笔记/重要日标色）后防抖 12 秒静默推送至私人云；
 * 4. 绝不阻塞 UI，弱网失败自动静默保留待下次续传。
 */
export const CloudSyncBridge: React.FC = () => {
  const lastSyncRunAtRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const initialDigestDoneRef = useRef(false);
  const lastDigestRef = useRef('');
  const lastDelCountRef = useRef(0);

  // 仅当已绑定私人云 + 开启自动同步 + 正式账号时才做数据指纹扫描，避免未启用云同步的用户白白全表轮询
  const [syncActive, setSyncActive] = useState(() => {
    const st = getCloudSyncState();
    return Boolean(st.configured && st.config.autoSync && getAuthSession().mode === 'user');
  });

  // 轻量计算当前激活账号所有表的实时指纹，用以感知任何增删改（严禁查询未建索引字段）
  const dbDigest = useLiveQuery(async () => {
    if (!syncActive) return '';
    try {
      const [tasksArr, wCnt, mCnt, wkCnt, nCnt, gCnt, cCnt, reviewsArr, kvArr] =
        await Promise.all([
          db.tasks.toArray(),
          db.waterLogs.count(),
          db.meals.count(),
          db.workouts.count(),
          db.notes.count(),
          db.goals.count(),
          db.countdowns.count(),
          db.reviews.toArray(),
          db.kv.toArray(),
        ]);
      let tDone = 0;
      for (const t of tasksArr) if (t.done) tDone += 1;
      let latestRevTs = '';
      for (const r of reviewsArr) {
        if (r.updatedAt && r.updatedAt > latestRevTs) latestRevTs = r.updatedAt;
      }
      let kvSig = '';
      for (const k of kvArr) {
        kvSig += `${k.key}:${k.value === undefined ? 0 : JSON.stringify(k.value).length},`;
      }
      const delCount = Object.keys(readDeletedTombstones()).length;
      return `${tasksArr.length}:${tDone}:${wCnt}:${mCnt}:${wkCnt}:${nCnt}:${gCnt}:${cCnt}:${reviewsArr.length}:${latestRevTs}:${kvSig}:${delCount}`;
    } catch {
      return '';
    }
  }, [syncActive]);

  // 1. 感知本机数据变化自动静默同步至私人云（删除操作 1.2 秒极速上云，普通变动 5 秒防抖）
  useEffect(() => {
    if (!syncActive) {
      initialDigestDoneRef.current = false;
      lastDigestRef.current = '';
      return;
    }
    if (dbDigest === undefined || dbDigest === '') return;
    const curDelCount = Object.keys(readDeletedTombstones()).length;
    if (!initialDigestDoneRef.current) {
      initialDigestDoneRef.current = true;
      lastDigestRef.current = dbDigest;
      lastDelCountRef.current = curDelCount;
      return;
    }
    if (dbDigest === lastDigestRef.current) return;
    const hasNewDeletion = curDelCount > lastDelCountRef.current;
    lastDigestRef.current = dbDigest;
    lastDelCountRef.current = curDelCount;

    const st = getCloudSyncState();
    const sess = getAuthSession();
    // 若此刻正在由云端回写本机库，不重复触发新一轮推送
    if (!st.configured || !st.config.autoSync || st.syncing || sess.mode !== 'user') return;

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    const delayMs = hasNewDeletion ? 1200 : 5000;
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      const nowState = getCloudSyncState();
      const nowSess = getAuthSession();
      if (!nowState.configured || !nowState.config.autoSync || nowState.syncing || nowSess.mode !== 'user') {
        return;
      }
      lastSyncRunAtRef.current = Date.now();
      syncCurrentAccountWithCloud('bidirectional').catch(() => undefined);
    }, delayMs);
  }, [dbDigest]);

  // 2. 启动 4 秒后 + 切回前台时静默同步（节流 45 秒）
  useEffect(() => {
    let disposed = false;
    let appHandle: { remove: () => Promise<void> } | null = null;

    const runAutoSync = (minIntervalMs: number) => {
      if (disposed) return;
      const st = getCloudSyncState();
      const sess = getAuthSession();
      if (!st.configured || !st.config.autoSync || st.syncing || sess.mode !== 'user') return;
      if (Date.now() - lastSyncRunAtRef.current < minIntervalMs) return;
      lastSyncRunAtRef.current = Date.now();
      syncCurrentAccountWithCloud('bidirectional').catch(() => undefined);
    };

    const bootTimer = window.setTimeout(() => runAutoSync(15000), 4000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runAutoSync(45000);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    if (Capacitor.isNativePlatform()) {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) runAutoSync(45000);
      }).then((h) => {
        if (disposed) h.remove().catch(() => undefined);
        else appHandle = h;
      });
    }

    const refreshSyncActive = () => {
      const st = getCloudSyncState();
      setSyncActive(Boolean(st.configured && st.config.autoSync && getAuthSession().mode === 'user'));
    };

    // 监听账号资料（头像/昵称）更新，若有配置云端则静默推一次
    let prevAvatar = getAuthSession().activeAvatarUrl;
    let prevNick = getAuthSession().user?.nickname ?? '';
    const unsubAuth = subscribeAuthSession((sess) => {
      refreshSyncActive();
      if (sess.mode !== 'user') return;
      const nextAvatar = sess.activeAvatarUrl;
      const nextNick = sess.user?.nickname ?? '';
      if (nextAvatar !== prevAvatar || nextNick !== prevNick) {
        prevAvatar = nextAvatar;
        prevNick = nextNick;
        if (isCloudConfigured() && getCloudSyncState().config.autoSync) {
          window.setTimeout(() => runAutoSync(3000), 1500);
        }
      }
    });

    const unsubCloud = subscribeCloudSync(refreshSyncActive);

    return () => {
      disposed = true;
      window.clearTimeout(bootTimer);
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      appHandle?.remove().catch(() => undefined);
      unsubAuth();
      unsubCloud();
    };
  }, []);

  return null;
};
