import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { subscribeToast, type ToastMessage } from '../lib/toast';

/** 全局轻量 Toast 容器（适配手机底栏安全高度与桌面右下角） */
export const ToastHost: React.FC = () => {
  const [items, setItems] = useState<ToastMessage[]>([]);

  useEffect(() => subscribeToast(setItems), []);

  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(86px+env(safe-area-inset-bottom))] z-[80] flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:left-auto lg:right-6 lg:items-end">
      {items.map((item) => {
        const Icon =
          item.tone === 'err' ? AlertCircle : item.tone === 'info' ? Info : CheckCircle2;
        const color =
          item.tone === 'err'
            ? 'var(--danger)'
            : item.tone === 'info'
              ? 'var(--accent)'
              : 'var(--ok)';
        return (
          <div
            key={item.id}
            className="fade-up flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-medium shadow-lg backdrop-blur-md"
            style={{
              background: 'var(--surface)',
              borderColor: 'var(--line-strong)',
              color: 'var(--text)',
            }}
          >
            <Icon size={15} style={{ color }} />
            <span>{item.text}</span>
          </div>
        );
      })}
    </div>
  );
};
