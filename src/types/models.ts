/** 主题偏好设置：暖纸手账 / 奶油抹茶 / 深焙暗夜 / 跟随系统 */
export type ThemePreference = 'paper' | 'matcha' | 'dark' | 'system';
export type ResolvedTheme = 'paper' | 'matcha' | 'dark';
export type LightSkin = 'paper' | 'matcha';

export type TaskPriority = 'high' | 'mid' | 'low';

/** 任务智能归类（6 色包豪斯标签体系） */
export type TaskCategory = 'core' | 'growth' | 'fitness' | 'diet' | 'life' | 'review';

export interface TaskItem {
  id: string;
  /** YYYY-MM-DD 本地日期 */
  date: string;
  title: string;
  done: boolean;
  priority: TaskPriority;
  /** 可选自动/手动归类标签 */
  category?: TaskCategory;
  timeSlot?: string;
  goalId?: string;
  order: number;
  createdAt: string;
}

export interface GoalMilestone {
  id: string;
  title: string;
  done: boolean;
}

export interface GoalItem {
  id: string;
  title: string;
  category: 'work' | 'study' | 'health' | 'life';
  deadline?: string;
  status: 'active' | 'done';
  milestones: GoalMilestone[];
  createdAt: string;
}

export interface CountdownItem {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  targetDate: string;
  emoji: string;
  createdAt: string;
}

export interface WaterLogItem {
  id: string;
  date: string;
  amount: number;
  time: string;
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealLogItem {
  id: string;
  date: string;
  mealType: MealType;
  name: string;
  calories: number;
  note?: string;
  time: string;
}

export type BodyPart = 'fullbody' | 'core' | 'upper' | 'lower' | 'stretch';

export interface WorkoutLogItem {
  id: string;
  date: string;
  bodyPart: BodyPart;
  title: string;
  durationMin: number;
  /** 本次记录重量（如 60kg / 20kg×2） */
  weightKg?: string;
  /** 实做次数或时长（如 10,9,8 / 45s） */
  repsText?: string;
  /** 剩余次数 RIR（如 2 / 1-2） */
  rir?: string;
  /** 已完成组数 */
  setsDone?: number;
  /** 动作备注 */
  note?: string;
  done: boolean;
  createdAt: string;
}

/** 周日或日常体测记录（体重 / 腰围 / 本周训练表现） */
export interface BodyMetricRecord {
  date: string;
  weightKg?: string;
  waistCm?: string;
  note?: string;
  updatedAt: string;
}

export type TxType = 'expense' | 'income';

export interface TransactionItem {
  id: string;
  date: string;
  type: TxType;
  category: string;
  amount: number;
  note: string;
  time: string;
}

export type NoteType = 'idea' | 'study' | 'memo' | 'mood';

export interface NoteItem {
  id: string;
  type: NoteType;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DailyReviewItem {
  /** 同 date (YYYY-MM-DD)，一天一条唯一复盘 */
  id: string;
  date: string;
  mood: number; // 1-5
  energy: number; // 1-5
  sleepHours: number;
  /** 15 秒极速复盘状态标签（如「🏋️ 泵感拉满」「💧 饮水达标」等） */
  quickTags?: string[];
  wins: string;
  blockers: string;
  improvement: string;
  tomorrowFocus: string;
  aiInsight?: string;
  updatedAt: string;
}

export interface AiConfig {
  provider: 'deepseek' | 'kimi' | 'qwen' | 'glm' | 'openai' | 'custom';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface UserTargets {
  waterGoalMl: number;
  calorieGoalKcal: number;
  monthlyBudget: number;
  nickname: string;
}

export type DayMarkColor = 'red' | 'yellow' | 'blue' | 'green' | 'black';

export interface DayMarkInfo {
  color: DayMarkColor;
  /** 可选短标签（如「上胸破PR」「纪念日」「面试日」） */
  label?: string;
  updatedAt: string;
}

export type DayMarksMap = Record<string, DayMarkInfo>;

export interface KvItem {
  key: string;
  value: unknown;
}
