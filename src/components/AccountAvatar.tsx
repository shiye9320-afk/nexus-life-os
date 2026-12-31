import React from 'react';
import { getAccountBadgeMeta, type PublicAccountInfo } from '../lib/auth';

interface AccountAvatarProps {
  account: PublicAccountInfo | null;
  /** 可选覆盖头像（例如游客头像或注册弹窗中实时预览） */
  avatarUrl?: string | null;
  /** 当 account 为空或预览新注册时可自定义字母和配色 */
  fallbackInitial?: string;
  fallbackBg?: string;
  fallbackInk?: string;
  sizePx?: number;
  borderClassName?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * 全站统一的包豪斯硬边头像方章：
 * - 已上传照片时展示高清居中裁切头像；
 * - 未上传时自动回退为高对比包豪斯首字色块。
 */
export const AccountAvatar: React.FC<AccountAvatarProps> = ({
  account,
  avatarUrl,
  fallbackInitial,
  fallbackBg,
  fallbackInk,
  sizePx = 40,
  borderClassName = 'border-2 border-black',
  className = '',
  style,
}) => {
  const badge = getAccountBadgeMeta(account);
  const src = avatarUrl !== undefined ? avatarUrl : account?.avatarDataUrl || null;
  const initial = fallbackInitial ?? badge.initial;
  const bg = fallbackBg ?? badge.bg;
  const ink = fallbackInk ?? badge.ink;

  const fontSize = Math.max(10, Math.round(sizePx * 0.44));

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden font-mono-index font-black select-none ${borderClassName} ${className}`}
      style={{
        width: `${sizePx}px`,
        height: `${sizePx}px`,
        background: src ? '#ffffff' : bg,
        color: ink,
        fontSize: `${fontSize}px`,
        lineHeight: 1,
        ...style,
      }}
    >
      {src ? (
        <img
          src={src}
          alt={account?.nickname || '头像'}
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  );
};
