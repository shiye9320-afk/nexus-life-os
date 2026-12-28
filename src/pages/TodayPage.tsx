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
  formatZhDate,
  getGreeting,
  getLunarText,
  getQuoteForDate,
  nowTimeStr,
  toDateKey,
  toMonthKey,
  uid,
} from '../lib/date';
import type { UserTargets } from '../types/models';
import { CollectorCardDeck, type CollectorCardData } from '../components/CollectorCardDeck';
import { showToast } from '../lib/toast';

/** 今日总览（手机端优先：人文衬线卷首 + 胶囊快录 + 4 枚水彩远山典藏状态牌 + 旋钮快捷操作 + 待办与倒计时） */
export const TodayPage: React.FC = () => {
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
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
  const monthKey = toMonthKey(now);
  const lunar = getLunarText(now);
  const greeting = getGreeting(now);
  const quote = getQuoteForDate(today, quoteOffset);

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).sortBy('order'), [today]) ?? [];
  const waterLogs = useLiveQuery(() => db.waterLogs.where('date').equals(today).toArray(), [today]) ?? [];
  const workouts = useLiveQuery(() => db.workouts.where('date').equals(today).toArray(), [today]) ?? [];
  const allTxs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const countdowns = useLiveQuery(() => db.countdowns.orderBy('targetDate').toArray(), []) ?? [];

  const doneCount = tasks.filter((t) => t.done).length;
  const totalCount = tasks.length;
  const taskPercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const waterTotal = waterLogs.reduce((s, x) => s + x.amount, 0);
  const waterPercent = Math.min(100, Math.round((waterTotal / Math.max(1, targets.waterGoalMl)) * 100));

  const doneWorkouts = workouts.filter((w) => w.done);
  const workoutMins = doneWorkouts.reduce((s, w) => s + w.durationMin, 0);

  const todayExpense = allTxs
    .filter((tx) => tx.date === today && tx.type === 'expense')
    .reduce((s, x) => s + x.amount, 0);
  const monthExpense = allTxs
    .filter((tx) => tx.date.startsWith(monthKey) && tx.type === 'expense')
    .reduce((s, x) => s + x.amount, 0);
  const budgetLeft = targets.monthlyBudget - monthExpense;

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTask.trim();
    if (!title) return;
    await db.tasks.add({
      id: uid('task'),
      date: today,
      title,
      done: false,
      priority: 'mid',
      order: tasks.length,
      createdAt: new Date().toISOString(),
    });
    setQuickTask('');
    showToast('已加入今日清单');
  };

  const handleAddWater = async (amount: number) => {
    await db.waterLogs.add({
      id: uid('water'),
      date: today,
      amount,
      time: nowTimeStr(),
    });
    showToast(`饮水 +${amount} ml`);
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

  // 4 枚水彩远山典藏状态牌数据
  const collectorCards: CollectorCardData[] = [
    {
      index: '01',
      englishTag: 'TASKS',
      title: '今日行动进度',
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
      subtitle: `今日目标 ${targets.waterGoalMl} ml · 达成 ${waterPercent}%`,
      statusText: waterPercent >= 100 ? '已达标' : `已喝 ${waterLogs.length} 杯`,
      statusActive: waterTotal > 0,
      bigValue: `${waterTotal}`,
      unit: 'ml',
      footHint:
        waterTotal >= targets.waterGoalMl
          ? '水分补给充足，继续保持'
          : `距离目标还差 ${Math.max(0, targets.waterGoalMl - waterTotal)} ml`,
      palette: 'mist',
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
      subtitle: `今日支出 ¥${todayExpense.toFixed(todayExpense % 1 === 0 ? 0 : 1)}`,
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
    <div className="fade-up space-y-6">
      {/* 1. 卷首人文排版：日期农历 + 衬线大标题 + 精密时钟 + 每日共勉 */}
      <section className="space-y-4 pt-1">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="th-label flex flex-wrap items-center gap-1.5">
              <span>{formatZhDate(today)}</span>
              {lunar && (
                <>
                  <span>·</span>
                  <span>{lunar}</span>
                </>
              )}
            </div>
            <h1
              className="font-serif-editorial mt-1.5 text-[26px] font-semibold leading-tight sm:text-[34px]"
              style={{ color: 'var(--text)' }}
            >
              {greeting}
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

        {/* 招牌黑边大圆角胶囊快录条（1 秒记今日任务） */}
        <form onSubmit={handleQuickAddTask} className="th-input-pill">
          <Sparkles size={16} className="shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            type="text"
            value={quickTask}
            onChange={(e) => setQuickTask(e.target.value)}
            placeholder="写下今天最重要的一件事…"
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

      {/* 2. 水彩远山 4 枚典藏状态牌 + 手机端精密刻度尺 */}
      <section aria-label="今日核心状态牌">
        <CollectorCardDeck cards={collectorCards} />
      </section>

      {/* 3. 招牌旋钮胶囊快捷操作行（手机可横滑，大拇指一步直达） */}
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

      {/* 4. 下半区：今日待办精装列表 + 重要日倒计时 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 今日待办 */}
        <section className="card p-5 lg:col-span-7">
          <div className="mb-4 flex items-end justify-between gap-2">
            <div>
              <div className="th-label">TODAY · CHECKLIST</div>
              <h2 className="font-serif-editorial mt-0.5 text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                今日待办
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
              今天还没有待办，在顶部黑边胶囊输入即可秒加，或点「AI 留白排程」。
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
                      <div className="font-mono-index mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>
                        {t.timeSlot}
                      </div>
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
