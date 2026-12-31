import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Search,
  Trash2,
  Sparkles,
  Loader2,
  Save,
  ArrowRightCircle,
  ChevronLeft,
  ChevronRight,
  Zap,
  Check,
} from 'lucide-react';
import { db, DEFAULT_TARGETS } from '../lib/db';
import { generateReviewInsight } from '../lib/ai';
import { formatZhDate, shiftDateKey, toDateKey, uid } from '../lib/date';
import { triggerHaptic } from '../lib/haptics';
import type { NoteType, UserTargets } from '../types/models';
import { showToast } from '../lib/toast';

type GrowthTab = 'review' | 'notes';

const NOTE_TYPES: Record<NoteType, { label: string; bg: string; ink: string }> = {
  idea: { label: '灵感', bg: '#ffe600', ink: '#0a0a0a' },
  study: { label: '学习', bg: '#1a56ff', ink: '#ffffff' },
  memo: { label: '备忘', bg: '#ff2e2e', ink: '#ffffff' },
  mood: { label: '随笔', bg: '#0a0a0a', ink: '#ffe600' },
};

const MOODS = [
  { v: 1, emoji: '😫', label: '疲惫 😫' },
  { v: 2, emoji: '😕', label: '低落 😕' },
  { v: 3, emoji: '😐', label: '平稳 😐' },
  { v: 4, emoji: '🙂', label: '不错 🙂' },
  { v: 5, emoji: '😄', label: '高能 😄' },
];

interface QuickReviewTagMeta {
  id: string;
  label: string;
  tone: 'positive' | 'caution';
  bg: string;
  ink: string;
}

const QUICK_REVIEW_TAGS: QuickReviewTagMeta[] = [
  { id: '🏋️ 泵感拉满', label: '🏋️ 泵感拉满', tone: 'positive', bg: '#ffe600', ink: '#0a0a0a' },
  { id: '💧 饮水达标', label: '💧 饮水达标', tone: 'positive', bg: '#1a56ff', ink: '#ffffff' },
  { id: '🔥 效率极高', label: '🔥 效率极高', tone: 'positive', bg: '#ffe600', ink: '#0a0a0a' },
  { id: '⚡ 状态拉满', label: '⚡ 状态拉满', tone: 'positive', bg: '#ffe600', ink: '#0a0a0a' },
  { id: '📚 专注学习', label: '📚 专注学习', tone: 'positive', bg: '#1a56ff', ink: '#ffffff' },
  { id: '🥗 饮食干净', label: '🥗 饮食干净', tone: 'positive', bg: '#00b35c', ink: '#ffffff' },
  { id: '🧘 心态稳住', label: '🧘 心态稳住', tone: 'positive', bg: '#00b35c', ink: '#ffffff' },
  { id: '🌅 早起成功', label: '🌅 早起成功', tone: 'positive', bg: '#ffe600', ink: '#0a0a0a' },
  { id: '😴 睡眠偏少', label: '😴 睡眠偏少', tone: 'caution', bg: '#ff2e2e', ink: '#ffffff' },
  { id: '📱 刷手机久了', label: '📱 刷手机久了', tone: 'caution', bg: '#ff2e2e', ink: '#ffffff' },
  { id: '🍗 吃超标了', label: '🍗 吃超标了', tone: 'caution', bg: '#ff2e2e', ink: '#ffffff' },
  { id: '😮‍💨 精力偏累', label: '😮‍💨 精力偏累', tone: 'caution', bg: '#0a0a0a', ink: '#ffe600' },
];

/**
 * 复盘与成长页（V7 定稿：方案 A 硬边包豪斯风格，默认直达每日 3 分钟复盘，右上角切灵光笔记）
 * - 无预算、无盲盒，纯粹聚焦「客观快照 → 身心打分 → 复盘三问 → 转明日任务 → AI 洞察 → 历史复盘档案」
 */
export const GrowthPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<GrowthTab>(
    searchParams.get('tab') === 'notes' ? 'notes' : 'review',
  );

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'notes' || t === 'review') setTab(t);
  }, [searchParams]);

  const switchTab = (next: GrowthTab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  // 灵光笔记状态
  const [noteType, setNoteType] = useState<NoteType>('idea');
  const [noteContent, setNoteContent] = useState('');
  const [noteTag, setNoteTag] = useState('');
  const [searchText, setSearchText] = useState('');
  const [filterType, setFilterType] = useState<'all' | NoteType>('all');

  const notes = useLiveQuery(() => db.notes.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const filteredNotes = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return notes.filter((n) => {
      if (filterType !== 'all' && n.type !== filterType) return false;
      if (!q) return true;
      return (
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        NOTE_TYPES[n.type].label.includes(q)
      );
    });
  }, [notes, searchText, filterType]);

  // 每日复盘状态
  const today = toDateKey();
  const [reviewDate, setReviewDate] = useState(today);
  const [mood, setMood] = useState(4);
  const [energy, setEnergy] = useState(4);
  const [sleepHours, setSleepHours] = useState(7.5);
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [quickLine, setQuickLine] = useState('');
  const [wins, setWins] = useState('');
  const [blockers, setBlockers] = useState('');
  const [improvement, setImprovement] = useState('');
  const [tomorrowFocus, setTomorrowFocus] = useState('');
  const [aiInsight, setAiInsight] = useState('');
  const [isSavedRecord, setIsSavedRecord] = useState(false);
  const [insightLoading, setInsightLoading] = useState(false);

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  const dayTasks =
    useLiveQuery(() => db.tasks.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];
  const dayWater =
    useLiveQuery(() => db.waterLogs.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];
  const dayWorkouts =
    useLiveQuery(() => db.workouts.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];
  const recentReviews =
    useLiveQuery(() => db.reviews.orderBy('date').reverse().limit(7).toArray(), []) ?? [];

  const doneTasks = dayTasks.filter((t) => t.done).length;
  const totalTasks = dayTasks.length;
  const waterMl = dayWater.reduce((s, x) => s + x.amount, 0);
  const workoutMins = dayWorkouts.filter((w) => w.done).reduce((s, w) => s + w.durationMin, 0);
  const workoutCount = dayWorkouts.filter((w) => w.done).length;

  useEffect(() => {
    let active = true;
    db.reviews.get(reviewDate).then((row) => {
      if (!active) return;
      if (row) {
        setMood(row.mood);
        setEnergy(row.energy);
        setSleepHours(row.sleepHours);
        setQuickTags(Array.isArray(row.quickTags) ? row.quickTags : []);
        setQuickLine('');
        setWins(row.wins);
        setBlockers(row.blockers);
        setImprovement(row.improvement);
        setTomorrowFocus(row.tomorrowFocus);
        setAiInsight(row.aiInsight ?? '');
        setIsSavedRecord(true);
      } else {
        setMood(4);
        setEnergy(4);
        setSleepHours(7.5);
        setQuickTags([]);
        setQuickLine('');
        setWins('');
        setBlockers('');
        setImprovement('');
        setTomorrowFocus('');
        setAiInsight('');
        setIsSavedRecord(false);
      }
    });
    return () => {
      active = false;
    };
  }, [reviewDate]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    const nowIso = new Date().toISOString();
    const tags = noteTag
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await db.notes.add({
      id: uid('note'),
      type: noteType,
      content: noteContent.trim(),
      tags,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setNoteContent('');
    setNoteTag('');
    triggerHaptic('check');
    showToast('灵光笔记已保存到本机');
  };

  /** 切换 15 秒高频状态标签 */
  const handleToggleQuickTag = (tagId: string) => {
    triggerHaptic('tap');
    setQuickTags((prev) =>
      prev.includes(tagId) ? prev.filter((x) => x !== tagId) : [...prev, tagId],
    );
  };

  /** 根据当日客观快照（饮水/运动/任务达成）自动点亮匹配的高光标签 */
  const suggestedAutoTags = useMemo(() => {
    const out: string[] = [];
    if (workoutCount > 0) out.push('🏋️ 泵感拉满');
    if (waterMl >= targets.waterGoalMl) out.push('💧 饮水达标');
    if (totalTasks > 0 && doneTasks >= totalTasks) out.push('🔥 效率极高');
    return out;
  }, [workoutCount, waterMl, targets.waterGoalMl, totalTasks, doneTasks]);

  const handleApplyAutoTags = () => {
    if (suggestedAutoTags.length === 0) return;
    triggerHaptic('check');
    setQuickTags((prev) => Array.from(new Set([...prev, ...suggestedAutoTags])));
    showToast(`已按今日数据自动点亮 ${suggestedAutoTags.length} 项达标标签 ✓`);
  };

  const handleSaveReview = async (extraInsight?: string, overrideWins?: string) => {
    const finalWins = (overrideWins !== undefined ? overrideWins : wins).trim();
    await db.reviews.put({
      id: reviewDate,
      date: reviewDate,
      mood,
      energy,
      sleepHours,
      quickTags,
      wins: finalWins,
      blockers: blockers.trim(),
      improvement: improvement.trim(),
      tomorrowFocus: tomorrowFocus.trim(),
      aiInsight: extraInsight ?? aiInsight,
      updatedAt: new Date().toISOString(),
    });
    if (overrideWins !== undefined) {
      setWins(finalWins);
    }
    setIsSavedRecord(true);
    triggerHaptic('celebrate');
    showToast(
      reviewDate === today
        ? '🎉 今日复盘已归档！（今晚不再重复催促）'
        : `${reviewDate} 复盘已保存归档`,
    );
  };

  /** 15 秒极速完成复盘：选几个状态标签 + 可选一句话，困了也能秒打卡保连击 */
  const handleQuickCheckIn = async () => {
    const line = quickLine.trim();
    const mergedWins = line
      ? wins.trim()
        ? wins.trim().includes(line)
          ? wins.trim()
          : `${line}\n${wins.trim()}`
        : line
      : wins.trim();

    // 若用户连标签和文字都还没填，贴心自动带上今日客观达标标签或默认状态，绝不卡壳
    let nextTags = quickTags;
    if (nextTags.length === 0 && !mergedWins) {
      nextTags = suggestedAutoTags.length > 0 ? suggestedAutoTags : ['🧘 心态稳住'];
      setQuickTags(nextTags);
    }

    await db.reviews.put({
      id: reviewDate,
      date: reviewDate,
      mood,
      energy,
      sleepHours,
      quickTags: nextTags,
      wins: mergedWins,
      blockers: blockers.trim(),
      improvement: improvement.trim(),
      tomorrowFocus: tomorrowFocus.trim(),
      aiInsight,
      updatedAt: new Date().toISOString(),
    });
    if (line) {
      setWins(mergedWins);
      setQuickLine('');
    }
    setIsSavedRecord(true);
    triggerHaptic('celebrate');
    showToast(
      reviewDate === today
        ? `⚡ 15 秒极速复盘已打卡（${nextTags.length} 个标签）！`
        : `⚡ ${reviewDate} 极速复盘已保存`,
    );
  };

  const handleGenerateInsight = async () => {
    setInsightLoading(true);
    try {
      const tagSummary = quickTags.length > 0 ? `【今日状态标签】${quickTags.join('、')}` : '';
      const combinedWins = [tagSummary, wins.trim()].filter(Boolean).join('\n');
      const res = await generateReviewInsight({
        doneTasks,
        totalTasks,
        waterMl,
        waterGoalMl: targets.waterGoalMl,
        workoutCount,
        mood,
        energy,
        sleepHours,
        wins: combinedWins,
        blockers,
        improvement,
      });
      setAiInsight(res.text);
      await handleSaveReview(res.text);
    } catch (err) {
      triggerHaptic('warn');
      showToast(err instanceof Error ? err.message : '生成洞察失败', 'err');
    } finally {
      setInsightLoading(false);
    }
  };

  const handlePushTomorrowTask = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) {
      triggerHaptic('warn');
      showToast('请先填写内容后再转明日任务', 'info');
      return;
    }
    const nextDay = shiftDateKey(reviewDate, 1);
    const cnt = await db.tasks.where('date').equals(nextDay).count();
    await db.tasks.add({
      id: uid('task'),
      date: nextDay,
      title: clean,
      done: false,
      priority: 'high',
      timeSlot: '09:30',
      order: cnt,
      createdAt: new Date().toISOString(),
    });
    triggerHaptic('check');
    showToast(`已设为 ${nextDay} 09:30 核心任务`);
  };

  const currentMoodMeta = MOODS.find((x) => x.v === mood) ?? MOODS[3];

  return (
    <div className="fade-up space-y-5">
      {/* 头部标题 + 右上角双段硬边切换器（3分钟复盘 / 灵光笔记） */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-[28px] font-black leading-none">
          {tab === 'review' ? (
            <>
              今日{' '}
              <span className="inline-block border-[2.5px] border-[var(--border-ink)] bg-[#ff2e2e] px-2 py-0.5 text-white">
                复盘
              </span>
            </>
          ) : (
            <>
              灵光{' '}
              <span className="inline-block border-[2.5px] border-[var(--border-ink)] bg-[#ffe600] px-2 py-0.5 text-black">
                笔记
              </span>
            </>
          )}
        </h1>

        <div
          className="inline-flex border-[2.5px]"
          style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
        >
          <button
            type="button"
            onClick={() => switchTab('review')}
            className="cursor-pointer whitespace-nowrap border-r-2 px-3.5 py-2 font-mono-index text-[12px] font-black transition-colors"
            style={{
              borderColor: 'var(--border-ink)',
              background: tab === 'review' ? '#ffe600' : 'var(--surface-2)',
              color: tab === 'review' ? '#0a0a0a' : 'var(--muted)',
            }}
          >
            3分钟复盘
          </button>
          <button
            type="button"
            onClick={() => switchTab('notes')}
            className="cursor-pointer whitespace-nowrap px-3.5 py-2 font-mono-index text-[12px] font-black transition-colors"
            style={{
              background: tab === 'notes' ? '#ffe600' : 'var(--surface-2)',
              color: tab === 'notes' ? '#0a0a0a' : 'var(--muted)',
            }}
          >
            灵光笔记 ({notes.length})
          </button>
        </div>
      </div>

      {/* ================= 子页 1：每日 3 分钟复盘 ================= */}
      {tab === 'review' && (
        <div className="space-y-5">
          {/* ① 全幅纯黑自动客观快照条（无预算支出格） */}
          <section
            className="-mx-4 border-y-[3px] bg-[#0a0a0a] px-4 py-4 text-white sm:mx-0 sm:border-x-[3px] sm:px-5"
            style={{ borderColor: 'var(--border-ink)' }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-black text-white/80">当日数据快照</span>
              <div className="inline-flex items-center gap-1 border-2 border-white/40 bg-[#161616] px-1 py-0.5">
                <button
                  type="button"
                  onClick={() => setReviewDate(shiftDateKey(reviewDate, -1))}
                  className="grid h-7 w-7 cursor-pointer place-items-center hover:bg-white/10"
                  aria-label="前一天复盘"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setReviewDate(today)}
                  className="font-mono-index cursor-pointer px-2 text-[11.5px] font-black"
                  style={{ color: reviewDate === today ? '#ffe600' : '#ffffff' }}
                >
                  {reviewDate === today ? 'TODAY · ' : ''}
                  {formatZhDate(reviewDate)}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewDate(shiftDateKey(reviewDate, 1))}
                  className="grid h-7 w-7 cursor-pointer place-items-center hover:bg-white/10"
                  aria-label="后一天复盘"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="border-2 border-white/30 bg-[#161616] px-3 py-2.5">
                <div className="font-mono-index text-[10px] text-white/60">任务达成</div>
                <div className="font-mono-index mt-1 text-[22px] font-black text-[#ffe600]">
                  {doneTasks}/{totalTasks}
                </div>
              </div>
              <div className="border-2 border-white/30 bg-[#161616] px-3 py-2.5">
                <div className="font-mono-index text-[10px] text-white/60">今日饮水</div>
                <div className="font-mono-index mt-1 text-[22px] font-black text-[#6ea8ff]">
                  {waterMl}
                  <span className="ml-0.5 text-[11px]">ml</span>
                </div>
              </div>
              <div className="border-2 border-white/30 bg-[#161616] px-3 py-2.5">
                <div className="font-mono-index text-[10px] text-white/60">运动时长</div>
                <div className="font-mono-index mt-1 text-[22px] font-black text-[#ff7373]">
                  {workoutMins}
                  <span className="ml-0.5 text-[11px]">min</span>
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* 左/主列：15 秒极速标签打卡 + 身心打分 + 深度复盘三问 */}
            <div className="space-y-5 lg:col-span-8">
              {/* ①.5 15 秒极速状态标签打卡卡（睡前困了不用写长文，点标签 + 可选一句话 15 秒保连击！） */}
              <section className="nb-box space-y-3.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 border-2 border-black bg-[#ffe600] px-2 py-0.5 text-[11px] font-black text-black">
                      <Zap size={12} strokeWidth={2.8} />
                      15 秒极速打卡
                    </span>
                    <h2 className="font-display text-[16px] font-black">今日状态标签</h2>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {suggestedAutoTags.some((t) => !quickTags.includes(t)) && (
                      <button
                        type="button"
                        onClick={handleApplyAutoTags}
                        className="cursor-pointer border-2 border-[var(--border-ink)] bg-[#1a56ff] px-2 py-0.5 text-[10.5px] font-black text-white transition-transform active:scale-95"
                      >
                        + 自动勾选达标项
                      </button>
                    )}
                    <span
                      className="nb-tag"
                      style={{
                        background: isSavedRecord ? '#00b35c' : 'var(--surface-2)',
                        color: isSavedRecord ? '#ffffff' : 'var(--muted)',
                      }}
                    >
                      {isSavedRecord ? '已打卡 ✓' : `已选 ${quickTags.length} 项`}
                    </span>
                  </div>
                </div>

                {/* 12 枚高频包豪斯硬边状态标签 */}
                <div className="flex flex-wrap gap-2">
                  {QUICK_REVIEW_TAGS.map((tag) => {
                    const active = quickTags.includes(tag.id);
                    const autoHit = suggestedAutoTags.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => handleToggleQuickTag(tag.id)}
                        className="inline-flex cursor-pointer items-center gap-1 border-2 px-2.5 py-1.5 text-[12px] font-black transition-all active:scale-95"
                        style={{
                          borderColor: 'var(--border-ink)',
                          background: active ? tag.bg : 'var(--surface-2)',
                          color: active ? tag.ink : 'var(--text)',
                          boxShadow: active ? '2.5px 2.5px 0 var(--border-ink)' : 'none',
                          transform: active ? 'translate(-1px, -1px)' : 'none',
                        }}
                      >
                        <span>{tag.label}</span>
                        {active ? (
                          <Check size={12} strokeWidth={3} />
                        ) : (
                          autoHit && (
                            <span
                              className="inline-block h-1.5 w-1.5 rounded-full bg-[#1a56ff]"
                              title="今日已达成"
                            />
                          )
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* 可选一句话速记 + 一键完成 15 秒打卡 */}
                <div className="flex flex-col gap-2 pt-0.5 sm:flex-row">
                  <input
                    type="text"
                    value={quickLine}
                    onChange={(e) => setQuickLine(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleQuickCheckIn();
                      }
                    }}
                    placeholder="一句话短评（选填，困了可以直接不写点右侧打卡）"
                    className="nb-input !py-2 !text-[13px] sm:flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => void handleQuickCheckIn()}
                    className="nb-btn shrink-0 bg-[#ffe600] px-4 py-2 text-[12.5px] font-black text-black"
                  >
                    <Zap size={14} strokeWidth={2.8} />
                    {isSavedRecord ? '更新极速打卡' : '15 秒完成打卡'}
                  </button>
                </div>
              </section>

              {/* ② 身心状态硬边块 */}
              <section className="nb-box space-y-4 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-[17px] font-black">身心状态</h2>
                  <span className="text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                    点选即记
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                  {/* 心情 5 格 */}
                  <div className="md:col-span-5">
                    <div className="mb-1.5 flex items-center justify-between text-[12px] font-black">
                      <span>今日心情</span>
                      <span className="font-mono-index text-[#1a56ff]">{currentMoodMeta.label}</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {MOODS.map((m) => {
                        const on = mood === m.v;
                        return (
                          <button
                            key={m.v}
                            type="button"
                            onClick={() => {
                              triggerHaptic('tap');
                              setMood(m.v);
                            }}
                            className="flex h-10 cursor-pointer items-center justify-center border-2 text-[18px] transition-all"
                            style={{
                              borderColor: 'var(--border-ink)',
                              background: on ? '#ffe600' : 'var(--surface)',
                              boxShadow: on ? '3px 3px 0 var(--border-ink)' : 'none',
                              transform: on ? 'translate(-1px, -1px)' : 'none',
                            }}
                          >
                            {m.emoji}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 精力 5 格 */}
                  <div className="md:col-span-4">
                    <div className="mb-1.5 flex items-center justify-between text-[12px] font-black">
                      <span>精力值</span>
                      <span className="font-mono-index text-[#1a56ff]">{energy} / 5</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[1, 2, 3, 4, 5].map((val) => {
                        const lit = val <= energy;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => {
                              triggerHaptic('tap');
                              setEnergy(val);
                            }}
                            className="font-mono-index h-10 cursor-pointer border-2 text-[13px] font-black transition-all"
                            style={{
                              borderColor: 'var(--border-ink)',
                              background: lit ? '#1a56ff' : 'var(--surface-2)',
                              color: lit ? '#ffffff' : 'var(--muted)',
                            }}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 昨晚睡眠步进 */}
                  <div className="md:col-span-3">
                    <div className="mb-1.5 text-[12px] font-black">昨晚睡眠</div>
                    <div
                      className="flex h-10 items-center justify-between border-2 p-1"
                      style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap');
                          setSleepHours((v) => Math.max(3, Math.round((v - 0.5) * 10) / 10));
                        }}
                        aria-label="减少睡眠时长"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center border border-[var(--border-ink)] font-mono-index text-sm font-black"
                        style={{ background: 'var(--surface)', color: 'var(--text)' }}
                      >
                        −
                      </button>
                      <span className="font-mono-index text-[13px] font-black">
                        {sleepHours.toFixed(1)}h
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap');
                          setSleepHours((v) => Math.min(12, Math.round((v + 0.5) * 10) / 10));
                        }}
                        aria-label="增加睡眠时长"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center border border-black bg-[#ffe600] font-mono-index text-sm font-black text-black"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* ③ 深度复盘三问（选填） + 明日焦点 */}
              <section className="nb-box space-y-4 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-[17px] font-black">深度复盘三问（选填）</h2>
                  <span
                    className="nb-tag"
                    style={{
                      background: isSavedRecord ? '#ffe600' : 'var(--surface-2)',
                      color: isSavedRecord ? '#0a0a0a' : 'var(--muted)',
                    }}
                  >
                    {isSavedRecord ? '已归档 ✓' : '待保存'}
                  </span>
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-[13px] font-black">
                    <span className="nb-tag bg-[#ff2e2e] text-white">01</span>
                    今日最满意的成果 / 推进
                  </label>
                  <textarea
                    rows={3}
                    value={wins}
                    onChange={(e) => setWins(e.target.value)}
                    placeholder="哪怕只推进了一件小事，也值得被记录与肯定…"
                    className="nb-input resize-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-[13px] font-black">
                    <span className="nb-tag bg-[#1a56ff] text-white">02</span>
                    遇到的阻碍或消耗精力的事
                  </label>
                  <textarea
                    rows={2}
                    value={blockers}
                    onChange={(e) => setBlockers(e.target.value)}
                    placeholder="什么打断了你的专注节奏？下次如何提前避开？"
                    className="nb-input resize-none"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[13px] font-black">
                      <span className="nb-tag bg-[#ffe600] text-black">03</span>
                      明天唯一想改进的小动作
                    </label>
                    <button
                      type="button"
                      onClick={() => handlePushTomorrowTask(improvement)}
                      className="inline-flex cursor-pointer items-center gap-1 border-2 border-[var(--border-ink)] bg-[#ffe600] px-2 py-0.5 font-mono-index text-[10px] font-black text-black"
                    >
                      <ArrowRightCircle size={11} />
                      转明日任务
                    </button>
                  </div>
                  <input
                    type="text"
                    value={improvement}
                    onChange={(e) => setImprovement(e.target.value)}
                    placeholder="越具体越小越好（如：午休后开启 45 分钟勿扰专注）"
                    className="nb-input"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[13px] font-black">
                      <span className="nb-tag bg-[#0a0a0a] text-[#ffe600]">04</span>
                      明日最重要的一件事
                    </label>
                    <button
                      type="button"
                      onClick={() => handlePushTomorrowTask(tomorrowFocus)}
                      className="inline-flex cursor-pointer items-center gap-1 border-2 border-[var(--border-ink)] bg-[#1a56ff] px-2 py-0.5 font-mono-index text-[10px] font-black text-white"
                    >
                      <ArrowRightCircle size={11} />
                      直接排入明日 09:30
                    </button>
                  </div>
                  <input
                    type="text"
                    value={tomorrowFocus}
                    onChange={(e) => setTomorrowFocus(e.target.value)}
                    placeholder="明天优先拿下哪一件事？"
                    className="nb-input"
                  />
                </div>

                {aiInsight && (
                  <div
                    className="border-[2.5px] bg-[#0a0a0a] p-4 text-white"
                    style={{ borderColor: 'var(--border-ink)' }}
                  >
                    <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-black text-[#ffe600]">
                      <Sparkles size={12} />
                      复盘洞察
                    </div>
                    <p className="text-[13.5px] leading-relaxed text-white/90">{aiInsight}</p>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleSaveReview()}
                    className="nb-btn bg-[#ffe600] py-2.5 font-mono-index text-[13px] text-black"
                  >
                    <Save size={14} strokeWidth={2.8} />
                    保存今日复盘并归档
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateInsight}
                    disabled={insightLoading}
                    className="nb-btn py-2.5 font-mono-index text-[12.5px]"
                    style={{ background: 'var(--surface)', color: 'var(--text)' }}
                  >
                    {insightLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    生成今日复盘洞察建议
                  </button>
                </div>
              </section>
            </div>

            {/* 右列：最近复盘档案 */}
            <section className="nb-box h-fit space-y-3 p-4 sm:p-5 lg:col-span-4">
              <h2 className="font-display text-[19px] font-black">最近复盘档案</h2>

              {recentReviews.length === 0 ? (
                <div
                  className="border-2 border-dashed py-8 text-center text-[12.5px] font-semibold"
                  style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
                >
                  还没有历史复盘，保存今天第一份复盘后会展示在这里。
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {recentReviews.map((rev) => {
                    const mEmoji = MOODS.find((x) => x.v === rev.mood)?.emoji ?? '🙂';
                    const active = rev.date === reviewDate;
                    return (
                      <li key={rev.id}>
                        <button
                          type="button"
                          onClick={() => setReviewDate(rev.date)}
                          className="nb-box-sm w-full cursor-pointer space-y-1.5 p-3 text-left transition-all"
                          style={{
                            background: active ? '#ffe600' : 'var(--surface)',
                            color: active ? '#0a0a0a' : 'var(--text)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="nb-tag bg-[#0a0a0a] text-[#ffe600]">{rev.date}</span>
                            <span className="font-mono-index text-[10.5px] font-bold opacity-80">
                              {mEmoji} · 精力 {rev.energy}/5 · {rev.sleepHours}h
                            </span>
                          </div>
                          {Array.isArray(rev.quickTags) && rev.quickTags.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {rev.quickTags.slice(0, 4).map((t) => (
                                <span
                                  key={t}
                                  className="border border-black bg-white px-1.5 py-0.5 text-[10px] font-black text-black"
                                >
                                  {t}
                                </span>
                              ))}
                              {rev.quickTags.length > 4 && (
                                <span className="border border-black bg-[#0a0a0a] px-1.5 py-0.5 font-mono-index text-[10px] font-black text-[#ffe600]">
                                  +{rev.quickTags.length - 4}
                                </span>
                              )}
                            </div>
                          )}
                          {rev.wins && (
                            <div className="line-clamp-2 text-[12.5px] font-bold">
                              成果：{rev.wins}
                            </div>
                          )}
                          {rev.improvement && (
                            <div className="line-clamp-1 text-[11.5px] opacity-75">
                              改进：{rev.improvement}
                            </div>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ================= 子页 2：灵光笔记 ================= */}
      {tab === 'notes' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="nb-box h-fit space-y-3.5 p-4 sm:p-5 lg:col-span-5">
            <h2 className="font-display text-[18px] font-black">快速闪念</h2>
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(NOTE_TYPES) as NoteType[]).map((nt) => {
                const active = noteType === nt;
                const meta = NOTE_TYPES[nt];
                return (
                  <button
                    key={nt}
                    type="button"
                    onClick={() => setNoteType(nt)}
                    className="cursor-pointer border-2 py-1.5 font-mono-index text-[11.5px] font-black transition-all"
                    style={{
                      borderColor: 'var(--border-ink)',
                      background: active ? meta.bg : 'var(--surface)',
                      color: active ? meta.ink : 'var(--text)',
                      boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                    }}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleAddNote} className="space-y-2.5">
              <textarea
                rows={4}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="记下刚刚闪过的灵感、读到的金句或临时备忘…"
                className="nb-input resize-none"
                required
              />
              <input
                type="text"
                value={noteTag}
                onChange={(e) => setNoteTag(e.target.value)}
                placeholder="标签（可选，空格或逗号分隔）"
                className="nb-input !py-2 !text-[13px]"
              />
              <button
                type="submit"
                className="nb-btn w-full bg-[#ffe600] py-2.5 font-mono-index text-[13px] text-black"
              >
                + 写入灵光卡片
              </button>
            </form>
          </section>

          <section className="nb-box space-y-4 p-4 sm:p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--muted)' }}
                />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索内容或标签…"
                  className="nb-input !pl-9 !py-2 !text-[13px]"
                />
              </div>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as 'all' | NoteType)}
                className="nb-input !w-auto !py-2 !text-[13px]"
                aria-label="分类筛选"
              >
                <option value="all">全部</option>
                {(Object.keys(NOTE_TYPES) as NoteType[]).map((nt) => (
                  <option key={nt} value={nt}>
                    {NOTE_TYPES[nt].label}
                  </option>
                ))}
              </select>
            </div>

            {filteredNotes.length === 0 ? (
              <div
                className="border-2 border-dashed py-10 text-center text-[13px] font-semibold"
                style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
              >
                {notes.length === 0 ? '还没有任何记录，写下第一条闪念吧。' : '没有找到匹配的记录。'}
              </div>
            ) : (
              <ul className="space-y-3">
                {filteredNotes.map((n, idx) => {
                  const meta = NOTE_TYPES[n.type];
                  return (
                    <li key={n.id} className="nb-box-sm p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono-index font-bold" style={{ color: 'var(--muted)' }}>
                            N° {String(filteredNotes.length - idx).padStart(2, '0')}
                          </span>
                          <span
                            className="nb-tag"
                            style={{ background: meta.bg, color: meta.ink }}
                          >
                            {meta.label}
                          </span>
                          {n.tags.map((tg) => (
                            <span
                              key={tg}
                              className="border border-[var(--border-ink)] px-1.5 py-0.5 font-mono-index text-[10px] font-bold"
                              style={{ background: 'var(--surface-2)' }}
                            >
                              #{tg}
                            </span>
                          ))}
                          <span className="font-mono-index" style={{ color: 'var(--muted)' }}>
                            {new Date(n.createdAt).toLocaleString('zh-CN', {
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => db.notes.delete(n.id)}
                          className="p-1 opacity-45 hover:opacity-100"
                          aria-label="删除记录"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap text-[13.5px] font-semibold leading-relaxed">
                        {n.content}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
