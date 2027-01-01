import {
  AUTH_SESSION_STORAGE_KEY,
  cloneDatabaseData,
  countDatabaseRecords,
  DEFAULT_TARGETS,
  deleteDatabaseByName,
  getKv,
  GUEST_DB_NAME,
  resetDatabaseByName,
  setKv,
  switchActiveDatabase,
} from './db';
import type { UserTargets } from '../types/models';

const ACCOUNTS_REGISTRY_KEY = 'roseonly-auth-accounts-v1';
const GUEST_AVATAR_KEY = 'roseonly-guest-avatar-v1';

export type AccountAccent = '#ffe600' | '#1a56ff' | '#ff2e2e' | '#00b35c' | '#0a0a0a';

export const ACCOUNT_ACCENTS: Array<{ color: AccountAccent; label: string; ink: string }> = [
  { color: '#ffe600', label: '包豪斯黄', ink: '#0a0a0a' },
  { color: '#1a56ff', label: '电光蓝', ink: '#ffffff' },
  { color: '#ff2e2e', label: '警示红', ink: '#ffffff' },
  { color: '#00b35c', label: '自律绿', ink: '#ffffff' },
  { color: '#0a0a0a', label: '工业黑', ink: '#ffe600' },
];

export interface LocalUserAccount {
  id: string;
  /** 唯一登录账号名 */
  username: string;
  /** 展示昵称 */
  nickname: string;
  accentColor: AccountAccent;
  /** 用户自定义上传的轻量压缩头像（256x256 DataURL） */
  avatarDataUrl?: string;
  passwordSalt: string;
  passwordHash: string;
  /** 该账号物理隔离的 IndexedDB 库名 */
  dbName: string;
  createdAt: string;
  lastLoginAt: string;
}

export type PublicAccountInfo = Omit<LocalUserAccount, 'passwordSalt' | 'passwordHash'>;

export interface AuthSession {
  mode: 'guest' | 'user';
  userId: string | null;
  user: PublicAccountInfo | null;
  /** 当前生效的自定义头像（正式账号读账号头像，游客读游客本地头像） */
  activeAvatarUrl: string | null;
  dbName: string;
  /** 每次身份切换或清沙盒自增，供 App 根节点重建整个页面子树实现零串数据 */
  sessionRevision: number;
}

export type AuthModalInitialTab = 'login' | 'register' | 'manage';

type AuthListener = (session: AuthSession) => void;
type ModalOpenListener = (tab: AuthModalInitialTab) => void;

const authListeners = new Set<AuthListener>();
const modalListeners = new Set<ModalOpenListener>();

/** 由 cloudSync 模块在初始化时注册，解耦 auth 与 cloudSync 避免循环依赖 */
let cloudHooks: {
  isConfigured: () => boolean;
  pullAccountsCatalog: () => Promise<number>;
  syncAfterAuthChange: (mode: 'login' | 'register' | 'profile') => Promise<void>;
} | null = null;

export function registerCloudAuthHooks(hooks: {
  isConfigured: () => boolean;
  pullAccountsCatalog: () => Promise<number>;
  syncAfterAuthChange: (mode: 'login' | 'register' | 'profile') => Promise<void>;
}): void {
  cloudHooks = hooks;
}

/** 供私人云同步模块读取完整本地账号记录（含加盐 SHA-256 摘要，无明文密码） */
export function exportRawAccountsForCloud(): LocalUserAccount[] {
  return readAccountsRaw();
}

/** 将云端私人库中的账号清单无损合并入本机账号表（支持跨设备登录与头像同步） */
export function mergeCloudAccountsIntoLocal(cloudAccounts: LocalUserAccount[]): LocalUserAccount[] {
  const local = readAccountsRaw();
  const byId = new Map<string, LocalUserAccount>();
  for (const acc of local) {
    if (acc && acc.id && acc.username) byId.set(acc.id, acc);
  }

  for (const remote of cloudAccounts) {
    if (!remote || !remote.id || !remote.username) continue;
    const prev = byId.get(remote.id);
    if (!prev) {
      byId.set(remote.id, remote);
      continue;
    }
    const remoteNewer = (remote.lastLoginAt || '') > (prev.lastLoginAt || '');
    const merged: LocalUserAccount = remoteNewer
      ? {
          ...prev,
          ...remote,
          avatarDataUrl: remote.avatarDataUrl ?? prev.avatarDataUrl,
        }
      : {
          ...remote,
          ...prev,
          avatarDataUrl: prev.avatarDataUrl ?? remote.avatarDataUrl,
        };
    byId.set(remote.id, merged);
  }

  const finalList = Array.from(byId.values());
  writeAccountsRaw(finalList);

  // 若当前登录账号在云端更新了昵称或自定义头像，立刻刷新本机顶部展示
  if (currentSession.mode === 'user' && currentSession.userId) {
    const refreshed = byId.get(currentSession.userId);
    if (refreshed) {
      const changed =
        refreshed.nickname !== currentSession.user?.nickname ||
        refreshed.accentColor !== currentSession.user?.accentColor ||
        (refreshed.avatarDataUrl ?? null) !== currentSession.activeAvatarUrl;
      if (changed) {
        currentSession = {
          ...currentSession,
          user: toPublicInfo(refreshed),
          activeAvatarUrl: refreshed.avatarDataUrl ?? null,
        };
        emitSession(false);
      }
    }
  }

  return finalList;
}

/** 生成随机十六进制串（兼容无 crypto.randomUUID 的老 WebView） */
function randomHex(bytes = 8): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let out = '';
  for (let i = 0; i < bytes * 2; i += 1) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

/** 纯 JS 标准 SHA-256 兜底实现（确保非安全上下文 HTTP 局域网也能稳定注册登录） */
function sha256Fallback(ascii: string): string {
  const utf8 = unescape(encodeURIComponent(ascii));
  const rightRotate = (value: number, amount: number) => (value >>> amount) | (value << (32 - amount));
  const maxWord = Math.pow(2, 32);
  const words: number[] = [];
  const asciiBitLength = utf8.length * 8;

  const hash: number[] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const k: number[] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  const padded = utf8 + '\x80';
  let padLen = padded.length;
  while ((padLen % 64) !== 56) padLen += 1;
  const full = padded + '\x00'.repeat(padLen - padded.length);

  for (let i = 0; i < full.length; i += 1) {
    const j = full.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (let i = 0; i < 8; i += 1) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  let result = '';
  for (let i = 0; i < 8; i += 1) {
    result += ((hash[i] >>> 0).toString(16)).padStart(8, '0');
  }
  return result;
}

/** 计算加盐 SHA-256 密码摘要 */
async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `roseonly-lifeos::${salt}::${password}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const data = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // 降级纯 JS SHA-256
  }
  return sha256Fallback(input);
}

function toPublicInfo(acc: LocalUserAccount): PublicAccountInfo {
  return {
    id: acc.id,
    username: acc.username,
    nickname: acc.nickname,
    accentColor: acc.accentColor,
    avatarDataUrl: acc.avatarDataUrl,
    dbName: acc.dbName,
    createdAt: acc.createdAt,
    lastLoginAt: acc.lastLoginAt,
  };
}

function readGuestAvatar(): string | null {
  try {
    const val = localStorage.getItem(GUEST_AVATAR_KEY);
    return val && val.startsWith('data:image/') ? val : null;
  } catch {
    return null;
  }
}

function writeGuestAvatar(dataUrl: string | null): void {
  try {
    if (dataUrl && dataUrl.startsWith('data:image/')) {
      localStorage.setItem(GUEST_AVATAR_KEY, dataUrl);
    } else {
      localStorage.removeItem(GUEST_AVATAR_KEY);
    }
  } catch {
    throw new Error('本地存储空间不足，无法保存头像');
  }
}

function readAccountsRaw(): LocalUserAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_REGISTRY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalUserAccount[]) : [];
  } catch {
    return [];
  }
}

function writeAccountsRaw(list: LocalUserAccount[]): void {
  try {
    localStorage.setItem(ACCOUNTS_REGISTRY_KEY, JSON.stringify(list));
  } catch {
    throw new Error('本机存储空间不足，无法保存账号资料');
  }
}

function persistSessionMeta(mode: 'guest' | 'user', userId: string | null, dbName: string): void {
  localStorage.setItem(
    AUTH_SESSION_STORAGE_KEY,
    JSON.stringify({ mode, userId, dbName }),
  );
}

function loadInitialSession(): AuthSession {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { mode?: string; userId?: string | null };
      if (parsed.mode === 'user' && parsed.userId) {
        const accounts = readAccountsRaw();
        const found = accounts.find((a) => a.id === parsed.userId);
        if (found) {
          return {
            mode: 'user',
            userId: found.id,
            user: toPublicInfo(found),
            activeAvatarUrl: found.avatarDataUrl ?? null,
            dbName: found.dbName,
            sessionRevision: 1,
          };
        }
      }
    }
  } catch {
    // 忽略读取异常，默认以游客身份进入
  }
  return {
    mode: 'guest',
    userId: null,
    user: null,
    activeAvatarUrl: readGuestAvatar(),
    dbName: GUEST_DB_NAME,
    sessionRevision: 1,
  };
}

let currentSession: AuthSession = loadInitialSession();

function emitSession(bumpRevision: boolean): AuthSession {
  if (bumpRevision) {
    currentSession = {
      ...currentSession,
      sessionRevision: currentSession.sessionRevision + 1,
    };
  }
  authListeners.forEach((fn) => fn(currentSession));
  return currentSession;
}

export function getAuthSession(): AuthSession {
  return currentSession;
}

export function subscribeAuthSession(listener: AuthListener): () => void {
  authListeners.add(listener);
  listener(currentSession);
  return () => {
    authListeners.delete(listener);
  };
}

/** 唤起全局登录/注册/账号管理弹窗 */
export function openAuthModal(tab?: AuthModalInitialTab): void {
  const defaultTab: AuthModalInitialTab =
    tab ?? (currentSession.mode === 'user' ? 'manage' : 'login');
  modalListeners.forEach((fn) => fn(defaultTab));
}

export function subscribeAuthModalOpen(listener: ModalOpenListener): () => void {
  modalListeners.add(listener);
  return () => {
    modalListeners.delete(listener);
  };
}

/** 列出本机所有已注册账号（脱敏，不含密码信息） */
export function listLocalAccounts(): PublicAccountInfo[] {
  return readAccountsRaw()
    .map(toPublicInfo)
    .sort((a, b) => b.lastLoginAt.localeCompare(a.lastLoginAt));
}

/** 校验用户名格式 */
function normalizeUsername(raw: string): string {
  return raw.trim();
}

function validateUsername(username: string): string | null {
  if (username.length < 2 || username.length > 24) {
    return '账号名长度需在 2~24 个字符之间';
  }
  if (/\s/.test(username)) {
    return '账号名不能包含空格';
  }
  return null;
}

export interface RegisterParams {
  username: string;
  password: string;
  nickname?: string;
  accentColor?: AccountAccent;
  /** 可选自定义头像 DataURL（不传且开启游客转正时自动继承游客头像） */
  avatarDataUrl?: string | null;
  /** 若当前处于游客模式，是否把游客沙盒里的现有全部记录无缝迁入新账号并净化游客库 */
  migrateGuestData?: boolean;
}

/** 注册本地独立隔离账号并自动登录 */
export async function registerAccount(params: RegisterParams): Promise<{
  session: AuthSession;
  migratedCount: number;
}> {
  const username = normalizeUsername(params.username);
  const nameErr = validateUsername(username);
  if (nameErr) throw new Error(nameErr);

  const password = params.password;
  if (!password || password.length < 4) {
    throw new Error('密码至少需要 4 位字符');
  }

  const accounts = readAccountsRaw();
  const exists = accounts.some((a) => a.username.toLowerCase() === username.toLowerCase());
  if (exists) {
    throw new Error(`账号「${username}」已存在，请直接登录或更换账号名`);
  }

  const id = `${Date.now().toString(36)}${randomHex(3)}`;
  const dbName = `nexus-life-os__u_${id}`;
  const salt = randomHex(12);
  const passwordHash = await hashPassword(password, salt);
  const nowIso = new Date().toISOString();
  const nickname = (params.nickname?.trim() || username).slice(0, 18);
  const accentColor: AccountAccent = params.accentColor ?? '#ffe600';
  const inheritedAvatar =
    params.avatarDataUrl !== undefined
      ? params.avatarDataUrl || undefined
      : params.migrateGuestData && currentSession.mode === 'guest'
        ? readGuestAvatar() || undefined
        : undefined;

  let migratedCount = 0;
  if (params.migrateGuestData && currentSession.mode === 'guest') {
    migratedCount = await cloneDatabaseData(GUEST_DB_NAME, dbName);
    // 游客数据已完整转正进个人专属库，立刻净化游客沙盒避免后续他人试用看到个人隐私
    await resetDatabaseByName(GUEST_DB_NAME);
    writeGuestAvatar(null);
  }

  const newAccount: LocalUserAccount = {
    id,
    username,
    nickname,
    accentColor,
    avatarDataUrl: inheritedAvatar,
    passwordSalt: salt,
    passwordHash,
    dbName,
    createdAt: nowIso,
    lastLoginAt: nowIso,
  };

  writeAccountsRaw([...accounts, newAccount]);
  persistSessionMeta('user', newAccount.id, newAccount.dbName);

  await switchActiveDatabase(newAccount.dbName);
  // 同步写入账号昵称至新库的 targets
  const currentTargets = await getKv<UserTargets>('targets', DEFAULT_TARGETS);
  await setKv('targets', { ...currentTargets, nickname });

  currentSession = {
    mode: 'user',
    userId: newAccount.id,
    user: toPublicInfo(newAccount),
    activeAvatarUrl: newAccount.avatarDataUrl ?? null,
    dbName: newAccount.dbName,
    sessionRevision: currentSession.sessionRevision,
  };
  const emitted = emitSession(true);
  if (cloudHooks?.isConfigured()) {
    cloudHooks.syncAfterAuthChange('register').catch(() => undefined);
  }
  return { session: emitted, migratedCount };
}

/** 密码登录本地/私人云独立账号并切换至其隔离库（同时兼容账号名或展示昵称登录） */
export async function loginAccount(usernameRaw: string, password: string): Promise<AuthSession> {
  const input = normalizeUsername(usernameRaw);
  if (!input) throw new Error('请输入账号名或昵称');
  if (!password) throw new Error('请输入登录密码');

  const findAccountIndex = (list: LocalUserAccount[]) => {
    const lower = input.toLowerCase();
    let i = list.findIndex((a) => a.username.toLowerCase() === lower);
    if (i < 0) {
      const byNick = list
        .map((a, idx) => ({ a, idx }))
        .filter(({ a }) => a.nickname.toLowerCase() === lower);
      if (byNick.length === 1) {
        i = byNick[0].idx;
      } else if (byNick.length > 1) {
        throw new Error(`存在多个同名昵称「${input}」，请直接点击上方账号芯片或输入登录账号名`);
      }
    }
    return i;
  };

  let accounts = readAccountsRaw();
  let idx = findAccountIndex(accounts);

  // 本机未找到该账号时，若已绑定私人云，自动从你的私有云库拉取手机上注册过的账号！
  let pulledFromCloud = false;
  if (idx < 0 && cloudHooks?.isConfigured()) {
    await cloudHooks.pullAccountsCatalog();
    accounts = readAccountsRaw();
    idx = findAccountIndex(accounts);
    pulledFromCloud = idx >= 0;
  }

  if (idx < 0) {
    if (cloudHooks?.isConfigured()) {
      throw new Error(`本机与私人云均未找到账号「${input}」，请先在手机同步至私人云或检查账号名`);
    }
    throw new Error(`本机未找到账号「${input}」；若是在手机注册的，请先点击上方「☁️ 连接我的私人云」同步后登录`);
  }

  const target = accounts[idx];
  const calcHash = await hashPassword(password, target.passwordSalt);
  let matched = calcHash === target.passwordHash;
  if (!matched && password !== password.trim()) {
    // 兼容手机输入法误在密码末尾自动加空格
    const trimmedHash = await hashPassword(password.trim(), target.passwordSalt);
    matched = trimmedHash === target.passwordHash;
  }
  if (!matched) {
    throw new Error('密码错误；若忘记密码可点击下方「本机重设密码」');
  }

  const updated: LocalUserAccount = {
    ...target,
    lastLoginAt: new Date().toISOString(),
  };
  accounts[idx] = updated;
  writeAccountsRaw(accounts);
  persistSessionMeta('user', updated.id, updated.dbName);

  await switchActiveDatabase(updated.dbName);

  currentSession = {
    mode: 'user',
    userId: updated.id,
    user: toPublicInfo(updated),
    activeAvatarUrl: updated.avatarDataUrl ?? null,
    dbName: updated.dbName,
    sessionRevision: currentSession.sessionRevision,
  };

  // 若是刚从云端认领下来的新设备登录，先拉取并合并云端完整记录再触发界面刷新
  if (pulledFromCloud && cloudHooks?.isConfigured()) {
    await cloudHooks.syncAfterAuthChange('login').catch(() => undefined);
  } else if (cloudHooks?.isConfigured()) {
    cloudHooks.syncAfterAuthChange('login').catch(() => undefined);
  }

  return emitSession(true);
}

/** 本机自助重设指定已有账号密码并立即登录（数据零丢失，专为纯本机单机账号防遗忘设计） */
export async function resetLocalAccountPassword(
  accountId: string,
  newPassword: string,
): Promise<AuthSession> {
  if (!newPassword || newPassword.length < 4) {
    throw new Error('新密码至少需要 4 位字符');
  }
  const accounts = readAccountsRaw();
  const idx = accounts.findIndex((a) => a.id === accountId);
  if (idx < 0) {
    throw new Error('未找到该本机账号');
  }

  const nextSalt = randomHex(12);
  const nextHash = await hashPassword(newPassword, nextSalt);
  const updated: LocalUserAccount = {
    ...accounts[idx],
    passwordSalt: nextSalt,
    passwordHash: nextHash,
    lastLoginAt: new Date().toISOString(),
  };
  accounts[idx] = updated;
  writeAccountsRaw(accounts);
  persistSessionMeta('user', updated.id, updated.dbName);

  await switchActiveDatabase(updated.dbName);

  currentSession = {
    mode: 'user',
    userId: updated.id,
    user: toPublicInfo(updated),
    activeAvatarUrl: updated.avatarDataUrl ?? null,
    dbName: updated.dbName,
    sessionRevision: currentSession.sessionRevision,
  };
  return emitSession(true);
}

export interface OrphanAccountDbInfo {
  dbName: string;
  recordCount: number;
}

/** 扫描手机本地 IndexedDB 中未被账号表收录的孤儿独立账号库（用于一键找回历史账号数据） */
export async function scanOrphanAccountDatabases(): Promise<OrphanAccountDbInfo[]> {
  try {
    if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
      return [];
    }
    const dbs = await indexedDB.databases();
    const knownNames = new Set(readAccountsRaw().map((a) => a.dbName));
    const orphans: OrphanAccountDbInfo[] = [];

    for (const info of dbs) {
      const name = info?.name || '';
      if (name.startsWith('nexus-life-os__u_') && !knownNames.has(name)) {
        const recordCount = await countDatabaseRecords(name).catch(() => 0);
        orphans.push({ dbName: name, recordCount });
      }
    }
    return orphans.sort((a, b) => b.recordCount - a.recordCount);
  } catch {
    return [];
  }
}

/** 将本机残留的独立账号数据库重新绑定回账号表并立刻登录 */
export async function reclaimOrphanAccountDatabase(params: {
  dbName: string;
  username: string;
  password: string;
  nickname?: string;
}): Promise<AuthSession> {
  const username = normalizeUsername(params.username);
  const nameErr = validateUsername(username);
  if (nameErr) throw new Error(nameErr);
  if (!params.password || params.password.length < 4) {
    throw new Error('新密码至少需要 4 位字符');
  }

  const accounts = readAccountsRaw();
  if (accounts.some((a) => a.username.toLowerCase() === username.toLowerCase())) {
    throw new Error(`账号名「${username}」已被占用，请换一个`);
  }

  const id = params.dbName.replace(/^nexus-life-os__u_/, '') || `${Date.now().toString(36)}${randomHex(3)}`;
  const salt = randomHex(12);
  const passwordHash = await hashPassword(params.password, salt);
  const nowIso = new Date().toISOString();
  const nickname = (params.nickname?.trim() || username).slice(0, 18);

  const recovered: LocalUserAccount = {
    id,
    username,
    nickname,
    accentColor: '#ffe600',
    passwordSalt: salt,
    passwordHash,
    dbName: params.dbName,
    createdAt: nowIso,
    lastLoginAt: nowIso,
  };

  writeAccountsRaw([...accounts, recovered]);
  persistSessionMeta('user', recovered.id, recovered.dbName);
  await switchActiveDatabase(recovered.dbName);

  currentSession = {
    mode: 'user',
    userId: recovered.id,
    user: toPublicInfo(recovered),
    activeAvatarUrl: recovered.avatarDataUrl ?? null,
    dbName: recovered.dbName,
    sessionRevision: currentSession.sessionRevision,
  };
  return emitSession(true);
}

/** 退出当前账号并切回独立游客沙盒（正式账号数据原封不动保存在其专属库中） */
export async function switchToGuestMode(): Promise<AuthSession> {
  persistSessionMeta('guest', null, GUEST_DB_NAME);
  await switchActiveDatabase(GUEST_DB_NAME);

  currentSession = {
    mode: 'guest',
    userId: null,
    user: null,
    activeAvatarUrl: readGuestAvatar(),
    dbName: GUEST_DB_NAME,
    sessionRevision: currentSession.sessionRevision,
  };
  return emitSession(true);
}

/** 仅清空游客沙盒体验数据（不影响任何正式账号数据） */
export async function clearGuestSandbox(): Promise<AuthSession> {
  await resetDatabaseByName(GUEST_DB_NAME);
  writeGuestAvatar(null);
  if (currentSession.mode === 'guest') {
    await switchActiveDatabase(GUEST_DB_NAME);
    currentSession = {
      ...currentSession,
      activeAvatarUrl: null,
    };
    return emitSession(true);
  }
  return currentSession;
}

/** 更新当前已登录账号的昵称、包豪斯头像色或自定义上传头像 */
export async function updateCurrentAccountProfile(patch: {
  nickname?: string;
  accentColor?: AccountAccent;
  avatarDataUrl?: string | null;
}): Promise<AuthSession> {
  if (currentSession.mode !== 'user' || !currentSession.userId) {
    return currentSession;
  }
  const accounts = readAccountsRaw();
  const idx = accounts.findIndex((a) => a.id === currentSession.userId);
  if (idx < 0) return currentSession;

  const nextNick = patch.nickname?.trim()
    ? patch.nickname.trim().slice(0, 18)
    : accounts[idx].nickname;
  const nextAccent = patch.accentColor ?? accounts[idx].accentColor;
  const nextAvatar =
    patch.avatarDataUrl !== undefined
      ? patch.avatarDataUrl || undefined
      : accounts[idx].avatarDataUrl;

  const updated: LocalUserAccount = {
    ...accounts[idx],
    nickname: nextNick,
    accentColor: nextAccent,
    avatarDataUrl: nextAvatar,
  };
  accounts[idx] = updated;
  writeAccountsRaw(accounts);

  // 同步昵称到当前账号的 targets 设置中
  const currentTargets = await getKv<UserTargets>('targets', DEFAULT_TARGETS);
  if (currentTargets.nickname !== nextNick) {
    await setKv('targets', { ...currentTargets, nickname: nextNick });
  }

  currentSession = {
    ...currentSession,
    user: toPublicInfo(updated),
    activeAvatarUrl: updated.avatarDataUrl ?? null,
  };
  // 仅更新头部昵称/头像展示，不需要强制重建整页子树
  return emitSession(false);
}

/** 一键更换当前身份（正式账号或游客）的自定义头像（传 null 恢复默认首字色块） */
export async function updateCurrentSessionAvatar(avatarDataUrl: string | null): Promise<AuthSession> {
  if (currentSession.mode === 'user' && currentSession.userId) {
    return updateCurrentAccountProfile({ avatarDataUrl });
  }
  writeGuestAvatar(avatarDataUrl);
  currentSession = {
    ...currentSession,
    activeAvatarUrl: avatarDataUrl || null,
  };
  return emitSession(false);
}

/** 修改当前已登录账号密码 */
export async function changeCurrentPassword(oldPassword: string, newPassword: string): Promise<void> {
  if (currentSession.mode !== 'user' || !currentSession.userId) {
    throw new Error('请先登录正式账号');
  }
  if (!newPassword || newPassword.length < 4) {
    throw new Error('新密码至少需要 4 位字符');
  }

  const accounts = readAccountsRaw();
  const idx = accounts.findIndex((a) => a.id === currentSession.userId);
  if (idx < 0) throw new Error('账号状态异常，请重新登录');

  const curr = accounts[idx];
  const oldHash = await hashPassword(oldPassword, curr.passwordSalt);
  if (oldHash !== curr.passwordHash) {
    throw new Error('当前密码验证失败');
  }

  const nextSalt = randomHex(12);
  const nextHash = await hashPassword(newPassword, nextSalt);
  accounts[idx] = {
    ...curr,
    passwordSalt: nextSalt,
    passwordHash: nextHash,
  };
  writeAccountsRaw(accounts);
}

/** 验证密码后永久注销当前账号并物理删除该账号的隔离数据库，随后切回游客模式 */
export async function deleteCurrentAccount(password: string): Promise<AuthSession> {
  if (currentSession.mode !== 'user' || !currentSession.userId) {
    throw new Error('当前未登录正式账号');
  }
  const accounts = readAccountsRaw();
  const idx = accounts.findIndex((a) => a.id === currentSession.userId);
  if (idx < 0) throw new Error('账号不存在');

  const target = accounts[idx];
  const calcHash = await hashPassword(password, target.passwordSalt);
  if (calcHash !== target.passwordHash) {
    throw new Error('密码校验失败，无法注销账号');
  }

  accounts.splice(idx, 1);
  writeAccountsRaw(accounts);
  persistSessionMeta('guest', null, GUEST_DB_NAME);
  await deleteDatabaseByName(target.dbName);
  await switchActiveDatabase(GUEST_DB_NAME);

  currentSession = {
    mode: 'guest',
    userId: null,
    user: null,
    activeAvatarUrl: readGuestAvatar(),
    dbName: GUEST_DB_NAME,
    sessionRevision: currentSession.sessionRevision,
  };
  return emitSession(true);
}

/** 查询当前游客沙盒里的业务记录数（用于在注册转正弹窗里明确提示） */
export async function getGuestRecordCount(): Promise<number> {
  return countDatabaseRecords(GUEST_DB_NAME);
}

/** 获取账号头像的 1~2 位展示首字与前景色 */
export function getAccountBadgeMeta(account: PublicAccountInfo | null): {
  initial: string;
  bg: string;
  ink: string;
} {
  if (!account) {
    return { initial: '游', bg: '#f4f4f0', ink: '#0a0a0a' };
  }
  const raw = (account.nickname || account.username || 'U').trim();
  const initial = Array.from(raw)[0]?.toUpperCase() || 'U';
  const preset = ACCOUNT_ACCENTS.find((a) => a.color === account.accentColor);
  return {
    initial,
    bg: account.accentColor,
    ink: preset?.ink ?? '#0a0a0a',
  };
}
