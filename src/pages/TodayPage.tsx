import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Plus, Trash2, RotateCcw, ArrowRight, ClipboardPaste } from 'lucide-react';
import { db, DEFAULT_TARGETS } from '../lib/db';
import {
  daysUntil,
  formatShortDay,
  formatZhDate,
  getLunarText,
  nowTimeStr,
  shiftDateKey,
  toDateKey,
  uid,
} from '../lib/date';
import type { TaskItem, UserTargets } from '../types/models';
import { WeekPlanner } from '../components/WeekPlanner';
import { WaterWaveFill } from '../components/WaterWaveFill';
import { DAY_MARKS_KV_KEY, getDayMarkPreset, normalizeDayMarks } from '../lib/dayMarks';
import {
  computeUnlimitedStreakDays,
  normalizeStreakIgnitions,
  STREAK_IGNITIONS_KV_KEY,
} from '../lib/streak';
import { triggerHaptic } from '../lib/haptics';
import { showToast } from '../lib/toast';
import {
  classifyTaskText,
  looksLikeBulkPlanText,
  TASK_CATEGORY_META,
} from '../lib/planImporter';
import { AiPlanImportModal } from '../components/AiPlanImportModal';

/** 从 timeSlot 提取标准 HH:mm 排序键（无时间排在末尾） */
function extractStartTime(slot?: string): string {
  if (!slot) return '99:99';
  const m = slot.match(/(\d{1,2}):(\d{2})/);
  if (!m) return '99:99';
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** 将 HH:mm 转为当天分钟数 */
function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * 今日首页（V7 定稿蓝图：方案 A 包豪斯新粗野 × Mose.lol 微交互）
 * 1. 每秒真实走字时钟（HH:MM + :SS）+ 按当前时刻智能匹配「此刻对应任务」（400ms 柔焦切换）
 * 2. 全幅纯黑高对比跑马灯
 * 3. Mose Week Planner 周历（跨周锁星期、跨月柔焦、键盘步进）
 * 4. 2×2 纯粹自律仪表（01 任务 / 02 电光蓝动态水位饮水 / 03 运动 / 04 复盘，彻底无预算）
 * 5. 瑞士网格全天时间轴（3D 镜头透视聚焦 + 450ms 亮红删除线 + 390ms 连击全清 + 即填即排）
 * 6. 重要日倒计时（保留用户既有数据）
 */
export const TodayPage: React.FC = () => {
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => toDateKey());

  // 底部全天时间轴快录输入
  const [newTime, setNewTime] = useState(() => {
    const d = new Date();
    const nextH = (d.getHours() + 1) % 24;
    return `${String(nextH).padStart(2, '0')}:00`;
  });
  const [newTitle, setNewTitle] = useState('');
  const quickTitleRef = useRef<HTMLInputElement>(null);

  // 3D 镜头透视聚焦状态
  const [cameraStyle, setCameraStyle] = useState<string>(
    'scale(1) translateY(0px) rotateX(0deg) rotateY(0deg)',
  );
  const focusTimerRef = useRef<number | null>(null);
  const [cascadeRunning, setCascadeRunning] = useState(false);

  // 倒计时内联表单
  const [showCdForm, setShowCdForm] = useState(false);
  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState('');
  const [cdEmoji, setCdEmoji] = useState('🎯');

  // 一键粘贴 AI 计划弹窗
  const [importOpen, setImportOpen] = useState(false);
  const [importInitText, setImportInitText] = useState('');

  // 每秒真实走动的实时时钟
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) window.clearTimeout(focusTimerRef.current);
    };
  }, []);

  const today = toDateKey(now);
  const isTodaySelected = selectedDate === today;
  const lunar = getLunarText(now);

  // 实时时分秒
  const clockHH = String(now.getHours()).padStart(2, '0');
  const clockMM = String(now.getMinutes()).padStart(2, '0');
  const clockSS = String(now.getSeconds()).padStart(2, '0');
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;
  const dayMarksRow = useLiveQuery(() => db.kv.get(DAY_MARKS_KV_KEY), []);
  const dayMarks = useMemo(() => normalizeDayMarks(dayMarksRow?.value), [dayMarksRow]);
  const ignitionsRow = useLiveQuery(() => db.kv.get(STREAK_IGNITIONS_KV_KEY), []);
  const ignitionsMap = useMemo(() => normalizeStreakIgnitions(ignitionsRow?.value), [ignitionsRow]);

  // 当前所选日期业务数据
  const rawTasks =
    useLiveQuery(() => db.tasks.where('date').equals(selectedDate).sortBy('order'), [selectedDate]) ??
    [];
  const waterLogs =
    useLiveQuery(() => db.waterLogs.where('date').equals(selectedDate).toArray(), [selectedDate]) ??
    [];
  const workouts =
    useLiveQuery(() => db.workouts.where('date').equals(selectedDate).toArray(), [selectedDate]) ??
    [];
  const dayReview = useLiveQuery(() => db.reviews.get(selectedDate), [selectedDate]);
  const countdowns = useLiveQuery(() => db.countdowns.orderBy('targetDate').toArray(), []) ?? [];

  // 拉取近 30 天记录用于周历状态点与连续连击天数
  const rangeStart = shiftDateKey(selectedDate, -21);
  const rangeEnd = shiftDateKey(selectedDate, 7);
  const rangeTasks =
    useLiveQuery(
      () => db.tasks.where('date').between(rangeStart, rangeEnd, true, true).toArray(),
      [rangeStart, rangeEnd],
    ) ?? [];
  const rangeWater =
    useLiveQuery(
      () => db.waterLogs.where('date').between(rangeStart, rangeEnd, true, true).toArray(),
      [rangeStart, rangeEnd],
    ) ?? [];
  const rangeWorkouts =
    useLiveQuery(
      () => db.workouts.where('date').between(rangeStart, rangeEnd, true, true).toArray(),
      [rangeStart, rangeEnd],
    ) ?? [];
  const rangeReviews =
    useLiveQuery(
      () => db.reviews.where('date').between(rangeStart, rangeEnd, true, true).toArray(),
      [rangeStart, rangeEnd],
    ) ?? [];

  // 按时间升序排列的任务列表
  const sortedTasks = useMemo<TaskItem[]>(() => {
    return [...rawTasks].sort((a, b) => {
      const ka = extractStartTime(a.timeSlot);
      const kb = extractStartTime(b.timeSlot);
      if (ka !== kb) return ka.localeCompare(kb);
      return a.order - b.order;
    });
  }, [rawTasks]);

  const doneCount = sortedTasks.filter((t) => t.done).length;
  const totalCount = sortedTasks.length;
  const taskPercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const waterTotal = waterLogs.reduce((s, x) => s + x.amount, 0);
  const waterPercent = Math.min(
    100,
    Math.round((waterTotal / Math.max(1, targets.waterGoalMl)) * 100),
  );

  const doneWorkouts = workouts.filter((w) => w.done);
  const workoutMins = doneWorkouts.reduce((s, w) => s + w.durationMin, 0);

  // 计算连续自律天数（支持全部历史无 14 天上限，且纳入今日点火签到）
  const allTasksForStreak = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const allWaterForStreak = useLiveQuery(() => db.waterLogs.toArray(), []) ?? [];
  const allWorkoutsForStreak = useLiveQuery(() => db.workouts.toArray(), []) ?? [];
  const allReviewsForStreak = useLiveQuery(() => db.reviews.toArray(), []) ?? [];

  const streakDays = useMemo(() => {
    const activeDates = new Set<string>(Object.keys(ignitionsMap));
    for (const t of allTasksForStreak) if (t.done) activeDates.add(t.date);
    for (const w of allWaterForStreak) if (w.amount > 0) activeDates.add(w.date);
    for (const wk of allWorkoutsForStreak) if (wk.done) activeDates.add(wk.date);
    for (const r of allReviewsForStreak) activeDates.add(r.date);
    return computeUnlimitedStreakDays(activeDates, today);
  }, [today, ignitionsMap, allTasksForStreak, allWaterForStreak, allWorkoutsForStreak, allReviewsForStreak]);

  // 根据当前实时时刻挑选「此刻正在进行 / 下一项未完成」的任务索引
  const activeTaskIdx = useMemo(() => {
    const pending = sortedTasks
      .map((t, idx) => ({ idx, key: extractStartTime(t.timeSlot), done: t.done }))
      .filter((x) => !x.done);
    if (pending.length === 0) return -1;
    const withTime = pending.filter((x) => x.key !== '99:99');
    if (withTime.length > 0 && isTodaySelected) {
      const ongoing = withTime.filter((x) => toMinutes(x.key) <= nowMinutes);
      if (ongoing.length > 0) return ongoing[ongoing.length - 1].idx;
      return withTime[0].idx;
    }
    return pending[0].idx;
  }, [sortedTasks, isTodaySelected, nowMinutes]);

  const activeTask = activeTaskIdx >= 0 ? sortedTasks[activeTaskIdx] : null;
  const activeTaskOngoing = useMemo(() => {
    if (!activeTask) return false;
    const key = extractStartTime(activeTask.timeSlot);
    return key !== '99:99' && isTodaySelected && toMinutes(key) <= nowMinutes;
  }, [activeTask, isTodaySelected, nowMinutes]);

  // 监测 Hero 焦点切换触发 400ms 柔焦过渡
  const heroKey = activeTask ? `${activeTask.id}|${activeTask.timeSlot ?? ''}|${activeTask.title}` : totalCount > 0 ? 'ALL_DONE' : 'EMPTY';
  const prevHeroKeyRef = useRef(heroKey);
  const [heroSwapTick, setHeroSwapTick] = useState(0);
  useEffect(() => {
    if (prevHeroKeyRef.current !== heroKey) {
      prevHeroKeyRef.current = heroKey;
      setHeroSwapTick((v) => v + 1);
    }
  }, [heroKey]);

  const triggerCameraFocus = (rowIdx: number) => {
    const mid = Math.min(2, Math.max(0, Math.floor(sortedTasks.length / 2)));
    const offsetY = Math.max(-24, Math.min(24, (mid - rowIdx) * 10));
    const tiltX = Math.max(-5, Math.min(5, (mid - rowIdx) * 2.1));
    setCameraStyle(`scale(1.06) translateY(${offsetY}px) rotateX(${tiltX}deg) rotateY(-1.5deg)`);
    if (focusTimerRef.current) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      setCameraStyle('scale(1) translateY(0px) rotateX(0deg) rotateY(0deg)');
    }, 780);
  };

  const handleToggleTask = async (task: TaskItem, idx: number) => {
    const nextDone = !task.done;
    await db.tasks.update(task.id, { done: nextDone });
    if (nextDone) {
      triggerHaptic(doneCount + 1 >= totalCount && totalCount > 0 ? 'celebrate' : 'check');
    } else {
      triggerHaptic('tap');
    }
    triggerCameraFocus(idx);
  };

  const handleHeroQuickComplete = async () => {
    if (!activeTask) {
      triggerHaptic('tap');
      if (totalCount === 0) {
        quickTitleRef.current?.focus();
        showToast('在下方时间轴输入今天第一项任务吧', 'info');
      } else {
        navigate('/growth?tab=review');
      }
      return;
    }
    await db.tasks.update(activeTask.id, { done: true });
    triggerHaptic(doneCount + 1 >= totalCount ? 'celebrate' : 'check');
    showToast(`✓ 已完成 ${activeTask.timeSlot ? `${activeTask.timeSlot} · ` : ''}${activeTask.title}`);
  };

  const handleCascadeAll = async () => {
    if (cascadeRunning || sortedTasks.length === 0) return;
    const allDone = sortedTasks.every((t) => t.done);
    if (allDone) {
      triggerHaptic('warn');
      await Promise.all(sortedTasks.map((t) => db.tasks.update(t.id, { done: false })));
      showToast('已重置当日时间轴状态', 'info');
      return;
    }
    setCascadeRunning(true);
    const pending = sortedTasks.map((t, i) => ({ t, i })).filter((x) => !x.t.done);
    pending.forEach((item, step) => {
      window.setTimeout(async () => {
        await db.tasks.update(item.t.id, { done: true });
        triggerCameraFocus(item.i);
        if (step === pending.length - 1) {
          triggerHaptic('celebrate');
          setCascadeRunning(false);
          showToast('🎉 当日时间轴任务已全部清零！');
        } else {
          triggerHaptic('check');
        }
      }, step * 390);
    });
  };

  const handleAddTimelineTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    if (looksLikeBulkPlanText(title)) {
      setImportInitText(title);
      setImportOpen(true);
      setNewTitle('');
      triggerHaptic('check');
      showToast('已识别为整段 AI 计划，已为你自动拆解归类', 'info');
      return;
    }
    const rawT = newTime.trim();
    const validTime = /^\d{1,2}:\d{2}$/.test(rawT) ? rawT.padStart(5, '0') : undefined;
    const inferred = classifyTaskText(title);
    await db.tasks.add({
      id: uid('task'),
      date: selectedDate,
      title,
      timeSlot: validTime,
      done: false,
      priority: inferred.priority,
      category: inferred.category,
      order: rawTasks.length,
      createdAt: new Date().toISOString(),
    });
    setNewTitle('');
    triggerHaptic('check');
    showToast(validTime ? `已排入 ${validTime} · ${title}` : `已加入清单：${title}`);
  };

  const handleAddWater = async (amount: number) => {
    try {
      const crossedGoal = waterTotal < targets.waterGoalMl && waterTotal + amount >= targets.waterGoalMl;
      await db.waterLogs.add({
        id: uid('water'),
        date: selectedDate,
        amount,
        time: nowTimeStr(),
      });
      triggerHaptic(crossedGoal ? 'celebrate' : 'water');
      showToast(crossedGoal ? `🎉 饮水 +${amount} ml，今日喝水目标已达标！` : `饮水 +${amount} ml`);
    } catch {
      triggerHaptic('warn');
      showToast('饮水记录写入失败，请刷新重试', 'err');
    }
  };

  const handleUndoWater = async () => {
    if (waterLogs.length === 0) return;
    // 按饮水时间与记录 id 中的时间戳精准撤销最近喝错的那一杯
    const sorted = [...waterLogs].sort((a, b) => {
      if (a.time !== b.time) return a.time.localeCompare(b.time);
      const tsA = Number(a.id.split('_')[1]) || 0;
      const tsB = Number(b.id.split('_')[1]) || 0;
      if (tsA !== tsB) return tsA - tsB;
      return a.id.localeCompare(b.id);
    });
    const latest = sorted[sorted.length - 1];
    await db.waterLogs.delete(latest.id);
    triggerHaptic('warn');
    showToast(`已撤销 ${latest.amount} ml`, 'info');
  };

  const handleAddCountdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdTitle.trim() || !cdDate) return;
    await db.countdowns.add({
      id: uid('cd'),
      title: cdTitle.trim(),
      targetDate: cdDate,
      emoji: cdEmoji || '🎯',
      createdAt: new Date().toISOString(),
    });
    setCdTitle('');
    setCdDate('');
    setShowCdForm(false);
    showToast('重要日倒计时已添加');
  };

  const getDayStatus = (dk: string): 'full' | 'partial' | 'none' => {
    const dt = rangeTasks.filter((t) => t.date === dk);
    const dw = rangeWater.filter((w) => w.date === dk).reduce((s, x) => s + x.amount, 0);
    const dwo = rangeWorkouts.filter((w) => w.date === dk && w.done).length;
    const dr = rangeReviews.some((r) => r.date === dk);
    const allTasksDone = dt.length > 0 && dt.every((t) => t.done);
    if (allTasksDone || (dw >= targets.waterGoalMl && dwo > 0) || dr) return 'full';
    if (dt.some((t) => t.done) || dw > 0 || dwo > 0) return 'partial';
    return 'none';
  };

  const dayShortLabel = isTodaySelected ? '今日' : formatShortDay(selectedDate).md;

  return (
    <div className="space-y-5">
      {/* 1. 顶部 Hero：每秒真实走字时钟 + 此刻对应任务焦点条 */}
      <section className="nb-stagger nb-stagger-1 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="th-label flex flex-wrap items-center gap-1.5">
            <span>{formatZhDate(selectedDate)}</span>
            {isTodaySelected && lunar && (
              <>
                <span>·</span>
                <span>{lunar}</span>
              </>
            )}
          </div>
          <span
            className="nb-tag"
            style={{
              background: activeTask ? '#ff2e2e' : totalCount > 0 ? '#ffe600' : '#0a0a0a',
              color: activeTask ? '#ffffff' : totalCount > 0 ? '#0a0a0a' : '#ffe600',
            }}
          >
            {activeTask && <span className="nb-live-dot text-[#ffe600]" />}
            {activeTask ? 'LIVE NOW' : totalCount > 0 ? 'ALL CLEAR' : 'STANDBY'}
          </span>
        </div>

        {/* 左：真实每秒跳动时钟（HH:MM + :SS） | 右：当前时刻对应任务 */}
        <div className="nb-box flex items-stretch overflow-hidden">
          <div
            className="flex shrink-0 flex-col items-center justify-center border-r-[3px] bg-[#ffe600] px-3.5 py-3 text-black sm:px-5"
            style={{ borderColor: 'var(--border-ink)' }}
            aria-label={`实时时间 ${clockHH}:${clockMM}:${clockSS}`}
          >
            <div className="font-mono-index text-[28px] font-black leading-none sm:text-[34px]">
              {clockHH}
              <span className="clock-colon">:</span>
              {clockMM}
            </div>
            <span className="font-mono-index mt-1.5 overflow-hidden border border-black bg-[#0a0a0a] px-2 py-[2px] text-[10.5px] font-black leading-none text-[#ffe600]">
              <span key={clockSS} className="nb-sec-tick">
                :{clockSS}
              </span>
            </span>
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-between gap-2.5 px-3.5 py-3 sm:px-4">
            <div key={heroSwapTick} className="mose-blur-swap min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="font-mono-index border border-[var(--border-ink)] px-1.5 py-[1px] text-[10px] font-black"
                  style={{
                    background: activeTask
                      ? activeTaskOngoing
                        ? '#1a56ff'
                        : '#0a0a0a'
                      : totalCount > 0
                        ? '#ffe600'
                        : 'var(--surface-2)',
                    color: activeTask
                      ? activeTaskOngoing
                        ? '#ffffff'
                        : '#ffe600'
                      : totalCount > 0
                        ? '#0a0a0a'
                        : 'var(--muted)',
                  }}
                >
                  {activeTask
                    ? activeTask.timeSlot || 'FLEX'
                    : totalCount > 0
                      ? 'ALL DONE'
                      : 'NO TASK'}
                </span>
                <span className="font-mono-index text-[10px] font-bold uppercase" style={{ color: 'var(--muted)' }}>
                  {activeTask
                    ? activeTaskOngoing
                      ? '当前进行中'
                      : '下一时段任务'
                    : totalCount > 0
                      ? '今日全部清零'
                      : '待安排时段'}
                </span>
              </div>

              <div
                className="mt-1 whitespace-normal break-words text-[14.5px] font-black leading-snug sm:text-[16.5px]"
                style={{ color: 'var(--text)' }}
              >
                {activeTask
                  ? activeTask.title
                  : totalCount > 0
                    ? '全部时段已完成 · 去写今日复盘 ✦'
                    : '在下方时间轴添加第一条时段任务 ↓'}
              </div>
            </div>

            <button
              type="button"
              onClick={handleHeroQuickComplete}
              aria-label={activeTask ? '完成当前时段任务' : totalCount > 0 ? '去写今日复盘' : '添加任务'}
              className="nb-btn h-10 w-10 shrink-0 p-0 font-mono-index text-[15px]"
              style={{
                background: activeTask ? '#1a56ff' : '#ffe600',
                color: activeTask ? '#ffffff' : '#0a0a0a',
              }}
            >
              {activeTask ? <Check size={17} strokeWidth={3} /> : totalCount > 0 ? '✦' : <Plus size={17} strokeWidth={3} />}
            </button>
          </div>
        </div>
      </section>

      {/* 2. 方案 A 标志性全幅纯黑跑马灯 */}
      <div
        className="nb-stagger nb-stagger-2 -mx-4 overflow-hidden border-y-[3px] bg-[#0a0a0a] py-2 text-white sm:mx-0 sm:border-x-[3px]"
        style={{ borderColor: 'var(--border-ink)' }}
      >
        <div className="nb-marquee-track font-mono-index text-[11.5px] font-black tracking-wider uppercase">
          {[0, 1].map((dup) => (
            <React.Fragment key={dup}>
              <span className="px-4">
                <span className="text-[#ffe600]">✦</span> FOCUS SCORE {taskPercent}%
              </span>
              <span className="px-4">
                <span className="text-[#ffe600]">✦</span> HYDRATION {waterTotal} ML
              </span>
              <span className="px-4">
                <span className="text-[#ffe600]">✦</span> WORKOUT {workoutMins} MIN
              </span>
              <span className="px-4">
                <span className="text-[#ffe600]">✦</span> STREAK {streakDays} DAYS
              </span>
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* 3. Mose Week Planner 周历 */}
      <div className="nb-stagger nb-stagger-3">
        <WeekPlanner
          selectedDate={selectedDate}
          today={today}
          onSelectDate={setSelectedDate}
          getDayStatus={getDayStatus}
          getDayMark={(dk) => {
            const m = dayMarks[dk];
            const p = getDayMarkPreset(m?.color);
            if (!m || !p) return null;
            return { bg: p.bg, ink: p.ink, label: m.label || p.defaultLabel };
          }}
        />
      </div>

      {/* 4. 2×2 包豪斯四原色纯粹自律块（彻底无预算） */}
      <section
        className="nb-stagger nb-stagger-4 grid grid-cols-2 gap-3.5 sm:grid-cols-4"
        aria-label="今日自律仪表"
      >
        {/* 01 任务 */}
        <button
          type="button"
          onClick={() => navigate('/plan')}
          className="nb-btn flex flex-col items-stretch justify-between p-3.5 text-left"
          style={{ background: 'var(--surface)', color: 'var(--text)' }}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="nb-tag bg-[#ff2e2e] text-white">01 任务</span>
            <span className="font-mono-index text-[10px] font-bold" style={{ color: 'var(--muted)' }}>
              {taskPercent}%
            </span>
          </div>
          <div className="font-mono-index mt-3 text-[28px] font-black leading-none">
            {doneCount}/{totalCount}
          </div>
          <div className="mt-1.5 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
            {dayShortLabel}时间轴进度 →
          </div>
        </button>

        {/* 02 饮水（双层无缝流动正弦波浪水位 + 点击直接 +250ml；改用 div[role=button] 避免手机 button 内部定位塌陷） */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => handleAddWater(250)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleAddWater(250);
            }
          }}
          className="nb-btn relative !flex flex-col items-stretch justify-between overflow-hidden p-3.5 text-left"
          style={{ background: 'var(--surface)', color: 'var(--text)' }}
        >
          <WaterWaveFill
            percent={waterTotal > 0 ? Math.min(92, Math.round(18 + (waterPercent / 100) * 74)) : 0}
            valueKey={waterTotal}
            waveHeight={18}
          />
          <div className="relative z-10 flex items-center justify-between gap-1">
            <span className="nb-tag bg-[#1a56ff] text-white">02 饮水</span>
            <span className="font-mono-index text-[10.5px] font-black" style={{ color: 'var(--secondary)' }}>
              +250
            </span>
          </div>
          <div className="font-mono-index relative z-10 mt-3 text-[26px] font-black leading-none">
            {waterTotal}
            <span className="ml-0.5 text-[12px] font-bold">ml</span>
          </div>
          <div className="relative z-10 mt-1.5 text-[11px] font-bold" style={{ color: 'var(--secondary)' }}>
            点我喝水涨水位 ({waterPercent}%)
          </div>
        </div>

        {/* 03 运动 */}
        <button
          type="button"
          onClick={() => navigate('/discipline?tab=workout')}
          className="nb-btn flex flex-col items-stretch justify-between p-3.5 text-left"
          style={{ background: 'var(--surface)', color: 'var(--text)' }}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="nb-tag bg-[#ffe600] text-black">03 运动</span>
            <span className="font-mono-index text-[10px] font-bold" style={{ color: 'var(--muted)' }}>
              {doneWorkouts.length} 项
            </span>
          </div>
          <div className="font-mono-index mt-3 text-[26px] font-black leading-none">
            {workoutMins}
            <span className="ml-0.5 text-[12px] font-bold">min</span>
          </div>
          <div className="mt-1.5 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
            进入今日健身课表 →
          </div>
        </button>

        {/* 04 复盘（纯黑高对比反白卡，直达当前所选日期复盘） */}
        <button
          type="button"
          onClick={() => navigate(`/growth?tab=review&date=${selectedDate}`)}
          className="nb-btn flex flex-col items-stretch justify-between !bg-[#0a0a0a] p-3.5 text-left text-white"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="border-2 border-white bg-[#0a0a0a] px-1.5 py-0.5 font-mono-index text-[10px] font-black text-[#ffe600]">
              04 复盘
            </span>
            <span
              className="px-1.5 py-0.5 font-mono-index text-[9.5px] font-black"
              style={{
                background: dayReview ? '#ffe600' : '#ff2e2e',
                color: dayReview ? '#0a0a0a' : '#ffffff',
              }}
            >
              {dayReview ? '已归档' : '待打卡'}
            </span>
          </div>
          <div
            className="font-mono-index mt-3 text-[26px] font-black leading-none"
            style={{ color: dayReview ? '#ffe600' : '#ffffff' }}
          >
            {dayReview ? 'DONE ✓' : '3 MIN'}
          </div>
          <div className="mt-1.5 text-[11px] text-white/75">
            {dayReview ? '查看今日复盘记录 →' : '写完今日 3 分钟复盘 →'}
          </div>
        </button>
      </section>

      {/* 5. 下半区：全天时间轴（3D 聚焦） + 重要日倒计时 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 全天时间轴 */}
        <section className="nb-stagger nb-stagger-5 nb-box overflow-hidden lg:col-span-7">
          <div
            className="flex items-center justify-between gap-2 border-b-[3px] px-3.5 py-2.5 sm:px-4"
            style={{ background: 'var(--surface)', borderColor: 'var(--border-ink)' }}
          >
            <span className="font-mono-index whitespace-nowrap text-[11.5px] font-black uppercase tracking-wider">
              全天时间轴
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {waterLogs.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndoWater}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap border-2 border-[var(--border-ink)] px-2 py-1 font-mono-index text-[10px] font-black"
                  style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  <RotateCcw size={10} />
                  撤杯水
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap');
                  setImportInitText('');
                  setImportOpen(true);
                }}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap border-2 border-[var(--border-ink)] bg-[#ffe600] px-2 py-1 font-mono-index text-[10px] font-black text-black"
              >
                <ClipboardPaste size={10} strokeWidth={2.8} />
                导入计划
              </button>
              <Link
                to="/plan"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap border-2 border-[var(--border-ink)] bg-[#1a56ff] px-2.5 py-1 font-mono-index text-[10px] font-black text-white"
              >
                全计划
                <ArrowRight size={10} />
              </Link>
            </div>
          </div>

          <div className="nb-grid-stage p-3.5 sm:p-4">
            <div
              className="nb-task-stage-card"
              style={{ transform: cameraStyle }}
            >
              {/* 黑底顶栏 + 右上角 390ms 连击全清按钮 */}
              <div
                className="flex items-center justify-between border-b-[3px] bg-[#0a0a0a] px-3.5 py-2.5 text-white"
                style={{ borderColor: 'var(--border-ink)' }}
              >
                <div>
                  <div className="font-mono-index text-[13.5px] font-black tracking-wide text-white">
                    {formatShortDay(selectedDate).md} · 时间与任务
                  </div>
                  <div className="text-[10.5px] text-white/65">
                    点任务 3D 聚焦打卡 · 右侧 ✓ 连击全清
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCascadeAll}
                  disabled={sortedTasks.length === 0 || cascadeRunning}
                  title={
                    sortedTasks.length > 0 && sortedTasks.every((t) => t.done)
                      ? '重置全部任务'
                      : '390ms 间隔依次完成全部任务'
                  }
                  className="nb-btn h-8 w-8 !border-white !shadow-[2px_2px_0_#ffffff] bg-[#ffe600] p-0 font-mono-index text-[13px] text-black"
                >
                  {sortedTasks.length > 0 && sortedTasks.every((t) => t.done) ? '↻' : '✓'}
                </button>
              </div>

              {/* 时段任务列表 */}
              {sortedTasks.length === 0 ? (
                <div
                  className="px-4 py-8 text-center text-[13px] font-semibold"
                  style={{ color: 'var(--muted)' }}
                >
                  {dayShortLabel}时间轴还是空的，在下方填入时间和任务即可排入，或去「计划」点 AI 空档排程。
                </div>
              ) : (
                <ul className="divide-y-2 divide-black/15 px-3 py-1 dark:divide-white/15">
                  {sortedTasks.map((t, idx) => {
                    const isActiveRow = idx === activeTaskIdx;
                    const displaySlot = t.timeSlot || 'FLEX';
                    const catMeta = t.category ? TASK_CATEGORY_META[t.category] : null;
                    return (
                      <li
                        key={t.id}
                        onClick={() => handleToggleTask(t, idx)}
                        className={`nb-task-row flex cursor-pointer items-start gap-2.5 py-2.5 transition-colors hover:bg-[var(--surface-2)] ${t.done ? 'is-done' : ''}`}
                      >
                        <span
                          className="nb-check-box mt-0.5 flex h-[20px] w-[20px] shrink-0 items-center justify-center border-2 text-white"
                          style={{
                            borderColor: 'var(--border-ink)',
                            background: t.done ? '#1a56ff' : 'var(--surface)',
                          }}
                        >
                          {t.done && <Check size={12} strokeWidth={3.2} />}
                        </span>

                        <div className="min-w-0 flex-1 space-y-1">
                          {/* 第一行：时间胶囊 + 分类彩标 + NOW + 右侧删除钮（绝不挤压任务正文宽度） */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="font-mono-index shrink-0 border-2 px-1.5 py-0.5 text-[10.5px] font-black leading-none"
                                style={
                                  t.done
                                    ? {
                                        background: 'var(--surface-2)',
                                        color: 'var(--muted)',
                                        borderColor: 'var(--line)',
                                      }
                                    : isActiveRow
                                      ? {
                                          background: '#1a56ff',
                                          color: '#ffffff',
                                          borderColor: 'var(--border-ink)',
                                          boxShadow: '2px 2px 0 var(--border-ink)',
                                        }
                                      : {
                                          background: '#0a0a0a',
                                          color: '#ffe600',
                                          borderColor: 'var(--border-ink)',
                                        }
                                }
                              >
                                {displaySlot}
                              </span>

                              {catMeta && (
                                <span
                                  className="shrink-0 border border-[var(--border-ink)] px-1.5 py-0.5 font-mono-index text-[9.5px] font-black leading-none"
                                  style={{
                                    background: t.done ? 'var(--surface-2)' : catMeta.bg,
                                    color: t.done ? 'var(--muted)' : catMeta.ink,
                                  }}
                                >
                                  {catMeta.short}
                                </span>
                              )}

                              {isActiveRow && (
                                <span className="shrink-0 border-2 border-black bg-[#ffe600] px-1.5 py-0.5 font-mono-index text-[9.5px] font-black leading-none text-black">
                                  NOW
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic('warn');
                                db.tasks.delete(t.id);
                              }}
                              aria-label="删除该时段任务"
                              className="shrink-0 p-1 opacity-35 transition-opacity hover:opacity-100"
                              style={{ color: 'var(--muted)' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>

                          {/* 第二行：满宽完整任务正文（自动换行零截断，支持多行亮红删除线） */}
                          <div
                            className={`whitespace-normal break-words text-[14px] font-bold leading-snug transition-opacity ${
                              t.done ? 'line-through decoration-[#ff2e2e] decoration-[2.5px] opacity-45' : ''
                            }`}
                            style={{ color: 'var(--text)' }}
                          >
                            {t.title}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* 底部即填即排「时间 + 任务」快录栏 */}
              <form
                onSubmit={handleAddTimelineTask}
                className="flex items-center gap-2 border-t-[2.5px] p-2.5"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
              >
                <input
                  type="text"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  maxLength={5}
                  placeholder="16:30"
                  aria-label="时段"
                  className="nb-input font-mono-index !w-[64px] shrink-0 !px-1.5 !py-1.5 text-center !text-[12px] !font-black"
                />
                <input
                  ref={quickTitleRef}
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (looksLikeBulkPlanText(pasted)) {
                      e.preventDefault();
                      setImportInitText(pasted);
                      setImportOpen(true);
                      triggerHaptic('check');
                      showToast('检测到整段 AI 计划，已自动切入智能归类导入', 'info');
                    }
                  }}
                  placeholder={`输入${dayShortLabel}任务（或粘整段 AI 计划）…`}
                  aria-label="任务内容"
                  className="nb-input min-w-0 flex-1 !px-2.5 !py-1.5 !text-[13px]"
                />
                <button
                  type="submit"
                  className="nb-btn shrink-0 bg-[#ffe600] px-3 py-1.5 font-mono-index text-[12px] text-black"
                >
                  +排入
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* 重要日倒计时（方案 A 硬边风格，完整保留既有数据） */}
        <section className="nb-stagger nb-stagger-6 nb-box h-fit p-4 sm:p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-display text-[20px] font-black">重要日倒计时</h2>
            <button
              type="button"
              onClick={() => setShowCdForm((v) => !v)}
              className="nb-btn bg-[#ffe600] px-3 py-1.5 font-mono-index text-[11.5px] text-black"
            >
              <Plus size={13} strokeWidth={3} />
              {showCdForm ? '收起' : '添加'}
            </button>
          </div>

          {showCdForm && (
            <form
              onSubmit={handleAddCountdown}
              className="mb-4 space-y-2.5 border-2 p-3"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="选择图标">
                  {['🎯', '🎓', '✈️', '🎂', '🏆', '💼', '💪'].map((em) => {
                    const active = cdEmoji === em;
                    return (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap');
                          setCdEmoji(em);
                        }}
                        className="grid h-8 w-8 cursor-pointer place-items-center border-2 text-[15px] transition-transform active:scale-95"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: active ? '#ffe600' : 'var(--surface)',
                          boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                        }}
                      >
                        {em}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={cdTitle}
                  onChange={(e) => setCdTitle(e.target.value)}
                  placeholder="事件名（如：雅思考试 / 毕业）"
                  className="nb-input"
                  required
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={cdDate}
                  onChange={(e) => setCdDate(e.target.value)}
                  className="nb-input flex-1"
                  required
                />
                <button type="submit" className="nb-btn shrink-0 bg-[#1a56ff] px-4 py-2 text-[12.5px] text-white">
                  保存
                </button>
              </div>
            </form>
          )}

          {countdowns.length === 0 ? (
            <div
              className="border-2 border-dashed py-8 text-center text-[12.5px] font-semibold"
              style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
            >
              还没有倒计时，记下下一个值得期待的日子。
            </div>
          ) : (
            <ul className="space-y-2.5">
              {countdowns.map((cd) => {
                const diff = daysUntil(cd.targetDate, now);
                return (
                  <li
                    key={cd.id}
                    className="nb-box-sm flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="text-[18px]">{cd.emoji}</span>
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-black">{cd.title}</div>
                        <div className="font-mono-index text-[10.5px]" style={{ color: 'var(--muted)' }}>
                          {cd.targetDate}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="nb-tag bg-[#ff2e2e] !text-[12px] text-white">
                        {diff > 0 ? `${diff} 天` : diff === 0 ? '今天' : `+${-diff} 天`}
                      </span>
                      <button
                        type="button"
                        onClick={() => db.countdowns.delete(cd.id)}
                        aria-label="删除倒计时"
                        className="p-1 opacity-45 hover:opacity-100"
                        style={{ color: 'var(--muted)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <AiPlanImportModal
        open={importOpen}
        defaultDateKey={selectedDate}
        initialText={importInitText}
        onClose={() => {
          setImportOpen(false);
          setImportInitText('');
        }}
        onImported={(importedDate) => {
          setSelectedDate(importedDate);
        }}
      />
    </div>
  );
};
