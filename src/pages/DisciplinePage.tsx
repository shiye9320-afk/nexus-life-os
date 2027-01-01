import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Droplets,
  Flame,
  Plus,
  Trash2,
  Check,
  Utensils,
  Timer,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Scale,
  ArrowRight,
  Pause,
  Play,
  ArrowLeftRight,
  ArrowUp,
  ArrowDown,
  X,
  Bell,
} from 'lucide-react';
import {
  ensureRestNotificationPermission,
  formatRestClock,
  getRestAlertStatus,
  getRestTimerSnapshot,
  openRestAlarmChannelSettings,
  openRestExactAlarmSettings,
  openRestNotificationSettings,
  pauseRestTimer,
  requestIgnoreBatteryOptimizations,
  resetRestTimer,
  resumeRestTimer,
  startRestTimer,
  subscribeRestTimer,
  type RestAlertStatus,
  type RestTimerSnapshot,
} from '../lib/restTimer';
import {
  db,
  DEFAULT_TARGETS,
  EXERCISE_ALTERNATIVES,
  FITNESS_CORE_PRINCIPLE,
  FITNESS_GOAL_TEXT,
  QUICK_FOODS,
  TRAINING_PRINCIPLES,
  WEEKLY_FITNESS_PLAN,
  type ExerciseKind,
  type FitnessDayPlan,
  type FitnessExercise,
} from '../lib/db';
import { formatShortDay, nowTimeStr, recentDateKeys, toDateKey, uid } from '../lib/date';
import type { BodyMetricRecord, MealType, UserTargets, WorkoutLogItem } from '../types/models';
import { showToast } from '../lib/toast';
import { triggerHaptic } from '../lib/haptics';
import { WaterWaveFill } from '../components/WaterWaveFill';

type SubTab = 'diet' | 'workout';

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐',
};

const KIND_BADGE: Record<ExerciseKind, { label: string; bg: string; ink: string }> = {
  compound: { label: '复合', bg: '#1a56ff', ink: '#ffffff' },
  isolation: { label: '孤立', bg: '#ffe600', ink: '#0a0a0a' },
  core: { label: '核心', bg: '#ff2e2e', ink: '#ffffff' },
  recovery: { label: '恢复', bg: '#00b35c', ink: '#ffffff' },
};

const DAY_TINY_TAG: Record<number, string> = {
  1: '胸',
  2: '背',
  3: '肩',
  4: '休',
  5: '腿',
  6: '腹',
  7: '复',
};

/** 获取当前本地日期对应的 1=周一 ... 7=周日 */
function getTodayWeekdayIndex(): number {
  const jsDay = new Date().getDay(); // 0=周日, 1=周一...
  return jsDay === 0 ? 7 : jsDay;
}

interface ExerciseDraft {
  weightKg: string;
  repsText: string;
  rir: string;
  setsDone: number;
}

/**
 * 身体自律页：
 * - 饮食喝水：双层无缝流动正弦波浪水位 + 近 7 日饮水趋势 + 四餐热量记录
 * - 运动训练：定制周一至周日 7 天健身分化课表 + 逐组勾选 + 重量/次数/RIR 负荷记录 + 组间休息倒计时 + 周日体测复盘
 */
export const DisciplinePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'workout' ? 'workout' : 'diet';
  const [tab, setTab] = useState<SubTab>(initialTab);

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'diet' || t === 'workout') setTab(t);
    else if (t) setTab('diet');
  }, [searchParams]);

  const switchTab = (next: SubTab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  const today = toDateKey();
  const todayWeekday = getTodayWeekdayIndex();
  const last7 = recentDateKeys(7);

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  // ================= 饮食喝水 =================
  const [customWater, setCustomWater] = useState('');
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [foodName, setFoodName] = useState('');
  const [foodCal, setFoodCal] = useState('');

  const water7 =
    useLiveQuery(
      () => db.waterLogs.where('date').between(last7[0], today, true, true).toArray(),
      [today],
    ) ?? [];
  const todayWaterLogs = water7.filter((w) => w.date === today);
  const todayWaterTotal = todayWaterLogs.reduce((s, x) => s + x.amount, 0);
  const waterPct = Math.min(
    100,
    Math.round((todayWaterTotal / Math.max(1, targets.waterGoalMl)) * 100),
  );

  const todayMeals =
    useLiveQuery(() => db.meals.where('date').equals(today).toArray(), [today]) ?? [];
  const todayCalories = todayMeals.reduce((s, m) => s + m.calories, 0);
  const calPct = Math.min(
    100,
    Math.round((todayCalories / Math.max(1, targets.calorieGoalKcal)) * 100),
  );

  // ================= 定制 7 天健身课表 =================
  const [selectedDay, setSelectedDay] = useState<number>(() => todayWeekday);
  const [showPrinciples, setShowPrinciples] = useState(false);
  const [customWorkTitle, setCustomWorkTitle] = useState('');
  const [customWorkMin, setCustomWorkMin] = useState('20');

  // 全局持久化组间倒计时（状态栏实时走秒 + 系统真闹钟穿透切后台/锁屏/划卡片）
  const [restSnap, setRestSnap] = useState<RestTimerSnapshot>(() => getRestTimerSnapshot());
  const [alertStatus, setAlertStatus] = useState<RestAlertStatus>({
    isNative: false,
    notificationsEnabled: false,
    doneChannelDegraded: false,
    exactAlarmAllowed: false,
    ignoringBatteryOptimizations: true,
  });

  useEffect(() => subscribeRestTimer((snap) => setRestSnap(snap)), []);

  useEffect(() => {
    const refreshStatus = () => {
      getRestAlertStatus()
        .then((s) => setAlertStatus(s))
        .catch(() => undefined);
    };
    refreshStatus();
    document.addEventListener('visibilitychange', refreshStatus);
    window.addEventListener('focus', refreshStatus);
    return () => {
      document.removeEventListener('visibilitychange', refreshStatus);
      window.removeEventListener('focus', refreshStatus);
    };
  }, []);

  const hasNativeBgGap =
    alertStatus.isNative &&
    (!alertStatus.notificationsEnabled ||
      !alertStatus.ignoringBatteryOptimizations ||
      alertStatus.doneChannelDegraded ||
      !alertStatus.exactAlarmAllowed);

  const handleEnableBgAlert = async () => {
    const current = await getRestAlertStatus();
    setAlertStatus(current);

    if (current.isNative) {
      if (!current.notificationsEnabled) {
        const perm = await ensureRestNotificationPermission();
        const after = await getRestAlertStatus();
        setAlertStatus(after);
        if (perm === 'granted' && after.notificationsEnabled) {
          showToast('通知权限已开启 ✓');
          if (!after.ignoringBatteryOptimizations) {
            await requestIgnoreBatteryOptimizations();
          }
          return;
        }
        showToast('正在打开系统通知设置，请开启「允许通知」「锁屏通知」「悬浮通知」', 'info');
        await openRestNotificationSettings();
        return;
      }

      if (!current.ignoringBatteryOptimizations) {
        showToast('请在弹窗中点「允许」，防止锁屏或切后台时被手机省电冻结', 'info');
        await requestIgnoreBatteryOptimizations();
        window.setTimeout(() => {
          getRestAlertStatus()
            .then((s) => setAlertStatus(s))
            .catch(() => undefined);
        }, 1200);
        return;
      }

      if (current.doneChannelDegraded) {
        showToast('正在打开倒计时响铃渠道，请开启「悬浮通知 / 锁屏显示 / 铃声」', 'info');
        await openRestAlarmChannelSettings();
        return;
      }

      if (!current.exactAlarmAllowed) {
        showToast('请开启「闹钟和提醒」权限，确保锁屏/划后台 0 延迟准点响铃', 'info');
        await openRestExactAlarmSettings();
        return;
      }

      // 均已就绪：直达高优倒计时响铃渠道，方便检查悬浮横幅样式
      showToast('后台保活与闹钟权限已就绪 ✓ 已为你打开响铃渠道详情', 'info');
      await openRestAlarmChannelSettings();
      return;
    }

    const status = await ensureRestNotificationPermission();
    const after = await getRestAlertStatus();
    setAlertStatus(after);
    if (status === 'granted') {
      showToast('网页通知已开启 ✓（关闭浏览器实时倒数需用安卓 APK）');
    } else if (status === 'denied') {
      showToast('浏览器通知被拦截；切后台/关闭后实时提醒请安装安卓 APK', 'err');
    } else {
      showToast('纯网页关闭后无法后台唤醒，请安装 Roseonly💐 安卓 APK 体验状态栏实时倒数', 'info');
    }
  };

  const handleRunBgSelfTest = async () => {
    await startRestTimer(10, '10s 后台响铃测试');
    showToast('已开始 10 秒测试！请立刻回桌面或锁屏，验证到点响铃弹窗', 'info');
  };

  // 拉取全部历史运动记录（用于今日打卡状态 + 自动显示各动作上次重量/次数/RIR 助力渐进超负荷）
  const allWorkouts = useLiveQuery(() => db.workouts.toArray(), []) ?? [];
  const workouts7 = useMemo(
    () => allWorkouts.filter((w) => w.date >= last7[0] && w.date <= today),
    [allWorkouts, last7, today],
  );
  const todayWorkouts = useMemo(
    () => workouts7.filter((w) => w.date === today),
    [workouts7, today],
  );

  // 为每个动作查找历史最近一次（今天之前）的重量/次数/RIR，辅助渐进式负荷
  const lastLogByTitle = useMemo(() => {
    const map: Record<string, WorkoutLogItem> = {};
    const sorted = [...allWorkouts]
      .filter((w) => w.date < today && (w.weightKg || w.repsText || w.rir))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const item of sorted) {
      if (!map[item.title]) map[item.title] = item;
    }
    return map;
  }, [allWorkouts, today]);

  // 动作本地编辑草稿（重量 / 次数 / RIR / 已完成组数）
  const [drafts, setDrafts] = useState<Record<string, ExerciseDraft>>({});

  const getDraft = (ex: FitnessExercise): ExerciseDraft => {
    if (drafts[ex.title]) return drafts[ex.title];
    const existing = todayWorkouts.find((w) => w.title === ex.title);
    if (existing) {
      return {
        weightKg: existing.weightKg ?? '',
        repsText: existing.repsText ?? '',
        rir: existing.rir ?? '',
        setsDone: existing.setsDone ?? (existing.done ? ex.sets : 0),
      };
    }
    return { weightKg: '', repsText: '', rir: '', setsDone: 0 };
  };

  const patchDraft = (ex: FitnessExercise, patch: Partial<ExerciseDraft>) => {
    const curr = getDraft(ex);
    setDrafts((prev) => ({
      ...prev,
      [ex.title]: { ...curr, ...patch },
    }));
  };

  /** 将某个动作的组数/重量/次数/RIR 写入或更新至今日打卡 */
  const upsertExerciseLog = async (
    ex: FitnessExercise,
    override?: Partial<ExerciseDraft> & { done?: boolean },
    silentToast?: boolean,
  ) => {
    const curr = { ...getDraft(ex), ...override };
    const existing = todayWorkouts.find((w) => w.title === ex.title);
    const isDone = override?.done !== undefined ? override.done : curr.setsDone >= ex.sets;

    patchDraft(ex, {
      weightKg: curr.weightKg,
      repsText: curr.repsText,
      rir: curr.rir,
      setsDone: curr.setsDone,
    });

    if (existing) {
      await db.workouts.update(existing.id, {
        weightKg: curr.weightKg.trim() || undefined,
        repsText: curr.repsText.trim() || undefined,
        rir: curr.rir.trim() || undefined,
        setsDone: curr.setsDone,
        done: isDone,
      });
    } else {
      await db.workouts.add({
        id: uid('wk'),
        date: today,
        bodyPart: ex.bodyPart,
        title: ex.title,
        durationMin: ex.estMin,
        weightKg: curr.weightKg.trim() || undefined,
        repsText: curr.repsText.trim() || undefined,
        rir: curr.rir.trim() || undefined,
        setsDone: curr.setsDone,
        done: isDone,
        createdAt: new Date().toISOString(),
      });
    }

    if (!silentToast) {
      showToast(isDone ? `✓ 已完成：${ex.title}` : `已保存：${ex.title}（${curr.setsDone}/${ex.sets} 组）`);
    }
  };

  const toggleExerciseDone = async (ex: FitnessExercise) => {
    const existing = todayWorkouts.find((w) => w.title === ex.title);
    const curr = getDraft(ex);
    if (existing && existing.done) {
      await db.workouts.delete(existing.id);
      patchDraft(ex, { setsDone: 0 });
      triggerHaptic('tap');
      showToast(`已取消打卡：${ex.title}`, 'info');
    } else {
      await upsertExerciseLog(ex, { ...curr, setsDone: ex.sets, done: true });
      triggerHaptic('celebrate');
    }
  };

  const handleToggleSet = async (ex: FitnessExercise, setNumber: number) => {
    const curr = getDraft(ex);
    const nextSets = curr.setsDone === setNumber ? setNumber - 1 : setNumber;
    const allSetsDone = nextSets >= ex.sets;
    await upsertExerciseLog(
      ex,
      { ...curr, setsDone: nextSets, done: allSetsDone },
      true,
    );
    if (allSetsDone) {
      triggerHaptic('celebrate');
      showToast(`🔥 ${ex.title} 全部 ${ex.sets} 组完成！`);
    } else if (nextSets > curr.setsDone && ex.kind !== 'recovery') {
      triggerHaptic('check');
      showToast(`${ex.title} 第 ${nextSets}/${ex.sets} 组完成，可点右侧倒计时休息`, 'info');
    } else {
      triggerHaptic('tap');
    }
  };

  // ================= 周日体测复盘记录（体重 / 腰围 / 训练表现） =================
  const metricsRow = useLiveQuery(() => db.kv.get('body-metrics'), []);
  const bodyMetrics: BodyMetricRecord[] = useMemo(() => {
    const list = (metricsRow?.value as BodyMetricRecord[] | undefined) ?? [];
    return [...list].sort((a, b) => b.date.localeCompare(a.date));
  }, [metricsRow]);

  const [metricWeight, setMetricWeight] = useState('');
  const [metricWaist, setMetricWaist] = useState('');
  const [metricNote, setMetricNote] = useState('');

  useEffect(() => {
    const todayRec = bodyMetrics.find((m) => m.date === today);
    if (todayRec) {
      setMetricWeight(todayRec.weightKg ?? '');
      setMetricWaist(todayRec.waistCm ?? '');
      setMetricNote(todayRec.note ?? '');
    }
  }, [bodyMetrics, today]);

  const handleSaveBodyMetric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metricWeight.trim() && !metricWaist.trim() && !metricNote.trim()) {
      showToast('请至少填写体重、腰围或训练表现之一', 'info');
      return;
    }
    const nextRec: BodyMetricRecord = {
      date: today,
      weightKg: metricWeight.trim() || undefined,
      waistCm: metricWaist.trim() || undefined,
      note: metricNote.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    const nextList = [nextRec, ...bodyMetrics.filter((m) => m.date !== today)].slice(0, 30);
    await db.kv.put({ key: 'body-metrics', value: nextList });
    showToast('本周体测与训练复盘已保存');
  };

  const addWater = async (ml: number) => {
    if (!Number.isFinite(ml) || ml <= 0) return;
    const inc = Math.round(ml);
    const crossedGoal = todayWaterTotal < targets.waterGoalMl && todayWaterTotal + inc >= targets.waterGoalMl;
    await db.waterLogs.add({ id: uid('w'), date: today, amount: inc, time: nowTimeStr() });
    triggerHaptic(crossedGoal ? 'celebrate' : 'water');
    showToast(crossedGoal ? `🎉 饮水 +${inc} ml，今日喝水已达标！` : `饮水 +${inc} ml`);
  };

  const handleAddMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cal = Number(foodCal);
    if (!foodName.trim() || !Number.isFinite(cal) || cal <= 0) return;
    await db.meals.add({
      id: uid('meal'),
      date: today,
      mealType,
      name: foodName.trim(),
      calories: Math.round(cal),
      time: nowTimeStr(),
    });
    setFoodName('');
    setFoodCal('');
    triggerHaptic('check');
    showToast('饮食已记录');
  };

  const handleQuickMeal = async (name: string, calories: number) => {
    await db.meals.add({
      id: uid('meal'),
      date: today,
      mealType,
      name,
      calories,
      time: nowTimeStr(),
    });
    triggerHaptic('check');
    showToast(`已记：${name} (${calories} kcal)`);
  };

  const handleAddCustomWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customWorkTitle.trim()) return;
    await db.workouts.add({
      id: uid('wk'),
      date: today,
      bodyPart: 'fullbody',
      title: customWorkTitle.trim(),
      durationMin: Math.max(1, Number(customWorkMin) || 15),
      done: true,
      createdAt: new Date().toISOString(),
    });
    setCustomWorkTitle('');
    showToast('自定义训练已打卡');
  };

  // ================= 自定义可编辑 7 天课表（支持换动作 / 删除 / 新增 / 排序 / 恢复默认） =================
  const customPlanRow = useLiveQuery(() => db.kv.get('custom-fitness-plan'), []);
  const weeklyPlan: FitnessDayPlan[] = useMemo(() => {
    const saved = customPlanRow?.value as FitnessDayPlan[] | undefined;
    if (Array.isArray(saved) && saved.length === 7) return saved;
    return WEEKLY_FITNESS_PLAN;
  }, [customPlanRow]);

  const [editPlanMode, setEditPlanMode] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSets, setEditSets] = useState(3);
  const [editPrescription, setEditPrescription] = useState('');
  const [editKind, setEditKind] = useState<ExerciseKind>('compound');
  const [editRestSec, setEditRestSec] = useState(90);

  const [showAddExForm, setShowAddExForm] = useState(false);
  const [addExTitle, setAddExTitle] = useState('');
  const [addExSets, setAddExSets] = useState(3);
  const [addExPrescription, setAddExPrescription] = useState('3组 × 8–12次');
  const [addExKind, setAddExKind] = useState<ExerciseKind>('compound');
  const [addExRestSec, setAddExRestSec] = useState(90);

  const persistWeeklyPlan = async (next: FitnessDayPlan[]) => {
    await db.kv.put({ key: 'custom-fitness-plan', value: next });
  };

  const openEditExercise = (idx: number, ex: FitnessExercise) => {
    if (editingIdx === idx) {
      setEditingIdx(null);
      return;
    }
    setEditingIdx(idx);
    setEditTitle(ex.title);
    setEditSets(ex.sets);
    setEditPrescription(ex.prescription);
    setEditKind(ex.kind);
    setEditRestSec(ex.restSec);
  };

  const handleSaveEditExercise = async (idx: number) => {
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      showToast('请输入动作名称', 'err');
      return;
    }
    const nextPlans = weeklyPlan.map((day) => {
      if (day.dayIndex !== selectedDay) return day;
      const nextExs = day.exercises.map((item, i) =>
        i === idx
          ? {
              ...item,
              title: cleanTitle,
              sets: Math.max(1, Math.min(8, Number(editSets) || 3)),
              prescription: editPrescription.trim() || `${editSets}组 × 10–12次`,
              kind: editKind,
              restSec: Number(editRestSec) || 90,
              rirTip:
                editKind === 'compound'
                  ? 'RIR 1–3'
                  : editKind === 'recovery'
                    ? '轻松恢复'
                    : 'RIR 1–2',
            }
          : item,
      );
      return { ...day, exercises: nextExs };
    });
    await persistWeeklyPlan(nextPlans);
    setEditingIdx(null);
    showToast(`已更改为：${cleanTitle}`);
  };

  const handleDeleteExercise = async (idx: number, title: string) => {
    const nextPlans = weeklyPlan.map((day) => {
      if (day.dayIndex !== selectedDay) return day;
      return { ...day, exercises: day.exercises.filter((_, i) => i !== idx) };
    });
    await persistWeeklyPlan(nextPlans);
    if (editingIdx === idx) setEditingIdx(null);
    showToast(`已从今日课表移除：${title}`, 'info');
  };

  const handleMoveExercise = async (idx: number, dir: -1 | 1) => {
    const nextPlans = weeklyPlan.map((day) => {
      if (day.dayIndex !== selectedDay) return day;
      const target = idx + dir;
      if (target < 0 || target >= day.exercises.length) return day;
      const arr = [...day.exercises];
      const [moved] = arr.splice(idx, 1);
      arr.splice(target, 0, moved);
      return { ...day, exercises: arr };
    });
    await persistWeeklyPlan(nextPlans);
    setEditingIdx(null);
  };

  const handleAddPlanExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = addExTitle.trim();
    if (!cleanTitle) return;
    const defaultBodyPart =
      selectedDay === 5
        ? 'lower'
        : selectedDay === 6
          ? 'core'
          : selectedDay === 4 || selectedDay === 7
            ? 'stretch'
            : 'upper';
    const newItem: FitnessExercise = {
      title: cleanTitle,
      sets: Math.max(1, Math.min(8, Number(addExSets) || 3)),
      prescription: addExPrescription.trim() || `${addExSets}组 × 10–12次`,
      kind: addExKind,
      restSec: Number(addExRestSec) || 90,
      rirTip:
        addExKind === 'compound'
          ? 'RIR 1–3'
          : addExKind === 'recovery'
            ? '轻松恢复'
            : 'RIR 1–2',
      estMin: 12,
      bodyPart: defaultBodyPart,
    };
    const nextPlans = weeklyPlan.map((day) =>
      day.dayIndex === selectedDay
        ? { ...day, exercises: [...day.exercises, newItem] }
        : day,
    );
    await persistWeeklyPlan(nextPlans);
    setAddExTitle('');
    setShowAddExForm(false);
    showToast(`已加入${activePlan.shortLabel}课表：${cleanTitle}`);
  };

  const handleResetDefaultPlan = async () => {
    await db.kv.delete('custom-fitness-plan');
    setEditingIdx(null);
    setShowAddExForm(false);
    showToast('已恢复默认 7 天健身课表', 'info');
  };

  const activePlan =
    weeklyPlan.find((p) => p.dayIndex === selectedDay) ?? weeklyPlan[0];

  const planTitles = useMemo(
    () => new Set(weeklyPlan.flatMap((d) => d.exercises.map((e) => e.title))),
    [weeklyPlan],
  );
  const customTodayWorkouts = todayWorkouts.filter((w) => !planTitles.has(w.title));

  const activePlanDoneCount = activePlan.exercises.filter((ex) =>
    todayWorkouts.some((w) => w.title === ex.title && w.done),
  ).length;

  return (
    <div className="fade-up space-y-5">
      {/* 头部标题 + 方案 A 双段直角切换器 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-[28px] font-black leading-none">
          身体{' '}
          <span className="inline-block border-[2.5px] border-[var(--border-ink)] bg-[#1a56ff] px-2 py-0.5 text-white">
            自律
          </span>{' '}
          打卡
        </h1>

        <div
          className="inline-flex border-[2.5px]"
          style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
        >
          <button
            type="button"
            onClick={() => switchTab('diet')}
            className="inline-flex cursor-pointer items-center gap-1.5 border-r-2 px-3.5 py-2 font-mono-index text-[12px] font-black transition-colors"
            style={{
              borderColor: 'var(--border-ink)',
              background: tab === 'diet' ? '#ffe600' : 'var(--surface)',
              color: tab === 'diet' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <Droplets size={14} strokeWidth={2.5} />
            饮食喝水
          </button>
          <button
            type="button"
            onClick={() => switchTab('workout')}
            className="inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 font-mono-index text-[12px] font-black transition-colors"
            style={{
              background: tab === 'workout' ? '#ffe600' : 'var(--surface)',
              color: tab === 'workout' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <Flame size={14} strokeWidth={2.5} />
            健身训练
          </button>
        </div>
      </div>

      {/* ================= 子 Tab 1: 饮食与喝水 ================= */}
      {tab === 'diet' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 饮水节律硬边大卡（双层无缝流动波浪水位背景） */}
          <section className="nb-box relative overflow-hidden p-5 lg:col-span-6">
            <WaterWaveFill
              percent={todayWaterTotal > 0 ? Math.min(88, Math.round(16 + (waterPct / 100) * 72)) : 0}
              valueKey={todayWaterTotal}
              waveHeight={22}
            />

            <div className="relative z-10 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="nb-tag bg-[#1a56ff] text-white">01 饮水节律</span>
                  <div className="font-mono-index mt-2 text-[34px] font-black leading-none">
                    {todayWaterTotal}
                    <span className="ml-1.5 text-[14px] font-bold" style={{ color: 'var(--muted)' }}>
                      / {targets.waterGoalMl} ml
                    </span>
                  </div>
                </div>
                <span className="nb-tag bg-[#ffe600] !text-[13px] text-black">{waterPct}%</span>
              </div>

              <div
                className="h-3 w-full border-2"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
              >
                <div
                  className="h-full transition-all duration-500"
                  style={{
                    width: `${waterPct}%`,
                    background: waterPct >= 100 ? '#00b35c' : '#1a56ff',
                  }}
                />
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[150, 250, 350, 500].map((ml, idx) => (
                  <button
                    key={ml}
                    type="button"
                    onClick={() => addWater(ml)}
                    className="nb-btn py-2 font-mono-index text-[12.5px]"
                    style={{
                      background: idx === 1 ? '#ffe600' : idx === 3 ? '#1a56ff' : 'var(--surface)',
                      color: idx === 3 ? '#ffffff' : idx === 1 ? '#0a0a0a' : 'var(--text)',
                    }}
                  >
                    +{ml}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addWater(Number(customWater));
                  setCustomWater('');
                }}
                className="flex gap-2"
              >
                <input
                  type="number"
                  min={10}
                  max={2000}
                  value={customWater}
                  onChange={(e) => setCustomWater(e.target.value)}
                  placeholder="自定义饮水量 (ml)"
                  className="nb-input flex-1"
                />
                <button
                  type="submit"
                  className="nb-btn shrink-0 bg-[#0a0a0a] px-4 py-2 font-mono-index text-[12.5px] text-[#ffe600]"
                >
                  记录
                </button>
              </form>

              {/* 近 7 天饮水趋势 */}
              <div
                className="border-2 p-3.5"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[12px] font-black">近 7 日饮水</span>
                  <span className="font-mono-index text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                    目标 {targets.waterGoalMl} ml
                  </span>
                </div>
                <div className="grid h-[104px] grid-cols-7 items-end gap-2">
                  {last7.map((dk) => {
                    const sum = water7.filter((w) => w.date === dk).reduce((s, x) => s + x.amount, 0);
                    const hPct = Math.min(100, Math.round((sum / Math.max(1, targets.waterGoalMl)) * 100));
                    const { wk } = formatShortDay(dk);
                    const isToday = dk === today;
                    return (
                      <div key={dk} className="flex h-full flex-col items-center justify-end gap-1">
                        <span className="font-mono-index text-[9.5px] font-bold" style={{ color: 'var(--muted)' }}>
                          {sum > 0 ? `${(sum / 1000).toFixed(1)}L` : ''}
                        </span>
                        <div
                          className="flex h-[62px] w-full items-end border border-[var(--border-ink)]"
                          style={{ background: 'var(--surface)' }}
                        >
                          <div
                            className="w-full transition-all"
                            style={{
                              height: `${Math.max(sum > 0 ? 12 : 0, hPct)}%`,
                              background:
                                sum >= targets.waterGoalMl
                                  ? '#ffe600'
                                  : isToday
                                    ? '#1a56ff'
                                    : '#0a0a0a',
                            }}
                          />
                        </div>
                        <span
                          className="font-mono-index text-[10.5px] font-black"
                          style={{ color: isToday ? '#ff2e2e' : 'var(--muted)' }}
                        >
                          {isToday ? '今' : wk}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {todayWaterLogs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                    <span>今日饮水明细（点按某条即可彻底删除）</span>
                    <span className="font-mono-index">{todayWaterLogs.length} 次</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {todayWaterLogs.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={async () => {
                          await db.waterLogs.delete(w.id);
                          triggerHaptic('warn');
                          showToast(`已删除 ${w.amount} ml 饮水记录`, 'info');
                        }}
                        className="font-mono-index inline-flex cursor-pointer items-center gap-1.5 border-2 px-2.5 py-1.5 text-[11.5px] font-bold transition-transform active:scale-95"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: 'var(--surface)',
                          color: 'var(--text)',
                        }}
                        title="点击彻底删除这条饮水记录"
                      >
                        <span>
                          {w.time} · {w.amount}ml
                        </span>
                        <span className="font-black text-[#ff2e2e]">×</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 饮食热量硬边大卡 */}
          <section className="nb-box space-y-4 p-5 lg:col-span-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="nb-tag bg-[#ff2e2e] text-white">
                  <Utensils size={10} />
                  02 饮食热量
                </span>
                <div className="font-mono-index mt-2 text-[34px] font-black leading-none">
                  {todayCalories}
                  <span className="ml-1.5 text-[14px] font-bold" style={{ color: 'var(--muted)' }}>
                    / {targets.calorieGoalKcal} kcal
                  </span>
                </div>
              </div>
              <span
                className="nb-tag !text-[13px]"
                style={{
                  background: todayCalories > targets.calorieGoalKcal ? '#ff2e2e' : '#0a0a0a',
                  color: todayCalories > targets.calorieGoalKcal ? '#ffffff' : '#ffe600',
                }}
              >
                {calPct}%
              </span>
            </div>

            <div
              className="h-3 w-full border-2"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              <div
                className="h-full transition-all"
                style={{
                  width: `${calPct}%`,
                  background: todayCalories > targets.calorieGoalKcal ? '#ff2e2e' : '#ffe600',
                }}
              />
            </div>

            <div
              className="grid grid-cols-4 border-2"
              style={{ borderColor: 'var(--border-ink)' }}
            >
              {(Object.keys(MEAL_LABELS) as MealType[]).map((mt, idx) => (
                <button
                  key={mt}
                  type="button"
                  onClick={() => setMealType(mt)}
                  className="cursor-pointer py-2 font-mono-index text-[12px] font-black transition-colors"
                  style={{
                    background: mealType === mt ? '#ffe600' : 'var(--surface)',
                    color: mealType === mt ? '#0a0a0a' : 'var(--text)',
                    borderRight: idx < 3 ? '2px solid var(--border-ink)' : 'none',
                  }}
                >
                  {MEAL_LABELS[mt]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {QUICK_FOODS.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  onClick={() => handleQuickMeal(f.name, f.calories)}
                  className="nb-btn px-2.5 py-1.5 text-[11.5px]"
                  style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  + {f.name} · {f.calories}
                </button>
              ))}
            </div>

            <form onSubmit={handleAddMeal} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <input
                type="text"
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                placeholder="自定义餐食名称"
                className="nb-input flex-1"
                required
              />
              <input
                type="number"
                min={1}
                value={foodCal}
                onChange={(e) => setFoodCal(e.target.value)}
                placeholder="kcal"
                className="nb-input font-mono-index !w-[92px]"
                required
              />
              <button type="submit" className="nb-btn shrink-0 bg-[#ffe600] px-4 py-2 text-black">
                <Plus size={16} strokeWidth={3} />
              </button>
            </form>

            {todayMeals.length > 0 && (
              <ul className="space-y-2">
                {todayMeals.map((m) => (
                  <li
                    key={m.id}
                    className="nb-box-sm flex items-center justify-between gap-2 px-3 py-2.5 text-[13px]"
                  >
                    <div className="min-w-0">
                      <span className="nb-tag mr-2 bg-[#0a0a0a] text-[#ffe600]">
                        {MEAL_LABELS[m.mealType]}
                      </span>
                      <span className="font-bold">{m.name}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-index text-[12px] font-black">{m.calories} kcal</span>
                      <button
                        type="button"
                        onClick={() => db.meals.delete(m.id)}
                        aria-label="删除餐食"
                        className="p-1 opacity-45 hover:opacity-100"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ================= 子 Tab 2: 定制 7 天健身训练工作台 ================= */}
      {tab === 'workout' && (
        <div className="space-y-5">
          {/* 1. 训练总目标横幅 + 可折叠 8 条执行原则 */}
          <section
            className="border-[3px] bg-[#0a0a0a] p-4 text-white"
            style={{ borderColor: 'var(--border-ink)', boxShadow: 'var(--shadow-hard)' }}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="border-2 border-black bg-[#ffe600] px-2 py-0.5 text-[11px] font-black text-black">
                  训练目标
                </span>
                <button
                  type="button"
                  onClick={() => setShowPrinciples((v) => !v)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 border-2 border-white bg-[#1a1a1a] px-2.5 py-1 text-[11.5px] font-black text-[#ffe600] transition-colors hover:bg-white hover:text-black"
                >
                  <span>执行原则 (8)</span>
                  {showPrinciples ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>
              <div className="text-[13.5px] font-black leading-snug text-white">
                {FITNESS_GOAL_TEXT}
              </div>
            </div>

            {showPrinciples && (
              <div className="mt-3.5 space-y-2.5 border-t-2 border-white/20 pt-3.5">
                <ol className="grid grid-cols-1 gap-1.5 text-[12px] leading-relaxed text-white/90 sm:grid-cols-2">
                  {TRAINING_PRINCIPLES.map((rule, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="font-mono-index mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center bg-[#ffe600] text-[10px] font-black text-black">
                        {idx + 1}
                      </span>
                      <span>{rule}</span>
                    </li>
                  ))}
                </ol>
                <div className="border-2 border-[#ffe600] bg-[#161616] px-3 py-2 text-[12px] font-bold text-[#ffe600]">
                  核心原则：{FITNESS_CORE_PRINCIPLE}
                </div>
              </div>
            )}
          </section>

          {/* 2. 近 7 日运动记录 + 组间休息倒计时双排 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="nb-box p-4 sm:p-5 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-[13px] font-black">近 7 日训练记录</span>
                <span className="nb-tag bg-[#ffe600] text-black">
                  今日 {todayWorkouts.filter((w) => w.done).length} 项 ·{' '}
                  {todayWorkouts.filter((w) => w.done).reduce((s, w) => s + w.durationMin, 0)} 分钟
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                {last7.map((dk) => {
                  const count = workouts7.filter((w) => w.date === dk && w.done).length;
                  const { wk } = formatShortDay(dk);
                  const dayNum = Number(dk.split('-')[2]);
                  const isToday = dk === today;
                  return (
                    <div
                      key={dk}
                      className="flex flex-col items-center border-2 px-0.5 py-2"
                      style={{
                        background: count > 0 ? '#ffe600' : 'var(--surface-2)',
                        color: count > 0 ? '#0a0a0a' : 'var(--text)',
                        borderColor: isToday ? '#ff2e2e' : 'var(--border-ink)',
                        boxShadow: count > 0 ? '2px 2px 0 var(--border-ink)' : 'none',
                      }}
                    >
                      <span
                        className="text-[9.5px] font-bold leading-none"
                        style={{ color: isToday ? '#ff2e2e' : 'inherit', opacity: isToday ? 1 : 0.65 }}
                      >
                        {isToday ? '今' : wk}
                      </span>
                      <span className="font-mono-index mt-1 text-[14px] font-black leading-none">
                        {dayNum}
                      </span>
                      <span
                        className="mt-1.5 flex h-5 w-5 items-center justify-center border-2 border-black"
                        style={{
                          background: count > 0 ? '#0a0a0a' : 'var(--surface)',
                          color: count > 0 ? '#ffe600' : 'var(--muted)',
                        }}
                      >
                        {count > 0 ? <Check size={11} strokeWidth={3} /> : '·'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 内置专业组间休息倒计时（跨页持续计时 + 安卓后台/锁屏四重必响架构） */}
            <section className="nb-box flex flex-col justify-between p-4 sm:p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-black">
                  <Timer size={15} strokeWidth={2.6} />
                  组间休息倒计时
                </span>
                <div className="flex items-center gap-1.5">
                  {alertStatus.isNative && (
                    <button
                      type="button"
                      onClick={handleRunBgSelfTest}
                      className="inline-flex cursor-pointer items-center border-2 border-[var(--border-ink)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-black transition-colors hover:bg-[#ffe600] hover:text-black"
                      title="启动 10 秒倒计时，切回桌面或锁屏实测到点响铃"
                    >
                      10s自测
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleEnableBgAlert}
                    className="inline-flex cursor-pointer items-center gap-1 border-2 border-[var(--border-ink)] px-2 py-0.5 text-[10.5px] font-black transition-colors"
                    style={{
                      background: hasNativeBgGap
                        ? '#ff2e2e'
                        : alertStatus.isNative
                          ? '#ffe600'
                          : 'var(--surface-2)',
                      color: hasNativeBgGap
                        ? '#ffffff'
                        : alertStatus.isNative
                          ? '#0a0a0a'
                          : 'var(--text)',
                    }}
                    title="点击检查或一键放行后台运行、悬浮横幅与真闹钟权限"
                  >
                    <Bell size={11} strokeWidth={2.6} />
                    {alertStatus.isNative
                      ? !alertStatus.notificationsEnabled
                        ? '开启通知'
                        : !alertStatus.ignoringBatteryOptimizations
                          ? '允许后台'
                          : alertStatus.doneChannelDegraded
                            ? '开悬浮响铃'
                            : !alertStatus.exactAlarmAllowed
                              ? '开启真闹钟'
                              : '后台必响 ✓'
                      : '后台提醒'}
                  </button>
                </div>
              </div>

              {hasNativeBgGap && (
                <button
                  type="button"
                  onClick={handleEnableBgAlert}
                  className="mt-2.5 flex w-full cursor-pointer items-center justify-between gap-2 border-2 border-black bg-[#ffe600] px-2.5 py-1.5 text-left text-[11px] font-black text-black"
                >
                  <span className="truncate">
                    {!alertStatus.notificationsEnabled
                      ? '⚠️ 未开通知权限，切后台无法弹提醒'
                      : !alertStatus.ignoringBatteryOptimizations
                        ? '⚠️ 手机正在省电冻结后台，点此一键允许后台运行'
                        : alertStatus.doneChannelDegraded
                          ? '⚠️ 响铃通知被系统折叠静音，点此打开悬浮与声音'
                          : '⚠️ 未授精确闹钟权限，锁屏可能延迟提醒'}
                  </span>
                  <span className="shrink-0 bg-black px-1.5 py-0.5 text-[10px] text-[#ffe600]">
                    一键修复
                  </span>
                </button>
              )}

              <div className="my-3 flex items-center justify-between gap-3 border-2 border-[var(--border-ink)] bg-[#0a0a0a] px-3.5 py-2.5 text-white">
                <div className="min-w-0">
                  <span
                    className="font-mono-index block text-[28px] font-black leading-none"
                    style={{ color: restSnap.leftSec > 0 ? '#ffe600' : '#ffffff' }}
                  >
                    {formatRestClock(restSnap.leftSec)}
                  </span>
                  {restSnap.leftSec > 0 && (
                    <span className="mt-1 block truncate text-[10.5px] font-bold text-white/70">
                      {restSnap.label} · {alertStatus.isNative ? '状态栏实时走秒 · 划后台也响' : '切页继续计时'}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {restSnap.leftSec > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => (restSnap.running ? pauseRestTimer() : resumeRestTimer())}
                        aria-label={restSnap.running ? '暂停倒计时' : '继续倒计时'}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-white bg-[#ffe600] text-black"
                      >
                        {restSnap.running ? <Pause size={14} strokeWidth={2.8} /> : <Play size={14} strokeWidth={2.8} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => resetRestTimer()}
                        aria-label="重置倒计时"
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-white/60 bg-[#1a1a1a] text-white"
                      >
                        <RotateCcw size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {restSnap.leftSec > 0 && (
                <div className="mb-3 h-2 w-full border border-[var(--border-ink)] bg-[var(--surface-2)]">
                  <div
                    className="h-full bg-[#1a56ff] transition-all duration-300"
                    style={{ width: `${restSnap.percent}%` }}
                  />
                </div>
              )}

              <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                {[
                  { sec: 30, tag: '短休' },
                  { sec: 60, tag: '孤立' },
                  { sec: 90, tag: '标准' },
                  { sec: 120, tag: '复合' },
                ].map(({ sec, tag }) => {
                  const active = restSnap.running && restSnap.totalSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => startRestTimer(sec, `${tag}休息`)}
                      className="nb-btn !flex-col !gap-0.5 px-1 py-2"
                      style={{
                        background: active ? '#1a56ff' : 'var(--surface-2)',
                        color: active ? '#ffffff' : 'var(--text)',
                      }}
                    >
                      <span className="font-mono-index text-[13px] font-black leading-none">
                        {sec}s
                      </span>
                      <span className="text-[10px] font-bold leading-none opacity-75">{tag}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* 3. 周一至周日 7 天课表选择器 + 当前日动作打卡面板 */}
          <section className="nb-box space-y-4 p-4 sm:p-5">
            {/* 7 格硬边星期切换器（手机一排 7 格齐平零挤框） */}
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {weeklyPlan.map((plan) => {
                const isSelected = plan.dayIndex === selectedDay;
                const isTodayDay = plan.dayIndex === todayWeekday;
                const isRest = plan.mode !== 'train';
                return (
                  <button
                    key={plan.dayIndex}
                    type="button"
                    onClick={() => {
                      setSelectedDay(plan.dayIndex);
                      setEditingIdx(null);
                      setShowAddExForm(false);
                    }}
                    className="relative flex cursor-pointer flex-col items-center border-2 px-0.5 py-2 transition-all active:scale-95"
                    style={{
                      borderColor: isTodayDay ? '#ff2e2e' : 'var(--border-ink)',
                      background: isSelected
                        ? '#ffe600'
                        : isRest
                          ? 'var(--surface-2)'
                          : 'var(--surface)',
                      color: isSelected ? '#0a0a0a' : 'var(--text)',
                      boxShadow: isSelected ? '3px 3px 0 var(--border-ink)' : 'none',
                      transform: isSelected ? 'translate(-1px, -1px)' : 'none',
                    }}
                  >
                    {isTodayDay && (
                      <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 bg-[#ff2e2e]" />
                    )}
                    <span className="text-[10px] font-bold opacity-75">
                      {plan.shortLabel.replace('周', '')}
                    </span>
                    <span className="mt-0.5 text-[12px] font-black">
                      {DAY_TINY_TAG[plan.dayIndex]}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 当前日课表标题头 */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b-[2.5px] pb-3"
              style={{ borderColor: 'var(--border-ink)' }}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="nb-tag bg-[#0a0a0a] text-[#ffe600]">{activePlan.shortLabel}</span>
                  <h2 className="font-display text-[19px] font-black">{activePlan.title}</h2>
                  {activePlan.dayIndex === todayWeekday && (
                    <span className="nb-tag bg-[#ff2e2e] text-white">今日课表</span>
                  )}
                </div>
                <p className="mt-1 text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
                  {activePlan.subtitle}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono-index border-2 px-2 py-1 text-[11px] font-black"
                  style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
                >
                  {activePlan.estDuration}
                </span>
                {activePlan.exercises.length > 0 && (
                  <span className="nb-tag bg-[#1a56ff] text-white">
                    {activePlanDoneCount}/{activePlan.exercises.length}
                  </span>
                )}
                {activePlan.mode !== 'full_rest' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditPlanMode((v) => !v);
                      setEditingIdx(null);
                      setShowAddExForm(false);
                    }}
                    className="nb-btn px-2.5 py-1 text-[11.5px]"
                    style={{
                      background: editPlanMode ? '#ffe600' : 'var(--surface)',
                      color: editPlanMode ? '#0a0a0a' : 'var(--text)',
                    }}
                  >
                    <ArrowLeftRight size={12} strokeWidth={2.6} />
                    {editPlanMode ? '完成编辑' : '换动作 / 编辑'}
                  </button>
                )}
              </div>
            </div>

            {/* 编辑课表工具条：新增动作 + 恢复默认 */}
            {editPlanMode && activePlan.mode !== 'full_rest' && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-2 p-2.5"
                style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
              >
                <span className="text-[11.5px] font-bold" style={{ color: 'var(--muted)' }}>
                  可点击任意动作的「换」替换，或删除/调序，修改自动存本机。
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddExForm((v) => !v)}
                    className="nb-btn bg-[#1a56ff] px-2.5 py-1 text-[11.5px] text-white"
                  >
                    <Plus size={12} strokeWidth={3} />
                    {showAddExForm ? '收起新增' : '新增动作'}
                  </button>
                  {Boolean(customPlanRow?.value) && (
                    <button
                      type="button"
                      onClick={handleResetDefaultPlan}
                      className="nb-btn px-2.5 py-1 text-[11.5px]"
                      style={{ background: 'var(--surface)', color: 'var(--text)' }}
                    >
                      <RotateCcw size={11} />
                      恢复默认
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 新增动作到当日课表表单 */}
            {showAddExForm && activePlan.mode !== 'full_rest' && (
              <form
                onSubmit={handleAddPlanExercise}
                className="nb-box-sm space-y-2.5 p-3.5"
                style={{ background: 'var(--surface-2)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-black">
                    添加到「{activePlan.shortLabel}」课表
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddExForm(false)}
                    className="cursor-pointer p-0.5"
                    aria-label="关闭新增"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(EXERCISE_ALTERNATIVES[selectedDay] ?? []).map((alt) => (
                    <button
                      key={alt}
                      type="button"
                      onClick={() => setAddExTitle(alt)}
                      className="cursor-pointer border-2 px-2 py-0.5 text-[11px] font-bold transition-colors"
                      style={{
                        borderColor: 'var(--border-ink)',
                        background: addExTitle === alt ? '#ffe600' : 'var(--surface)',
                        color: addExTitle === alt ? '#0a0a0a' : 'var(--text)',
                      }}
                    >
                      + {alt}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    value={addExTitle}
                    onChange={(e) => setAddExTitle(e.target.value)}
                    placeholder="动作名称（如：引体向上 / 单臂哑铃划船）"
                    className="nb-input sm:col-span-5"
                    required
                  />
                  <input
                    type="text"
                    value={addExPrescription}
                    onChange={(e) => setAddExPrescription(e.target.value)}
                    placeholder="组次（如 3组 × 8–12次）"
                    className="nb-input font-mono-index sm:col-span-4"
                  />
                  <div className="flex gap-1.5 sm:col-span-3">
                    <select
                      value={addExSets}
                      onChange={(e) => setAddExSets(Number(e.target.value))}
                      className="nb-input font-mono-index !px-2"
                      aria-label="组数"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n}组
                        </option>
                      ))}
                    </select>
                    <select
                      value={addExRestSec}
                      onChange={(e) => setAddExRestSec(Number(e.target.value))}
                      className="nb-input font-mono-index !px-2"
                      aria-label="组间休息"
                    >
                      {[30, 60, 75, 90, 120].map((s) => (
                        <option key={s} value={s}>
                          休{s}s
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5">
                    {(['compound', 'isolation', 'core', 'recovery'] as ExerciseKind[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setAddExKind(k)}
                        className="cursor-pointer border-2 px-2 py-0.5 text-[11px] font-black"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: addExKind === k ? KIND_BADGE[k].bg : 'var(--surface)',
                          color: addExKind === k ? KIND_BADGE[k].ink : 'var(--text)',
                        }}
                      >
                        {KIND_BADGE[k].label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="nb-btn bg-[#ffe600] px-4 py-1.5 text-[12px] text-black"
                  >
                    确认加入课表
                  </button>
                </div>
              </form>
            )}

            {activePlan.tip && (
              <div
                className="border-2 border-dashed px-3 py-2 text-[12px] font-bold"
                style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
              >
                提示：{activePlan.tip}
              </div>
            )}

            {/* 训练日 & 周四主动恢复日：逐动作卡片列表 */}
            {activePlan.mode !== 'full_rest' && (
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {activePlan.exercises.length === 0 && (
                  <div
                    className="col-span-full border-2 border-dashed py-8 text-center text-[12.5px] font-bold"
                    style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
                  >
                    当天课表暂时空了，点上方「新增动作」或「恢复默认」即可重新安排。
                  </div>
                )}
                {activePlan.exercises.map((ex, idx) => {
                  const existing = todayWorkouts.find((w) => w.title === ex.title);
                  const checked = Boolean(existing?.done);
                  const draft = getDraft(ex);
                  const lastLog = lastLogByTitle[ex.title];
                  const kindStyle = KIND_BADGE[ex.kind];
                  const isEditingThis = editingIdx === idx;

                  return (
                    <div
                      key={`${selectedDay}-${idx}-${ex.title}`}
                      className="nb-box-sm flex flex-col justify-between gap-3 p-3.5 sm:p-4"
                      style={{
                        background: checked && !isEditingThis ? '#0a0a0a' : 'var(--surface)',
                        color: checked && !isEditingThis ? '#ffffff' : 'var(--text)',
                      }}
                    >
                      {/* 动作标题与快速「换 / 改 / 删 / 调序」操作 */}
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="font-mono-index inline-flex h-6 w-6 shrink-0 items-center justify-center border-2 text-[11px] font-black"
                              style={{
                                borderColor: checked && !isEditingThis ? '#ffe600' : 'var(--border-ink)',
                                background: checked && !isEditingThis ? '#ffe600' : 'var(--surface-2)',
                                color: '#0a0a0a',
                              }}
                            >
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="truncate text-[15px] font-black leading-snug">
                              {ex.title}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <span
                              className="border-2 border-black px-1.5 py-0.5 text-[10px] font-black"
                              style={{ background: kindStyle.bg, color: kindStyle.ink }}
                            >
                              {kindStyle.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditExercise(idx, ex)}
                              title="替换或修改这个动作"
                              className="inline-flex h-6 cursor-pointer items-center gap-0.5 border-2 px-1.5 text-[10.5px] font-black transition-colors"
                              style={{
                                borderColor: checked && !isEditingThis ? '#ffffff' : 'var(--border-ink)',
                                background: isEditingThis
                                  ? '#ffe600'
                                  : checked && !isEditingThis
                                    ? '#1d1d1d'
                                    : 'var(--surface-2)',
                                color: isEditingThis
                                  ? '#0a0a0a'
                                  : checked && !isEditingThis
                                    ? '#ffffff'
                                    : 'var(--text)',
                              }}
                            >
                              <ArrowLeftRight size={10} strokeWidth={2.6} />
                              换
                            </button>
                            {editPlanMode && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleMoveExercise(idx, -1)}
                                  disabled={idx === 0}
                                  aria-label="上移"
                                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center border-2 border-[var(--border-ink)] bg-[var(--surface-2)] text-[var(--text)] disabled:opacity-30"
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveExercise(idx, 1)}
                                  disabled={idx === activePlan.exercises.length - 1}
                                  aria-label="下移"
                                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center border-2 border-[var(--border-ink)] bg-[var(--surface-2)] text-[var(--text)] disabled:opacity-30"
                                >
                                  <ArrowDown size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteExercise(idx, ex.title)}
                                  aria-label={`移除 ${ex.title}`}
                                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center border-2 border-black bg-[#ff2e2e] text-white"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* 原位展开：同肌群一键快换 + 改名/组次/休息 + 删除该动作 */}
                        {isEditingThis && (
                          <div
                            className="mt-2 space-y-2.5 border-2 p-3 text-[var(--text)]"
                            style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
                          >
                            <div className="text-[11px] font-black" style={{ color: 'var(--muted)' }}>
                              点下方同类动作一键替换，或直接手打修改：
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(EXERCISE_ALTERNATIVES[selectedDay] ?? []).map((alt) => (
                                <button
                                  key={alt}
                                  type="button"
                                  onClick={() => setEditTitle(alt)}
                                  className="cursor-pointer border-2 px-2 py-0.5 text-[11px] font-bold"
                                  style={{
                                    borderColor: 'var(--border-ink)',
                                    background: editTitle === alt ? '#ffe600' : 'var(--surface)',
                                    color: editTitle === alt ? '#0a0a0a' : 'var(--text)',
                                  }}
                                >
                                  {alt}
                                </button>
                              ))}
                            </div>
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              placeholder="自定义动作名称"
                              className="nb-input !py-1.5 !text-[12.5px]"
                            />
                            <div className="grid grid-cols-3 gap-1.5">
                              <input
                                type="text"
                                value={editPrescription}
                                onChange={(e) => setEditPrescription(e.target.value)}
                                placeholder="3组 × 8–12次"
                                className="nb-input font-mono-index col-span-2 !px-2 !py-1.5 !text-[11.5px]"
                              />
                              <select
                                value={editSets}
                                onChange={(e) => setEditSets(Number(e.target.value))}
                                className="nb-input font-mono-index !px-1.5 !py-1.5 !text-[11.5px]"
                                aria-label="目标组数"
                              >
                                {[1, 2, 3, 4, 5, 6].map((n) => (
                                  <option key={n} value={n}>
                                    {n}组
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex gap-1">
                                {(['compound', 'isolation', 'core', 'recovery'] as ExerciseKind[]).map(
                                  (k) => (
                                    <button
                                      key={k}
                                      type="button"
                                      onClick={() => setEditKind(k)}
                                      className="cursor-pointer border-2 px-1.5 py-0.5 text-[10.5px] font-black"
                                      style={{
                                        borderColor: 'var(--border-ink)',
                                        background: editKind === k ? KIND_BADGE[k].bg : 'var(--surface)',
                                        color: editKind === k ? KIND_BADGE[k].ink : 'var(--text)',
                                      }}
                                    >
                                      {KIND_BADGE[k].label}
                                    </button>
                                  ),
                                )}
                              </div>
                              <select
                                value={editRestSec}
                                onChange={(e) => setEditRestSec(Number(e.target.value))}
                                className="nb-input font-mono-index !w-auto !px-2 !py-1 !text-[11px]"
                                aria-label="组间休息"
                              >
                                {[30, 60, 75, 90, 120].map((s) => (
                                  <option key={s} value={s}>
                                    休 {s}s
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex items-center gap-1.5 pt-0.5">
                              <button
                                type="button"
                                onClick={() => handleSaveEditExercise(idx)}
                                className="nb-btn flex-1 bg-[#ffe600] py-1.5 text-[11.5px] text-black"
                              >
                                保存替换
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExercise(idx, ex.title)}
                                className="nb-btn bg-[#ff2e2e] px-2.5 py-1.5 text-[11.5px] text-white"
                              >
                                不练删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingIdx(null)}
                                className="nb-btn px-2.5 py-1.5 text-[11.5px]"
                                style={{ background: 'var(--surface)', color: 'var(--text)' }}
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        )}

                        {!isEditingThis && (
                          <>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] font-bold">
                              <span style={{ color: checked ? '#ffe600' : '#1a56ff' }}>
                                {ex.prescription}
                              </span>
                              <span style={{ color: checked ? 'rgba(255,255,255,0.68)' : 'var(--muted)' }}>
                                {ex.rirTip}
                              </span>
                              {ex.kind !== 'recovery' && (
                                <span style={{ color: checked ? 'rgba(255,255,255,0.68)' : 'var(--muted)' }}>
                                  休 {ex.restSec}s
                                </span>
                              )}
                            </div>

                            {lastLog && (
                              <div
                                className="font-mono-index text-[10.5px] font-semibold"
                                style={{ color: checked ? 'rgba(255,230,0,0.85)' : 'var(--muted)' }}
                              >
                                上次记录：{lastLog.weightKg || '—'} · 次数 {lastLog.repsText || '—'} · RIR{' '}
                                {lastLog.rir || '—'}
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {!isEditingThis && (
                        <>
                          {/* 逐组点击打卡按钮 */}
                          {ex.sets > 1 && (
                        <div className="flex items-center gap-1.5">
                          <span
                            className="text-[11px] font-bold"
                            style={{ color: checked ? 'rgba(255,255,255,0.72)' : 'var(--muted)' }}
                          >
                            组数：
                          </span>
                          {Array.from({ length: ex.sets }, (_, sIdx) => {
                            const num = sIdx + 1;
                            const doneSet = draft.setsDone >= num;
                            return (
                              <button
                                key={num}
                                type="button"
                                onClick={() => handleToggleSet(ex, num)}
                                className="font-mono-index flex h-7 min-w-[34px] cursor-pointer items-center justify-center border-2 px-2 text-[11.5px] font-black transition-transform active:scale-95"
                                style={{
                                  borderColor: checked ? '#ffffff' : 'var(--border-ink)',
                                  background: doneSet ? '#ffe600' : checked ? '#1d1d1d' : 'var(--surface-2)',
                                  color: doneSet ? '#0a0a0a' : checked ? '#ffffff' : 'var(--text)',
                                }}
                              >
                                {doneSet ? `✓${num}` : num}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* 力量负荷三栏记录：重量 / 次数 / RIR 余力（训练日显示） */}
                      {ex.kind !== 'recovery' && (
                        <div className="grid grid-cols-3 gap-1.5">
                          <input
                            type="text"
                            value={draft.weightKg}
                            onChange={(e) => patchDraft(ex, { weightKg: e.target.value })}
                            onBlur={() => {
                              if (draft.weightKg || draft.repsText || draft.rir) {
                                upsertExerciseLog(ex, undefined, true);
                              }
                            }}
                            placeholder={lastLog?.weightKg ? `上次 ${lastLog.weightKg}` : '重量(kg)'}
                            aria-label={`${ex.title}重量`}
                            className="nb-input font-mono-index !px-2 !py-1.5 !text-[11.5px]"
                          />
                          <input
                            type="text"
                            value={draft.repsText}
                            onChange={(e) => patchDraft(ex, { repsText: e.target.value })}
                            onBlur={() => {
                              if (draft.weightKg || draft.repsText || draft.rir) {
                                upsertExerciseLog(ex, undefined, true);
                              }
                            }}
                            placeholder={lastLog?.repsText ? `上次 ${lastLog.repsText}` : '次数/秒'}
                            aria-label={`${ex.title}次数`}
                            className="nb-input font-mono-index !px-2 !py-1.5 !text-[11.5px]"
                          />
                          <input
                            type="text"
                            value={draft.rir}
                            onChange={(e) => patchDraft(ex, { rir: e.target.value })}
                            onBlur={() => {
                              if (draft.weightKg || draft.repsText || draft.rir) {
                                upsertExerciseLog(ex, undefined, true);
                              }
                            }}
                            placeholder="余力 RIR"
                            aria-label={`${ex.title}RIR余力`}
                            className="nb-input font-mono-index !px-2 !py-1.5 !text-[11.5px]"
                          />
                        </div>
                      )}

                          {/* 底部操作条：完成打卡 + 一键启动该动作建议休息倒计时 */}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleExerciseDone(ex)}
                              className="nb-btn flex-1 py-2 font-mono-index text-[12px]"
                              style={{
                                background: checked ? '#ffe600' : '#1a56ff',
                                color: checked ? '#0a0a0a' : '#ffffff',
                              }}
                            >
                              <Check size={14} strokeWidth={3} />
                              {checked ? '已完成打卡' : '完成该动作'}
                            </button>
                            {ex.kind !== 'recovery' && (
                              <button
                                type="button"
                                onClick={() => startRestTimer(ex.restSec, ex.title)}
                                className="nb-btn shrink-0 px-3 py-2 font-mono-index text-[11.5px]"
                                style={{ background: 'var(--surface)', color: 'var(--text)' }}
                                title={`开始 ${ex.restSec} 秒组间休息倒计时`}
                              >
                                <Timer size={13} strokeWidth={2.5} />
                                休 {ex.restSec}s
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 周日完全休息日：专属体重 / 腰围 / 周训练表现复盘记录面板 */}
            {activePlan.mode === 'full_rest' && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <form
                  onSubmit={handleSaveBodyMetric}
                  className="nb-box-sm space-y-3 p-4 lg:col-span-7"
                  style={{ background: 'var(--surface-2)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[14px] font-black">
                      <Scale size={15} strokeWidth={2.6} />
                      本周体测与训练表现记录
                    </span>
                    <span className="font-mono-index text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                      {today}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-black">空腹体重 (kg)</label>
                      <input
                        type="text"
                        value={metricWeight}
                        onChange={(e) => setMetricWeight(e.target.value)}
                        placeholder="如 71.8"
                        className="nb-input font-mono-index"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] font-black">腰围 (cm)</label>
                      <input
                        type="text"
                        value={metricWaist}
                        onChange={(e) => setMetricWaist(e.target.value)}
                        placeholder="如 78.5"
                        className="nb-input font-mono-index"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11.5px] font-black">本周训练表现复盘</label>
                    <textarea
                      rows={3}
                      value={metricNote}
                      onChange={(e) => setMetricNote(e.target.value)}
                      placeholder="记录本周上胸卧推/肩部/核心的重量或次数进步、睡眠恢复与下周微调…"
                      className="nb-input resize-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="nb-btn flex-1 bg-[#ffe600] py-2 font-mono-index text-[12.5px] text-black"
                    >
                      保存本周体测记录
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/growth?tab=review')}
                      className="nb-btn bg-[#1a56ff] px-3.5 py-2 font-mono-index text-[12px] text-white"
                    >
                      去复盘页
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </form>

                <div className="nb-box-sm space-y-2.5 p-4 lg:col-span-5">
                  <div className="text-[13.5px] font-black">历史体测轨迹</div>
                  {bodyMetrics.length === 0 ? (
                    <div
                      className="border-2 border-dashed py-8 text-center text-[12px] font-semibold"
                      style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
                    >
                      还没有体测记录，周日记录一次体重与腰围即可自动对比变化。
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {bodyMetrics.slice(0, 6).map((rec) => (
                        <li
                          key={rec.date}
                          className="border-2 p-2.5 text-[12px]"
                          style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="nb-tag bg-[#0a0a0a] text-[#ffe600]">{rec.date}</span>
                            <span className="font-mono-index font-black">
                              {rec.weightKg ? `${rec.weightKg} kg` : '—'} ·{' '}
                              {rec.waistCm ? `${rec.waistCm} cm` : '—'}
                            </span>
                          </div>
                          {rec.note && (
                            <p className="mt-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--muted)' }}>
                              {rec.note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* 底部额外加练打卡栏 */}
            <div className="border-t-2 pt-4" style={{ borderColor: 'var(--border-ink)' }}>
              <form onSubmit={handleAddCustomWorkout} className="flex flex-wrap gap-2 sm:flex-nowrap">
                <input
                  type="text"
                  value={customWorkTitle}
                  onChange={(e) => setCustomWorkTitle(e.target.value)}
                  placeholder="额外加练打卡（如：爬坡有氧 20 分钟 / 拉伸）"
                  className="nb-input flex-1"
                  required
                />
                <input
                  type="number"
                  min={1}
                  value={customWorkMin}
                  onChange={(e) => setCustomWorkMin(e.target.value)}
                  className="nb-input font-mono-index !w-[84px] text-center"
                  aria-label="分钟"
                />
                <button
                  type="submit"
                  className="nb-btn shrink-0 bg-[#ffe600] px-4 py-2 font-mono-index text-[12.5px] text-black"
                >
                  <Plus size={14} strokeWidth={3} />
                  加练打卡
                </button>
              </form>

              {customTodayWorkouts.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {customTodayWorkouts.map((cw) => (
                    <span
                      key={cw.id}
                      className="inline-flex items-center gap-1.5 border-2 px-2.5 py-1 font-mono-index text-[11.5px] font-black"
                      style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
                    >
                      <span>
                        ✓ {cw.title} · {cw.durationMin}m
                      </span>
                      <button
                        type="button"
                        onClick={() => db.workouts.delete(cw.id)}
                        aria-label="删除该加练记录"
                        className="cursor-pointer text-[#ff2e2e]"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
