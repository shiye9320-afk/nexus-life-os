import React, { useEffect, useState } from 'react';
import {
  X,
  Eye,
  EyeOff,
  LogIn,
  UserPlus,
  UserRound,
  LogOut,
  ShieldCheck,
  KeyRound,
  Trash2,
  Check,
  Sparkles,
  RefreshCw,
  Camera,
  RotateCcw,
  Cloud,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { AccountAvatar } from './AccountAvatar';
import { processAvatarFile } from '../lib/avatar';
import {
  getCloudSyncState,
  importCloudPairingCode,
  pullCloudAccountsCatalog,
  subscribeCloudSync,
  testCloudConnection,
  type CloudSyncState,
} from '../lib/cloudSync';
import {
  ACCOUNT_ACCENTS,
  changeCurrentPassword,
  clearGuestSandbox,
  deleteCurrentAccount,
  getAccountBadgeMeta,
  getGuestRecordCount,
  listLocalAccounts,
  loginAccount,
  reclaimOrphanAccountDatabase,
  registerAccount,
  resetLocalAccountPassword,
  scanOrphanAccountDatabases,
  switchToGuestMode,
  updateCurrentAccountProfile,
  type AccountAccent,
  type AuthModalInitialTab,
  type AuthSession,
  type OrphanAccountDbInfo,
  type PublicAccountInfo,
} from '../lib/auth';
import { showToast } from '../lib/toast';

interface AuthModalProps {
  open: boolean;
  initialTab: AuthModalInitialTab;
  session: AuthSession;
  onClose: () => void;
}

/**
 * Roseonly💐 账号登录 / 注册转正 / 游客沙盒管理弹窗（包豪斯硬边风格）
 * - 支持多账号独立注册与密码登录，每个账号独享隔离 IndexedDB
 * - 支持游客一键转正（无缝继承当前历史打卡与课表，转正后自动净化游客沙盒）
 * - 支持随时切回游客体验、清空游客沙盒、改昵称/头像色、改密码与注销账号
 */
export const AuthModal: React.FC<AuthModalProps> = ({ open, initialTab, session, onClose }) => {
  const [tab, setTab] = useState<AuthModalInitialTab>(initialTab);
  const [accounts, setAccounts] = useState<PublicAccountInfo[]>([]);
  const [guestCount, setGuestCount] = useState<number>(0);
  const [busy, setBusy] = useState(false);

  // 登录表单
  const [loginUser, setLoginUser] = useState('');
  const [loginPwd, setLoginPwd] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  // 注册表单
  const [regUser, setRegUser] = useState('');
  const [regNick, setRegNick] = useState('');
  const [regPwd, setRegPwd] = useState('');
  const [regPwd2, setRegPwd2] = useState('');
  const [showRegPwd, setShowRegPwd] = useState(false);
  const [regAccent, setRegAccent] = useState<AccountAccent>('#ffe600');
  const [regAvatarUrl, setRegAvatarUrl] = useState<string | null>(null);
  const [migrateGuest, setMigrateGuest] = useState(true);

  // 账号管理（已登录）
  const [manageSection, setManageSection] = useState<'none' | 'profile' | 'password' | 'delete'>('none');
  const [editNick, setEditNick] = useState('');
  const [editAccent, setEditAccent] = useState<AccountAccent>('#ffe600');
  const [editAvatarUrl, setEditAvatarUrl] = useState<string | null>(null);
  const regAvatarInputRef = React.useRef<HTMLInputElement>(null);
  const editAvatarInputRef = React.useRef<HTMLInputElement>(null);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [newPwd2, setNewPwd2] = useState('');
  const [deletePwd, setDeletePwd] = useState('');

  // 游客清场二次确认 + 忘记密码/孤儿库找回
  const [confirmClearGuest, setConfirmClearGuest] = useState(false);
  const [showForgotPwd, setShowForgotPwd] = useState(false);
  const [resetTargetId, setResetTargetId] = useState('');
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [orphanDbs, setOrphanDbs] = useState<OrphanAccountDbInfo[]>([]);
  const [reclaimDbName, setReclaimDbName] = useState('');
  const [reclaimUser, setReclaimUser] = useState('');
  const [reclaimPwd, setReclaimPwd] = useState('');

  // 私人云跨设备登录状态
  const [cloudState, setCloudState] = useState<CloudSyncState>(() => getCloudSyncState());
  const [showCloudConnect, setShowCloudConnect] = useState(false);
  const [cloudInput, setCloudInput] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);

  useEffect(() => subscribeCloudSync((st) => setCloudState(st)), []);

  useEffect(() => {
    if (!open) return;
    const resolvedTab: AuthModalInitialTab =
      initialTab === 'manage' && session.mode !== 'user' ? 'login' : initialTab;
    setTab(resolvedTab);
    const localList = listLocalAccounts();
    setAccounts(localList);
    setManageSection('none');
    setConfirmClearGuest(false);
    setShowForgotPwd(false);
    setShowCloudConnect(false);
    setCloudInput('');
    setResetTargetId(localList[0]?.id ?? '');
    setResetNewPwd('');
    setReclaimDbName('');
    setReclaimUser('');
    setReclaimPwd('');
    setLoginPwd('');
    setRegPwd('');
    setRegPwd2('');
    setOldPwd('');
    setNewPwd('');
    setNewPwd2('');
    setDeletePwd('');

    if (session.user) {
      setEditNick(session.user.nickname);
      setEditAccent(session.user.accentColor);
      setEditAvatarUrl(session.user.avatarDataUrl ?? null);
    } else {
      setEditAvatarUrl(null);
    }
    // 游客注册转正时预显游客已上传的头像
    setRegAvatarUrl(session.mode === 'guest' ? session.activeAvatarUrl : null);

    scanOrphanAccountDatabases()
      .then((list) => setOrphanDbs(list))
      .catch(() => setOrphanDbs([]));

    if (session.mode === 'guest') {
      getGuestRecordCount()
        .then((cnt) => {
          setGuestCount(cnt);
          setMigrateGuest(cnt > 0);
        })
        .catch(() => setGuestCount(0));
    }
  }, [open, initialTab, session.mode, session.user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isUser = session.mode === 'user' && session.user !== null;
  const activeBadge = getAccountBadgeMeta(session.user);
  const regPreviewInitial =
    Array.from((regNick || regUser || 'R').trim())[0]?.toUpperCase() || 'R';
  const regAccentInk =
    ACCOUNT_ACCENTS.find((a) => a.color === regAccent)?.ink ?? '#0a0a0a';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const next = await loginAccount(loginUser, loginPwd);
      showToast(`欢迎回来，${next.user?.nickname ?? loginUser}！已切换至专属空间`);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '登录失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (regPwd !== regPwd2) {
      showToast('两次输入的密码不一致', 'err');
      return;
    }
    setBusy(true);
    try {
      const { session: next, migratedCount } = await registerAccount({
        username: regUser,
        password: regPwd,
        nickname: regNick || regUser,
        accentColor: regAccent,
        avatarDataUrl: regAvatarUrl,
        migrateGuestData: session.mode === 'guest' && migrateGuest && guestCount > 0,
      });
      if (migratedCount > 0) {
        showToast(
          `账号「${next.user?.nickname}」已创建，并无缝转入 ${migratedCount} 条记录！`,
        );
      } else {
        showToast(`账号「${next.user?.nickname}」注册成功，已进入独立空间！`);
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '注册失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchGuest = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await switchToGuestMode();
      showToast('已退出登录并切回游客体验模式（你的账号数据已安全保留）', 'info');
      onClose();
    } catch {
      showToast('切换游客模式失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleClearGuest = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearGuestSandbox();
      setGuestCount(0);
      setConfirmClearGuest(false);
      showToast('游客体验空间已重置干净', 'info');
      onClose();
    } catch {
      showToast('清空游客数据失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handlePickAvatarFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'register' | 'edit',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await processAvatarFile(file);
      if (target === 'register') {
        setRegAvatarUrl(dataUrl);
      } else {
        setEditAvatarUrl(dataUrl);
      }
      showToast('头像已裁切预览 ✓，点击保存生效');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '头像处理失败', 'err');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await updateCurrentAccountProfile({
        nickname: editNick,
        accentColor: editAccent,
        avatarDataUrl: editAvatarUrl,
      });
      setAccounts(listLocalAccounts());
      setManageSection('none');
      showToast('账号昵称与头像已更新 ✓');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (newPwd !== newPwd2) {
      showToast('两次输入的新密码不一致', 'err');
      return;
    }
    setBusy(true);
    try {
      await changeCurrentPassword(oldPwd, newPwd);
      setOldPwd('');
      setNewPwd('');
      setNewPwd2('');
      setManageSection('none');
      showToast('登录密码已修改 ✓');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '修改密码失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await deleteCurrentAccount(deletePwd);
      showToast('该账号及其专属数据已注销清除，已回到游客模式', 'info');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '注销失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleResetLocalPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !resetTargetId) return;
    setBusy(true);
    try {
      const next = await resetLocalAccountPassword(resetTargetId, resetNewPwd);
      showToast(`已重设密码并登录「${next.user?.nickname}」，全部数据完好保留 ✓`);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重设密码失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleReclaimOrphan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !reclaimDbName) return;
    setBusy(true);
    try {
      const next = await reclaimOrphanAccountDatabase({
        dbName: reclaimDbName,
        username: reclaimUser,
        password: reclaimPwd,
      });
      showToast(`历史数据已找回并绑定至「${next.user?.nickname}」✓`);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '找回数据失败', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectCloudInModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cloudBusy) return;
    setCloudBusy(true);
    try {
      const saved = importCloudPairingCode(cloudInput);
      await testCloudConnection(saved);
      const count = await pullCloudAccountsCatalog();
      const updatedList = listLocalAccounts();
      setAccounts(updatedList);
      if (updatedList.length > 0 && !loginUser) {
        setLoginUser(updatedList[0].username);
      }
      setCloudInput('');
      setShowCloudConnect(false);
      showToast(
        count > 0
          ? `私人云已连接！已拉取 ${count} 个云端账号，点击上方芯片输密码即可登录 ✓`
          : '私人云已连接 ✓（请先在手机点一次「立即双向同步」将账号上传至云端）',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接私人云失败', 'err');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRefreshCloudAccounts = async () => {
    if (cloudBusy) return;
    setCloudBusy(true);
    try {
      const count = await pullCloudAccountsCatalog();
      const updatedList = listLocalAccounts();
      setAccounts(updatedList);
      if (updatedList.length > 0 && !loginUser) {
        setLoginUser(updatedList[0].username);
      }
      showToast(
        count > 0
          ? `已从私人云同步 ${count} 个账号 ✓`
          : '云端暂无账号，请先在手机「我的 → 私人云同步」上传一次',
        'info',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拉取云端账号失败', 'err');
    } finally {
      setCloudBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="账号与游客中心"
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-[460px] flex-col overflow-hidden border-t-[3px] sm:border-[3px]"
        style={{
          background: 'var(--surface)',
          color: 'var(--text)',
          borderColor: 'var(--border-ink)',
          boxShadow: '6px 6px 0 var(--border-ink)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部黑底标题条 */}
        <div
          className="flex shrink-0 items-center justify-between border-b-[3px] bg-[#0a0a0a] px-4 py-3 text-white"
          style={{ borderColor: 'var(--border-ink)' }}
        >
          <div className="flex items-center gap-2.5">
            <AccountAvatar
              account={session.user}
              avatarUrl={session.activeAvatarUrl}
              fallbackBg={activeBadge.bg}
              fallbackInk={activeBadge.ink}
              sizePx={30}
              borderClassName="border-2 border-white"
            />
            <div>
              <div className="text-[14px] font-black leading-none">
                {isUser ? `${session.user?.nickname}` : '游客体验模式'}
              </div>
              <div className="mt-1 text-[11px] font-bold text-white/70">
                {isUser
                  ? `@${session.user?.username} · 独立隔离空间`
                  : '数据暂存在本机游客沙盒，可随时注册转正'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭账号面板"
            className="flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-white/60 bg-[#1a1a1a] text-white hover:bg-[#ffe600] hover:text-black"
          >
            <X size={16} strokeWidth={2.8} />
          </button>
        </div>

        {/* 顶部分段 Tab 切换 */}
        <div
          className="grid shrink-0 border-b-[3px]"
          style={{
            gridTemplateColumns: isUser ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))',
            borderColor: 'var(--border-ink)',
          }}
        >
          {isUser && (
            <button
              type="button"
              onClick={() => setTab('manage')}
              className="flex cursor-pointer items-center justify-center gap-1.5 border-r-2 py-2.5 text-[12.5px] font-black transition-colors"
              style={{
                borderColor: 'var(--border-ink)',
                background: tab === 'manage' ? '#ffe600' : 'var(--surface-2)',
                color: tab === 'manage' ? '#0a0a0a' : 'var(--text)',
              }}
            >
              <UserRound size={14} strokeWidth={2.6} />
              当前账号
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('login')}
            className="flex cursor-pointer items-center justify-center gap-1.5 border-r-2 py-2.5 text-[12.5px] font-black transition-colors"
            style={{
              borderColor: 'var(--border-ink)',
              background: tab === 'login' ? '#ffe600' : 'var(--surface-2)',
              color: tab === 'login' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <LogIn size={14} strokeWidth={2.6} />
            {isUser ? '切换账号' : '账号登录'}
          </button>
          <button
            type="button"
            onClick={() => setTab('register')}
            className="flex cursor-pointer items-center justify-center gap-1.5 py-2.5 text-[12.5px] font-black transition-colors"
            style={{
              background: tab === 'register' ? '#ffe600' : 'var(--surface-2)',
              color: tab === 'register' ? '#0a0a0a' : 'var(--text)',
            }}
          >
            <UserPlus size={14} strokeWidth={2.6} />
            {session.mode === 'guest' && guestCount > 0 ? '注册并转正' : '注册新账号'}
          </button>
        </div>

        {/* 主体可滚动内容区 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 pb-[calc(20px+env(safe-area-inset-bottom))]">
          {/* ================= 视图 1：账号登录 / 切换账号 ================= */}
          {tab === 'login' && (
            <div className="space-y-4">
              {/* 私人云跨设备登录直达条（电脑直接拉取并登录手机上注册过的个人账号） */}
              <div
                className="border-2 p-2.5"
                style={{
                  borderColor: 'var(--border-ink)',
                  background: cloudState.configured ? 'var(--surface-2)' : '#fff9c4',
                  color: cloudState.configured ? 'var(--text)' : '#0a0a0a',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-black">
                    {cloudState.configured ? (
                      <>
                        <CheckCircle2 size={14} className="text-[#008744]" />
                        私人云已连接（{cloudState.config.repo}）
                      </>
                    ) : (
                      <>
                        <Cloud size={14} />
                        在电脑登录手机注册过的账号？
                      </>
                    )}
                  </span>
                  {cloudState.configured ? (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={handleRefreshCloudAccounts}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 border-2 border-black bg-[#ffe600] px-2 py-0.5 text-[10.5px] font-black text-black"
                    >
                      {cloudBusy ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                      拉取云端账号
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCloudConnect((v) => !v)}
                      className="shrink-0 cursor-pointer border-2 border-black bg-[#1a56ff] px-2 py-0.5 text-[10.5px] font-black text-white"
                    >
                      {showCloudConnect ? '收起' : '连接私人云'}
                    </button>
                  )}
                </div>

                {showCloudConnect && !cloudState.configured && (
                  <form onSubmit={handleConnectCloudInModal} className="mt-2.5 space-y-2 border-t border-black/20 pt-2.5">
                    <div className="text-[11px] font-bold leading-snug opacity-80">
                      粘贴你的 GitHub 私人密钥（Token）或从手机复制的 <code className="font-mono-index">roseonly-cloud://</code> 配对口令，将直连你的私有库 <code className="font-mono-index">shiye9320-afk/roseonly-private-vault</code>。
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={cloudInput}
                        onChange={(e) => setCloudInput(e.target.value)}
                        placeholder="粘贴 Token 或配对口令..."
                        className="nb-input !py-1.5 !text-[12px] flex-1 bg-white text-black"
                        required
                      />
                      <button
                        type="submit"
                        disabled={cloudBusy}
                        className="nb-btn shrink-0 bg-[#0a0a0a] px-3 py-1.5 text-[11.5px] text-[#ffe600]"
                      >
                        {cloudBusy ? '连接中...' : '连接'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {accounts.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11.5px] font-black" style={{ color: 'var(--muted)' }}>
                    本机已有账号（点击快速填入）
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {accounts.map((acc) => {
                      const isCurrent = session.userId === acc.id;
                      const selected = loginUser.toLowerCase() === acc.username.toLowerCase();
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => setLoginUser(acc.username)}
                          className="flex cursor-pointer items-center gap-1.5 border-2 px-2.5 py-1.5 text-[12px] font-black transition-all"
                          style={{
                            borderColor: 'var(--border-ink)',
                            background: selected ? '#ffe600' : 'var(--surface-2)',
                            color: selected ? '#0a0a0a' : 'var(--text)',
                            boxShadow: selected ? '2px 2px 0 var(--border-ink)' : 'none',
                          }}
                        >
                          <AccountAvatar
                            account={acc}
                            sizePx={22}
                            borderClassName="border border-black"
                          />
                          <span>{acc.nickname}</span>
                          {acc.nickname !== acc.username && (
                            <span className="font-mono-index text-[10px] opacity-65">
                              @{acc.username}
                            </span>
                          )}
                          {isCurrent && (
                            <span className="bg-[#0a0a0a] px-1 py-0.5 text-[9.5px] text-[#ffe600]">
                              当前
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[12px] font-black">账号名 / 昵称</label>
                  <input
                    type="text"
                    value={loginUser}
                    onChange={(e) => setLoginUser(e.target.value)}
                    placeholder="输入登录账号名或展示昵称"
                    className="nb-input"
                    autoComplete="username"
                    required
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-[12px] font-black">密码</label>
                    {accounts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowForgotPwd((v) => !v)}
                        className="cursor-pointer text-[11px] font-black text-[#1a56ff] underline"
                      >
                        {showForgotPwd ? '收起重设' : '忘记密码？本机重设'}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showLoginPwd ? 'text' : 'password'}
                      value={loginPwd}
                      onChange={(e) => setLoginPwd(e.target.value)}
                      placeholder="输入登录密码"
                      className="nb-input !pr-10"
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPwd((v) => !v)}
                      aria-label="切换密码可见性"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                      style={{ color: 'var(--muted)' }}
                    >
                      {showLoginPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="nb-btn w-full bg-[#1a56ff] py-2.5 text-[13.5px] text-white"
                >
                  <LogIn size={15} strokeWidth={2.6} />
                  {busy ? '正在切换独立空间...' : '登录并进入专属空间'}
                </button>
              </form>

              {/* 本机自助重设密码面板（防遗忘密码锁死本机数据） */}
              {showForgotPwd && accounts.length > 0 && (
                <form
                  onSubmit={handleResetLocalPassword}
                  className="space-y-2.5 border-[2.5px] border-black bg-[#ffe600] p-3 text-black"
                >
                  <div className="text-[12px] font-black">
                    本机重设密码（不删任何打卡数据）
                  </div>
                  <select
                    value={resetTargetId}
                    onChange={(e) => setResetTargetId(e.target.value)}
                    className="nb-input !bg-white !text-black"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.nickname}（@{acc.username}）
                      </option>
                    ))}
                  </select>
                  <input
                    type="password"
                    value={resetNewPwd}
                    onChange={(e) => setResetNewPwd(e.target.value)}
                    placeholder="设置新密码（至少 4 位）"
                    className="nb-input !bg-white !text-black"
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="nb-btn w-full bg-[#0a0a0a] py-2 text-[12px] text-[#ffe600]"
                  >
                    重设密码并直接登录
                  </button>
                </form>
              )}

              {/* 自动扫描到的本机孤儿独立账号库一键找回 */}
              {orphanDbs.length > 0 && (
                <div className="space-y-2 border-[2.5px] border-black bg-[#ffe600] p-3 text-black">
                  <div className="text-[12px] font-black">
                    检测到本机有 {orphanDbs.length} 份历史账号数据可一键找回
                  </div>
                  {orphanDbs.map((od) => (
                    <div
                      key={od.dbName}
                      className="flex items-center justify-between gap-2 border-2 border-black bg-white px-2.5 py-1.5 text-[11.5px]"
                    >
                      <span className="truncate font-bold">
                        历史空间（约 {od.recordCount} 条记录）
                      </span>
                      <button
                        type="button"
                        onClick={() => setReclaimDbName(od.dbName)}
                        className="cursor-pointer border-2 border-black bg-[#1a56ff] px-2 py-0.5 font-black text-white"
                      >
                        认领找回
                      </button>
                    </div>
                  ))}
                  {reclaimDbName && (
                    <form onSubmit={handleReclaimOrphan} className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={reclaimUser}
                        onChange={(e) => setReclaimUser(e.target.value)}
                        placeholder="为找回的数据设一个新账号名"
                        className="nb-input !bg-white !text-black"
                        required
                      />
                      <input
                        type="password"
                        value={reclaimPwd}
                        onChange={(e) => setReclaimPwd(e.target.value)}
                        placeholder="设置新密码（至少 4 位）"
                        className="nb-input !bg-white !text-black"
                        required
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="nb-btn w-full bg-[#0a0a0a] py-2 text-[12px] text-[#ffe600]"
                      >
                        确认绑定并立即登录
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* 底部游客入口与隔离说明 */}
              <div
                className="space-y-2.5 border-2 p-3 text-[12px]"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
              >
                <div className="flex items-start gap-2 font-bold">
                  <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#00b35c]" />
                  <span>
                    每个账号在本机拥有独立数据库，与游客沙盒完全隔离，多人共用一台手机也绝不串数据。
                  </span>
                </div>

                {isUser ? (
                  <button
                    type="button"
                    onClick={handleSwitchGuest}
                    disabled={busy}
                    className="nb-btn w-full py-2 text-[12px]"
                    style={{ background: 'var(--surface)', color: 'var(--text)' }}
                  >
                    <LogOut size={14} />
                    退出登录，切换至游客体验模式
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={onClose}
                      className="nb-btn flex-1 py-1.5 text-[12px]"
                      style={{ background: 'var(--surface)', color: 'var(--text)' }}
                    >
                      继续以游客使用
                    </button>
                    {guestCount > 0 && !confirmClearGuest && (
                      <button
                        type="button"
                        onClick={() => setConfirmClearGuest(true)}
                        className="nb-btn px-2.5 py-1.5 text-[11.5px] text-[#ff2e2e]"
                        style={{ background: 'var(--surface)' }}
                      >
                        <Trash2 size={13} />
                        清空游客记录
                      </button>
                    )}
                  </div>
                )}

                {!isUser && confirmClearGuest && (
                  <div className="flex items-center justify-between gap-2 border-2 border-[#ff2e2e] bg-white px-2.5 py-2 text-black">
                    <span className="text-[11.5px] font-black text-[#ff2e2e]">
                      确认清空游客中的 {guestCount} 条记录？
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmClearGuest(false)}
                        className="cursor-pointer border-2 border-black bg-[#f4f4f0] px-2 py-0.5 text-[11px] font-black"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleClearGuest}
                        disabled={busy}
                        className="cursor-pointer border-2 border-black bg-[#ff2e2e] px-2 py-0.5 text-[11px] font-black text-white"
                      >
                        确认清空
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= 视图 2：注册独立账号（支持游客一键转正） ================= */}
          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3">
              {/* 头像上传与个性色块挑选 */}
              <div
                className="space-y-2.5 border-2 p-2.5"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => regAvatarInputRef.current?.click()}
                      className="relative cursor-pointer"
                      title="点击上传自定义头像"
                    >
                      <AccountAvatar
                        account={null}
                        avatarUrl={regAvatarUrl}
                        fallbackInitial={regPreviewInitial}
                        fallbackBg={regAccent}
                        fallbackInk={regAccentInk}
                        sizePx={44}
                        borderClassName="border-[2.5px] border-black"
                      />
                      <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center border border-black bg-[#ffe600] text-black">
                        <Camera size={10} strokeWidth={2.8} />
                      </span>
                    </button>
                    <div className="text-[12px]">
                      <div className="font-black">自定义头像 / 色块</div>
                      <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                        点左侧方块可从相册选图
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => regAvatarInputRef.current?.click()}
                      className="nb-btn bg-white px-2 py-1 text-[11px] text-black"
                    >
                      <Camera size={11} />
                      传头像
                    </button>
                    {regAvatarUrl && (
                      <button
                        type="button"
                        onClick={() => setRegAvatarUrl(null)}
                        className="nb-btn px-1.5 py-1 text-[11px]"
                        style={{ background: 'var(--surface)', color: 'var(--text)' }}
                        title="清除照片恢复字母色块"
                      >
                        <RotateCcw size={11} />
                      </button>
                    )}
                  </div>
                  <input
                    ref={regAvatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handlePickAvatarFile(e, 'register')}
                    className="hidden"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
                    默认包豪斯色块
                  </span>
                  <div className="flex items-center gap-1.5">
                    {ACCOUNT_ACCENTS.map((item) => {
                      const active = regAccent === item.color;
                      return (
                        <button
                          key={item.color}
                          type="button"
                          onClick={() => setRegAccent(item.color)}
                          title={item.label}
                          className="flex h-6 w-6 cursor-pointer items-center justify-center border-2 transition-transform"
                          style={{
                            background: item.color,
                            color: item.ink,
                            borderColor: active ? 'var(--border-ink)' : 'rgba(0,0,0,0.3)',
                            transform: active ? 'scale(1.12)' : 'none',
                            boxShadow: active ? '2px 2px 0 var(--border-ink)' : 'none',
                          }}
                        >
                          {active && <Check size={12} strokeWidth={3.2} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-black">登录账号名 *</label>
                  <input
                    type="text"
                    value={regUser}
                    onChange={(e) => setRegUser(e.target.value)}
                    placeholder="2~24位，不含空格"
                    className="nb-input"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-black">展示昵称</label>
                  <input
                    type="text"
                    value={regNick}
                    onChange={(e) => setRegNick(e.target.value)}
                    placeholder="留空默认同账号名"
                    className="nb-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-black">设置密码 *</label>
                  <div className="relative">
                    <input
                      type={showRegPwd ? 'text' : 'password'}
                      value={regPwd}
                      onChange={(e) => setRegPwd(e.target.value)}
                      placeholder="至少 4 位"
                      className="nb-input !pr-9"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPwd((v) => !v)}
                      aria-label="切换密码可见性"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                      style={{ color: 'var(--muted)' }}
                    >
                      {showRegPwd ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-black">确认密码 *</label>
                  <input
                    type={showRegPwd ? 'text' : 'password'}
                    value={regPwd2}
                    onChange={(e) => setRegPwd2(e.target.value)}
                    placeholder="再输入一次密码"
                    className="nb-input"
                    required
                  />
                </div>
              </div>

              {/* 游客一键转正迁入提示卡片 */}
              {session.mode === 'guest' && guestCount > 0 && (
                <label
                  className="flex cursor-pointer items-start gap-2.5 border-[2.5px] border-black bg-[#ffe600] p-3 text-black"
                  style={{ boxShadow: '3px 3px 0 #0a0a0a' }}
                >
                  <input
                    type="checkbox"
                    checked={migrateGuest}
                    onChange={(e) => setMigrateGuest(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-black"
                  />
                  <div className="text-[12px] leading-snug">
                    <div className="flex items-center gap-1 font-black">
                      <Sparkles size={13} />
                      把当前游客中的 {guestCount} 条记录无缝转入此账号
                    </div>
                    <div className="mt-0.5 text-[11px] font-bold opacity-80">
                      包含全部历史打卡、饮水、定制健身课表与复盘；转入后游客空间会自动净化归零。
                    </div>
                  </div>
                </label>
              )}

              <button
                type="submit"
                disabled={busy}
                className="nb-btn w-full bg-[#ffe600] py-2.5 text-[13.5px] text-black"
              >
                <UserPlus size={15} strokeWidth={2.8} />
                {busy
                  ? '正在建立独立数据库...'
                  : session.mode === 'guest' && guestCount > 0 && migrateGuest
                    ? '注册账号并继承当前全部记录'
                    : '注册全新独立账号'}
              </button>
            </form>
          )}

          {/* ================= 视图 3：当前正式账号管理 ================= */}
          {tab === 'manage' && isUser && session.user && (
            <div className="space-y-3.5">
              {/* 双核心操作：切账号 / 切回游客 */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTab('login')}
                  className="nb-btn bg-[#1a56ff] py-2.5 text-[12.5px] text-white"
                >
                  <RefreshCw size={14} strokeWidth={2.6} />
                  切换其他账号
                </button>
                <button
                  type="button"
                  onClick={handleSwitchGuest}
                  disabled={busy}
                  className="nb-btn py-2.5 text-[12.5px]"
                  style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  <LogOut size={14} strokeWidth={2.6} />
                  退出回游客模式
                </button>
              </div>

              <div
                className="border-2 px-3 py-2 text-[11.5px] font-bold"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
              >
                退出回游客模式不会删除任何记录，你的数据安稳保存在专属空间中，输入密码随时切回。
              </div>

              {/* 资料 / 密码 / 注销三项管理抽屉 */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    setManageSection((s) => (s === 'profile' ? 'none' : 'profile'))
                  }
                  className="nb-btn w-full justify-between px-3 py-2.5 text-[12.5px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <span className="flex items-center gap-2">
                    <UserRound size={14} />
                    修改昵称与上传头像
                  </span>
                  <span className="font-mono-index text-[11px] opacity-65">
                    {manageSection === 'profile' ? '收起' : '展开'}
                  </span>
                </button>

                {manageSection === 'profile' && (
                  <form
                    onSubmit={handleSaveProfile}
                    className="space-y-2.5 border-2 p-3"
                    style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <AccountAvatar
                          account={session.user}
                          avatarUrl={editAvatarUrl}
                          fallbackBg={editAccent}
                          fallbackInk={
                            ACCOUNT_ACCENTS.find((a) => a.color === editAccent)?.ink ?? '#0a0a0a'
                          }
                          sizePx={46}
                          borderClassName="border-[2.5px] border-black"
                        />
                        <div className="text-[11.5px] font-bold" style={{ color: 'var(--muted)' }}>
                          自动 1:1 居中裁切
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => editAvatarInputRef.current?.click()}
                          className="nb-btn bg-[#1a56ff] px-2.5 py-1.5 text-[11.5px] text-white"
                        >
                          <Camera size={12} />
                          上传照片
                        </button>
                        {editAvatarUrl && (
                          <button
                            type="button"
                            onClick={() => setEditAvatarUrl(null)}
                            className="nb-btn px-2 py-1.5 text-[11.5px]"
                            style={{ background: 'var(--surface)', color: 'var(--text)' }}
                            title="清除照片恢复字母色块"
                          >
                            恢复色块
                          </button>
                        )}
                      </div>
                      <input
                        ref={editAvatarInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => handlePickAvatarFile(e, 'edit')}
                        className="hidden"
                      />
                    </div>
                    <input
                      type="text"
                      value={editNick}
                      onChange={(e) => setEditNick(e.target.value)}
                      placeholder="输入新昵称"
                      className="nb-input"
                      required
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-black">头像色块</span>
                      <div className="flex gap-1.5">
                        {ACCOUNT_ACCENTS.map((item) => {
                          const on = editAccent === item.color;
                          return (
                            <button
                              key={item.color}
                              type="button"
                              onClick={() => setEditAccent(item.color)}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center border-2"
                              style={{
                                background: item.color,
                                color: item.ink,
                                borderColor: on ? 'var(--border-ink)' : 'rgba(0,0,0,0.3)',
                              }}
                            >
                              {on && <Check size={12} strokeWidth={3} />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="nb-btn w-full bg-[#ffe600] py-2 text-[12px] text-black"
                    >
                      保存资料
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setManageSection((s) => (s === 'password' ? 'none' : 'password'))
                  }
                  className="nb-btn w-full justify-between px-3 py-2.5 text-[12.5px]"
                  style={{ background: 'var(--surface)', color: 'var(--text)' }}
                >
                  <span className="flex items-center gap-2">
                    <KeyRound size={14} />
                    修改登录密码
                  </span>
                  <span className="font-mono-index text-[11px] opacity-65">
                    {manageSection === 'password' ? '收起' : '展开'}
                  </span>
                </button>

                {manageSection === 'password' && (
                  <form
                    onSubmit={handleChangePwd}
                    className="space-y-2 border-2 p-3"
                    style={{ background: 'var(--surface-2)', borderColor: 'var(--border-ink)' }}
                  >
                    <input
                      type="password"
                      value={oldPwd}
                      onChange={(e) => setOldPwd(e.target.value)}
                      placeholder="当前密码"
                      className="nb-input"
                      required
                    />
                    <input
                      type="password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="新密码（至少 4 位）"
                      className="nb-input"
                      required
                    />
                    <input
                      type="password"
                      value={newPwd2}
                      onChange={(e) => setNewPwd2(e.target.value)}
                      placeholder="确认新密码"
                      className="nb-input"
                      required
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="nb-btn w-full bg-[#1a56ff] py-2 text-[12px] text-white"
                    >
                      确认修改密码
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setManageSection((s) => (s === 'delete' ? 'none' : 'delete'))
                  }
                  className="nb-btn w-full justify-between px-3 py-2.5 text-[12.5px] text-[#ff2e2e]"
                  style={{ background: 'var(--surface)' }}
                >
                  <span className="flex items-center gap-2">
                    <Trash2 size={14} />
                    永久注销此账号
                  </span>
                  <span className="font-mono-index text-[11px] opacity-75">
                    {manageSection === 'delete' ? '收起' : '谨慎操作'}
                  </span>
                </button>

                {manageSection === 'delete' && (
                  <form
                    onSubmit={handleDeleteAccount}
                    className="space-y-2.5 border-2 border-[#ff2e2e] p-3"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    <div className="text-[11.5px] font-black text-[#ff2e2e]">
                      注销后将彻底删除「{session.user.nickname}」账号及其独立空间内的全部记录（不影响其他账号与游客），无法恢复。
                    </div>
                    <input
                      type="password"
                      value={deletePwd}
                      onChange={(e) => setDeletePwd(e.target.value)}
                      placeholder="输入当前账号密码以确认注销"
                      className="nb-input"
                      required
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="nb-btn w-full bg-[#ff2e2e] py-2 text-[12px] text-white"
                    >
                      确认永久注销并删除数据
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
