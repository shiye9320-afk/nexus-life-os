import Dexie, { type EntityTable } from 'dexie';
import type {
  AiConfig,
  BodyPart,
  CountdownItem,
  DailyReviewItem,
  GoalItem,
  KvItem,
  MealLogItem,
  NoteItem,
  TaskItem,
  TransactionItem,
  UserTargets,
  WaterLogItem,
  WorkoutLogItem,
} from '../types/models';
import { toDateKey } from './date';

/**
 * NEXUS Life OS 本地数据库（IndexedDB / Dexie）
 * 所有数据完全存储于用户本机浏览器，不经任何后端服务器。
 */
class NexusLifeDB extends Dexie {
  tasks!: EntityTable<TaskItem, 'id'>;
  goals!: EntityTable<GoalItem, 'id'>;
  countdowns!: EntityTable<CountdownItem, 'id'>;
  waterLogs!: EntityTable<WaterLogItem, 'id'>;
  meals!: EntityTable<MealLogItem, 'id'>;
  workouts!: EntityTable<WorkoutLogItem, 'id'>;
  transactions!: EntityTable<TransactionItem, 'id'>;
  notes!: EntityTable<NoteItem, 'id'>;
  reviews!: EntityTable<DailyReviewItem, 'id'>;
  kv!: EntityTable<KvItem, 'key'>;

  constructor() {
    super('nexus-life-os');
    this.version(1).stores({
      tasks: 'id, date, done, order, goalId',
      goals: 'id, status, category, createdAt',
      countdowns: 'id, targetDate, createdAt',
      waterLogs: 'id, date, time',
      meals: 'id, date, mealType, time',
      workouts: 'id, date, bodyPart, done',
      transactions: 'id, date, type, category',
      notes: 'id, type, createdAt',
      reviews: 'id, date',
      kv: 'key',
    });
  }
}

export const db = new NexusLifeDB();

export const DEFAULT_TARGETS: UserTargets = {
  waterGoalMl: 1800,
  calorieGoalKcal: 1800,
  monthlyBudget: 3000,
  nickname: '自律修行者',
};

export const AI_PROVIDER_PRESETS: Record<
  AiConfig['provider'],
  { label: string; baseUrl: string; model: string }
> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  kimi: {
    label: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
  },
  qwen: {
    label: '阿里云百炼（通义）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  glm: {
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  custom: {
    label: '自定义兼容接口',
    baseUrl: '',
    model: '',
  },
};

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'deepseek',
  baseUrl: AI_PROVIDER_PRESETS.deepseek.baseUrl,
  apiKey: '',
  model: AI_PROVIDER_PRESETS.deepseek.model,
};

/** 常见食物热量快捷模板（用于 1 秒快速记录饮食） */
export const QUICK_FOODS: Array<{ name: string; calories: number }> = [
  { name: '全麦面包 + 鸡蛋', calories: 280 },
  { name: '无糖美式 / 拿铁', calories: 90 },
  { name: '鸡胸肉轻食沙拉', calories: 380 },
  { name: '家常一荤一素 + 米饭', calories: 620 },
  { name: '番茄鸡蛋面', calories: 480 },
  { name: '酸奶 + 坚果 / 水果', calories: 210 },
  { name: '红薯 / 玉米', calories: 160 },
  { name: '牛排 / 虾仁高蛋白餐', calories: 450 },
];

/** 科学分部位运动跟练模板（支持一键跳转 B 站搜对应教程 + 真持久化打卡） */
export const WORKOUT_PRESETS: Record<
  BodyPart,
  {
    label: string;
    items: Array<{ title: string; durationMin: number; bilibiliKeyword: string }>;
  }
> = {
  fullbody: {
    label: '全身燃脂',
    items: [
      { title: '15分钟低冲击全身燃脂操', durationMin: 15, bilibiliKeyword: '15分钟 无跳跃 全身燃脂' },
      { title: '帕梅拉 20分钟高效有氧', durationMin: 20, bilibiliKeyword: '帕梅拉 20分钟 有氧燃脂' },
      { title: '户外慢跑 / 快走 30分钟', durationMin: 30, bilibiliKeyword: '慢跑 正确跑姿 新手' },
    ],
  },
  core: {
    label: '核心塑形',
    items: [
      { title: '10分钟高效核心马甲线', durationMin: 10, bilibiliKeyword: '10分钟 核心训练 马甲线' },
      { title: '平板支撑组合（3组×60秒）', durationMin: 8, bilibiliKeyword: '平板支撑 正确姿势 核心' },
    ],
  },
  upper: {
    label: '肩背体态',
    items: [
      { title: '10分钟改善圆肩驼背天鹅臂', durationMin: 10, bilibiliKeyword: '改善圆肩驼背 开肩美背 10分钟' },
      { title: '哑铃 / 俯卧撑上肢力量', durationMin: 15, bilibiliKeyword: '居家 上肢力量 俯卧撑 哑铃' },
    ],
  },
  lower: {
    label: '臀腿力量',
    items: [
      { title: '15分钟徒手深蹲臀腿塑形', durationMin: 15, bilibiliKeyword: '15分钟 徒手 臀腿训练' },
      { title: '睡前 10分钟瘦腿拉伸', durationMin: 10, bilibiliKeyword: '睡前 瘦腿 拉伸 10分钟' },
    ],
  },
  stretch: {
    label: '拉伸放松',
    items: [
      { title: '久坐族肩颈腰背放松操', durationMin: 10, bilibiliKeyword: '久坐 肩颈放松 腰背拉伸' },
      { title: '睡前助眠全身阴瑜伽', durationMin: 15, bilibiliKeyword: '睡前 助眠 拉伸 瑜伽' },
    ],
  },
};

export const EXPENSE_CATEGORIES = [
  { name: '餐饮', emoji: '🍜' },
  { name: '交通', emoji: '🚇' },
  { name: '购物', emoji: '🛍️' },
  { name: '学习', emoji: '📚' },
  { name: '健康', emoji: '💊' },
  { name: '娱乐', emoji: '🎬' },
  { name: '居家', emoji: '🏠' },
  { name: '其他', emoji: '✨' },
];

export const INCOME_CATEGORIES = [
  { name: '工资', emoji: '💼' },
  { name: '副业', emoji: '🚀' },
  { name: '理财', emoji: '📈' },
  { name: '红包', emoji: '🧧' },
  { name: '其他', emoji: '✨' },
];

export async function getKv<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKv<T>(key: string, value: T): Promise<void> {
  await db.kv.put({ key, value });
}

/** 导出完整本机 JSON 备份 */
export async function exportFullBackupJson(): Promise<string> {
  const payload = {
    app: 'NEXUS-Life-OS',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      tasks: await db.tasks.toArray(),
      goals: await db.goals.toArray(),
      countdowns: await db.countdowns.toArray(),
      waterLogs: await db.waterLogs.toArray(),
      meals: await db.meals.toArray(),
      workouts: await db.workouts.toArray(),
      transactions: await db.transactions.toArray(),
      notes: await db.notes.toArray(),
      reviews: await db.reviews.toArray(),
      kv: await db.kv.toArray(),
    },
  };
  return JSON.stringify(payload, null, 2);
}

/** 从 JSON 备份安全恢复数据 */
export async function importFullBackupJson(rawText: string): Promise<number> {
  const parsed = JSON.parse(rawText) as { data?: Record<string, unknown[]> };
  if (!parsed || typeof parsed !== 'object' || !parsed.data) {
    throw new Error('备份文件格式不正确，缺少 data 字段');
  }
  const d = parsed.data;
  let total = 0;

  await db.transaction(
    'rw',
    [db.tasks, db.goals, db.countdowns, db.waterLogs, db.meals, db.workouts, db.transactions, db.notes, db.reviews, db.kv],
    async () => {
      if (Array.isArray(d.tasks)) {
        await db.tasks.bulkPut(d.tasks as TaskItem[]);
        total += d.tasks.length;
      }
      if (Array.isArray(d.goals)) {
        await db.goals.bulkPut(d.goals as GoalItem[]);
        total += d.goals.length;
      }
      if (Array.isArray(d.countdowns)) {
        await db.countdowns.bulkPut(d.countdowns as CountdownItem[]);
        total += d.countdowns.length;
      }
      if (Array.isArray(d.waterLogs)) {
        await db.waterLogs.bulkPut(d.waterLogs as WaterLogItem[]);
        total += d.waterLogs.length;
      }
      if (Array.isArray(d.meals)) {
        await db.meals.bulkPut(d.meals as MealLogItem[]);
        total += d.meals.length;
      }
      if (Array.isArray(d.workouts)) {
        await db.workouts.bulkPut(d.workouts as WorkoutLogItem[]);
        total += d.workouts.length;
      }
      if (Array.isArray(d.transactions)) {
        await db.transactions.bulkPut(d.transactions as TransactionItem[]);
        total += d.transactions.length;
      }
      if (Array.isArray(d.notes)) {
        await db.notes.bulkPut(d.notes as NoteItem[]);
        total += d.notes.length;
      }
      if (Array.isArray(d.reviews)) {
        await db.reviews.bulkPut(d.reviews as DailyReviewItem[]);
        total += d.reviews.length;
      }
      if (Array.isArray(d.kv)) {
        await db.kv.bulkPut(d.kv as KvItem[]);
      }
    },
  );
  return total;
}

/** 导出通用 CSV（含 UTF-8 BOM 方便 Excel 直接打开） */
export async function exportSummaryCsv(): Promise<string> {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows: string[] = [['类型', '日期', '标题/分类', '状态/金额', '备注'].map(esc).join(',')];

  const tasks = await db.tasks.toArray();
  tasks.forEach((t) =>
    rows.push(['任务', t.date, t.title, t.done ? '已完成' : '未完成', `优先级:${t.priority}`].map(esc).join(',')),
  );

  const txs = await db.transactions.toArray();
  txs.forEach((tx) =>
    rows.push(
      [tx.type === 'expense' ? '支出' : '收入', tx.date, tx.category, tx.amount.toFixed(2), tx.note].map(esc).join(','),
    ),
  );

  const reviews = await db.reviews.toArray();
  reviews.forEach((r) =>
    rows.push(
      ['复盘', r.date, `情绪${r.mood}/5 · 精力${r.energy}/5 · 睡眠${r.sleepHours}h`, r.wins, r.tomorrowFocus]
        .map(esc)
        .join(','),
    ),
  );

  return '\uFEFF' + rows.join('\r\n');
}

/** 清空本机全部数据 */
export async function clearAllData(): Promise<void> {
  await Promise.all([
    db.tasks.clear(),
    db.goals.clear(),
    db.countdowns.clear(),
    db.waterLogs.clear(),
    db.meals.clear(),
    db.workouts.clear(),
    db.transactions.clear(),
    db.notes.clear(),
    db.reviews.clear(),
    db.kv.clear(),
  ]);
}

/** 触发浏览器文件下载 */
export function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 首次进入时若用户完全空白，只写入 1 个合理的默认倒计时（如年底/下月1号）可选不污染真实数据 */
export async function ensureInitialized(): Promise<void> {
  const inited = await getKv<boolean>('inited', false);
  if (inited) return;
  await setKv('targets', DEFAULT_TARGETS);
  await setKv('aiConfig', DEFAULT_AI_CONFIG);
  await setKv('inited', true);
  // 保持业务表初始干净（零假数据），用户记录的每一条都是真实的
  void toDateKey;
}
