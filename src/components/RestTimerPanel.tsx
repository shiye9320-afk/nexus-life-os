import React, { useEffect, useState } from 'react';
import { Bell, Pause, Play, RotateCcw, Timer } from 'lucide-react';
import {
  ensureRestNotificationPermission,
  formatRestClock,
  getRestAlertStatus,
  getRestTimerSnapshot,
  openRestAlarmChannelSettings,
  openRestExactAlarmSettings,
  openRestNotificationSettings,
  pauseRestTimer,
  requestIgnoreBatteryOptimizations,
  resetRestTimer,
  resumeRestTimer,
  startRestTimer,
  subscribeRestTimer,
  type RestAlertStatus,
  type RestTimerSnapshot,
} from '../lib/restTimer';
import { showToast } from '../lib/toast';

const REST_PRESETS = [
  { sec: 30, tag: '短休' },
  { sec: 60, tag: '孤立' },
  { sec: 90, tag: '标准' },
  { sec: 120, tag: '复合' },
];

/**
 * 内置专业组间休息倒计时面板（跨页持续计时 + 安卓后台/锁屏四重必响架构）。
 * 自己订阅 restTimer / 权限状态，倒计时每秒只重渲染本面板，训练页其余内容保持静止。
 */
export const RestTimerPanel: React.FC = () => {
  const [restSnap, setRestSnap] = useState<RestTimerSnapshot>(() => getRestTimerSnapshot());
  const [alertStatus, setAlertStatus] = useState<RestAlertStatus>({
    isNative: false,
    notificationsEnabled: false,
    doneChannelDegraded: false,
    exactAlarmAllowed: false,
    ignoringBatteryOptimizations: true,
  });

  useEffect(() => subscribeRestTimer((snap) => setRestSnap(snap)), []);

  useEffect(() => {
    const refreshStatus = () => {
      getRestAlertStatus()
        .then((s) => setAlertStatus(s))
        .catch(() => undefined);
    };
    refreshStatus();
    document.addEventListener('visibilitychange', refreshStatus);
    window.addEventListener('focus', refreshStatus);
    return () => {
      document.removeEventListener('visibilitychange', refreshStatus);
      window.removeEventListener('focus', refreshStatus);
    };
  }, []);

  const hasNativeBgGap =
    alertStatus.isNative &&
    (!alertStatus.notificationsEnabled ||
      !alertStatus.ignoringBatteryOptimizations ||
      alertStatus.doneChannelDegraded ||
      !alertStatus.exactAlarmAllowed);

  const handleEnableBgAlert = async () => {
    const current = await getRestAlertStatus();
    setAlertStatus(current);

    if (current.isNative) {
      if (!current.notificationsEnabled) {
        const perm = await ensureRestNotificationPermission();
        const after = await getRestAlertStatus();
        setAlertStatus(after);
        if (perm === 'granted' && after.notificationsEnabled) {
          showToast('通知权限已开启 ✓');
          if (!after.ignoringBatteryOptimizations) {
            await requestIgnoreBatteryOptimizations();
          }
          return;
        }
        showToast('正在打开系统通知设置，请开启「允许通知」「锁屏通知」「悬浮通知」', 'info');
        await openRestNotificationSettings();
        return;
      }

      if (!current.ignoringBatteryOptimizations) {
        showToast('请在弹窗中点「允许」，防止锁屏或切后台时被手机省电冻结', 'info');
        await requestIgnoreBatteryOptimizations();
        window.setTimeout(() => {
          getRestAlertStatus()
            .then((s) => setAlertStatus(s))
            .catch(() => undefined);
        }, 1200);
        return;
      }

      if (current.doneChannelDegraded) {
        showToast('正在打开倒计时响铃渠道，请开启「悬浮通知 / 锁屏显示 / 铃声」', 'info');
        await openRestAlarmChannelSettings();
        return;
      }

      if (!current.exactAlarmAllowed) {
        showToast('请开启「闹钟和提醒」权限，确保锁屏/划后台 0 延迟准点响铃', 'info');
        await openRestExactAlarmSettings();
        return;
      }

      // 均已就绪：直达高优倒计时响铃渠道，方便检查悬浮横幅样式
      showToast('后台保活与闹钟权限已就绪 ✓ 已为你打开响铃渠道详情', 'info');
      await openRestAlarmChannelSettings();
      return;
    }

    const status = await ensureRestNotificationPermission();
    const after = await getRestAlertStatus();
    setAlertStatus(after);
    if (status === 'granted') {
      showToast('网页通知已开启 ✓（关闭浏览器实时倒数需用安卓 APK）');
    } else if (status === 'denied') {
      showToast('浏览器通知被拦截；切后台/关闭后实时提醒请安装安卓 APK', 'err');
    } else {
      showToast('纯网页关闭后无法后台唤醒，请安装 Roseonly💐 安卓 APK 体验状态栏实时倒数', 'info');
    }
  };

  const handleRunBgSelfTest = async () => {
    await startRestTimer(10, '10s 后台响铃测试');
    showToast('已开始 10 秒测试！请立刻回桌面或锁屏，验证到点响铃弹窗', 'info');
  };

  return (
    <section className="nb-box flex flex-col justify-between p-4 sm:p-5 lg:col-span-5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-black">
          <Timer size={15} strokeWidth={2.6} />
          组间休息倒计时
        </span>
        <div className="flex items-center gap-1.5">
          {alertStatus.isNative && (
            <button
              type="button"
              onClick={handleRunBgSelfTest}
              className="inline-flex cursor-pointer items-center border-2 border-[var(--border-ink)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-black transition-colors hover:bg-[#ffe600] hover:text-black"
              title="启动 10 秒倒计时，切回桌面或锁屏实测到点响铃"
            >
              10s自测
            </button>
          )}
          <button
            type="button"
            onClick={handleEnableBgAlert}
            className="inline-flex cursor-pointer items-center gap-1 border-2 border-[var(--border-ink)] px-2 py-0.5 text-[10.5px] font-black transition-colors"
            style={{
              background: hasNativeBgGap
                ? '#ff2e2e'
                : alertStatus.isNative
                  ? '#ffe600'
                  : 'var(--surface-2)',
              color: hasNativeBgGap
                ? '#ffffff'
                : alertStatus.isNative
                  ? '#0a0a0a'
                  : 'var(--text)',
            }}
            title="点击检查或一键放行后台运行、悬浮横幅与真闹钟权限"
          >
            <Bell size={11} strokeWidth={2.6} />
            {alertStatus.isNative
              ? !alertStatus.notificationsEnabled
                ? '开启通知'
                : !alertStatus.ignoringBatteryOptimizations
                  ? '允许后台'
                  : alertStatus.doneChannelDegraded
                    ? '开悬浮响铃'
                    : !alertStatus.exactAlarmAllowed
                      ? '开启真闹钟'
                      : '后台必响 ✓'
              : '后台提醒'}
          </button>
        </div>
      </div>

      {hasNativeBgGap && (
        <button
          type="button"
          onClick={handleEnableBgAlert}
          className="mt-2.5 flex w-full cursor-pointer items-center justify-between gap-2 border-2 border-black bg-[#ffe600] px-2.5 py-1.5 text-left text-[11px] font-black text-black"
        >
          <span className="truncate">
            {!alertStatus.notificationsEnabled
              ? '⚠️ 未开通知权限，切后台无法弹提醒'
              : !alertStatus.ignoringBatteryOptimizations
                ? '⚠️ 手机正在省电冻结后台，点此一键允许后台运行'
                : alertStatus.doneChannelDegraded
                  ? '⚠️ 响铃通知被系统折叠静音，点此打开悬浮与声音'
                  : '⚠️ 未授精确闹钟权限，锁屏可能延迟提醒'}
          </span>
          <span className="shrink-0 bg-black px-1.5 py-0.5 text-[10px] text-[#ffe600]">
            一键修复
          </span>
        </button>
      )}

      <div className="my-3 flex items-center justify-between gap-3 border-2 border-[var(--border-ink)] bg-[#0a0a0a] px-3.5 py-2.5 text-white">
        <div className="min-w-0">
          <span
            className="font-mono-index block text-[28px] font-black leading-none"
            style={{ color: restSnap.leftSec > 0 ? '#ffe600' : '#ffffff' }}
          >
            {formatRestClock(restSnap.leftSec)}
          </span>
          {restSnap.leftSec > 0 && (
            <span className="mt-1 block truncate text-[10.5px] font-bold text-white/70">
              {restSnap.label} · {alertStatus.isNative ? '状态栏实时走秒 · 划后台也响' : '切页继续计时'}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {restSnap.leftSec > 0 && (
            <>
              <button
                type="button"
                onClick={() => (restSnap.running ? pauseRestTimer() : resumeRestTimer())}
                aria-label={restSnap.running ? '暂停倒计时' : '继续倒计时'}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-white bg-[#ffe600] text-black"
              >
                {restSnap.running ? <Pause size={14} strokeWidth={2.8} /> : <Play size={14} strokeWidth={2.8} />}
              </button>
              <button
                type="button"
                onClick={() => resetRestTimer()}
                aria-label="重置倒计时"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-white/60 bg-[#1a1a1a] text-white"
              >
                <RotateCcw size={13} />
              </button>
            </>
          )}
        </div>
      </div>

      {restSnap.leftSec > 0 && (
        <div className="mb-3 h-2 w-full border border-[var(--border-ink)] bg-[var(--surface-2)]">
          <div
            className="h-full bg-[#1a56ff] transition-all duration-300"
            style={{ width: `${restSnap.percent}%` }}
          />
        </div>
      )}

      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {REST_PRESETS.map(({ sec, tag }) => {
          const active = restSnap.running && restSnap.totalSec === sec;
          return (
            <button
              key={sec}
              type="button"
              onClick={() => startRestTimer(sec, `${tag}休息`)}
              className="nb-btn !flex-col !gap-0.5 px-1 py-2"
              style={{
                background: active ? '#1a56ff' : 'var(--surface-2)',
                color: active ? '#ffffff' : 'var(--text)',
              }}
            >
              <span className="font-mono-index text-[13px] font-black leading-none">
                {sec}s
              </span>
              <span className="text-[10px] font-bold leading-none opacity-75">{tag}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
