import React, { useEffect, useRef, useState } from 'react';

interface WaterWaveFillProps {
  /** 视觉水位高度百分比（0 - 96），采用纯 GPU translate3d 位移，彻底避免移动端 button 百分比 height 塌陷 */
  percent: number;
  /** 实际饮水总量（ml），上涨时触发倒水涌浪晃动反馈 */
  valueKey: number;
  /** 波浪带高度（小卡片 18px，大卡片 24px） */
  waveHeight?: number;
}

/**
 * 全移动端内核 100% 兼容的双层无缝正弦流动水位组件：
 * - 外层固定 inset: 0 裁切，内部水体通过 translate3d(0, 100% - percent%, 0) 纯 GPU 上升
 * - 彻底绕开部分 Android / vivo / iOS 浏览器在按钮容器内解析 height: XX% 塌陷为 0 的经典兼容坑
 * - 宽 200% 拼接两段全等正弦波，translate3d(0 -> -50%) 实现 0 跳变永恒流动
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
      const t = window.setTimeout(() => setSurging(false), 660);
      prevValRef.current = valueKey;
      return () => window.clearTimeout(t);
    }
    prevValRef.current = valueKey;
  }, [valueKey]);

  const clamped = Math.max(0, Math.min(96, percent));
  const visible = valueKey > 0 && clamped > 0;
  // 0% 时沉在卡片底边以下（104%），有水时平滑升至 (100 - clamped)%
  const offsetY = visible ? 100 - clamped : 106;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* 液面垂直升降层（纯 GPU transform，所有手机内核 100% 稳定丝滑） */}
      <div
        className="absolute inset-0"
        style={{
          transform: `translate3d(0, ${offsetY}%, 0)`,
          transition: 'transform 0.68s cubic-bezier(0.22, 1.14, 0.36, 1)',
          opacity: visible ? 1 : 0,
          willChange: 'transform',
        }}
      >
        {/* 倒水涌浪微晃层（向下多延伸 28px 缓冲，上弹时底边绝不露白） */}
        <div
          className={`relative h-full w-full ${surging ? 'nb-wave-surge' : ''}`}
          style={{ paddingBottom: '28px' }}
        >
          {/* 1. 顶部无缝双层视差正弦波浪带 */}
          <div
            className="absolute inset-x-0 top-0 overflow-hidden"
            style={{ height: `${waveHeight}px` }}
          >
            {/* 后层浅浪：错速反向流动制造纵深 */}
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

            {/* 前层主浪：清晰电光蓝流动波浪线 + 高光折光 */}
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
                stroke="rgba(255, 255, 255, 0.55)"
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

          {/* 2. 主浪下方严丝合缝水体（底部延展 -28px 防涌浪露白） */}
          <div
            className="absolute inset-x-0"
            style={{
              top: `${waveHeight}px`,
              bottom: '-28px',
              background: 'var(--water-body)',
            }}
          >
            {visible && clamped >= 26 && (
              <>
                <span className="nb-water-bubble nb-wb-1" />
                <span className="nb-water-bubble nb-wb-2" />
                <span className="nb-water-bubble nb-wb-3" />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
