import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Droplets, Flame, Plus, Trash2, Check, ExternalLink, Utensils } from 'lucide-react';
import { db, DEFAULT_TARGETS, QUICK_FOODS, WORKOUT_PRESETS } from '../lib/db';
import { formatShortDay, nowTimeStr, recentDateKeys, toDateKey, uid } from '../lib/date';
import type { BodyPart, MealType, UserTargets } from '../types/models';
import { showToast } from '../lib/toast';
import { WaterWaveFill } from '../components/WaterWaveFill';

type SubTab = 'diet' | 'workout';

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐',
};

/** 身体自律页（V7 定稿：彻底移除预算/记账模块，纯粹聚焦饮水动态水位、饮食热量与运动跟练） */
export const DisciplinePage: React.FC = () => {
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

  // 运动打卡
  const [bodyPart, setBodyPart] = useState<BodyPart>('fullbody');
  const [customWorkTitle, setCustomWorkTitle] = useState('');
  const [customWorkMin, setCustomWorkMin] = useState('20');

  const workouts7 =
    useLiveQuery(
      () => db.workouts.where('date').between(last7[0], today, true, true).toArray(),
      [today],
    ) ?? [];
  const todayWorkouts = workouts7.filter((w) => w.date === today);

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
            运动打卡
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
                  max={3000}
                  value={customWater}
                  onChange={(e) => setCustomWater(e.target.value)}
                  placeholder="自定义毫升数（如 300）"
                  className="nb-input flex-1"
                />
                <button type="submit" className="nb-btn shrink-0 bg-[#0a0a0a] px-4 py-2 font-mono-index text-[12.5px] text-[#ffe600]">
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
                <div className="flex flex-wrap gap-1.5">
                  {todayWaterLogs.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => db.waterLogs.delete(w.id)}
                      className="font-mono-index inline-flex cursor-pointer items-center gap-1 border-2 px-2 py-0.5 text-[11px] font-bold"
                      style={{
                        borderColor: 'var(--border-ink)',
                        background: 'var(--surface)',
                        color: 'var(--text)',
                      }}
                      title="点击撤销这条饮水记录"
                    >
                      <span>
                        {w.time} · {w.amount}ml
                      </span>
                      <span className="text-[#ff2e2e]">×</span>
                    </button>
                  ))}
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

            {/* 四餐直角切换 */}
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

      {/* ================= 子 Tab 2: 运动打卡 ================= */}
      {tab === 'workout' && (
        <div className="space-y-5">
          <section className="nb-box p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[13px] font-black">近 7 日运动记录</span>
              <span className="nb-tag bg-[#ffe600] text-black">
                今日 {todayWorkouts.filter((w) => w.done).length} 项 ·{' '}
                {todayWorkouts.reduce((s, w) => s + w.durationMin, 0)} MIN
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

          <section className="nb-box space-y-4 p-4 sm:p-5">
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {(Object.keys(WORKOUT_PRESETS) as BodyPart[]).map((part) => (
                <button
                  key={part}
                  type="button"
                  onClick={() => setBodyPart(part)}
                  className="nb-btn shrink-0 px-3.5 py-1.5 font-mono-index text-[12px]"
                  style={{
                    background: bodyPart === part ? '#1a56ff' : 'var(--surface)',
                    color: bodyPart === part ? '#ffffff' : 'var(--text)',
                  }}
                >
                  {WORKOUT_PRESETS[part].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {WORKOUT_PRESETS[bodyPart].items.map((item) => {
                const checked = todayWorkouts.some((w) => w.title === item.title);
                const biliUrl = `https://search.bilibili.com/all?keyword=${encodeURIComponent(item.bilibiliKeyword)}`;
                return (
                  <div
                    key={item.title}
                    className="nb-box-sm flex flex-col justify-between gap-3 p-4"
                    style={{
                      background: checked ? '#0a0a0a' : 'var(--surface)',
                      color: checked ? '#ffffff' : 'var(--text)',
                    }}
                  >
                    <div>
                      <div className="text-[15px] font-black">{item.title}</div>
                      <div
                        className="font-mono-index mt-1 text-[11px] font-bold"
                        style={{ color: checked ? '#ffe600' : 'var(--muted)' }}
                      >
                        {item.durationMin} MIN · {WORKOUT_PRESETS[bodyPart].label}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          togglePresetWorkout(bodyPart, item.title, item.durationMin, item.bilibiliKeyword)
                        }
                        className="nb-btn flex-1 py-2 font-mono-index text-[12px]"
                        style={{
                          background: checked ? '#ffe600' : '#1a56ff',
                          color: checked ? '#0a0a0a' : '#ffffff',
                        }}
                      >
                        <Check size={14} strokeWidth={3} />
                        {checked ? '今日已完成' : '完成打卡'}
                      </button>
                      <a
                        href={biliUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="nb-btn px-3 py-2 font-mono-index text-[11.5px]"
                        style={{ background: 'var(--surface)', color: 'var(--text)' }}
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
              <button type="submit" className="nb-btn shrink-0 bg-[#ffe600] px-4 py-2 font-mono-index text-[12.5px] text-black">
                <Plus size={14} strokeWidth={3} />
                打卡
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};
