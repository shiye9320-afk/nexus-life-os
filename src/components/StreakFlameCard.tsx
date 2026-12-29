import React, { useEffect, useRef, useState } from 'react';

interface StreakFlameCardProps {
  /** 连续活跃打卡天数 */
  streakDays: number;
  /** 近 7 天每日是否活跃（长度 7，升序） */
  recent7Active: boolean[];
  /** 点击互动触发火焰余烬庆祝回调 */
  onCelebrate?: () => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

/**
 * Mose.lol Glyph Wheel · 方案 A 暗黑火焰连击卡
 * - 实时绘制动态摇曳火焰，点击打卡按钮瞬间爆散红/黄余烬粒子
 * - 数字切换带 400ms 柔焦模糊过渡，下方 7 格显示近一周连击节奏
 */
export const StreakFlameCard: React.FC<StreakFlameCardProps> = ({
  streakDays,
  recent7Active,
  onCelebrate,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sparksRef = useRef<Spark[]>([]);
  const [pulseTick, setPulseTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, 48, 48);
      const sway = Math.sin(Date.now() * 0.0065) * 2.6;

      // 外焰亮红橙
      ctx.fillStyle = '#ff3b22';
      ctx.beginPath();
      ctx.moveTo(24 + sway, 4);
      ctx.quadraticCurveTo(40, 19, 35, 35);
      ctx.quadraticCurveTo(24, 46, 13, 35);
      ctx.quadraticCurveTo(8, 19, 24 + sway, 4);
      ctx.fill();

      // 内焰荧光柠檬黄
      ctx.fillStyle = '#ffe600';
      ctx.beginPath();
      ctx.moveTo(24 - sway * 0.5, 15);
      ctx.quadraticCurveTo(33, 26, 29, 36);
      ctx.quadraticCurveTo(24, 41, 19, 36);
      ctx.quadraticCurveTo(15, 26, 24 - sway * 0.5, 15);
      ctx.fill();

      // 余烬粒子
      const arr = sparksRef.current;
      for (let i = arr.length - 1; i >= 0; i--) {
        const s = arr[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.08;
        s.life -= 0.032;
        if (s.life <= 0) {
          arr.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = s.life;
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x, s.y, 3.2, 3.2);
        ctx.globalAlpha = 1;
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const triggerBurst = () => {
    for (let i = 0; i < 22; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.8;
      sparksRef.current.push({
        x: 24,
        y: 26,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.3,
        life: 1,
        color: i % 2 === 0 ? '#ffe600' : '#ff2e2e',
      });
    }
    setPulseTick((v) => v + 1);
    onCelebrate?.();
  };

  return (
    <div className="border-[2.5px] border-white bg-[#141414] p-3.5 text-white">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <canvas ref={canvasRef} width={48} height={48} className="h-12 w-12 shrink-0" />
          <div>
            <div className="font-mono-index text-[10px] font-bold uppercase tracking-widest text-white/60">
              STREAK · 连续自律连击
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span
                key={`${streakDays}-${pulseTick}`}
                className="mose-blur-swap font-mono-index text-[28px] font-black leading-none text-[#ffe600]"
              >
                {String(streakDays).padStart(2, '0')}
              </span>
              <span className="font-mono-index text-[12px] font-black uppercase text-white">
                DAY STREAK
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={triggerBurst}
          className="nb-btn !border-white !shadow-[3px_3px_0_#ffe600] bg-white px-3 py-1.5 font-mono-index text-[11.5px] font-black text-black"
        >
          点火打气 🔥
        </button>
      </div>

      {/* 近 7 日活跃方格条 */}
      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {recent7Active.map((lit, idx) => (
          <div
            key={idx}
            className="h-2.5 border border-white/45 transition-all"
            style={{ background: lit ? '#ffe600' : 'transparent' }}
            title={idx === 6 ? '今天' : `前 ${6 - idx} 天`}
          />
        ))}
      </div>
    </div>
  );
};
