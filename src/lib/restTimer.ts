import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { showToast } from './toast';
import { triggerHaptic } from './haptics';

const STORAGE_KEY = 'roseonly-rest-timer-v1';

interface NativeRestTimerStartResult {
  alarmScheduled: boolean;
  alarmMode?: string;
  foregroundRunning: boolean;
  serviceError?: string;
  notificationsEnabled: boolean;
  doneChannelDegraded?: boolean;
  exactAlarmAllowed: boolean;
  ignoringBatteryOptimizations?: boolean;
}

interface NativeRestTimerStateResult {
  status: 'idle' | 'running' | 'fired' | 'cancelled';
  activeEndAt: number;
  activeTotalSec: number;
  activeLabel: string;
  firedEndAt: number;
  pendingRoute: string;
  notificationsEnabled: boolean;
  doneChannelDegraded?: boolean;
  exactAlarmAllowed: boolean;
  ignoringBatteryOptimizations?: boolean;
}

interface NativeRestTimerPlugin {
  start(options: { totalSec: number; endAt: number; label: string }): Promise<NativeRestTimerStartResult>;
  cancel(): Promise<{ ok: boolean }>;
  finishFromFrontend(options: { endAt: number }): Promise<{ ok: boolean }>;
  getState(): Promise<NativeRestTimerStateResult>;
  checkStatus(): Promise<{
    notificationsEnabled: boolean;
    doneChannelDegraded?: boolean;
    exactAlarmAllowed: boolean;
    ignoringBatteryOptimizations?: boolean;
  }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<{ opened: boolean; alreadyIgnoring?: boolean }>;
  openAlarmChannelSettings(): Promise<{ opened: boolean }>;
  openNotificationSettings(): Promise<{ opened: boolean }>;
  openExactAlarmSettings(): Promise<{ opened: boolean }>;
}

const NativeRestTimer = registerPlugin<NativeRestTimerPlugin>('RestTimer');

export interface RestTimerState {
  totalSec: number;
  /** 正在倒计时时的目标结束毫秒时间戳（绝对时间，切页/锁屏回来绝不慢拍） */
  endAt: number | null;
  /** 暂停时剩余秒数 */
  pausedLeftSec: number;
  running: boolean;
  label: string;
}

export interface RestTimerSnapshot extends RestTimerState {
  /** 实时计算后的剩余整秒数 */
  leftSec: number;
  /** 剩余百分比 0-100 */
  percent: number;
}

export interface RestAlertStatus {
  isNative: boolean;
  notificationsEnabled: boolean;
  doneChannelDegraded: boolean;
  exactAlarmAllowed: boolean;
  ignoringBatteryOptimizations: boolean;
}

type Listener = (snap: RestTimerSnapshot) => void;

const listeners = new Set<Listener>();
let tickInterval: number | null = null;
let finishingGuardEndAt: number | null = null;
let state: RestTimerState = loadState();

function loadState(): RestTimerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RestTimerState>;
      const totalSec = Math.max(1, Number(parsed.totalSec) || 60);
      const running = Boolean(parsed.running);
      const endAt = typeof parsed.endAt === 'number' ? parsed.endAt : null;
      const pausedLeftSec = Math.max(0, Number(parsed.pausedLeftSec) || 0);
      const label = typeof parsed.label === 'string' && parsed.label ? parsed.label : '组间休息';
      // 如果存储时正在运行但早已过期，清理为已结束状态（防止二次冷启动滞后补弹假消息）
      if (running && endAt && endAt <= Date.now()) {
        return { totalSec, endAt: null, pausedLeftSec: 0, running: false, label };
      }
      return { totalSec, endAt, pausedLeftSec, running, label };
    }
  } catch {
    // 忽略本地存储读取异常
  }
  return { totalSec: 60, endAt: null, pausedLeftSec: 0, running: false, label: '组间休息' };
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略无痕模式写入受限
  }
}

function computeLeftSec(s: RestTimerState): number {
  if (s.running && s.endAt) {
    return Math.max(0, Math.ceil((s.endAt - Date.now()) / 1000));
  }
  return Math.max(0, Math.round(s.pausedLeftSec));
}

export function getRestTimerSnapshot(): RestTimerSnapshot {
  const leftSec = computeLeftSec(state);
  const percent = state.totalSec > 0 ? Math.min(100, Math.round((leftSec / state.totalSec) * 100)) : 0;
  return { ...state, leftSec, percent };
}

let lastEmitSignature = '';

function emit() {
  const snap = getRestTimerSnapshot();
  // 只在可见快照真正变化时通知订阅者（250ms 轮询下每秒只触发 1 次重渲染）
  const signature = `${snap.running ? 1 : 0}|${snap.leftSec}|${snap.totalSec}|${snap.percent}|${snap.label}`;
  if (signature === lastEmitSignature) return;
  lastEmitSignature = signature;
  listeners.forEach((fn) => fn(snap));
}

/** 用 Web Audio API 合成清脆的健身房结束提示音（纯离线可用） */
function playFinishChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [880, 1174.66, 1567.98];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.13);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.14);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 800);
  } catch {
    // 忽略浏览器静音策略拦截
  }
}

/** 查询当前系统通知、高优渠道、精确闹钟与电池后台白名单状态 */
export async function getRestAlertStatus(): Promise<RestAlertStatus> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeRestTimer.checkStatus();
      return {
        isNative: true,
        notificationsEnabled: Boolean(res.notificationsEnabled),
        doneChannelDegraded: Boolean(res.doneChannelDegraded),
        exactAlarmAllowed: Boolean(res.exactAlarmAllowed),
        ignoringBatteryOptimizations: Boolean(res.ignoringBatteryOptimizations),
      };
    } catch {
      return {
        isNative: true,
        notificationsEnabled: false,
        doneChannelDegraded: false,
        exactAlarmAllowed: false,
        ignoringBatteryOptimizations: false,
      };
    }
  }

  const webGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  return {
    isNative: false,
    notificationsEnabled: webGranted,
    doneChannelDegraded: false,
    exactAlarmAllowed: false,
    ignoringBatteryOptimizations: true,
  };
}

/** 申请系统通知权限（安卓原生优先走 RestTimerPlugin） */
export async function ensureRestNotificationPermission(): Promise<'granted' | 'denied' | 'web'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeRestTimer.requestNotificationPermission();
      return res.granted ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  if (typeof Notification !== 'undefined') {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'default') {
      try {
        const res = await Notification.requestPermission();
        return res === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'web';
      }
    }
    return 'denied';
  }
  return 'web';
}

/** 一键弹出系统「忽略电池优化 / 允许后台运行不受限制」授权窗（防国产 ROM 锁屏冻结倒计时） */
export async function requestIgnoreBatteryOptimizations(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await NativeRestTimer.requestIgnoreBatteryOptimizations();
    return Boolean(res.opened || res.alreadyIgnoring);
  } catch {
    return false;
  }
}

/** 一键直达本 App 的「健身倒计时到点响铃（高优）」具体通知渠道设置页 */
export async function openRestAlarmChannelSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await NativeRestTimer.openAlarmChannelSettings();
    return true;
  } catch {
    return openRestNotificationSettings();
  }
}

/** 一键打开手机系统里 Roseonly💐 的通知与悬浮横幅设置页（仅安卓原生有效） */
export async function openRestNotificationSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await NativeRestTimer.openNotificationSettings();
    return true;
  } catch {
    return false;
  }
}

/** 一键打开手机系统里精确闹钟授权页（Android 12+） */
export async function openRestExactAlarmSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await NativeRestTimer.openExactAlarmSettings();
    return true;
  } catch {
    return false;
  }
}

/** 网页端到点发系统通知（纯浏览器模式备用） */
function fireWebNotification(totalSec: number, label: string) {
  if (Capacitor.isNativePlatform()) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const title = '⏱️ 组间休息结束 · 上重量！';
  const body = `${label}（${totalSec}秒）已到，准备开始下一组`;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg.active) {
          reg.active.postMessage({
            type: 'nexus-notify',
            title,
            body,
            tag: 'roseonly-rest-done',
            route: './#/discipline?tab=workout',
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
}

/** 静默归零（用于原生后台已响铃或用户在状态栏点取消后的状态同步，不重复响铃） */
function resetStateSilently() {
  stopTickLoop();
  state = {
    ...state,
    running: false,
    endAt: null,
    pausedLeftSec: 0,
  };
  saveState();
  emit();
}

/** 前台实时倒数归零触发（仅在 App 处于前台可见时播放提示音并通知原生停止后台服务） */
async function handleFrontendTimerFinished() {
  const finishedEndAt = state.endAt;
  const finishedTotal = state.totalSec;
  const finishedLabel = state.label;

  if (finishedEndAt && finishingGuardEndAt === finishedEndAt) {
    return;
  }
  finishingGuardEndAt = finishedEndAt;

  // 若在安卓原生端，先确认后台原生闹钟是否早已响过（例如锁屏刚回来）
  if (Capacitor.isNativePlatform() && finishedEndAt) {
    try {
      const native = await NativeRestTimer.getState();
      if (native.status === 'cancelled') {
        resetStateSilently();
        return;
      }
      if (native.status === 'fired' && Math.abs(native.firedEndAt - finishedEndAt) <= 2000) {
        // 原生真闹钟已在后台准点响铃弹窗，回到前台只需静默归零，绝不滞后重响
        resetStateSilently();
        return;
      }
      // 尚未响过：标记由前台完成，立刻撤销后台闹钟与状态栏常驻服务，防重复响两遍
      await NativeRestTimer.finishFromFrontend({ endAt: finishedEndAt });
    } catch {
      // 忽略原生查询异常
    }
  }

  resetStateSilently();

  try {
    navigator.vibrate?.([180, 80, 180, 80, 240]);
  } catch {
    // 忽略
  }
  playFinishChime();
  fireWebNotification(finishedTotal, finishedLabel);
  showToast(`⏱️ ${finishedLabel}（${finishedTotal}s）结束，开始下一组！`);
}

/** 与 Android 原生状态对齐（响应状态栏点「取消」、后台已响铃、点击通知跳训练页、冷启动续接） */
export async function syncWithNativeRestTimer(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const native = await NativeRestTimer.getState();

    if (native.pendingRoute && native.pendingRoute.startsWith('#/')) {
      window.location.hash = native.pendingRoute;
    }

    if (native.status === 'running' && native.activeEndAt > Date.now()) {
      // 若原生仍在倒数（例如划掉重开 App），直接无缝续接前端倒计时显示
      if (!state.running || state.endAt !== native.activeEndAt) {
        state = {
          totalSec: Math.max(5, native.activeTotalSec || 60),
          endAt: native.activeEndAt,
          pausedLeftSec: Math.max(0, Math.ceil((native.activeEndAt - Date.now()) / 1000)),
          running: true,
          label: native.activeLabel || '组间休息',
        };
        saveState();
        startTickLoop();
        emit();
      }
      return;
    }

    if (native.status === 'cancelled' && state.running) {
      resetStateSilently();
      showToast('已在手机状态栏取消本次倒计时', 'info');
      return;
    }

    if (native.status === 'fired' && state.running) {
      // 后台已准点触发，直接静默同步归零，绝不补发滞后消息
      resetStateSilently();
      return;
    }

    // 兜底：若状态过期但原生还没清，立刻校时
    if (state.running && state.endAt && state.endAt <= Date.now()) {
      resetStateSilently();
    }
  } catch {
    // 忽略同步异常
  }
}

function checkTick() {
  if (!state.running || !state.endAt) {
    stopTickLoop();
    return;
  }
  const remainMs = state.endAt - Date.now();
  if (remainMs <= 0) {
    // 只有在当前页面处于前台可见时，才由前端触发响铃；后台交给 Android 原生服务与真闹钟
    if (Capacitor.isNativePlatform() && typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    void handleFrontendTimerFinished();
    return;
  }
  emit();
}

function startTickLoop() {
  if (tickInterval !== null) return;
  tickInterval = window.setInterval(checkTick, 250);
}

function stopTickLoop() {
  if (tickInterval !== null) {
    window.clearInterval(tickInterval);
    tickInterval = null;
  }
}

// 手机从锁屏或切换其他 App 回到前台时，优先与 Android 原生服务对齐状态再校时
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Capacitor.isNativePlatform()) {
        syncWithNativeRestTimer().finally(() => {
          if (state.running) checkTick();
        });
      } else if (state.running) {
        checkTick();
      }
    }
  });
}

// 监听 Capacitor 原生前后台切换与冷启动同步
if (Capacitor.isNativePlatform()) {
  CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      syncWithNativeRestTimer().finally(() => {
        if (state.running) checkTick();
      });
    }
  }).catch(() => undefined);

  // 冷启动立刻拉取原生倒计时与跳转路由
  syncWithNativeRestTimer().catch(() => undefined);
}

// 若网页/本地缓存仍有未过期的倒计时，自动续跑
if (state.running && state.endAt && state.endAt > Date.now()) {
  startTickLoop();
}

/** 启动全新组间休息倒计时（状态栏实时走秒 + 系统真闹钟穿透划后台/锁屏） */
export async function startRestTimer(sec: number, label = '组间休息') {
  triggerHaptic('check');
  const cleanSec = Math.max(5, Math.round(sec));
  const endAt = Date.now() + cleanSec * 1000;
  finishingGuardEndAt = null;
  state = {
    totalSec: cleanSec,
    endAt,
    pausedLeftSec: cleanSec,
    running: true,
    label,
  };
  saveState();
  startTickLoop();
  emit();

  if (Capacitor.isNativePlatform()) {
    const perm = await ensureRestNotificationPermission();
    try {
      const res = await NativeRestTimer.start({ totalSec: cleanSec, endAt, label });
      if (perm !== 'granted' || !res.notificationsEnabled) {
        showToast('请点「开启通知」授权，锁屏/后台才能弹出提醒', 'err');
      } else if (res.ignoringBatteryOptimizations === false) {
        showToast(`已开启 ${cleanSec}s 倒计时 · 建议点上方「允许后台」防手机锁屏冻结`, 'info');
      } else if (res.doneChannelDegraded) {
        showToast(`已开启 ${cleanSec}s 倒计时 · 请点上方开启「悬浮/响铃」防静音`, 'info');
      } else if (!res.exactAlarmAllowed) {
        showToast(`已开启 ${cleanSec}s 状态栏倒数（建议授权精确闹钟防延迟）`, 'info');
      } else {
        showToast(`已开启 ${cleanSec}s 倒计时 · 锁屏/切后台到点将直接响铃震动弹窗`, 'info');
      }
    } catch {
      showToast(`已开启 ${cleanSec}s 倒计时`, 'info');
    }
  } else {
    ensureRestNotificationPermission().catch(() => undefined);
    showToast(`已开启 ${cleanSec}s 倒计时（切页继续计时；关闭后台实时倒数需用安卓 APK）`, 'info');
  }
}

/** 暂停倒计时并撤销原生状态栏与真闹钟 */
export async function pauseRestTimer() {
  if (!state.running) return;
  triggerHaptic('tap');
  const left = computeLeftSec(state);
  stopTickLoop();
  state = {
    ...state,
    running: false,
    endAt: null,
    pausedLeftSec: left,
  };
  saveState();
  if (Capacitor.isNativePlatform()) {
    await NativeRestTimer.cancel().catch(() => undefined);
  }
  emit();
}

/** 恢复已暂停的倒计时并重新挂起原生状态栏倒数与系统真闹钟 */
export async function resumeRestTimer() {
  if (state.running || state.pausedLeftSec <= 0) return;
  triggerHaptic('check');
  const endAt = Date.now() + state.pausedLeftSec * 1000;
  finishingGuardEndAt = null;
  state = {
    ...state,
    running: true,
    endAt,
  };
  saveState();
  startTickLoop();
  emit();
  if (Capacitor.isNativePlatform()) {
    await NativeRestTimer.start({
      totalSec: state.totalSec,
      endAt,
      label: state.label,
    }).catch(() => undefined);
  }
}

/** 重置清零并彻底关闭状态栏通知与系统真闹钟 */
export async function resetRestTimer() {
  triggerHaptic('tap');
  stopTickLoop();
  state = {
    ...state,
    running: false,
    endAt: null,
    pausedLeftSec: 0,
  };
  saveState();
  if (Capacitor.isNativePlatform()) {
    await NativeRestTimer.cancel().catch(() => undefined);
  }
  emit();
}

export function subscribeRestTimer(listener: Listener): () => void {
  listeners.add(listener);
  listener(getRestTimerSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

/** 格式化倒计时秒数为 MM:SS */
export function formatRestClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
