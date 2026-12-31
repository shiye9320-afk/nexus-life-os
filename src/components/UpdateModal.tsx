import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Download, ShieldCheck, X, Settings, CheckCircle2, Loader2 } from 'lucide-react';
import {
  checkAppUpdate,
  formatBytes,
  getSkippedVersionCode,
  installReadyApk,
  markVersionSkipped,
  openInstallUnknownSourcesSettings,
  startNativeUpdateDownload,
  subscribeUpdatePrompt,
  type DownloadProgressEvent,
  type UpdateCheckResult,
} from '../lib/appUpdater';
import { showToast } from '../lib/toast';

/**
 * Roseonly💐 自动检测更新与覆盖安装弹窗（包豪斯硬边风格）
 * - App 启动 2.5 秒后自动静默检测远端 version.json；
 * - 发现新版本立即弹窗展示亮点、实时下载进度条、SHA-256 校验与一键系统覆盖安装（保留所有账号和数据）；
 * - 首次更新若缺少「允许安装未知应用」权限，引导开启后回到 App 直接秒装无需重新下载。
 */
export const UpdateModal: React.FC = () => {
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [stage, setStage] = useState<
    'idle' | 'downloading' | 'need_permission' | 'installing' | 'error'
  >('idle');
  const [progress, setProgress] = useState<DownloadProgressEvent>({
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    phase: 'connecting',
  });
  const [errMsg, setErrMsg] = useState('');

  // 防并发/防打扰状态引用（避免切回前台或下载中重复弹窗）
  const activeModalRef = useRef(false);
  const busyCheckRef = useRef(false);
  const lastSuccessCheckAtRef = useRef(0);
  const dismissedInSessionRef = useRef<{ code: number; at: number }>({ code: 0, at: 0 });

  useEffect(() => {
    activeModalRef.current = updateInfo !== null;
  }, [updateInfo]);

  // 自动静默检测更新：支持冷启动 1.2s 检更、网络波动自动重试、以及每次从后台切回前台自动检更
  useEffect(() => {
    const unsub = subscribeUpdatePrompt((res) => {
      setUpdateInfo(res);
      setStage('idle');
      setErrMsg('');
      setProgress({ percent: 0, downloadedBytes: 0, totalBytes: 0, phase: 'connecting' });
    });

    if (!Capacitor.isNativePlatform()) return unsub;

    let disposed = false;
    let retryTimer: number | null = null;
    let appStateHandle: { remove: () => Promise<void> } | null = null;

    const runSilentCheck = async (reason: 'launch' | 'resume' | 'retry') => {
      if (disposed || busyCheckRef.current || activeModalRef.current) return;
      const now = Date.now();
      // 回前台触发时做 15 秒短节流，防止频繁切屏重复请求；失败后不节流
      if (reason === 'resume' && now - lastSuccessCheckAtRef.current < 15000) {
        return;
      }

      busyCheckRef.current = true;
      try {
        const res = await checkAppUpdate();
        if (disposed) return;

        if (!res.ok) {
          // 冷启动网络尚未就绪时，6 秒后自动补重试 1 次
          if (reason === 'launch' && retryTimer === null) {
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              void runSilentCheck('retry');
            }, 6000);
          }
          return;
        }

        lastSuccessCheckAtRef.current = Date.now();

        if (!res.hasUpdate) return;
        if (res.remoteVersionCode <= getSkippedVersionCode()) return;

        // 用户若刚刚手动点了右上角 × 关闭同一版本，10 分钟内不重复打扰；但只要线上又发了更新版本立刻弹！
        const dismissed = dismissedInSessionRef.current;
        if (
          dismissed.code === res.remoteVersionCode &&
          Date.now() - dismissed.at < 10 * 60 * 1000
        ) {
          return;
        }

        setUpdateInfo(res);
        setStage('idle');
        setErrMsg('');
      } catch {
        if (reason === 'launch' && retryTimer === null && !disposed) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            void runSilentCheck('retry');
          }, 6000);
        }
      } finally {
        busyCheckRef.current = false;
      }
    };

    const launchTimer = window.setTimeout(() => {
      void runSilentCheck('launch');
    }, 1200);

    // 监听安卓原生从后台/锁屏切回前台事件，热启动同样自动弹新版本提醒
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void runSilentCheck('resume');
      }
    }).then((h) => {
      if (disposed) h.remove().catch(() => undefined);
      else appStateHandle = h;
    });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSilentCheck('resume');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      window.clearTimeout(launchTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      appStateHandle?.remove().catch(() => undefined);
      document.removeEventListener('visibilitychange', onVisibility);
      unsub();
    };
  }, []);

  // 当用户刚从「允许安装未知应用」系统设置页授权返回 App 时，自动拉起刚才下好的安装包！
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || stage !== 'need_permission') return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive || disposed) return;
      installReadyApk()
        .then((st) => {
          if (st === 'installing') {
            setStage('installing');
            showToast('已打开系统覆盖安装界面，请点击「更新」完成升级 ✓');
          }
        })
        .catch(() => undefined);
    }).then((h) => {
      if (disposed) h.remove().catch(() => undefined);
      else handle = h;
    });

    return () => {
      disposed = true;
      handle?.remove().catch(() => undefined);
    };
  }, [stage]);

  if (!updateInfo) return null;

  const isNative = Capacitor.isNativePlatform();

  const handleClose = () => {
    if (stage === 'downloading') return;
    if (updateInfo?.remoteVersionCode) {
      dismissedInSessionRef.current = {
        code: updateInfo.remoteVersionCode,
        at: Date.now(),
      };
    }
    setUpdateInfo(null);
  };

  const handleSkipVersion = () => {
    if (updateInfo.remoteVersionCode > 0) {
      markVersionSkipped(updateInfo.remoteVersionCode);
    }
    setUpdateInfo(null);
    showToast(`已暂缓 v${updateInfo.remoteVersionName} 提醒，随时可在「我的」页检查更新`, 'info');
  };

  const handleStartDownload = async () => {
    if (!isNative) {
      window.open(updateInfo.apkUrl, '_blank', 'noopener,noreferrer');
      showToast('已开始下载新版安卓安装包');
      return;
    }

    setStage('downloading');
    setErrMsg('');
    setProgress({ percent: 0, downloadedBytes: 0, totalBytes: updateInfo.sizeBytes, phase: 'connecting' });

    try {
      const st = await startNativeUpdateDownload(updateInfo, (ev) => setProgress(ev));
      if (st === 'need_install_permission') {
        setStage('need_permission');
        showToast('安装包已下载校验完成！请先开启「允许安装此来源应用」', 'info');
      } else {
        setStage('installing');
        showToast('安装包已就绪，请在系统弹窗中点「更新」即可无损覆盖 ✓');
      }
    } catch (err) {
      setStage('error');
      setErrMsg(err instanceof Error ? err.message : '下载失败，请稍后重试');
    }
  };

  const handleOpenPermission = async () => {
    try {
      await openInstallUnknownSourcesSettings();
    } catch {
      showToast('请在手机设置 → 应用权限中开启「安装未知应用」', 'err');
    }
  };

  const handleInstallReady = async () => {
    try {
      const st = await installReadyApk();
      if (st === 'need_install_permission') {
        showToast('权限尚未打开，正在前往系统授权页', 'info');
        await handleOpenPermission();
      } else {
        setStage('installing');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '启动安装失败，请重新下载', 'err');
      setStage('idle');
    }
  };

  const phaseText =
    progress.phase === 'connecting'
      ? '正在连接高速通道...'
      : progress.phase === 'verifying'
        ? '正在校验安装包完整性 (SHA-256)...'
        : progress.phase === 'ready'
          ? '校验通过，正在拉起覆盖安装...'
          : `正在下载 ${progress.percent}%${
              progress.totalBytes > 0
                ? `（${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}）`
                : ''
            }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="发现新版本"
    >
      <div
        className="w-full max-w-[420px] overflow-hidden border-[3px]"
        style={{
          background: 'var(--surface)',
          color: 'var(--text)',
          borderColor: 'var(--border-ink)',
          boxShadow: '6px 6px 0 var(--border-ink)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div
          className="flex items-center justify-between border-b-[3px] bg-[#0a0a0a] px-4 py-3 text-white"
          style={{ borderColor: 'var(--border-ink)' }}
        >
          <div className="flex items-center gap-2">
            <span className="border-2 border-black bg-[#ffe600] px-2 py-0.5 font-mono-index text-[12px] font-black text-black">
              v{updateInfo.remoteVersionName}
            </span>
            <span className="text-[14.5px] font-black">发现 Roseonly💐 新版本</span>
          </div>
          {stage !== 'downloading' && (
            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭更新弹窗"
              className="flex h-7 w-7 cursor-pointer items-center justify-center border-2 border-white/60 bg-[#1a1a1a] text-white"
            >
              <X size={14} strokeWidth={2.8} />
            </button>
          )}
        </div>

        <div className="space-y-3.5 p-4">
          <div className="flex items-center justify-between font-mono-index text-[12px] font-bold" style={{ color: 'var(--muted)' }}>
            <span>
              当前 v{updateInfo.localVersionName} → 最新 v{updateInfo.remoteVersionName}
            </span>
            {updateInfo.sizeBytes > 0 && <span>{formatBytes(updateInfo.sizeBytes)}</span>}
          </div>

          {updateInfo.notes.length > 0 && (
            <ul
              className="space-y-1.5 border-2 p-3 text-[12.5px] font-bold leading-snug"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
            >
              {updateInfo.notes.map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 inline-block h-2 w-2 shrink-0 bg-[#1a56ff]" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#008744]">
            <ShieldCheck size={15} className="shrink-0" />
            <span>同签名直接覆盖更新，无需卸载，原有账号与打卡记录 100% 保留</span>
          </div>

          {/* 下载实时进度条 */}
          {stage === 'downloading' && (
            <div className="space-y-2 border-2 border-black bg-[#0a0a0a] p-3 text-white">
              <div className="flex items-center gap-2 text-[12px] font-bold text-[#ffe600]">
                <Loader2 size={14} className="animate-spin shrink-0" />
                <span>{phaseText}</span>
              </div>
              <div className="h-3 w-full border border-white/50 bg-[#1f1f1f]">
                <div
                  className="h-full bg-[#1a56ff] transition-all duration-150"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {/* 首次安装未知来源权限引导 */}
          {stage === 'need_permission' && (
            <div className="space-y-2.5 border-2 border-black bg-[#ffe600] p-3 text-black">
              <div className="text-[12.5px] font-black">
                新安装包已下载校验完成 ✓
              </div>
              <div className="text-[11.5px] font-bold leading-snug">
                首次在 App 内自动覆盖升级，需先在手机系统打开「允许 Roseonly💐 安装未知应用」开关；打开后返回本页会自动弹出安装！
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleOpenPermission}
                  className="nb-btn flex-1 bg-[#0a0a0a] py-2 text-[12px] text-[#ffe600]"
                >
                  <Settings size={13} />
                  去开启安装权限
                </button>
                <button
                  type="button"
                  onClick={handleInstallReady}
                  className="nb-btn bg-white px-3 py-2 text-[12px] text-black"
                >
                  已开启，立即安装
                </button>
              </div>
            </div>
          )}

          {stage === 'installing' && (
            <div className="space-y-2 border-2 border-black bg-[#008744] p-3 text-white">
              <div className="flex items-center gap-1.5 text-[12.5px] font-black">
                <CheckCircle2 size={15} />
                已拉起系统覆盖安装窗口
              </div>
              <button
                type="button"
                onClick={handleInstallReady}
                className="nb-btn w-full bg-[#ffe600] py-1.5 text-[12px] text-black"
              >
                若弹窗未出现，点我再次拉起安装
              </button>
            </div>
          )}

          {stage === 'error' && (
            <div className="border-2 border-[#ff2e2e] bg-white px-3 py-2 text-[12px] font-black text-[#ff2e2e]">
              {errMsg}
            </div>
          )}

          {/* 主行动按钮 */}
          {(stage === 'idle' || stage === 'error') && (
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleSkipVersion}
                className="nb-btn px-3 py-2.5 text-[12px]"
                style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
              >
                暂不更新
              </button>
              <button
                type="button"
                onClick={handleStartDownload}
                className="nb-btn flex-1 bg-[#1a56ff] py-2.5 text-[13px] text-white"
              >
                <Download size={15} strokeWidth={2.8} />
                {stage === 'error' ? '重新下载并覆盖安装' : '立即下载并覆盖更新'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
