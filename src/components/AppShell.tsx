import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Sun,
  CheckSquare,
  Droplets,
  BookOpen,
  User,
  Leaf,
  Moon,
  ScrollText,
} from 'lucide-react';
import { applyTheme, getSavedThemePreference, resolveTheme, subscribeTheme } from '../lib/theme';
import type { ResolvedTheme, ThemePreference } from '../types/models';
import { showToast } from '../lib/toast';

const NAV_ITEMS = [
  { to: '/', label: '今日', en: 'TODAY', Icon: Sun },
  { to: '/plan', label: '计划', en: 'PLAN', Icon: CheckSquare },
  { to: '/discipline', label: '自律', en: 'HABIT', Icon: Droplets },
  { to: '/growth', label: '成长', en: 'LOG', Icon: BookOpen },
  { to: '/me', label: '我的', en: 'SELF', Icon: User },
];

const SKIN_CYCLE: Array<{ id: ThemePreference; label: string; short: string; Icon: typeof ScrollText }> = [
  { id: 'paper', label: '暖纸手账', short: '暖纸', Icon: ScrollText },
  { id: 'matcha', label: '奶油抹茶', short: '抹茶', Icon: Leaf },
  { id: 'dark', label: '深焙暗夜', short: '暗夜', Icon: Moon },
];

interface AppShellProps {
  children: React.ReactNode;
}

/** 手机优先极简编辑感外壳：顶部呼吸徽标栏 + 底部悬浮深墨胶囊 5 Tab（桌面自动扩展为左侧细栏） */
export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const location = useLocation();
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(getSavedThemePreference()),
  );

  useEffect(() => subscribeTheme((next) => setResolved(next)), []);

  const cycleTheme = () => {
    const order: ResolvedTheme[] = ['paper', 'matcha', 'dark'];
    const next = order[(order.indexOf(resolved) + 1) % order.length];
    const r = applyTheme(next);
    setResolved(r);
    const meta = SKIN_CYCLE.find((s) => s.id === next);
    showToast(`皮肤已切至「${meta?.label ?? next}」`, 'info');
  };

  const selectTheme = (skin: ThemePreference) => {
    const r = applyTheme(skin);
    setResolved(r);
    const meta = SKIN_CYCLE.find((s) => s.id === skin);
    showToast(`皮肤已切至「${meta?.label ?? skin}」`, 'info');
  };

  const activeSkinMeta = SKIN_CYCLE.find((s) => s.id === resolved) ?? SKIN_CYCLE[0];
  const ActiveSkinIcon = activeSkinMeta.Icon;

  return (
    <div className="min-h-screen w-full lg:flex">
      {/* 桌面端极简左侧边栏 */}
      <aside
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[228px] lg:flex-col lg:border-r lg:px-4 lg:py-6"
        style={{ background: 'var(--sidebar-bg)', borderColor: 'var(--line)' }}
      >
        <div className="mb-8 flex items-center gap-3 px-2">
          <img src="./icons/icon-192.png" alt="NEXUS" className="h-9 w-9 rounded-[10px] shadow-sm" />
          <div className="min-w-0">
            <div className="font-serif-editorial text-[19px] font-semibold leading-none" style={{ color: 'var(--text)' }}>
              Nexus
            </div>
            <div className="th-label mt-1 !text-[9px]">LIFE OS · 2.0</div>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1" aria-label="主导航">
          {NAV_ITEMS.map(({ to, label, en, Icon }) => {
            const isActive =
              to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return (
              <NavLink
                key={to}
                to={to}
                className="flex items-center justify-between rounded-full px-3.5 py-2.5 transition-all"
                style={{
                  background: isActive ? 'var(--surface)' : 'transparent',
                  color: isActive ? 'var(--text)' : 'var(--ink-2)',
                  border: `1px solid ${isActive ? 'var(--line-strong)' : 'transparent'}`,
                  boxShadow: isActive ? 'var(--shadow)' : 'none',
                }}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    size={17}
                    strokeWidth={isActive ? 2.2 : 1.75}
                    style={{ color: isActive ? 'var(--accent)' : 'var(--muted)' }}
                  />
                  <span className="font-serif-editorial text-[14.5px] font-semibold">{label}</span>
                </span>
                <span className="th-label !text-[9px]">{en}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* 桌面端三套皮肤切换 */}
        <div
          className="mt-4 rounded-[18px] border p-2"
          style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
        >
          <div className="th-label mb-1.5 px-1.5 !text-[9px]">PALETTE</div>
          <div className="grid grid-cols-3 gap-1">
            {SKIN_CYCLE.map(({ id, short, label, Icon }) => {
              const on = resolved === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTheme(id)}
                  title={label}
                  className="flex flex-col items-center gap-1 rounded-[12px] py-1.5 text-[11px] font-medium transition-all"
                  style={{
                    background: on ? 'var(--accent-soft)' : 'transparent',
                    color: on ? 'var(--accent)' : 'var(--muted)',
                  }}
                >
                  <Icon size={13} />
                  <span>{short}</span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* 移动端极简呼吸顶栏（致敬 trans86 顶部留白与胶囊旋钮） */}
      <header
        className="sticky top-0 z-20 flex items-center justify-between px-4 pb-2.5 pt-[calc(12px+env(safe-area-inset-top))] backdrop-blur-xl lg:hidden"
        style={{
          background: 'color-mix(in srgb, var(--bg) 82%, transparent)',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <img src="./icons/icon-192.png" alt="NEXUS" className="h-7 w-7 rounded-[8px] shadow-xs" />
          <div className="flex items-baseline gap-2">
            <span className="font-serif-editorial text-[19px] font-semibold leading-none" style={{ color: 'var(--text)' }}>
              Nexus
            </span>
            <span className="th-label !text-[9px]">DAILY</span>
          </div>
        </div>

        <button
          type="button"
          onClick={cycleTheme}
          className="th-pill !h-[34px] !gap-2 !pl-3 !pr-1 !text-[12px]"
          title="切换三套皮肤"
        >
          <span>{activeSkinMeta.short}</span>
          <span className="th-pill-knob !h-[26px] !w-[26px]">
            <ActiveSkinIcon size={13} />
          </span>
        </button>
      </header>

      {/* 主画布（手机端舒适边距与安全底距） */}
      <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 pb-[calc(98px+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:ml-[228px] lg:px-10 lg:pb-12 lg:pt-8">
        {children}
      </main>

      {/* 移动端底部悬浮深墨毛玻璃胶囊 5 Tab */}
      <nav
        aria-label="底部导航"
        className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[460px] px-4 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden"
      >
        <div
          className="grid grid-cols-5 items-center rounded-full px-2 py-2 shadow-2xl backdrop-blur-2xl"
          style={{
            background: 'var(--nav-bar)',
            border: '1px solid rgba(255, 244, 232, 0.12)',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 18px 40px -12px rgba(0, 0, 0, 0.45)',
          }}
        >
          {NAV_ITEMS.map(({ to, label, Icon }) => {
            const isActive =
              to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return (
              <NavLink
                key={to}
                to={to}
                className="relative flex flex-col items-center justify-center gap-1 rounded-full py-1.5 transition-all"
                style={{
                  color: isActive ? 'var(--nav-active)' : 'var(--nav-ink)',
                }}
              >
                <Icon size={19} strokeWidth={isActive ? 2.2 : 1.75} />
                <span className="font-serif-editorial text-[10.5px] font-medium leading-none">
                  {label}
                </span>
                {isActive && (
                  <span
                    className="absolute -bottom-0.5 h-1 w-1 rounded-full"
                    style={{ background: 'var(--nav-active)' }}
                  />
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
