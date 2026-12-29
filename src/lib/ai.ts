import type { AiConfig, TaskPriority } from '../types/models';
import { DEFAULT_AI_CONFIG, getKv } from './db';

export interface PlannedTaskDraft {
  title: string;
  priority: TaskPriority;
  timeSlot?: string;
}

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

/** 调用用户自配的 OpenAI 兼容模型接口（直接从浏览器发出，不经第三方中转） */
async function callOpenAiCompatible(config: AiConfig, messages: ChatMessage[]): Promise<string> {
  const base = config.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model.trim(),
      messages,
      temperature: 0.6,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`模型接口返回 ${res.status}：${text.slice(0, 120) || res.statusText}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error('模型未返回有效文本');
  return content;
}

/** 测试当前 AI 配置是否连通 */
export async function testAiConnection(config: AiConfig): Promise<string> {
  if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
    throw new Error('请先完整填写接口地址、API Key 和模型名称');
  }
  return callOpenAiCompatible(config, [
    { role: 'user', content: '请只回复「连接正常」四个字。' },
  ]);
}

/**
 * 本地离线智能空档排程兜底：
 * 当用户尚未配置 API Key 时，按语义拆分输入并自动避开当天已占用时段，加上留白缓冲与晚间复盘。
 */
function buildLocalPlanDraft(
  prompt: string,
  activeGoals: string[],
  existingSlots: string[] = [],
): PlannedTaskDraft[] {
  const chunks = prompt
    .split(/[，,。；;\n、]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 5);

  const takenPrefixes = new Set(
    existingSlots
      .map((s) => s.match(/\d{1,2}:\d{2}/)?.[0]?.padStart(5, '0'))
      .filter((x): x is string => Boolean(x)),
  );
  const candidateSlots = [
    '09:00',
    '10:30',
    '14:00',
    '15:30',
    '17:00',
    '19:30',
    '21:00',
  ].filter((s) => !takenPrefixes.has(s));
  const slots = candidateSlots.length >= 3 ? candidateSlots : ['09:30', '11:15', '14:30', '16:30', '20:00'];

  const drafts: PlannedTaskDraft[] = [];

  if (chunks.length > 0) {
    chunks.forEach((chunk, idx) => {
      drafts.push({
        title: chunk,
        priority: idx === 0 ? 'high' : idx < 3 ? 'mid' : 'low',
        timeSlot: slots[idx] || '20:30',
      });
    });
  } else if (activeGoals.length > 0) {
    activeGoals.slice(0, 2).forEach((g, idx) => {
      drafts.push({
        title: `推进长期目标：${g}（专注 45 分钟）`,
        priority: idx === 0 ? 'high' : 'mid',
        timeSlot: slots[idx] || '16:00',
      });
    });
  } else {
    drafts.push({
      title: '确定今天最重要的 1 件事并专注推进 45 分钟',
      priority: 'high',
      timeSlot: slots[0] || '09:30',
    });
  }

  drafts.push(
    { title: '留白缓冲：处理突发消息与临时琐事', priority: 'low', timeSlot: '17:30' },
    { title: '晚间 3 分钟复盘与整理明日焦点', priority: 'low', timeSlot: '21:30' },
  );
  return drafts;
}

/**
 * 生成避开已排时段、留有余量的今日行动计划草稿（预览确认后再写入任务表）
 */
export async function generatePlanDraft(
  userInput: string,
  activeGoals: string[],
  existingSlots: string[] = [],
): Promise<{ mode: 'ai' | 'local'; tasks: PlannedTaskDraft[]; tip: string }> {
  const config = await getKv<AiConfig>('aiConfig', DEFAULT_AI_CONFIG);
  if (!config.apiKey.trim() || !config.baseUrl.trim()) {
    return {
      mode: 'local',
      tasks: buildLocalPlanDraft(userInput, activeGoals, existingSlots),
      tip: '未配置 AI Key，已使用本机智能规则避开已有日程生成空档草稿（可在「我的 → AI 设置」填入 Key 解锁大模型）。',
    };
  }

  const sys = [
    '你是一位克制、务实的个人日程规划顾问。',
    '请根据用户今天的情况、长期目标和当天已占用的时段，在空闲时段拆解出 4~6 条可执行、留有缓冲余量的今日任务。',
    '严格只输出 JSON 数组，不要 Markdown 代码块，每项结构：',
    '{"title":"简洁动词开头的任务","priority":"high|mid|low","timeSlot":"HH:mm 格式如 14:30"}',
  ].join('\n');

  const userMsg = [
    `今日情况：${userInput || '常规工作日，希望节奏稳健不焦虑'}`,
    `长期目标：${activeGoals.join('；') || '暂无'}`,
    `已占用时段（请尽量避开）：${existingSlots.filter(Boolean).join('、') || '暂无'}`,
  ].join('\n');
  const raw = await callOpenAiCompatible(config, [
    { role: 'system', content: sys },
    { role: 'user', content: userMsg },
  ]);

  const jsonMatch = raw.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error('模型返回格式无法解析为任务列表，请重试');
  }
  const arr = JSON.parse(jsonMatch[0]) as Array<{
    title?: string;
    priority?: string;
    timeSlot?: string;
  }>;
  const tasks: PlannedTaskDraft[] = arr
    .filter((x) => typeof x.title === 'string' && x.title.trim())
    .slice(0, 8)
    .map((x) => ({
      title: x.title!.trim(),
      priority: x.priority === 'high' || x.priority === 'low' ? x.priority : 'mid',
      timeSlot: x.timeSlot?.trim() || undefined,
    }));

  if (tasks.length === 0) {
    throw new Error('生成的任务列表为空');
  }
  return {
    mode: 'ai',
    tasks,
    tip: `已由 ${config.model} 生成计划草稿，勾选或确认后写入今日列表。`,
  };
}

/** 生成每日复盘洞察（有 Key 调大模型，无 Key 生成本地结构化鼓励反馈） */
export async function generateReviewInsight(summary: {
  doneTasks: number;
  totalTasks: number;
  waterMl: number;
  waterGoalMl: number;
  workoutCount: number;
  mood: number;
  energy: number;
  sleepHours: number;
  wins: string;
  blockers: string;
  improvement: string;
}): Promise<{ mode: 'ai' | 'local'; text: string }> {
  const config = await getKv<AiConfig>('aiConfig', DEFAULT_AI_CONFIG);
  const rate = summary.totalTasks > 0 ? Math.round((summary.doneTasks / summary.totalTasks) * 100) : 0;

  if (!config.apiKey.trim() || !config.baseUrl.trim()) {
    const parts: string[] = [];
    if (summary.totalTasks > 0) {
      parts.push(
        rate >= 80
          ? `今天完成了 ${summary.doneTasks}/${summary.totalTasks} 项任务（${rate}%），推进非常扎实。`
          : `今天完成了 ${summary.doneTasks}/${summary.totalTasks} 项任务（${rate}%），明天可以把核心时段缩减到 1~2 件以减轻启动阻力。`,
      );
    }
    parts.push(
      summary.waterMl >= summary.waterGoalMl
        ? `饮水 ${summary.waterMl}ml 已达标，`
        : `饮水 ${summary.waterMl}/${summary.waterGoalMl}ml 还有进步空间，`,
    );
    parts.push(
      summary.sleepHours < 7
        ? `昨晚睡眠 ${summary.sleepHours}h 偏短，今晚尽量提前 30 分钟放下手机。`
        : `睡眠 ${summary.sleepHours}h 状态良好，保持这个节奏！`,
    );
    return { mode: 'local', text: parts.join('') };
  }

  const prompt = [
    `今日数据：任务完成 ${summary.doneTasks}/${summary.totalTasks}（${rate}%），喝水 ${summary.waterMl}/${summary.waterGoalMl}ml，运动打卡 ${summary.workoutCount} 项。`,
    `主观状态：情绪 ${summary.mood}/5，精力 ${summary.energy}/5，睡眠 ${summary.sleepHours} 小时。`,
    `今日成果：${summary.wins || '未填写'}`,
    `遇到阻碍：${summary.blockers || '未填写'}`,
    `改进想法：${summary.improvement || '未填写'}`,
    '请用温暖、不鸡汤、务实的语气，在 120 字以内给出 1 条肯定 + 1 条明天可直接落地的小建议。',
  ].join('\n');

  const text = await callOpenAiCompatible(config, [
    { role: 'system', content: '你是克制温暖的个人成长复盘伙伴，只输出纯文本建议，不要列长清单。' },
    { role: 'user', content: prompt },
  ]);
  return { mode: 'ai', text };
}
