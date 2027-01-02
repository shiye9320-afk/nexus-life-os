import React, { useEffect, useRef, useState } from 'react';
import { triggerHaptic } from '../lib/haptics';

interface StreakFlameCardProps {
  /** 连续活跃打卡天数 */
  streakDays: number;
  /** 近 7 天每日是否活跃（长度 7，升序，最后一项为今天） */
  recent7Active: boolean[];
  /** 近 7 天对应的简短星期标签（如 ['四','五','六','日','一','二','今']） */
  recent7Labels?: string[];
  /** 今日是否已经完成点火或任意打卡 */
  todayActive: boolean;
  /** 今日点击「点火打气」累计加柴次数 */
  todayIgniteClicks: number;
  /** 点击点火打气回调（写入持久化点火签到与火力累加） */
  onIgnite?: () => void | Promise<void>;
}

interface Spark {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  decay: number;
  color: string;
  shape: 'square' | 'diamond' | 'line';
  rot: number;
  vrot: number;
}

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  color: string;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  color: string;
}

interface FloatTag {
  id: number;
  text: string;
}

function getFireLevel(clicks: number, todayActive: boolean): {
  label: string;
  bg: string;
  ink: string;
  boost: number;
} {
  if (clicks >= 10) return { label: 'MAX 爆燃', bg: '#ff2e2e', ink: '#ffffff', boost: 1.38 };
  if (clicks >= 5) return { label: 'LV.3 烈焰', bg: '#ff6b00', ink: '#ffffff', boost: 1.24 };
  if (clicks >= 2) return { label: 'LV.2 旺火', bg: '#ffe600', ink: '#0a0a0a', boost: 1.14 };
  if (clicks >= 1 || todayActive) return { label: 'LV.1 已燃', bg: '#ffe600', ink: '#0a0a0a', boost: 1.05 };
  return { label: '待点燃', bg: '#262626', ink: '#cccccc', boost: 0.88 };
}

/**
 * 包豪斯暗黑机械火焰连击卡（全卡片高清 Canvas 粒子舞台）：
 * - 整张卡片覆盖高分屏抗锯齿 Canvas，火花绝不被 48px 小框裁切；
 * - 平时保持三层活体流体火苗 + 持续飘升细火星；
 * - 点击「点火打气 🔥」瞬间：火焰核心 + 按钮双源爆裂 48+ 颗带拖尾包豪斯火花 + 双层冲击波 + 火焰蹿升 + 卡片机械震感与马达触感。
 */
export const StreakFlameCard: React.FC<StreakFlameCardProps> = ({
  streakDays,
  recent7Active,
  recent7Labels,
  todayActive,
  todayIgniteClicks,
  onIgnite,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const flameAnchorRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const sparksRef = useRef<Spark[]>([]);
  const embersRef = useRef<Ember[]>([]);
  const wavesRef = useRef<Shockwave[]>([]);
  const overdriveRef = useRef(0);
  const baseBoostRef = useRef(1);

  const [pulseTick, setPulseTick] = useState(0);
  const [kickAnim, setKickAnim] = useState(false);
  const [floatTags, setFloatTags] = useState<FloatTag[]>([]);

  const fireLevel = getFireLevel(todayIgniteClicks, todayActive);
  baseBoostRef.current = fireLevel.boost;

  // 全卡片高分屏 Canvas 实时火焰与粒子物理渲染循环
  useEffect(() => {
    const card = cardRef.current;
    const canvas = canvasRef.current;
    if (!card || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = card.clientWidth || 320;
    let height = card.clientHeight || 112;
    let dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      width = Math.max(120, card.clientWidth || 320);
      height = Math.max(96, card.clientHeight || 112);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(card);

    let raf = 0;
    let lastEmberSpawn = 0;

    const getFlameCenter = () => {
      const anchor = flameAnchorRef.current;
      if (!anchor) return { cx: 40, cy: 44 };
      const cr = card.getBoundingClientRect();
      const ar = anchor.getBoundingClientRect();
      return {
        cx: ar.left - cr.left + ar.width / 2,
        cy: ar.top - cr.top + ar.height / 2 + 2,
      };
    };

    const draw = (nowMs: number) => {
      ctx.clearRect(0, 0, width, height);

      // 衰减狂燃能量
      overdriveRef.current = Math.max(0, overdriveRef.current * 0.94 - 0.004);
      const od = overdriveRef.current;
      const scale = baseBoostRef.current * (1 + od * 0.42);

      const { cx, cy } = getFlameCenter();
      const t = nowMs * 0.0075;
      const sway = Math.sin(t) * (2.6 + od * 4.5) + Math.cos(t * 2.1) * (1.2 + od * 2.2);
      const flicker = 1 + Math.sin(t * 1.9) * 0.06 + od * 0.14;

      // 1. 火焰底层热辐射光晕（狂燃时大幅扩亮）
      const glowR = (30 + od * 28) * scale;
      const glow = ctx.createRadialGradient(cx, cy + 2, 3, cx, cy + 2, glowR);
      glow.addColorStop(0, od > 0.2 ? 'rgba(255, 230, 0, 0.55)' : 'rgba(255, 102, 0, 0.34)');
      glow.addColorStop(0.5, 'rgba(255, 46, 46, 0.18)');
      glow.addColorStop(1, 'rgba(255, 46, 46, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy + 2, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 2. 三层流动活体火焰（外焰朱红 + 中焰烈橙 + 内芯柠檬黄 + 炽白火心）
      const hOuter = 23 * scale * flicker;
      const wOuter = 16.5 * scale;
      const baseY = cy + 18;

      // 外焰
      ctx.fillStyle = '#ff2e2e';
      ctx.beginPath();
      ctx.moveTo(cx + sway, baseY - hOuter * 1.55);
      ctx.quadraticCurveTo(cx + wOuter * 1.25, baseY - hOuter * 0.72, cx + wOuter * 0.78, baseY - 2);
      ctx.quadraticCurveTo(cx, baseY + 7, cx - wOuter * 0.78, baseY - 2);
      ctx.quadraticCurveTo(cx - wOuter * 1.25, baseY - hOuter * 0.72, cx + sway, baseY - hOuter * 1.55);
      ctx.fill();

      // 中焰烈橙
      ctx.fillStyle = '#ff7b00';
      ctx.beginPath();
      ctx.moveTo(cx + sway * 0.65, baseY - hOuter * 1.22);
      ctx.quadraticCurveTo(cx + wOuter * 0.88, baseY - hOuter * 0.52, cx + wOuter * 0.52, baseY - 1);
      ctx.quadraticCurveTo(cx, baseY + 5, cx - wOuter * 0.52, baseY - 1);
      ctx.quadraticCurveTo(cx - wOuter * 0.88, baseY - hOuter * 0.52, cx + sway * 0.65, baseY - hOuter * 1.22);
      ctx.fill();

      // 内焰柠檬黄
      ctx.fillStyle = '#ffe600';
      ctx.beginPath();
      ctx.moveTo(cx - sway * 0.45, baseY - hOuter * 0.86);
      ctx.quadraticCurveTo(cx + wOuter * 0.52, baseY - hOuter * 0.34, cx + wOuter * 0.32, baseY - 1);
      ctx.quadraticCurveTo(cx, baseY + 3, cx - wOuter * 0.32, baseY - 1);
      ctx.quadraticCurveTo(cx - wOuter * 0.52, baseY - hOuter * 0.34, cx - sway * 0.45, baseY - hOuter * 0.86);
      ctx.fill();

      // 炽白核心亮点
      ctx.fillStyle = od > 0.25 ? '#ffffff' : 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(cx, baseY - 5.5, 3.2 * scale, 0, Math.PI * 2);
      ctx.fill();

      // 3. 常态持续上升火星余烬（肉眼一眼可见火苗在活蹦乱跳）
      const spawnInterval = od > 0.2 ? 45 : 130;
      if (nowMs - lastEmberSpawn > spawnInterval && embersRef.current.length < 24) {
        lastEmberSpawn = nowMs;
        embersRef.current.push({
          x: cx + (Math.random() - 0.5) * 16,
          y: baseY - 14 - Math.random() * 10,
          vx: (Math.random() - 0.5) * 0.7,
          vy: -(0.7 + Math.random() * 1.2 + od * 1.5),
          size: 1.8 + Math.random() * 2.2,
          life: 1,
          color: Math.random() > 0.4 ? '#ffe600' : '#ff6b00',
        });
      }

      const embers = embersRef.current;
      for (let i = embers.length - 1; i >= 0; i -= 1) {
        const e = embers[i];
        e.x += e.vx + Math.sin(nowMs * 0.01 + i) * 0.22;
        e.y += e.vy;
        e.life -= 0.022;
        if (e.life <= 0) {
          embers.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, e.life);
        ctx.fillStyle = e.color;
        ctx.fillRect(e.x - e.size / 2, e.y - e.size / 2, e.size, e.size);
      }
      ctx.globalAlpha = 1;

      // 4. 冲击波扩散光环
      const waves = wavesRef.current;
      for (let i = waves.length - 1; i >= 0; i -= 1) {
        const w = waves[i];
        w.radius += (w.maxRadius - w.radius) * 0.16 + 2.4;
        w.life -= 0.045;
        if (w.life <= 0) {
          waves.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, w.life * 0.9);
        ctx.strokeStyle = w.color;
        ctx.lineWidth = 2.5 * w.life + 1;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 5. 全卡片爆裂几何火花粒子（带速度拖尾线 + 重力抛物线）
      const sparks = sparksRef.current;
      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const s = sparks[i];
        s.px = s.x;
        s.py = s.y;
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.975;
        s.vy = s.vy * 0.975 + 0.16;
        s.rot += s.vrot;
        s.life -= s.decay;

        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, s.life * 1.15));

        // 速度炽热拖尾线
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(1.2, s.size * 0.55);
        ctx.lineCap = 'square';
        ctx.beginPath();
        ctx.moveTo(s.px, s.py);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();

        // 包豪斯硬边几何火花头
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        ctx.fillStyle = s.color;
        if (s.shape === 'square') {
          ctx.fillRect(-s.size / 2, -s.size / 2, s.size, s.size);
        } else if (s.shape === 'diamond') {
          ctx.rotate(Math.PI / 4);
          ctx.fillRect(-s.size * 0.55, -s.size * 0.55, s.size * 1.1, s.size * 1.1);
        } else {
          ctx.fillRect(-s.size * 0.9, -1, s.size * 1.8, 2.2);
        }
        ctx.restore();
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const spawnBurstAt = (ox: number, oy: number, count: number, spreadSpeed: number) => {
    const palette = ['#ffe600', '#ff2e2e', '#ff7b00', '#ffffff', '#ffe600'];
    const shapes: Spark['shape'][] = ['square', 'diamond', 'line'];
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = spreadSpeed * (0.45 + Math.random() * 0.95);
      sparksRef.current.push({
        x: ox,
        y: oy,
        px: ox,
        py: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (1.4 + Math.random() * 2.2),
        size: 3 + Math.random() * 3.8,
        life: 1,
        decay: 0.014 + Math.random() * 0.014,
        color: palette[i % palette.length],
        shape: shapes[i % shapes.length],
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 0.35,
      });
    }
    wavesRef.current.push(
      { x: ox, y: oy, radius: 6, maxRadius: 72, life: 1, color: '#ffe600' },
      { x: ox, y: oy, radius: 2, maxRadius: 52, life: 0.9, color: '#ff2e2e' },
    );
  };

  const triggerBurst = () => {
    const card = cardRef.current;
    const anchor = flameAnchorRef.current;
    const btn = btnRef.current;

    // 1. 火焰中心 + 按钮位置双源同时爆裂 54 颗包豪斯火花
    if (card) {
      const cr = card.getBoundingClientRect();
      if (anchor) {
        const ar = anchor.getBoundingClientRect();
        spawnBurstAt(ar.left - cr.left + ar.width / 2, ar.top - cr.top + ar.height / 2, 30, 5.6);
      }
      if (btn) {
        const br = btn.getBoundingClientRect();
        spawnBurstAt(br.left - cr.left + br.width / 2, br.top - cr.top + br.height / 2, 24, 5.2);
      }
    }

    // 2. 注入狂燃能量 + 卡片机械震动 + 物理震感
    overdriveRef.current = Math.min(1.6, overdriveRef.current + 1.05);
    setPulseTick((v) => v + 1);
    setKickAnim(true);
    window.setTimeout(() => setKickAnim(false), 240);

    const tagId = Date.now() + Math.random();
    const tagText = !todayActive ? '+1 DAY 🔥' : `🔥 +${todayIgniteClicks + 1}`;
    setFloatTags((prev) => [...prev.slice(-3), { id: tagId, text: tagText }]);
    window.setTimeout(() => {
      setFloatTags((prev) => prev.filter((item) => item.id !== tagId));
    }, 850);

    triggerHaptic(!todayActive ? 'celebrate' : 'check');
    void onIgnite?.();
  };

  return (
    <div
      ref={cardRef}
      className={`relative overflow-hidden border-[2.5px] bg-[#111111] p-3.5 text-white transition-colors duration-200 ${
        kickAnim ? 'nb-flame-kick border-[#ffe600]' : 'border-white'
      }`}
    >
      {/* 全卡片高清粒子火花与三层活体火焰画布（绝不被 48px 小框裁切） */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      />

      <div className="relative z-20 flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* 左侧火焰画布锚点 */}
          <div ref={flameAnchorRef} className="h-14 w-12 shrink-0" aria-hidden="true" />

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-white/75">连续自律连击</span>
              <span
                className="border border-white/60 px-1.5 py-[1px] font-mono-index text-[9.5px] font-black leading-tight"
                style={{ background: fireLevel.bg, color: fireLevel.ink }}
              >
                {fireLevel.label}
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                key={`${streakDays}-${pulseTick}`}
                className="mose-blur-swap font-mono-index text-[30px] font-black leading-none text-[#ffe600]"
              >
                {String(streakDays).padStart(2, '0')}
              </span>
              <span className="text-[12px] font-black text-white">天连击</span>
            </div>
          </div>
        </div>

        {/* 右侧点火打气交互按钮 + 上浮 +1 飘字 */}
        <div className="relative shrink-0">
          {floatTags.map((ft) => (
            <span
              key={ft.id}
              className="nb-flame-float pointer-events-none absolute -top-5 right-1 z-30 whitespace-nowrap border-2 border-black bg-[#ffe600] px-1.5 py-0.5 font-mono-index text-[10.5px] font-black text-black"
            >
              {ft.text}
            </span>
          ))}
          <button
            ref={btnRef}
            type="button"
            onClick={triggerBurst}
            className="nb-btn !border-white !shadow-[3px_3px_0_#ffe600] px-3 py-1.5 font-mono-index text-[11.5px] font-black transition-transform active:scale-95"
            style={{
              background: todayActive ? '#ffe600' : '#ffffff',
              color: '#0a0a0a',
            }}
          >
            {todayIgniteClicks > 0 ? `再加把火 🔥×${todayIgniteClicks}` : '点火打气 🔥'}
          </button>
        </div>
      </div>

      {/* 近 7 日活跃方格条（含星期标记，今天点燃立即点亮荧光黄） */}
      <div className="relative z-20 mt-3 grid grid-cols-7 gap-1.5">
        {recent7Active.map((lit, idx) => {
          const isTodayBar = idx === recent7Active.length - 1;
          const dayLbl = recent7Labels?.[idx] ?? (isTodayBar ? '今' : '');
          return (
            <div key={idx} className="flex flex-col items-center gap-1">
              <div
                className={`h-2.5 w-full border transition-all duration-300 ${
                  isTodayBar && lit ? 'border-[#ffe600] shadow-[0_0_8px_rgba(255,230,0,0.75)]' : 'border-white/45'
                }`}
                style={{
                  background: lit ? (isTodayBar ? '#ffe600' : '#ff6b00') : 'rgba(255,255,255,0.06)',
                }}
                title={isTodayBar ? '今天' : `前 ${6 - idx} 天`}
              />
              {dayLbl && (
                <span
                  className="font-mono-index text-[9px] font-bold leading-none"
                  style={{ color: isTodayBar ? '#ffe600' : 'rgba(255,255,255,0.5)' }}
                >
                  {dayLbl}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
