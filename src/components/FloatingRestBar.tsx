import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Timer, Pause, Play, X } from 'lucide-react';
import {
  formatRestClock,
  getRestTimerSnapshot,
  pauseRestTimer,
  resetRestTimer,
  resumeRestTimer,
  subscribeRestTimer,
  type RestTimerSnapshot,
} from '../lib/restTimer';

interface FloatingRestBarProps {
  /** 当前已在训练页时隐藏悬浮条 */
  hidden?: boolean;
}

/**
 * 跨页悬浮组间休息倒计时条。
 * 自己订阅 restTimer，只有本组件随倒计时每秒重渲染，AppShell 外壳保持静止。
 */
export const FloatingRestBar: React.FC<FloatingRestBarProps> = ({ hidden = false }) => {
  const navigate = useNavigate();
  const [restSnap, setRestSnap] = useState<RestTimerSnapshot>(() => getRestTimerSnapshot());

  useEffect(() => subscribeRestTimer((snap) => setRestSnap(snap)), []);

  if (hidden || restSnap.leftSec <= 0) return null;

  return (
    <div
      className="mb-4 overflow-hidden border-[3px] bg-[#0a0a0a] text-white"
      style={{ borderColor: 'var(--border-ink)', boxShadow: '4px 4px 0 #1a56ff' }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => navigate('/discipline?tab=workout')}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center border-2 border-black bg-[#ffe600] text-black">
            <Timer size={14} strokeWidth={2.8} />
          </span>
          <span className="font-mono-index shrink-0 text-[20px] font-black leading-none text-[#ffe600]">
            {formatRestClock(restSnap.leftSec)}
          </span>
          <span className="truncate text-[12px] font-bold text-white/85">
            {restSnap.label} · {restSnap.running ? '计时中' : '已暂停'}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => (restSnap.running ? pauseRestTimer() : resumeRestTimer())}
            aria-label={restSnap.running ? '暂停倒计时' : '继续倒计时'}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center border-2 border-white bg-[#ffe600] text-black"
          >
            {restSnap.running ? <Pause size={13} strokeWidth={2.8} /> : <Play size={13} strokeWidth={2.8} />}
          </button>
          <button
            type="button"
            onClick={() => resetRestTimer()}
            aria-label="取消倒计时"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center border-2 border-white/60 bg-[#1c1c1c] text-white"
          >
            <X size={13} strokeWidth={2.6} />
          </button>
        </div>
      </div>
      <div className="h-1.5 w-full bg-white/15">
        <div
          className="h-full bg-[#1a56ff] transition-all duration-300"
          style={{ width: `${restSnap.percent}%` }}
        />
      </div>
    </div>
  );
};
