/** 主题偏好设置：暖纸手账 / 奶油抹茶 / 深焙暗夜 / 跟随系统 */
export type ThemePreference = 'paper' | 'matcha' | 'dark' | 'system';
export type ResolvedTheme = 'paper' | 'matcha' | 'dark';
export type LightSkin = 'paper' | 'matcha';

export type TaskPriority = 'high' | 'mid' | 'low';

export interface TaskItem {
  id: string;
  /** YYYY-MM-DD 本地日期 */
  date: string;
  title: string;
  done: boolean;
  priority: TaskPriority;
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
  bilibiliKeyword?: string;
  done: boolean;
  createdAt: string;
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

export interface KvItem {
  key: string;
  value: unknown;
}
