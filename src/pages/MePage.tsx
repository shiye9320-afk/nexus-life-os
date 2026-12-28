import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Sparkles,
  Download,
  Upload,
  Bell,
  Trash2,
  Eye,
  EyeOff,
  Loader2,
  FileSpreadsheet,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  clearAllData,
  db,
  DEFAULT_AI_CONFIG,
  DEFAULT_TARGETS,
  exportFullBackupJson,
  exportSummaryCsv,
  importFullBackupJson,
  setKv,
  triggerDownload,
} from '../lib/db';
import {
  applyTheme,
  getSavedLightSkin,
  getSavedThemePreference,
  subscribeTheme,
} from '../lib/theme';
import { testAiConnection } from '../lib/ai';
import { formatShortDay, recentDateKeys, toDateKey } from '../lib/date';
import type { AiConfig, LightSkin, ThemePreference, UserTargets } from '../types/models';
import { showToast } from '../lib/toast';

/** 我的：成长统计热力图 + 三套 Trans 质感皮肤 + 个人目标 + AI 接口 + 本地数据主权 */
export const MePage: React.FC = () => {
  const today = toDateKey();
  const last7 = recentDateKeys(7);
  const last14 = recentDateKeys(14);

  const [themePref, setThemePref] = useState<ThemePreference>(() => getSavedThemePreference());
  const [lightSkin, setLightSkin] = useState<LightSkin>(() => getSavedLightSkin());

  useEffect(
    () =>
      subscribeTheme((_, pref) => {
        setThemePref(pref);
        setLightSkin(getSavedLightSkin());
      }),
    [],
  );

  const targetsRow = useLiveQuery(() => db.kv.get('targets'), []);
  const aiRow = useLiveQuery(() => db.kv.get('aiConfig'), []);

  const [targetsForm, setTargetsForm] = useState<UserTargets>(DEFAULT_TARGETS);
  const [aiForm, setAiForm] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [showKey, setShowKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (targetsRow?.value) setTargetsForm(targetsRow.value as UserTargets);
  }, [targetsRow]);

  useEffect(() => {
    if (aiRow?.value) setAiForm(aiRow.value as AiConfig);
  }, [aiRow]);

  const tasks14 =
    useLiveQuery(() => db.tasks.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const water14 =
    useLiveQuery(() => db.waterLogs.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const workouts14 =
    useLiveQuery(() => db.workouts.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const reviews14 =
    useLiveQuery(() => db.reviews.where('date').between(last14[0], today, true, true).toArray(), [today]) ?? [];
  const totalNotes = useLiveQuery(() => db.notes.count(), []) ?? 0;

  const avgSleep =
    reviews14.length > 0
      ? (reviews14.reduce((s, r) => s + r.sleepHours, 0) / reviews14.length).toFixed(1)
      : '—';
  const avgEnergy =
    reviews14.length > 0
      ? (reviews14.reduce((s, r) => s + r.energy, 0) / reviews14.length).toFixed(1)
      : '—';

  const handleSelectTheme = (pref: ThemePreference) => {
    setThemePref(pref);
    if (pref === 'paper' || pref === 'matcha') setLightSkin(pref);
    applyTheme(pref, pref === 'paper' || pref === 'matcha' ? pref : lightSkin);
    showToast('皮肤已切换');
  };

  const handleSelectLightSkin = (ls: LightSkin) => {
    setLightSkin(ls);
    applyTheme('system', ls);
    showToast(`系统浅色时默认使用「${ls === 'paper' ? '暖纸手账' : '奶油抹茶'}」`);
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    await setKv('targets', {
      nickname: targetsForm.nickname.trim() || DEFAULT_TARGETS.nickname,
      waterGoalMl: Math.max(500, Number(targetsForm.waterGoalMl) || 1800),
      calorieGoalKcal: Math.max(800, Number(targetsForm.calorieGoalKcal) || 1800),
      monthlyBudget: Math.max(100, Number(targetsForm.monthlyBudget) || 3000),
    });
    showToast('个人日常目标已保存');
  };

  const handleProviderChange = (provider: AiConfig['provider']) => {
    const preset = AI_PROVIDER_PRESETS[provider];
    setAiForm((prev) => ({
      ...prev,
      provider,
      baseUrl: provider === 'custom' ? prev.baseUrl : preset.baseUrl,
      model: provider === 'custom' ? prev.model : preset.model,
    }));
  };

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    await setKv('aiConfig', aiForm);
    showToast('AI 配置已保存在本机');
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      await setKv('aiConfig', aiForm);
      const reply = await testAiConnection(aiForm);
      showToast(`接口连通：${reply.slice(0, 24)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接失败', 'err');
    } finally {
      setTestingAi(false);
    }
  };

  const handleExportJson = async () => {
    const json = await exportFullBackupJson();
    triggerDownload(`nexus-life-os-backup-${today}.json`, json, 'application/json;charset=utf-8');
    showToast('JSON 全量备份已导出');
  };

  const handleExportCsv = async () => {
    const csv = await exportSummaryCsv();
    triggerDownload(`nexus-life-os-summary-${today}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('CSV 汇总表格已导出');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const count = await importFullBackupJson(txt);
      showToast(`成功恢复 ${count} 条数据`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败', 'err');
    } finally {
      e.target.value = '';
    }
  };

  const handleTestNotification = async () => {
    if (!('Notification' in window)) {
      showToast('当前环境不支持系统通知', 'info');
      return;
    }
    const perm =
      Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('未获得通知权限，请在浏览器设置中允许通知', 'err');
      return;
    }
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.active) {
      reg.active.postMessage({
        type: 'nexus-notify',
        title: 'NEXUS 提醒已就绪',
        body: '采用单色透明底角标 badge-96.png，点击将直达今日计划页。',
        route: './#/plan',
      });
      showToast('测试通知已发送');
    } else {
      new Notification('NEXUS 提醒已就绪', {
        body: '本地测试通知正常触发。',
        icon: './icons/icon-192.png',
      });
      showToast('本地通知已发送');
    }
  };

  const handleClearAll = async () => {
    await clearAllData();
    setConfirmClear(false);
    showToast('已清空本机全部业务数据', 'info');
  };

  return (
    <div className="fade-up space-y-5">
      <div>
        <div className="th-label">INSIGHTS · PREFERENCES · PRIVACY</div>
        <h1 className="font-serif-editorial mt-1 text-[26px] font-semibold" style={{ color: 'var(--text)' }}>
          统计与个人设置
        </h1>
      </div>

      {/* 1. 近 14 天成长统计 */}
      <section className="card space-y-4 p-5">
        <div className="th-label">14-DAY METRICS</div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="card-subtle p-3.5">
            <div className="th-label !text-[9.5px]">REVIEWS</div>
            <div className="font-serif-editorial tabular-nums mt-1 text-[24px] font-semibold">
              {reviews14.length} 天
            </div>
          </div>
          <div className="card-subtle p-3.5">
            <div className="th-label !text-[9.5px]">AVG SLEEP</div>
            <div className="font-serif-editorial tabular-nums mt-1 text-[24px] font-semibold">
              {avgSleep} h
            </div>
          </div>
          <div className="card-subtle p-3.5">
            <div className="th-label !text-[9.5px]">AVG ENERGY</div>
            <div className="font-serif-editorial tabular-nums mt-1 text-[24px] font-semibold">
              {avgEnergy} / 5
            </div>
          </div>
          <div className="card-subtle p-3.5">
            <div className="th-label !text-[9.5px]">NOTES</div>
            <div className="font-serif-editorial tabular-nums mt-1 text-[24px] font-semibold">
              {totalNotes} 条
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card-subtle p-4">
            <div className="th-label mb-3">7-DAY COMPLETION</div>
            <div className="grid h-[104px] grid-cols-7 items-end gap-2">
              {last7.map((dk) => {
                const list = tasks14.filter((t) => t.date === dk);
                const rate =
                  list.length > 0
                    ? Math.round((list.filter((t) => t.done).length / list.length) * 100)
                    : 0;
                const { wk } = formatShortDay(dk);
                return (
                  <div key={dk} className="flex h-full flex-col items-center justify-end gap-1">
                    <span className="font-mono-index text-[9.5px]" style={{ color: 'var(--muted)' }}>
                      {list.length > 0 ? `${rate}%` : ''}
                    </span>
                    <div className="flex h-[64px] w-full items-end rounded-md" style={{ background: 'var(--track)' }}>
                      <div
                        className="w-full rounded-md transition-all"
                        style={{
                          height: `${rate > 0 ? Math.max(12, rate) : 0}%`,
                          background: dk === today ? 'var(--accent)' : 'var(--secondary)',
                        }}
                      />
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                      {dk === today ? '今' : wk}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card-subtle p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="th-label">14-DAY HEATMAP</span>
              <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                任务 · 喝水 · 运动 · 复盘
              </span>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {last14.map((dk) => {
                const score =
                  (tasks14.some((t) => t.date === dk && t.done) ? 1 : 0) +
                  (water14.some((w) => w.date === dk) ? 1 : 0) +
                  (workouts14.some((w) => w.date === dk && w.done) ? 1 : 0) +
                  (reviews14.some((r) => r.date === dk) ? 1 : 0);
                const opacity = score === 0 ? 0.14 : score === 1 ? 0.36 : score === 2 ? 0.58 : score === 3 ? 0.8 : 1;
                const { md } = formatShortDay(dk);
                return (
                  <div
                    key={dk}
                    className="font-mono-index flex items-center justify-center rounded-[10px] py-2 text-[11px] font-semibold"
                    style={{
                      background:
                        score === 0
                          ? 'var(--track)'
                          : `color-mix(in srgb, var(--secondary) ${Math.round(opacity * 100)}%, var(--surface))`,
                      color: score >= 3 ? '#fff' : 'var(--text)',
                    }}
                    title={`${dk}：活跃维度 ${score}/4`}
                  >
                    {md}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 2. 三套皮肤 + 个人目标 */}
        <div className="space-y-5 lg:col-span-6">
          <section className="card space-y-3.5 p-5">
            <div>
              <div className="th-label">APPEARANCE</div>
              <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">三套皮肤与暗色模式</h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { id: 'paper', name: '暖纸手账', desc: '暖亚麻 × 陶土棕', swatch: ['#f6f1e9', '#c2683a'] },
                  { id: 'matcha', name: '奶油抹茶', desc: '清玉白 × 苔藓绿', swatch: ['#f5f4ec', '#557b48'] },
                  { id: 'dark', name: '深焙暗夜', desc: '纯黑底 × 暖琥珀', swatch: ['#0a0806', '#e39a68'] },
                  { id: 'system', name: '跟随系统', desc: '自动切换浅色/暗夜', swatch: ['#f6f1e9', '#0a0806'] },
                ] as const
              ).map((item) => {
                const active = themePref === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTheme(item.id)}
                    className="flex items-center justify-between gap-2 rounded-[16px] border p-3.5 text-left transition-all"
                    style={{
                      background: active ? 'var(--surface)' : 'var(--surface-2)',
                      borderColor: active ? 'var(--text)' : 'var(--line)',
                      boxShadow: active ? 'var(--shadow)' : 'none',
                    }}
                  >
                    <div>
                      <div className="font-serif-editorial text-[14px] font-semibold">{item.name}</div>
                      <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                        {item.desc}
                      </div>
                    </div>
                    <div className="flex shrink-0 -space-x-1">
                      <span
                        className="h-5 w-5 rounded-full border"
                        style={{ background: item.swatch[0], borderColor: 'var(--line-strong)' }}
                      />
                      <span
                        className="h-5 w-5 rounded-full border"
                        style={{ background: item.swatch[1], borderColor: 'var(--line-strong)' }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            {themePref === 'system' && (
              <div className="card-subtle flex items-center justify-between px-3.5 py-2.5 text-[12px]">
                <span style={{ color: 'var(--ink-2)' }}>系统浅色偏好：</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectLightSkin('paper')}
                    className={`pill-tab !px-3 !py-1 !text-[12px] ${lightSkin === 'paper' ? 'active' : ''}`}
                  >
                    暖纸
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectLightSkin('matcha')}
                    className={`pill-tab !px-3 !py-1 !text-[12px] ${lightSkin === 'matcha' ? 'active' : ''}`}
                  >
                    抹茶
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="card space-y-3.5 p-5">
            <div>
              <div className="th-label">DAILY TARGETS</div>
              <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">个人日常目标</h2>
            </div>
            <form onSubmit={handleSaveTargets} className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>称呼昵称</label>
                <input
                  type="text"
                  value={targetsForm.nickname}
                  onChange={(e) => setTargetsForm({ ...targetsForm, nickname: e.target.value })}
                  className="input-field !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>每日饮水 (ml)</label>
                <input
                  type="number"
                  value={targetsForm.waterGoalMl}
                  onChange={(e) => setTargetsForm({ ...targetsForm, waterGoalMl: Number(e.target.value) })}
                  className="input-field font-mono-index !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>每日热量 (kcal)</label>
                <input
                  type="number"
                  value={targetsForm.calorieGoalKcal}
                  onChange={(e) => setTargetsForm({ ...targetsForm, calorieGoalKcal: Number(e.target.value) })}
                  className="input-field font-mono-index !rounded-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--muted)' }}>每月预算 (¥)</label>
                <input
                  type="number"
                  value={targetsForm.monthlyBudget}
                  onChange={(e) => setTargetsForm({ ...targetsForm, monthlyBudget: Number(e.target.value) })}
                  className="input-field font-mono-index !rounded-full"
                />
              </div>
              <button type="submit" className="btn-primary col-span-2">
                保存日常目标
              </button>
            </form>
          </section>
        </div>

        {/* 3. AI 接口与数据备份 */}
        <div className="space-y-5 lg:col-span-6">
          <section className="card space-y-3.5 p-5">
            <div className="flex items-end justify-between">
              <div>
                <div className="th-label">AI MODEL CONFIG</div>
                <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">AI 助手接口（可选）</h2>
              </div>
              <span className="th-label !text-[9.5px]">LOCAL ONLY</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(AI_PROVIDER_PRESETS) as AiConfig['provider'][]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleProviderChange(p)}
                  className="rounded-full border px-3 py-1 text-[12px] font-semibold transition-all"
                  style={{
                    background: aiForm.provider === p ? 'var(--knob-bg)' : 'var(--surface-2)',
                    color: aiForm.provider === p ? 'var(--knob-ink)' : 'var(--ink-2)',
                    borderColor: aiForm.provider === p ? 'transparent' : 'var(--line)',
                  }}
                >
                  {AI_PROVIDER_PRESETS[p].label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveAi} className="space-y-2.5">
              <input
                type="url"
                value={aiForm.baseUrl}
                onChange={(e) => setAiForm({ ...aiForm, baseUrl: e.target.value })}
                placeholder="Base URL（例如 https://api.deepseek.com/v1）"
                className="input-field font-mono-index !rounded-full !text-[12.5px]"
              />
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={aiForm.apiKey}
                  onChange={(e) => setAiForm({ ...aiForm, apiKey: e.target.value })}
                  placeholder="API Key（留空即使用本机离线智能规则）"
                  className="input-field font-mono-index !rounded-full !pr-10 !text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--muted)' }}
                  aria-label="切换密钥可见性"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <input
                type="text"
                value={aiForm.model}
                onChange={(e) => setAiForm({ ...aiForm, model: e.target.value })}
                placeholder="模型名（如 deepseek-chat / qwen-plus）"
                className="input-field font-mono-index !rounded-full !text-[12.5px]"
              />
              <div className="flex gap-2">
                <button type="button" onClick={handleTestAi} disabled={testingAi} className="btn-ghost flex-1">
                  {testingAi ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  测试连接
                </button>
                <button type="submit" className="btn-primary flex-1">
                  保存 AI 设置
                </button>
              </div>
            </form>
          </section>

          <section className="card space-y-3 p-5">
            <div>
              <div className="th-label">DATA SOVEREIGNTY</div>
              <h2 className="font-serif-editorial mt-0.5 text-[19px] font-semibold">本地备份与通知</h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={handleExportJson} className="btn-ghost !py-2.5">
                <Download size={14} />
                导出 JSON
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-ghost !py-2.5">
                <Upload size={14} />
                恢复 JSON
              </button>
              <button type="button" onClick={handleExportCsv} className="btn-ghost !py-2.5">
                <FileSpreadsheet size={14} />
                导出 CSV
              </button>
              <button type="button" onClick={handleTestNotification} className="btn-ghost !py-2.5">
                <Bell size={14} />
                通知测试
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />

            <div className="pt-1">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="btn-ghost w-full !text-[12.5px]"
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash2 size={14} />
                  清空本机全部数据
                </button>
              ) : (
                <div
                  className="flex items-center justify-between gap-2 rounded-full border px-4 py-2"
                  style={{ borderColor: 'var(--danger)' }}
                >
                  <span className="text-[12px] font-semibold" style={{ color: 'var(--danger)' }}>
                    确认清空所有记录？不可撤销
                  </span>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setConfirmClear(false)} className="btn-ghost !min-h-[28px] !px-2.5 !py-0.5 !text-[12px]">
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="rounded-full px-3 py-1 text-[12px] font-semibold text-white"
                      style={{ background: 'var(--danger)' }}
                    >
                      清空
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
