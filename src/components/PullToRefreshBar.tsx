import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ArrowDown, Loader2, RefreshCw } from 'lucide-react';
import { getAuthSession } from '../lib/auth';
import {
  isCloudConfigured,
  pullCloudAccountsCatalog,
  syncCurrentAccountWithCloud,
} from '../lib/cloudSync';
import { drainDesktopWaterIntoDb } from '../lib/widgetBridge';
import { triggerHaptic } from '../lib/haptics';
import { showToast } from '../lib/toast';

const TRIGGER_THRESHOLD_PX = 54;
const MAX_PULL_PX = 88;

/**
 * 全局包豪斯机械手势「下拉刷新状态」组件：
 * - 在任意页面顶部（window.scrollY <= 2）单指下拉即可拉出高对比刷新条；
 * - 跨越阈值触发清脆勾选微震，松手立刻执行：
 *   1. 回收安卓桌面小组件待入账喝水记录；
 *   2. 若已绑定私人云则立即双向同步（拉取另一台设备的新增与删除状态）；
 *   3. 刷新当前页面状态并清晰提示。
 */
export const PullToRefreshBar: React.FC = () => {
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const armedRef = useRef(false);
  const pullingRef = useRef(false);
  const refreshingRef = useRef(false);
  const pullPxRef = useRef(0);

  useEffect(() => {
    refreshingRef.current = refreshing;
  }, [refreshing]);

  useEffect(() => {
    const hasScrolledAncestor = (el: HTMLElement | null): boolean => {
      let cur: HTMLElement | null = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.scrollTop > 0) return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const canStartPull = (target: EventTarget | null): boolean => {
      if (refreshingRef.current) return false;
      if (window.scrollY > 2 || document.documentElement.scrollTop > 2) return false;
      if (target instanceof HTMLElement) {
        // 弹窗或可独立滚动的子容器内不抢占手势
        if (target.closest('[role="dialog"]')) return false;
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
        if (hasScrolledAncestor(target)) return false;
      }
      return true;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (!canStartPull(e.target)) {
        startYRef.current = null;
        return;
      }
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      pullingRef.current = false;
      armedRef.current = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || startXRef.current === null || refreshingRef.current) return;
      if (e.touches.length !== 1) return;

      const dy = e.touches[0].clientY - startYRef.current;
      const dx = Math.abs(e.touches[0].clientX - startXRef.current);

      if (!pullingRef.current) {
        if (dy < 8) return;
        // 明显横向滑动（如切日历/滑卡片）不触发下拉刷新
        if (dx > dy * 0.85 || window.scrollY > 2) {
          startYRef.current = null;
          return;
        }
        pullingRef.current = true;
      }

      if (dy <= 0) {
        pullPxRef.current = 0;
        setPullPx(0);
        return;
      }

      // 仅在顶部确认进入下拉刷新手势时阻止 WebView 原生橡皮筋回弹，完全不影响正常上下滚动
      if (e.cancelable) {
        e.preventDefault();
      }

      // 阻尼手感，防止越拉越飘
      const damped = Math.min(MAX_PULL_PX, Math.round(dy * 0.46));
      pullPxRef.current = damped;
      setPullPx(damped);

      if (damped >= TRIGGER_THRESHOLD_PX && !armedRef.current) {
        armedRef.current = true;
        triggerHaptic('check');
      } else if (damped < TRIGGER_THRESHOLD_PX && armedRef.current) {
        armedRef.current = false;
      }
    };

    const runRefresh = async () => {
      setRefreshing(true);
      setPullPx(50);
      pullPxRef.current = 50;

      try {
        if (Capacitor.isNativePlatform()) {
          await drainDesktopWaterIntoDb().catch(() => undefined);
        }

        if (isCloudConfigured()) {
          const sess = getAuthSession();
          if (sess.mode === 'user') {
            const res = await syncCurrentAccountWithCloud('bidirectional');
            triggerHaptic('tap');
            showToast(`✓ 已同步私人云最新状态（${res.recordsCount} 条记录）`);
          } else {
            const cnt = await pullCloudAccountsCatalog();
            triggerHaptic('tap');
            showToast(cnt > 0 ? `✓ 已刷新云端账号清单（${cnt} 个账号）` : '✓ 当前状态已刷新', 'info');
          }
        } else {
          // 短暂停顿呈现清晰反馈
          await new Promise((r) => window.setTimeout(r, 320));
          triggerHaptic('tap');
          showToast('✓ 当前状态已刷新', 'info');
        }
      } catch (err) {
        triggerHaptic('warn');
        showToast(err instanceof Error ? err.message : '刷新同步失败，请检查网络', 'err');
      } finally {
        setRefreshing(false);
        setPullPx(0);
        pullPxRef.current = 0;
      }
    };

    const onTouchEnd = () => {
      const shouldFire = pullingRef.current && pullPxRef.current >= TRIGGER_THRESHOLD_PX && !refreshingRef.current;
      startYRef.current = null;
      startXRef.current = null;
      pullingRef.current = false;
      armedRef.current = false;

      if (shouldFire) {
        void runRefresh();
      } else if (!refreshingRef.current) {
        pullPxRef.current = 0;
        setPullPx(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  if (pullPx <= 2 && !refreshing) return null;

  const ready = pullPx >= TRIGGER_THRESHOLD_PX;
  const barHeight = Math.max(0, pullPx);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none flex w-full items-center justify-center overflow-hidden transition-[height] duration-150 ease-out"
      style={{ height: `${barHeight}px` }}
    >
      <div
        className="inline-flex items-center gap-2 border-2 border-black px-3 py-1 font-mono-index text-[11.5px] font-black shadow-[3px_3px_0_#0a0a0a]"
        style={{
          background: refreshing ? '#1a56ff' : ready ? '#ffe600' : '#0a0a0a',
          color: refreshing ? '#ffffff' : ready ? '#0a0a0a' : '#ffe600',
        }}
      >
        {refreshing ? (
          <>
            <Loader2 size={13} className="animate-spin" />
            <span>正在刷新状态与私人云...</span>
          </>
        ) : ready ? (
          <>
            <RefreshCw size={13} strokeWidth={2.8} />
            <span>松手立即刷新状态</span>
          </>
        ) : (
          <>
            <ArrowDown size={13} strokeWidth={2.8} />
            <span>继续下拉刷新状态</span>
          </>
        )}
      </div>
    </div>
  );
};
