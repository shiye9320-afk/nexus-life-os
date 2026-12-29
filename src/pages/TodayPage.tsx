import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  Plus,
  Sparkles,
  Trash2,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { db, DEFAULT_TARGETS } from '../lib/db';
import {
  daysUntil,
  formatShortDay,
  formatZhDate,
  getGreeting,
  getLunarText,
  getQuoteForDate,
  nowTimeStr,
  recentDateKeys,
  toDateKey,
  toMonthKey,
  uid,
} from '../lib/date';
import type { UserTargets } from '../types/models';
import { CollectorCardDeck, type CollectorCardData } from '../components/CollectorCardDeck';
import { ConcentricRings } from '../components/ConcentricRings';
import { showToast } from '../lib/toast';

/** 今日总览（7 日横向圆轨条 + 胶囊快录 + 三层同心发光环 + Sip 液面典藏状态牌 + 旋钮快捷操作 + 待办与倒计时） */
export const TodayPage: React.FC = () => {
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => toDateKey());
  const [quoteOffset, setQuoteOffset] = useState(0);
  const [quickTask, setQuickTask] = useState('');

  // 倒计时内联表单
  const [showCdForm, setShowCdForm] = useState(false);
  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState('');
  const [cdEmoji, setCdEmoji] = useState('🎯');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000 * 30);
    return () => window.clearInterval(timer);
  }, []);

  const today = toDateKey(now);
  const isTodaySelected = selectedDate === today;
  const weekDays = recentDateKeys(7, now);
  const monthKey = toMonthKey(now);
  const lunar = getLunarText(now);
  const greeting = getGreeting(now);
  const quote = getQuoteForDate(selectedDate, quoteOffset);

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  // 查询近 7 天活跃打卡记录（用于 7 日圆轨条状态点）
  const weekTasks =
    useLiveQuery(
      () => db.tasks.where('date').between(weekDays[0], today, true, true).toArray(),
      [today],
    ) ?? [];
  const weekWater =
    useLiveQuery(
      () => db.waterLogs.where('date').between(weekDays[0], today, true, true).toArray(),
      [today],
    ) ?? [];
  const weekWorkouts =
    useLiveQuery(
      () => db.workouts.where('date').between(weekDays[0], today, true, true).toArray(),
      [today],
    ) ?? [];

  // 当前所选日期的数据
  const tasks =
    useLiveQuery(() => db.tasks.where('date').equals(selectedDate).sortBy('order'), [selectedDate]) ?? [];
  const waterLogs =
    useLiveQuery(() => db.waterLogs.where('date').equals(selectedDate).toArray(), [selectedDate]) ?? [];
  const workouts =
    useLiveQuery(() => db.workouts.where('date').equals(selectedDate).toArray(), [selectedDate]) ?? [];
  const allTxs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const countdowns = useLiveQuery(() => db.countdowns.orderBy('targetDate').toArray(), []) ?? [];

  const doneCount = tasks.filter((t) => t.done).length;
  const totalCount = tasks.length;
  const taskPercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const waterTotal = waterLogs.reduce((s, x) => s + x.amount, 0);
  const waterPercent = Math.min(100, Math.round((waterTotal / Math.max(1, targets.waterGoalMl)) * 100));

  const doneWorkouts = workouts.filter((w) => w.done);
  const workoutMins = doneWorkouts.reduce((s, w) => s + w.durationMin, 0);
  const workoutPercent =
    workouts.length > 0 ? Math.round((doneWorkouts.length / workouts.length) * 100) : 0;

  const dayExpense = allTxs
    .filter((tx) => tx.date === selectedDate && tx.type === 'expense')
    .reduce((s, x) => s + x.amount, 0);
  const monthExpense = allTxs
    .filter((tx) => tx.date.startsWith(monthKey) && tx.type === 'expense')
    .reduce((s, x) => s + x.amount, 0);
  const budgetLeft = targets.monthlyBudget - monthExpense;

  const dayLabel = isTodaySelected ? '今日' : formatShortDay(selectedDate).md;

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTask.trim();
    if (!title) return;
    await db.tasks.add({
      id: uid('task'),
      date: selectedDate,
      title,
      done: false,
      priority: 'mid',
      order: tasks.length,
      createdAt: new Date().toISOString(),
    });
    setQuickTask('');
    showToast(`已加入${dayLabel}清单`);
  };

  const handleAddWater = async (amount: number) => {
    await db.waterLogs.add({
      id: uid('water'),
      date: selectedDate,
      amount,
      time: nowTimeStr(),
    });
    showToast(`${dayLabel}饮水 +${amount} ml`);
  };

  const handleUndoWater = async () => {
    if (waterLogs.length === 0) return;
    const latest = waterLogs[waterLogs.length - 1];
    await db.waterLogs.delete(latest.id);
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

  // 计算 7 日圆轨条每日状态点：'full' 抹茶绿 | 'partial' 琥珀金 | 'none'
  const getDayDot = (dk: string): 'full' | 'partial' | 'none' => {
    const dt = weekTasks.filter((t) => t.date === dk);
    const dw = weekWater.filter((w) => w.date === dk).reduce((s, x) => s + x.amount, 0);
    const dwo = weekWorkouts.filter((w) => w.date === dk && w.done).length;
    const allTasksDone = dt.length > 0 && dt.every((t) => t.done);
    const waterMet = dw >= targets.waterGoalMl;
    if (allTasksDone || (waterMet && dwo > 0)) return 'full';
    if (dt.some((t) => t.done) || dw > 0 || dwo > 0) return 'partial';
    return 'none';
  };

  // 4 枚典藏状态牌数据（N° 02 饮水牌开启 Sip 实时流动液面）
  const collectorCards: CollectorCardData[] = [
    {
      index: '01',
      englishTag: 'TASKS',
      title: `${dayLabel}行动进度`,
      subtitle: totalCount > 0 ? `已完成 ${doneCount} / ${totalCount} 项` : '先写下今天最重要的 1 件事',
      statusText: totalCount > 0 && doneCount === totalCount ? '全部完成' : '进行中',
      statusActive: doneCount > 0,
      bigValue: `${taskPercent}%`,
      footHint: totalCount > 0 ? `剩余 ${totalCount - doneCount} 项待推进` : '支持 AI 留白排程',
      palette: 'sunset',
      primaryActionLabel: '进入计划与 AI 排程',
      onPrimaryAction: () => navigate('/plan'),
      secondaryActionLabel: '晚间 3 分钟复盘',
      onSecondaryAction: () => navigate('/growth?tab=review'),
    },
    {
      index: '02',
      englishTag: 'HYDRATION',
      title: '饮水节律打卡',
      subtitle: `目标 ${targets.waterGoalMl} ml · 达成 ${waterPercent}%`,
      statusText: waterPercent >= 100 ? '已达标' : `已喝 ${waterLogs.length} 杯`,
      statusActive: waterTotal > 0,
      bigValue: `${waterTotal}`,
      unit: 'ml',
      footHint:
        waterTotal >= targets.waterGoalMl
          ? '水分补给充足，继续保持'
          : `距离目标还差 ${Math.max(0, targets.waterGoalMl - waterTotal)} ml`,
      palette: 'mist',
      liquidPercent: waterPercent,
      primaryActionLabel: '立刻喝水 +250 ml',
      onPrimaryAction: () => handleAddWater(250),
      secondaryActionLabel: '饮食热量与 7 天趋势',
      onSecondaryAction: () => navigate('/discipline?tab=diet'),
    },
    {
      index: '03',
      englishTag: 'WORKOUT',
      title: '每日运动养成',
      subtitle: doneWorkouts.length > 0 ? `累计活动 ${workoutMins} 分钟` : '哪怕 10 分钟拉伸也算数',
      statusText: doneWorkouts.length > 0 ? '已打卡' : '待启动',
      statusActive: doneWorkouts.length > 0,
      bigValue: `${doneWorkouts.length}`,
      unit: '项完成',
      footHint: '内置 5 大部位与 B 站跟练直达',
      palette: 'dune',
      primaryActionLabel: '去运动打卡跟练',
      onPrimaryAction: () => navigate('/discipline?tab=workout'),
      secondaryActionLabel: '查看本周训练日历',
      onSecondaryAction: () => navigate('/discipline?tab=workout'),
    },
    {
      index: '04',
      englishTag: 'BUDGET',
      title: '本月预算结余',
      subtitle: `${dayLabel}支出 ¥${dayExpense.toFixed(dayExpense % 1 === 0 ? 0 : 1)}`,
      statusText: budgetLeft >= 0 ? '预算健康' : '已超预算',
      statusActive: budgetLeft >= 0,
      bigValue: `¥${Math.round(budgetLeft)}`,
      footHint: `本月已花 ¥${Math.round(monthExpense)} / 预算 ¥${targets.monthlyBudget}`,
      palette: 'twilight',
      primaryActionLabel: '快速记一笔（含语音）',
      onPrimaryAction: () => navigate('/discipline?tab=budget'),
      secondaryActionLabel: '查看本月消费构成',
      onSecondaryAction: () => navigate('/discipline?tab=budget'),
    },
  ];

  return (
    <div className="fade-up space-y-5">
      {/* 1. 卷首人文排版：日期农历 + 衬线大标题 + 精密时钟 + 7 日横向圆轨条 + 胶囊快录 */}
      <section className="space-y-4 pt-1">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="th-label flex flex-wrap items-center gap-1.5">
              <span>{formatZhDate(selectedDate)}</span>
              {isTodaySelected && lunar && (
                <>
                  <span>·</span>
                  <span>{lunar}</span>
                </>
              )}
              {!isTodaySelected && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(today)}
                  className="ml-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-normal"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  回今天
                </button>
              )}
            </div>
            <h1
              className="font-serif-editorial mt-1.5 text-[26px] font-semibold leading-tight sm:text-[34px]"
              style={{ color: 'var(--text)' }}
            >
              {isTodaySelected ? greeting : `${formatShortDay(selectedDate).md} 回顾档案`}
            </h1>
          </div>
          <div className="shrink-0 text-right">
            <div
              className="font-serif-editorial tabular-nums text-[28px] font-semibold leading-none sm:text-[38px]"
              style={{ color: 'var(--text)' }}
            >
              {nowTimeStr(now)}
            </div>
            <div className="th-label mt-1 !text-[9.5px]">{targets.nickname}</div>
          </div>
        </div>

        {/* Behance Welbi 风格：7 日横向圆形日期轨道条 */}
        <div
          aria-label="近七日日期轨道"
          className="grid grid-cols-7 gap-1.5 rounded-[22px] border p-2"
          style={{
            background: 'var(--surface)',
            borderColor: 'var(--line)',
            boxShadow: 'inset 0 1px 0 var(--glass-border)',
          }}
        >
          {weekDays.map((dk) => {
            const { wk } = formatShortDay(dk);
            const dayNum = Number(dk.split('-')[2]);
            const isSelected = dk === selectedDate;
            const isTodayCell = dk === today;
            const dot = getDayDot(dk);

            return (
              <button
                key={dk}
                type="button"
                onClick={() => setSelectedDate(dk)}
                aria-label={`${dk}${isTodayCell ? ' 今天' : ''}`}
                aria-pressed={isSelected}
                className="flex flex-col items-center gap-1 rounded-[16px] py-1.5 transition-all active:scale-95"
                style={{
                  background: isSelected ? 'var(--knob-bg)' : 'transparent',
                  color: isSelected ? 'var(--knob-ink)' : 'var(--text)',
                }}
              >
                <span
                  className="text-[10px] font-medium"
                  style={{
                    color: isSelected
                      ? 'color-mix(in srgb, var(--knob-ink) 72%, transparent)'
                      : 'var(--muted)',
                  }}
                >
                  {isTodayCell ? '今' : wk}
                </span>
                <span
                  className="font-mono-index grid h-7 w-7 place-items-center rounded-full text-[13px] font-semibold"
                  style={{
                    border:
                      isTodayCell && !isSelected
                        ? '1.5px solid var(--accent)'
                        : '1.5px solid transparent',
                  }}
                >
                  {dayNum}
                </span>
                <span className="flex h-1.5 items-center justify-center">
                  {dot !== 'none' && (
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        background:
                          dot === 'full'
                            ? isSelected
                              ? '#9ce08b'
                              : 'var(--ok)'
                            : isSelected
                              ? '#f3c49d'
                              : 'var(--warn)',
                      }}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* 招牌黑边大圆角胶囊快录条（1 秒记当日任务） */}
        <form onSubmit={handleQuickAddTask} className="th-input-pill">
          <Sparkles size={16} className="shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            type="text"
            value={quickTask}
            onChange={(e) => setQuickTask(e.target.value)}
            placeholder={`写下${dayLabel}最重要的一件事…`}
          />
          <button type="submit" className="th-input-pill-submit">
            <span>加入清单</span>
            <ArrowRight size={13} />
          </button>
        </form>

        {/* 每日极简共勉微标行 */}
        <button
          type="button"
          onClick={() => setQuoteOffset((v) => v + 1)}
          className="flex w-full items-center justify-between gap-2 px-1 text-left text-[12.5px] transition-opacity hover:opacity-80"
          style={{ color: 'var(--ink-2)' }}
          title="点击切换下一句共勉"
        >
          <span className="truncate">「{quote}」</span>
          <span className="th-label shrink-0 !text-[9.5px]">NEXT ↻</span>
        </button>
      </section>

      {/* 2. 三层嵌套同心发光自律环（任务 / 饮水 / 运动 + 情绪光晕） */}
      <section aria-label="当日综合自律进度环">
        <ConcentricRings
          taskPct={taskPercent}
          waterPct={waterPercent}
          workoutPct={workoutPercent}
          doneTasks={doneCount}
          totalTasks={totalCount}
          waterMl={waterTotal}
          workoutCount={doneWorkouts.length}
          onTapTask={() => navigate('/plan')}
          onTapWater={() => navigate('/discipline?tab=diet')}
          onTapWorkout={() => navigate('/discipline?tab=workout')}
        />
      </section>

      {/* 3. 水彩远山 + Sip 流动液面 4 枚典藏状态牌 + 手机端精密刻度尺 */}
      <section aria-label="今日核心状态牌">
        <CollectorCardDeck cards={collectorCards} />
      </section>

      {/* 4. 招牌旋钮胶囊快捷操作行（手机可横滑，大拇指一步直达） */}
      <section className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:flex-wrap sm:px-0">
        <button
          type="button"
          onClick={() => handleAddWater(350)}
          className="th-pill shrink-0"
        >
          <span>喝水 +350 ml</span>
          <span className="th-pill-knob">
            <Plus size={14} />
          </span>
        </button>

        <Link to="/plan" className="th-pill shrink-0">
          <span>AI 留白排程</span>
          <span className="th-pill-knob">
            <ArrowRight size={14} />
          </span>
        </Link>

        <Link to="/growth?tab=review" className="th-pill shrink-0">
          <span>3 分钟复盘</span>
          <span className="th-pill-knob">
            <ArrowRight size={14} />
          </span>
        </Link>

        {waterLogs.length > 0 && (
          <button
            type="button"
            onClick={handleUndoWater}
            className="btn-ghost shrink-0 !h-[40px] !text-[12.5px]"
          >
            <RotateCcw size={13} />
            撤销上一杯
          </button>
        )}
      </section>

      {/* 5. 下半区：当日待办精装列表 + 重要日倒计时 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 当日待办 */}
        <section className="card p-5 lg:col-span-7">
          <div className="mb-4 flex items-end justify-between gap-2">
            <div>
              <div className="th-label">
                {isTodaySelected ? 'TODAY' : selectedDate} · CHECKLIST
              </div>
              <h2 className="font-serif-editorial mt-0.5 text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                {dayLabel}待办
              </h2>
            </div>
            <Link
              to="/plan"
              className="inline-flex items-center gap-1 text-[12.5px] font-medium"
              style={{ color: 'var(--accent)' }}
            >
              全部计划与目标
              <ArrowRight size={13} />
            </Link>
          </div>

          {tasks.length === 0 ? (
            <div
              className="rounded-[18px] border border-dashed py-8 text-center text-[13px]"
              style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
            >
              {dayLabel}还没有待办，在顶部黑边胶囊输入即可秒加，或点「AI 留白排程」。
            </div>
          ) : (
            <ul className="space-y-2">
              {tasks.map((t, idx) => (
                <li
                  key={t.id}
                  className="flex items-center gap-3 rounded-[16px] border px-3.5 py-3 transition-all"
                  style={{
                    background: t.done ? 'var(--surface-2)' : 'var(--surface)',
                    borderColor: 'var(--line)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => db.tasks.update(t.id, { done: !t.done })}
                    aria-label={t.done ? '标记未完成' : '标记完成'}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all"
                    style={{
                      borderColor: t.done ? 'var(--knob-bg)' : 'var(--line-strong)',
                      background: t.done ? 'var(--knob-bg)' : 'transparent',
                      color: 'var(--knob-ink)',
                    }}
                  >
                    {t.done && <Check size={13} strokeWidth={2.8} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-[14.5px] font-medium"
                      style={{
                        color: t.done ? 'var(--muted)' : 'var(--text)',
                        textDecoration: t.done ? 'line-through' : 'none',
                      }}
                    >
                      {t.title}
                    </div>
                    {t.timeSlot && (
                      <span
                        className="font-mono-index mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          background: 'var(--knob-bg)',
                          color: 'var(--knob-ink)',
                        }}
                      >
                        {t.timeSlot}
                      </span>
                    )}
                  </div>
                  <span className="font-mono-index text-[10.5px]" style={{ color: 'var(--muted)' }}>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 重要日倒计时 */}
        <section className="card h-fit p-5 lg:col-span-5">
          <div className="mb-4 flex items-end justify-between gap-2">
            <div>
              <div className="th-label">COUNTDOWN · MILESTONES</div>
              <h2 className="font-serif-editorial mt-0.5 text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                重要日倒计时
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowCdForm((v) => !v)}
              className="btn-ghost !min-h-[32px] !px-3 !py-1 !text-[12px]"
            >
              <Plus size={13} />
              {showCdForm ? '收起' : '添加'}
            </button>
          </div>

          {showCdForm && (
            <form onSubmit={handleAddCountdown} className="card-subtle mb-3.5 space-y-2.5 p-3">
              <div className="flex gap-2">
                <select
                  value={cdEmoji}
                  onChange={(e) => setCdEmoji(e.target.value)}
                  className="input-field !w-[64px] !px-2 text-center"
                  aria-label="选择图标"
                >
                  {['🎯', '🎓', '✈️', '🎂', '🏆', '💼', '💪'].map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={cdTitle}
                  onChange={(e) => setCdTitle(e.target.value)}
                  placeholder="事件名称（如：雅思考试 / 毕业）"
                  className="input-field flex-1"
                  required
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={cdDate}
                  onChange={(e) => setCdDate(e.target.value)}
                  className="input-field flex-1"
                  required
                />
                <button type="submit" className="btn-primary shrink-0 px-4">
                  保存
                </button>
              </div>
            </form>
          )}

          {countdowns.length === 0 ? (
            <div
              className="rounded-[18px] border border-dashed py-7 text-center text-[13px]"
              style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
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
                    className="card-subtle flex items-center justify-between gap-2 px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="text-[18px]">{cd.emoji}</span>
                      <div className="min-w-0">
                        <div className="truncate text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                          {cd.title}
                        </div>
                        <div className="font-mono-index text-[11px]" style={{ color: 'var(--muted)' }}>
                          {cd.targetDate}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-serif-editorial tabular-nums text-[19px] font-semibold" style={{ color: 'var(--accent)' }}>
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
    </div>
  );
};
