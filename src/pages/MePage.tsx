import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Sparkles,
  Download,
  Upload,
  Bell,
  Trash2,
  Eye,
  EyeOff,
  Loader2,
  FileSpreadsheet,
  MonitorSmartphone,
  Sun,
  Grid3X3,
  Moon,
  LogIn,
  UserPlus,
  LogOut,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import {
  clearGuestSandbox,
  getAccountBadgeMeta,
  getAuthSession,
  openAuthModal,
  subscribeAuthSession,
  switchToGuestMode,
  updateCurrentAccountProfile,
  type AuthSession,
} from '../lib/auth';
import {
  AI_PROVIDER_PRESETS,
  clearAllData,
  db,
  DEFAULT_AI_CONFIG,
  DEFAULT_TARGETS,
  exportFullBackupJson,
  exportSummaryCsv,
  importFullBackupJson,
  setKv,
  triggerDownload,
} from '../lib/db';
import {
  applyTheme,
  getSavedLightSkin,
  getSavedThemePreference,
  resolveTheme,
  subscribeTheme,
} from '../lib/theme';
import { testAiConnection } from '../lib/ai';
import { formatShortDay, recentDateKeys, toDateKey } from '../lib/date';
import type { AiConfig, LightSkin, ResolvedTheme, ThemePreference, UserTargets } from '../types/models';
import { FineBarWaveChart } from '../components/FineBarWaveChart';
import { StreakFlameCard } from '../components/StreakFlameCard';
import { showToast } from '../lib/toast';

/** 格式化环比微章文本与语义方向 */
function formatDelta(
  curr: number,
  prev: number,
  unit: string,
  hasCurrData: boolean,
  hasPrevData: boolean,
): { text: string; tone: 'up' | 'down' | 'flat' } {
  if (!hasCurrData) return { text: '待记录', tone: 'flat' };
  if (!hasPrevData) return { text: '本周新启', tone: 'up' };
  const diff = Math.round((curr - prev) * 10) / 10;
  if (Math.abs(diff) < 0.05) return { text: '持平', tone: 'flat' };
  const sign = diff > 0 ? '+' : '';
  return {
    text: `${sign}${Number.isInteger(diff) ? diff : diff.toFixed(1)}${unit}`,
    tone: diff > 0 ? 'up' : 'down',
  };
}

/**
 * 我的与统计页（V7 定稿：方案 A 包豪斯硬边风格）
 * - 火焰连击卡 + 42 线红/蓝/黄波浪图 + 2×2 硬边环比 KPI + 14 天热力矩阵
 * - 三套包豪斯主题（纯白 / 米白 / 暗夜）+ 跟随系统
 * - 个人目标（已去掉每月预算）+ AI 接口配置 + 全幅荧光黄本地数据主权区
 */
export const MePage: React.FC = () => {
  const today = toDateKey();
  const last14 = recentDateKeys(14);
  const last7 = last14.slice(7);
  const prev7Set = new Set(last14.slice(0, 7));
  const curr7Set = new Set(last7);

  const [themePref, setThemePref] = useState<ThemePreference>(() => getSavedThemePreference());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(getSavedThemePreference()),
  );
  const [lightSkin, setLightSkin] = useState<LightSkin>(() => getSavedLightSkin());

  useEffect(
    () =>
      subscribeTheme((resolved, pref) => {
        setResolvedTheme(resolved);
        setThemePref(pref);
        setLightSkin(getSavedLightSkin());
      }),
    [],
  );

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const aiRow = useLiveQuery(() => db.kv.get('aiConfig'), []);

  const [targetsForm, setTargetsForm] = useState<UserTargets>(DEFAULT_TARGETS);
  const [aiForm, setAiForm] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [showKey, setShowKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmClearGuest, setConfirmClearGuest] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession>(() => getAuthSession());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeAuthSession((next) => setAuthSession(next)), []);
  const isLoggedIn = authSession.mode === 'user' && authSession.user !== null;
  const accountBadge = getAccountBadgeMeta(authSession.user);

  useEffect(() => {
    if (targetsRow?.value) setTargetsForm(targetsRow.value as UserTargets);
  }, [targetsRow]);

  useEffect(() => {
    if (aiRow?.value) setAiForm(aiRow.value as AiConfig);
  }, [aiRow]);

  const activeTargets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  const tasks14 =
    useLiveQuery(() => db.tasks.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const water14 =
    useLiveQuery(() => db.waterLogs.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const workouts14 =
    useLiveQuery(() => db.workouts.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const reviews14 =
    useLiveQuery(() => db.reviews.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const totalNotes = useLiveQuery(() => db.notes.count(), []) ?? 0;

  // 近 14 天每日综合自律分（任务 40 + 饮水 30 + 运动 15 + 复盘 15）
  const dailyScores = useMemo(
    () =>
      last14.map((dk) => {
        const dayTasks = tasks14.filter((t) => t.date === dk);
        const taskScore =
          dayTasks.length > 0 ? (dayTasks.filter((t) => t.done).length / dayTasks.length) * 40 : 0;
        const dayWater = water14.filter((w) => w.date === dk).reduce((s, w) => s + w.amount, 0);
        const waterScore = Math.min(1, dayWater / Math.max(1, activeTargets.waterGoalMl)) * 30;
        const workoutScore = workouts14.some((w) => w.date === dk && w.done) ? 15 : 0;
        const reviewScore = reviews14.some((r) => r.date === dk) ? 15 : 0;
        const activeCount =
          (dayTasks.some((t) => t.done) ? 1 : 0) +
          (dayWater > 0 ? 1 : 0) +
          (workoutScore > 0 ? 1 : 0) +
          (reviewScore > 0 ? 1 : 0);
        const shortDay = formatShortDay(dk);
        const [, mmStr, ddStr] = dk.split('-');
        return {
          date: dk,
          label: shortDay.md,
          monthNum: Number(mmStr),
          dayNum: ddStr,
          wk: shortDay.wk,
          value: Math.round(taskScore + waterScore + workoutScore + reviewScore),
          activeCount,
        };
      }),
    [last14, tasks14, water14, workouts14, reviews14, activeTargets.waterGoalMl],
  );

  // 连续活跃打卡天数 + 近 7 天活跃数组
  const { streakDays, recent7Active } = useMemo(() => {
    const rev = [...dailyScores].reverse();
    let streak = 0;
    for (let i = 0; i < rev.length; i++) {
      if (rev[i].activeCount > 0) {
        streak += 1;
      } else if (i === 0) {
        continue;
      } else {
        break;
      }
    }
    return {
      streakDays: streak,
      recent7Active: dailyScores.slice(7).map((d) => d.activeCount > 0),
    };
  }, [dailyScores]);

  const curr7AvgScore = Math.round(dailyScores.slice(7).reduce((s, d) => s + d.value, 0) / 7);
  const prev7AvgScore = Math.round(dailyScores.slice(0, 7).reduce((s, d) => s + d.value, 0) / 7);
  const waveDelta = formatDelta(
    curr7AvgScore,
    prev7AvgScore,
    ' 分',
    curr7AvgScore > 0,
    prev7AvgScore > 0,
  );

  // 2×2 环比微卡统计
  const curr7Tasks = tasks14.filter((t) => curr7Set.has(t.date));
  const prev7Tasks = tasks14.filter((t) => prev7Set.has(t.date));
  const currTaskRate =
    curr7Tasks.length > 0
      ? Math.round((curr7Tasks.filter((t) => t.done).length / curr7Tasks.length) * 100)
      : 0;
  const prevTaskRate =
    prev7Tasks.length > 0
      ? Math.round((prev7Tasks.filter((t) => t.done).length / prev7Tasks.length) * 100)
      : 0;
  const taskDelta = formatDelta(
    currTaskRate,
    prevTaskRate,
    '%',
    curr7Tasks.length > 0,
    prev7Tasks.length > 0,
  );

  const curr7Reviews = reviews14.filter((r) => curr7Set.has(r.date));
  const prev7Reviews = reviews14.filter((r) => prev7Set.has(r.date));
  const reviewDelta = formatDelta(
    curr7Reviews.length,
    prev7Reviews.length,
    ' 天',
    curr7Reviews.length > 0,
    prev7Reviews.length > 0,
  );

  const currSleepNum =
    curr7Reviews.length > 0
      ? curr7Reviews.reduce((s, r) => s + r.sleepHours, 0) / curr7Reviews.length
      : 0;
  const prevSleepNum =
    prev7Reviews.length > 0
      ? prev7Reviews.reduce((s, r) => s + r.sleepHours, 0) / prev7Reviews.length
      : 0;
  const sleepDelta = formatDelta(
    currSleepNum,
    prevSleepNum,
    'h',
    curr7Reviews.length > 0,
    prev7Reviews.length > 0,
  );

  const currEnergyNum =
    curr7Reviews.length > 0
      ? curr7Reviews.reduce((s, r) => s + r.energy, 0) / curr7Reviews.length
      : 0;
  const prevEnergyNum =
    prev7Reviews.length > 0
      ? prev7Reviews.reduce((s, r) => s + r.energy, 0) / prev7Reviews.length
      : 0;
  const energyDelta = formatDelta(
    currEnergyNum,
    prevEnergyNum,
    '',
    curr7Reviews.length > 0,
    prev7Reviews.length > 0,
  );

  const kpiCards = [
    {
      tag: '近 7 日任务',
      value: curr7Tasks.length > 0 ? `${currTaskRate}%` : '—',
      sub: `完成 ${curr7Tasks.filter((t) => t.done).length}/${curr7Tasks.length} 项`,
      delta: taskDelta,
      progress: currTaskRate,
      barColor: '#ff2e2e',
    },
    {
      tag: '近 7 日复盘',
      value: `${curr7Reviews.length} 天`,
      sub: `共 ${totalNotes} 条灵光笔记`,
      delta: reviewDelta,
      progress: Math.round((curr7Reviews.length / 7) * 100),
      barColor: '#1a56ff',
    },
    {
      tag: '平均睡眠',
      value: curr7Reviews.length > 0 ? `${currSleepNum.toFixed(1)} h` : '—',
      sub: '建议 7.5 ~ 8.5 h',
      delta: sleepDelta,
      progress: Math.min(100, Math.round((currSleepNum / 8) * 100)),
      barColor: '#ffe600',
    },
    {
      tag: '平均精力',
      value: curr7Reviews.length > 0 ? `${currEnergyNum.toFixed(1)} / 5` : '—',
      sub: '近 7 日状态均值',
      delta: energyDelta,
      progress: Math.round((currEnergyNum / 5) * 100),
      barColor: '#00b35c',
    },
  ];

  const handleSelectTheme = (pref: ThemePreference) => {
    setThemePref(pref);
    if (pref === 'paper' || pref === 'matcha') setLightSkin(pref);
    const nextResolved = applyTheme(pref, pref === 'paper' || pref === 'matcha' ? pref : lightSkin);
    setResolvedTheme(nextResolved);
    const labelMap: Record<ThemePreference, string> = {
      paper: '包豪斯纯白',
      matcha: '瑞士米白',
      dark: '深黑高对比',
      system: '跟随系统',
    };
    showToast(`主题已切至「${labelMap[pref]}」`);
  };

  const handleSelectLightSkin = (ls: LightSkin) => {
    setLightSkin(ls);
    const nextResolved = applyTheme('system', ls);
    setResolvedTheme(nextResolved);
    showToast(`系统浅色时默认使用「${ls === 'paper' ? '包豪斯纯白' : '瑞士米白'}」`);
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextNick = targetsForm.nickname.trim() || DEFAULT_TARGETS.nickname;
    await setKv('targets', {
      ...activeTargets,
      nickname: nextNick,
      waterGoalMl: Math.max(500, Number(targetsForm.waterGoalMl) || 1800),
      calorieGoalKcal: Math.max(800, Number(targetsForm.calorieGoalKcal) || 1800),
    });
    if (authSession.mode === 'user') {
      await updateCurrentAccountProfile({ nickname: nextNick });
    }
    showToast('个人日常目标已保存');
  };

  const handleProviderChange = (provider: AiConfig['provider']) => {
    const preset = AI_PROVIDER_PRESETS[provider];
    setAiForm((prev) => ({
      ...prev,
      provider,
      baseUrl: provider === 'custom' ? prev.baseUrl : preset.baseUrl,
      model: provider === 'custom' ? prev.model : preset.model,
    }));
  };

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    await setKv('aiConfig', aiForm);
    showToast('AI 配置已保存在本机');
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      await setKv('aiConfig', aiForm);
      const reply = await testAiConnection(aiForm);
      showToast(`接口连通：${reply.slice(0, 24)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接失败', 'err');
    } finally {
      setTestingAi(false);
    }
  };

  const handleExportJson = async () => {
    const json = await exportFullBackupJson();
    triggerDownload(`roseonly-backup-${today}.json`, json, 'application/json;charset=utf-8');
    showToast('JSON 全量备份已导出');
  };

  const handleExportCsv = async () => {
    const csv = await exportSummaryCsv();
    triggerDownload(`roseonly-summary-${today}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('CSV 汇总表格已导出');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const count = await importFullBackupJson(txt);
      showToast(`成功恢复 ${count} 条数据`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败', 'err');
    } finally {
      e.target.value = '';
    }
  };

  const handleTestNotification = async () => {
    if (!('Notification' in window)) {
      showToast('当前环境不支持系统通知', 'info');
      return;
    }
    const perm =
      Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('未获得通知权限，请在浏览器设置中允许通知', 'err');
      return;
    }
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.active) {
      reg.active.postMessage({
        type: 'nexus-notify',
        title: 'Roseonly💐 提醒已就绪',
        body: '采用单色透明底角标 badge-96.png，点击将直达今日时间轴。',
        route: './#/plan',
      });
      showToast('测试通知已发送');
    } else {
      new Notification('Roseonly💐 提醒已就绪', {
        body: '本地测试通知正常触发。',
        icon: './icons/icon-192.png',
      });
      showToast('本地通知已发送');
    }
  };

  const handleClearAll = async () => {
    if (isLoggedIn) {
      await clearAllData();
      setConfirmClear(false);
      showToast('已清空当前账号下的全部业务数据', 'info');
    } else {
      await clearGuestSandbox();
      setConfirmClear(false);
      showToast('已清空游客沙盒的全部体验数据', 'info');
    }
  };

  const handleExitToGuest = async () => {
    await switchToGuestMode();
    showToast('已退出登录并切回游客体验模式（你的账号数据已安全保留）', 'info');
  };

  const handleResetGuestQuick = async () => {
    await clearGuestSandbox();
    setConfirmClearGuest(false);
    showToast('游客体验空间已清空重置', 'info');
  };

  return (
    <div className="fade-up space-y-5">
      <h1 className="font-display text-[28px] font-black leading-none">
        我的与{' '}
        <span className="inline-block border-[2.5px] border-[var(--border-ink)] bg-[#ffe600] px-2 py-0.5 text-black">
          统计
        </span>
      </h1>

      {/* 0. 账号与游客独立空间档案卡 */}
      <section className="nb-box overflow-hidden p-0">
        {isLoggedIn && authSession.user ? (
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-3">
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center border-[2.5px] border-black font-mono-index text-[20px] font-black"
                style={{
                  background: accountBadge.bg,
                  color: accountBadge.ink,
                  boxShadow: '3px 3px 0 var(--border-ink)',
                }}
              >
                {accountBadge.initial}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[17px] font-black leading-tight">
                    {authSession.user.nickname}
                  </span>
                  <span className="inline-flex items-center gap-1 border-2 border-black bg-[#00b35c] px-1.5 py-0.5 text-[10.5px] font-black text-white">
                    <ShieldCheck size={11} strokeWidth={2.8} />
                    独立隔离空间
                  </span>
                </div>
                <div className="mt-1 font-mono-index text-[12px] font-bold" style={{ color: 'var(--muted)' }}>
                  @{authSession.user.username} · 本账号数据与其他人及游客完全隔离
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openAuthModal('manage')}
                className="nb-btn bg-[#ffe600] px-3 py-2 text-[12px] text-black"
              >
                <RefreshCw size={13} strokeWidth={2.8} />
                管理 / 切换账号
              </button>
              <button
                type="button"
                onClick={handleExitToGuest}
                className="nb-btn px-3 py-2 text-[12px]"
                style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
              >
                <LogOut size={13} strokeWidth={2.6} />
                切回游客
              </button>
            </div>
          </div>
        ) : (
          <div className="border-l-[8px] border-l-[#ffe600] p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center border-[2.5px] border-black bg-[#0a0a0a] font-mono-index text-[17px] font-black text-[#ffe600]">
                  游
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-black leading-tight">游客体验模式</span>
                    <span className="border-2 border-black bg-[#ffe600] px-1.5 py-0.5 text-[10.5px] font-black text-black">
                      独立沙盒
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] font-bold leading-snug" style={{ color: 'var(--muted)' }}>
                    无需登录即可直接打卡；注册正式账号可把当前全部记录一键转正到专属加密空间，换人使用也不串数据。
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="nb-btn bg-[#1a56ff] px-3.5 py-2 text-[12px] text-white"
                >
                  <LogIn size={13} strokeWidth={2.8} />
                  登录账号
                </button>
                <button
                  type="button"
                  onClick={() => openAuthModal('register')}
                  className="nb-btn bg-[#ffe600] px-3.5 py-2 text-[12px] text-black"
                >
                  <UserPlus size={13} strokeWidth={2.8} />
                  注册并转正
                </button>
                {!confirmClearGuest ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearGuest(true)}
                    className="nb-btn px-2.5 py-2 text-[12px] text-[#ff2e2e]"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    <Trash2 size={13} />
                    清沙盒
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 border-2 border-[#ff2e2e] bg-white px-2 py-1 text-black">
                    <span className="text-[11px] font-black text-[#ff2e2e]">清游客记录？</span>
                    <button
                      type="button"
                      onClick={() => setConfirmClearGuest(false)}
                      className="cursor-pointer border border-black bg-[#f4f4f0] px-1.5 py-0.5 text-[10.5px] font-black"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleResetGuestQuick}
                      className="cursor-pointer border border-black bg-[#ff2e2e] px-1.5 py-0.5 text-[10.5px] font-black text-white"
                    >
                      确定
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 1. 全幅黑底高对比区块：火焰连击 + 42 线包豪斯三色波浪图 */}
      <section className="space-y-4">
        <div
          className="-mx-4 border-y-[3px] bg-[#0a0a0a] p-4 sm:mx-0 sm:border-x-[3px] sm:p-5"
          style={{ borderColor: 'var(--border-ink)' }}
        >
          <StreakFlameCard
            streakDays={streakDays}
            recent7Active={recent7Active}
            onCelebrate={() => showToast(`🔥 保持连续自律第 ${streakDays} 天！`)}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <FineBarWaveChart
              points={dailyScores.map((d) => ({ label: d.label, value: d.value }))}
              headlineTag="近 14 日自律曲线"
              headlineValue={`${curr7AvgScore} 分`}
              rateBadge={
                waveDelta.text === '待记录'
                  ? '近 7 日均分'
                  : waveDelta.text === '本周新启'
                    ? '本周新启'
                    : `较上周 ${waveDelta.text}`
              }
            />
          </div>

          {/* 14 天热力矩阵（清爽两位日号 + 星期眉字 + 4 维微点阵，彻底杜绝窄屏挤框） */}
          <div className="nb-box flex flex-col justify-between p-4 sm:p-5 lg:col-span-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-black">近 14 日热力图</span>
                <span className="font-mono-index border border-[var(--border-ink)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-black" style={{ color: 'var(--muted)' }}>
                  {dailyScores[0]?.label}–{dailyScores[dailyScores.length - 1]?.label}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-bold" style={{ color: 'var(--muted)' }}>
                <span>少</span>
                <span className="h-2.5 w-2.5 border border-[var(--border-ink)] bg-[var(--surface-2)]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-ink)] bg-[rgba(26,86,255,0.28)]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-ink)] bg-[#1a56ff]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-ink)] bg-[#ffe600]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-ink)] bg-[#ff2e2e]" />
                <span>满</span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {dailyScores.map((d, idx) => {
                const sc = d.activeCount;
                const isToday = d.date === today;
                const isMonthStart = idx > 0 && d.dayNum === '01';
                const bg =
                  sc === 0
                    ? 'var(--surface-2)'
                    : sc === 1
                      ? 'rgba(26, 86, 255, 0.24)'
                      : sc === 2
                        ? '#1a56ff'
                        : sc === 3
                          ? '#ffe600'
                          : '#ff2e2e';
                const ink =
                  sc === 0 || sc === 1
                    ? 'var(--text)'
                    : sc === 3
                      ? '#0a0a0a'
                      : '#ffffff';
                const dotOff =
                  sc === 2 || sc === 4 ? 'rgba(255,255,255,0.28)' : 'rgba(10,10,10,0.14)';
                const dotOn =
                  sc === 2 || sc === 4 ? '#ffe600' : sc === 3 ? '#0a0a0a' : '#1a56ff';

                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() =>
                      showToast(
                        `${d.label}（周${d.wk}）· 活跃 ${sc}/4 维 · 综合 ${d.value} 分`,
                        'info',
                      )
                    }
                    className="relative flex cursor-pointer flex-col items-center justify-center border-2 px-0.5 py-2 transition-transform active:scale-95"
                    style={{
                      borderColor: isToday ? '#ff2e2e' : 'var(--border-ink)',
                      background: bg,
                      color: ink,
                      boxShadow: isToday ? '2px 2px 0 #ff2e2e' : 'none',
                    }}
                    title={`${d.date}（周${d.wk}）：活跃维度 ${sc}/4，综合 ${d.value} 分`}
                  >
                    <span
                      className="text-[9px] font-bold leading-none"
                      style={{
                        opacity: isToday ? 1 : 0.62,
                        color: isToday && sc <= 1 ? '#ff2e2e' : 'inherit',
                      }}
                    >
                      {isToday ? '今' : isMonthStart ? `${d.monthNum}月` : d.wk}
                    </span>
                    <span className="font-mono-index mt-1 text-[14px] font-black leading-none">
                      {Number(d.dayNum)}
                    </span>
                    <span className="mt-1.5 flex items-center gap-[2px]" aria-hidden="true">
                      {[0, 1, 2, 3].map((dot) => (
                        <span
                          key={dot}
                          className="h-[3px] w-[3px]"
                          style={{ background: dot < sc ? dotOn : dotOff }}
                        />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
              点击任意日期可看当日明细；综合分由任务（40）+ 饮水（30）+ 运动（15）+ 复盘（15）合成。
            </div>
          </div>
        </div>

        {/* 2×2 硬边环比 KPI 方卡 */}
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          {kpiCards.map((k) => {
            const badgeStyle =
              k.delta.tone === 'up'
                ? { background: '#ffe600', color: '#0a0a0a' }
                : k.delta.tone === 'down'
                  ? { background: '#ff2e2e', color: '#ffffff' }
                  : { background: 'var(--surface-2)', color: 'var(--muted)' };

            return (
              <div
                key={k.tag}
                className="nb-box relative flex flex-col justify-between overflow-hidden p-3.5 pb-4"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11.5px] font-black" style={{ color: 'var(--muted)' }}>
                    {k.tag}
                  </span>
                  <span
                    className="font-mono-index border border-[var(--border-ink)] px-1.5 py-0.5 text-[9.5px] font-black"
                    style={badgeStyle}
                  >
                    {k.delta.text}
                  </span>
                </div>
                <div className="font-mono-index mt-2.5 text-[26px] font-black leading-none">
                  {k.value}
                </div>
                <div className="mt-1.5 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                  {k.sub}
                </div>
                <div
                  className="absolute inset-x-0 bottom-0 h-[4px]"
                  style={{ background: 'var(--track)' }}
                >
                  <div
                    className="h-full transition-all duration-700"
                    style={{
                      width: `${Math.max(0, Math.min(100, k.progress))}%`,
                      background: k.barColor,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 2. 主题切换 + 个人日常目标（无预算） */}
        <div className="space-y-5 lg:col-span-6">
          <section className="nb-box space-y-3.5 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[19px] font-black">主题外观</h2>
              <span className="nb-tag bg-[#0a0a0a] text-[#ffe600]">
                {themePref === 'system'
                  ? '跟随系统'
                  : resolvedTheme === 'paper'
                    ? '纯白'
                    : resolvedTheme === 'matcha'
                      ? '米白'
                      : '暗夜'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'paper', label: '纯白', Icon: Sun },
                  { id: 'matcha', label: '米白', Icon: Grid3X3 },
                  { id: 'dark', label: '暗夜', Icon: Moon },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = resolvedTheme === id && themePref !== 'system';
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectTheme(id)}
                    className={`nb-btn flex-col py-2.5 ${active ? '!bg-[#ffe600] !text-[#0a0a0a]' : ''}`}
                    style={
                      active
                        ? {
                            background: '#ffe600',
                            color: '#0a0a0a',
                            boxShadow: resolvedTheme === 'dark' ? '4px 4px 0 #ff2e2e' : undefined,
                          }
                        : { background: 'var(--surface)', color: 'var(--text)' }
                    }
                  >
                    <Icon size={15} strokeWidth={2.6} />
                    <span className="text-[13px] font-black">{label}</span>
                  </button>
                );
              })}
            </div>

            <div
              className="flex items-center justify-between gap-3 border-2 px-3 py-2.5"
              style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
            >
              <div className="flex items-center gap-2.5">
                <MonitorSmartphone size={16} />
                <div>
                  <div className="text-[12.5px] font-black">跟随系统深浅色</div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                    自动适配手机浅色 / 暗夜模式
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={themePref === 'system'}
                onClick={() => handleSelectTheme(themePref === 'system' ? resolvedTheme : 'system')}
                className="relative h-7 w-12 shrink-0 cursor-pointer border-2 border-[var(--border-ink)] transition-colors"
                style={{ background: themePref === 'system' ? '#1a56ff' : 'var(--surface)' }}
              >
                <span
                  className="absolute top-0.5 block h-5 w-5 border border-black bg-[#ffe600] transition-transform duration-200"
                  style={{
                    transform: themePref === 'system' ? 'translateX(22px)' : 'translateX(2px)',
                  }}
                />
              </button>
            </div>

            {themePref === 'system' && (
              <div
                className="flex items-center justify-between border-2 px-3 py-2 text-[12px]"
                style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
              >
                <span className="font-bold">系统浅色默认皮肤：</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectLightSkin('paper')}
                    className="cursor-pointer border-2 border-[var(--border-ink)] px-2.5 py-0.5 font-mono-index text-[11px] font-black"
                    style={{
                      background: lightSkin === 'paper' ? '#ffe600' : 'var(--surface)',
                      color: lightSkin === 'paper' ? '#0a0a0a' : 'var(--text)',
                    }}
                  >
                    纯白
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectLightSkin('matcha')}
                    className="cursor-pointer border-2 border-[var(--border-ink)] px-2.5 py-0.5 font-mono-index text-[11px] font-black"
                    style={{
                      background: lightSkin === 'matcha' ? '#ffe600' : 'var(--surface)',
                      color: lightSkin === 'matcha' ? '#0a0a0a' : 'var(--text)',
                    }}
                  >
                    米白
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="nb-box space-y-3.5 p-4 sm:p-5">
            <h2 className="font-display text-[19px] font-black">个人日常目标</h2>
            <form onSubmit={handleSaveTargets} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11.5px] font-black">称呼昵称</label>
                <input
                  type="text"
                  value={targetsForm.nickname}
                  onChange={(e) => setTargetsForm({ ...targetsForm, nickname: e.target.value })}
                  className="nb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-black">每日饮水 (ml)</label>
                <input
                  type="number"
                  value={targetsForm.waterGoalMl}
                  onChange={(e) => setTargetsForm({ ...targetsForm, waterGoalMl: Number(e.target.value) })}
                  className="nb-input font-mono-index"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-black">每日热量 (kcal)</label>
                <input
                  type="number"
                  value={targetsForm.calorieGoalKcal}
                  onChange={(e) =>
                    setTargetsForm({ ...targetsForm, calorieGoalKcal: Number(e.target.value) })
                  }
                  className="nb-input font-mono-index"
                />
              </div>
              <button
                type="submit"
                className="nb-btn bg-[#ffe600] py-2.5 font-mono-index text-[13px] text-black sm:col-span-2"
              >
                保存日常目标
              </button>
            </form>
          </section>
        </div>

        {/* 3. AI 接口配置 + 荧光黄本地数据主权区 */}
        <div className="space-y-5 lg:col-span-6">
          <section className="nb-box space-y-3.5 p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[19px] font-black">AI 助手接口（可选）</h2>
              <span className="nb-tag bg-[#1a56ff] text-white">仅存本机</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(AI_PROVIDER_PRESETS) as AiConfig['provider'][]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleProviderChange(p)}
                  className="cursor-pointer border-2 px-2.5 py-1 font-mono-index text-[11.5px] font-black transition-all"
                  style={{
                    borderColor: 'var(--border-ink)',
                    background: aiForm.provider === p ? '#0a0a0a' : 'var(--surface-2)',
                    color: aiForm.provider === p ? '#ffe600' : 'var(--text)',
                  }}
                >
                  {AI_PROVIDER_PRESETS[p].label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveAi} className="space-y-2.5">
              <input
                type="url"
                value={aiForm.baseUrl}
                onChange={(e) => setAiForm({ ...aiForm, baseUrl: e.target.value })}
                placeholder="Base URL（例如 https://api.deepseek.com/v1）"
                className="nb-input font-mono-index !text-[12.5px]"
              />
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={aiForm.apiKey}
                  onChange={(e) => setAiForm({ ...aiForm, apiKey: e.target.value })}
                  placeholder="API Key（留空即使用本机离线智能规则）"
                  className="nb-input font-mono-index !pr-10 !text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                  style={{ color: 'var(--muted)' }}
                  aria-label="切换密钥可见性"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <input
                type="text"
                value={aiForm.model}
                onChange={(e) => setAiForm({ ...aiForm, model: e.target.value })}
                placeholder="模型名（如 deepseek-chat / qwen-plus）"
                className="nb-input font-mono-index !text-[12.5px]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleTestAi}
                  disabled={testingAi}
                  className="nb-btn flex-1 py-2 font-mono-index text-[12px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  {testingAi ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  测试连接
                </button>
                <button
                  type="submit"
                  className="nb-btn flex-1 bg-[#1a56ff] py-2 font-mono-index text-[12px] text-white"
                >
                  保存 AI 设置
                </button>
              </div>
            </form>
          </section>

          {/* 方案 A 招牌全幅荧光柠檬黄「本地数据主权」区 */}
          <section className="nb-box space-y-3.5 !bg-[#ffe600] p-4 text-black sm:p-5">
            <h2 className="font-display text-[19px] font-black text-black">
              本地数据备份与通知测试
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={handleExportJson} className="nb-btn bg-white py-2.5 font-mono-index text-[12px] text-black">
                <Download size={14} />
                导出 JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="nb-btn bg-white py-2.5 font-mono-index text-[12px] text-black"
              >
                <Upload size={14} />
                恢复 JSON
              </button>
              <button type="button" onClick={handleExportCsv} className="nb-btn bg-white py-2.5 font-mono-index text-[12px] text-black">
                <FileSpreadsheet size={14} />
                导出 CSV
              </button>
              <button type="button" onClick={handleTestNotification} className="nb-btn bg-white py-2.5 font-mono-index text-[12px] text-black">
                <Bell size={14} />
                通知测试
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />

            <div className="pt-1">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="nb-btn w-full bg-white py-2 font-mono-index text-[12px] text-[#ff2e2e]"
                >
                  <Trash2 size={14} />
                  {isLoggedIn ? '清空当前账号全部数据' : '清空游客沙盒全部数据'}
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 border-[2.5px] border-black bg-white px-3 py-2">
                  <span className="text-[12px] font-black text-[#ff2e2e]">
                    {isLoggedIn
                      ? '仅清空当前账号数据（不影响其他账号）？'
                      : '仅清空游客体验记录（不影响正式账号）？'}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="cursor-pointer border-2 border-black bg-[#f4f4f0] px-2.5 py-1 font-mono-index text-[11px] font-black text-black"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="cursor-pointer border-2 border-black bg-[#ff2e2e] px-3 py-1 font-mono-index text-[11px] font-black text-white"
                    >
                      清空
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
