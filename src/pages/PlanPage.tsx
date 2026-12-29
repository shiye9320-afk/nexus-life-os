import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Sparkles,
  Plus,
  Check,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ArrowRightCircle,
  Loader2,
  CornerDownRight,
  ArrowRight,
  Calendar,
  Clock,
} from 'lucide-react';
import { db } from '../lib/db';
import { generatePlanDraft, type PlannedTaskDraft } from '../lib/ai';
import { formatZhDate, shiftDateKey, toDateKey, uid } from '../lib/date';
import type { GoalItem, TaskPriority } from '../types/models';
import { showToast } from '../lib/toast';

const PRIORITY_META: Record<TaskPriority, { label: string; color: string; bg: string }> = {
  high: { label: '核心', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  mid: { label: '常规', color: 'var(--secondary)', bg: 'var(--secondary-soft)' },
  low: { label: '弹性', color: 'var(--muted)', bg: 'var(--surface-2)' },
};

const GOAL_CAT_LABEL: Record<GoalItem['category'], string> = {
  work: '工作/求职',
  study: '学习成长',
  health: '健康自律',
  life: '生活体验',
};

const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

/** 计划与长期目标页（Nixtio 无网格极简月历点阵 + 深墨时间胶囊 + AI 排程 + 里程碑拆解） */
export const PlanPage: React.FC = () => {
  const today = toDateKey();
  const [dateKey, setDateKey] = useState(today);
  const [showCalendar, setShowCalendar] = useState(true);
  const [calMonth, setCalMonth] = useState(() => {
    const [y, m] = today.split('-').map(Number);
    return { year: y, month: m };
  });

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('mid');
  const [timeSlot, setTimeSlot] = useState('');
  const [goalId, setGoalId] = useState('');

  const [showAi, setShowAi] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [drafts, setDrafts] = useState<PlannedTaskDraft[] | null>(null);
  const [draftTip, setDraftTip] = useState('');

  const [showGoalForm, setShowGoalForm] = useState(false);
  const [gTitle, setGTitle] = useState('');
  const [gCat, setGCat] = useState<GoalItem['category']>('study');
  const [gDeadline, setGDeadline] = useState('');
  const [milestoneInputs, setMilestoneInputs] = useState<Record<string, string>>({});

  // 月历起止键与矩阵生成
  const { monthStart, monthEnd, calendarCells } = useMemo(() => {
    const { year, month } = calMonth;
    const mm = String(month).padStart(2, '0');
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7; // 周一 = 0
    const cells: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        key: `${year}-${mm}-${String(d).padStart(2, '0')}`,
        day: d,
      });
    }
    return {
      monthStart: `${year}-${mm}-01`,
      monthEnd: `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`,
      calendarCells: cells,
    };
  }, [calMonth]);

  const monthTasks =
    useLiveQuery(
      () => db.tasks.where('date').between(monthStart, monthEnd, true, true).toArray(),
      [monthStart, monthEnd],
    ) ?? [];

  const tasks = useLiveQuery(() => db.tasks.where('date').equals(dateKey).sortBy('order'), [dateKey]) ?? [];
  const goals = useLiveQuery(() => db.goals.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const activeGoals = goals.filter((g) => g.status === 'active');

  // 计算当月每日任务完成状态点（allDone | partial | pending）
  const dayDotMap = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const t of monthTasks) {
      const cur = map.get(t.date) ?? { total: 0, done: 0 };
      cur.total += 1;
      if (t.done) cur.done += 1;
      map.set(t.date, cur);
    }
    return map;
  }, [monthTasks]);

  const selectDateAndSyncMonth = (nextKey: string) => {
    setDateKey(nextKey);
    const [y, m] = nextKey.split('-').map(Number);
    if (y && m) setCalMonth({ year: y, month: m });
  };

  const shiftCalMonth = (delta: number) => {
    setCalMonth(({ year, month }) => {
      const dt = new Date(year, month - 1 + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() + 1 };
    });
  };

  const doneCount = tasks.filter((t) => t.done).length;
  const undoneCount = tasks.length - doneCount;

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await db.tasks.add({
      id: uid('task'),
      date: dateKey,
      title: title.trim(),
      done: false,
      priority,
      timeSlot: timeSlot.trim() || undefined,
      goalId: goalId || undefined,
      order: tasks.length,
      createdAt: new Date().toISOString(),
    });
    setTitle('');
    setTimeSlot('');
    showToast('任务已添加');
  };

  const handleMoveUndoneTomorrow = async () => {
    const undone = tasks.filter((t) => !t.done);
    if (undone.length === 0) return;
    const nextDay = shiftDateKey(dateKey, 1);
    const existingNext = await db.tasks.where('date').equals(nextDay).count();
    await db.tasks.bulkAdd(
      undone.map((t, i) => ({
        ...t,
        id: uid('task'),
        date: nextDay,
        order: existingNext + i,
        createdAt: new Date().toISOString(),
      })),
    );
    showToast(`已将 ${undone.length} 项未完成任务顺延至 ${nextDay}`);
  };

  const handleGenerateAiPlan = async () => {
    setAiLoading(true);
    try {
      const res = await generatePlanDraft(
        aiInput,
        activeGoals.map((g) => g.title),
      );
      setDrafts(res.tasks);
      setDraftTip(res.tip);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '生成失败', 'err');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyDrafts = async () => {
    if (!drafts || drafts.length === 0) return;
    const startOrder = tasks.length;
    await db.tasks.bulkAdd(
      drafts.map((d, idx) => ({
        id: uid('task'),
        date: dateKey,
        title: d.title,
        priority: d.priority,
        timeSlot: d.timeSlot,
        done: false,
        order: startOrder + idx,
        createdAt: new Date().toISOString(),
      })),
    );
    setDrafts(null);
    setAiInput('');
    setShowAi(false);
    showToast(`已写入 ${drafts.length} 条计划`);
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gTitle.trim()) return;
    await db.goals.add({
      id: uid('goal'),
      title: gTitle.trim(),
      category: gCat,
      deadline: gDeadline || undefined,
      status: 'active',
      milestones: [],
      createdAt: new Date().toISOString(),
    });
    setGTitle('');
    setGDeadline('');
    setShowGoalForm(false);
    showToast('长期目标已创建');
  };

  const handleAddMilestone = async (goal: GoalItem) => {
    const text = (milestoneInputs[goal.id] ?? '').trim();
    if (!text) return;
    await db.goals.update(goal.id, {
      milestones: [...goal.milestones, { id: uid('ms'), title: text, done: false }],
    });
    setMilestoneInputs((prev) => ({ ...prev, [goal.id]: '' }));
  };

  const handleToggleMilestone = async (goal: GoalItem, msId: string) => {
    const nextMs = goal.milestones.map((m) => (m.id === msId ? { ...m, done: !m.done } : m));
    const allDone = nextMs.length > 0 && nextMs.every((m) => m.done);
    await db.goals.update(goal.id, {
      milestones: nextMs,
      status: allDone ? 'done' : 'active',
    });
  };

  const handlePushMilestoneToDay = async (goal: GoalItem, msTitle: string) => {
    await db.tasks.add({
      id: uid('task'),
      date: dateKey,
      title: msTitle,
      done: false,
      priority: 'high',
      goalId: goal.id,
      order: tasks.length,
      createdAt: new Date().toISOString(),
    });
    showToast(`已转入 ${dateKey === today ? '今日' : dateKey} 核心任务`);
  };

  return (
    <div className="fade-up space-y-5">
      {/* 居中式编辑感头部 + 日期胶囊切换 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="th-label">SCHEDULE &amp; GOALS</div>
          <h1 className="font-serif-editorial mt-1 text-[26px] font-semibold" style={{ color: 'var(--text)' }}>
            计划与目标
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1 rounded-full border px-1.5 py-1"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
          >
            <button
              type="button"
              onClick={() => selectDateAndSyncMonth(shiftDateKey(dateKey, -1))}
              className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--surface-2)]"
              aria-label="前一天"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() => selectDateAndSyncMonth(today)}
              className="font-serif-editorial px-2 text-[13.5px] font-semibold"
              style={{ color: dateKey === today ? 'var(--accent)' : 'var(--text)' }}
            >
              {dateKey === today ? '今天 · ' : ''}
              {formatZhDate(dateKey)}
            </button>
            <button
              type="button"
              onClick={() => selectDateAndSyncMonth(shiftDateKey(dateKey, 1))}
              className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--surface-2)]"
              aria-label="后一天"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCalendar((v) => !v)}
            aria-expanded={showCalendar}
            className="btn-ghost !min-h-[40px] !px-3.5 !text-[12.5px]"
          >
            <Calendar size={14} style={{ color: 'var(--accent)' }} />
            <span>{showCalendar ? '收起月历' : '月历点阵'}</span>
          </button>
        </div>
      </div>

      {/* Nixtio 极简无网格月历点阵 */}
      {showCalendar && (
        <section className="card p-4 sm:p-5" aria-label="当月极简点阵月历">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="th-label">CALENDAR MATRIX</div>
              <div className="font-serif-editorial mt-0.5 text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
                {calMonth.year} 年 {calMonth.month} 月
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftCalMonth(-1)}
                aria-label="上个月"
                className="grid h-8 w-8 place-items-center rounded-full border transition-colors hover:bg-[var(--surface-2)]"
                style={{ borderColor: 'var(--line)' }}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => selectDateAndSyncMonth(today)}
                className="btn-ghost !min-h-[32px] !px-2.5 !py-1 !text-[11.5px]"
              >
                今月
              </button>
              <button
                type="button"
                onClick={() => shiftCalMonth(1)}
                aria-label="下个月"
                className="grid h-8 w-8 place-items-center rounded-full border transition-colors hover:bg-[var(--surface-2)]"
                style={{ borderColor: 'var(--line)' }}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          {/* 周一至周日极简字标 */}
          <div className="mb-1.5 grid grid-cols-7 text-center">
            {WEEK_HEADERS.map((wh) => (
              <span key={wh} className="th-label py-1 !text-[10px]">
                {wh}
              </span>
            ))}
          </div>

          {/* 无边框高呼吸感日期点阵 */}
          <div className="grid grid-cols-7 gap-y-1 text-center">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-[42px]" />;
              const isSelected = cell.key === dateKey;
              const isTodayCell = cell.key === today;
              const stat = dayDotMap.get(cell.key);
              const dotColor = !stat
                ? null
                : stat.done === stat.total
                  ? isSelected
                    ? '#9ce08b'
                    : 'var(--ok)'
                  : stat.done > 0
                    ? isSelected
                      ? '#f3c49d'
                      : 'var(--warn)'
                    : isSelected
                      ? '#ffb29b'
                      : 'var(--accent)';

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setDateKey(cell.key)}
                  aria-label={`${cell.key}${stat ? `，共${stat.total}项任务已完成${stat.done}项` : ''}`}
                  aria-pressed={isSelected}
                  className="mx-auto flex h-[42px] w-[42px] flex-col items-center justify-center rounded-full transition-all active:scale-95"
                  style={{
                    background: isSelected ? 'var(--knob-bg)' : 'transparent',
                    color: isSelected ? 'var(--knob-ink)' : 'var(--text)',
                    border:
                      isTodayCell && !isSelected
                        ? '1.5px solid var(--accent)'
                        : '1.5px solid transparent',
                  }}
                >
                  <span className="font-mono-index text-[13px] font-semibold leading-none">
                    {cell.day}
                  </span>
                  <span className="mt-1 flex h-1.5 items-center justify-center">
                    {dotColor && (
                      <span
                        className="h-[4.5px] w-[4.5px] rounded-full"
                        style={{ background: dotColor }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11px]"
            style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--ok)' }} />
                全部完成
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--warn)' }} />
                推进中
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} />
                待开始
              </span>
            </div>
            <span className="font-mono-index">本月 {monthTasks.length} 项计划</span>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {/* AI 留白排程卡 */}
          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="th-label">AI PLANNER</div>
                <div className="font-serif-editorial mt-0.5 text-[17px] font-semibold" style={{ color: 'var(--text)' }}>
                  AI 留白排程助手
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAi((v) => !v)}
                className="th-pill !h-[36px] !text-[12.5px]"
              >
                <span>{showAi ? '收起面板' : '一键排程'}</span>
                <span className="th-pill-knob !h-[26px] !w-[26px]">
                  <Sparkles size={13} />
                </span>
              </button>
            </div>

            {showAi && (
              <div className="mt-4 space-y-3">
                <textarea
                  rows={3}
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder="说说你今天的状态、想做的事或空档时间（例如：上午写方案、下午复习英语、晚上拉伸 15 分钟）…"
                  className="input-field resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
                    先预览草稿，你确认后才写入列表
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateAiPlan}
                    disabled={aiLoading}
                    className="btn-primary !min-h-[38px] !text-[13px]"
                  >
                    {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    生成计划草稿
                  </button>
                </div>

                {drafts && (
                  <div className="card-subtle space-y-2.5 p-3.5">
                    <div className="text-[12px]" style={{ color: 'var(--ink-2)' }}>
                      {draftTip}
                    </div>
                    <ul className="space-y-1.5">
                      {drafts.map((d, idx) => (
                        <li
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-[13px]"
                          style={{ background: 'var(--surface)' }}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-medium" style={{ color: 'var(--text)' }}>
                              {d.title}
                            </span>
                            {d.timeSlot && (
                              <span
                                className="font-mono-index ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                                style={{ background: 'var(--knob-bg)', color: 'var(--knob-ink)' }}
                              >
                                <Clock size={10} />
                                {d.timeSlot}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setDrafts(drafts.filter((_, i) => i !== idx))}
                            className="p-1 opacity-55 hover:opacity-100"
                            style={{ color: 'var(--muted)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-2 pt-1">
                      <button type="button" onClick={() => setDrafts(null)} className="btn-ghost">
                        丢弃
                      </button>
                      <button type="button" onClick={handleApplyDrafts} className="btn-primary !min-h-[36px] !text-[13px]">
                        确认写入（{drafts.length} 条）
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 行动清单 */}
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="th-label">ACTION LIST · {doneCount}/{tasks.length}</div>
                <h2 className="font-serif-editorial mt-0.5 text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                  行动清单
                </h2>
              </div>
              {undoneCount > 0 && (
                <button
                  type="button"
                  onClick={handleMoveUndoneTomorrow}
                  className="btn-ghost !min-h-[32px] !px-3 !py-1 !text-[12px]"
                >
                  <ArrowRightCircle size={13} />
                  未完成顺延次日
                </button>
              )}
            </div>

            <form onSubmit={handleAddTask} className="space-y-2.5 pb-4">
              <div className="th-input-pill">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="输入具体可执行的任务…"
                  required
                />
                <button type="submit" className="th-input-pill-submit">
                  <span>添加</span>
                  <ArrowRight size={13} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="input-field !w-auto !rounded-full !py-1.5 !text-[12px]"
                  aria-label="优先级"
                >
                  <option value="high">核心优先</option>
                  <option value="mid">常规事项</option>
                  <option value="low">弹性事项</option>
                </select>
                <input
                  type="text"
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  placeholder="时段（如 14:00）"
                  className="input-field !w-[132px] !rounded-full !py-1.5 !text-[12px]"
                />
                {activeGoals.length > 0 && (
                  <select
                    value={goalId}
                    onChange={(e) => setGoalId(e.target.value)}
                    className="input-field !w-auto max-w-[155px] !rounded-full !py-1.5 !text-[12px]"
                    aria-label="关联长期目标"
                  >
                    <option value="">不关联目标</option>
                    {activeGoals.map((g) => (
                      <option key={g.id} value={g.id}>
                        🎯 {g.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </form>

            {tasks.length === 0 ? (
              <div
                className="rounded-[18px] border border-dashed py-10 text-center text-[13px]"
                style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
              >
                这一天还是空白画布，添加 1~3 件真正想推动的事吧。
              </div>
            ) : (
              <ul className="space-y-2">
                {tasks.map((t) => {
                  const pm = PRIORITY_META[t.priority];
                  const linkedGoal = goals.find((g) => g.id === t.goalId);
                  return (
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
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all"
                        style={{
                          borderColor: t.done ? 'var(--knob-bg)' : 'var(--line-strong)',
                          background: t.done ? 'var(--knob-bg)' : 'transparent',
                          color: 'var(--knob-ink)',
                        }}
                        aria-label={t.done ? '取消完成' : '完成任务'}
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
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className="rounded-full px-2 py-0.5 font-semibold"
                            style={{ background: pm.bg, color: pm.color }}
                          >
                            {pm.label}
                          </span>
                          {t.timeSlot && (
                            <span
                              className="font-mono-index inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                background: t.done ? 'var(--surface-3)' : 'var(--knob-bg)',
                                color: t.done ? 'var(--muted)' : 'var(--knob-ink)',
                              }}
                            >
                              <Clock size={10} />
                              {t.timeSlot}
                            </span>
                          )}
                          {linkedGoal && (
                            <span style={{ color: 'var(--secondary)' }}>🎯 {linkedGoal.title}</span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => db.tasks.delete(t.id)}
                        className="p-1.5 opacity-45 transition-opacity hover:opacity-100"
                        style={{ color: 'var(--muted)' }}
                        aria-label="删除任务"
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* 右列：长期目标 */}
        <section className="card h-fit p-5 lg:col-span-5">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <div className="th-label">LONG-TERM · GOALS</div>
              <h2 className="font-serif-editorial mt-0.5 text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                长期目标
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowGoalForm((v) => !v)}
              className="btn-ghost !min-h-[32px] !px-3 !py-1 !text-[12px]"
            >
              <Plus size={13} />
              {showGoalForm ? '收起' : '新建'}
            </button>
          </div>

          {showGoalForm && (
            <form onSubmit={handleAddGoal} className="card-subtle mb-4 space-y-2.5 p-3">
              <input
                type="text"
                value={gTitle}
                onChange={(e) => setGTitle(e.target.value)}
                placeholder="目标名称（如：雅思 7.0 / 减脂 5kg）"
                className="input-field !bg-[var(--surface)]"
                required
              />
              <div className="flex gap-2">
                <select
                  value={gCat}
                  onChange={(e) => setGCat(e.target.value as GoalItem['category'])}
                  className="input-field flex-1 !py-2 !text-[12.5px]"
                >
                  {Object.entries(GOAL_CAT_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={gDeadline}
                  onChange={(e) => setGDeadline(e.target.value)}
                  className="input-field flex-1 !py-2 !text-[12.5px]"
                />
              </div>
              <button type="submit" className="btn-primary w-full !text-[13px]">
                创建长期目标
              </button>
            </form>
          )}

          {goals.length === 0 ? (
            <div
              className="rounded-[18px] border border-dashed py-8 text-center text-[13px]"
              style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
            >
              还没有长期目标。拆成 3~5 个阶段里程碑，每天推进一步。
            </div>
          ) : (
            <div className="space-y-3">
              {goals.map((g, gi) => {
                const msDone = g.milestones.filter((m) => m.done).length;
                const msTotal = g.milestones.length;
                const pct = msTotal > 0 ? Math.round((msDone / msTotal) * 100) : 0;

                return (
                  <div key={g.id} className="card-subtle p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="th-label !text-[9.5px]">
                            N° {String(gi + 1).padStart(2, '0')}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                            style={{ background: 'var(--secondary-soft)', color: 'var(--secondary)' }}
                          >
                            {GOAL_CAT_LABEL[g.category]}
                          </span>
                          {g.deadline && (
                            <span className="font-mono-index text-[10.5px]" style={{ color: 'var(--muted)' }}>
                              {g.deadline}
                            </span>
                          )}
                        </div>
                        <div className="font-serif-editorial mt-1.5 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                          {g.title}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => db.goals.delete(g.id)}
                        className="p-1 opacity-45 hover:opacity-100"
                        style={{ color: 'var(--muted)' }}
                        aria-label="删除目标"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {msTotal > 0 && (
                      <div className="mt-2.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, background: 'var(--secondary)' }}
                          />
                        </div>
                        <span className="font-mono-index text-[11px]" style={{ color: 'var(--muted)' }}>
                          {msDone}/{msTotal}
                        </span>
                      </div>
                    )}

                    <ul className="mt-3 space-y-2">
                      {g.milestones.map((m) => (
                        <li key={m.id} className="flex items-center gap-2 text-[13px]">
                          <button
                            type="button"
                            onClick={() => handleToggleMilestone(g, m.id)}
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                            style={{
                              borderColor: m.done ? 'var(--secondary)' : 'var(--line-strong)',
                              background: m.done ? 'var(--secondary)' : 'transparent',
                              color: '#fff',
                            }}
                          >
                            {m.done && <Check size={10} strokeWidth={3} />}
                          </button>
                          <span
                            className="min-w-0 flex-1 truncate"
                            style={{
                              color: m.done ? 'var(--muted)' : 'var(--ink-2)',
                              textDecoration: m.done ? 'line-through' : 'none',
                            }}
                          >
                            {m.title}
                          </span>
                          {!m.done && (
                            <button
                              type="button"
                              onClick={() => handlePushMilestoneToDay(g, m.title)}
                              className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium hover:underline"
                              style={{ color: 'var(--accent)' }}
                            >
                              <CornerDownRight size={11} />
                              加入日程
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>

                    <input
                      type="text"
                      value={milestoneInputs[g.id] ?? ''}
                      onChange={(e) =>
                        setMilestoneInputs((prev) => ({ ...prev, [g.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddMilestone(g);
                        }
                      }}
                      placeholder="+ 添加阶段里程碑，回车保存"
                      className="input-field mt-3 !rounded-full !bg-[var(--surface)] !py-1.5 !text-[12.5px]"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
