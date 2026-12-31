import { Capacitor, registerPlugin } from '@capacitor/core';

export type HapticStyle = 'tap' | 'check' | 'water' | 'celebrate' | 'warn';

interface NativeHapticsPlugin {
  trigger(options: { style: HapticStyle }): Promise<{ ok: boolean }>;
}

const NativeHaptics = registerPlugin<NativeHapticsPlugin>('Haptics');

const HAPTICS_ENABLED_KEY = 'roseonly-haptics-enabled-v1';

const WEB_PATTERNS: Record<HapticStyle, number | number[]> = {
  tap: 10,
  check: 18,
  water: [14, 38, 22],
  celebrate: [22, 42, 26, 46, 52],
  warn: [28, 36, 28],
};

const PRIORITY_RANK: Record<HapticStyle, number> = {
  tap: 1,
  check: 2,
  water: 3,
  warn: 3,
  celebrate: 4,
};

type HapticsListener = (enabled: boolean) => void;
const listeners = new Set<HapticsListener>();

let cachedEnabled: boolean | null = null;
let lastTriggerTs = 0;
let lastTriggerStyle: HapticStyle = 'tap';

/** 读取当前触感反馈开关状态（默认开启） */
export function isHapticsEnabled(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  try {
    const raw = localStorage.getItem(HAPTICS_ENABLED_KEY);
    cachedEnabled = raw === null ? true : raw !== '0';
  } catch {
    cachedEnabled = true;
  }
  return cachedEnabled;
}

/** 更新全局触感反馈开关并通知订阅者 */
export function setHapticsEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  try {
    localStorage.setItem(HAPTICS_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // 忽略存储受限
  }
  listeners.forEach((fn) => fn(enabled));
}

export function subscribeHaptics(listener: HapticsListener): () => void {
  listeners.add(listener);
  listener(isHapticsEnabled());
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 触发全站差异化包豪斯机械触感反馈：
 * - 安卓 APK 端走原生 HapticsPlugin（精确多段波形 + 振幅分级，线性马达手感干脆）；
 * - 浏览器端平滑降级为 navigator.vibrate；
 * - 内置 45ms 防连发冲突，确保高优先级反馈（如 celebrate / water）不被轻点覆盖。
 */
export function triggerHaptic(style: HapticStyle = 'tap', force = false): void {
  if (!force && !isHapticsEnabled()) return;

  const now = Date.now();
  if (!force && now - lastTriggerTs < 45 && PRIORITY_RANK[style] <= PRIORITY_RANK[lastTriggerStyle]) {
    return;
  }
  lastTriggerTs = now;
  lastTriggerStyle = style;

  if (Capacitor.isNativePlatform()) {
    NativeHaptics.trigger({ style }).catch(() => {
      try {
        navigator.vibrate?.(WEB_PATTERNS[style]);
      } catch {
        // 忽略
      }
    });
    return;
  }

  try {
    navigator.vibrate?.(WEB_PATTERNS[style]);
  } catch {
    // 忽略桌面端或不支持震动的浏览器
  }
}
