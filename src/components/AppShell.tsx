import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Sun,
  CalendarDays,
  Droplets,
  Sparkles,
  User,
  Moon,
  Grid3X3,
  Command,
} from 'lucide-react';
import { applyTheme, getSavedThemePreference, resolveTheme, subscribeTheme } from '../lib/theme';
import type { ResolvedTheme, ThemePreference } from '../types/models';
import { showToast } from '../lib/toast';
import { CommandSheet } from './CommandSheet';

const NAV_ITEMS = [
  { to: '/', label: '今日', en: 'TODAY', Icon: Sun },
  { to: '/plan', label: '计划', en: 'PLAN', Icon: CalendarDays },
  { to: '/discipline', label: '自律', en: 'HABIT', Icon: Droplets },
  { to: '/growth', label: '复盘', en: 'REVIEW', Icon: Sparkles },
  { to: '/me', label: '我的', en: 'SELF', Icon: User },
];

const SKIN_CYCLE: Array<{ id: ThemePreference; label: string; short: string; Icon: typeof Sun }> = [
  { id: 'paper', label: '包豪斯纯白', short: '纯白', Icon: Sun },
  { id: 'matcha', label: '瑞士米白', short: '米白', Icon: Grid3X3 },
  { id: 'dark', label: '深黑高对比', short: '暗夜', Icon: Moon },
];

interface AppShellProps {
  children: React.ReactNode;
}

/**
 * 方案 A（Neo-Brutalist 包豪斯三原色）手机优先主外壳
 * - 移动端顶栏：NEXUS ■ 标志 + 皮肤切钮 + 荧光黄 ⌘ 指令方钮（3px 粗黑底线）
 * - 移动端底栏：5 格 0px 锐利直角硬边导航（今日 / 计划 / 自律 / 复盘 / 我的），激活格荧光柠檬黄高亮
 * - 桌面端左侧：硬边包豪斯窄侧栏
 */
export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [dialSpinTick, setDialSpinTick] = useState(0);
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(getSavedThemePreference()),
  );

  /** 点击左上角瑞士表盘品牌标：在子页返回首页，在首页则重播开机机械表盘动效 */
  const handleBrandClick = () => {
    setDialSpinTick((v) => v + 1);
    if (location.pathname !== '/') {
      navigate('/');
      return;
    }
    const replay = (window as unknown as { __playNexusBoot?: () => void }).__playNexusBoot;
    if (typeof replay === 'function') {
      replay();
    }
  };

  useEffect(() => subscribeTheme((next) => setResolved(next)), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const cycleTheme = () => {
    const order: ResolvedTheme[] = ['paper', 'matcha', 'dark'];
    const next = order[(order.indexOf(resolved) + 1) % order.length];
    const r = applyTheme(next);
    setResolved(r);
    const meta = SKIN_CYCLE.find((s) => s.id === next);
    showToast(`主题已切至「${meta?.label ?? next}」`, 'info');
  };

  const selectTheme = (skin: ThemePreference) => {
    const r = applyTheme(skin);
    setResolved(r);
    const meta = SKIN_CYCLE.find((s) => s.id === skin);
    showToast(`主题已切至「${meta?.label ?? skin}」`, 'info');
  };

  const activeSkinMeta = SKIN_CYCLE.find((s) => s.id === resolved) ?? SKIN_CYCLE[0];
  const ActiveSkinIcon = activeSkinMeta.Icon;

  return (
    <div className="min-h-screen w-full lg:flex">
      {/* 桌面端方案 A 硬边左侧栏 */}
      <aside
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[232px] lg:flex-col lg:border-r-[3px] lg:px-4 lg:py-6"
        style={{ background: 'var(--sidebar-bg)', borderColor: 'var(--border-ink)' }}
      >
        <button
          type="button"
          onClick={handleBrandClick}
          title={location.pathname === '/' ? '点我重播瑞士表盘开机秀' : '返回今日首页'}
          className="group mb-6 flex cursor-pointer items-center gap-2.5 px-1 text-left transition-transform active:scale-95"
        >
          <img
            key={dialSpinTick}
            src="./icons/icon-192.png?v=6"
            alt="NEXUS"
            className={`block h-9 w-9 shrink-0 border-2 border-[var(--border-ink)] bg-[#0a0a0a] object-cover transition-transform duration-300 group-hover:rotate-12 ${dialSpinTick > 0 ? 'nb-dial-spin' : ''}`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-[21px] font-black leading-none tracking-tight">
                NEXUS
              </span>
              <span className="inline-block h-3 w-3 border-2 border-[var(--border-ink)] bg-[#ff2e2e] transition-transform duration-200 group-hover:scale-125" />
            </div>
            <div className="th-label mt-1 !text-[9px]">LIFE OS · BRUTAL</div>
          </div>
        </button>

        {/* 桌面端快捷指令入口 */}
        <button
          type="button"
          onClick={() => setCmdOpen(true)}
          className="nb-btn mb-5 flex w-full items-center justify-between bg-[#ffe600] px-3 py-2 text-[12.5px] text-black"
        >
          <span className="flex items-center gap-2 font-black">
            <Command size={14} strokeWidth={2.8} />
            <span>快捷指令</span>
          </span>
          <kbd className="font-mono-index border border-black bg-white px-1.5 py-0.5 text-[10px] font-black text-black">
            ⌘K
          </kbd>
        </button>

        <nav className="flex flex-1 flex-col gap-2" aria-label="主导航">
          {NAV_ITEMS.map(({ to, label, en, Icon }) => {
            const isActive =
              to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return (
              <NavLink
                key={to}
                to={to}
                className="flex items-center justify-between border-[2.5px] px-3 py-2.5 transition-all"
                style={{
                  background: isActive ? '#ffe600' : 'var(--surface)',
                  color: isActive ? '#0a0a0a' : 'var(--text)',
                  borderColor: 'var(--border-ink)',
                  boxShadow: isActive ? '4px 4px 0 var(--border-ink)' : 'none',
                  transform: isActive ? 'translate(-1px, -1px)' : 'none',
                }}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                  size={17}
                  strokeWidth={isActive ? 2.6 : 2}
                  className={`transition-transform duration-200 ${isActive ? '-translate-y-0.5 scale-110' : ''}`}
                />
                  <span className="text-[14px] font-black">{label}</span>
                </span>
                <span
                  className="font-mono-index text-[9.5px] font-black tracking-wider"
                  style={{ opacity: isActive ? 0.85 : 0.5 }}
                >
                  {en}
                </span>
              </NavLink>
            );
          })}
        </nav>

        {/* 桌面端三套主题切换 */}
        <div className="nb-box-sm mt-4 p-2">
          <div className="th-label mb-1.5 px-1 !text-[9px]">THEME</div>
          <div className="grid grid-cols-3 gap-1">
            {SKIN_CYCLE.map(({ id, short, label, Icon }) => {
              const on = resolved === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTheme(id)}
                  title={label}
                  className="flex cursor-pointer flex-col items-center gap-1 border-2 py-1.5 text-[11px] font-black transition-all"
                  style={{
                    borderColor: on ? 'var(--border-ink)' : 'transparent',
                    background: on ? '#ffe600' : 'transparent',
                    color: on ? '#0a0a0a' : 'var(--muted)',
                  }}
                >
                  <Icon size={13} strokeWidth={2.4} />
                  <span>{short}</span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* 移动端方案 A 硬边顶栏（NEXUS ■ + 皮肤切钮 + 柠檬黄 ⌘ 方钮） */}
      <header
        className="sticky top-0 z-20 flex items-center justify-between border-b-[3px] px-4 pb-2.5 pt-[calc(10px+env(safe-area-inset-top))] lg:hidden"
        style={{
          background: 'var(--bg)',
          borderColor: 'var(--border-ink)',
        }}
      >
        <button
          type="button"
          onClick={handleBrandClick}
          aria-label={location.pathname === '/' ? '重播瑞士表盘开机动画' : '返回今日首页'}
          title={location.pathname === '/' ? '点我重播开机秀' : '返回今日'}
          className="group flex cursor-pointer items-center gap-2 transition-transform active:scale-95"
        >
          <img
            key={dialSpinTick}
            src="./icons/icon-192.png?v=6"
            alt="NEXUS"
            className={`block h-8 w-8 shrink-0 border-2 border-[var(--border-ink)] bg-[#0a0a0a] object-cover ${dialSpinTick > 0 ? 'nb-dial-spin' : ''}`}
          />
          <div className="flex items-center gap-1.5">
            <span className="font-display text-[20px] font-black leading-none tracking-tight">
              NEXUS
            </span>
            <span className="inline-block h-3 w-3 border-2 border-[var(--border-ink)] bg-[#ff2e2e]" />
          </div>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={cycleTheme}
            aria-label="切换主题"
            title={`当前：${activeSkinMeta.label}，点击切换`}
            className="nb-btn h-[34px] px-2.5 font-mono-index text-[11.5px]"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
          >
            <ActiveSkinIcon size={13} strokeWidth={2.5} />
            <span>{activeSkinMeta.short}</span>
          </button>

          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            aria-label="打开拇指快捷指令"
            title="快捷指令"
            className="nb-btn h-[34px] w-[34px] bg-[#ffe600] p-0 text-black"
          >
            <Command size={15} strokeWidth={2.8} />
          </button>
        </div>
      </header>

      {/* 主画布（手机端舒适底距留给 5 格固定底栏） */}
      <main className="mx-auto w-full max-w-[1100px] flex-1 px-4 pb-[calc(86px+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:ml-[232px] lg:px-10 lg:pb-12 lg:pt-8">
        {children}
      </main>

      {/* 移动端底部 5 格方案 A 锐利直角硬边导航栏（激活项荧光柠檬黄填充） */}
      <nav
        aria-label="底部导航"
        className="fixed inset-x-0 bottom-0 z-30 border-t-[3px] pb-[env(safe-area-inset-bottom)] lg:hidden"
        style={{
          background: 'var(--surface)',
          borderColor: 'var(--border-ink)',
        }}
      >
        <div className="grid grid-cols-5">
          {NAV_ITEMS.map(({ to, label, Icon }, idx) => {
            const isActive =
              to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return (
              <NavLink
                key={to}
                to={to}
                aria-label={label}
                className="flex min-h-[56px] flex-col items-center justify-center gap-1 py-2 text-[11px] font-black transition-colors"
                style={{
                  background: isActive ? '#ffe600' : 'var(--surface)',
                  color: isActive ? '#0a0a0a' : 'var(--text)',
                  borderRight: idx < 4 ? '2px solid var(--border-ink)' : 'none',
                }}
              >
                <Icon
                  size={17}
                  strokeWidth={isActive ? 2.6 : 2}
                  className={`transition-transform duration-200 ${isActive ? '-translate-y-0.5 scale-110' : ''}`}
                />
                <span className="leading-none">{label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* 方案 A 硬边拇指快捷指令弹窗 */}
      <CommandSheet open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
};
