import React, { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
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
import { LumenSkinSlider } from '../components/LumenSkinSlider';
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

/** 我的：42 线三色波浪趋势图 + Nixtio 2×2 环比微卡 + Lumen 皮肤滑块 + 个人目标 + AI 接口 + 本地数据主权 */
export const MePage: React.FC = () => {
  const today = toDateKey();
  const last14 = recentDateKeys(14);
  const prev7Set = new Set(last14.slice(0, 7));
  const curr7Set = new Set(last14.slice(7));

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
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  // 计算近 14 天每日综合自律得分（0 ~ 100：任务 40 + 饮水 30 + 运动 15 + 复盘 15）
  const dailyScores = last14.map((dk) => {
    const dayTasks = tasks14.filter((t) => t.date === dk);
    const taskScore =
      dayTasks.length > 0 ? (dayTasks.filter((t) => t.done).length / dayTasks.length) * 40 : 0;
    const dayWater = water14.filter((w) => w.date === dk).reduce((s, w) => s + w.amount, 0);
    const waterScore = Math.min(1, dayWater / Math.max(1, activeTargets.waterGoalMl)) * 30;
    const workoutScore = workouts14.some((w) => w.date === dk && w.done) ? 15 : 0;
    const reviewScore = reviews14.some((r) => r.date === dk) ? 15 : 0;
    return {
      date: dk,
      label: formatShortDay(dk).md,
      value: Math.round(taskScore + waterScore + workoutScore + reviewScore),
    };
  });

  const curr7Scores = dailyScores.slice(7);
  const prev7Scores = dailyScores.slice(0, 7);
  const curr7AvgScore = Math.round(curr7Scores.reduce((s, d) => s + d.value, 0) / 7);
  const prev7AvgScore = Math.round(prev7Scores.reduce((s, d) => s + d.value, 0) / 7);
  const waveDelta = formatDelta(
    curr7AvgScore,
    prev7AvgScore,
    ' 分',
    curr7AvgScore > 0,
    prev7AvgScore > 0,
  );

  // 2×2 环比微卡统计（近 7 天 vs 前 7 天）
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
      tag: '7D TASKS',
      value: curr7Tasks.length > 0 ? `${currTaskRate}%` : '—',
      sub: `完成 ${curr7Tasks.filter((t) => t.done).length}/${curr7Tasks.length} 项`,
      delta: taskDelta,
      progress: currTaskRate,
      barGradient: 'linear-gradient(90deg, var(--accent) 0%, #e4a35d 100%)',
    },
    {
      tag: '7D REVIEWS',
      value: `${curr7Reviews.length} 天`,
      sub: `共 ${totalNotes} 条灵光笔记`,
      delta: reviewDelta,
      progress: Math.round((curr7Reviews.length / 7) * 100),
      barGradient: 'linear-gradient(90deg, var(--secondary) 0%, #8ac778 100%)',
    },
    {
      tag: 'AVG SLEEP',
      value: curr7Reviews.length > 0 ? `${currSleepNum.toFixed(1)} h` : '—',
      sub: '建议 7.5 ~ 8.5 h',
      delta: sleepDelta,
      progress: Math.min(100, Math.round((currSleepNum / 8) * 100)),
      barGradient: 'linear-gradient(90deg, #5b7aa8 0%, #8ea8cc 100%)',
    },
    {
      tag: 'AVG ENERGY',
      value: curr7Reviews.length > 0 ? `${currEnergyNum.toFixed(1)} / 5` : '—',
      sub: '近 7 日状态均值',
      delta: energyDelta,
      progress: Math.round((currEnergyNum / 5) * 100),
      barGradient: 'linear-gradient(90deg, var(--warn) 0%, #6db364 100%)',
    },
  ];

  const handleSelectTheme = (pref: ThemePreference) => {
    setThemePref(pref);
    if (pref === 'paper' || pref === 'matcha') setLightSkin(pref);
    const nextResolved = applyTheme(pref, pref === 'paper' || pref === 'matcha' ? pref : lightSkin);
    setResolvedTheme(nextResolved);
    const labelMap: Record<ThemePreference, string> = {
      paper: '暖纸手账',
      matcha: '奶油抹茶',
      dark: '深焙暗夜',
      system: '跟随系统',
    };
    showToast(`皮肤已切至「${labelMap[pref]}」`);
  };

  const handleSelectLightSkin = (ls: LightSkin) => {
    setLightSkin(ls);
    const nextResolved = applyTheme('system', ls);
    setResolvedTheme(nextResolved);
    showToast(`系统浅色时默认使用「${ls === 'paper' ? '暖纸手账' : '奶油抹茶'}」`);
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    await setKv('targets', {
      nickname: targetsForm.nickname.trim() || DEFAULT_TARGETS.nickname,
      waterGoalMl: Math.max(500, Number(targetsForm.waterGoalMl) || 1800),
      calorieGoalKcal: Math.max(800, Number(targetsForm.calorieGoalKcal) || 1800),
      monthlyBudget: Math.max(100, Number(targetsForm.monthlyBudget) || 3000),
    });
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
    triggerDownload(`nexus-life-os-backup-${today}.json`, json, 'application/json;charset=utf-8');
    showToast('JSON 全量备份已导出');
  };

  const handleExportCsv = async () => {
    const csv = await exportSummaryCsv();
    triggerDownload(`nexus-life-os-summary-${today}.csv`, csv, 'text/csv;charset=utf-8');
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
        title: 'NEXUS 提醒已就绪',
        body: '采用单色透明底角标 badge-96.png，点击将直达今日计划页。',
        route: './#/plan',
      });
      showToast('测试通知已发送');
    } else {
      new Notification('NEXUS 提醒已就绪', {
        body: '本地测试通知正常触发。',
        icon: './icons/icon-192.png',
      });
      showToast('本地通知已发送');
    }
  };

  const handleClearAll = async () => {
    await clearAllData();
    setConfirmClear(false);
    showToast('已清空本机全部业务数据', 'info');
  };

  return (
    <div className="fade-up space-y-5">
      <div>
        <div className="th-label">INSIGHTS · PREFERENCES · PRIVACY</div>
        <h1 className="font-serif-editorial mt-1 text-[26px] font-semibold" style={{ color: 'var(--text)' }}>
          统计与个人设置
        </h1>
      </div>

      {/* 1. 近 14 天成长统计：Nixtio 2×2 环比微卡 + 42 线三色波浪趋势图 + 热力图 */}
      <section className="space-y-4">
        {/* 2×2 环比微卡（大号衬线数字 + 环比微章 + 底部 3px 渐变细进度条） */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {kpiCards.map((k) => {
            const badgeStyle =
              k.delta.tone === 'up'
                ? { background: 'var(--secondary-soft)', color: 'var(--ok)' }
                : k.delta.tone === 'down'
                  ? { background: 'rgba(188, 70, 59, 0.14)', color: 'var(--danger)' }
                  : { background: 'var(--surface-3)', color: 'var(--muted)' };

            return (
              <div
                key={k.tag}
                className="card relative flex flex-col justify-between overflow-hidden p-4 pb-5"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="th-label !text-[9.5px]">{k.tag}</span>
                  <span
                    className="font-mono-index rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={badgeStyle}
                  >
                    {k.delta.text}
                  </span>
                </div>
                <div className="font-serif-editorial tabular-nums mt-2 text-[26px] font-semibold leading-none" style={{ color: 'var(--text)' }}>
                  {k.value}
                </div>
                <div className="mt-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>
                  {k.sub}
                </div>
                {/* 底部 3px 细进度条 */}
                <div
                  className="absolute inset-x-0 bottom-0 h-[3px]"
                  style={{ background: 'var(--track)' }}
                >
                  <div
                    className="h-full rounded-r-full transition-all duration-700"
                    style={{
                      width: `${Math.max(0, Math.min(100, k.progress))}%`,
                      background: k.barGradient,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* 42 线三色梯度波浪趋势图 + 14 天热力矩阵 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <FineBarWaveChart
              points={dailyScores.map((d) => ({ label: d.label, value: d.value }))}
              headlineTag="14-DAY DISCIPLINE WAVE"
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

          <div className="card flex flex-col justify-between p-5 lg:col-span-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="th-label">14-DAY HEATMAP</span>
              <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                任务 · 喝水 · 运动 · 复盘
              </span>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {last14.map((dk) => {
                const score =
                  (tasks14.some((t) => t.date === dk && t.done) ? 1 : 0) +
                  (water14.some((w) => w.date === dk) ? 1 : 0) +
                  (workouts14.some((w) => w.date === dk && w.done) ? 1 : 0) +
                  (reviews14.some((r) => r.date === dk) ? 1 : 0);
                const opacity = score === 0 ? 0.14 : score === 1 ? 0.36 : score === 2 ? 0.58 : score === 3 ? 0.8 : 1;
                const { md } = formatShortDay(dk);
                return (
                  <div
                    key={dk}
                    className="font-mono-index flex items-center justify-center rounded-[10px] py-2.5 text-[11px] font-semibold"
                    style={{
                      background:
                        score === 0
                          ? 'var(--track)'
                          : `color-mix(in srgb, var(--secondary) ${Math.round(opacity * 100)}%, var(--surface))`,
                      color: score >= 3 ? '#fff' : 'var(--text)',
                    }}
                    title={`${dk}：活跃维度 ${score}/4`}
                  >
                    {md}
                  </div>
                );
              })}
            </div>
            <div className="mt-3 text-[11px]" style={{ color: 'var(--muted)' }}>
              综合分由任务完成（40）+ 饮水达标（30）+ 运动（15）+ 复盘（15）实时合成。
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 2. 三套皮肤 + 个人目标 */}
        <div className="space-y-5 lg:col-span-6">
          <section className="card space-y-3.5 p-5">
            <div className="flex items-end justify-between gap-2">
              <div>
                <div className="th-label">APPEARANCE · LUMEN</div>
                <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">三套皮肤与暗色模式</h2>
              </div>
              <span className="th-label !text-[9.5px]">
                {themePref === 'system' ? 'AUTO' : resolvedTheme.toUpperCase()}
              </span>
            </div>

            {/* Lumen 昼夜皮肤三段滑动胶囊 */}
            <LumenSkinSlider value={resolvedTheme} onChange={(next) => handleSelectTheme(next)} />

            {/* 跟随系统外观开关 */}
            <div className="card-subtle flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                <MonitorSmartphone size={16} style={{ color: 'var(--accent)' }} />
                <div>
                  <div className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                    跟随系统昼夜切换
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                    自动适配手机深色 / 浅色外观
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={themePref === 'system'}
                onClick={() => handleSelectTheme(themePref === 'system' ? resolvedTheme : 'system')}
                className="relative h-7 w-12 shrink-0 rounded-full transition-colors"
                style={{
                  background: themePref === 'system' ? 'var(--knob-bg)' : 'var(--track)',
                }}
              >
                <span
                  className="absolute top-1 block h-5 w-5 rounded-full shadow transition-transform duration-300"
                  style={{
                    background: themePref === 'system' ? 'var(--knob-ink)' : 'var(--surface)',
                    transform: themePref === 'system' ? 'translateX(24px)' : 'translateX(4px)',
                  }}
                />
              </button>
            </div>

            {themePref === 'system' && (
              <div className="card-subtle flex items-center justify-between px-3.5 py-2.5 text-[12px]">
                <span style={{ color: 'var(--ink-2)' }}>系统浅色默认皮肤：</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectLightSkin('paper')}
                    className={`pill-tab !px-3 !py-1 !text-[12px] ${lightSkin === 'paper' ? 'active' : ''}`}
                  >
                    暖纸
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectLightSkin('matcha')}
                    className={`pill-tab !px-3 !py-1 !text-[12px] ${lightSkin === 'matcha' ? 'active' : ''}`}
                  >
                    抹茶
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="card space-y-3.5 p-5">
            <div>
              <div className="th-label">DAILY TARGETS</div>
              <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">个人日常目标</h2>
            </div>
            <form onSubmit={handleSaveTargets} className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>称呼昵称</label>
                <input
                  type="text"
                  value={targetsForm.nickname}
                  onChange={(e) => setTargetsForm({ ...targetsForm, nickname: e.target.value })}
                  className="input-field !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>每日饮水 (ml)</label>
                <input
                  type="number"
                  value={targetsForm.waterGoalMl}
                  onChange={(e) => setTargetsForm({ ...targetsForm, waterGoalMl: Number(e.target.value) })}
                  className="input-field font-mono-index !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>每日热量 (kcal)</label>
                <input
                  type="number"
                  value={targetsForm.calorieGoalKcal}
                  onChange={(e) => setTargetsForm({ ...targetsForm, calorieGoalKcal: Number(e.target.value) })}
                  className="input-field font-mono-index !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>每月预算 (¥)</label>
                <input
                  type="number"
                  value={targetsForm.monthlyBudget}
                  onChange={(e) => setTargetsForm({ ...targetsForm, monthlyBudget: Number(e.target.value) })}
                  className="input-field font-mono-index !rounded-full"
                />
              </div>
              <button type="submit" className="btn-primary col-span-2">
                保存日常目标
              </button>
            </form>
          </section>
        </div>

        {/* 3. AI 接口与数据备份 */}
        <div className="space-y-5 lg:col-span-6">
          <section className="card space-y-3.5 p-5">
            <div className="flex items-end justify-between">
              <div>
                <div className="th-label">AI MODEL CONFIG</div>
                <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">AI 助手接口（可选）</h2>
              </div>
              <span className="th-label !text-[9.5px]">LOCAL ONLY</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(AI_PROVIDER_PRESETS) as AiConfig['provider'][]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleProviderChange(p)}
                  className="rounded-full border px-3 py-1 text-[12px] font-semibold transition-all"
                  style={{
                    background: aiForm.provider === p ? 'var(--knob-bg)' : 'var(--surface-2)',
                    color: aiForm.provider === p ? 'var(--knob-ink)' : 'var(--ink-2)',
                    borderColor: aiForm.provider === p ? 'transparent' : 'var(--line)',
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
                className="input-field font-mono-index !rounded-full !text-[12.5px]"
              />
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={aiForm.apiKey}
                  onChange={(e) => setAiForm({ ...aiForm, apiKey: e.target.value })}
                  placeholder="API Key（留空即使用本机离线智能规则）"
                  className="input-field font-mono-index !rounded-full !pr-10 !text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2"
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
                className="input-field font-mono-index !rounded-full !text-[12.5px]"
              />
              <div className="flex gap-2">
                <button type="button" onClick={handleTestAi} disabled={testingAi} className="btn-ghost flex-1">
                  {testingAi ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  测试连接
                </button>
                <button type="submit" className="btn-primary flex-1">
                  保存 AI 设置
                </button>
              </div>
            </form>
          </section>

          <section className="card space-y-3 p-5">
            <div>
              <div className="th-label">DATA SOVEREIGNTY</div>
              <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">本地备份与通知</h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={handleExportJson} className="btn-ghost !py-2.5">
                <Download size={14} />
                导出 JSON
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-ghost !py-2.5">
                <Upload size={14} />
                恢复 JSON
              </button>
              <button type="button" onClick={handleExportCsv} className="btn-ghost !py-2.5">
                <FileSpreadsheet size={14} />
                导出 CSV
              </button>
              <button type="button" onClick={handleTestNotification} className="btn-ghost !py-2.5">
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
                  className="btn-ghost w-full !text-[12.5px]"
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash2 size={14} />
                  清空本机全部数据
                </button>
              ) : (
                <div
                  className="flex items-center justify-between gap-2 rounded-full border px-4 py-2"
                  style={{ borderColor: 'var(--danger)' }}
                >
                  <span className="text-[12px] font-semibold" style={{ color: 'var(--danger)' }}>
                    确认清空所有记录？不可撤销
                  </span>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setConfirmClear(false)} className="btn-ghost !min-h-[28px] !px-2.5 !py-0.5 !text-[12px]">
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="rounded-full px-3 py-1 text-[12px] font-semibold text-white"
                      style={{ background: 'var(--danger)' }}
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
