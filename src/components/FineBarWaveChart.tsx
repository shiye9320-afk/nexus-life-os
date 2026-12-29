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
 * 密集细竖线三色梯度波浪趋势图（致敬 Dribbble · Nixtio Performance Trends）
 * 将每日离散数据通过平滑插值展开为 42 根垂直细线，按阈值以红/琥珀/抹茶绿自然过渡
 */
export const FineBarWaveChart: React.FC<FineBarWaveChartProps> = ({
  points,
  headlineValue,
  headlineTag,
  rateBadge,
}) => {
  const barCount = 42;
  const raw = points.length > 0 ? points.map((p) => p.value) : [0, 0];

  // 余弦平滑插值生成密集波浪曲线（无数据时保持极简柔和基线波纹）
  const hasAnyData = raw.some((v) => v > 0);
  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const pos = (i / (barCount - 1)) * (raw.length - 1);
    const idx0 = Math.floor(pos);
    const idx1 = Math.min(raw.length - 1, idx0 + 1);
    const frac = pos - idx0;
    const smoothT = (1 - Math.cos(frac * Math.PI)) / 2;
    const val = raw[idx0] * (1 - smoothT) + raw[idx1] * smoothT;
    bars.push(hasAnyData ? Math.max(8, Math.min(100, val)) : 12 + Math.sin(i * 0.45) * 4);
  }

  const colorForVal = (v: number): string => {
    if (!hasAnyData) return 'var(--line-strong)';
    if (v >= 72) return '#6db364'; // 抹茶生机绿
    if (v >= 40) return '#e2a34f'; // 暖琥珀金
    return '#df7b6b'; // 柔和陶土红
  };

  // 底部取首、中、尾 3 个日期锚点
  const anchorLeft = points[0]?.label ?? '';
  const anchorMid = points[Math.floor(points.length / 2)]?.label ?? '';
  const anchorRight = points[points.length - 1]?.label ?? '';

  return (
    <div className="card overflow-hidden p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="th-label">{headlineTag}</div>
          <div className="font-serif-editorial tabular-nums mt-1 text-[34px] font-semibold leading-none" style={{ color: 'var(--text)' }}>
            {headlineValue}
          </div>
        </div>
        <div className="text-right">
          <span
            className="font-mono-index inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-bold"
            style={{ background: 'var(--secondary-soft)', color: 'var(--secondary)' }}
          >
            {rateBadge}
          </span>
          <div className="mt-2 flex items-center justify-end gap-2.5 text-[10px]" style={{ color: 'var(--muted)' }}>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#df7b6b]" />
              &lt;40
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#e2a34f]" />
              ~65
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6db364]" />
              ≥72
            </span>
          </div>
        </div>
      </div>

      {/* 42 根密集细竖线波浪区 */}
      <div className="mt-5 flex h-[112px] items-end justify-between gap-[2px] px-0.5">
        {bars.map((h, i) => (
          <div
            key={i}
            className="flex-1 rounded-t-full transition-all duration-500"
            style={{
              height: `${h}%`,
              background: `linear-gradient(180deg, ${colorForVal(h)} 0%, color-mix(in srgb, ${colorForVal(h)} 20%, transparent) 100%)`,
            }}
          />
        ))}
      </div>

      <div className="font-mono-index mt-2.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--muted)' }}>
        <span>{anchorLeft}</span>
        <span>{anchorMid}</span>
        <span style={{ color: 'var(--text)', fontWeight: 600 }}>{anchorRight}</span>
      </div>
    </div>
  );
};
