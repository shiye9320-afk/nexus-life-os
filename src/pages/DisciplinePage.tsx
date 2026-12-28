import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Droplets,
  Flame,
  Wallet,
  Plus,
  Trash2,
  Check,
  ExternalLink,
  Mic,
  MicOff,
  Utensils,
} from 'lucide-react';
import {
  db,
  DEFAULT_TARGETS,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  QUICK_FOODS,
  setKv,
  WORKOUT_PRESETS,
} from '../lib/db';
import {
  formatShortDay,
  nowTimeStr,
  recentDateKeys,
  toDateKey,
  toMonthKey,
  uid,
} from '../lib/date';
import type { BodyPart, MealType, TxType, UserTargets } from '../types/models';
import { showToast } from '../lib/toast';

type SubTab = 'diet' | 'workout' | 'budget';

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐',
};

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

/** 生活自律页（致敬 trans86 圆章切换器：饮食喝水 / 运动打卡 / 预算记账） */
export const DisciplinePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as SubTab) || 'diet';
  const [tab, setTab] = useState<SubTab>(
    initialTab === 'workout' || initialTab === 'budget' ? initialTab : 'diet',
  );

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'diet' || t === 'workout' || t === 'budget') setTab(t);
  }, [searchParams]);

  const switchTab = (next: SubTab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  const today = toDateKey();
  const monthKey = toMonthKey();
  const last7 = recentDateKeys(7);

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const targets: UserTargets = (targetsRow?.value as UserTargets) ?? DEFAULT_TARGETS;

  // 饮食喝水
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
  const waterPct = Math.min(100, Math.round((todayWaterTotal / Math.max(1, targets.waterGoalMl)) * 100));

  const todayMeals = useLiveQuery(() => db.meals.where('date').equals(today).toArray(), [today]) ?? [];
  const todayCalories = todayMeals.reduce((s, m) => s + m.calories, 0);
  const calPct = Math.min(100, Math.round((todayCalories / Math.max(1, targets.calorieGoalKcal)) * 100));

  // 运动管理
  const [bodyPart, setBodyPart] = useState<BodyPart>('fullbody');
  const [customWorkTitle, setCustomWorkTitle] = useState('');
  const [customWorkMin, setCustomWorkMin] = useState('20');

  const workouts7 =
    useLiveQuery(
      () => db.workouts.where('date').between(last7[0], today, true, true).toArray(),
      [today],
    ) ?? [];
  const todayWorkouts = workouts7.filter((w) => w.date === today);

  // 预算记账
  const [txType, setTxType] = useState<TxType>('expense');
  const [txCat, setTxCat] = useState('餐饮');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');
  const [listening, setListening] = useState(false);
  const [txFilter, setTxFilter] = useState<'today' | 'month'>('month');
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  const allTxs = useLiveQuery(() => db.transactions.orderBy('date').reverse().toArray(), []) ?? [];
  const monthTxs = allTxs.filter((tx) => tx.date.startsWith(monthKey));
  const monthExpense = monthTxs
    .filter((tx) => tx.type === 'expense')
    .reduce((s, x) => s + x.amount, 0);
  const monthIncome = monthTxs
    .filter((tx) => tx.type === 'income')
    .reduce((s, x) => s + x.amount, 0);
  const budgetPct = Math.min(100, Math.round((monthExpense / Math.max(1, targets.monthlyBudget)) * 100));

  const catSummary = monthTxs
    .filter((tx) => tx.type === 'expense')
    .reduce<Record<string, number>>((acc, tx) => {
      acc[tx.category] = (acc[tx.category] || 0) + tx.amount;
      return acc;
    }, {});
  const sortedCats = Object.entries(catSummary).sort((a, b) => b[1] - a[1]);
  const shownTxs = txFilter === 'today' ? monthTxs.filter((tx) => tx.date === today) : monthTxs;

  const addWater = async (ml: number) => {
    if (!Number.isFinite(ml) || ml <= 0) return;
    await db.waterLogs.add({ id: uid('w'), date: today, amount: Math.round(ml), time: nowTimeStr() });
    showToast(`饮水 +${Math.round(ml)} ml`);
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
    showToast(`已记：${name} (${calories} kcal)`);
  };

  const togglePresetWorkout = async (
    part: BodyPart,
    title: string,
    durationMin: number,
    bilibiliKeyword: string,
  ) => {
    const existing = todayWorkouts.find((w) => w.title === title);
    if (existing) {
      await db.workouts.delete(existing.id);
      showToast(`已取消打卡：${title}`, 'info');
    } else {
      await db.workouts.add({
        id: uid('wk'),
        date: today,
        bodyPart: part,
        title,
        durationMin,
        bilibiliKeyword,
        done: true,
        createdAt: new Date().toISOString(),
      });
      showToast(`运动打卡成功：${title}`);
    }
  };

  const handleAddCustomWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customWorkTitle.trim()) return;
    await db.workouts.add({
      id: uid('wk'),
      date: today,
      bodyPart,
      title: customWorkTitle.trim(),
      durationMin: Math.max(1, Number(customWorkMin) || 15),
      done: true,
      createdAt: new Date().toISOString(),
    });
    setCustomWorkTitle('');
    showToast('自定义运动已打卡');
  };

  const handleSwitchTxType = (nextType: TxType) => {
    setTxType(nextType);
    setTxCat(nextType === 'expense' ? EXPENSE_CATEGORIES[0].name : INCOME_CATEGORIES[0].name);
  };

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('请输入正确的金额', 'err');
      return;
    }
    await db.transactions.add({
      id: uid('tx'),
      date: today,
      type: txType,
      category: txCat,
      amount: Math.round(amt * 100) / 100,
      note: txNote.trim() || txCat,
      time: nowTimeStr(),
    });
    setTxAmount('');
    setTxNote('');
    showToast(`${txType === 'expense' ? '支出' : '收入'} ¥${amt.toFixed(2)} 已记账`);
  };

  const handleVoiceInput = () => {
    const W = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!Ctor) {
      showToast('当前浏览器不支持语音识别，请直接输入', 'info');
      return;
    }
    if (listening) return;
    const rec = new Ctor();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (!text) return;
      const numMatch = text.match(/\d+(?:\.\d+)?/);
      if (numMatch) setTxAmount(numMatch[0]);
      setTxNote(text.replace(/\d+(?:\.\d+)?\s*(元|块|毛)?/g, '').trim() || text);
      showToast(`已识别：「${text}」`);
    };
    rec.onerror = () => {
      showToast('语音识别未成功，请重试', 'err');
      setListening(false);
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleSaveBudget = async () => {
    const val = Number(budgetDraft);
    if (!Number.isFinite(val) || val <= 0) return;
    await setKv('targets', { ...targets, monthlyBudget: Math.round(val) });
    setEditingBudget(false);
    showToast(`月度预算已更新为 ¥${Math.round(val)}`);
  };

  return (
    <div className="fade-up space-y-5">
      {/* 居中圆章图标切换器（致敬 trans86 模型圆章行） */}
      <section className="flex flex-col items-center text-center">
        <div className="flex items-center justify-center gap-6">
          {(
            [
              { id: 'diet', label: '饮食喝水', Icon: Droplets, color: 'var(--secondary)' },
              { id: 'workout', label: '运动打卡', Icon: Flame, color: 'var(--accent)' },
              { id: 'budget', label: '预算记账', Icon: Wallet, color: 'var(--warn)' },
            ] as const
          ).map(({ id, label, Icon, color }) => (
            <button
              key={id}
              type="button"
              onClick={() => switchTab(id)}
              className={`th-tile-btn ${tab === id ? 'active' : ''}`}
            >
              <span className="th-tile-circle">
                <Icon size={20} style={{ color: tab === id ? color : 'var(--muted)' }} />
              </span>
              <span className="font-serif-editorial text-[12px] font-semibold">{label}</span>
            </button>
          ))}
        </div>

        <div className="th-label mt-4">
          {tab === 'diet' ? 'HYDRATION & MEALS' : tab === 'workout' ? 'MOVEMENT LOG' : 'MONTHLY BUDGET'}
        </div>
        <h1 className="font-serif-editorial mt-1 text-[26px] font-semibold" style={{ color: 'var(--text)' }}>
          {tab === 'diet' ? '饮食与喝水' : tab === 'workout' ? '运动打卡管理' : '预算与日常记账'}
        </h1>
      </section>

      {/* ================= 子 Tab 1: 饮食喝水 ================= */}
      {tab === 'diet' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="card space-y-4 p-5 lg:col-span-6">
            <div className="flex items-end justify-between">
              <div>
                <div className="th-label">WATER · TODAY</div>
                <div className="font-serif-editorial tabular-nums mt-0.5 text-[30px] font-semibold leading-none">
                  {todayWaterTotal}
                  <span className="ml-1 text-[13px] font-normal" style={{ color: 'var(--muted)' }}>
                    / {targets.waterGoalMl} ml
                  </span>
                </div>
              </div>
              <span className="font-mono-index text-[13px] font-semibold" style={{ color: 'var(--secondary)' }}>
                {waterPct}%
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${waterPct}%`,
                  background: waterPct >= 100 ? 'var(--ok)' : 'var(--secondary)',
                }}
              />
            </div>

            <div className="grid grid-cols-4 gap-2">
              {[150, 250, 350, 500].map((ml) => (
                <button
                  key={ml}
                  type="button"
                  onClick={() => addWater(ml)}
                  className="btn-ghost !py-2.5 font-mono-index !text-[12.5px] !font-semibold"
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
                max={3000}
                value={customWater}
                onChange={(e) => setCustomWater(e.target.value)}
                placeholder="自定义毫升数（如 300）"
                className="input-field flex-1 !rounded-full"
              />
              <button type="submit" className="btn-primary shrink-0 px-5">
                记录
              </button>
            </form>

            {/* 近 7 天饮水柱状图 */}
            <div className="card-subtle p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="th-label">7-DAY TREND</span>
                <span className="font-mono-index text-[11px]" style={{ color: 'var(--muted)' }}>
                  GOAL {targets.waterGoalMl}ML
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
                      <span className="font-mono-index text-[9.5px]" style={{ color: 'var(--muted)' }}>
                        {sum > 0 ? `${(sum / 1000).toFixed(1)}L` : ''}
                      </span>
                      <div className="flex h-[64px] w-full items-end rounded-md" style={{ background: 'var(--track)' }}>
                        <div
                          className="w-full rounded-md transition-all"
                          style={{
                            height: `${Math.max(sum > 0 ? 12 : 0, hPct)}%`,
                            background:
                              sum >= targets.waterGoalMl
                                ? 'var(--ok)'
                                : isToday
                                  ? 'var(--accent)'
                                  : 'var(--secondary)',
                          }}
                        />
                      </div>
                      <span className="text-[11px]" style={{ color: isToday ? 'var(--accent)' : 'var(--muted)' }}>
                        {isToday ? '今' : wk}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {todayWaterLogs.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {todayWaterLogs.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => db.waterLogs.delete(w.id)}
                    className="font-mono-index inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px]"
                    style={{ borderColor: 'var(--line)', color: 'var(--ink-2)', background: 'var(--surface-2)' }}
                    title="点击删除"
                  >
                    <span>
                      {w.time} · {w.amount}ml
                    </span>
                    <span className="opacity-50">×</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="card space-y-4 p-5 lg:col-span-6">
            <div className="flex items-end justify-between">
              <div>
                <div className="th-label flex items-center gap-1">
                  <Utensils size={11} />
                  CALORIES · TODAY
                </div>
                <div className="font-serif-editorial tabular-nums mt-0.5 text-[30px] font-semibold leading-none">
                  {todayCalories}
                  <span className="ml-1 text-[13px] font-normal" style={{ color: 'var(--muted)' }}>
                    / {targets.calorieGoalKcal} kcal
                  </span>
                </div>
              </div>
              <span className="font-mono-index text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>
                {calPct}%
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${calPct}%`,
                  background: todayCalories > targets.calorieGoalKcal ? 'var(--danger)' : 'var(--accent)',
                }}
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5 rounded-full p-1" style={{ background: 'var(--surface-2)' }}>
              {(Object.keys(MEAL_LABELS) as MealType[]).map((mt) => (
                <button
                  key={mt}
                  type="button"
                  onClick={() => setMealType(mt)}
                  className={`pill-tab !py-1.5 !text-[12.5px] ${mealType === mt ? 'active' : ''}`}
                >
                  {MEAL_LABELS[mt]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_FOODS.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  onClick={() => handleQuickMeal(f.name, f.calories)}
                  className="btn-ghost !min-h-[32px] !px-3 !py-1 !text-[12px]"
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
                className="input-field flex-1 !rounded-full"
                required
              />
              <input
                type="number"
                min={1}
                value={foodCal}
                onChange={(e) => setFoodCal(e.target.value)}
                placeholder="kcal"
                className="input-field !w-[96px] !rounded-full"
                required
              />
              <button type="submit" className="btn-primary shrink-0 px-4">
                <Plus size={15} />
              </button>
            </form>

            {todayMeals.length > 0 && (
              <ul className="space-y-2">
                {todayMeals.map((m) => (
                  <li
                    key={m.id}
                    className="card-subtle flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13.5px]"
                  >
                    <div className="min-w-0">
                      <span
                        className="mr-2 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{ background: 'var(--surface)', color: 'var(--accent)' }}
                      >
                        {MEAL_LABELS[m.mealType]}
                      </span>
                      <span className="font-medium">{m.name}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-index text-[12.5px] font-semibold">{m.calories} kcal</span>
                      <button
                        type="button"
                        onClick={() => db.meals.delete(m.id)}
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

      {/* ================= 子 Tab 2: 运动打卡 ================= */}
      {tab === 'workout' && (
        <div className="space-y-5">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="th-label">WEEKLY TRAINING LOG</span>
              <span className="font-mono-index text-[12px] font-semibold" style={{ color: 'var(--secondary)' }}>
                {todayWorkouts.filter((w) => w.done).length} DONE · {todayWorkouts.reduce((s, w) => s + w.durationMin, 0)} MIN
              </span>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {last7.map((dk) => {
                const count = workouts7.filter((w) => w.date === dk && w.done).length;
                const { md, wk } = formatShortDay(dk);
                const isToday = dk === today;
                return (
                  <div
                    key={dk}
                    className="flex flex-col items-center rounded-[16px] border py-2.5"
                    style={{
                      background: count > 0 ? 'var(--secondary-soft)' : 'var(--surface-2)',
                      borderColor: isToday ? 'var(--text)' : 'var(--line)',
                    }}
                  >
                    <span className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
                      周{wk}
                    </span>
                    <span className="font-mono-index mt-0.5 text-[12px] font-bold">{md}</span>
                    <span
                      className="mt-1.5 flex h-5 w-5 items-center justify-center rounded-full"
                      style={{
                        background: count > 0 ? 'var(--secondary)' : 'var(--track)',
                        color: count > 0 ? '#fff' : 'var(--muted)',
                      }}
                    >
                      {count > 0 ? <Check size={11} strokeWidth={3} /> : '·'}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card space-y-4 p-5">
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
              {(Object.keys(WORKOUT_PRESETS) as BodyPart[]).map((part) => (
                <button
                  key={part}
                  type="button"
                  onClick={() => setBodyPart(part)}
                  className="shrink-0 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-all"
                  style={{
                    background: bodyPart === part ? 'var(--knob-bg)' : 'var(--surface-2)',
                    color: bodyPart === part ? 'var(--knob-ink)' : 'var(--ink-2)',
                    borderColor: bodyPart === part ? 'transparent' : 'var(--line)',
                  }}
                >
                  {WORKOUT_PRESETS[part].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {WORKOUT_PRESETS[bodyPart].items.map((item) => {
                const checked = todayWorkouts.some((w) => w.title === item.title);
                const biliUrl = `https://search.bilibili.com/all?keyword=${encodeURIComponent(item.bilibiliKeyword)}`;
                return (
                  <div
                    key={item.title}
                    className="card-subtle flex flex-col justify-between gap-3 p-4"
                    style={{
                      borderColor: checked ? 'var(--secondary)' : 'var(--line)',
                      background: checked ? 'var(--secondary-soft)' : 'var(--surface-2)',
                    }}
                  >
                    <div>
                      <div className="font-serif-editorial text-[15.5px] font-semibold">{item.title}</div>
                      <div className="font-mono-index mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>
                        {item.durationMin} MIN · {WORKOUT_PRESETS[bodyPart].label}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          togglePresetWorkout(bodyPart, item.title, item.durationMin, item.bilibiliKeyword)
                        }
                        className={checked ? 'btn-ghost flex-1 !font-semibold' : 'btn-primary flex-1 !min-h-[38px] !text-[13px]'}
                      >
                        <Check size={14} />
                        {checked ? '今日已完成' : '完成打卡'}
                      </button>
                      <a
                        href={biliUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-ghost !min-h-[38px] !px-3 !text-[12px]"
                      >
                        B站跟练
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddCustomWorkout} className="flex flex-wrap gap-2 pt-1 sm:flex-nowrap">
              <input
                type="text"
                value={customWorkTitle}
                onChange={(e) => setCustomWorkTitle(e.target.value)}
                placeholder="自定义运动（如：羽毛球 / 慢跑 5km）"
                className="input-field flex-1 !rounded-full"
                required
              />
              <input
                type="number"
                min={1}
                value={customWorkMin}
                onChange={(e) => setCustomWorkMin(e.target.value)}
                className="input-field !w-[88px] !rounded-full text-center"
                aria-label="分钟"
              />
              <button type="submit" className="btn-primary shrink-0 px-4">
                <Plus size={15} />
                打卡
              </button>
            </form>
          </section>
        </div>
      )}

      {/* ================= 子 Tab 3: 预算记账 ================= */}
      {tab === 'budget' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-6">
            <section className="card space-y-4 p-5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="th-label">{monthKey} · OVERVIEW</div>
                  <div className="font-serif-editorial tabular-nums mt-0.5 text-[30px] font-semibold leading-none">
                    ¥{monthExpense.toFixed(0)}
                    <span className="ml-1.5 text-[12.5px] font-normal" style={{ color: 'var(--muted)' }}>
                      本月已支出
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBudgetDraft(String(targets.monthlyBudget));
                    setEditingBudget((v) => !v);
                  }}
                  className="btn-ghost !min-h-[32px] !px-3 !text-[12px]"
                >
                  设预算
                </button>
              </div>

              {editingBudget && (
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={100}
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    placeholder="月度预算金额"
                    className="input-field flex-1 !rounded-full"
                  />
                  <button type="button" onClick={handleSaveBudget} className="btn-primary px-5">
                    保存
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="card-subtle p-3">
                  <div className="th-label !text-[9.5px]">INCOME</div>
                  <div className="font-serif-editorial tabular-nums mt-1 text-[20px] font-semibold" style={{ color: 'var(--ok)' }}>
                    +¥{monthIncome.toFixed(0)}
                  </div>
                </div>
                <div className="card-subtle p-3">
                  <div className="th-label !text-[9.5px]">REMAINING</div>
                  <div
                    className="font-serif-editorial tabular-nums mt-1 text-[20px] font-semibold"
                    style={{
                      color: targets.monthlyBudget - monthExpense < 0 ? 'var(--danger)' : 'var(--accent)',
                    }}
                  >
                    ¥{(targets.monthlyBudget - monthExpense).toFixed(0)}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-[11.5px]" style={{ color: 'var(--muted)' }}>
                  <span>月度预算使用率</span>
                  <span className="font-mono-index font-semibold">
                    {budgetPct}% / ¥{targets.monthlyBudget}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${budgetPct}%`,
                      background:
                        budgetPct >= 100 ? 'var(--danger)' : budgetPct >= 80 ? 'var(--warn)' : 'var(--secondary)',
                    }}
                  />
                </div>
              </div>
            </section>

            <section className="card space-y-3.5 p-5">
              <div className="flex items-center justify-between">
                <div className="inline-flex rounded-full p-0.5" style={{ background: 'var(--surface-2)' }}>
                  <button
                    type="button"
                    onClick={() => handleSwitchTxType('expense')}
                    className={`pill-tab !py-1.5 ${txType === 'expense' ? 'active' : ''}`}
                  >
                    支出
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchTxType('income')}
                    className={`pill-tab !py-1.5 ${txType === 'income' ? 'active' : ''}`}
                  >
                    收入
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleVoiceInput}
                  className="btn-ghost !min-h-[34px] !px-3 !text-[12px]"
                  style={listening ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
                >
                  {listening ? <MicOff size={13} /> : <Mic size={13} />}
                  {listening ? '聆听中…' : '语音速记'}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {(txType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => {
                  const active = txCat === c.name;
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => setTxCat(c.name)}
                      className="flex flex-col items-center gap-0.5 rounded-[14px] border py-2 text-[12px] font-medium transition-all"
                      style={{
                        background: active ? 'var(--surface)' : 'var(--surface-2)',
                        borderColor: active ? 'var(--text)' : 'transparent',
                        color: active ? 'var(--text)' : 'var(--ink-2)',
                      }}
                    >
                      <span className="text-[16px]">{c.emoji}</span>
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleAddTx} className="space-y-2.5">
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="金额 ¥"
                    className="input-field !w-[126px] !rounded-full font-mono-index font-semibold"
                    required
                  />
                  <input
                    type="text"
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                    placeholder="备注（如：美式 / 地铁）"
                    className="input-field flex-1 !rounded-full"
                  />
                </div>
                <button type="submit" className="btn-primary w-full">
                  <Plus size={15} />
                  记一笔{txType === 'expense' ? '支出' : '收入'}
                </button>
              </form>
            </section>
          </div>

          <div className="space-y-5 lg:col-span-6">
            {sortedCats.length > 0 && (
              <section className="card space-y-3 p-5">
                <div className="th-label">CATEGORY BREAKDOWN</div>
                <div className="space-y-2.5">
                  {sortedCats.slice(0, 5).map(([cat, sum]) => {
                    const pct = Math.round((sum / Math.max(1, monthExpense)) * 100);
                    return (
                      <div key={cat}>
                        <div className="mb-1 flex justify-between text-[12.5px]">
                          <span style={{ color: 'var(--ink-2)' }}>{cat}</span>
                          <span className="font-mono-index font-semibold">
                            ¥{sum.toFixed(2)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <section className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-serif-editorial text-[18px] font-semibold">收支明细</h2>
                <div className="inline-flex rounded-full p-0.5" style={{ background: 'var(--surface-2)' }}>
                  <button
                    type="button"
                    onClick={() => setTxFilter('today')}
                    className={`pill-tab !px-3 !py-1 !text-[12px] ${txFilter === 'today' ? 'active' : ''}`}
                  >
                    今日
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxFilter('month')}
                    className={`pill-tab !px-3 !py-1 !text-[12px] ${txFilter === 'month' ? 'active' : ''}`}
                  >
                    本月
                  </button>
                </div>
              </div>

              {shownTxs.length === 0 ? (
                <div
                  className="rounded-[18px] border border-dashed py-8 text-center text-[13px]"
                  style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
                >
                  还没有记账流水，支持直接输入或点「语音速记」。
                </div>
              ) : (
                <ul className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
                  {shownTxs.map((tx) => (
                    <li key={tx.id} className="card-subtle flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              background: tx.type === 'expense' ? 'var(--accent-soft)' : 'var(--secondary-soft)',
                              color: tx.type === 'expense' ? 'var(--accent)' : 'var(--ok)',
                            }}
                          >
                            {tx.category}
                          </span>
                          <span className="truncate text-[13.5px] font-medium">{tx.note}</span>
                        </div>
                        <div className="font-mono-index mt-0.5 text-[10.5px]" style={{ color: 'var(--muted)' }}>
                          {tx.date} {tx.time}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="font-mono-index text-[14px] font-bold"
                          style={{ color: tx.type === 'expense' ? 'var(--text)' : 'var(--ok)' }}
                        >
                          {tx.type === 'expense' ? '-' : '+'}¥{tx.amount.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => db.transactions.delete(tx.id)}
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
        </div>
      )}
    </div>
  );
};
