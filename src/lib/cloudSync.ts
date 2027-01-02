import {
  applyDatabaseSnapshotData,
  exportDatabaseSnapshotData,
  mergeDeletedTombstones,
  readDeletedTombstones,
  writeDeletedTombstones,
  type DatabaseSnapshotData,
  type DeletedTombstonesMap,
} from './db';
import {
  exportRawAccountsForCloud,
  getAuthSession,
  mergeCloudAccountsIntoLocal,
  registerCloudAuthHooks,
  type LocalUserAccount,
} from './auth';
import type { BodyMetricRecord, DayMarksMap, KvItem } from '../types/models';
import { mergeStreakIgnitions, STREAK_IGNITIONS_KV_KEY } from './streak';

export const DEFAULT_CLOUD_OWNER = 'shiye9320-afk';
export const DEFAULT_CLOUD_REPO = 'roseonly-private-vault';
export const DEFAULT_CLOUD_BRANCH = 'main';

const CLOUD_CONFIG_KEY = 'roseonly-private-cloud-cfg-v1';
const PAIRING_PREFIX = 'roseonly-cloud://v1/';
const ACCOUNTS_PATH = 'vault/accounts.json';

export interface CloudSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  /** 仅保存在本机 localStorage 的 GitHub Personal Access Token（绝不写入源码） */
  token: string;
  autoSync: boolean;
  lastSyncAt: string;
  lastSyncMessage: string;
}

export interface CloudSyncState {
  config: CloudSyncConfig;
  configured: boolean;
  syncing: boolean;
  lastError: string;
}

interface CloudAccountsFile {
  version: 1;
  updatedAt: string;
  accounts: LocalUserAccount[];
}

interface CloudAccountDbFile {
  version: 1;
  accountId: string;
  username: string;
  updatedAt: string;
  data: DatabaseSnapshotData;
  /** 跨设备删除墓碑表（table:id -> deletedAt ISO），确保任一设备删除后另一台同步删除永不复活 */
  deletedIds?: DeletedTombstonesMap;
}

type StateListener = (state: CloudSyncState) => void;
const listeners = new Set<StateListener>();

function loadConfig(): CloudSyncConfig {
  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<CloudSyncConfig>;
      return {
        owner: (p.owner || DEFAULT_CLOUD_OWNER).trim(),
        repo: (p.repo || DEFAULT_CLOUD_REPO).trim(),
        branch: (p.branch || DEFAULT_CLOUD_BRANCH).trim(),
        token: (p.token || '').trim(),
        autoSync: p.autoSync !== false,
        lastSyncAt: p.lastSyncAt || '',
        lastSyncMessage: p.lastSyncMessage || '',
      };
    }
  } catch {
    // 忽略读取异常
  }
  return {
    owner: DEFAULT_CLOUD_OWNER,
    repo: DEFAULT_CLOUD_REPO,
    branch: DEFAULT_CLOUD_BRANCH,
    token: '',
    autoSync: true,
    lastSyncAt: '',
    lastSyncMessage: '',
  };
}

let state: CloudSyncState = (() => {
  const cfg = loadConfig();
  return {
    config: cfg,
    configured: Boolean(cfg.token && cfg.owner && cfg.repo),
    syncing: false,
    lastError: '',
  };
})();

function persistConfig(cfg: CloudSyncConfig): void {
  try {
    localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // 忽略存储限制
  }
}

function emit(): void {
  const snapshot: CloudSyncState = {
    ...state,
    config: { ...state.config },
  };
  listeners.forEach((fn) => fn(snapshot));
}

export function getCloudSyncState(): CloudSyncState {
  return { ...state, config: { ...state.config } };
}

export function subscribeCloudSync(listener: StateListener): () => void {
  listeners.add(listener);
  listener(getCloudSyncState());
  return () => {
    listeners.delete(listener);
  };
}

export function isCloudConfigured(): boolean {
  return Boolean(state.config.token && state.config.owner && state.config.repo);
}

/** 更新私人云配置并持久化至本机 */
export function saveCloudSyncConfig(patch: Partial<CloudSyncConfig>): CloudSyncState {
  const nextCfg: CloudSyncConfig = {
    ...state.config,
    ...patch,
    owner: (patch.owner ?? state.config.owner).trim() || DEFAULT_CLOUD_OWNER,
    repo: (patch.repo ?? state.config.repo).trim() || DEFAULT_CLOUD_REPO,
    branch: (patch.branch ?? state.config.branch).trim() || DEFAULT_CLOUD_BRANCH,
    token: (patch.token ?? state.config.token).trim(),
  };
  persistConfig(nextCfg);
  state = {
    ...state,
    config: nextCfg,
    configured: Boolean(nextCfg.token && nextCfg.owner && nextCfg.repo),
    lastError: '',
  };
  emit();
  return getCloudSyncState();
}

/** 清除本机私人云密钥（退出绑定，不影响云端与本机已保存数据） */
export function clearCloudSyncConfig(): void {
  saveCloudSyncConfig({ token: '', lastSyncMessage: '已断开私人云绑定' });
}

/** 安全的 UTF-8 Base64 编解码（完全支持中文、Emoji、自定义头像 DataURL） */
function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** 生成跨设备 3 秒速连配对口令（仅给自己通过微信文件传输助手在手机与电脑间传递） */
export function exportCloudPairingCode(): string {
  if (!isCloudConfigured()) {
    throw new Error('请先在本机绑定 GitHub 私人云密钥');
  }
  const payload = JSON.stringify({
    o: state.config.owner,
    r: state.config.repo,
    b: state.config.branch,
    t: state.config.token,
  });
  return `${PAIRING_PREFIX}${utf8ToBase64(payload)}`;
}

/** 解析并导入从另一台设备复制的私人云配对口令 */
export function importCloudPairingCode(rawInput: string): CloudSyncConfig {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('请先粘贴私人云配对口令或 GitHub Token');
  }

  // 直接贴 GitHub Token（ghp_ / github_pat_）也智能支持，默认连入你的私密库！
  if (/^(ghp_|github_pat_|gho_)/i.test(trimmed)) {
    return saveCloudSyncConfig({
      owner: DEFAULT_CLOUD_OWNER,
      repo: DEFAULT_CLOUD_REPO,
      branch: DEFAULT_CLOUD_BRANCH,
      token: trimmed,
    }).config;
  }

  if (!trimmed.startsWith(PAIRING_PREFIX)) {
    throw new Error('配对口令格式不正确，请粘贴完整的 roseonly-cloud:// 口令或 GitHub Token');
  }

  try {
    const jsonStr = base64ToUtf8(trimmed.slice(PAIRING_PREFIX.length));
    const parsed = JSON.parse(jsonStr) as { o?: string; r?: string; b?: string; t?: string };
    if (!parsed.t) {
      throw new Error('口令中缺少访问密钥');
    }
    return saveCloudSyncConfig({
      owner: parsed.o || DEFAULT_CLOUD_OWNER,
      repo: parsed.r || DEFAULT_CLOUD_REPO,
      branch: parsed.b || DEFAULT_CLOUD_BRANCH,
      token: parsed.t,
    }).config;
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : '配对口令解析失败');
  }
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

function repoApiUrl(cfg: CloudSyncConfig, subPath = ''): string {
  const owner = encodeURIComponent(cfg.owner);
  const repo = encodeURIComponent(cfg.repo);
  return `https://api.github.com/repos/${owner}/${repo}${subPath}`;
}

/** 校验私人云连接、读写权限与仓库私密性 */
export async function testCloudConnection(
  overrideCfg?: Partial<CloudSyncConfig>,
): Promise<{ ok: boolean; isPrivate: boolean; repoFullName: string; canPush: boolean }> {
  const cfg: CloudSyncConfig = { ...state.config, ...overrideCfg };
  if (!cfg.token) {
    throw new Error('请先输入 GitHub 访问密钥（Token）');
  }

  const res = await fetch(`${repoApiUrl(cfg)}?t=${Date.now()}`, {
    method: 'GET',
    headers: githubHeaders(cfg.token),
    cache: 'no-store',
  });

  if (res.status === 401) {
    throw new Error('密钥无效或已过期，请检查 GitHub Token 是否粘贴完整');
  }
  if (res.status === 404) {
    throw new Error(
      `找不到仓库 ${cfg.owner}/${cfg.repo}，请确认 Token 已勾选该私有仓库的 Contents 读写权限`,
    );
  }
  if (!res.ok) {
    throw new Error(`连接 GitHub 失败（HTTP ${res.status}）`);
  }

  const data = (await res.json()) as {
    full_name?: string;
    private?: boolean;
    permissions?: { push?: boolean };
  };

  const isPrivate = Boolean(data.private);
  if (!isPrivate) {
    throw new Error('安全拦截：检测到该仓库为公开仓库！为保护个人隐私，仅允许同步至私有仓库');
  }

  return {
    ok: true,
    isPrivate,
    repoFullName: data.full_name || `${cfg.owner}/${cfg.repo}`,
    canPush: data.permissions?.push !== false,
  };
}

async function readCloudJsonFile<T>(
  cfg: CloudSyncConfig,
  filePath: string,
): Promise<{ data: T | null; sha: string | null }> {
  const url = `${repoApiUrl(cfg, `/contents/${filePath}`)}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: githubHeaders(cfg.token),
    cache: 'no-store',
  });

  if (res.status === 404) {
    return { data: null, sha: null };
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('私人云鉴权失败，请检查 Token 权限（需 Contents: Read and write）');
  }
  if (!res.ok) {
    throw new Error(`读取云端文件失败（HTTP ${res.status}）`);
  }

  const body = (await res.json()) as {
    sha?: string;
    content?: string;
    encoding?: string;
    download_url?: string;
  };

  let text = '';
  if (body.content && body.encoding === 'base64') {
    text = base64ToUtf8(body.content);
  } else if (body.download_url) {
    // 大于 1MB 的文件回退 Git Blob API 读取
    const blobRes = await fetch(repoApiUrl(cfg, `/git/blobs/${body.sha}`), {
      headers: githubHeaders(cfg.token),
      cache: 'no-store',
    });
    if (!blobRes.ok) throw new Error(`读取云端大文件失败（HTTP ${blobRes.status}）`);
    const blobBody = (await blobRes.json()) as { content?: string };
    text = blobBody.content ? base64ToUtf8(blobBody.content) : '';
  }

  if (!text.trim()) {
    return { data: null, sha: body.sha ?? null };
  }
  return {
    data: JSON.parse(text) as T,
    sha: body.sha ?? null,
  };
}

async function writeCloudJsonFile<T>(
  cfg: CloudSyncConfig,
  filePath: string,
  payload: T,
  commitMessage: string,
  existingSha?: string | null,
): Promise<string> {
  const jsonText = JSON.stringify(payload);
  const contentB64 = utf8ToBase64(jsonText);

  const attemptWrite = async (sha: string | null) => {
    const body: Record<string, unknown> = {
      message: commitMessage,
      content: contentB64,
      branch: cfg.branch,
    };
    if (sha) body.sha = sha;

    return fetch(repoApiUrl(cfg, `/contents/${filePath}`), {
      method: 'PUT',
      headers: githubHeaders(cfg.token),
      body: JSON.stringify(body),
    });
  };

  let res = await attemptWrite(existingSha ?? null);
  if (res.status === 409 || res.status === 422) {
    // 并发冲突：重取最新 sha 后自动重试一次
    const latest = await readCloudJsonFile<T>(cfg, filePath);
    res = await attemptWrite(latest.sha);
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error('私人云写入被拒，请确认 Token 已开启该私有仓库的 Contents: Read and write');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`上传私人云失败（HTTP ${res.status}）${errText ? `: ${errText.slice(0, 80)}` : ''}`);
  }

  const out = (await res.json()) as { content?: { sha?: string } };
  return out.content?.sha || '';
}

/** 按主键 id 做无损并集合并，同时严格过滤跨设备删除墓碑（彻底杜绝删后复活） */
function mergeById<T extends { id: string; updatedAt?: string; createdAt?: string; done?: boolean }>(
  localList: T[],
  remoteList: T[],
  deletedIds: DeletedTombstonesMap,
  tableName: string,
): T[] {
  const isTombstoned = (item: T): boolean => {
    const delTs = deletedIds[`${tableName}:${item.id}`];
    if (!delTs) return false;
    // 若该条记录没有更新时间戳（例如饮水记录 waterLogs / 餐食 meals），命中墓碑即直接删除
    const itemTs = item.updatedAt || item.createdAt || '';
    if (!itemTs) return true;
    return delTs >= itemTs;
  };

  const map = new Map<string, T>();
  for (const item of remoteList) {
    if (item && item.id && !isTombstoned(item)) {
      map.set(item.id, item);
    }
  }
  for (const item of localList) {
    if (!item || !item.id || isTombstoned(item)) continue;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      continue;
    }
    const prevTs = prev.updatedAt || prev.createdAt || '';
    const currTs = item.updatedAt || item.createdAt || '';
    if (currTs && prevTs && currTs !== prevTs) {
      map.set(item.id, currTs > prevTs ? item : prev);
    } else if (typeof item.done === 'boolean' && typeof prev.done === 'boolean' && item.done !== prev.done) {
      map.set(item.id, item.done ? item : prev);
    } else {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/** 智能深合并 KV 表（保护重要日 5 色标注、体测数组、定制健身课表与目标设置不互相覆盖丢失） */
function mergeKvLists(localKv: KvItem[], remoteKv: KvItem[]): KvItem[] {
  const map = new Map<string, unknown>();
  for (const item of remoteKv) {
    if (item && item.key) map.set(item.key, item.value);
  }
  for (const item of localKv) {
    if (!item || !item.key) continue;
    const remoteVal = map.get(item.key);
    if (remoteVal === undefined) {
      map.set(item.key, item.value);
      continue;
    }

    // 重要日颜色标注：按日期键深合并，同日取 updatedAt 更新者
    if (item.key === 'day-marks-v1' && typeof item.value === 'object' && typeof remoteVal === 'object') {
      const mergedMarks: DayMarksMap = { ...(remoteVal as DayMarksMap) };
      for (const [dk, info] of Object.entries(item.value as DayMarksMap)) {
        const old = mergedMarks[dk];
        if (!old || (info.updatedAt || '') >= (old.updatedAt || '')) {
          mergedMarks[dk] = info;
        }
      }
      map.set(item.key, mergedMarks);
      continue;
    }

    // 点火打气连击记录：按日期键深合并，双端连击天数与加柴次数无损累加
    if (item.key === STREAK_IGNITIONS_KV_KEY) {
      map.set(item.key, mergeStreakIgnitions(item.value, remoteVal));
      continue;
    }

    // 体测记录数组：按 date 去重合并取最新 updatedAt
    if (item.key === 'body-metrics' && Array.isArray(item.value) && Array.isArray(remoteVal)) {
      const byDate = new Map<string, BodyMetricRecord>();
      for (const m of remoteVal as BodyMetricRecord[]) {
        if (m?.date) byDate.set(m.date, m);
      }
      for (const m of item.value as BodyMetricRecord[]) {
        if (!m?.date) continue;
        const old = byDate.get(m.date);
        if (!old || (m.updatedAt || '') >= (old.updatedAt || '')) {
          byDate.set(m.date, m);
        }
      }
      map.set(item.key, Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date)));
      continue;
    }

    // AI 配置：若本地 apiKey 为空而云端有，则保留云端配置
    if (
      item.key === 'aiConfig' &&
      typeof item.value === 'object' &&
      typeof remoteVal === 'object' &&
      !(item.value as { apiKey?: string }).apiKey &&
      (remoteVal as { apiKey?: string }).apiKey
    ) {
      continue;
    }

    map.set(item.key, item.value);
  }
  return Array.from(map.entries()).map(([key, value]) => ({ key, value }));
}

function mergeSnapshots(
  local: DatabaseSnapshotData,
  remote: DatabaseSnapshotData,
  deletedIds: DeletedTombstonesMap,
): DatabaseSnapshotData {
  return {
    tasks: mergeById(local.tasks, remote.tasks, deletedIds, 'tasks'),
    goals: mergeById(local.goals, remote.goals, deletedIds, 'goals'),
    countdowns: mergeById(local.countdowns, remote.countdowns, deletedIds, 'countdowns'),
    waterLogs: mergeById(local.waterLogs, remote.waterLogs, deletedIds, 'waterLogs'),
    meals: mergeById(local.meals, remote.meals, deletedIds, 'meals'),
    workouts: mergeById(local.workouts, remote.workouts, deletedIds, 'workouts'),
    transactions: mergeById(local.transactions, remote.transactions, deletedIds, 'transactions'),
    notes: mergeById(local.notes, remote.notes, deletedIds, 'notes'),
    reviews: mergeById(local.reviews, remote.reviews, deletedIds, 'reviews'),
    kv: mergeKvLists(local.kv, remote.kv),
  };
}

/** 从私人云拉取账号目录并与本机账号列表合并（电脑登录前自动调用，从而识别手机注册过的账号！） */
export async function pullCloudAccountsCatalog(): Promise<number> {
  if (!isCloudConfigured()) return 0;
  const cfg = state.config;
  const { data } = await readCloudJsonFile<CloudAccountsFile>(cfg, ACCOUNTS_PATH);
  if (!data || !Array.isArray(data.accounts) || data.accounts.length === 0) {
    return 0;
  }
  const merged = mergeCloudAccountsIntoLocal(data.accounts);
  return merged.length;
}

/** 将本机与云端账号目录合并并写回云端 */
export async function syncAccountsCatalogWithCloud(): Promise<LocalUserAccount[]> {
  if (!isCloudConfigured()) return exportRawAccountsForCloud();
  const cfg = state.config;
  const remoteRes = await readCloudJsonFile<CloudAccountsFile>(cfg, ACCOUNTS_PATH);
  const remoteList = Array.isArray(remoteRes.data?.accounts) ? remoteRes.data.accounts : [];
  const merged = mergeCloudAccountsIntoLocal(remoteList);

  const payload: CloudAccountsFile = {
    version: 1,
    updatedAt: new Date().toISOString(),
    accounts: merged,
  };
  await writeCloudJsonFile(
    cfg,
    ACCOUNTS_PATH,
    payload,
    `sync(accounts): update catalog (${merged.length})`,
    remoteRes.sha,
  );
  return merged;
}

export type SyncDirection = 'bidirectional' | 'push' | 'pull';

/**
 * 同步当前已登录正式账号（含账号清单 + 头像 + 全部 10 张业务表数据）：
 * - bidirectional（默认推荐）：与云端按 ID 无损合并后双写，手机和电脑的打卡一个都不丢；
 * - push：用本机当前账号数据强制覆盖云端；
 * - pull：用云端数据直接恢复覆盖本机当前账号。
 */
export async function syncCurrentAccountWithCloud(
  direction: SyncDirection = 'bidirectional',
): Promise<{
  accountsCount: number;
  recordsCount: number;
  syncedAt: string;
}> {
  if (!isCloudConfigured()) {
    throw new Error('尚未绑定私人云密钥');
  }
  if (state.syncing) {
    throw new Error('正在同步中，请稍候');
  }

  const session = getAuthSession();
  const cfg = state.config;
  state = { ...state, syncing: true, lastError: '' };
  emit();

  try {
    // 1. 先同步账号目录（保证电脑/手机头像、昵称、密码摘要互通）
    const mergedAccounts =
      direction === 'pull'
        ? (() => {
            return readCloudJsonFile<CloudAccountsFile>(cfg, ACCOUNTS_PATH).then((r) =>
              mergeCloudAccountsIntoLocal(r.data?.accounts ?? []),
            );
          })()
        : syncAccountsCatalogWithCloud();

    const finalAccounts = await mergedAccounts;

    // 2. 若当前处于正式账号，同步该账号专属的 10 表隔离库（含跨设备删除墓碑）
    let recordsCount = 0;
    if (session.mode === 'user' && session.user) {
      const dbFilePath = `vault/db_${session.user.id}.json`;
      const localSnap = await exportDatabaseSnapshotData();
      const localDeleted = readDeletedTombstones();
      const remoteRes = await readCloudJsonFile<CloudAccountDbFile>(cfg, dbFilePath);
      const remoteDeleted = remoteRes.data?.deletedIds ?? {};

      if (direction === 'pull') {
        if (remoteRes.data?.data) {
          writeDeletedTombstones(remoteDeleted);
          recordsCount = await applyDatabaseSnapshotData(remoteRes.data.data, true);
        } else {
          recordsCount = countSnapshotRecords(localSnap);
        }
      } else if (direction === 'push') {
        recordsCount = countSnapshotRecords(localSnap);
        const payload: CloudAccountDbFile = {
          version: 1,
          accountId: session.user.id,
          username: session.user.username,
          updatedAt: new Date().toISOString(),
          data: localSnap,
          deletedIds: localDeleted,
        };
        await writeCloudJsonFile(
          cfg,
          dbFilePath,
          payload,
          `sync(push): ${session.user.username} (${recordsCount} records)`,
          remoteRes.sha,
        );
      } else {
        // 智能双向无损合并（同步传播删除墓碑，overwrite=true 干净同步本机已删项）
        const mergedDeleted = mergeDeletedTombstones(localDeleted, remoteDeleted);
        writeDeletedTombstones(mergedDeleted);
        const mergedSnap = remoteRes.data?.data
          ? mergeSnapshots(localSnap, remoteRes.data.data, mergedDeleted)
          : localSnap;
        recordsCount = await applyDatabaseSnapshotData(mergedSnap, true);
        const payload: CloudAccountDbFile = {
          version: 1,
          accountId: session.user.id,
          username: session.user.username,
          updatedAt: new Date().toISOString(),
          data: mergedSnap,
          deletedIds: mergedDeleted,
        };
        await writeCloudJsonFile(
          cfg,
          dbFilePath,
          payload,
          `sync(merge): ${session.user.username} (${recordsCount} records)`,
          remoteRes.sha,
        );
      }
    }

    const syncedAt = new Date().toISOString();
    const labelMap: Record<SyncDirection, string> = {
      bidirectional: '双向无损同步成功',
      push: '已上传本机数据至私人云',
      pull: '已从私人云拉取恢复',
    };
    const nextCfg: CloudSyncConfig = {
      ...state.config,
      lastSyncAt: syncedAt,
      lastSyncMessage:
        session.mode === 'user'
          ? `${labelMap[direction]}（${recordsCount} 条记录）`
          : `已同步云端账号清单（${finalAccounts.length} 个账号）`,
    };
    persistConfig(nextCfg);
    state = {
      ...state,
      config: nextCfg,
      syncing: false,
      lastError: '',
    };
    emit();

    return {
      accountsCount: finalAccounts.length,
      recordsCount,
      syncedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '私人云同步失败';
    state = { ...state, syncing: false, lastError: msg };
    emit();
    throw new Error(msg);
  }
}

function countSnapshotRecords(s: DatabaseSnapshotData): number {
  return (
    s.tasks.length +
    s.goals.length +
    s.countdowns.length +
    s.waterLogs.length +
    s.meals.length +
    s.workouts.length +
    s.transactions.length +
    s.notes.length +
    s.reviews.length
  );
}

// 启动时自动向 auth 模块注册私人云钩子（使电脑端可直接用手机注册过的账号密码登录并拉回数据）
registerCloudAuthHooks({
  isConfigured: isCloudConfigured,
  pullAccountsCatalog: pullCloudAccountsCatalog,
  syncAfterAuthChange: async () => {
    if (!isCloudConfigured() || state.syncing) return;
    await syncCurrentAccountWithCloud('bidirectional');
  },
});
