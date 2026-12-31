import { Capacitor, registerPlugin } from '@capacitor/core';

export const APP_WEB_VERSION = '1.6.5';
export const APP_WEB_VERSION_CODE = 13;
export const UPDATE_MANIFEST_URL =
  'https://shiye9320-afk.github.io/nexus-life-os/version.json';

const SKIPPED_VERSION_KEY = 'roseonly-skipped-update-code-v1';

export interface AppVersionInfo {
  isNative: boolean;
  versionCode: number;
  versionName: string;
  canInstallPackages: boolean;
  hasDownloadedApk: boolean;
}

export interface UpdateCheckResult {
  ok: boolean;
  hasUpdate: boolean;
  localVersionCode: number;
  localVersionName: string;
  remoteVersionCode: number;
  remoteVersionName: string;
  releasedAt: string;
  apkUrl: string;
  fallbackUrls: string[];
  sha256: string;
  sizeBytes: number;
  notes: string[];
  canInstallPackages: boolean;
  error?: string;
}

export interface DownloadProgressEvent {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  phase: 'connecting' | 'downloading' | 'verifying' | 'ready';
}

interface NativeAppUpdaterPlugin {
  getAppInfo(): Promise<{
    versionCode: number;
    versionName: string;
    packageName: string;
    canInstallPackages: boolean;
    hasDownloadedApk: boolean;
  }>;
  checkUpdate(options?: { manifestUrl?: string }): Promise<UpdateCheckResult>;
  downloadAndInstall(options: {
    apkUrl: string;
    fallbackUrls?: string[];
    sha256?: string;
  }): Promise<{
    status: 'installing' | 'need_install_permission';
    filePath: string;
    sizeBytes: number;
  }>;
  installDownloadedApk(): Promise<{ status: 'installing' | 'need_install_permission' }>;
  openInstallPermissionSettings(): Promise<{ opened: boolean }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeAppUpdater = registerPlugin<NativeAppUpdaterPlugin>('AppUpdater');

type UpdatePromptListener = (result: UpdateCheckResult) => void;
const promptListeners = new Set<UpdatePromptListener>();

export function subscribeUpdatePrompt(listener: UpdatePromptListener): () => void {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}

export function triggerUpdatePrompt(result: UpdateCheckResult): void {
  promptListeners.forEach((fn) => fn(result));
}

export function markVersionSkipped(versionCode: number): void {
  try {
    localStorage.setItem(SKIPPED_VERSION_KEY, String(versionCode));
  } catch {
    // 忽略
  }
}

export function getSkippedVersionCode(): number {
  try {
    return Number(localStorage.getItem(SKIPPED_VERSION_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

/** 读取当前运行端真实版本号 */
export async function getCurrentAppInfo(): Promise<AppVersionInfo> {
  if (Capacitor.isNativePlatform()) {
    try {
      const info = await NativeAppUpdater.getAppInfo();
      return {
        isNative: true,
        versionCode: Number(info.versionCode) || APP_WEB_VERSION_CODE,
        versionName: info.versionName || APP_WEB_VERSION,
        canInstallPackages: Boolean(info.canInstallPackages),
        hasDownloadedApk: Boolean(info.hasDownloadedApk),
      };
    } catch {
      return {
        isNative: true,
        versionCode: APP_WEB_VERSION_CODE,
        versionName: APP_WEB_VERSION,
        canInstallPackages: false,
        hasDownloadedApk: false,
      };
    }
  }
  return {
    isNative: false,
    versionCode: APP_WEB_VERSION_CODE,
    versionName: APP_WEB_VERSION,
    canInstallPackages: false,
    hasDownloadedApk: false,
  };
}

/** 检查远端是否有新版安装包 */
export async function checkAppUpdate(): Promise<UpdateCheckResult> {
  if (Capacitor.isNativePlatform()) {
    return NativeAppUpdater.checkUpdate({ manifestUrl: UPDATE_MANIFEST_URL });
  }

  // 网页版同样支持拉取远端最新 APK 信息以便直接下载新版安装包
  try {
    const res = await fetch(`${UPDATE_MANIFEST_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remote = (await res.json()) as {
      versionCode?: number;
      versionName?: string;
      releasedAt?: string;
      apkUrl?: string;
      fallbackUrls?: string[];
      sha256?: string;
      sizeBytes?: number;
      notes?: string[];
    };
    const remoteCode = Number(remote.versionCode) || 0;
    return {
      ok: true,
      hasUpdate: remoteCode > APP_WEB_VERSION_CODE && Boolean(remote.apkUrl),
      localVersionCode: APP_WEB_VERSION_CODE,
      localVersionName: APP_WEB_VERSION,
      remoteVersionCode: remoteCode,
      remoteVersionName: remote.versionName || '',
      releasedAt: remote.releasedAt || '',
      apkUrl: remote.apkUrl || '',
      fallbackUrls: Array.isArray(remote.fallbackUrls) ? remote.fallbackUrls : [],
      sha256: remote.sha256 || '',
      sizeBytes: Number(remote.sizeBytes) || 0,
      notes: Array.isArray(remote.notes) ? remote.notes : [],
      canInstallPackages: false,
    };
  } catch (err) {
    return {
      ok: false,
      hasUpdate: false,
      localVersionCode: APP_WEB_VERSION_CODE,
      localVersionName: APP_WEB_VERSION,
      remoteVersionCode: 0,
      remoteVersionName: '',
      releasedAt: '',
      apkUrl: '',
      fallbackUrls: [],
      sha256: '',
      sizeBytes: 0,
      notes: [],
      canInstallPackages: false,
      error: err instanceof Error ? err.message : '检查更新失败',
    };
  }
}

/** 在安卓端下载新版 APK 并自动唤起覆盖安装 */
export async function startNativeUpdateDownload(
  update: UpdateCheckResult,
  onProgress: (ev: DownloadProgressEvent) => void,
): Promise<'installing' | 'need_install_permission'> {
  const handle = await NativeAppUpdater.addListener('downloadProgress', onProgress);
  try {
    const res = await NativeAppUpdater.downloadAndInstall({
      apkUrl: update.apkUrl,
      fallbackUrls: update.fallbackUrls,
      sha256: update.sha256,
    });
    return res.status;
  } finally {
    await handle.remove().catch(() => undefined);
  }
}

/** 直接安装已下载校验好的本地更新包（授权返回后秒装不重下） */
export async function installReadyApk(): Promise<'installing' | 'need_install_permission'> {
  const res = await NativeAppUpdater.installDownloadedApk();
  return res.status;
}

/** 一键打开手机系统里「允许 Roseonly💐 安装未知应用」授权页 */
export async function openInstallUnknownSourcesSettings(): Promise<void> {
  await NativeAppUpdater.openInstallPermissionSettings();
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
