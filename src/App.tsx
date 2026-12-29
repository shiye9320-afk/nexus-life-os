import React, { useEffect, useRef } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { AppShell } from './components/AppShell';
import { ToastHost } from './components/ToastHost';
import { TodayPage } from './pages/TodayPage';
import { PlanPage } from './pages/PlanPage';
import { DisciplinePage } from './pages/DisciplinePage';
import { GrowthPage } from './pages/GrowthPage';
import { MePage } from './pages/MePage';
import { ensureInitialized } from './lib/db';
import { applyTheme, getSavedThemePreference, initSystemBindings } from './lib/theme';
import { showToast } from './lib/toast';

/** 为 5 大核心 Tab 页面提供干脆的包豪斯硬朗切页入场动效 + 安卓原生返回键友好拦截 */
const AnimatedRoutes: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const lastBackRef = useRef(0);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    CapApp.addListener('backButton', () => {
      if (location.pathname !== '/') {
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
  }, [location.pathname, navigate]);

  return (
    <div key={location.pathname} className="nb-page-enter">
      <Routes location={location}>
        <Route path="/" element={<TodayPage />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/discipline" element={<DisciplinePage />} />
        <Route path="/growth" element={<GrowthPage />} />
        <Route path="/me" element={<MePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
};

export const App: React.FC = () => {
  useEffect(() => {
    applyTheme(getSavedThemePreference());
    ensureInitialized().catch(() => undefined);
    return initSystemBindings();
  }, []);

  return (
    <HashRouter>
      <AppShell>
        <AnimatedRoutes />
      </AppShell>
      <ToastHost />
    </HashRouter>
  );
};
