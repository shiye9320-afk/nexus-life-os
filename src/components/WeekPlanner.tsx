import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { shiftDateKey, toDateKey } from '../lib/date';

const WEEK_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface WeekPlannerProps {
  selectedDate: string;
  today: string;
  onSelectDate: (dateKey: string) => void;
  /** 可选：每日打卡活跃状态点（'full' 蓝 | 'partial' 黄 | 'none'） */
  getDayStatus?: (dateKey: string) => 'full' | 'partial' | 'none';
}

/** 计算 dateKey 所在周的周一 YYYY-MM-DD */
function getMondayKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const wd = dt.getDay();
  dt.setDate(dt.getDate() + (wd === 0 ? -6 : 1 - wd));
  return toDateKey(dt);
}

/**
 * Mose.lol Week Planner · 方案 A 包豪斯硬边重塑版
 * - 跨周切换时保留当前选中的星期几位置
 * - 跨月时顶部年月触发 400ms 柔焦模糊切换动画
 * - 聚焦卡片后支持键盘 ← / → 按 1 天步进切换
 */
export const WeekPlanner: React.FC<WeekPlannerProps> = ({
  selectedDate,
  today,
  onSelectDate,
  getDayStatus,
}) => {
  const [y, m] = selectedDate.split('-').map(Number);
  const monthLabel = `${y}年${m}月`;
  const prevMonthRef = useRef(monthLabel);
  const [swapTick, setSwapTick] = useState(0);

  useEffect(() => {
    if (prevMonthRef.current !== monthLabel) {
      prevMonthRef.current = monthLabel;
      setSwapTick((v) => v + 1);
    }
  }, [monthLabel]);

  const mondayKey = getMondayKey(selectedDate);
  const weekKeys = Array.from({ length: 7 }, (_, i) => shiftDateKey(mondayKey, i));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectDate(shiftDateKey(selectedDate, -1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectDate(shiftDateKey(selectedDate, 1));
    }
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label="一周日历，支持左右方向键逐日切换"
      className="nb-box p-3.5 outline-none focus:ring-2 focus:ring-[#1a56ff]"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="th-label !text-[9.5px]">WEEK PLANNER · ← → 逐日切换</div>
          <div
            key={swapTick}
            className="mose-blur-swap font-display mt-0.5 text-[18px] font-black leading-tight"
            style={{ color: 'var(--text)' }}
          >
            {monthLabel}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {selectedDate !== today && (
            <button
              type="button"
              onClick={() => onSelectDate(today)}
              className="nb-btn h-8 px-2.5 font-mono-index text-[11px]"
              style={{ background: 'var(--nb-red)', color: '#ffffff' }}
            >
              今
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectDate(shiftDateKey(selectedDate, -7))}
            aria-label="上一周"
            className="nb-btn h-8 w-8 p-0"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
          >
            <ChevronLeft size={15} strokeWidth={3} />
          </button>
          <button
            type="button"
            onClick={() => onSelectDate(shiftDateKey(selectedDate, 7))}
            aria-label="下一周"
            className="nb-btn h-8 w-8 p-0"
            style={{ background: 'var(--nb-yellow)', color: '#0a0a0a' }}
          >
            <ChevronRight size={15} strokeWidth={3} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {weekKeys.map((dk, idx) => {
          const dayNum = Number(dk.split('-')[2]);
          const isSelected = dk === selectedDate;
          const isTodayCell = dk === today;
          const status = getDayStatus ? getDayStatus(dk) : 'none';

          return (
            <button
              key={dk}
              type="button"
              onClick={() => onSelectDate(dk)}
              aria-label={`${dk}${isTodayCell ? ' 今天' : ''}`}
              aria-pressed={isSelected}
              className="flex cursor-pointer flex-col items-center justify-center border-2 py-2 transition-all active:scale-95"
              style={{
                borderColor: isSelected
                  ? 'var(--border-ink)'
                  : isTodayCell
                    ? 'var(--nb-red)'
                    : 'transparent',
                background: isSelected ? 'var(--nb-black)' : 'var(--surface-2)',
                color: isSelected ? '#ffe600' : 'var(--text)',
                boxShadow: isSelected ? '2px 2px 0 var(--nb-red)' : 'none',
              }}
            >
              <span
                className="font-mono-index text-[9.5px] font-bold uppercase"
                style={{ opacity: isSelected ? 0.88 : 0.6 }}
              >
                {isTodayCell ? 'TODAY' : WEEK_EN[idx]}
              </span>
              <span className="font-mono-index mt-0.5 text-[14px] font-black leading-none">
                {dayNum}
              </span>
              <span className="mt-1.5 flex h-1.5 items-center justify-center">
                {status !== 'none' && (
                  <span
                    className="h-1.5 w-1.5"
                    style={{
                      background:
                        status === 'full'
                          ? isSelected
                            ? '#ffe600'
                            : 'var(--nb-blue)'
                          : isSelected
                            ? '#ff2e2e'
                            : 'var(--nb-red)',
                    }}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
