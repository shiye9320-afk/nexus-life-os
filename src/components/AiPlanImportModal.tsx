import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ClipboardPaste,
  Sparkles,
  Trash2,
  X,
  Check,
  Clock,
  Wand2,
  Eraser,
} from 'lucide-react';
import { db } from '../lib/db';
import { formatShortDay, shiftDateKey, toDateKey, uid } from '../lib/date';
import {
  extractSlotSortKey,
  nextTaskCategory,
  parseAiPlanText,
  SAMPLE_AI_PLAN_TEXT,
  TASK_CATEGORY_META,
  TASK_CATEGORY_ORDER,
  type ParsedPlanItem,
} from '../lib/planImporter';
import type { TaskCategory, TaskPriority } from '../types/models';
import { triggerHaptic } from '../lib/haptics';
import { showToast } from '../lib/toast';

interface AiPlanImportModalProps {
  open: boolean;
  defaultDateKey: string;
  initialText?: string;
  onClose: () => void;
  onImported?: (targetDateKey: string, count: number) => void;
}

const PRIORITY_CYCLE: TaskPriority[] = ['high', 'mid', 'low'];
const PRIORITY_BADGE: Record<TaskPriority, { label: string; bg: string; ink: string }> = {
  high: { label: '必做', bg: '#ff2e2e', ink: '#ffffff' },
  mid: { label: '常规', bg: '#1a56ff', ink: '#ffffff' },
  low: { label: '弹性', bg: '#ffe600', ink: '#0a0a0a' },
};

/**
 * 包豪斯硬边「AI 计划一键粘贴导入 & 6 色自动归类」弹窗：
 * - 支持直接粘贴 DeepSeek / 豆包 / ChatGPT 等生成的整段日程文本；
 * - 0.05 秒离线自动提取时间、归入 6 色分类并判定默认优先级；
 * - 预览列表支持点击彩标原地改分类、切优先级、删单条、选目标日期及去重追加/覆盖重排。
 */
export const AiPlanImportModal: React.FC<AiPlanImportModalProps> = ({
  open,
  defaultDateKey,
  initialText = '',
  onClose,
  onImported,
}) => {
  const today = toDateKey();
  const tomorrow = shiftDateKey(today, 1);

  const [rawText, setRawText] = useState(initialText);
  const [targetDate, setTargetDate] = useState(defaultDateKey);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [items, setItems] = useState<ParsedPlanItem[]>([]);
  const [filterCat, setFilterCat] = useState<TaskCategory | 'all'>('all');
  const [importing, setImporting] = useState(false);

  // 打开弹窗时同步初始日期与外部预填文本
  useEffect(() => {
    if (!open) return;
    setTargetDate(defaultDateKey);
    setFilterCat('all');
    setImportMode('append');
    if (initialText && initialText.trim()) {
      setRawText(initialText);
      setItems(parseAiPlanText(initialText));
    } else {
      setRawText('');
      setItems([]);
    }
  }, [open, defaultDateKey, initialText]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleTextChange = (next: string) => {
    setRawText(next);
    setItems(parseAiPlanText(next));
    setFilterCat('all');
  };

  const handleReadClipboard = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          handleTextChange(clip);
          triggerHaptic('check');
          showToast('已读取剪贴板并完成智能归类');
          return;
        }
        showToast('剪贴板里还没有文字，请先复制 AI 计划', 'info');
        return;
      }
      showToast('请在下方输入框长按直接粘贴', 'info');
    } catch {
      showToast('受系统权限限制，请直接在下方文本框长按粘贴', 'info');
    }
  };

  const handleFillSample = () => {
    handleTextChange(SAMPLE_AI_PLAN_TEXT);
    triggerHaptic('tap');
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<TaskCategory, number> = {
      core: 0,
      growth: 0,
      fitness: 0,
      diet: 0,
      life: 0,
      review: 0,
    };
    for (const it of items) {
      counts[it.category] += 1;
    }
    return counts;
  }, [items]);

  const visibleItems = useMemo(() => {
    if (filterCat === 'all') return items;
    return items.filter((it) => it.category === filterCat);
  }, [items, filterCat]);

  const cycleItemCategory = (tempId: string) => {
    triggerHaptic('tap');
    setItems((prev) =>
      prev.map((it) =>
        it.tempId === tempId ? { ...it, category: nextTaskCategory(it.category) } : it,
      ),
    );
  };

  const cycleItemPriority = (tempId: string) => {
    triggerHaptic('tap');
    setItems((prev) =>
      prev.map((it) => {
        if (it.tempId !== tempId) return it;
        const nextP = PRIORITY_CYCLE[(PRIORITY_CYCLE.indexOf(it.priority) + 1) % PRIORITY_CYCLE.length];
        return { ...it, priority: nextP };
      }),
    );
  };

  const removeItem = (tempId: string) => {
    triggerHaptic('warn');
    setItems((prev) => prev.filter((it) => it.tempId !== tempId));
  };

  const handleConfirmImport = async () => {
    if (items.length === 0 || importing) return;
    setImporting(true);
    try {
      const existing = await db.tasks.where('date').equals(targetDate).toArray();

      // 覆盖模式：逐条 delete 触发跨设备删除墓碑，确保私人云同步绝不复活旧项
      if (importMode === 'replace' && existing.length > 0) {
        await Promise.all(existing.map((t) => db.tasks.delete(t.id)));
      }

      const existingKeys = new Set(
        importMode === 'append'
          ? existing.map((t) => `${t.timeSlot ?? ''}::${t.title.trim()}`)
          : [],
      );

      // 按 24 小时时间顺序排好再写入
      const sortedToImport = [...items].sort((a, b) =>
        extractSlotSortKey(a.timeSlot).localeCompare(extractSlotSortKey(b.timeSlot)),
      );

      const freshItems = sortedToImport.filter(
        (it) => !existingKeys.has(`${it.timeSlot ?? ''}::${it.title.trim()}`),
      );
      const skipped = sortedToImport.length - freshItems.length;

      if (freshItems.length === 0) {
        triggerHaptic('warn');
        showToast('这些计划当天都已存在，已自动跳过重复项', 'info');
        setImporting(false);
        return;
      }

      const baseOrder = importMode === 'replace' ? 0 : existing.length;
      const nowIso = new Date().toISOString();
      await db.tasks.bulkAdd(
        freshItems.map((it, idx) => ({
          id: uid('task'),
          date: targetDate,
          title: it.title,
          done: false,
          priority: it.priority,
          category: it.category,
          timeSlot: it.timeSlot,
          order: baseOrder + idx,
          createdAt: nowIso,
        })),
      );

      triggerHaptic('celebrate');
      const dayLabel =
        targetDate === today
          ? '今日'
          : targetDate === tomorrow
            ? '明日'
            : formatShortDay(targetDate).md;
      showToast(
        skipped > 0
          ? `✓ 已导入 ${freshItems.length} 项归类计划至${dayLabel}（去重 ${skipped} 项）`
          : `✓ 已一键导入 ${freshItems.length} 项归类计划至${dayLabel}`,
      );
      onImported?.(targetDate, freshItems.length);
      onClose();
    } catch {
      triggerHaptic('warn');
      showToast('导入失败，请重试', 'err');
    } finally {
      setImporting(false);
    }
  };

  if (!open) return null;

  const dateChoices = [
    { key: today, label: '今天' },
    { key: tomorrow, label: '明天' },
    ...(defaultDateKey !== today && defaultDateKey !== tomorrow
      ? [{ key: defaultDateKey, label: formatShortDay(defaultDateKey).md }]
      : []),
  ];

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="一键导入 AI 计划并自动归类"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 p-2 pb-[calc(10px+env(safe-area-inset-bottom))] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="nb-box fade-up flex max-h-[88vh] w-full max-w-[540px] flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 纯黑包豪斯硬边标题栏 */}
        <div
          className="flex shrink-0 items-center justify-between border-b-[3px] bg-[#0a0a0a] px-4 py-3 text-white"
          style={{ borderColor: 'var(--border-ink)' }}
        >
          <div className="flex items-center gap-2">
            <span className="border-2 border-white bg-[#ffe600] px-2 py-0.5 font-mono-index text-[10.5px] font-black text-black">
              AI IMPORT
            </span>
            <span className="font-display text-[17px] font-black leading-none">
              一键粘贴计划 · 自动归类
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭导入弹窗"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-white bg-[#1a1a1a] text-white transition-transform active:scale-95"
          >
            <X size={15} strokeWidth={3} />
          </button>
        </div>

        {/* 主内容滚动区 */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          {/* 1. 粘贴文本框 + 快捷工具栏 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-mono-index text-[11px] font-black uppercase tracking-wide">
                01 粘贴 AI 生成的整段日程
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleReadClipboard}
                  className="nb-btn bg-[#ffe600] px-2.5 py-1 font-mono-index text-[11px] text-black"
                >
                  <ClipboardPaste size={12} strokeWidth={2.6} />
                  粘贴剪贴板
                </button>
                <button
                  type="button"
                  onClick={handleFillSample}
                  className="nb-btn px-2.5 py-1 font-mono-index text-[11px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <Wand2 size={12} strokeWidth={2.6} />
                  填入示范
                </button>
                {rawText && (
                  <button
                    type="button"
                    onClick={() => handleTextChange('')}
                    className="nb-btn px-2 py-1 font-mono-index text-[11px]"
                    style={{ background: 'var(--surface)', color: 'var(--muted)' }}
                    aria-label="清空输入"
                  >
                    <Eraser size={12} />
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder={`直接粘贴一整段 AI 计划即可秒速拆解归类，例如：\n07:00 起床 + 一大杯温水\n09:30 阅读拓展文章 + 回 3 道题\n10:00 深度推进核心任务\n16:30 中高强度运动 30 分钟\n22:30 睡前复盘 + 记灵感`}
              className="nb-input resize-none font-mono-index !text-[12.5px] leading-relaxed"
              autoFocus
            />
          </div>

          {/* 2. 目标日期 + 导入模式（纯包豪斯硬边分段色块，0 原生 select） */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div
              className="border-2 p-2.5"
              style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
            >
              <div className="mb-1.5 font-mono-index text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                写入目标日期
              </div>
              <div className="flex flex-wrap gap-1.5">
                {dateChoices.map((d) => {
                  const active = targetDate === d.key;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap');
                        setTargetDate(d.key);
                      }}
                      className="cursor-pointer border-2 px-2.5 py-1 font-mono-index text-[11.5px] font-black transition-all"
                      style={{
                        borderColor: 'var(--border-ink)',
                        background: active ? '#1a56ff' : 'var(--surface)',
                        color: active ? '#ffffff' : 'var(--text)',
                        boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                      }}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="border-2 p-2.5"
              style={{ borderColor: 'var(--border-ink)', background: 'var(--surface-2)' }}
            >
              <div className="mb-1.5 font-mono-index text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                导入策略
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap');
                    setImportMode('append');
                  }}
                  className="cursor-pointer border-2 py-1 font-mono-index text-[11.5px] font-black transition-all"
                  style={{
                    borderColor: 'var(--border-ink)',
                    background: importMode === 'append' ? '#ffe600' : 'var(--surface)',
                    color: importMode === 'append' ? '#0a0a0a' : 'var(--text)',
                    boxShadow: importMode === 'append' ? '2px 2px 0 var(--border-ink)' : 'none',
                  }}
                >
                  去重追加
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap');
                    setImportMode('replace');
                  }}
                  className="cursor-pointer border-2 py-1 font-mono-index text-[11.5px] font-black transition-all"
                  style={{
                    borderColor: 'var(--border-ink)',
                    background: importMode === 'replace' ? '#ff2e2e' : 'var(--surface)',
                    color: importMode === 'replace' ? '#ffffff' : 'var(--text)',
                    boxShadow: importMode === 'replace' ? '2px 2px 0 var(--border-ink)' : 'none',
                  }}
                >
                  覆盖重排
                </button>
              </div>
            </div>
          </div>

          {/* 3. 自动归类汇总与预览列表 */}
          {items.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-index text-[11px] font-black uppercase tracking-wide">
                  02 自动归类预览（已识别 {items.length} 项）
                </span>
                <span className="text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                  点彩标可原地换分类
                </span>
              </div>

              {/* 6 色分类筛选统计胶囊 */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterCat('all')}
                  className="cursor-pointer border-2 px-2 py-0.5 font-mono-index text-[11px] font-black"
                  style={{
                    borderColor: 'var(--border-ink)',
                    background: filterCat === 'all' ? '#0a0a0a' : 'var(--surface)',
                    color: filterCat === 'all' ? '#ffe600' : 'var(--text)',
                  }}
                >
                  全部 {items.length}
                </button>
                {TASK_CATEGORY_ORDER.map((catId) => {
                  const cnt = categoryCounts[catId];
                  if (cnt === 0) return null;
                  const meta = TASK_CATEGORY_META[catId];
                  const active = filterCat === catId;
                  return (
                    <button
                      key={catId}
                      type="button"
                      onClick={() => setFilterCat(active ? 'all' : catId)}
                      className="cursor-pointer border-2 px-2 py-0.5 font-mono-index text-[11px] font-black transition-transform active:scale-95"
                      style={{
                        borderColor: 'var(--border-ink)',
                        background: active ? meta.bg : 'var(--surface)',
                        color: active ? meta.ink : 'var(--text)',
                        boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                      }}
                    >
                      <span
                        className="mr-1 inline-block h-2 w-2 border border-black"
                        style={{ background: meta.bg }}
                      />
                      {meta.short} {cnt}
                    </button>
                  );
                })}
              </div>

              {/* 解析明细卡片 */}
              <ul className="space-y-2">
                {visibleItems.map((it) => {
                  const catMeta = TASK_CATEGORY_META[it.category];
                  const priMeta = PRIORITY_BADGE[it.priority];
                  return (
                    <li
                      key={it.tempId}
                      className="flex items-start gap-2 border-2 p-2.5"
                      style={{
                        borderColor: 'var(--border-ink)',
                        borderLeftWidth: '6px',
                        borderLeftColor: catMeta.stripe,
                        background: 'var(--surface)',
                      }}
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {it.timeSlot && (
                            <span className="font-mono-index inline-flex items-center gap-1 bg-[#0a0a0a] px-1.5 py-0.5 text-[10.5px] font-black text-[#ffe600]">
                              <Clock size={10} />
                              {it.timeSlot}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => cycleItemCategory(it.tempId)}
                            title="点击切换所属分类"
                            className="cursor-pointer border-2 border-[var(--border-ink)] px-1.5 py-0.5 font-mono-index text-[10px] font-black transition-transform active:scale-95"
                            style={{ background: catMeta.bg, color: catMeta.ink }}
                          >
                            {catMeta.short}
                          </button>
                          <button
                            type="button"
                            onClick={() => cycleItemPriority(it.tempId)}
                            title="点击切换优先级"
                            className="cursor-pointer border px-1.5 py-0.5 font-mono-index text-[10px] font-bold transition-transform active:scale-95"
                            style={{
                              borderColor: 'var(--border-ink)',
                              background: 'var(--surface-2)',
                              color: it.priority === 'high' ? priMeta.bg : 'var(--muted)',
                            }}
                          >
                            {priMeta.label}
                          </button>
                        </div>
                        <div className="text-[13px] font-bold leading-snug">{it.title}</div>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeItem(it.tempId)}
                        aria-label="移除该条"
                        className="shrink-0 p-1 opacity-45 hover:opacity-100"
                        style={{ color: 'var(--muted)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div
              className="border-2 border-dashed p-5 text-center text-[12.5px] font-semibold"
              style={{ borderColor: 'var(--border-ink)', color: 'var(--muted)' }}
            >
              <Sparkles size={18} className="mx-auto mb-1.5 opacity-60" />
              粘贴 AI 计划后，自动识别时间点并归为「核心 / 成长 / 运动 / 饮食 / 生活 / 复盘」6 类。
            </div>
          )}
        </div>

        {/* 底部固定确认栏 */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-t-[3px] px-4 py-3"
          style={{ borderColor: 'var(--border-ink)', background: 'var(--surface)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="nb-btn px-3.5 py-2 text-[12.5px]"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={items.length === 0 || importing}
            onClick={handleConfirmImport}
            className="nb-btn flex-1 bg-[#1a56ff] px-4 py-2 font-mono-index text-[13px] text-white"
          >
            <Check size={15} strokeWidth={3} />
            <span>
              {importing
                ? '正在写入时间轴...'
                : items.length > 0
                  ? `一键导入 ${items.length} 项已归类任务`
                  : '请先粘贴计划'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
