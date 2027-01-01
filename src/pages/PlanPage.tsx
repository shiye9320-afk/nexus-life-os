import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  Calendar,
  Clock,
  ClipboardPaste,
} from 'lucide-react';
import { db } from '../lib/db';
import { generatePlanDraft, type PlannedTaskDraft } from '../lib/ai';
import { formatZhDate, shiftDateKey, toDateKey, uid } from '../lib/date';
import type { GoalItem, TaskCategory, TaskPriority } from '../types/models';
import { triggerHaptic } from '../lib/haptics';
import { showToast } from '../lib/toast';
import {
  classifyTaskText,
  extractSlotSortKey,
  looksLikeBulkPlanText,
  nextTaskCategory,
  TASK_CATEGORY_META,
  TASK_CATEGORY_ORDER,
} from '../lib/planImporter';
import { AiPlanImportModal } from '../components/AiPlanImportModal';

const PRIORITY_META: Record<TaskPriority, { label: string; bg: string; ink: string }> = {
  high: { label: '必做', bg: '#ff2e2e', ink: '#ffffff' },
  mid: { label: '常规', bg: '#1a56ff', ink: '#ffffff' },
  low: { label: '弹性', bg: '#ffe600', ink: '#0a0a0a' },
};

const GOAL_CAT_LABEL: Record<GoalItem['category'], string> = {
  work: '工作/求职',
  study: '学习成长',
  health: '健康自律',
  life: '生活体验',
};

const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

/** 计划与长期目标页（方案 A 瑞士网格点阵月历 + AI 自动空档排程 + 长期目标里程碑） */
export const PlanPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const today = toDateKey();
  const [dateKey, setDateKey] = useState(today);
  const [showCalendar, setShowCalendar] = useState(true);
  const [calMonth, setCalMonth] = useState(() => {
    const [y, m] = today.split('-').map(Number);
    return { year: y, month: m };
  });

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('mid');
  const [categoryDraft, setCategoryDraft] = useState<TaskCategory | 'auto'>('auto');
  const [timeSlot, setTimeSlot] = useState('');
  const [goalId, setGoalId] = useState('');
  const [activeCatFilter, setActiveCatFilter] = useState<TaskCategory | 'all'>('all');

  const [importOpen, setImportOpen] = useState(false);
  const [importInitText, setImportInitText] = useState('');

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

  // 支持从 ⌘ 快捷指令直达一键导入弹窗
  useEffect(() => {
    if (searchParams.get('import') === '1') {
      setImportInitText('');
      setImportOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { monthStart, monthEnd, calendarCells } = useMemo(() => {
    const { year, month } = calMonth;
    const mm = String(month).padStart(2, '0');
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;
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

  const tasks =
    useLiveQuery(() => db.tasks.where('date').equals(dateKey).sortBy('order'), [dateKey]) ?? [];
  const goals = useLiveQuery(() => db.goals.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const activeGoals = goals.filter((g) => g.status === 'active');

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

  const sortedTasks = useMemo(() => {
    return [...tasks].sort((a, b) => {
      const sa = extractSlotSortKey(a.timeSlot);
      const sb = extractSlotSortKey(b.timeSlot);
      if (sa !== sb) return sa.localeCompare(sb);
      return a.order - b.order;
    });
  }, [tasks]);

  const catCountMap = useMemo(() => {
    const counts: Record<TaskCategory, number> = {
      core: 0,
      growth: 0,
      fitness: 0,
      diet: 0,
      life: 0,
      review: 0,
    };
    for (const t of sortedTasks) {
      const cat = t.category ?? classifyTaskText(t.title).category;
      counts[cat] += 1;
    }
    return counts;
  }, [sortedTasks]);

  const filteredTasks = useMemo(() => {
    if (activeCatFilter === 'all') return sortedTasks;
    return sortedTasks.filter(
      (t) => (t.category ?? classifyTaskText(t.title).category) === activeCatFilter,
    );
  }, [sortedTasks, activeCatFilter]);

  const doneCount = tasks.filter((t) => t.done).length;
  const undoneCount = tasks.length - doneCount;

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = title.trim();
    if (!raw) return;

    // 防误粘：如果用户把一整段多条 AI 计划直接贴进了单行输入框，自动唤起一键导入归类
    if (looksLikeBulkPlanText(raw)) {
      setImportInitText(raw);
      setImportOpen(true);
      setTitle('');
      triggerHaptic('check');
      showToast('已识别为整段 AI 计划，已为你自动拆解归类', 'info');
      return;
    }

    // 支持单行快捷写「07:30 大声朗读」自动拆出时间
    let cleanTitle = raw;
    let cleanSlot = timeSlot.trim();
    if (!cleanSlot) {
      const m = raw.match(/^(\d{1,2})[:：](\d{2})\s+(.+)$/);
      if (m) {
        cleanSlot = `${m[1].padStart(2, '0')}:${m[2]}`;
        cleanTitle = m[3].trim();
      }
    }

    const inferred = classifyTaskText(cleanTitle);
    const finalCat: TaskCategory = categoryDraft === 'auto' ? inferred.category : categoryDraft;

    await db.tasks.add({
      id: uid('task'),
      date: dateKey,
      title: cleanTitle,
      done: false,
      priority,
      category: finalCat,
      timeSlot: cleanSlot || undefined,
      goalId: goalId || undefined,
      order: tasks.length,
      createdAt: new Date().toISOString(),
    });
    setTitle('');
    setTimeSlot('');
    triggerHaptic('check');
    showToast(`已归入「${TASK_CATEGORY_META[finalCat].short}」并添加`);
  };

  const handleTitlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (looksLikeBulkPlanText(pasted)) {
      e.preventDefault();
      setImportInitText(pasted);
      setImportOpen(true);
      triggerHaptic('check');
      showToast('检测到整段 AI 计划，已自动切入智能归类导入', 'info');
    }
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
    triggerHaptic('check');
    showToast(`已将 ${undone.length} 项未完成任务顺延至 ${nextDay}`);
  };

  const handleGenerateAiPlan = async () => {
    setAiLoading(true);
    try {
      const existingSlots = tasks.map((t) => t.timeSlot).filter((s): s is string => Boolean(s));
      const res = await generatePlanDraft(
        aiInput,
        activeGoals.map((g) => g.title),
        existingSlots,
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
        category: classifyTaskText(d.title).category,
        timeSlot: d.timeSlot,
        done: false,
        order: startOrder + idx,
        createdAt: new Date().toISOString(),
      })),
    );
    setDrafts(null);
    setAiInput('');
    setShowAi(false);
    triggerHaptic('celebrate');
    showToast(`已写入 ${drafts.length} 条已归类计划`);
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
    const target = goal.milestones.find((m) => m.id === msId);
    const nextMs = goal.milestones.map((m) => (m.id === msId ? { ...m, done: !m.done } : m));
    const allDone = nextMs.length > 0 && nextMs.every((m) => m.done);
    await db.goals.update(goal.id, {
      milestones: nextMs,
      status: allDone ? 'done' : 'active',
    });
    if (allDone) {
      triggerHaptic('celebrate');
    } else if (target && !target.done) {
      triggerHaptic('check');
    } else {
      triggerHaptic('tap');
    }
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
      {/* 头部标题 + 日期控制器 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-[28px] font-black leading-none">
          计划与{' '}
          <span className="inline-block border-[2.5px] border-[var(--border-ink)] bg-[#1a56ff] px-2 py-0.5 text-white">
            目标
          </span>
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="nb-box-sm inline-flex items-center gap-1 px-1 py-1"
            style={{ background: 'var(--surface)' }}
          >
            <button
              type="button"
              onClick={() => selectDateAndSyncMonth(shiftDateKey(dateKey, -1))}
              className="grid h-8 w-8 cursor-pointer place-items-center hover:bg-[var(--surface-2)]"
              aria-label="前一天"
            >
              <ChevronLeft size={16} strokeWidth={2.8} />
            </button>
            <button
              type="button"
              onClick={() => selectDateAndSyncMonth(today)}
              className="font-mono-index cursor-pointer px-2 text-[12.5px] font-black"
              style={{ color: dateKey === today ? '#ff2e2e' : 'var(--text)' }}
            >
              {dateKey === today ? 'TODAY · ' : ''}
              {formatZhDate(dateKey)}
            </button>
            <button
              type="button"
              onClick={() => selectDateAndSyncMonth(shiftDateKey(dateKey, 1))}
              className="grid h-8 w-8 cursor-pointer place-items-center hover:bg-[var(--surface-2)]"
              aria-label="后一天"
            >
              <ChevronRight size={16} strokeWidth={2.8} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCalendar((v) => !v)}
            aria-expanded={showCalendar}
            className="nb-btn h-[42px] bg-[#ffe600] px-3 font-mono-index text-[12px] text-black"
          >
            <Calendar size={14} strokeWidth={2.6} />
            <span>{showCalendar ? '收起月历' : '月历点阵'}</span>
          </button>
        </div>
      </div>

      {/* 方案 A 瑞士网格极简点阵月历 */}
      {showCalendar && (
        <section className="nb-box p-4 sm:p-5" aria-label="当月极简点阵月历">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="font-display text-[19px] font-black">
              {calMonth.year} 年 {calMonth.month} 月
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftCalMonth(-1)}
                aria-label="上个月"
                className="nb-btn h-8 w-8 p-0"
                style={{ background: 'var(--surface)', color: 'var(--text)' }}
              >
                <ChevronLeft size={15} strokeWidth={3} />
              </button>
              <button
                type="button"
                onClick={() => selectDateAndSyncMonth(today)}
                className="nb-btn h-8 bg-[#ffe600] px-2.5 font-mono-index text-[11px] text-black"
              >
                今月
              </button>
              <button
                type="button"
                onClick={() => shiftCalMonth(1)}
                aria-label="下个月"
                className="nb-btn h-8 w-8 p-0"
                style={{ background: 'var(--surface)', color: 'var(--text)' }}
              >
                <ChevronRight size={15} strokeWidth={3} />
              </button>
            </div>
          </div>

          <div className="mb-1.5 grid grid-cols-7 text-center">
            {WEEK_HEADERS.map((wh) => (
              <span key={wh} className="th-label py-1 !text-[10.5px]">
                {wh}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1 text-center">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-[40px]" />;
              const isSelected = cell.key === dateKey;
              const isTodayCell = cell.key === today;
              const stat = dayDotMap.get(cell.key);
              const dotColor = !stat
                ? null
                : stat.done === stat.total
                  ? isSelected
                    ? '#ffe600'
                    : '#1a56ff'
                  : stat.done > 0
                    ? '#ffe600'
                    : isSelected
                      ? '#ffffff'
                      : '#ff2e2e';

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setDateKey(cell.key)}
                  aria-label={`${cell.key}${stat ? `，共${stat.total}项任务已完成${stat.done}项` : ''}`}
                  aria-pressed={isSelected}
                  className="mx-auto flex h-[40px] w-[40px] cursor-pointer flex-col items-center justify-center border-2 transition-all active:scale-95"
                  style={{
                    background: isSelected ? '#ff2e2e' : 'transparent',
                    color: isSelected ? '#ffffff' : 'var(--text)',
                    borderColor: isSelected
                      ? 'var(--border-ink)'
                      : isTodayCell
                        ? 'var(--border-ink)'
                        : 'transparent',
                    boxShadow: isSelected ? '2px 2px 0 var(--border-ink)' : 'none',
                  }}
                >
                  <span className="font-mono-index text-[13px] font-black leading-none">
                    {cell.day}
                  </span>
                  <span className="mt-1 flex h-1.5 items-center justify-center">
                    {dotColor && (
                      <span
                        className="h-[5px] w-[5px]"
                        style={{
                          background: dotColor,
                          border: dotColor === '#ffe600' && !isSelected ? '1px solid #0a0a0a' : 'none',
                        }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t-2 pt-2.5 font-mono-index text-[10.5px] font-bold"
            style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 bg-[#1a56ff]" />
                全部完成
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 border border-black bg-[#ffe600]" />
                推进中
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 bg-[#ff2e2e]" />
                待开始
              </span>
            </div>
            <span>本月 {monthTasks.length} 项计划</span>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          {/* 包豪斯黑底高对比「AI 计划中心」：一键粘贴归类 + AI 空档排程 */}
          <section className="nb-box overflow-hidden">
            <div
              className="border-b-[3px] bg-[#0a0a0a] p-4 text-white sm:p-5"
              style={{ borderColor: 'var(--border-ink)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="border-2 border-white bg-[#ffe600] px-1.5 py-0.5 font-mono-index text-[10px] font-black text-black">
                      AI WORKBENCH
                    </span>
                    <span className="font-mono-index text-[10.5px] font-bold text-white/65">
                      0.05s 自动拆解 6 色归类
                    </span>
                  </div>
                  <div className="font-display text-[20px] font-black leading-tight text-white">
                    粘贴 AI 计划 · 一键归类排程
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap');
                      setImportInitText('');
                      setImportOpen(true);
                    }}
                    className="nb-btn !border-white !shadow-[3px_3px_0_#ffffff] bg-[#ffe600] px-3.5 py-2 font-mono-index text-[12px] text-black"
                  >
                    <ClipboardPaste size={14} strokeWidth={2.8} />
                    <span>粘贴 AI 计划</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap');
                      setShowAi((v) => !v);
                    }}
                    className="nb-btn !border-white !shadow-[3px_3px_0_#1a56ff] bg-[#1a56ff] px-3 py-2 font-mono-index text-[12px] text-white"
                  >
                    <Sparkles size={13} strokeWidth={2.8} />
                    <span>{showAi ? '收起空档' : '空档排程'}</span>
                  </button>
                </div>
              </div>

              {/* 6 色包豪斯归类色带图例 */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {TASK_CATEGORY_ORDER.map((cid) => {
                  const meta = TASK_CATEGORY_META[cid];
                  return (
                    <span
                      key={cid}
                      className="inline-flex items-center gap-1 border border-white/40 px-1.5 py-0.5 font-mono-index text-[10px] font-black"
                      style={{ background: meta.bg, color: meta.ink }}
                    >
                      {meta.short}
                    </span>
                  );
                })}
                <span className="ml-auto self-center font-mono-index text-[10px] font-bold text-white/60">
                  支持直接粘贴整段日程
                </span>
              </div>
            </div>

            {showAi && (
              <div className="space-y-3 p-4 sm:p-5">
                <textarea
                  rows={3}
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder="说说你想做的事或当前状态（如：写季度总结、英语精听 30 分钟、拉伸 15 分钟），会自动避开你当天已占用的时段…"
                  className="nb-input resize-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold" style={{ color: 'var(--muted)' }}>
                    支持本机规则兜底或「我的 → AI 接口」大模型
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateAiPlan}
                    disabled={aiLoading}
                    className="nb-btn bg-[#1a56ff] px-4 py-2 font-mono-index text-[12.5px] text-white"
                  >
                    {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    生成空档草稿
                  </button>
                </div>

                {drafts && (
                  <div
                    className="space-y-2.5 border-2 p-3.5"
                    style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
                  >
                    <div className="text-[12px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                      {draftTip}
                    </div>
                    <ul className="space-y-2">
                      {drafts.map((d, idx) => (
                        <li
                          key={idx}
                          className="flex items-center justify-between gap-2 border-2 px-3 py-2 text-[13px]"
                          style={{ background: 'var(--surface)', borderColor: 'var(--border-ink)' }}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-bold">{d.title}</span>
                            {d.timeSlot && (
                              <span className="font-mono-index ml-2 inline-flex items-center gap-1 bg-[#0a0a0a] px-2 py-0.5 text-[10.5px] font-black text-[#ffe600]">
                                <Clock size={10} />
                                {d.timeSlot}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setDrafts(drafts.filter((_, i) => i !== idx))}
                            className="p-1 opacity-55 hover:opacity-100"
                          >
                            <Trash2 size={13} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDrafts(null)}
                        className="nb-btn px-3 py-1.5 text-[12px]"
                        style={{ background: 'var(--surface)', color: 'var(--text)' }}
                      >
                        丢弃
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyDrafts}
                        className="nb-btn bg-[#ffe600] px-4 py-1.5 font-mono-index text-[12px] text-black"
                      >
                        确认写入（{drafts.length} 条）
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 行动清单 */}
          <section className="nb-box p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-[20px] font-black">行动清单</h2>
                <span className="font-mono-index text-[12px] font-bold" style={{ color: 'var(--muted)' }}>
                  {doneCount}/{tasks.length}
                </span>
              </div>
              {undoneCount > 0 && (
                <button
                  type="button"
                  onClick={handleMoveUndoneTomorrow}
                  className="nb-btn px-3 py-1.5 font-mono-index text-[11px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <ArrowRightCircle size={13} />
                  未完成顺延次日
                </button>
              )}
            </div>

            <form onSubmit={handleAddTask} className="space-y-3 pb-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onPaste={handleTitlePaste}
                  placeholder="输入任务（或直接粘贴一整段 AI 计划自动拆解）…"
                  className="nb-input flex-1"
                  required
                />
                <button
                  type="submit"
                  className="nb-btn shrink-0 bg-[#ffe600] px-4 py-2 font-mono-index text-[13px] text-black"
                >
                  +添加
                </button>
              </div>

              {/* 包豪斯硬边机械分段器：彻底告别系统原生白底下拉弹窗 */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex border-2"
                  style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
                  role="group"
                  aria-label="任务优先级"
                >
                  {(['high', 'mid', 'low'] as TaskPriority[]).map((pKey, idx) => {
                    const pm = PRIORITY_META[pKey];
                    const active = priority === pKey;
                    return (
                      <button
                        key={pKey}
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap');
                          setPriority(pKey);
                        }}
                        className="cursor-pointer px-2.5 py-1.5 font-mono-index text-[11.5px] font-black transition-colors"
                        style={{
                          background: active ? pm.bg : 'var(--surface)',
                          color: active ? pm.ink : 'var(--text)',
                          borderRight: idx < 2 ? '2px solid var(--border-ink)' : 'none',
                        }}
                      >
                        {pm.label}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  placeholder="时间 14:30"
                  className="nb-input font-mono-index !w-[112px] !py-1.5 !text-[12px]"
                />
              </div>

              {/* 分类快速选择（默认「智能自动」根据内容归类，单行紧凑排布不落单） */}
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap');
                    setCategoryDraft('auto');
                  }}
                  className="cursor-pointer border-2 px-1.5 py-0.5 font-mono-index text-[10.5px] font-black transition-all"
                  style={{
                    borderColor: 'var(--border-ink)',
                    background: categoryDraft === 'auto' ? '#0a0a0a' : 'var(--surface)',
                    color: categoryDraft === 'auto' ? '#ffe600' : 'var(--muted)',
                  }}
                >
                  ✦自动
                </button>
                {TASK_CATEGORY_ORDER.map((cid) => {
                  const meta = TASK_CATEGORY_META[cid];
                  const active = categoryDraft === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap');
                        setCategoryDraft(active ? 'auto' : cid);
                      }}
                      className="cursor-pointer border-2 px-1.5 py-0.5 font-mono-index text-[10.5px] font-black transition-all"
                      style={{
                        borderColor: 'var(--border-ink)',
                        background: active ? meta.bg : 'var(--surface)',
                        color: active ? meta.ink : 'var(--text)',
                        boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                      }}
                    >
                      {meta.short}
                    </button>
                  );
                })}
              </div>

              {/* 关联长期目标（包豪斯硬边胶囊选择，0 原生 select） */}
              {activeGoals.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono-index text-[10.5px] font-bold" style={{ color: 'var(--muted)' }}>
                    关联目标:
                  </span>
                  <button
                    type="button"
                    onClick={() => setGoalId('')}
                    className="cursor-pointer border-2 px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      borderColor: 'var(--border-ink)',
                      background: goalId === '' ? '#0a0a0a' : 'var(--surface)',
                      color: goalId === '' ? '#ffffff' : 'var(--muted)',
                    }}
                  >
                    不关联
                  </button>
                  {activeGoals.map((g) => {
                    const active = goalId === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap');
                          setGoalId(active ? '' : g.id);
                        }}
                        className="max-w-[160px] cursor-pointer truncate border-2 px-2 py-0.5 text-[11px] font-black"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: active ? '#1a56ff' : 'var(--surface)',
                          color: active ? '#ffffff' : 'var(--text)',
                        }}
                      >
                        🎯 {g.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </form>

            {/* 6 色分类筛选条 */}
            {tasks.length > 0 && (
              <div
                className="mb-3.5 flex flex-wrap items-center gap-1.5 border-y-2 py-2.5"
                style={{ borderColor: 'var(--border-ink)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap');
                    setActiveCatFilter('all');
                  }}
                  className="cursor-pointer border-2 px-2 py-0.5 font-mono-index text-[11px] font-black"
                  style={{
                    borderColor: 'var(--border-ink)',
                    background: activeCatFilter === 'all' ? '#0a0a0a' : 'var(--surface)',
                    color: activeCatFilter === 'all' ? '#ffe600' : 'var(--text)',
                  }}
                >
                  全部 {tasks.length}
                </button>
                {TASK_CATEGORY_ORDER.map((cid) => {
                  const cnt = catCountMap[cid];
                  if (cnt === 0) return null;
                  const meta = TASK_CATEGORY_META[cid];
                  const active = activeCatFilter === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap');
                        setActiveCatFilter(active ? 'all' : cid);
                      }}
                      className="cursor-pointer border-2 px-2 py-0.5 font-mono-index text-[11px] font-black transition-transform active:scale-95"
                      style={{
                        borderColor: 'var(--border-ink)',
                        background: active ? meta.bg : 'var(--surface)',
                        color: active ? meta.ink : 'var(--text)',
                        boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                      }}
                    >
                      <span
                        className="mr-1 inline-block h-2 w-2 border border-black"
                        style={{ background: meta.bg }}
                      />
                      {meta.short} {cnt}
                    </button>
                  );
                })}
              </div>
            )}

            {tasks.length === 0 ? (
              <div
                className="border-2 border-dashed py-10 text-center text-[13px] font-semibold"
                style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
              >
                这一天还是空白画布，点击上方「粘贴 AI 计划」一键铺满全天，或手动添加任务。
              </div>
            ) : (
              <ul className="space-y-2.5">
                {filteredTasks.map((t) => {
                  const pm = PRIORITY_META[t.priority];
                  const catId = t.category ?? classifyTaskText(t.title).category;
                  const catMeta = TASK_CATEGORY_META[catId];
                  const linkedGoal = goals.find((g) => g.id === t.goalId);
                  return (
                    <li
                      key={t.id}
                      className="nb-box-sm flex items-center gap-3 px-3.5 py-3 transition-all"
                      style={{
                        background: t.done ? 'var(--surface-2)' : 'var(--surface)',
                        borderLeftWidth: '6px',
                        borderLeftColor: t.done ? 'var(--muted)' : catMeta.stripe,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(!t.done ? 'check' : 'tap');
                          db.tasks.update(t.id, { done: !t.done });
                        }}
                        className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center border-2 transition-all"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: t.done ? '#1a56ff' : 'var(--surface)',
                          color: '#ffffff',
                        }}
                        aria-label={t.done ? '取消完成' : '完成任务'}
                      >
                        {t.done && <Check size={14} strokeWidth={3} />}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[14px] font-bold"
                          style={{
                            color: t.done ? 'var(--muted)' : 'var(--text)',
                            textDecoration: t.done ? 'line-through' : 'none',
                          }}
                        >
                          {t.title}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          {t.timeSlot && (
                            <span
                              className="font-mono-index inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-black"
                              style={{
                                background: t.done ? 'var(--surface-3)' : '#0a0a0a',
                                color: t.done ? 'var(--muted)' : '#ffe600',
                              }}
                            >
                              <Clock size={10} />
                              {t.timeSlot}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const nextCat = nextTaskCategory(catId);
                              triggerHaptic('tap');
                              db.tasks.update(t.id, { category: nextCat });
                              showToast(`已切换分类至「${TASK_CATEGORY_META[nextCat].label}」`, 'info');
                            }}
                            title="点击原地切换分类"
                            className="cursor-pointer border-2 border-[var(--border-ink)] px-1.5 py-0.5 font-mono-index text-[10px] font-black transition-transform active:scale-95"
                            style={{ background: catMeta.bg, color: catMeta.ink }}
                          >
                            {catMeta.short}
                          </button>
                          <span
                            className="border border-[var(--border-ink)] px-1.5 py-0.5 font-mono-index text-[9.5px] font-black"
                            style={{
                              background: t.priority === 'high' ? pm.bg : 'var(--surface-2)',
                              color: t.priority === 'high' ? pm.ink : 'var(--muted)',
                            }}
                          >
                            {pm.label}
                          </span>
                          {linkedGoal && (
                            <span className="font-bold text-[#1a56ff]">🎯 {linkedGoal.title}</span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('warn');
                          db.tasks.delete(t.id);
                        }}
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
        <section className="nb-box h-fit p-4 sm:p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-[20px] font-black">长期目标</h2>
            <button
              type="button"
              onClick={() => setShowGoalForm((v) => !v)}
              className="nb-btn bg-[#ffe600] px-3 py-1.5 font-mono-index text-[11.5px] text-black"
            >
              <Plus size={13} strokeWidth={3} />
              {showGoalForm ? '收起' : '新建'}
            </button>
          </div>

          {showGoalForm && (
            <form
              onSubmit={handleAddGoal}
              className="mb-4 space-y-2.5 border-2 p-3"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              <input
                type="text"
                value={gTitle}
                onChange={(e) => setGTitle(e.target.value)}
                placeholder="目标名称（如：雅思 7.0 / 减脂 5kg）"
                className="nb-input"
                required
              />
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="长期目标分类">
                {(Object.entries(GOAL_CAT_LABEL) as Array<[GoalItem['category'], string]>).map(
                  ([k, v]) => {
                    const active = gCat === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap');
                          setGCat(k);
                        }}
                        className="cursor-pointer border-2 py-1.5 font-mono-index text-[11.5px] font-black transition-all"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: active ? '#ffe600' : 'var(--surface)',
                          color: active ? '#0a0a0a' : 'var(--text)',
                          boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                        }}
                      >
                        {v}
                      </button>
                    );
                  },
                )}
              </div>
              <input
                type="date"
                value={gDeadline}
                onChange={(e) => setGDeadline(e.target.value)}
                className="nb-input !py-2 !text-[12.5px]"
              />
              <button type="submit" className="nb-btn w-full bg-[#1a56ff] py-2 text-[13px] text-white">
                创建长期目标
              </button>
            </form>
          )}

          {goals.length === 0 ? (
            <div
              className="border-2 border-dashed py-8 text-center text-[13px] font-semibold"
              style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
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
                  <div key={g.id} className="nb-box-sm p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="nb-tag bg-[#0a0a0a] text-[#ffe600]">
                            N° {String(gi + 1).padStart(2, '0')}
                          </span>
                          <span className="nb-tag bg-[#1a56ff] text-white">
                            {GOAL_CAT_LABEL[g.category]}
                          </span>
                          {g.deadline && (
                            <span className="font-mono-index text-[10.5px] font-bold" style={{ color: 'var(--muted)' }}>
                              {g.deadline}
                            </span>
                          )}
                        </div>
                        <div className="font-display mt-2 text-[16px] font-black">{g.title}</div>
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
                        <div
                          className="h-2.5 flex-1 border-2"
                          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
                        >
                          <div className="h-full bg-[#1a56ff] transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="font-mono-index text-[11px] font-black">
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
                            className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center border-2"
                            style={{
                              borderColor: 'var(--border-ink)',
                              background: m.done ? '#1a56ff' : 'var(--surface)',
                              color: '#fff',
                            }}
                          >
                            {m.done && <Check size={10} strokeWidth={3} />}
                          </button>
                          <span
                            className="min-w-0 flex-1 truncate font-semibold"
                            style={{
                              color: m.done ? 'var(--muted)' : 'var(--text)',
                              textDecoration: m.done ? 'line-through' : 'none',
                            }}
                          >
                            {m.title}
                          </span>
                          {!m.done && (
                            <button
                              type="button"
                              onClick={() => handlePushMilestoneToDay(g, m.title)}
                              className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-mono-index text-[10.5px] font-black text-[#ff2e2e] hover:underline"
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
                      className="nb-input mt-3 !py-1.5 !text-[12px]"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      {/* 包豪斯 AI 计划一键粘贴导入与归类预览弹窗 */}
      <AiPlanImportModal
        open={importOpen}
        defaultDateKey={dateKey}
        initialText={importInitText}
        onClose={() => {
          setImportOpen(false);
          setImportInitText('');
        }}
        onImported={(importedDate) => {
          selectDateAndSyncMonth(importedDate);
          setActiveCatFilter('all');
        }}
      />
    </div>
  );
};
