import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Sun,
  Moon,
  Grid3X3,
  Command,
  Timer,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { applyTheme, getSavedThemePreference, resolveTheme, subscribeTheme } from '../lib/theme';
import type { ResolvedTheme, ThemePreference } from '../types/models';
import { showToast } from '../lib/toast';
import { triggerHaptic } from '../lib/haptics';
import { CommandSheet } from './CommandSheet';
import { AccountAvatar } from './AccountAvatar';
import { NavColorIcon, type NavIconId } from './NavColorIcon';
import {
  formatRestClock,
  getRestTimerSnapshot,
  pauseRestTimer,
  resetRestTimer,
  resumeRestTimer,
  subscribeRestTimer,
  type RestTimerSnapshot,
} from '../lib/restTimer';
import {
  getAccountBadgeMeta,
  getAuthSession,
  openAuthModal,
  subscribeAuthSession,
  type AuthSession,
} from '../lib/auth';

const NAV_ITEMS: Array<{ to: string; id: NavIconId; label: string; en: string }> = [
  { to: '/', id: 'today', label: '今日', en: 'TODAY' },
  { to: '/plan', id: 'plan', label: '计划', en: 'PLAN' },
  { to: '/discipline', id: 'discipline', label: '自律', en: 'HABIT' },
  { to: '/growth', id: 'review', label: '复盘', en: 'REVIEW' },
  { to: '/me', id: 'me', label: '我的', en: 'SELF' },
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
  const [restSnap, setRestSnap] = useState<RestTimerSnapshot>(() => getRestTimerSnapshot());
  const [authSession, setAuthSession] = useState<AuthSession>(() => getAuthSession());

  useEffect(() => subscribeRestTimer((snap) => setRestSnap(snap)), []);
  useEffect(() => subscribeAuthSession((next) => setAuthSession(next)), []);

  const accountBadge = getAccountBadgeMeta(authSession.user);
  const isLoggedIn = authSession.mode === 'user' && authSession.user !== null;

  const isOnWorkoutView =
    location.pathname === '/discipline' &&
    new URLSearchParams(location.search).get('tab') === 'workout';
  const showFloatingRestBar = restSnap.leftSec > 0 && !isOnWorkoutView;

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
    triggerHaptic('tap');
    const order: ResolvedTheme[] = ['paper', 'matcha', 'dark'];
    const next = order[(order.indexOf(resolved) + 1) % order.length];
    const r = applyTheme(next);
    setResolved(r);
    const meta = SKIN_CYCLE.find((s) => s.id === next);
    showToast(`主题已切至「${meta?.label ?? next}」`, 'info');
  };

  const selectTheme = (skin: ThemePreference) => {
    triggerHaptic('tap');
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
          className="group mb-6 flex cursor-pointer items-center px-1 text-left transition-transform active:scale-95"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-display text-[23px] font-black leading-none tracking-tight">
                Roseonly
              </span>
              <span
                key={dialSpinTick}
                className={`inline-block text-[20px] leading-none transition-transform duration-200 group-hover:scale-125 ${dialSpinTick > 0 ? 'nb-dial-spin' : ''}`}
              >
                💐
              </span>
            </div>
          </div>
        </button>

        {/* 桌面端当前身份卡（游客可直接登录/注册，正式账号可随时切换） */}
        <button
          type="button"
          onClick={() => openAuthModal(isLoggedIn ? 'manage' : 'login')}
          className="mb-3 flex w-full cursor-pointer items-center gap-2.5 border-[2.5px] px-2.5 py-2 text-left transition-all hover:translate-x-[-1px] hover:translate-y-[-1px]"
          style={{
            background: isLoggedIn ? 'var(--surface)' : 'var(--surface-2)',
            color: 'var(--text)',
            borderColor: 'var(--border-ink)',
            boxShadow: '3px 3px 0 var(--border-ink)',
          }}
        >
          <AccountAvatar
            account={authSession.user}
            avatarUrl={authSession.activeAvatarUrl}
            sizePx={32}
            borderClassName="border-2 border-black"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-black leading-tight">
              {isLoggedIn ? authSession.user?.nickname : '游客模式'}
            </div>
            <div className="mt-0.5 truncate text-[10.5px] font-bold" style={{ color: 'var(--muted)' }}>
              {isLoggedIn ? '独立空间 · 点击切换' : '点击登录 / 注册转正'}
            </div>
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
          {NAV_ITEMS.map(({ to, id, label }) => {
            const isActive =
              to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return (
              <NavLink
                key={to}
                to={to}
                onClick={() => triggerHaptic('tap')}
                className="group flex items-center justify-between border-[2.5px] px-2.5 py-2 transition-all"
                style={{
                  background: isActive ? '#ffe600' : 'var(--surface)',
                  color: isActive ? '#0a0a0a' : 'var(--text)',
                  borderColor: 'var(--border-ink)',
                  boxShadow: isActive ? '4px 4px 0 var(--border-ink)' : 'none',
                  transform: isActive ? 'translate(-1px, -1px)' : 'none',
                }}
              >
                <span className="flex items-center gap-2.5">
                  <NavColorIcon id={id} active={isActive} size={17} />
                  <span className="text-[14px] font-black">{label}</span>
                </span>
              </NavLink>
            );
          })}
        </nav>

        {/* 桌面端三套主题切换 */}
        <div className="nb-box-sm mt-4 p-2">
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
          className="group flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap transition-transform active:scale-95"
        >
          <span className="font-display text-[21px] font-black leading-none tracking-tight">
            Roseonly
          </span>
          <span
            key={dialSpinTick}
            className={`inline-block text-[18px] leading-none transition-transform duration-200 group-hover:scale-125 ${dialSpinTick > 0 ? 'nb-dial-spin' : ''}`}
          >
            💐
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openAuthModal(isLoggedIn ? 'manage' : 'login')}
            aria-label={isLoggedIn ? '账号与切换' : '账号登录或注册'}
            title={isLoggedIn ? `当前账号：${authSession.user?.nickname}` : '当前为游客模式，点击登录或注册'}
            className="nb-btn h-[34px] max-w-[106px] px-2 text-[11.5px]"
            style={{
              background: isLoggedIn ? 'var(--surface)' : '#1a56ff',
              color: isLoggedIn ? 'var(--text)' : '#ffffff',
            }}
          >
            <AccountAvatar
              account={authSession.user}
              avatarUrl={authSession.activeAvatarUrl}
              fallbackBg={isLoggedIn ? accountBadge.bg : '#ffe600'}
              fallbackInk={isLoggedIn ? accountBadge.ink : '#0a0a0a'}
              sizePx={20}
              borderClassName="border border-black"
            />
            <span className="truncate font-black">
              {isLoggedIn ? authSession.user?.nickname : '登录'}
            </span>
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            aria-label="切换主题"
            title={`当前：${activeSkinMeta.label}，点击切换`}
            className="nb-btn h-[34px] px-2 font-mono-index text-[11.5px]"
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
        {/* 跨页悬浮组间休息倒计时条：切换去任何页面都不中断，点我直回训练页 */}
        {showFloatingRestBar && (
          <div
            className="mb-4 overflow-hidden border-[3px] bg-[#0a0a0a] text-white"
            style={{ borderColor: 'var(--border-ink)', boxShadow: '4px 4px 0 #1a56ff' }}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() => navigate('/discipline?tab=workout')}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
              >
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center border-2 border-black bg-[#ffe600] text-black">
                  <Timer size={14} strokeWidth={2.8} />
                </span>
                <span className="font-mono-index shrink-0 text-[20px] font-black leading-none text-[#ffe600]">
                  {formatRestClock(restSnap.leftSec)}
                </span>
                <span className="truncate text-[12px] font-bold text-white/85">
                  {restSnap.label} · {restSnap.running ? '计时中' : '已暂停'}
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => (restSnap.running ? pauseRestTimer() : resumeRestTimer())}
                  aria-label={restSnap.running ? '暂停倒计时' : '继续倒计时'}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center border-2 border-white bg-[#ffe600] text-black"
                >
                  {restSnap.running ? <Pause size={13} strokeWidth={2.8} /> : <Play size={13} strokeWidth={2.8} />}
                </button>
                <button
                  type="button"
                  onClick={() => resetRestTimer()}
                  aria-label="取消倒计时"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center border-2 border-white/60 bg-[#1c1c1c] text-white"
                >
                  <X size={13} strokeWidth={2.6} />
                </button>
              </div>
            </div>
            <div className="h-1.5 w-full bg-white/15">
              <div
                className="h-full bg-[#1a56ff] transition-all duration-300"
                style={{ width: `${restSnap.percent}%` }}
              />
            </div>
          </div>
        )}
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
          {NAV_ITEMS.map(({ to, id, label }, idx) => {
            const isActive =
              to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return (
              <NavLink
                key={to}
                to={to}
                onClick={() => triggerHaptic('tap')}
                aria-label={label}
                className="flex min-h-[58px] flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-black transition-colors"
                style={{
                  background: isActive ? '#ffe600' : 'var(--surface)',
                  color: isActive ? '#0a0a0a' : 'var(--text)',
                  borderRight: idx < 4 ? '2px solid var(--border-ink)' : 'none',
                }}
              >
                <NavColorIcon id={id} active={isActive} size={15} />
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
