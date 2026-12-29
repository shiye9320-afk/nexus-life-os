import React, { useEffect, useRef, useState } from 'react';

interface WaterWaveFillProps {
  /** 水位容器占比（0 - 100），为 0 时平滑收起 */
  percent: number;
  /** 实际饮水总量（ml），数值上涨时触发一次倒水涌浪荡漾反馈 */
  valueKey: number;
  /** 波浪带高度（小卡片用 18，大卡片用 24） */
  waveHeight?: number;
}

/**
 * 数学无缝循环的双层 SVG 正弦流动水位组件：
 * - 后浪（慢速反向半透明浅浪）+ 前浪（电光蓝主浪线 + 折射高光细线）形成真实液体视差流动
 * - 宽 200% 精准拼接两个全等正弦周期，translate3d(0 -> -50%) 实现 0 跳变永恒流动
 * - 每次加水触发 0.65s 液面轻晃涌浪，水位 >= 28% 时点缀克制的缓慢上浮微气泡
 */
export const WaterWaveFill: React.FC<WaterWaveFillProps> = ({
  percent,
  valueKey,
  waveHeight = 18,
}) => {
  const prevValRef = useRef(valueKey);
  const [surging, setSurging] = useState(false);

  useEffect(() => {
    if (valueKey > prevValRef.current) {
      setSurging(true);
      const t = window.setTimeout(() => setSurging(false), 680);
      prevValRef.current = valueKey;
      return () => window.clearTimeout(t);
    }
    prevValRef.current = valueKey;
  }, [valueKey]);

  const clamped = Math.max(0, Math.min(100, percent));
  const visible = valueKey > 0 && clamped > 0;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden"
      style={{
        height: visible ? `${clamped}%` : '0%',
        transition: 'height 0.72s cubic-bezier(0.22, 1.14, 0.36, 1)',
      }}
    >
      {visible && (
        <div className={`relative h-full w-full ${surging ? 'nb-wave-surge' : ''}`}>
          {/* 1. 顶部无缝双层视差正弦波浪带 */}
          <div
            className="absolute inset-x-0 top-0 overflow-hidden"
            style={{ height: `${waveHeight}px` }}
          >
            {/* 后层浅浪：错速反向流动制造水体纵深 */}
            <svg
              viewBox="0 0 240 24"
              preserveAspectRatio="none"
              className="nb-wave-track-back absolute left-0 top-0 h-full w-[200%]"
            >
              <path
                d="M0 12 Q30 2 60 12 T120 12 T180 12 T240 12 L240 24 L0 24 Z"
                fill="var(--water-back)"
              />
              <path
                d="M0 12 Q30 2 60 12 T120 12 T180 12 T240 12"
                fill="none"
                stroke="var(--water-line-soft)"
                strokeWidth="1.6"
              />
            </svg>

            {/* 前层主浪：电光蓝清晰波浪线 + 液面高光折光 */}
            <svg
              viewBox="0 0 240 24"
              preserveAspectRatio="none"
              className="nb-wave-track-front absolute left-0 top-0 h-full w-[200%]"
            >
              <path
                d="M0 12 Q30 22 60 12 T120 12 T180 12 T240 12 L240 24 L0 24 Z"
                fill="var(--water-body)"
              />
              <path
                d="M0 14.5 Q30 24 60 14.5 T120 14.5 T180 14.5 T240 14.5"
                fill="none"
                stroke="rgba(255, 255, 255, 0.52)"
                strokeWidth="1.2"
              />
              <path
                d="M0 12 Q30 22 60 12 T120 12 T180 12 T240 12"
                fill="none"
                stroke="var(--water-line)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>

          {/* 2. 主浪下方严格贴合水体（零半透明重叠线） */}
          <div
            className="absolute inset-x-0 bottom-0"
            style={{
              top: `${waveHeight}px`,
              background: 'var(--water-body)',
            }}
          >
            {/* 水体足够深时，点缀 3 颗缓慢上浮的清凉微气泡 */}
            {clamped >= 28 && (
              <>
                <span className="nb-water-bubble nb-wb-1" />
                <span className="nb-water-bubble nb-wb-2" />
                <span className="nb-water-bubble nb-wb-3" />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
