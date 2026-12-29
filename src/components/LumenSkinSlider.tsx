import React from 'react';
import { Sun, Leaf, Moon } from 'lucide-react';
import type { ResolvedTheme } from '../types/models';

interface LumenSkinSliderProps {
  value: ResolvedTheme;
  onChange: (next: ResolvedTheme) => void;
}

const OPTIONS: Array<{
  id: ResolvedTheme;
  label: string;
  sub: string;
  Icon: typeof Sun;
  sky: string;
}> = [
  {
    id: 'paper',
    label: '暖纸',
    sub: 'DAWN',
    Icon: Sun,
    sky: 'linear-gradient(120deg, #f3e4d0 0%, #e4c19e 100%)',
  },
  {
    id: 'matcha',
    label: '抹茶',
    sub: 'MIST',
    Icon: Leaf,
    sky: 'linear-gradient(120deg, #e2ece0 0%, #aec7a6 100%)',
  },
  {
    id: 'dark',
    label: '暗夜',
    sub: 'DUSK',
    Icon: Moon,
    sky: 'linear-gradient(120deg, #271d16 0%, #0b0806 100%)',
  },
];

/**
 * Lumen 昼夜皮肤三段滑动胶囊（致敬 X 原贴视频 Lumen 昼夜渐变滑块）
 */
export const LumenSkinSlider: React.FC<LumenSkinSliderProps> = ({ value, onChange }) => {
  const activeIdx = Math.max(0, OPTIONS.findIndex((o) => o.id === value));
  const current = OPTIONS[activeIdx] ?? OPTIONS[0];

  return (
    <div
      className="relative overflow-hidden rounded-[22px] border p-1.5 transition-all duration-500"
      style={{
        background: current.sky,
        borderColor: 'var(--line-strong)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45)',
      }}
    >
      {/* 滑动玻璃指示胶囊 */}
      <div className="relative grid grid-cols-3">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-1/3 rounded-[17px] shadow-md backdrop-blur-md transition-transform duration-300"
          style={{
            transform: `translateX(${activeIdx * 100}%)`,
            background: value === 'dark' ? 'rgba(243, 235, 225, 0.94)' : 'rgba(21, 16, 12, 0.9)',
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
        {OPTIONS.map(({ id, label, sub, Icon }) => {
          const active = id === value;
          const activeInk = value === 'dark' ? '#120d0a' : '#fbf8f3';
          const idleInk = value === 'dark' ? 'rgba(243,235,225,0.72)' : 'rgba(29,22,17,0.75)';
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className="relative z-10 flex flex-col items-center justify-center gap-0.5 py-2.5 transition-colors"
              style={{ color: active ? activeInk : idleInk }}
            >
              <div className="flex items-center gap-1.5">
                <Icon size={14} />
                <span className="font-serif-editorial text-[13.5px] font-semibold">{label}</span>
              </div>
              <span className="font-mono-index text-[9px] tracking-[0.16em] opacity-75">{sub}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
