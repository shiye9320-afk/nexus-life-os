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

/** 游客沙盒（暨历史默认库）库名：严格保留原库名确保老用户升级数据零丢失 */
export const GUEST_DB_NAME = 'nexus-life-os';
/** 当前账号会话存储键（仅用于决定首屏挂载哪个隔离 IndexedDB，不存明文密码） */
export const AUTH_SESSION_STORAGE_KEY = 'roseonly-auth-session-v1';
const TOMBSTONE_STORAGE_PREFIX = 'roseonly-sync-tombstones-v1::';
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type DeletedTombstonesMap = Record<string, string>;

const SYNCED_RECORD_TABLES = [
  'tasks',
  'goals',
  'countdowns',
  'waterLogs',
  'meals',
  'workouts',
  'transactions',
  'notes',
  'reviews',
] as const;

/** 内部全表覆盖/清空时暂停记录墓碑，避免把云端拉取清表误记为人为删除 */
let suppressDeleteTombstone = false;

export function readDeletedTombstones(dbName?: string): DeletedTombstonesMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const key = `${TOMBSTONE_STORAGE_PREFIX}${dbName || activeDbName}`;
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as DeletedTombstonesMap;
  } catch {
    return {};
  }
}

export function writeDeletedTombstones(map: DeletedTombstonesMap, dbName?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    const cleaned: DeletedTombstonesMap = {};
    for (const [k, ts] of Object.entries(map)) {
      const ms = Date.parse(ts);
      if (!Number.isFinite(ms) || ms >= cutoff) {
        cleaned[k] = ts;
      }
    }
    localStorage.setItem(`${TOMBSTONE_STORAGE_PREFIX}${dbName || activeDbName}`, JSON.stringify(cleaned));
  } catch {
    // 忽略存储受限
  }
}

export function recordDeletedTombstone(tableName: string, id: string, dbName?: string): void {
  if (!tableName || !id) return;
  const targetDb = dbName || activeDbName;
  const map = readDeletedTombstones(targetDb);
  map[`${tableName}:${id}`] = new Date().toISOString();
  writeDeletedTombstones(map, targetDb);
}

export function removeDeletedTombstone(tableName: string, id: string, dbName?: string): void {
  if (!tableName || !id) return;
  const targetDb = dbName || activeDbName;
  const map = readDeletedTombstones(targetDb);
  const k = `${tableName}:${id}`;
  if (k in map) {
    delete map[k];
    writeDeletedTombstones(map, targetDb);
  }
}

export function mergeDeletedTombstones(
  local: DeletedTombstonesMap,
  remote: DeletedTombstonesMap,
): DeletedTombstonesMap {
  const merged: DeletedTombstonesMap = { ...remote };
  for (const [k, ts] of Object.entries(local)) {
    const prev = merged[k];
    if (!prev || ts > prev) {
      merged[k] = ts;
    }
  }
  return merged;
}

/**
 * Roseonly💐 本地多账号隔离数据库（IndexedDB / Dexie）
 * - 游客模式使用独立沙盒库 `nexus-life-os`
 * - 每个正式注册账号拥有物理隔离的专属数据库 `nexus-life-os__u_<id>`
 * - 所有数据完全存储于用户本机设备，不经任何后端服务器
 */
export class NexusLifeDB extends Dexie {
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

  constructor(dbName: string = GUEST_DB_NAME) {
    super(dbName);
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

    // 为全部 9 张业务表注册原生删除/新建墓碑钩子，确保跨设备双向同步时删除永不复活
    const instanceDbName = dbName;
    for (const tName of SYNCED_RECORD_TABLES) {
      const table = this.table(tName);
      table.hook('deleting', (primKey) => {
        if (suppressDeleteTombstone) return;
        if (primKey !== undefined && primKey !== null) {
          recordDeletedTombstone(tName, String(primKey), instanceDbName);
        }
      });
      table.hook('creating', (primKey, obj) => {
        if (suppressDeleteTombstone) return;
        const idVal = primKey ?? (obj as { id?: string } | undefined)?.id;
        if (idVal !== undefined && idVal !== null) {
          removeDeletedTombstone(tName, String(idVal), instanceDbName);
        }
      });
    }
  }
}

/** 根据本地持久化会话同步决定首屏连接的隔离数据库名 */
function resolveInitialDbName(): string {
  try {
    if (typeof localStorage === 'undefined') return GUEST_DB_NAME;
    const raw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return GUEST_DB_NAME;
    const parsed = JSON.parse(raw) as { mode?: string; dbName?: string };
    if (
      parsed.mode === 'user' &&
      typeof parsed.dbName === 'string' &&
      parsed.dbName.startsWith('nexus-life-os__u_')
    ) {
      return parsed.dbName;
    }
  } catch {
    // 会话损坏时安全降级为游客沙盒库
  }
  return GUEST_DB_NAME;
}

let activeDbName = resolveInitialDbName();
let activeDb: NexusLifeDB = new NexusLifeDB(activeDbName);

/**
 * 全局动态数据库代理：永远指向当前已登录账号或游客沙盒对应的 Dexie 实例。
 * 切换账号时由 App 根节点的 sessionRevision key 触发整树重挂，确保 useLiveQuery 零串扰。
 */
export const db: NexusLifeDB = new Proxy({} as NexusLifeDB, {
  get(_target, prop) {
    const value = Reflect.get(activeDb, prop, activeDb);
    return typeof value === 'function' ? value.bind(activeDb) : value;
  },
  set(_target, prop, value) {
    return Reflect.set(activeDb, prop, value, activeDb);
  },
  has(_target, prop) {
    return prop in activeDb;
  },
});

export function getActiveDbName(): string {
  return activeDbName;
}

/** 切换当前活跃数据库（用于登录 / 切号 / 退回游客模式） */
export async function switchActiveDatabase(nextDbName: string): Promise<void> {
  const target = nextDbName.trim() || GUEST_DB_NAME;
  if (target !== activeDbName) {
    try {
      activeDb.close();
    } catch {
      // 忽略关闭异常
    }
    activeDbName = target;
    activeDb = new NexusLifeDB(target);
  }
  await activeDb.open();
  await ensureInitialized();
}

/** 统计指定隔离库中已有业务记录总数（用于游客转正提示与账号档案展示） */
export async function countDatabaseRecords(targetDbName?: string): Promise<number> {
  const name = targetDbName || activeDbName;
  const isCurrent = name === activeDbName;
  const conn = isCurrent ? activeDb : new NexusLifeDB(name);
  try {
    await conn.open();
    const counts = await Promise.all([
      conn.tasks.count(),
      conn.goals.count(),
      conn.countdowns.count(),
      conn.waterLogs.count(),
      conn.meals.count(),
      conn.workouts.count(),
      conn.transactions.count(),
      conn.notes.count(),
      conn.reviews.count(),
    ]);
    // 自定义课表或体测也计入有效记录，避免老用户仅改了课表却显示 0 条
    const customPlan = await conn.kv.get('custom-fitness-plan');
    const bodyMetrics = await conn.kv.get('body-metrics');
    const extra =
      (customPlan?.value ? 1 : 0) +
      (Array.isArray(bodyMetrics?.value) ? bodyMetrics.value.length : 0);
    return counts.reduce((sum, n) => sum + n, 0) + extra;
  } finally {
    if (!isCurrent) {
      conn.close();
    }
  }
}

/** 将源数据库全部 10 张表无损深拷贝至目标数据库（用于游客一键转正） */
export async function cloneDatabaseData(fromDbName: string, toDbName: string): Promise<number> {
  if (fromDbName === toDbName) return 0;
  const srcIsCurrent = fromDbName === activeDbName;
  const dstIsCurrent = toDbName === activeDbName;
  const src = srcIsCurrent ? activeDb : new NexusLifeDB(fromDbName);
  const dst = dstIsCurrent ? activeDb : new NexusLifeDB(toDbName);

  try {
    await src.open();
    await dst.open();

    const [tasks, goals, countdowns, waterLogs, meals, workouts, transactions, notes, reviews, kv] =
      await Promise.all([
        src.tasks.toArray(),
        src.goals.toArray(),
        src.countdowns.toArray(),
        src.waterLogs.toArray(),
        src.meals.toArray(),
        src.workouts.toArray(),
        src.transactions.toArray(),
        src.notes.toArray(),
        src.reviews.toArray(),
        src.kv.toArray(),
      ]);

    await dst.transaction(
      'rw',
      [
        dst.tasks,
        dst.goals,
        dst.countdowns,
        dst.waterLogs,
        dst.meals,
        dst.workouts,
        dst.transactions,
        dst.notes,
        dst.reviews,
        dst.kv,
      ],
      async () => {
        if (tasks.length) await dst.tasks.bulkPut(tasks);
        if (goals.length) await dst.goals.bulkPut(goals);
        if (countdowns.length) await dst.countdowns.bulkPut(countdowns);
        if (waterLogs.length) await dst.waterLogs.bulkPut(waterLogs);
        if (meals.length) await dst.meals.bulkPut(meals);
        if (workouts.length) await dst.workouts.bulkPut(workouts);
        if (transactions.length) await dst.transactions.bulkPut(transactions);
        if (notes.length) await dst.notes.bulkPut(notes);
        if (reviews.length) await dst.reviews.bulkPut(reviews);
        if (kv.length) await dst.kv.bulkPut(kv);
      },
    );

    return (
      tasks.length +
      goals.length +
      countdowns.length +
      waterLogs.length +
      meals.length +
      workouts.length +
      transactions.length +
      notes.length +
      reviews.length
    );
  } finally {
    if (!srcIsCurrent) src.close();
    if (!dstIsCurrent) dst.close();
  }
}

/** 清空指定数据库全部业务表与 KV 并重建初始配置 */
export async function resetDatabaseByName(targetDbName: string): Promise<void> {
  const isCurrent = targetDbName === activeDbName;
  const conn = isCurrent ? activeDb : new NexusLifeDB(targetDbName);
  try {
    await conn.open();
    await Promise.all([
      conn.tasks.clear(),
      conn.goals.clear(),
      conn.countdowns.clear(),
      conn.waterLogs.clear(),
      conn.meals.clear(),
      conn.workouts.clear(),
      conn.transactions.clear(),
      conn.notes.clear(),
      conn.reviews.clear(),
      conn.kv.clear(),
    ]);
    await conn.kv.put({ key: 'targets', value: DEFAULT_TARGETS });
    await conn.kv.put({ key: 'aiConfig', value: DEFAULT_AI_CONFIG });
    await conn.kv.put({ key: 'inited', value: true });
  } finally {
    if (!isCurrent) conn.close();
  }
}

/** 物理删除已注销账号的专属数据库 */
export async function deleteDatabaseByName(targetDbName: string): Promise<void> {
  if (targetDbName === GUEST_DB_NAME) {
    await resetDatabaseByName(GUEST_DB_NAME);
    return;
  }
  if (targetDbName === activeDbName) {
    try {
      activeDb.close();
    } catch {
      // 忽略
    }
    activeDbName = GUEST_DB_NAME;
    activeDb = new NexusLifeDB(GUEST_DB_NAME);
  }
  await Dexie.delete(targetDbName);
}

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

/** 每周健身训练总目标与核心执行原则 */
export const FITNESS_GOAL_TEXT =
  '减脂保肌 · 增加肌肉量 · 重点强化上胸 · 练出清晰腹肌';

export const FITNESS_CORE_PRINCIPLE =
  '长期稳定执行，循序渐进提高训练表现，兼顾肌肉增长、体脂控制和身体恢复。';

export const TRAINING_PRINCIPLES: string[] = [
  '每次训练约 50–70 分钟。',
  '复合动作保留 1–3 次余力（RIR），不要每组力竭。',
  '孤立动作保留 1–2 次余力（RIR）。',
  '复合动作组间休息 90–120 秒，孤立动作休息 60–90 秒。',
  '渐进式负荷：先增加次数，再逐步增加重量。',
  '每次记录动作、重量、次数和剩余次数（RIR）。',
  '周一优先强化上胸，周三重点发展肩部中束和后束。',
  '腿部训练不安排专门的小腿增肌动作。',
];

export type ExerciseKind = 'compound' | 'isolation' | 'core' | 'recovery';

export interface FitnessExercise {
  title: string;
  sets: number;
  prescription: string;
  kind: ExerciseKind;
  restSec: number;
  rirTip: string;
  estMin: number;
  bodyPart: BodyPart;
}

export interface FitnessDayPlan {
  /** 1=周一 ... 7=周日 */
  dayIndex: number;
  shortLabel: string;
  shortTag: string;
  title: string;
  subtitle: string;
  mode: 'train' | 'active_rest' | 'full_rest';
  estDuration: string;
  tip?: string;
  exercises: FitnessExercise[];
}

/** 定制周一至周日 7 天健身分化训练计划（无外链，纯本机 RIR 与负荷打卡） */
export const WEEKLY_FITNESS_PLAN: FitnessDayPlan[] = [
  {
    dayIndex: 1,
    shortLabel: '周一',
    shortTag: '胸',
    title: '胸部训练（上胸重点）',
    subtitle: '优先强化上胸，兼顾整体胸肌厚度与夹胸收缩',
    mode: 'train',
    estDuration: '50–70 分钟',
    tip: '上胸动作排在最前体能充沛时完成，卧推保留 1–3 次余力。',
    exercises: [
      {
        title: '上斜杠铃卧推',
        sets: 3,
        prescription: '3组 × 6–10次',
        kind: 'compound',
        restSec: 120,
        rirTip: 'RIR 1–3',
        estMin: 16,
        bodyPart: 'upper',
      },
      {
        title: '上斜哑铃卧推',
        sets: 3,
        prescription: '3组 × 8–12次',
        kind: 'compound',
        restSec: 90,
        rirTip: 'RIR 1–3',
        estMin: 14,
        bodyPart: 'upper',
      },
      {
        title: '平板杠铃卧推',
        sets: 3,
        prescription: '3组 × 8–10次',
        kind: 'compound',
        restSec: 120,
        rirTip: 'RIR 1–3',
        estMin: 16,
        bodyPart: 'upper',
      },
      {
        title: '绳索夹胸',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'isolation',
        restSec: 75,
        rirTip: 'RIR 1–2',
        estMin: 12,
        bodyPart: 'upper',
      },
    ],
  },
  {
    dayIndex: 2,
    shortLabel: '周二',
    shortTag: '背+二头',
    title: '背部＋二头',
    subtitle: '背部宽度与厚度均衡推进，收尾强化后束与肱二头',
    mode: 'train',
    estDuration: '55–70 分钟',
    exercises: [
      {
        title: '高位下拉',
        sets: 3,
        prescription: '3组 × 8–12次',
        kind: 'compound',
        restSec: 90,
        rirTip: 'RIR 1–3',
        estMin: 14,
        bodyPart: 'upper',
      },
      {
        title: '坐姿划船',
        sets: 3,
        prescription: '3组 × 10–12次',
        kind: 'compound',
        restSec: 90,
        rirTip: 'RIR 1–3',
        estMin: 14,
        bodyPart: 'upper',
      },
      {
        title: '器械划船',
        sets: 2,
        prescription: '2组 × 10–12次',
        kind: 'compound',
        restSec: 90,
        rirTip: 'RIR 1–3',
        estMin: 10,
        bodyPart: 'upper',
      },
      {
        title: '绳索面拉',
        sets: 2,
        prescription: '2组 × 12–15次',
        kind: 'isolation',
        restSec: 60,
        rirTip: 'RIR 1–2',
        estMin: 9,
        bodyPart: 'upper',
      },
      {
        title: 'EZ杠弯举',
        sets: 3,
        prescription: '3组 × 10–12次',
        kind: 'isolation',
        restSec: 75,
        rirTip: 'RIR 1–2',
        estMin: 12,
        bodyPart: 'upper',
      },
    ],
  },
  {
    dayIndex: 3,
    shortLabel: '周三',
    shortTag: '肩+三头',
    title: '肩部＋三头',
    subtitle: '重点发展肩部中束和后束，搭配三头肌长头与外侧头',
    mode: 'train',
    estDuration: '50–65 分钟',
    tip: '中束侧平举与后束反向飞鸟控制节奏，避免借力耸肩。',
    exercises: [
      {
        title: '坐姿哑铃肩推',
        sets: 3,
        prescription: '3组 × 8–10次',
        kind: 'compound',
        restSec: 105,
        rirTip: 'RIR 1–3',
        estMin: 15,
        bodyPart: 'upper',
      },
      {
        title: '哑铃侧平举',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'isolation',
        restSec: 60,
        rirTip: 'RIR 1–2',
        estMin: 11,
        bodyPart: 'upper',
      },
      {
        title: '反向飞鸟',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'isolation',
        restSec: 60,
        rirTip: 'RIR 1–2',
        estMin: 11,
        bodyPart: 'upper',
      },
      {
        title: '绳索三头下压',
        sets: 3,
        prescription: '3组 × 10–12次',
        kind: 'isolation',
        restSec: 75,
        rirTip: 'RIR 1–2',
        estMin: 11,
        bodyPart: 'upper',
      },
      {
        title: '过顶绳索臂屈伸',
        sets: 2,
        prescription: '2组 × 12次',
        kind: 'isolation',
        restSec: 60,
        rirTip: 'RIR 1–2',
        estMin: 9,
        bodyPart: 'upper',
      },
    ],
  },
  {
    dayIndex: 4,
    shortLabel: '周四',
    shortTag: '休',
    title: '主动休息与恢复',
    subtitle: '轻松散步、适当拉伸，保证睡眠和恢复',
    mode: 'active_rest',
    estDuration: '20–30 分钟轻恢复',
    tip: '肌肉在休息和深睡中生长，今天不进行高强度阻力训练。',
    exercises: [
      {
        title: '轻松散步恢复',
        sets: 1,
        prescription: '20–30 分钟轻松步速',
        kind: 'recovery',
        restSec: 60,
        rirTip: '低心率放松',
        estMin: 25,
        bodyPart: 'stretch',
      },
      {
        title: '全身适当拉伸放松',
        sets: 1,
        prescription: '10–15 分钟胸背肩髋拉伸',
        kind: 'recovery',
        restSec: 60,
        rirTip: '舒展无痛',
        estMin: 15,
        bodyPart: 'stretch',
      },
      {
        title: '保证充足睡眠恢复',
        sets: 1,
        prescription: '7.5–8.5 小时高质量睡眠',
        kind: 'recovery',
        restSec: 60,
        rirTip: '早睡修复',
        estMin: 10,
        bodyPart: 'stretch',
      },
    ],
  },
  {
    dayIndex: 5,
    shortLabel: '周五',
    shortTag: '腿',
    title: '腿部训练',
    subtitle: '聚焦股四头、腘绳肌与臀大肌（不安排专门小腿增肌）',
    mode: 'train',
    estDuration: '50–65 分钟',
    tip: '腿部不安排专门小腿增肌动作，复合下肢动作注意核心收紧与呼吸。',
    exercises: [
      {
        title: '高脚杯深蹲',
        sets: 3,
        prescription: '3组 × 10–12次',
        kind: 'compound',
        restSec: 120,
        rirTip: 'RIR 1–3',
        estMin: 16,
        bodyPart: 'lower',
      },
      {
        title: '哑铃罗马尼亚硬拉',
        sets: 3,
        prescription: '3组 × 10–12次',
        kind: 'compound',
        restSec: 120,
        rirTip: 'RIR 1–3',
        estMin: 16,
        bodyPart: 'lower',
      },
      {
        title: '腿弯举',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'isolation',
        restSec: 75,
        rirTip: 'RIR 1–2',
        estMin: 12,
        bodyPart: 'lower',
      },
      {
        title: '臀桥',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'compound',
        restSec: 90,
        rirTip: 'RIR 1–2',
        estMin: 12,
        bodyPart: 'lower',
      },
    ],
  },
  {
    dayIndex: 6,
    shortLabel: '周六',
    shortTag: '核心',
    title: '核心训练（腹肌重点）',
    subtitle: '负重卷腹 + 下腹控制 + 抗伸展与侧链稳定，雕琢清晰腹肌',
    mode: 'train',
    estDuration: '40–55 分钟',
    tip: '卷腹动作注重脊柱逐节卷曲与呼气收缩，避免髋屈肌过度代偿。',
    exercises: [
      {
        title: '绳索卷腹',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'core',
        restSec: 75,
        rirTip: 'RIR 1–2',
        estMin: 12,
        bodyPart: 'core',
      },
      {
        title: '反向卷腹',
        sets: 3,
        prescription: '3组 × 12–15次',
        kind: 'core',
        restSec: 60,
        rirTip: 'RIR 1–2',
        estMin: 10,
        bodyPart: 'core',
      },
      {
        title: '悬垂举膝',
        sets: 3,
        prescription: '3组 × 10–12次',
        kind: 'core',
        restSec: 75,
        rirTip: 'RIR 1–2',
        estMin: 11,
        bodyPart: 'core',
      },
      {
        title: '平板支撑',
        sets: 3,
        prescription: '3组 × 30–60秒',
        kind: 'core',
        restSec: 60,
        rirTip: '保持骨盆中立',
        estMin: 10,
        bodyPart: 'core',
      },
      {
        title: '侧平板支撑',
        sets: 2,
        prescription: '2组 × 每侧30–45秒',
        kind: 'core',
        restSec: 60,
        rirTip: '双侧均衡稳定',
        estMin: 8,
        bodyPart: 'core',
      },
    ],
  },
  {
    dayIndex: 7,
    shortLabel: '周日',
    shortTag: '复盘休',
    title: '完全休息与周复盘',
    subtitle: '记录体重、腰围和训练表现，复盘本周训练情况',
    mode: 'full_rest',
    estDuration: '完全恢复',
    tip: '固定清晨空腹记录体重与腰围，结合本周重量/次数增长微调下周负荷。',
    exercises: [],
  },
];

/** 常见同肌群替代动作快选库（编辑/替换动作时一键切换，也支持任意自定义输入） */
export const EXERCISE_ALTERNATIVES: Record<number, string[]> = {
  1: ['史密斯上斜卧推', '上斜哑铃飞鸟', '蝴蝶机夹胸', '双杠臂屈伸', '俯卧撑（负重）', '器械推胸'],
  2: ['引体向上', '辅助引体向上', '单臂哑铃划船', '杠铃俯身划船', '直臂下压', '哑铃交替弯举', '锤式弯举'],
  3: ['史密斯肩推', '绳索侧平举', '蝴蝶机反向飞鸟', '哑铃前平举', '窄距卧推', '哑铃颈后臂屈伸'],
  4: ['慢跑 20 分钟', '泡沫轴筋膜放松', '瑜伽拉伸 15 分钟', '户外快走 30 分钟'],
  5: ['杠铃深蹲', '哈克深蹲', '腿举（倒蹬）', '保加利亚分腿蹲', '坐姿腿屈伸', '硬拉'],
  6: ['健腹轮', '卷腹机', '俄罗斯转体', '仰卧举腿', '死虫式核心控制', '登山跑'],
  7: ['轻松散步 20 分钟', '全身柔韧拉伸', '泡沫轴放松'],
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

export interface DatabaseSnapshotData {
  tasks: TaskItem[];
  goals: GoalItem[];
  countdowns: CountdownItem[];
  waterLogs: WaterLogItem[];
  meals: MealLogItem[];
  workouts: WorkoutLogItem[];
  transactions: TransactionItem[];
  notes: NoteItem[];
  reviews: DailyReviewItem[];
  kv: KvItem[];
}

/** 读取当前激活账号隔离库的完整 10 表结构化快照 */
export async function exportDatabaseSnapshotData(): Promise<DatabaseSnapshotData> {
  const [
    tasks,
    goals,
    countdowns,
    waterLogs,
    meals,
    workouts,
    transactions,
    notes,
    reviews,
    kv,
  ] = await Promise.all([
    db.tasks.toArray(),
    db.goals.toArray(),
    db.countdowns.toArray(),
    db.waterLogs.toArray(),
    db.meals.toArray(),
    db.workouts.toArray(),
    db.transactions.toArray(),
    db.notes.toArray(),
    db.reviews.toArray(),
    db.kv.toArray(),
  ]);
  return { tasks, goals, countdowns, waterLogs, meals, workouts, transactions, notes, reviews, kv };
}

/** 将结构化快照整体写入当前激活账号库（overwrite=true 时先清空再写入，false 时 bulkPut 覆盖同主键） */
export async function applyDatabaseSnapshotData(
  d: Partial<DatabaseSnapshotData>,
  overwrite = false,
): Promise<number> {
  let total = 0;
  suppressDeleteTombstone = true;
  try {
    await db.transaction(
      'rw',
      [db.tasks, db.goals, db.countdowns, db.waterLogs, db.meals, db.workouts, db.transactions, db.notes, db.reviews, db.kv],
      async () => {
        if (overwrite) {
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
        if (Array.isArray(d.tasks)) {
          await db.tasks.bulkPut(d.tasks);
          total += d.tasks.length;
        }
        if (Array.isArray(d.goals)) {
          await db.goals.bulkPut(d.goals);
          total += d.goals.length;
        }
        if (Array.isArray(d.countdowns)) {
          await db.countdowns.bulkPut(d.countdowns);
          total += d.countdowns.length;
        }
        if (Array.isArray(d.waterLogs)) {
          await db.waterLogs.bulkPut(d.waterLogs);
          total += d.waterLogs.length;
        }
        if (Array.isArray(d.meals)) {
          await db.meals.bulkPut(d.meals);
          total += d.meals.length;
        }
        if (Array.isArray(d.workouts)) {
          await db.workouts.bulkPut(d.workouts);
          total += d.workouts.length;
        }
        if (Array.isArray(d.transactions)) {
          await db.transactions.bulkPut(d.transactions);
          total += d.transactions.length;
        }
        if (Array.isArray(d.notes)) {
          await db.notes.bulkPut(d.notes);
          total += d.notes.length;
        }
        if (Array.isArray(d.reviews)) {
          await db.reviews.bulkPut(d.reviews);
          total += d.reviews.length;
        }
        if (Array.isArray(d.kv)) {
          await db.kv.bulkPut(d.kv);
        }
      },
    );
  } finally {
    suppressDeleteTombstone = false;
  }
  return total;
}

/** 导出完整本机 JSON 备份 */
export async function exportFullBackupJson(): Promise<string> {
  const payload = {
    app: 'NEXUS-Life-OS',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: await exportDatabaseSnapshotData(),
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
