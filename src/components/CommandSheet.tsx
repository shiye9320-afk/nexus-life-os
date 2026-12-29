import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Droplets,
  Plus,
  MoonStar,
  Flame,
  Wallet,
  Sparkles,
  Sun,
  Leaf,
  Moon,
  ArrowRight,
} from 'lucide-react';
import { db } from '../lib/db';
import { nowTimeStr, toDateKey, uid } from '../lib/date';
import { applyTheme } from '../lib/theme';
import { showToast } from '../lib/toast';

interface CommandSheetProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 拇指热区底部 Command Palette 快捷指令浮层（致敬 Dribbble · Purrweb Momentum 底部指令卡）
 * 手机单手一键触发：快加任务、秒喝 250ml、记账、运动、复盘、切换三皮肤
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

    // 智能识别快捷指令：如 "喝水 300" / "花 28 咖啡" / 否则直接作为今日高优任务
    const waterMatch = text.match(/^(?:喝水|饮水|water)\s*(\d+)/i);
    if (waterMatch) {
      const ml = Math.max(50, Math.min(2000, Number(waterMatch[1])));
      await db.waterLogs.add({ id: uid('w'), date: today, amount: ml, time: nowTimeStr() });
      showToast(`指令打卡：饮水 +${ml} ml`);
      setInput('');
      onClose();
      return;
    }

    const spendMatch = text.match(/^(?:支出|花|花了|买)\s*(\d+(?:\.\d+)?)\s*(.*)$/);
    if (spendMatch) {
      const amt = Number(spendMatch[1]);
      const note = spendMatch[2]?.trim() || '快捷记账';
      if (amt > 0) {
        await db.transactions.add({
          id: uid('tx'),
          date: today,
          type: 'expense',
          category: '其他',
          amount: Math.round(amt * 100) / 100,
          note,
          time: nowTimeStr(),
        });
        showToast(`指令记账：支出 ¥${amt.toFixed(2)} (${note})`);
        setInput('');
        onClose();
        return;
      }
    }

    const cnt = await db.tasks.where('date').equals(today).count();
    await db.tasks.add({
      id: uid('task'),
      date: today,
      title: text,
      done: false,
      priority: 'high',
      order: cnt,
      createdAt: new Date().toISOString(),
    });
    showToast(`已加入今日核心任务：${text}`);
    setInput('');
    onClose();
  };

  const quickActions = [
    {
      label: '立刻喝水 +250 ml',
      hint: 'HYDRATION',
      Icon: Droplets,
      color: 'var(--secondary)',
      run: async () => {
        await db.waterLogs.add({ id: uid('w'), date: today, amount: 250, time: nowTimeStr() });
        showToast('饮水 +250 ml');
        onClose();
      },
    },
    {
      label: '开始 3 分钟今日复盘',
      hint: 'REFLECTION',
      Icon: MoonStar,
      color: 'var(--accent)',
      run: () => {
        onClose();
        navigate('/growth?tab=review');
      },
    },
    {
      label: '快速记一笔（支持语音）',
      hint: 'BUDGET',
      Icon: Wallet,
      color: 'var(--warn)',
      run: () => {
        onClose();
        navigate('/discipline?tab=budget');
      },
    },
    {
      label: '去运动打卡跟练',
      hint: 'WORKOUT',
      Icon: Flame,
      color: 'var(--accent)',
      run: () => {
        onClose();
        navigate('/discipline?tab=workout');
      },
    },
    {
      label: 'AI 留白排程助手',
      hint: 'AI PLAN',
      Icon: Sparkles,
      color: 'var(--secondary)',
      run: () => {
        onClose();
        navigate('/plan');
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
      style={{ background: 'rgba(12, 9, 6, 0.56)', backdropFilter: 'blur(8px)' }}
      onClick={onClose}
    >
      <div
        className="fade-up w-full max-w-[440px] rounded-[28px] border p-4 shadow-2xl"
        style={{
          background: 'var(--surface)',
          borderColor: 'var(--line-strong)',
          boxShadow: 'inset 0 1px 0 var(--glass-border), var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between px-1">
          <div>
            <div className="th-label">QUICK COMMAND</div>
            <div className="font-serif-editorial text-[17px] font-semibold">拇指快捷指令</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭指令面板"
            className="grid h-8 w-8 place-items-center rounded-full"
            style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}
          >
            <X size={15} />
          </button>
        </div>

        {/* 支持自然语言指令输入 */}
        <form onSubmit={handleSubmitQuick} className="th-input-pill mb-3.5">
          <Plus size={16} className="shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="任务 /「喝水 300」/「花 25 拿铁」…"
            autoFocus
          />
          <button type="submit" className="th-input-pill-submit !px-3.5">
            <span>执行</span>
            <ArrowRight size={13} />
          </button>
        </form>

        {/* 高频推荐动作列表 */}
        <div className="space-y-1.5">
          {quickActions.map((act) => {
            const Icon = act.Icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={act.run}
                className="flex w-full items-center justify-between rounded-[15px] border px-3.5 py-2.5 text-left transition-all active:scale-[0.98]"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={16} style={{ color: act.color }} />
                  <span className="text-[13.5px] font-medium" style={{ color: 'var(--text)' }}>
                    {act.label}
                  </span>
                </span>
                <span className="th-label !text-[9px]">{act.hint}</span>
              </button>
            );
          })}
        </div>

        {/* 底部极速皮肤切分条 */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
          <span className="th-label !text-[9.5px]">SKIN</span>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'paper', label: '暖纸', Icon: Sun },
                { id: 'matcha', label: '抹茶', Icon: Leaf },
                { id: 'dark', label: '暗夜', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  applyTheme(id);
                  showToast(`已切至「${label}」皮肤`, 'info');
                }}
                className="btn-ghost !min-h-[30px] !px-2.5 !py-1 !text-[11.5px]"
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
