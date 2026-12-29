import React, { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ToastHost } from './components/ToastHost';
import { TodayPage } from './pages/TodayPage';
import { PlanPage } from './pages/PlanPage';
import { DisciplinePage } from './pages/DisciplinePage';
import { GrowthPage } from './pages/GrowthPage';
import { MePage } from './pages/MePage';
import { ensureInitialized } from './lib/db';
import { applyTheme, getSavedThemePreference, initSystemBindings } from './lib/theme';

/** 为 5 大核心 Tab 页面提供干脆的包豪斯硬朗切页入场动效 */
const AnimatedRoutes: React.FC = () => {
  const location = useLocation();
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
