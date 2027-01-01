import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Droplets, MoonStar, Flame, Sparkles, Sun, Grid3X3, Moon, ArrowRight, ClipboardPaste } from 'lucide-react';
import { db } from '../lib/db';
import { nowTimeStr, toDateKey, uid } from '../lib/date';
import { applyTheme } from '../lib/theme';
import { showToast } from '../lib/toast';

interface CommandSheetProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 方案 A 硬边拇指快捷指令浮层（无预算，支持时间任务与喝水速记）
 * 示例输入：「18:00 慢跑 30 分钟」、「喝水 300」、或直接写核心任务名
 */
export const CommandSheet: React.FC<CommandSheetProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const [input, setInput] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const today = toDateKey();

  const handleSubmitQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;

    // 1. 饮水快捷指令：「喝水 300」
    const waterMatch = text.match(/^(?:喝水|饮水|water)\s*(\d+)/i);
    if (waterMatch) {
      const ml = Math.max(50, Math.min(2000, Number(waterMatch[1])));
      await db.waterLogs.add({ id: uid('w'), date: today, amount: ml, time: nowTimeStr() });
      showToast(`指令打卡：饮水 +${ml} ml`);
      setInput('');
      onClose();
      return;
    }

    // 2. 带时间的时段任务：「18:00 跑步」
    const timeMatch = text.match(/^(\d{1,2}:\d{2})\s+(.+)$/);
    const timeSlot = timeMatch ? timeMatch[1].padStart(5, '0') : undefined;
    const title = timeMatch ? timeMatch[2].trim() : text;

    const cnt = await db.tasks.where('date').equals(today).count();
    await db.tasks.add({
      id: uid('task'),
      date: today,
      title,
      timeSlot,
      done: false,
      priority: 'high',
      order: cnt,
      createdAt: new Date().toISOString(),
    });
    showToast(timeSlot ? `已排入 ${timeSlot} · ${title}` : `已加入今日核心任务：${title}`);
    setInput('');
    onClose();
  };

  const quickActions = [
    {
      label: '立刻喝水 +250 ml',
      hint: 'HYDRATION',
      Icon: Droplets,
      badgeBg: '#1a56ff',
      badgeInk: '#ffffff',
      run: async () => {
        await db.waterLogs.add({ id: uid('w'), date: today, amount: 250, time: nowTimeStr() });
        showToast('饮水 +250 ml');
        onClose();
      },
    },
    {
      label: '进入今日 3 分钟复盘',
      hint: 'REVIEW',
      Icon: MoonStar,
      badgeBg: '#ff2e2e',
      badgeInk: '#ffffff',
      run: () => {
        onClose();
        navigate('/growth?tab=review');
      },
    },
    {
      label: '进入今日健身课表',
      hint: 'WORKOUT',
      Icon: Flame,
      badgeBg: '#ffe600',
      badgeInk: '#0a0a0a',
      run: () => {
        onClose();
        navigate('/discipline?tab=workout');
      },
    },
    {
      label: '粘贴导入 AI 计划（自动 6 色归类）',
      hint: 'IMPORT',
      Icon: ClipboardPaste,
      badgeBg: '#ffe600',
      badgeInk: '#0a0a0a',
      run: () => {
        onClose();
        navigate('/plan?import=1');
      },
    },
    {
      label: 'AI 空档智能排程',
      hint: 'AI PLAN',
      Icon: Sparkles,
      badgeBg: '#0a0a0a',
      badgeInk: '#ffe600',
      run: () => {
        onClose();
        navigate('/plan');
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 sm:items-center"
      onClick={onClose}
    >
      <div
        className="nb-box fade-up w-full max-w-[440px] p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="nb-tag bg-[#ffe600] text-black">快捷指令 · ⌘K</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭指令面板"
            className="nb-btn h-8 w-8 p-0"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
          >
            <X size={15} strokeWidth={3} />
          </button>
        </div>

        {/* 支持自然语言与时段任务指令输入 */}
        <form onSubmit={handleSubmitQuick} className="mb-3.5 flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="「18:00 跑步」/「喝水 300」/ 任务…"
            className="nb-input flex-1 !py-2 !text-[13px]"
            autoFocus
          />
          <button
            type="submit"
            className="nb-btn shrink-0 bg-[#1a56ff] px-3.5 py-2 font-mono-index text-[12.5px] text-white"
          >
            <span>执行</span>
            <ArrowRight size={13} strokeWidth={3} />
          </button>
        </form>

        {/* 高频推荐动作列表 */}
        <div className="space-y-2">
          {quickActions.map((act) => {
            const Icon = act.Icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={act.run}
                className="nb-btn flex w-full items-center justify-between px-3 py-2.5 text-left"
                style={{ background: 'var(--surface)', color: 'var(--text)' }}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className="grid h-6 w-6 place-items-center border-2 border-black"
                    style={{ background: act.badgeBg, color: act.badgeInk }}
                  >
                    <Icon size={13} strokeWidth={2.6} />
                  </span>
                  <span className="text-[13px] font-bold">{act.label}</span>
                </span>
                <ArrowRight size={13} strokeWidth={2.6} style={{ color: 'var(--muted)' }} />
              </button>
            );
          })}
        </div>

        {/* 底部三皮肤快切 */}
        <div
          className="mt-3.5 flex items-center justify-between gap-2 border-t-2 pt-3"
          style={{ borderColor: 'var(--border-ink)' }}
        >
          <span className="text-[11.5px] font-black" style={{ color: 'var(--muted)' }}>主题</span>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'paper', label: '纯白', Icon: Sun },
                { id: 'matcha', label: '米白', Icon: Grid3X3 },
                { id: 'dark', label: '暗夜', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  applyTheme(id);
                  showToast(`已切至「${label}」主题`, 'info');
                }}
                className="nb-btn px-2.5 py-1 font-mono-index text-[11px]"
                style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
              >
                <Icon size={12} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
