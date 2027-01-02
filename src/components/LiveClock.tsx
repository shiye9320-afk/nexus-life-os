import React, { useEffect, useState } from 'react';

/**
 * 秒级实时时钟（HH:MM + 跳动 :SS）。
 * 把每秒一次的 state 更新隔离在本组件内部，首页其余区域不再跟着每秒重渲染。
 */
export const LiveClock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: number | null = null;
    let disposed = false;

    // 对齐到整秒边界再触发，避免 setInterval 长期漂移
    const schedule = () => {
      const delay = 1000 - (Date.now() % 1000) + 8;
      timer = window.setTimeout(() => {
        if (disposed) return;
        setNow(new Date());
        schedule();
      }, delay);
    };
    schedule();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') setNow(new Date());
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const clockHH = String(now.getHours()).padStart(2, '0');
  const clockMM = String(now.getMinutes()).padStart(2, '0');
  const clockSS = String(now.getSeconds()).padStart(2, '0');

  return (
    <div
      className="flex shrink-0 flex-col items-center justify-center border-r-[3px] bg-[#ffe600] px-3.5 py-3 text-black sm:px-5"
      style={{ borderColor: 'var(--border-ink)' }}
      aria-label={`实时时间 ${clockHH}:${clockMM}:${clockSS}`}
    >
      <div className="font-mono-index text-[28px] font-black leading-none sm:text-[34px]">
        {clockHH}
        <span className="clock-colon">:</span>
        {clockMM}
      </div>
      <span className="font-mono-index mt-1.5 overflow-hidden border border-black bg-[#0a0a0a] px-2 py-[2px] text-[10.5px] font-black leading-none text-[#ffe600]">
        <span key={clockSS} className="nb-sec-tick">
          :{clockSS}
        </span>
      </span>
    </div>
  );
};
