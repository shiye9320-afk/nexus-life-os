import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  PenLine,
  MoonStar,
  Search,
  Trash2,
  Sparkles,
  Loader2,
  Save,
  ArrowRightCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { db, DEFAULT_TARGETS } from '../lib/db';
import { generateReviewInsight } from '../lib/ai';
import { formatZhDate, shiftDateKey, toDateKey, uid } from '../lib/date';
import type { NoteType, UserTargets } from '../types/models';
import { showToast } from '../lib/toast';

type GrowthTab = 'notes' | 'review';

const NOTE_TYPES: Record<NoteType, { label: string; emoji: string }> = {
  idea: { label: '灵感', emoji: '💡' },
  study: { label: '学习', emoji: '📚' },
  memo: { label: '备忘', emoji: '📌' },
  mood: { label: '随笔', emoji: '🌿' },
};

const MOOD_EMOJIS = ['😫', '😕', '😐', '🙂', '😄'];

/** 成长页（圆章切换器：快速记录 / 每日 3 分钟复盘 + 自动客观数据快照） */
export const GrowthPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<GrowthTab>(
    searchParams.get('tab') === 'review' ? 'review' : 'notes',
  );

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'notes' || t === 'review') setTab(t);
  }, [searchParams]);

  const switchTab = (next: GrowthTab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  // 快速记录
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

  // 每日复盘
  const today = toDateKey();
  const [reviewDate, setReviewDate] = useState(today);
  const [mood, setMood] = useState(4);
  const [energy, setEnergy] = useState(4);
  const [sleepHours, setSleepHours] = useState(7.5);
  const [wins, setWins] = useState('');
  const [blockers, setBlockers] = useState('');
  const [improvement, setImprovement] = useState('');
  const [tomorrowFocus, setTomorrowFocus] = useState('');
  const [aiInsight, setAiInsight] = useState('');
  const [insightLoading, setInsightLoading] = useState(false);

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  const dayTasks = useLiveQuery(() => db.tasks.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];
  const dayWater = useLiveQuery(() => db.waterLogs.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];
  const dayWorkouts = useLiveQuery(() => db.workouts.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];
  const dayTxs = useLiveQuery(() => db.transactions.where('date').equals(reviewDate).toArray(), [reviewDate]) ?? [];

  const doneTasks = dayTasks.filter((t) => t.done).length;
  const totalTasks = dayTasks.length;
  const waterMl = dayWater.reduce((s, x) => s + x.amount, 0);
  const workoutCount = dayWorkouts.filter((w) => w.done).length;
  const dayExpense = dayTxs.filter((tx) => tx.type === 'expense').reduce((s, x) => s + x.amount, 0);

  useEffect(() => {
    let active = true;
    db.reviews.get(reviewDate).then((row) => {
      if (!active) return;
      if (row) {
        setMood(row.mood);
        setEnergy(row.energy);
        setSleepHours(row.sleepHours);
        setWins(row.wins);
        setBlockers(row.blockers);
        setImprovement(row.improvement);
        setTomorrowFocus(row.tomorrowFocus);
        setAiInsight(row.aiInsight ?? '');
      } else {
        setMood(4);
        setEnergy(4);
        setSleepHours(7.5);
        setWins('');
        setBlockers('');
        setImprovement('');
        setTomorrowFocus('');
        setAiInsight('');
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
    showToast('记录已保存到本机');
  };

  const handleSaveReview = async (extraInsight?: string) => {
    await db.reviews.put({
      id: reviewDate,
      date: reviewDate,
      mood,
      energy,
      sleepHours,
      wins: wins.trim(),
      blockers: blockers.trim(),
      improvement: improvement.trim(),
      tomorrowFocus: tomorrowFocus.trim(),
      aiInsight: extraInsight ?? aiInsight,
      updatedAt: new Date().toISOString(),
    });
    showToast(`${reviewDate === today ? '今日' : reviewDate}复盘已保存`);
  };

  const handleGenerateInsight = async () => {
    setInsightLoading(true);
    try {
      const res = await generateReviewInsight({
        doneTasks,
        totalTasks,
        waterMl,
        waterGoalMl: targets.waterGoalMl,
        workoutCount,
        expense: dayExpense,
        mood,
        energy,
        sleepHours,
        wins,
        blockers,
        improvement,
      });
      setAiInsight(res.text);
      await handleSaveReview(res.text);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '生成洞察失败', 'err');
    } finally {
      setInsightLoading(false);
    }
  };

  const handlePushTomorrowFocus = async () => {
    if (!tomorrowFocus.trim()) {
      showToast('请先填写明日最重要的一件事', 'info');
      return;
    }
    const nextDay = shiftDateKey(reviewDate, 1);
    const cnt = await db.tasks.where('date').equals(nextDay).count();
    await db.tasks.add({
      id: uid('task'),
      date: nextDay,
      title: tomorrowFocus.trim(),
      done: false,
      priority: 'high',
      order: cnt,
      createdAt: new Date().toISOString(),
    });
    showToast(`已设为 ${nextDay} 的核心任务`);
  };

  return (
    <div className="fade-up space-y-5">
      {/* 居中圆章切换器 */}
      <section className="flex flex-col items-center text-center">
        <div className="flex items-center justify-center gap-8">
          <button
            type="button"
            onClick={() => switchTab('notes')}
            className={`th-tile-btn ${tab === 'notes' ? 'active' : ''}`}
          >
            <span className="th-tile-circle">
              <PenLine size={20} style={{ color: tab === 'notes' ? 'var(--accent)' : 'var(--muted)' }} />
            </span>
            <span className="font-serif-editorial text-[12px] font-semibold">快速记录</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('review')}
            className={`th-tile-btn ${tab === 'review' ? 'active' : ''}`}
          >
            <span className="th-tile-circle">
              <MoonStar size={20} style={{ color: tab === 'review' ? 'var(--secondary)' : 'var(--muted)' }} />
            </span>
            <span className="font-serif-editorial text-[12px] font-semibold">每日复盘</span>
          </button>
        </div>

        <div className="th-label mt-4">{tab === 'notes' ? 'QUICK NOTES & MEMOS' : 'DAILY REFLECTION'}</div>
        <h1 className="font-serif-editorial mt-1 text-[26px] font-semibold" style={{ color: 'var(--text)' }}>
          {tab === 'notes' ? '闪念与备忘' : '每日 3 分钟复盘'}
        </h1>
      </section>

      {tab === 'notes' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="card h-fit space-y-3.5 p-5 lg:col-span-5">
            <div className="th-label">NEW ENTRY</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(NOTE_TYPES) as NoteType[]).map((nt) => {
                const active = noteType === nt;
                return (
                  <button
                    key={nt}
                    type="button"
                    onClick={() => setNoteType(nt)}
                    className="rounded-full border py-1.5 text-[12px] font-semibold transition-all"
                    style={{
                      background: active ? 'var(--knob-bg)' : 'var(--surface-2)',
                      color: active ? 'var(--knob-ink)' : 'var(--ink-2)',
                      borderColor: active ? 'transparent' : 'var(--line)',
                    }}
                  >
                    {NOTE_TYPES[nt].emoji} {NOTE_TYPES[nt].label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleAddNote} className="space-y-2.5">
              <textarea
                rows={4}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="记下刚刚闪过的念头、读到的金句或临时备忘…"
                className="input-field resize-none"
                required
              />
              <input
                type="text"
                value={noteTag}
                onChange={(e) => setNoteTag(e.target.value)}
                placeholder="标签（可选，空格或逗号分隔）"
                className="input-field !rounded-full !py-2 !text-[13px]"
              />
              <button type="submit" className="btn-primary w-full">
                保存记录
              </button>
            </form>
          </section>

          <section className="card space-y-4 p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--muted)' }}
                />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索内容或标签…"
                  className="input-field !rounded-full !pl-9 !py-2 !text-[13px]"
                />
              </div>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as 'all' | NoteType)}
                className="input-field !w-auto !rounded-full !py-2 !text-[13px]"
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
                className="rounded-[18px] border border-dashed py-10 text-center text-[13px]"
                style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
              >
                {notes.length === 0 ? '还没有任何记录，写下第一条闪念吧。' : '没有找到匹配的记录。'}
              </div>
            ) : (
              <ul className="space-y-3">
                {filteredNotes.map((n, idx) => (
                  <li key={n.id} className="card-subtle p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-mono-index" style={{ color: 'var(--muted)' }}>
                          N° {String(filteredNotes.length - idx).padStart(2, '0')}
                        </span>
                        <span
                          className="rounded-full px-2.5 py-0.5 font-semibold"
                          style={{ background: 'var(--surface)', color: 'var(--accent)' }}
                        >
                          {NOTE_TYPES[n.type].emoji} {NOTE_TYPES[n.type].label}
                        </span>
                        {n.tags.map((tg) => (
                          <span
                            key={tg}
                            className="rounded-full px-2 py-0.5"
                            style={{ background: 'var(--secondary-soft)', color: 'var(--secondary)' }}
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
                    <p className="whitespace-pre-wrap text-[14px] leading-relaxed">{n.content}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'review' && (
        <div className="space-y-5">
          {/* 当日真实自律数据快照 */}
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="th-label">AUTOMATIC DAILY SNAPSHOT</div>
              <div className="inline-flex items-center gap-1 rounded-full border px-1 py-0.5" style={{ borderColor: 'var(--line)' }}>
                <button
                  type="button"
                  onClick={() => setReviewDate(shiftDateKey(reviewDate, -1))}
                  className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-2)]"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setReviewDate(today)}
                  className="font-serif-editorial px-2 text-[12.5px] font-semibold"
                  style={{ color: reviewDate === today ? 'var(--accent)' : 'var(--text)' }}
                >
                  {reviewDate === today ? '今天 · ' : ''}
                  {formatZhDate(reviewDate)}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewDate(shiftDateKey(reviewDate, 1))}
                  className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-2)]"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="card-subtle p-3.5">
                <div className="th-label !text-[9.5px]">TASKS</div>
                <div className="font-serif-editorial tabular-nums mt-1 text-[22px] font-semibold">
                  {doneTasks}/{totalTasks}
                </div>
              </div>
              <div className="card-subtle p-3.5">
                <div className="th-label !text-[9.5px]">WATER</div>
                <div className="font-serif-editorial tabular-nums mt-1 text-[22px] font-semibold">
                  {waterMl} ml
                </div>
              </div>
              <div className="card-subtle p-3.5">
                <div className="th-label !text-[9.5px]">WORKOUT</div>
                <div className="font-serif-editorial tabular-nums mt-1 text-[22px] font-semibold">
                  {workoutCount} 项
                </div>
              </div>
              <div className="card-subtle p-3.5">
                <div className="th-label !text-[9.5px]">SPEND</div>
                <div className="font-serif-editorial tabular-nums mt-1 text-[22px] font-semibold">
                  ¥{dayExpense.toFixed(1)}
                </div>
              </div>
            </div>
          </section>

          <section className="card space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <div className="mb-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  情绪状态（{mood}/5）
                </div>
                <div className="flex gap-1.5">
                  {MOOD_EMOJIS.map((em, idx) => {
                    const val = idx + 1;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setMood(val)}
                        className="flex-1 rounded-full border py-2 text-[17px] transition-all"
                        style={{
                          background: mood === val ? 'var(--surface)' : 'var(--surface-2)',
                          borderColor: mood === val ? 'var(--text)' : 'transparent',
                        }}
                      >
                        {em}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  精力状态（{energy}/5）
                </div>
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4, 5].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setEnergy(val)}
                      className="font-mono-index flex-1 rounded-full border py-2 text-[13px] font-bold transition-all"
                      style={{
                        background: energy === val ? 'var(--knob-bg)' : 'var(--surface-2)',
                        borderColor: energy === val ? 'transparent' : 'var(--line)',
                        color: energy === val ? 'var(--knob-ink)' : 'var(--ink-2)',
                      }}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  <span>昨晚睡眠</span>
                  <span className="font-mono-index" style={{ color: 'var(--accent)' }}>
                    {sleepHours} h
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={12}
                  step={0.5}
                  value={sleepHours}
                  onChange={(e) => setSleepHours(Number(e.target.value))}
                  className="mt-2.5 w-full accent-[var(--accent)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  今日做得好的地方 / 最重要成果
                </label>
                <textarea
                  rows={3}
                  value={wins}
                  onChange={(e) => setWins(e.target.value)}
                  placeholder="哪怕是一件很小的推进，也值得肯定…"
                  className="input-field resize-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  遇到的阻碍或消耗精力的事
                </label>
                <textarea
                  rows={3}
                  value={blockers}
                  onChange={(e) => setBlockers(e.target.value)}
                  placeholder="什么打断了节奏？下次如何提前避开？"
                  className="input-field resize-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  一个可落地的微小改进点
                </label>
                <input
                  type="text"
                  value={improvement}
                  onChange={(e) => setImprovement(e.target.value)}
                  placeholder="只写一件明天最容易立刻做到的小调整"
                  className="input-field !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                  明日最重要的一件事
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tomorrowFocus}
                    onChange={(e) => setTomorrowFocus(e.target.value)}
                    placeholder="明天优先推进这一件"
                    className="input-field flex-1 !rounded-full"
                  />
                  <button
                    type="button"
                    onClick={handlePushTomorrowFocus}
                    className="btn-ghost shrink-0 !text-[12px]"
                  >
                    <ArrowRightCircle size={14} />
                    转任务
                  </button>
                </div>
              </div>
            </div>

            {aiInsight && (
              <div
                className="rounded-[18px] border p-4 text-[13.5px] leading-relaxed"
                style={{
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent-line)',
                }}
              >
                <div className="th-label mb-1 flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                  <Sparkles size={12} />
                  REFLECTION INSIGHT
                </div>
                {aiInsight}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleGenerateInsight}
                disabled={insightLoading}
                className="btn-ghost !min-h-[40px]"
              >
                {insightLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                生成复盘洞察
              </button>
              <button type="button" onClick={() => handleSaveReview()} className="th-pill">
                <span>保存今日复盘</span>
                <span className="th-pill-knob">
                  <Save size={13} />
                </span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
