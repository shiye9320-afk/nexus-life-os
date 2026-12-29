import React, { useRef, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';

export type CollectorPalette = 'sunset' | 'mist' | 'dune' | 'twilight';

export interface CollectorCardData {
  index: string; // e.g. "01"
  englishTag: string; // e.g. "TASKS"
  title: string;
  subtitle: string;
  statusText: string;
  statusActive?: boolean;
  bigValue: string;
  unit?: string;
  footHint: string;
  palette: CollectorPalette;
  /** 可选：启用 Sip 风格实时液面微交互（0 ~ 100），用于饮水节律卡 */
  liquidPercent?: number;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

const PALETTES: Record<
  CollectorPalette,
  {
    bg: string;
    mountainBack: string;
    mountainFront: string;
    sun: string;
    dot: string;
    topInk: string;
    topMuted: string;
  }
> = {
  sunset: {
    bg: 'linear-gradient(178deg, #efe4d7 0%, #dfc0a6 38%, #9b6c52 74%, #3c2419 100%)',
    mountainBack: 'rgba(130, 82, 56, 0.34)',
    mountainFront: 'rgba(58, 34, 23, 0.74)',
    sun: 'rgba(255, 246, 234, 0.72)',
    dot: '#d96b38',
    topInk: '#2f1f16',
    topMuted: 'rgba(47, 31, 22, 0.62)',
  },
  mist: {
    bg: 'linear-gradient(178deg, #e7efe4 0%, #bdd1b6 40%, #6d8c66 74%, #263926 100%)',
    mountainBack: 'rgba(84, 114, 78, 0.34)',
    mountainFront: 'rgba(34, 52, 34, 0.76)',
    sun: 'rgba(250, 255, 246, 0.72)',
    dot: '#518b47',
    topInk: '#1e2c1d',
    topMuted: 'rgba(30, 44, 29, 0.6)',
  },
  dune: {
    bg: 'linear-gradient(178deg, #f0e7d4 0%, #d8bd92 40%, #98794d 74%, #3d2e1c 100%)',
    mountainBack: 'rgba(132, 102, 62, 0.34)',
    mountainFront: 'rgba(58, 43, 26, 0.76)',
    sun: 'rgba(255, 250, 236, 0.75)',
    dot: '#c6832c',
    topInk: '#2c2214',
    topMuted: 'rgba(44, 34, 20, 0.6)',
  },
  twilight: {
    bg: 'linear-gradient(178deg, #e5e9f0 0%, #b5c3d6 40%, #647896 74%, #222c3c 100%)',
    mountainBack: 'rgba(84, 104, 134, 0.34)',
    mountainFront: 'rgba(32, 42, 58, 0.78)',
    sun: 'rgba(246, 250, 255, 0.74)',
    dot: '#5b7aa8',
    topInk: '#1d2635',
    topMuted: 'rgba(29, 38, 53, 0.6)',
  },
};

interface CollectorCardDeckProps {
  cards: CollectorCardData[];
}

/**
 * 水彩远山典藏状态牌 + 精密刻度尺（参考 trans86.com 典藏牌与底部标尺设计）
 * - 手机端：横向丝滑滑动（scroll-snap），大拇指单手即可翻牌并直接触发快捷打卡
 * - 桌面端：4 列精致陈列画廊
 */
export const CollectorCardDeck: React.FC<CollectorCardDeckProps> = ({ cards }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const cardWidth = el.firstElementChild?.clientWidth ?? 260;
    const gap = 14;
    const idx = Math.round(el.scrollLeft / (cardWidth + gap));
    setActiveIdx(Math.max(0, Math.min(cards.length - 1, idx)));
  };

  const scrollToCard = (idx: number) => {
    setActiveIdx(idx);
    const el = scrollerRef.current;
    if (!el) return;
    const child = el.children[idx] as HTMLElement | undefined;
    child?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  const current = cards[activeIdx] ?? cards[0];
  // 精密刻度尺共 13 根细刻度，当前卡片映射到对应主指针位置
  const totalTicks = 13;
  const activeTick = Math.round((activeIdx / Math.max(1, cards.length - 1)) * (totalTicks - 1));

  return (
    <div className="space-y-3">
      {/* 手机横滑 / 桌面四列 */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-2 pt-1 sm:-mx-0 sm:px-0 lg:grid lg:grid-cols-4 lg:overflow-visible"
      >
        {cards.map((card, i) => {
          const p = PALETTES[card.palette];
          const isFocused = i === activeIdx;
          const hasLiquid = typeof card.liquidPercent === 'number';
          const clampedLiquid = hasLiquid
            ? Math.max(0, Math.min(100, card.liquidPercent ?? 0))
            : 0;
          // 液面从底部 12%（轻波蓄水）随饮水进度平滑涨至 94% 满杯
          const liquidHeightPct = hasLiquid ? 12 + clampedLiquid * 0.82 : 0;
          const liquidFull = hasLiquid && clampedLiquid >= 100;

          return (
            <article
              key={card.index}
              onClick={() => setActiveIdx(i)}
              className="relative flex min-h-[252px] w-[76vw] max-w-[276px] shrink-0 snap-center flex-col justify-between overflow-hidden rounded-[22px] p-4 transition-transform duration-300 lg:w-auto lg:max-w-none"
              style={{
                background: p.bg,
                boxShadow: isFocused
                  ? 'inset 0 1px 0 rgba(255,255,255,0.65), 0 22px 44px -22px rgba(24, 15, 8, 0.55)'
                  : 'inset 0 1px 0 rgba(255,255,255,0.5), 0 12px 26px -18px rgba(24, 15, 8, 0.36)',
                border: '1px solid rgba(255, 255, 255, 0.36)',
              }}
            >
              {/* 背景装饰：设置 liquidPercent 时启用 Sip 实时波动液面，否则渲染水彩远山 */}
              {hasLiquid ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                  {/* 顶部柔和天光 */}
                  <div
                    className="absolute right-5 top-5 h-16 w-16 rounded-full blur-xl"
                    style={{ background: p.sun, opacity: 0.6 }}
                  />
                  {/* 随饮水比例平滑上涨的动态液柱容器 */}
                  <div
                    className="absolute inset-x-0 bottom-0 transition-[height] duration-700"
                    style={{
                      height: `${liquidHeightPct}%`,
                      transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    {/* 后层柔波（反向慢流） */}
                    <svg
                      viewBox="0 0 600 40"
                      preserveAspectRatio="none"
                      className="nexus-wave-back absolute -top-[18px] left-0 h-[22px] w-[200%]"
                    >
                      <path
                        d="M0 20 Q75 4 150 20 T300 20 T450 20 T600 20 L600 40 L0 40 Z"
                        fill="rgba(54, 92, 56, 0.34)"
                      />
                    </svg>
                    {/* 前层主波（清透翠雾） */}
                    <svg
                      viewBox="0 0 600 40"
                      preserveAspectRatio="none"
                      className="nexus-wave-front absolute -top-[14px] left-0 h-[20px] w-[200%]"
                    >
                      <path
                        d="M0 18 Q75 34 150 18 T300 18 T450 18 T600 18 L600 40 L0 40 Z"
                        fill="rgba(34, 62, 38, 0.62)"
                      />
                    </svg>
                    {/* 液面主体渐变 */}
                    <div
                      className="h-full w-full"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(34, 62, 38, 0.62) 0%, rgba(22, 42, 26, 0.86) 100%)',
                      }}
                    />
                  </div>
                </div>
              ) : (
                <svg
                  viewBox="0 0 280 260"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <circle cx="212" cy="74" r="24" fill={p.sun} />
                  <path
                    d="M0 162 Q65 112 136 142 T280 128 L280 260 L0 260 Z"
                    fill={p.mountainBack}
                  />
                  <path
                    d="M0 184 Q88 148 168 176 T280 156 L280 260 L0 260 Z"
                    fill={p.mountainFront}
                  />
                </svg>
              )}

              {/* 顶部序号与状态徽标 */}
              <div className="relative z-10 flex items-center justify-between">
                <span
                  className="font-mono-index text-[10.5px] font-semibold tracking-[0.16em]"
                  style={{ color: p.topMuted }}
                >
                  N° {card.index}
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium backdrop-blur-sm"
                  style={{
                    background: 'rgba(255, 255, 255, 0.48)',
                    color: p.topInk,
                  }}
                >
                  {liquidFull ? (
                    <Sparkles size={11} className="nexus-pulse-soft" style={{ color: p.dot }} />
                  ) : (
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: card.statusActive ? p.dot : p.topMuted }}
                    />
                  )}
                  {card.statusText}
                </span>
              </div>

              {/* 中央衬线标题与大号核心数值 */}
              <div className="relative z-10 my-auto pt-3">
                <div
                  className="font-mono-index text-[9.5px] tracking-[0.2em] uppercase"
                  style={{ color: 'rgba(255, 248, 240, 0.72)' }}
                >
                  {card.englishTag} · {card.index} / 0{cards.length}
                </div>
                <div className="font-serif-editorial mt-1 text-[18px] font-semibold text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.22)]">
                  {card.title}
                </div>
                <div className="mt-0.5 text-[11.5px] text-white/80">{card.subtitle}</div>

                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="font-serif-editorial tabular-nums text-[36px] font-semibold leading-none text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.24)]">
                    {card.bigValue}
                  </span>
                  {card.unit && (
                    <span className="text-[12.5px] font-medium text-white/85">{card.unit}</span>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-white/70">{card.footHint}</div>
              </div>

              {/* 底部两枚精致白霜内嵌操作条 */}
              <div className="relative z-10 mt-3 space-y-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    card.onPrimaryAction();
                  }}
                  className="flex w-full items-center justify-between rounded-[11px] px-3 py-2 text-[12px] font-medium backdrop-blur-md transition-all active:scale-[0.98]"
                  style={{
                    background: 'rgba(255, 252, 247, 0.86)',
                    color: '#1d1611',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.9)',
                  }}
                >
                  <span>{card.primaryActionLabel}</span>
                  <ArrowRight size={13} />
                </button>
                {card.secondaryActionLabel && card.onSecondaryAction && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      card.onSecondaryAction?.();
                    }}
                    className="flex w-full items-center justify-between rounded-[11px] px-3 py-1.5 text-[11.5px] font-medium text-white/90 backdrop-blur-md transition-all active:scale-[0.98]"
                    style={{
                      background: 'rgba(20, 14, 10, 0.34)',
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                    }}
                  >
                    <span>{card.secondaryActionLabel}</span>
                    <ArrowRight size={12} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* 手机端底部精密刻度尺指示器（致敬 trans86 RingScale 标尺） */}
      <div className="flex items-center justify-center gap-4 lg:hidden" aria-label="状态牌刻度指示">
        <span className="th-label min-w-[72px] text-right">{current?.englishTag}</span>
        <div className="flex items-center gap-1.5">
          {Array.from({ length: totalTicks }).map((_, tIdx) => {
            const isMain = tIdx === activeTick;
            const nearestCard = Math.round((tIdx / (totalTicks - 1)) * (cards.length - 1));
            return (
              <button
                key={tIdx}
                type="button"
                onClick={() => scrollToCard(nearestCard)}
                aria-label={`切换到第 ${nearestCard + 1} 张状态牌`}
                className="flex h-5 items-center px-[1px]"
              >
                <span
                  className="block rounded-full transition-all duration-300"
                  style={{
                    width: isMain ? '2.5px' : '1.2px',
                    height: isMain ? '18px' : '9px',
                    background: isMain ? 'var(--text)' : 'var(--line-strong)',
                  }}
                />
              </button>
            );
          })}
        </div>
        <span className="th-label min-w-[72px] text-left">
          {current?.index} / 0{cards.length}
        </span>
      </div>
    </div>
  );
};
