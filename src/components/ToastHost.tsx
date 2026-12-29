import React, { useEffect, useState } from 'react';
import { Check, AlertTriangle, Info } from 'lucide-react';
import { subscribeToast, type ToastMessage } from '../lib/toast';

/** 方案 A 硬边黑底亮黄 Toast 容器（适配手机底栏安全高度与桌面右下角） */
export const ToastHost: React.FC = () => {
  const [items, setItems] = useState<ToastMessage[]>([]);

  useEffect(() => subscribeToast(setItems), []);

  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom))] z-[80] flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:left-auto lg:right-6 lg:items-end">
      {items.map((item) => {
        const Icon =
          item.tone === 'err' ? AlertTriangle : item.tone === 'info' ? Info : Check;
        const badgeBg =
          item.tone === 'err'
            ? '#ff2e2e'
            : item.tone === 'info'
              ? '#1a56ff'
              : '#ffe600';
        const badgeInk = item.tone === 'ok' ? '#0a0a0a' : '#ffffff';

        return (
          <div
            key={item.id}
            className="fade-up flex items-center gap-2 border-[2.5px] border-black bg-[#0a0a0a] px-3.5 py-2 text-[12.5px] font-bold text-white"
            style={{ boxShadow: '4px 4px 0 #ffe600' }}
          >
            <span
              className="grid h-5 w-5 shrink-0 place-items-center border border-black"
              style={{ background: badgeBg, color: badgeInk }}
            >
              <Icon size={12} strokeWidth={3} />
            </span>
            <span className="font-mono-index">{item.text}</span>
          </div>
        );
      })}
    </div>
  );
};
