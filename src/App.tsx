import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { AppShell } from './components/AppShell';
import { ToastHost } from './components/ToastHost';
import { UpdateModal } from './components/UpdateModal';
import { WidgetSyncBridge } from './components/WidgetSyncBridge';
import { CloudSyncBridge } from './components/CloudSyncBridge';
import { TodayPage } from './pages/TodayPage';
import { ensureInitialized } from './lib/db';

// 非首页页面与登录弹窗按需拆包加载：首屏只解析今日页，显著缩短冷启动 JS 解析时间
const PlanPage = lazy(() => import('./pages/PlanPage').then((m) => ({ default: m.PlanPage })));
const DisciplinePage = lazy(() =>
  import('./pages/DisciplinePage').then((m) => ({ default: m.DisciplinePage })),
);
const GrowthPage = lazy(() =>
  import('./pages/GrowthPage').then((m) => ({ default: m.GrowthPage })),
);
const MePage = lazy(() => import('./pages/MePage').then((m) => ({ default: m.MePage })));
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal })),
);
import {
  getAuthSession,
  subscribeAuthModalOpen,
  subscribeAuthSession,
  type AuthModalInitialTab,
  type AuthSession,
} from './lib/auth';
import { applyTheme, getSavedThemePreference, initSystemBindings } from './lib/theme';
import { showToast } from './lib/toast';

/** 为 5 大核心 Tab 页面提供干脆的包豪斯硬朗切页入场动效 + 安卓原生返回键友好拦截 */
const AnimatedRoutes: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const lastBackRef = useRef(0);
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    CapApp.addListener('backButton', () => {
      if (pathnameRef.current !== '/') {
        navigate('/');
        return;
      }
      const now = Date.now();
      if (now - lastBackRef.current < 2000) {
        CapApp.exitApp();
      } else {
        lastBackRef.current = now;
        showToast('再按一次返回退出 Roseonly💐', 'info');
      }
    }).then((h) => {
      if (disposed) {
        h.remove().catch(() => undefined);
      } else {
        handle = h;
      }
    });

    return () => {
      disposed = true;
      handle?.remove().catch(() => undefined);
    };
  }, [navigate]);

  return (
    <div key={location.pathname} className="nb-page-enter">
      <Suspense fallback={null}>
        <Routes location={location}>
          <Route path="/" element={<TodayPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/discipline" element={<DisciplinePage />} />
          <Route path="/growth" element={<GrowthPage />} />
          <Route path="/me" element={<MePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
};

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession>(() => getAuthSession());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalInitialTab>('login');

  useEffect(() => {
    applyTheme(getSavedThemePreference());
    return initSystemBindings();
  }, []);

  useEffect(() => {
    const unsubSession = subscribeAuthSession((next) => setSession(next));
    const unsubModal = subscribeAuthModalOpen((tab) => {
      setAuthModalTab(tab);
      setAuthModalOpen(true);
    });
    return () => {
      unsubSession();
      unsubModal();
    };
  }, []);

  useEffect(() => {
    ensureInitialized().catch(() => undefined);
  }, [session.sessionRevision]);

  return (
    <HashRouter>
      {/* 以 sessionRevision 作为子树 key：每次登录/切换账号/退出游客瞬间纯净重挂，杜绝跨账号缓存串扰 */}
      <AppShell key={session.sessionRevision}>
        <WidgetSyncBridge />
        <CloudSyncBridge />
        <AnimatedRoutes />
      </AppShell>
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            open={authModalOpen}
            initialTab={authModalTab}
            session={session}
            onClose={() => setAuthModalOpen(false)}
          />
        </Suspense>
      )}
      <UpdateModal />
      <ToastHost />
    </HashRouter>
  );
};
