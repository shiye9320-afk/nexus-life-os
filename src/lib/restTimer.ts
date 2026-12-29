import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { showToast } from './toast';

const STORAGE_KEY = 'roseonly-rest-timer-v1';
const NOTIF_ID = 202601;
const CHANNEL_ID = 'roseonly-rest-timer';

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

type Listener = (snap: RestTimerSnapshot) => void;

const listeners = new Set<Listener>();
let tickInterval: number | null = null;
let channelReady = false;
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
      // 如果存储时正在运行但早已过期，清理为已结束状态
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

function emit() {
  const snap = getRestTimerSnapshot();
  listeners.forEach((fn) => fn(snap));
}

/** 用 Web Audio API 合成清脆的健身房结束提示音（无需外部音频文件，纯离线可用） */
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

/** 取消安卓原生后台定时通知 */
async function cancelNativeSchedule() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: NOTIF_ID }] });
  } catch {
    // 忽略取消异常
  }
}

/** 确保安卓高优先级原生通知通道已建立并获得通知权限 */
export async function ensureRestNotificationPermission(): Promise<'granted' | 'denied' | 'web'> {
  if (Capacitor.isNativePlatform()) {
    try {
      if (!channelReady) {
        await LocalNotifications.createChannel({
          id: CHANNEL_ID,
          name: '健身组间倒计时提醒',
          description: '组间休息结束时的响铃与震动横幅提醒',
          importance: 5,
          visibility: 1,
          vibration: true,
          lights: true,
        });
        channelReady = true;
      }
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display === 'granted') return 'granted';
      const req = await LocalNotifications.requestPermissions();
      return req.display === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  // 网页版 PWA 通知权限申请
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

/** 在安卓系统底层注册精确到秒的后台本地通知（切去微信/锁屏/划掉后台依然准点弹窗+响铃+震动） */
async function scheduleNativeNotification(endAt: number, totalSec: number, label: string) {
  if (!Capacitor.isNativePlatform()) return;
  const status = await ensureRestNotificationPermission();
  if (status !== 'granted') return;
  try {
    await cancelNativeSchedule();
    await LocalNotifications.schedule({
      notifications: [
        {
          id: NOTIF_ID,
          title: '⏱️ 组间休息结束 · 上重量！',
          body: `${label}（${totalSec}秒）已到，准备开始下一组`,
          channelId: CHANNEL_ID,
          schedule: {
            at: new Date(endAt),
            allowWhileIdle: true,
          },
          autoCancel: true,
        },
      ],
    });
  } catch {
    // 若系统限制精确闹钟，降级为普通后台通知
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIF_ID,
            title: '⏱️ 组间休息结束 · 上重量！',
            body: `${label}（${totalSec}秒）已到，准备开始下一组`,
            channelId: CHANNEL_ID,
            schedule: { at: new Date(endAt) },
            autoCancel: true,
          },
        ],
      });
    } catch {
      // 忽略
    }
  }
}

/** 网页端到点发系统通知（前台/后台标签页均可弹出） */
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

function handleTimerFinished() {
  const finishedTotal = state.totalSec;
  const finishedLabel = state.label;
  stopTickLoop();
  state = {
    ...state,
    running: false,
    endAt: null,
    pausedLeftSec: 0,
  };
  saveState();
  emit();

  // 若用户正在 App 前台，主动取消原生后台定时通知，改为前台响铃 + 震动 + 弹窗，避免重复打扰
  cancelNativeSchedule().catch(() => undefined);

  try {
    navigator.vibrate?.([180, 80, 180, 80, 240]);
  } catch {
    // 忽略
  }
  playFinishChime();
  fireWebNotification(finishedTotal, finishedLabel);
  showToast(`⏱️ ${finishedLabel}（${finishedTotal}s）结束，开始下一组！`);
}

function checkTick() {
  if (!state.running || !state.endAt) {
    stopTickLoop();
    return;
  }
  const remainMs = state.endAt - Date.now();
  if (remainMs <= 0) {
    handleTimerFinished();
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

// 手机从锁屏或切换其他 App 回到前台时，立刻按绝对时间戳校准剩余秒数
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.running) {
      checkTick();
    }
  });
}

// 安卓点击后台通知栏横幅时，自动精准跳回健身训练页
if (Capacitor.isNativePlatform()) {
  LocalNotifications.addListener('localNotificationActionPerformed', () => {
    window.location.hash = '#/discipline?tab=workout';
  }).catch(() => undefined);
}

// 冷启动若仍有未过期的运行中倒计时，自动续跑
if (state.running && state.endAt && state.endAt > Date.now()) {
  startTickLoop();
}

/** 启动全新组间休息倒计时（跨页持久 + 安卓原生后台定时通知） */
export async function startRestTimer(sec: number, label = '组间休息') {
  const cleanSec = Math.max(5, Math.round(sec));
  const endAt = Date.now() + cleanSec * 1000;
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
    await scheduleNativeNotification(endAt, cleanSec, label);
    showToast(`已开启 ${cleanSec}s 倒计时（切后台/锁屏也会提醒）`, 'info');
  } else {
    ensureRestNotificationPermission().catch(() => undefined);
    showToast(`已开启 ${cleanSec}s 组间倒计时（切换页面继续计时）`, 'info');
  }
}

/** 暂停倒计时并撤销后台通知 */
export async function pauseRestTimer() {
  if (!state.running) return;
  const left = computeLeftSec(state);
  stopTickLoop();
  state = {
    ...state,
    running: false,
    endAt: null,
    pausedLeftSec: left,
  };
  saveState();
  await cancelNativeSchedule();
  emit();
}

/** 恢复已暂停的倒计时并重新预约后台通知 */
export async function resumeRestTimer() {
  if (state.running || state.pausedLeftSec <= 0) return;
  const endAt = Date.now() + state.pausedLeftSec * 1000;
  state = {
    ...state,
    running: true,
    endAt,
  };
  saveState();
  startTickLoop();
  emit();
  await scheduleNativeNotification(endAt, state.totalSec, state.label);
}

/** 重置清零并取消后台通知 */
export async function resetRestTimer() {
  stopTickLoop();
  state = {
    ...state,
    running: false,
    endAt: null,
    pausedLeftSec: 0,
  };
  saveState();
  await cancelNativeSchedule();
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
