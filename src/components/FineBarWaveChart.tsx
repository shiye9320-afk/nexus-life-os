import React from 'react';

interface TrendPoint {
  label: string;
  /** 0 ~ 100 综合分值 */
  value: number;
}

interface FineBarWaveChartProps {
  points: TrendPoint[];
  headlineValue: string;
  headlineTag: string;
  rateBadge: string;
}

/**
 * 方案 A 全幅黑底 42 根包豪斯三色（红 / 电光蓝 / 荧光柠檬黄）密集细竖线波浪趋势图
 */
export const FineBarWaveChart: React.FC<FineBarWaveChartProps> = ({
  points,
  headlineValue,
  headlineTag,
  rateBadge,
}) => {
  const barCount = 42;
  const raw = points.length > 0 ? points.map((p) => p.value) : [0, 0];

  const hasAnyData = raw.some((v) => v > 0);
  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const pos = (i / (barCount - 1)) * (raw.length - 1);
    const idx0 = Math.floor(pos);
    const idx1 = Math.min(raw.length - 1, idx0 + 1);
    const frac = pos - idx0;
    const smoothT = (1 - Math.cos(frac * Math.PI)) / 2;
    const val = raw[idx0] * (1 - smoothT) + raw[idx1] * smoothT;
    bars.push(hasAnyData ? Math.max(10, Math.min(100, val)) : 14 + Math.sin(i * 0.45) * 4);
  }

  const colorForVal = (v: number): string => {
    if (!hasAnyData) return 'rgba(255,255,255,0.24)';
    if (v >= 72) return '#ffe600'; // 包豪斯荧光柠檬黄
    if (v >= 42) return '#1a56ff'; // 包豪斯电光蓝
    return '#ff2e2e'; // 包豪斯亮红
  };

  const anchorLeft = points[0]?.label ?? '';
  const anchorMid = points[Math.floor(points.length / 2)]?.label ?? '';
  const anchorRight = points[points.length - 1]?.label ?? '';

  return (
    <div className="border-[3px] border-[var(--border-ink)] bg-[#0a0a0a] p-4 text-white sm:p-5" style={{ boxShadow: 'var(--shadow-hard)' }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-mono-index text-[10px] font-bold uppercase tracking-widest text-white/60">
            {headlineTag}
          </div>
          <div className="font-mono-index mt-1 flex items-baseline gap-2.5">
            <span className="text-[32px] font-black leading-none text-white">{headlineValue}</span>
            <span className="border-2 border-black bg-[#ffe600] px-2 py-0.5 text-[11px] font-black text-black">
              {rateBadge}
            </span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5 font-mono-index text-[10px] text-white/75">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 bg-[#ff2e2e]" />
              &lt;42
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 bg-[#1a56ff]" />
              ~70
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 bg-[#ffe600]" />
              ≥72
            </span>
          </div>
        </div>
      </div>

      {/* 42 根密集直角细竖线波浪区 */}
      <div className="mt-5 flex h-[112px] items-end justify-between gap-[2px]">
        {bars.map((h, i) => (
          <div
            key={i}
            className="flex-1 transition-all duration-500"
            style={{
              height: `${h}%`,
              background: colorForVal(h),
            }}
          />
        ))}
      </div>

      <div className="font-mono-index mt-2.5 flex items-center justify-between border-t border-white/20 pt-2 text-[11px] text-white/60">
        <span>{anchorLeft}</span>
        <span>{anchorMid}</span>
        <span className="font-black text-[#ffe600]">{anchorRight}</span>
      </div>
    </div>
  );
};
