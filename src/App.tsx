import React, { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ToastHost } from './components/ToastHost';
import { TodayPage } from './pages/TodayPage';
import { PlanPage } from './pages/PlanPage';
import { DisciplinePage } from './pages/DisciplinePage';
import { GrowthPage } from './pages/GrowthPage';
import { MePage } from './pages/MePage';
import { ensureInitialized } from './lib/db';
import { applyTheme, getSavedThemePreference, initSystemBindings } from './lib/theme';

export const App: React.FC = () => {
  useEffect(() => {
    applyTheme(getSavedThemePreference());
    ensureInitialized().catch(() => undefined);
    return initSystemBindings();
  }, []);

  return (
    <HashRouter>
      <AppShell>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/discipline" element={<DisciplinePage />} />
          <Route path="/growth" element={<GrowthPage />} />
          <Route path="/me" element={<MePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
      <ToastHost />
    </HashRouter>
  );
};
