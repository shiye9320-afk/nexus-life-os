import React from 'react';

interface ConcentricRingsProps {
  taskPct: number;
  waterPct: number;
  workoutPct: number;
  doneTasks: number;
  totalTasks: number;
  waterMl: number;
  workoutCount: number;
  onTapTask?: () => void;
  onTapWater?: () => void;
  onTapWorkout?: () => void;
}

/**
 * 三层嵌套同心发光自律环（融合 Dribbble Purrweb Momentum + Behance Welbi 情绪光晕）
 * 外环：今日任务 · 中环：饮水达标 · 内环：运动打卡
 */
export const ConcentricRings: React.FC<ConcentricRingsProps> = ({
  taskPct,
  waterPct,
  workoutPct,
  doneTasks,
  totalTasks,
  waterMl,
  workoutCount,
  onTapTask,
  onTapWater,
  onTapWorkout,
}) => {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const p1 = clamp(taskPct);
  const p2 = clamp(waterPct);
  const p3 = clamp(workoutPct);
  const composite = Math.round((p1 + p2 + p3) / 3);

  const size = 164;
  const cx = size / 2;
  const cy = size / 2;

  const rings = [
    { r: 70, w: 9, pct: p1, color: 'var(--accent)', track: 'var(--track)' },
    { r: 55, w: 9, pct: p2, color: 'var(--secondary)', track: 'var(--track)' },
    { r: 40, w: 8.5, pct: p3, color: 'var(--warn)', track: 'var(--track)' },
  ];

  // 情绪光晕色随综合完成度平滑变化
  const auraColor =
    composite >= 75
      ? 'rgba(130, 186, 114, 0.24)'
      : composite >= 35
        ? 'rgba(227, 154, 104, 0.24)'
        : 'rgba(180, 148, 120, 0.16)';

  return (
    <div className="card relative overflow-hidden p-4 sm:p-5">
      {/* 柔和情绪径向光晕 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-10 -top-10 h-52 w-52 rounded-full blur-3xl transition-all duration-700"
        style={{ background: auraColor }}
      />

      <div className="relative z-10 flex items-center gap-3.5 sm:gap-6">
        {/* 左侧：三层同心发光环（手机端紧凑 136px 为右侧留足展示宽度） */}
        <div className="relative flex h-[136px] w-[136px] shrink-0 items-center justify-center sm:h-[158px] sm:w-[158px]">
          <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
            {rings.map((ring, idx) => {
              const circ = 2 * Math.PI * ring.r;
              // 显示极小圆点起笔，即使 0% 也有精密表盘质感
              const visiblePct = ring.pct > 0 ? Math.max(4, ring.pct) : 0;
              const offset = circ * (1 - visiblePct / 100);
              return (
                <g key={idx}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={ring.r}
                    fill="none"
                    stroke={ring.track}
                    strokeWidth={ring.w}
                    opacity={0.75}
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={ring.r}
                    fill="none"
                    stroke={ring.color}
                    strokeWidth={ring.w}
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    style={{
                      transition: 'stroke-dashoffset 0.7s cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                </g>
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className="font-serif-editorial tabular-nums text-[22px] font-semibold leading-none sm:text-[26px]"
              style={{ color: 'var(--text)' }}
            >
              {composite}%
            </span>
            <span className="th-label mt-1 !text-[8px] sm:!text-[8.5px]">DAILY SCORE</span>
          </div>
        </div>

        {/* 右侧：三环对应交互微胶囊 */}
        <div className="min-w-0 flex-1 space-y-2">
          <button
            type="button"
            onClick={onTapTask}
            className="flex w-full items-center justify-between gap-1.5 rounded-[14px] border px-2.5 py-2 text-left transition-all active:scale-[0.98] sm:px-3"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--accent)' }} />
              <span className="text-[12px] font-semibold sm:text-[12.5px]" style={{ color: 'var(--text)' }}>
                今日任务
              </span>
            </span>
            <span className="font-mono-index shrink-0 text-[11.5px] font-semibold sm:text-[12px]" style={{ color: 'var(--ink-2)' }}>
              {doneTasks}/{totalTasks}
            </span>
          </button>

          <button
            type="button"
            onClick={onTapWater}
            className="flex w-full items-center justify-between gap-1.5 rounded-[14px] border px-2.5 py-2 text-left transition-all active:scale-[0.98] sm:px-3"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--secondary)' }} />
              <span className="text-[12px] font-semibold sm:text-[12.5px]" style={{ color: 'var(--text)' }}>
                饮水节律
              </span>
            </span>
            <span className="font-mono-index shrink-0 text-[11.5px] font-semibold sm:text-[12px]" style={{ color: 'var(--ink-2)' }}>
              {waterMl}ml
            </span>
          </button>

          <button
            type="button"
            onClick={onTapWorkout}
            className="flex w-full items-center justify-between gap-1.5 rounded-[14px] border px-2.5 py-2 text-left transition-all active:scale-[0.98] sm:px-3"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--warn)' }} />
              <span className="text-[12px] font-semibold sm:text-[12.5px]" style={{ color: 'var(--text)' }}>
                运动打卡
              </span>
            </span>
            <span className="font-mono-index shrink-0 text-[11.5px] font-semibold sm:text-[12px]" style={{ color: 'var(--ink-2)' }}>
              {workoutCount} 项
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
