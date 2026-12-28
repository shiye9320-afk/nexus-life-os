import type { LightSkin, ResolvedTheme, ThemePreference } from '../types/models';

const THEME_KEY = 'nexus-os-theme';
const LIGHT_SKIN_KEY = 'nexus-os-light-skin';

type ThemeListener = (resolved: ResolvedTheme, pref: ThemePreference) => void;
const themeListeners = new Set<ThemeListener>();

export function subscribeTheme(fn: ThemeListener): () => void {
  themeListeners.add(fn);
  return () => themeListeners.delete(fn);
}

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  paper: '#f6f1e9',
  matcha: '#f5f4ec',
  dark: '#0a0806',
};

export function getSavedThemePreference(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'paper' || v === 'matcha' || v === 'dark' || v === 'system') return v;
  } catch {
    /* 忽略无权限环境 */
  }
  return 'system';
}

export function getSavedLightSkin(): LightSkin {
  try {
    const v = localStorage.getItem(LIGHT_SKIN_KEY);
    if (v === 'paper' || v === 'matcha') return v;
  } catch {
    /* 忽略 */
  }
  return 'paper';
}

export function resolveTheme(
  pref: ThemePreference,
  lightSkin: LightSkin = getSavedLightSkin(),
): ResolvedTheme {
  if (pref === 'system') {
    const sysDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    return sysDark ? 'dark' : lightSkin;
  }
  return pref;
}

/** 同步应用主题至 DOM、滚动条配色与 Android/iOS 状态栏 */
export function applyTheme(pref: ThemePreference, lightSkin?: LightSkin): ResolvedTheme {
  const effectiveLight =
    lightSkin ?? (pref === 'paper' || pref === 'matcha' ? pref : getSavedLightSkin());
  try {
    localStorage.setItem(THEME_KEY, pref);
    if (pref === 'paper' || pref === 'matcha' || lightSkin) {
      localStorage.setItem(LIGHT_SKIN_KEY, effectiveLight);
    }
  } catch {
    /* 忽略 */
  }

  const resolved = resolveTheme(pref, effectiveLight);
  const isDark = resolved === 'dark';
  const bg = THEME_COLORS[resolved];
  const root = document.documentElement;

  root.setAttribute('data-theme', resolved);
  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
  root.style.backgroundColor = bg;

  const tc =
    document.getElementById('theme-color-meta') ??
    document.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute('content', bg);

  const sb =
    document.getElementById('apple-status-bar-meta') ??
    document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (sb) sb.setAttribute('content', isDark ? 'black-translucent' : 'default');

  themeListeners.forEach((fn) => fn(resolved, pref));
  return resolved;
}

/** 监听系统深浅色切换及 SW 通知点击导航消息 */
export function initSystemBindings(): () => void {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  const onSchemeChange = () => {
    if (getSavedThemePreference() === 'system') {
      applyTheme('system');
    }
  };
  mq?.addEventListener('change', onSchemeChange);

  const onSwMessage = (event: MessageEvent) => {
    const data = event.data;
    if (data?.type === 'nexus-navigate' && typeof data.hash === 'string' && data.hash) {
      if (window.location.hash !== data.hash) {
        window.location.hash = data.hash;
      }
    }
  };
  navigator.serviceWorker?.addEventListener('message', onSwMessage);

  return () => {
    mq?.removeEventListener('change', onSchemeChange);
    navigator.serviceWorker?.removeEventListener('message', onSwMessage);
  };
}
