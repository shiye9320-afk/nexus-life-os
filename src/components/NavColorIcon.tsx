import React from 'react';

export type NavIconId = 'today' | 'plan' | 'discipline' | 'review' | 'me';

interface NavColorIconProps {
  id: NavIconId;
  active: boolean;
  size?: number;
}

/** 各导航模块选中后的独立通电彩灯配色与发光参数 */
const ACTIVE_META: Record<
  NavIconId,
  {
    glow: string;
    ring: string;
    animClass: string;
  }
> = {
  today: {
    glow: '0 0 10px rgba(255, 115, 0, 0.85)',
    ring: '#ff6b00',
    animClass: 'nb-nav-anim-sun',
  },
  plan: {
    glow: '0 0 10px rgba(59, 130, 255, 0.88)',
    ring: '#3b82ff',
    animClass: 'nb-nav-anim-cal',
  },
  discipline: {
    glow: '0 0 10px rgba(0, 212, 255, 0.9)',
    ring: '#00d4ff',
    animClass: 'nb-nav-anim-drop',
  },
  review: {
    glow: '0 0 10px rgba(255, 230, 0, 0.9)',
    ring: '#ffe600',
    animClass: 'nb-nav-anim-spark',
  },
  me: {
    glow: '0 0 10px rgba(255, 46, 99, 0.9)',
    ring: '#ff2e63',
    animClass: 'nb-nav-anim-user',
  },
};

/**
 * 5 大核心导航专属双态彩色矢量图标：
 * - 未选中：利落的包豪斯单色粗线稿，不喧宾夺主
 * - 选中时：图标区域独立「通电点亮」成纯黑硬边灯座 + 专属高饱和双色实心填充 + 彩色光晕 + 独立物理微动效
 *   · 今日：炽热暖橙金太阳（光芒旋动）
 *   · 计划：电光钴蓝日历（翻页轻弹 + 亮黄高光日期块）
 *   · 自律：冰爽荧光青蓝双水滴（弹性滴落回弹）
 *   · 复盘：耀眼星芒金黄+玫红闪烁星（脉冲旋转）
 *   · 我的：包豪斯珊瑚亮红人像（活力轻跃）
 */
export const NavColorIcon: React.FC<NavColorIconProps> = ({ id, active, size = 18 }) => {
  const meta = ACTIVE_META[id];
  const boxPx = size + 10;

  return (
    <span
      className={`nb-nav-icon-lamp inline-flex shrink-0 items-center justify-center transition-all duration-200 ${
        active ? 'is-lit' : ''
      }`}
      style={{
        width: boxPx,
        height: boxPx,
        background: active ? '#0a0a0a' : 'transparent',
        border: active ? `2px solid #0a0a0a` : '2px solid transparent',
        boxShadow: active ? `2px 2px 0 ${meta.ring}` : 'none',
      }}
    >
      <span
        className={`inline-flex items-center justify-center ${active ? meta.animClass : ''}`}
        style={{
          filter: active ? `drop-shadow(${meta.glow})` : 'none',
        }}
      >
        {id === 'today' && (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle
              cx="12"
              cy="12"
              r="4.2"
              fill={active ? '#ff7a00' : 'none'}
              stroke={active ? '#ffe600' : 'currentColor'}
              strokeWidth={active ? 2 : 2.1}
            />
            <g
              stroke={active ? '#ff9e00' : 'currentColor'}
              strokeWidth={active ? 2.4 : 2.1}
              strokeLinecap="round"
            >
              <line x1="12" y1="2.2" x2="12" y2="4.6" />
              <line x1="12" y1="19.4" x2="12" y2="21.8" />
              <line x1="2.2" y1="12" x2="4.6" y2="12" />
              <line x1="19.4" y1="12" x2="21.8" y2="12" />
              <line x1="5.1" y1="5.1" x2="6.8" y2="6.8" stroke={active ? '#ffe600' : 'currentColor'} />
              <line x1="17.2" y1="17.2" x2="18.9" y2="18.9" stroke={active ? '#ffe600' : 'currentColor'} />
              <line x1="18.9" y1="5.1" x2="17.2" y2="6.8" stroke={active ? '#ffe600' : 'currentColor'} />
              <line x1="6.8" y1="17.2" x2="5.1" y2="18.9" stroke={active ? '#ffe600' : 'currentColor'} />
            </g>
          </svg>
        )}

        {id === 'plan' && (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect
              x="3.2"
              y="4.8"
              width="17.6"
              height="16"
              rx="1.5"
              fill={active ? 'rgba(59,130,255,0.22)' : 'none'}
              stroke={active ? '#4d94ff' : 'currentColor'}
              strokeWidth={active ? 2.2 : 2.1}
            />
            <path
              d="M3.2 9.5H20.8"
              stroke={active ? '#4d94ff' : 'currentColor'}
              strokeWidth={active ? 2.2 : 2.1}
            />
            <line
              x1="8"
              y1="2.6"
              x2="8"
              y2="6.2"
              stroke={active ? '#ffe600' : 'currentColor'}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
            <line
              x1="16"
              y1="2.6"
              x2="16"
              y2="6.2"
              stroke={active ? '#ffe600' : 'currentColor'}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
            {/* 日历焦点格子：点亮时蓝黄红三色跃动 */}
            <rect x="6.5" y="12.2" width="2.8" height="2.6" fill={active ? '#66a8ff' : 'currentColor'} />
            <rect x="10.6" y="12.2" width="2.8" height="2.6" fill={active ? '#ffe600' : 'currentColor'} />
            <rect x="14.7" y="12.2" width="2.8" height="2.6" fill={active ? '#ff3d5a' : 'currentColor'} />
            <rect x="6.5" y="16" width="2.8" height="2.4" fill={active ? '#66a8ff' : 'currentColor'} />
            <rect x="10.6" y="16" width="2.8" height="2.4" fill={active ? '#66a8ff' : 'currentColor'} />
          </svg>
        )}

        {id === 'discipline' && (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            {/* 主大水滴 */}
            <path
              d="M14.2 3.2C14.2 3.2 19.6 9.4 19.6 14.1C19.6 17.5 17 20.2 13.7 20.2C10.4 20.2 7.8 17.5 7.8 14.1C7.8 9.4 13.2 3.2 14.2 3.2Z"
              fill={active ? '#00d4ff' : 'none'}
              stroke={active ? '#7ef0ff' : 'currentColor'}
              strokeWidth={active ? 1.9 : 2.1}
              strokeLinejoin="round"
            />
            {/* 左侧小水滴 */}
            <path
              d="M6.6 8.2C6.6 8.2 9.4 11.4 9.4 13.6C9.4 15.2 8.1 16.5 6.6 16.5C5.1 16.5 3.8 15.2 3.8 13.6C3.8 11.4 6.6 8.2 6.6 8.2Z"
              fill={active ? '#2b7fff' : 'none'}
              stroke={active ? '#7ef0ff' : 'currentColor'}
              strokeWidth={active ? 1.7 : 2}
              strokeLinejoin="round"
            />
            {active && (
              <path
                d="M15.8 11.8C16.5 13 16.7 14.5 16.1 15.7"
                stroke="#ffffff"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            )}
          </svg>
        )}

        {id === 'review' && (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            {/* 主四角星 */}
            <path
              d="M10.5 3L12.7 8.8L18.5 11L12.7 13.2L10.5 19L8.3 13.2L2.5 11L8.3 8.8L10.5 3Z"
              fill={active ? '#ffe600' : 'none'}
              stroke={active ? '#fff599' : 'currentColor'}
              strokeWidth={active ? 1.6 : 2.1}
              strokeLinejoin="round"
            />
            {/* 右上小亮星 */}
            <path
              d="M18.6 3.5L19.5 5.9L21.9 6.8L19.5 7.7L18.6 10.1L17.7 7.7L15.3 6.8L17.7 5.9L18.6 3.5Z"
              fill={active ? '#ff3d8b' : 'currentColor'}
            />
            {/* 右下星光点 */}
            <circle cx="18.2" cy="17.2" r={active ? 1.7 : 1.3} fill={active ? '#00e5ff' : 'currentColor'} />
          </svg>
        )}

        {id === 'me' && (
          <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle
              cx="12"
              cy="8"
              r="4"
              fill={active ? '#ff3355' : 'none'}
              stroke={active ? '#ff8fa3' : 'currentColor'}
              strokeWidth={active ? 1.9 : 2.1}
            />
            <path
              d="M4.8 20.2C5.4 16.4 8.3 14.4 12 14.4C15.7 14.4 18.6 16.4 19.2 20.2"
              fill={active ? 'rgba(255,51,85,0.28)' : 'none'}
              stroke={active ? '#ff4d6d' : 'currentColor'}
              strokeWidth={active ? 2.3 : 2.1}
              strokeLinecap="round"
            />
            {active && <circle cx="17.8" cy="6.2" r="2.2" fill="#ffe600" />}
          </svg>
        )}
      </span>
    </span>
  );
};
