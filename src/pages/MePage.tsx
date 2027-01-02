import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Sparkles,
  Download,
  Upload,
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
  ShieldCheck,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  BarChart3,
  Palette,
  Target,
  Cpu,
  Database,
  BellRing,
  LayoutGrid,
  Settings,
  ArrowUpCircle,
  Camera,
  Vibrate,
  Cloud,
  Copy,
  Check,
  ExternalLink,
  Unlink,
} from 'lucide-react';
import { AccountAvatar } from '../components/AccountAvatar';
import {
  clearCloudSyncConfig,
  DEFAULT_CLOUD_OWNER,
  DEFAULT_CLOUD_REPO,
  exportCloudPairingCode,
  getCloudSyncState,
  importCloudPairingCode,
  saveCloudSyncConfig,
  subscribeCloudSync,
  syncCurrentAccountWithCloud,
  testCloudConnection,
  type CloudSyncState,
  type SyncDirection,
} from '../lib/cloudSync';
import { DAY_MARKS_KV_KEY, getDayMarkPreset, normalizeDayMarks } from '../lib/dayMarks';
import {
  computeUnlimitedStreakDays,
  igniteTodayStreak,
  normalizeStreakIgnitions,
  STREAK_IGNITIONS_KV_KEY,
} from '../lib/streak';
import { processAvatarFile } from '../lib/avatar';
import {
  isHapticsEnabled,
  setHapticsEnabled,
  subscribeHaptics,
  triggerHaptic,
  type HapticStyle,
} from '../lib/haptics';
import {
  APP_WEB_VERSION,
  checkAppUpdate,
  getCurrentAppInfo,
  triggerUpdatePrompt,
} from '../lib/appUpdater';
import {
  DEFAULT_REVIEW_TIMES,
  formatNextReminderText,
  getReviewReminderConfig,
  requestPinHomeWidget,
  saveReviewReminderConfig,
  sendTestReviewReminder,
  type ReviewReminderConfig,
} from '../lib/widgetBridge';
import { openRestNotificationSettings } from '../lib/restTimer';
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
import {
  clearGuestSandbox,
  getAccountBadgeMeta,
  getAuthSession,
  openAuthModal,
  subscribeAuthSession,
  updateCurrentAccountProfile,
  updateCurrentSessionAvatar,
  type AuthSession,
} from '../lib/auth';
import { testAiConnection } from '../lib/ai';
import { formatShortDay, recentDateKeys, toDateKey } from '../lib/date';
import type { AiConfig, LightSkin, ResolvedTheme, ThemePreference, UserTargets } from '../types/models';
import { FineBarWaveChart } from '../components/FineBarWaveChart';
import { StreakFlameCard } from '../components/StreakFlameCard';
import { showToast } from '../lib/toast';

type DrawerKey = 'none' | 'cloud' | 'widget' | 'reviewNudge' | 'analytics' | 'theme' | 'targets' | 'ai' | 'data';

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
 * 我的页（极简瘦身版）：
 * - 首屏只留 3 个干净核心块：极简账号栏 + 黑底火焰连击卡 + 近 14 日热力图
 * - 详细数据曲线、外观主题、日常目标、AI 配置、备份清理全部默认隐藏收纳进单行折叠抽屉
 */
export const MePage: React.FC = () => {
  const today = toDateKey();
  const last14 = recentDateKeys(14);
  const last7 = last14.slice(7);
  const prev7Set = new Set(last14.slice(0, 7));
  const curr7Set = new Set(last7);

  // 当前展开的折叠设置项（默认全部隐藏）
  const [openDrawer, setOpenDrawer] = useState<DrawerKey>('none');
  const toggleDrawer = (key: Exclude<DrawerKey, 'none'>) => {
    setOpenDrawer((curr) => (curr === key ? 'none' : key));
    if (key !== 'data') setConfirmClear(false);
  };

  const [themePref, setThemePref] = useState<ThemePreference>(() => getSavedThemePreference());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(getSavedThemePreference()),
  );
  const [lightSkin, setLightSkin] = useState<LightSkin>(() => getSavedLightSkin());
  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isHapticsEnabled());

  useEffect(() => subscribeHaptics((on) => setHapticsOn(on)), []);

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
  const dayMarksRow = useLiveQuery(() => db.kv.get(DAY_MARKS_KV_KEY), []);
  const dayMarks = useMemo(() => normalizeDayMarks(dayMarksRow?.value), [dayMarksRow]);
  const ignitionsRow = useLiveQuery(() => db.kv.get(STREAK_IGNITIONS_KV_KEY), []);
  const ignitionsMap = useMemo(() => normalizeStreakIgnitions(ignitionsRow?.value), [ignitionsRow]);

  const [targetsForm, setTargetsForm] = useState<UserTargets>(DEFAULT_TARGETS);
  const [aiForm, setAiForm] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [showKey, setShowKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession>(() => getAuthSession());
  const [reviewCfg, setReviewCfg] = useState<ReviewReminderConfig>({
    enabled: true,
    times: [...DEFAULT_REVIEW_TIMES],
    nextAlarmAt: 0,
    notificationsEnabled: false,
    isNative: false,
  });
  const [reviewTimeDrafts, setReviewTimeDrafts] = useState<string[]>([...DEFAULT_REVIEW_TIMES]);
  const [savingReviewCfg, setSavingReviewCfg] = useState(false);
  const [appVersionLabel, setAppVersionLabel] = useState(APP_WEB_VERSION);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [cloudState, setCloudState] = useState<CloudSyncState>(() => getCloudSyncState());
  const [cloudTokenDraft, setCloudTokenDraft] = useState('');
  const [cloudOwnerDraft, setCloudOwnerDraft] = useState(() => getCloudSyncState().config.owner);
  const [cloudRepoDraft, setCloudRepoDraft] = useState(() => getCloudSyncState().config.repo);
  const [showCloudAdvanced, setShowCloudAdvanced] = useState(false);
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const [copiedPairCode, setCopiedPairCode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeAuthSession((next) => setAuthSession(next)), []);
  useEffect(
    () =>
      subscribeCloudSync((st) => {
        setCloudState(st);
        setCloudOwnerDraft(st.config.owner);
        setCloudRepoDraft(st.config.repo);
      }),
    [],
  );
  useEffect(() => {
    getCurrentAppInfo()
      .then((info) => setAppVersionLabel(info.versionName))
      .catch(() => undefined);
    getReviewReminderConfig()
      .then((cfg) => {
        setReviewCfg(cfg);
        const padded = [...cfg.times];
        while (padded.length < 3) padded.push(DEFAULT_REVIEW_TIMES[padded.length] ?? '22:30');
        setReviewTimeDrafts(padded.slice(0, 3));
      })
      .catch(() => undefined);
  }, []);
  const isLoggedIn = authSession.mode === 'user' && authSession.user !== null;
  const accountBadge = getAccountBadgeMeta(authSession.user);

  useEffect(() => {
    if (targetsRow?.value) setTargetsForm(targetsRow.value as UserTargets);
  }, [targetsRow]);

  useEffect(() => {
    if (aiRow?.value) setAiForm(aiRow.value as AiConfig);
  }, [aiRow]);

  const activeTargets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  const allTasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const allWater = useLiveQuery(() => db.waterLogs.toArray(), []) ?? [];
  const allWorkouts = useLiveQuery(() => db.workouts.toArray(), []) ?? [];
  const allReviews = useLiveQuery(() => db.reviews.toArray(), []) ?? [];
  const totalNotes = useLiveQuery(() => db.notes.count(), []) ?? 0;

  const tasks14 = useMemo(
    () => allTasks.filter((t) => t.date >= last14[0] && t.date <= today),
    [allTasks, last14, today],
  );
  const water14 = useMemo(
    () => allWater.filter((w) => w.date >= last14[0] && w.date <= today),
    [allWater, last14, today],
  );
  const workouts14 = useMemo(
    () => allWorkouts.filter((w) => w.date >= last14[0] && w.date <= today),
    [allWorkouts, last14, today],
  );
  const reviews14 = useMemo(
    () => allReviews.filter((r) => r.date >= last14[0] && r.date <= today),
    [allReviews, last14, today],
  );

  // 近 14 天每日综合自律分（任务 40 + 饮水 30 + 运动 15 + 复盘 15；当日点火打气亦计为活跃）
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
        const ignited = Boolean(ignitionsMap[dk]);
        const coreActiveCount =
          (dayTasks.some((t) => t.done) ? 1 : 0) +
          (dayWater > 0 ? 1 : 0) +
          (workoutScore > 0 ? 1 : 0) +
          (reviewScore > 0 ? 1 : 0);
        const activeCount = coreActiveCount > 0 ? coreActiveCount : ignited ? 1 : 0;
        const shortDay = formatShortDay(dk);
        const [, mmStr, ddStr] = dk.split('-');
        return {
          date: dk,
          label: dk.slice(5).replace('-', '/'),
          wk: shortDay.wk,
          monthNum: Number(mmStr),
          dayNum: ddStr,
          value: Math.round(taskScore + waterScore + workoutScore + reviewScore),
          activeCount,
          isActive: coreActiveCount > 0 || ignited,
        };
      }),
    [last14, tasks14, water14, workouts14, reviews14, activeTargets.waterGoalMl, ignitionsMap],
  );

  // 无 14 天上限的真实连续自律连击（包含任意打卡与点火签到）
  const activeDateSet = useMemo(() => {
    const set = new Set<string>(Object.keys(ignitionsMap));
    for (const t of allTasks) if (t.done) set.add(t.date);
    for (const w of allWater) if (w.amount > 0) set.add(w.date);
    for (const wk of allWorkouts) if (wk.done) set.add(wk.date);
    for (const r of allReviews) set.add(r.date);
    return set;
  }, [ignitionsMap, allTasks, allWater, allWorkouts, allReviews]);

  const streakDays = useMemo(
    () => computeUnlimitedStreakDays(activeDateSet, today),
    [activeDateSet, today],
  );

  const todayActive = activeDateSet.has(today);
  const todayIgniteClicks = ignitionsMap[today]?.clicks ?? 0;

  const recent7Active = useMemo(
    () => dailyScores.slice(-7).map((d) => d.isActive),
    [dailyScores],
  );
  const recent7Labels = useMemo(
    () => dailyScores.slice(-7).map((d, idx) => (idx === 6 ? '今' : d.wk)),
    [dailyScores],
  );

  const handleIgniteStreak = async () => {
    const hadTodayBefore = activeDateSet.has(today);
    const res = await igniteTodayStreak(today);
    const nextSet = new Set(activeDateSet);
    nextSet.add(today);
    const nextStreak = computeUnlimitedStreakDays(nextSet, today);

    if (!hadTodayBefore) {
      showToast(
        nextStreak >= 2
          ? `🔥 今日点火成功！连续自律晋级第 ${nextStreak} 天`
          : '🔥 今日火种已点燃（连续第 1 天），明天继续打卡即达第 2 天！',
      );
    } else if (res.isFirstToday) {
      showToast(`🔥 今日点火成功！连续自律第 ${nextStreak} 天`);
    } else {
      showToast(`🔥 火力 +1（今日已加柴 ${res.clicks} 次 · 连续第 ${nextStreak} 天）`);
    }
  };

  const curr7Scores = dailyScores.slice(7);
  const prev7Scores = dailyScores.slice(0, 7);
  const curr7AvgScore = Math.round(curr7Scores.reduce((s, d) => s + d.value, 0) / 7);
  const prev7AvgScore = Math.round(prev7Scores.reduce((s, d) => s + d.value, 0) / 7);
  const waveDelta = formatDelta(
    curr7AvgScore,
    prev7AvgScore,
    '分',
    curr7Scores.some((d) => d.activeCount > 0),
    prev7Scores.some((d) => d.activeCount > 0),
  );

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
    '天',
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
    '分',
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
      paper: '纯白',
      matcha: '米白',
      dark: '暗夜',
      system: '跟随系统',
    };
    showToast(`主题已切至「${labelMap[pref]}」`);
  };

  const handleSelectLightSkin = (ls: LightSkin) => {
    setLightSkin(ls);
    const nextResolved = applyTheme('system', ls);
    setResolvedTheme(nextResolved);
    showToast(`系统浅色默认使用「${ls === 'paper' ? '纯白' : '米白'}」`);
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
    showToast('日常目标已保存 ✓');
    setOpenDrawer('none');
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
    showToast('AI 接口设置已保存 ✓');
    setOpenDrawer('none');
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      await setKv('aiConfig', aiForm);
      const reply = await testAiConnection(aiForm);
      showToast(`连接成功：${reply.slice(0, 28)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接失败', 'err');
    } finally {
      setTestingAi(false);
    }
  };

  const handleExportJson = async () => {
    const json = await exportFullBackupJson();
    triggerDownload(`roseonly-backup-${today}.json`, json, 'application/json;charset=utf-8');
    showToast('已导出 JSON 完整备份');
  };

  const handleExportCsv = async () => {
    const csv = await exportSummaryCsv();
    triggerDownload(`roseonly-summary-${today}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('已导出 CSV 表格');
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

  const handleClearAll = async () => {
    if (isLoggedIn) {
      await clearAllData();
      setConfirmClear(false);
      showToast('已清空当前账号数据', 'info');
    } else {
      await clearGuestSandbox();
      setConfirmClear(false);
      showToast('已清空游客沙盒数据', 'info');
    }
  };

  const handlePinWidget = async (size: '4x2' | '2x2') => {
    const res = await requestPinHomeWidget(size);
    if (res === 'pinned') {
      showToast(`已发起添加 ${size} 桌面小组件，请在系统弹窗确认 ✓`);
    } else if (res === 'manual') {
      showToast(`请回到手机桌面长按空白处 → 添加小组件 → 搜索 Roseonly💐 (${size})`, 'info');
    } else {
      showToast('桌面小组件仅支持安卓 APK 版，请安装最新版 Roseonly💐 安装包', 'info');
    }
  };

  const handleToggleReviewNudge = async () => {
    setSavingReviewCfg(true);
    try {
      const nextEnabled = !reviewCfg.enabled;
      const saved = await saveReviewReminderConfig(nextEnabled, reviewTimeDrafts);
      setReviewCfg(saved);
      showToast(
        nextEnabled
          ? `每日未复盘多次提醒已开启（${saved.times.join(' / ')}）✓`
          : '已关闭每日未复盘提醒',
        'info',
      );
    } finally {
      setSavingReviewCfg(false);
    }
  };

  const handleSaveReviewTimes = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReviewCfg(true);
    try {
      const saved = await saveReviewReminderConfig(reviewCfg.enabled, reviewTimeDrafts);
      setReviewCfg(saved);
      const padded = [...saved.times];
      while (padded.length < 3) padded.push(DEFAULT_REVIEW_TIMES[padded.length] ?? '22:30');
      setReviewTimeDrafts(padded.slice(0, 3));
      showToast(
        saved.isNative
          ? `已重排每日未复盘提醒：${saved.times.join(' · ')}（写完复盘自动停推）`
          : `已保存提醒时刻：${saved.times.join(' · ')}`,
      );
    } finally {
      setSavingReviewCfg(false);
    }
  };

  const handleQuickAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await processAvatarFile(file);
      await updateCurrentSessionAvatar(dataUrl);
      showToast('头像已更新 ✓');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '头像上传失败', 'err');
    }
  };

  const handleCheckUpdateNow = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const res = await checkAppUpdate();
      if (!res.ok) {
        showToast(`检查更新失败：${res.error || '请检查网络连接'}`, 'err');
        return;
      }
      if (res.hasUpdate) {
        triggerUpdatePrompt(res);
      } else {
        showToast(`当前已是最新版本 v${res.localVersionName} ✓`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleBindCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cloudConnecting) return;
    const raw = cloudTokenDraft.trim();
    if (!raw) {
      showToast('请先粘贴 GitHub Token 或配对口令', 'err');
      return;
    }
    setCloudConnecting(true);
    try {
      let cfg;
      if (raw.startsWith('roseonly-cloud://')) {
        cfg = importCloudPairingCode(raw);
      } else {
        cfg = saveCloudSyncConfig({
          owner: cloudOwnerDraft || DEFAULT_CLOUD_OWNER,
          repo: cloudRepoDraft || DEFAULT_CLOUD_REPO,
          token: raw,
        }).config;
      }
      const check = await testCloudConnection(cfg);
      setCloudTokenDraft('');
      triggerHaptic('check');
      showToast(`已连接私有库 ${check.repoFullName} ✓ 正在首次双向同步...`);
      const syncRes = await syncCurrentAccountWithCloud('bidirectional');
      triggerHaptic('celebrate');
      showToast(
        `☁️ 私人云已打通！已同步 ${syncRes.accountsCount} 个账号 · ${syncRes.recordsCount} 条记录`,
      );
    } catch (err) {
      triggerHaptic('warn');
      showToast(err instanceof Error ? err.message : '连接私人云失败', 'err');
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleRunCloudSync = async (dir: SyncDirection) => {
    if (cloudState.syncing) return;
    try {
      const res = await syncCurrentAccountWithCloud(dir);
      triggerHaptic('celebrate');
      const prefix =
        dir === 'push' ? '已上传覆盖云端' : dir === 'pull' ? '已从云端拉取恢复' : '双向无损同步完成';
      showToast(`☁️ ${prefix}（${res.accountsCount} 账号 · ${res.recordsCount} 条记录）`);
    } catch (err) {
      triggerHaptic('warn');
      showToast(err instanceof Error ? err.message : '云同步失败', 'err');
    }
  };

  const handleCopyPairingCode = async () => {
    try {
      const code = exportCloudPairingCode();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedPairCode(true);
      triggerHaptic('check');
      showToast('已复制设备配对口令 ✓ 发给微信文件传输助手，电脑粘贴即连！');
      window.setTimeout(() => setCopiedPairCode(false), 2500);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '复制失败', 'err');
    }
  };

  const handleTestReviewNudge = async () => {
    const res = await sendTestReviewReminder();
    if (res.ok && res.notificationsEnabled) {
      showToast('已发出测试催促消息，请查看手机通知栏 ✓');
    } else if (reviewCfg.isNative && !res.notificationsEnabled) {
      showToast('请先开启通知权限，否则系统会拦截提醒弹窗', 'err');
      await openRestNotificationSettings();
    } else {
      showToast('请在手机设置中允许 Roseonly💐 发送通知', 'err');
    }
  };

  const themeSummary =
    themePref === 'system'
      ? '跟随系统'
      : resolvedTheme === 'paper'
        ? '纯白'
        : resolvedTheme === 'matcha'
          ? '米白'
          : '暗夜';

  const aiSummary = aiForm.apiKey.trim()
    ? AI_PROVIDER_PRESETS[aiForm.provider].label
    : '离线规则';

  return (
    <div className="fade-up space-y-4">
      {/* 1. 极简账号身份栏（合并页面抬头与登录入口，点头像可直接从相册上传更换） */}
      <section className="nb-box flex items-center justify-between gap-3 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => avatarInputRef.current?.click()}
            aria-label="点击上传或更换头像"
            title="点击从相册上传头像"
            className="group relative shrink-0 cursor-pointer transition-transform active:scale-95"
          >
            <AccountAvatar
              account={authSession.user}
              avatarUrl={authSession.activeAvatarUrl}
              fallbackBg={isLoggedIn ? accountBadge.bg : '#0a0a0a'}
              fallbackInk={isLoggedIn ? accountBadge.ink : '#ffe600'}
              sizePx={46}
              borderClassName="border-[2.5px] border-black"
              style={{ boxShadow: '2.5px 2.5px 0 var(--border-ink)' }}
            />
            <span className="absolute -bottom-1 -right-1 flex h-[19px] w-[19px] items-center justify-center border-[1.5px] border-black bg-[#ffe600] text-black">
              <Camera size={10} strokeWidth={2.8} />
            </span>
          </button>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            onChange={handleQuickAvatarUpload}
            className="hidden"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[17px] font-black leading-tight">
                {isLoggedIn && authSession.user ? authSession.user.nickname : '游客模式'}
              </span>
              {isLoggedIn && (
                <span className="inline-flex shrink-0 items-center gap-0.5 border border-black bg-[#00b35c] px-1.5 py-0.5 text-[9.5px] font-black text-white">
                  <ShieldCheck size={10} strokeWidth={3} />
                  独立空间
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] font-bold" style={{ color: 'var(--muted)' }}>
              <span className="truncate">
                {isLoggedIn && authSession.user
                  ? `@${authSession.user.username}`
                  : '本机沙盒 · 登录可转正'}
              </span>
              {authSession.activeAvatarUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    await updateCurrentSessionAvatar(null);
                    showToast('已恢复默认色块头像', 'info');
                  }}
                  className="shrink-0 cursor-pointer underline underline-offset-2 opacity-75 hover:opacity-100"
                >
                  恢复色块
                </button>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAuthModal(isLoggedIn ? 'manage' : 'login')}
          className="nb-btn shrink-0 px-3 py-2 text-[12px]"
          style={{
            background: isLoggedIn ? '#ffe600' : '#1a56ff',
            color: isLoggedIn ? '#0a0a0a' : '#ffffff',
          }}
        >
          {isLoggedIn ? (
            <>
              <RefreshCw size={13} strokeWidth={2.8} />
              账号管理
            </>
          ) : (
            <>
              <LogIn size={13} strokeWidth={2.8} />
              登录 / 注册
            </>
          )}
        </button>
      </section>

      {/* 2. 黑底火焰连击卡（首屏视觉锚点） */}
      <div
        className="-mx-4 border-y-[3px] bg-[#0a0a0a] p-4 sm:mx-0 sm:border-x-[3px] sm:p-5"
        style={{ borderColor: 'var(--border-ink)' }}
      >
        <StreakFlameCard
          streakDays={streakDays}
          recent7Active={recent7Active}
          recent7Labels={recent7Labels}
          todayActive={todayActive}
          todayIgniteClicks={todayIgniteClicks}
          onIgnite={handleIgniteStreak}
        />
      </div>

      {/* 3. 近 14 日热力图（清爽精简，点击任意一天看分数明细） */}
      <section className="nb-box p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-black">近 14 日热力图</span>
            <span
              className="font-mono-index border border-[var(--border-ink)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-black"
              style={{ color: 'var(--muted)' }}
            >
              均分 {curr7AvgScore}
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
            const mark = dayMarks[d.date];
            const markPreset = getDayMarkPreset(mark?.color);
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
                onClick={() => {
                  triggerHaptic('tap');
                  const markText = markPreset
                    ? ` · ★ ${mark?.label || markPreset.defaultLabel}`
                    : '';
                  showToast(`${d.label}（周${d.wk}）· ${sc}/4 维 · ${d.value} 分${markText}`, 'info');
                }}
                className="relative flex cursor-pointer flex-col items-center justify-center border-2 px-0.5 py-2 transition-transform active:scale-95"
                style={{
                  borderColor: markPreset
                    ? markPreset.bg
                    : isToday
                      ? '#ff2e2e'
                      : 'var(--border-ink)',
                  background: bg,
                  color: ink,
                  boxShadow: markPreset
                    ? `2px 2px 0 ${markPreset.bg}`
                    : isToday
                      ? '2px 2px 0 #ff2e2e'
                      : 'none',
                }}
              >
                {markPreset && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 top-0.5 h-2 w-2 border border-black"
                    style={{ background: markPreset.bg }}
                  />
                )}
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
      </section>

      {/* 4. 默认隐藏的折叠设置与详情抽屉列表（清爽单行，点开即用） */}
      <section className="nb-box overflow-hidden p-0">
        {/* 4.0 个人专属 GitHub 私人云同步（手机 APK ⇄ 电脑浏览器跨设备登录与自动无损同步） */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('cloud')}
            aria-expanded={openDrawer === 'cloud'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'cloud' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'cloud' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <Cloud size={16} strokeWidth={2.5} />
              私人云同步（手机 ⇄ 电脑）
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>
                {cloudState.syncing
                  ? '同步中...'
                  : cloudState.configured
                    ? cloudState.config.lastSyncAt
                      ? `已连 · ${new Date(cloudState.config.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : '已连接'
                    : '未绑定'}
              </span>
              {openDrawer === 'cloud' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'cloud' && (
            <div
              className="space-y-3 border-t-2 p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              {!cloudState.configured ? (
                <form onSubmit={handleBindCloud} className="space-y-3">
                  <div
                    className="border-2 border-black bg-[#ffe600] p-3 text-[12px] font-bold leading-relaxed text-black"
                  >
                    <div>
                      <strong>专属私有库已就绪：</strong>
                      <code className="font-mono-index">
                        {DEFAULT_CLOUD_OWNER}/{DEFAULT_CLOUD_REPO}
                      </code>
                      （仅你本人可见）
                    </div>
                    <div className="mt-1 opacity-85">
                      手机上绑定一次并同步后，在电脑登录弹窗粘入配对口令，即可直接用你手机注册过的原账号密码登录并自动双向同步！
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="text-[12px] font-black">
                        GitHub Token 或设备配对口令
                      </label>
                      <a
                        href="https://github.com/settings/personal-access-tokens/new"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-black text-[#1a56ff] underline"
                      >
                        去 GitHub 生成密钥
                        <ExternalLink size={11} />
                      </a>
                    </div>
                    <input
                      type="password"
                      value={cloudTokenDraft}
                      onChange={(e) => setCloudTokenDraft(e.target.value)}
                      placeholder="粘贴 github_pat_... / ghp_... 或 roseonly-cloud:// 口令"
                      className="nb-input"
                      required
                    />
                    <div className="mt-1 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                      生成时选「Only select repositories → {DEFAULT_CLOUD_REPO}」并给 Contents 选「Read and write」即可；密钥仅存你本机。
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowCloudAdvanced((v) => !v)}
                      className="cursor-pointer text-[11px] font-black underline opacity-75"
                    >
                      {showCloudAdvanced ? '收起仓库设置' : '自定义仓库名（默认无需修改）'}
                    </button>
                    {showCloudAdvanced && (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={cloudOwnerDraft}
                          onChange={(e) => setCloudOwnerDraft(e.target.value)}
                          placeholder="GitHub 用户名"
                          className="nb-input !py-1.5 !text-[12px]"
                        />
                        <input
                          type="text"
                          value={cloudRepoDraft}
                          onChange={(e) => setCloudRepoDraft(e.target.value)}
                          placeholder="私有仓库名"
                          className="nb-input !py-1.5 !text-[12px]"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={cloudConnecting}
                    className="nb-btn w-full bg-[#1a56ff] py-2.5 text-[13px] text-white"
                  >
                    {cloudConnecting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Cloud size={15} strokeWidth={2.6} />
                    )}
                    {cloudConnecting ? '正在验证并首次同步...' : '绑定私人云并立即同步'}
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  <div
                    className="space-y-1 border-2 px-3 py-2.5 text-[12px]"
                    style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-[#008744]">
                        ✓ 已连接私人库 {cloudState.config.owner}/{cloudState.config.repo}
                      </span>
                      <span className="font-mono-index text-[10.5px] font-bold opacity-70">
                        私有加密
                      </span>
                    </div>
                    {cloudState.config.lastSyncMessage && (
                      <div className="text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                        {cloudState.config.lastSyncMessage}
                      </div>
                    )}
                    {cloudState.lastError && (
                      <div className="text-[11px] font-black text-[#ff2e2e]">
                        上次同步异常：{cloudState.lastError}
                      </div>
                    )}
                  </div>

                  {/* 自动双向同步开关 */}
                  <div
                    className="flex items-center justify-between gap-3 border-2 px-3 py-2.5"
                    style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
                  >
                    <div>
                      <div className="text-[12.5px] font-black">自动后台双向同步</div>
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                        打卡后自动推送 · 切回自动无损合并
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={cloudState.config.autoSync}
                      onClick={() => {
                        const next = !cloudState.config.autoSync;
                        saveCloudSyncConfig({ autoSync: next });
                        triggerHaptic('tap');
                        showToast(next ? '已开启自动双向同步 ✓' : '已切换为手动同步', 'info');
                      }}
                      className="relative h-7 w-12 shrink-0 cursor-pointer border-2 border-[var(--border-ink)] transition-colors"
                      style={{
                        background: cloudState.config.autoSync ? '#1a56ff' : 'var(--surface-2)',
                      }}
                    >
                      <span
                        className="absolute top-0.5 block h-5 w-5 border border-black bg-[#ffe600] transition-transform duration-200"
                        style={{
                          transform: cloudState.config.autoSync
                            ? 'translateX(22px)'
                            : 'translateX(2px)',
                        }}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={cloudState.syncing}
                      onClick={() => void handleRunCloudSync('bidirectional')}
                      className="nb-btn bg-[#ffe600] py-2.5 text-[12.5px] text-black"
                    >
                      {cloudState.syncing ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <RefreshCw size={14} strokeWidth={2.6} />
                      )}
                      {cloudState.syncing ? '正在双向同步...' : '立即双向同步（推荐）'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyPairingCode()}
                      className="nb-btn bg-[#1a56ff] py-2.5 text-[12.5px] text-white"
                    >
                      {copiedPairCode ? <Check size={14} strokeWidth={3} /> : <Copy size={14} />}
                      {copiedPairCode ? '已复制配对口令 ✓' : '复制电脑配对口令'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={cloudState.syncing}
                      onClick={() => void handleRunCloudSync('push')}
                      className="nb-btn py-1.5 text-[11px]"
                      style={{ background: 'var(--surface)', color: 'var(--text)' }}
                    >
                      本机覆盖云端
                    </button>
                    <button
                      type="button"
                      disabled={cloudState.syncing}
                      onClick={() => void handleRunCloudSync('pull')}
                      className="nb-btn py-1.5 text-[11px]"
                      style={{ background: 'var(--surface)', color: 'var(--text)' }}
                    >
                      云端恢复本机
                    </button>
                    <button
                      type="button"
                      disabled={cloudState.syncing}
                      onClick={() => {
                        clearCloudSyncConfig();
                        triggerHaptic('warn');
                        showToast('已断开本机私人云绑定（云端与本地数据完好保留）', 'info');
                      }}
                      className="nb-btn py-1.5 text-[11px] text-[#ff2e2e]"
                      style={{ background: 'var(--surface)' }}
                    >
                      <Unlink size={12} />
                      断开绑定
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4.0A 手机桌面小组件（4×2 全能面板 + 2×2 迷你速点卡） */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('widget')}
            aria-expanded={openDrawer === 'widget'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'widget' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'widget' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <LayoutGrid size={16} strokeWidth={2.5} />
              手机桌面小组件
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>4×2 · 2×2</span>
              {openDrawer === 'widget' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'widget' && (
            <div
              className="space-y-3 border-t-2 p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              {/* 浅色包豪斯 4×2 预览示意 */}
              <div
                className="border-[2.5px] border-black bg-white p-3 text-black"
                style={{ boxShadow: '4px 4px 0 #0a0a0a' }}
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px] font-black">
                  <span>Roseonly💐</span>
                  <div className="flex items-center gap-1.5">
                    <span className="border border-black bg-[#ffe600] px-1.5 py-0.5 text-[10px]">
                      🔥 {streakDays}天
                    </span>
                    <span className="bg-black px-1.5 py-0.5 text-[10px] text-[#ffe600]">
                      3分复盘 →
                    </span>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="border-2 border-black bg-[#f4f4f0] p-2">
                    <div className="flex items-center justify-between font-black">
                      <span className="bg-[#ff2e2e] px-1 text-[9.5px] text-white">任务</span>
                      <span className="font-mono-index">
                        {tasks14.filter((t) => t.date === today && t.done).length}/
                        {tasks14.filter((t) => t.date === today).length}
                      </span>
                    </div>
                    <div className="mt-1.5 truncate font-bold text-[#0a0a0a]">点击直达今日时间轴</div>
                  </div>
                  <div className="border-2 border-black bg-[#f4f4f0] p-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono-index text-[12.5px] font-black leading-none">
                          {water14.filter((w) => w.date === today).reduce((s, w) => s + w.amount, 0)} ml
                        </div>
                        <div className="mt-1 font-mono-index text-[9.5px] font-black text-[#1a56ff]">
                          水位{' '}
                          {Math.min(
                            100,
                            Math.round(
                              (water14
                                .filter((w) => w.date === today)
                                .reduce((s, w) => s + w.amount, 0) /
                                Math.max(1, activeTargets.waterGoalMl)) *
                                100,
                            ),
                          )}
                          %
                        </div>
                      </div>
                      <svg
                        viewBox="0 0 54 52"
                        className="h-9 w-9 shrink-0 border-2 border-black bg-white"
                        aria-hidden="true"
                      >
                        <path
                          d="M0,31 Q13.5,36 27,31 T54,31 L54,52 L0,52 Z"
                          fill="rgba(26,86,255,0.22)"
                        />
                        <path
                          d="M0,29 Q13.5,23 27,29 T54,29 L54,52 L0,52 Z"
                          fill="rgba(26,86,255,0.34)"
                        />
                        <path
                          d="M0,29 Q13.5,23 27,29 T54,29"
                          fill="none"
                          stroke="#1A56FF"
                          strokeWidth="2.8"
                        />
                      </svg>
                    </div>
                    <div className="mt-1.5 border border-black bg-[#1a56ff] py-0.5 text-center text-[10px] font-black text-white">
                      +250ml 喝水
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handlePinWidget('4x2')}
                  className="nb-btn bg-[#1a56ff] py-2 text-[12px] text-white"
                >
                  添加 4×2 全能面板
                </button>
                <button
                  type="button"
                  onClick={() => handlePinWidget('2x2')}
                  className="nb-btn bg-[#ffe600] py-2 text-[12px] text-black"
                >
                  添加 2×2 速点卡
                </button>
              </div>
              <p className="text-[11px] font-bold leading-relaxed" style={{ color: 'var(--muted)' }}>
                也可在手机桌面长按空白处 → 添加小组件/原子组件 → 搜索「Roseonly💐」自由摆放；桌面直接点「+250ml 喝水」无需打开 App，下次进 App 自动同步入账。
              </p>
            </div>
          )}
        </div>

        {/* 4.0B 每日未复盘多次主动提醒 */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('reviewNudge')}
            aria-expanded={openDrawer === 'reviewNudge'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'reviewNudge' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'reviewNudge' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <BellRing size={16} strokeWidth={2.5} />
              每日复盘多次提醒
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>{reviewCfg.enabled ? reviewCfg.times.join('·') : '已关闭'}</span>
              {openDrawer === 'reviewNudge' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'reviewNudge' && (
            <form
              onSubmit={handleSaveReviewTimes}
              className="space-y-3 border-t-2 p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              <div
                className="flex items-center justify-between gap-3 border-2 px-3 py-2.5"
                style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
              >
                <div>
                  <div className="text-[12.5px] font-black">未复盘时主动发消息催促</div>
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                    写完今日复盘后自动停推，绝不多打扰
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={reviewCfg.enabled}
                  disabled={savingReviewCfg}
                  onClick={handleToggleReviewNudge}
                  className="relative h-7 w-12 shrink-0 cursor-pointer border-2 border-[var(--border-ink)] transition-colors"
                  style={{ background: reviewCfg.enabled ? '#1a56ff' : 'var(--surface-2)' }}
                >
                  <span
                    className="absolute top-0.5 block h-5 w-5 border border-black bg-[#ffe600] transition-transform duration-200"
                    style={{
                      transform: reviewCfg.enabled ? 'translateX(22px)' : 'translateX(2px)',
                    }}
                  />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {['第 1 次温和', '第 2 次催促', '第 3 次睡前'].map((label, idx) => (
                  <div key={label}>
                    <label className="mb-1 block text-[11px] font-black">{label}</label>
                    <input
                      type="time"
                      value={reviewTimeDrafts[idx] ?? DEFAULT_REVIEW_TIMES[idx]}
                      onChange={(e) => {
                        const next = [...reviewTimeDrafts];
                        next[idx] = e.target.value;
                        setReviewTimeDrafts(next);
                      }}
                      className="nb-input font-mono-index !px-2 !py-1.5 !text-[12.5px]"
                    />
                  </div>
                ))}
              </div>

              {reviewCfg.isNative && reviewCfg.enabled && reviewCfg.nextAlarmAt > 0 && (
                <div
                  className="border-2 px-3 py-2 font-mono-index text-[11.5px] font-bold"
                  style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
                >
                  下次自动提醒：{formatNextReminderText(reviewCfg.nextAlarmAt)}（通知支持「20 分钟后再提醒」）
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={savingReviewCfg}
                  className="nb-btn flex-1 bg-[#ffe600] py-2 text-[12px] text-black"
                >
                  保存提醒时刻
                </button>
                <button
                  type="button"
                  onClick={handleTestReviewNudge}
                  className="nb-btn bg-[#1a56ff] px-3 py-2 text-[12px] text-white"
                >
                  测试发一条
                </button>
                {reviewCfg.isNative && (
                  <button
                    type="button"
                    onClick={() => openRestNotificationSettings()}
                    className="nb-btn px-2.5 py-2 text-[12px]"
                    style={{ background: 'var(--surface)', color: 'var(--text)' }}
                    title="打开系统通知权限设置"
                  >
                    <Settings size={14} />
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        {/* 4.1 详细数据曲线与 7 日指标 */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('analytics')}
            aria-expanded={openDrawer === 'analytics'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'analytics' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'analytics' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <BarChart3 size={16} strokeWidth={2.5} />
              详细统计与曲线
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>{curr7AvgScore} 分 · {curr7Reviews.length} 天复盘</span>
              {openDrawer === 'analytics' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'analytics' && (
            <div
              className="space-y-3.5 border-t-2 p-3.5 sm:p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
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

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
                      className="relative flex flex-col justify-between overflow-hidden border-2 p-3 pb-3.5"
                      style={{ background: 'var(--surface)', borderColor: 'var(--border-ink)' }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-black" style={{ color: 'var(--muted)' }}>
                          {k.tag}
                        </span>
                        <span
                          className="font-mono-index border border-[var(--border-ink)] px-1 py-0.5 text-[9px] font-black"
                          style={badgeStyle}
                        >
                          {k.delta.text}
                        </span>
                      </div>
                      <div className="font-mono-index mt-2 text-[22px] font-black leading-none">
                        {k.value}
                      </div>
                      <div className="mt-1 text-[10.5px] font-semibold" style={{ color: 'var(--muted)' }}>
                        {k.sub}
                      </div>
                      <div
                        className="absolute inset-x-0 bottom-0 h-[3px]"
                        style={{ background: 'var(--track)' }}
                      >
                        <div
                          className="h-full"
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
            </div>
          )}
        </div>

        {/* 4.2 外观与触感 */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('theme')}
            aria-expanded={openDrawer === 'theme'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'theme' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'theme' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <Palette size={16} strokeWidth={2.5} />
              外观与触感
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>{themeSummary} · {hapticsOn ? '触感开' : '触感关'}</span>
              {openDrawer === 'theme' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'theme' && (
            <div
              className="space-y-3 border-t-2 p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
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
                      className="nb-btn flex-col py-2.5"
                      style={
                        active
                          ? { background: '#ffe600', color: '#0a0a0a' }
                          : { background: 'var(--surface)', color: 'var(--text)' }
                      }
                    >
                      <Icon size={15} strokeWidth={2.6} />
                      <span className="text-[12.5px] font-black">{label}</span>
                    </button>
                  );
                })}
              </div>

              <div
                className="flex items-center justify-between gap-3 border-2 px-3 py-2.5"
                style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
              >
                <span className="flex items-center gap-2 text-[12.5px] font-black">
                  <MonitorSmartphone size={15} />
                  跟随系统深浅色
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={themePref === 'system'}
                  onClick={() =>
                    handleSelectTheme(themePref === 'system' ? resolvedTheme : 'system')
                  }
                  className="relative h-7 w-12 shrink-0 cursor-pointer border-2 border-[var(--border-ink)] transition-colors"
                  style={{ background: themePref === 'system' ? '#1a56ff' : 'var(--surface-2)' }}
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
                  style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
                >
                  <span className="font-bold">浅色默认皮肤</span>
                  <div className="flex gap-1.5">
                    {(['paper', 'matcha'] as const).map((skin) => (
                      <button
                        key={skin}
                        type="button"
                        onClick={() => handleSelectLightSkin(skin)}
                        className="cursor-pointer border-2 border-[var(--border-ink)] px-2.5 py-0.5 text-[11px] font-black"
                        style={{
                          background: lightSkin === skin ? '#ffe600' : 'var(--surface-2)',
                          color: lightSkin === skin ? '#0a0a0a' : 'var(--text)',
                        }}
                      >
                        {skin === 'paper' ? '纯白' : '米白'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 全站差异化包豪斯分级触感开关 + 四级实时试震体验 */}
              <div
                className="space-y-2.5 border-2 p-3"
                style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-[12.5px] font-black">
                      <Vibrate size={14} strokeWidth={2.5} />
                      分级机械触感反馈
                    </div>
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                      切页轻震 · 勾选干脆 · 喝水双击 · 达成三连庆祝
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hapticsOn}
                    onClick={() => {
                      const next = !hapticsOn;
                      setHapticsEnabled(next);
                      if (next) triggerHaptic('check', true);
                      showToast(next ? '已开启全站差异化触感反馈 ✓' : '已关闭触感震动', 'info');
                    }}
                    className="relative h-7 w-12 shrink-0 cursor-pointer border-2 border-[var(--border-ink)] transition-colors"
                    style={{ background: hapticsOn ? '#1a56ff' : 'var(--surface-2)' }}
                  >
                    <span
                      className="absolute top-0.5 block h-5 w-5 border border-black bg-[#ffe600] transition-transform duration-200"
                      style={{
                        transform: hapticsOn ? 'translateX(22px)' : 'translateX(2px)',
                      }}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { style: 'tap', label: '轻点', bg: 'var(--surface-2)', ink: 'var(--text)' },
                      { style: 'check', label: '勾选', bg: '#ffe600', ink: '#0a0a0a' },
                      { style: 'water', label: '水滴', bg: '#1a56ff', ink: '#ffffff' },
                      { style: 'celebrate', label: '庆祝', bg: '#00b35c', ink: '#ffffff' },
                    ] as Array<{ style: HapticStyle; label: string; bg: string; ink: string }>
                  ).map((item) => (
                    <button
                      key={item.style}
                      type="button"
                      onClick={() => {
                        triggerHaptic(item.style, true);
                        showToast(`试震：${item.label}手感`, 'info');
                      }}
                      className="cursor-pointer border-2 border-[var(--border-ink)] py-1.5 text-[11px] font-black transition-transform active:scale-95"
                      style={{ background: item.bg, color: item.ink }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 4.3 个人日常目标 */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('targets')}
            aria-expanded={openDrawer === 'targets'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'targets' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'targets' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <Target size={16} strokeWidth={2.5} />
              日常目标设置
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>{activeTargets.waterGoalMl}ml · {activeTargets.calorieGoalKcal}kcal</span>
              {openDrawer === 'targets' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'targets' && (
            <form
              onSubmit={handleSaveTargets}
              className="grid grid-cols-1 gap-3 border-t-2 p-4 sm:grid-cols-2"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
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
                  onChange={(e) =>
                    setTargetsForm({ ...targetsForm, waterGoalMl: Number(e.target.value) })
                  }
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
                className="nb-btn bg-[#ffe600] py-2.5 text-[13px] text-black sm:col-span-2"
              >
                保存目标
              </button>
            </form>
          )}
        </div>

        {/* 4.4 AI 接口配置 */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('ai')}
            aria-expanded={openDrawer === 'ai'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'ai' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'ai' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <Cpu size={16} strokeWidth={2.5} />
              AI 接口配置
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>{aiSummary}</span>
              {openDrawer === 'ai' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'ai' && (
            <div
              className="space-y-3 border-t-2 p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(AI_PROVIDER_PRESETS) as Array<AiConfig['provider']>).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleProviderChange(p)}
                    className="cursor-pointer border-2 px-2.5 py-1 font-mono-index text-[11px] font-black transition-all"
                    style={{
                      borderColor: 'var(--border-ink)',
                      background: aiForm.provider === p ? '#0a0a0a' : 'var(--surface)',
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
                    placeholder="API Key（留空自动使用本机离线规则）"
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
                  placeholder="模型名（如 deepseek-chat）"
                  className="nb-input font-mono-index !text-[12.5px]"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleTestAi}
                    disabled={testingAi}
                    className="nb-btn flex-1 py-2 text-[12px]"
                    style={{ background: 'var(--surface)', color: 'var(--text)' }}
                  >
                    {testingAi ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    测试连接
                  </button>
                  <button
                    type="submit"
                    className="nb-btn flex-1 bg-[#1a56ff] py-2 text-[12px] text-white"
                  >
                    保存配置
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* 4.5 数据备份与清理 */}
        <div className="border-b-2" style={{ borderColor: 'var(--border-ink)' }}>
          <button
            type="button"
            onClick={() => toggleDrawer('data')}
            aria-expanded={openDrawer === 'data'}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: openDrawer === 'data' ? '#ffe600' : 'var(--surface)',
              color: openDrawer === 'data' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              <Database size={16} strokeWidth={2.5} />
              数据备份与清理
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>导出 / 恢复</span>
              {openDrawer === 'data' ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>

          {openDrawer === 'data' && (
            <div
              className="space-y-2.5 border-t-2 p-4"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="nb-btn py-2 text-[11.5px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <Download size={13} />
                  导出JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="nb-btn py-2 text-[11.5px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <Upload size={13} />
                  恢复JSON
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="nb-btn py-2 text-[11.5px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <FileSpreadsheet size={13} />
                  导出CSV
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportJson}
                className="hidden"
              />

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="nb-btn w-full py-2 text-[12px] text-[#ff2e2e]"
                  style={{ background: 'var(--surface)' }}
                >
                  <Trash2 size={13} />
                  {isLoggedIn ? '清空当前账号数据' : '清空游客沙盒数据'}
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 border-2 border-[#ff2e2e] bg-white px-3 py-2 text-black">
                  <span className="text-[11.5px] font-black text-[#ff2e2e]">
                    {isLoggedIn ? '仅清空当前账号记录？' : '仅清空游客体验记录？'}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="cursor-pointer border border-black bg-[#f4f4f0] px-2.5 py-1 text-[11px] font-black"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="cursor-pointer border border-black bg-[#ff2e2e] px-2.5 py-1 text-[11px] font-black text-white"
                    >
                      确认清空
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4.6 检查新版本（支持一键下载覆盖安装） */}
        <div>
          <button
            type="button"
            onClick={handleCheckUpdateNow}
            disabled={checkingUpdate}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1a56ff]"
            style={{
              background: 'var(--surface)',
              color: 'var(--text)',
            }}
          >
            <span className="flex items-center gap-2.5 text-[14px] font-black">
              {checkingUpdate ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <ArrowUpCircle size={16} strokeWidth={2.5} />
              )}
              检查版本更新
            </span>
            <span className="flex items-center gap-1.5 font-mono-index text-[11.5px] font-bold opacity-75">
              <span>{checkingUpdate ? '正在检查...' : `v${appVersionLabel}`}</span>
              <ChevronRight size={16} />
            </span>
          </button>
        </div>
      </section>
    </div>
  );
};
