import type { TaskCategory, TaskPriority } from '../types/models';

export interface TaskCategoryMeta {
  id: TaskCategory;
  label: string;
  short: string;
  bg: string;
  ink: string;
  stripe: string;
  desc: string;
}

export const TASK_CATEGORY_ORDER: TaskCategory[] = [
  'core',
  'growth',
  'fitness',
  'diet',
  'life',
  'review',
];

export const TASK_CATEGORY_META: Record<TaskCategory, TaskCategoryMeta> = {
  core: {
    id: 'core',
    label: '核心产出',
    short: '核心',
    bg: '#ff2e2e',
    ink: '#ffffff',
    stripe: '#ff2e2e',
    desc: '关键任务、毕设、工作、创作推进',
  },
  growth: {
    id: 'growth',
    label: '学习成长',
    short: '成长',
    bg: '#1a56ff',
    ink: '#ffffff',
    stripe: '#1a56ff',
    desc: '阅读、口语、朗读、做题、技能练习',
  },
  fitness: {
    id: 'fitness',
    label: '运动体态',
    short: '运动',
    bg: '#00b35c',
    ink: '#ffffff',
    stripe: '#00b35c',
    desc: '健身、体态矫正、有氧、散步拉伸',
  },
  diet: {
    id: 'diet',
    label: '饮食饮水',
    short: '饮食',
    bg: '#0284c7',
    ink: '#ffffff',
    stripe: '#0284c7',
    desc: '喝水、三餐、控糖与补给节律',
  },
  life: {
    id: 'life',
    label: '生活作息',
    short: '生活',
    bg: '#ffe600',
    ink: '#0a0a0a',
    stripe: '#d4b800',
    desc: '护肤、整理收纳、起床与睡前仪式',
  },
  review: {
    id: 'review',
    label: '复盘灵感',
    short: '复盘',
    bg: '#0a0a0a',
    ink: '#ffe600',
    stripe: '#0a0a0a',
    desc: '复盘总结、记灵感与次日校准',
  },
};

export interface ParsedPlanItem {
  tempId: string;
  timeSlot?: string;
  title: string;
  category: TaskCategory;
  priority: TaskPriority;
}

/** 示范 AI 计划文本，供用户一键试玩体验归类效果 */
export const SAMPLE_AI_PLAN_TEXT = `07:00 起床 + 一大杯温水
07:10 早间护肤防晒
07:30 大声朗读 / 对镜练表达 10 分钟
08:45 定下当天 1–2 件关键任务
09:30 阅读最近发展区拓展文章 + 回 3 道题
10:00 深度推进核心任务（毕设或创作，中途休息一次）
12:00 饭前半杯水 + 午饭
13:00 练习口语
13:30 饭后半小时喝水
14:00 整理衣柜（断舍离 + 按品类深浅排）
16:30 中高强度运动 30 分钟
17:00 体态矫正训练 30 分钟
17:30 出门散步透气
21:30 晚间护肤 + 安心阅读 30 分钟
22:30 睡前复盘 + 记灵感
23:00 放下手机、拉窗帘关灯睡觉`;

interface CategoryRule {
  category: TaskCategory;
  keywords: Array<{ re: RegExp; weight: number }>;
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'review',
    keywords: [
      { re: /复盘|总结|反思|回顾|日记|记灵感|写灵感|今日收获|明日计划|周复盘/, weight: 5 },
      { re: /灵感|记录想法|梳理思路|校准/, weight: 3 },
    ],
  },
  {
    category: 'core',
    keywords: [
      { re: /核心任务|关键任务|深度推进|毕设|毕业设计|论文|深度工作|核心工作|项目开发|写代码|创作|上线|交付|汇报|面试|简历|答辩/, weight: 5 },
      { re: /定下当天|确立重点|优先级|推进|产出|方案|PPT|报告|文档|写稿|剪辑/, weight: 3.5 },
    ],
  },
  {
    category: 'fitness',
    keywords: [
      { re: /中高强度运动|运动|体态矫正|体态|健身|力量训练|训练|跑步|慢跑|散步|走路|拉伸|瑜伽|俯卧撑|深蹲|卧推|卷腹|核心训练|有氧|燃脂|HIIT|跳绳|游泳|骑行|打球|拉伸/, weight: 5 },
      { re: /透气|活动身体|热身|放松肌肉/, weight: 2.5 },
    ],
  },
  {
    category: 'diet',
    keywords: [
      { re: /喝水|温水|半杯水|饮水|补水|午饭|早饭|晚饭|早餐|午餐|晚餐|加餐|饭前|饭后|吃饭|用餐|蛋白粉|咖啡|水果|蔬菜|轻食|营养/, weight: 4.8 },
    ],
  },
  {
    category: 'growth',
    keywords: [
      { re: /口语|朗读|练表达|表达|阅读|读书|拓展文章|做题|刷题|回\s*\d+\s*道题|英语|雅思|托福|单词|听力|精听|背诵|复习|预习|课程|听课|网课|笔记|学习|自学|练字|写作/, weight: 4.5 },
    ],
  },
  {
    category: 'life',
    keywords: [
      { re: /护肤|防晒|洗漱|洗澡|吹头发|敷面膜|整理衣柜|衣柜|断舍离|收纳|打扫|扫地|洗衣服|家务|买菜|快递|起床|关灯|睡觉|就寝|拉窗帘|放下手机|午休|午睡|小憩|冥想|泡脚/, weight: 4.4 },
      { re: /早间|晚间|睡前|休息|透气/, weight: 1.4 },
    ],
  },
];

/**
 * 根据任务文本自动打分归类并判定默认优先级：
 * - 离线毫秒级执行，无需联网或配置大模型 API Key
 */
export function classifyTaskText(title: string): {
  category: TaskCategory;
  priority: TaskPriority;
} {
  const text = title.trim();
  const scores: Record<TaskCategory, number> = {
    core: 0,
    growth: 0,
    fitness: 0,
    diet: 0,
    life: 0,
    review: 0,
  };

  for (const rule of CATEGORY_RULES) {
    for (const kw of rule.keywords) {
      if (kw.re.test(text)) {
        scores[rule.category] += kw.weight;
      }
    }
  }

  // 复合仪式特例微调：「晚间护肤 + 阅读」归生活作息；「起床 + 喝水」归饮食饮水
  if (/晚间护肤|睡前护肤/.test(text)) {
    scores.life += 2.2;
  }
  if (/起床/.test(text) && /温水|喝水|饮水/.test(text)) {
    scores.diet += 1.5;
  }

  // 选最高分分类；若全部为 0 默认归为「生活作息」
  let bestCat: TaskCategory = 'life';
  let bestScore = 0;
  for (const cat of TASK_CATEGORY_ORDER) {
    if (scores[cat] > bestScore) {
      bestScore = scores[cat];
      bestCat = cat;
    }
  }

  // 根据分类与关键信号自动推断优先级
  let priority: TaskPriority = 'mid';
  if (bestCat === 'core' || /关键|核心|必做|截止|deadline|重要/i.test(text)) {
    priority = 'high';
  } else if (bestCat === 'growth' || bestCat === 'review') {
    priority = 'mid';
  } else if (bestCat === 'fitness') {
    priority = /散步|透气|拉伸/.test(text) ? 'low' : 'mid';
  } else {
    priority = 'low';
  }

  return { category: bestCat, priority };
}

/** 标准化 24 小时制时间字符串，例如 `7:5` -> `07:05`，`09:30-10:30` -> `09:30-10:30` */
function normalizeTimePart(hStr: string, mStr: string): string | null {
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 清理 Markdown 粗体、项目符号、数字序号与装饰 Emoji 前缀 */
function stripLeadingDecor(line: string): string {
  return line
    .replace(/^[\s>*•·▪▫◦\-–—]+/, '')
    .replace(/^\d{1,2}[.)、]\s*/, '')
    .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]+\s*/u, '')
    .replace(/^\*\*([^*]+)\*\*/, '$1')
    .replace(/^\[[ xX✓✔]?\]\s*/, '')
    .trim();
}

/** 判断某一行是否为纯章节标题/分隔线而非可执行任务 */
function isHeaderOrNoiseLine(line: string): boolean {
  if (!line) return true;
  if (/^[-=_~*#]{3,}$/.test(line)) return true;
  if (/^#{1,6}\s/.test(line) && !/\d{1,2}[:：]\d{2}/.test(line)) return true;
  if (/^[【\[（(]?(?:上午|中午|下午|晚上|早间|午间|晚间|晨间|今日计划|每日计划|日程表|作息表|周[一二三四五六日天]|星期[一二三四五六日天])[】\]）)]?[:：]?$/.test(line)) {
    return true;
  }
  if (/^(?:以下|这是|给你|为你).*(?:计划|日程|安排|时间表)[:：]?$/.test(line)) {
    return true;
  }
  return false;
}

/**
 * 若用户把整段计划粘成了单行（如 `07:00 起床 07:10 护肤 07:30 朗读`），
 * 自动按 `HH:MM` 时间点智能拆分为独立多行。
 */
function splitInlineTimeSegments(raw: string): string[] {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  const result: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 匹配所有可能的独立时间点起始位置（排除区间结束时间如 09:30-10:30 中的 10:30）
    const timeMatches = [...trimmed.matchAll(/(?:^|[\s,，;；|])(\d{1,2}[:：]\d{2})(?!\s*[-~～—–]\s*\d{1,2}[:：]\d{2}\s*$)/g)];
    // 若同一行出现 2 个以上非区间连字符前导的时间点，按时间点切分
    const splitPoints: number[] = [];
    for (const m of timeMatches) {
      const idx = m.index ?? 0;
      const prefix = trimmed.slice(Math.max(0, idx - 2), idx + 1);
      if (/[-~～—–]\s*$/.test(prefix)) continue;
      // 找到时间数字实际开始索引
      const digitStart = trimmed.indexOf(m[1], idx);
      if (digitStart >= 0) splitPoints.push(digitStart);
    }

    if (splitPoints.length >= 2) {
      for (let i = 0; i < splitPoints.length; i++) {
        const start = splitPoints[i];
        const end = i + 1 < splitPoints.length ? splitPoints[i + 1] : trimmed.length;
        const seg = trimmed.slice(start, end).replace(/[\s,，;；|]+$/, '').trim();
        if (seg) result.push(seg);
      }
    } else {
      result.push(trimmed);
    }
  }

  return result;
}

/**
 * 解析外部 AI（DeepSeek / 豆包 / ChatGPT / 微信复制）生成的整段日程文本，
 * 自动提取时间段、清洗符号并打上 6 色包豪斯分类与推荐优先级。
 */
export function parseAiPlanText(raw: string): ParsedPlanItem[] {
  if (!raw || !raw.trim()) return [];
  const segments = splitInlineTimeSegments(raw);
  const items: ParsedPlanItem[] = [];

  for (let i = 0; i < segments.length; i++) {
    const cleaned = stripLeadingDecor(segments[i]);
    if (isHeaderOrNoiseLine(cleaned)) continue;

    let timeSlot: string | undefined;
    let body = cleaned;

    // 1. 匹配时间区间：`09:30-10:30` / `09:30 ~ 10:30` / `【09:30-10:30】`
    const rangeMatch = body.match(
      /^[【\[（(]?\s*(\d{1,2})[:：](\d{2})\s*[-–—~～至到]\s*(\d{1,2})[:：](\d{2})\s*[】\]）)]?[\s:：\-–—|]*(.+)$/,
    );
    if (rangeMatch) {
      const t1 = normalizeTimePart(rangeMatch[1], rangeMatch[2]);
      const t2 = normalizeTimePart(rangeMatch[3], rangeMatch[4]);
      if (t1 && t2) {
        timeSlot = `${t1}-${t2}`;
        body = rangeMatch[5].trim();
      }
    } else {
      // 2. 匹配单个时间点：`07:00 起床` / `【07:00】起床` / `07:00 - 起床`
      const pointMatch = body.match(
        /^[【\[（(]?\s*(\d{1,2})[:：](\d{2})\s*[】\]）)]?[\s:：\-–—|]*(.+)$/,
      );
      if (pointMatch) {
        const t1 = normalizeTimePart(pointMatch[1], pointMatch[2]);
        if (t1) {
          timeSlot = t1;
          body = pointMatch[3].trim();
        }
      } else {
        // 3. 匹配中文口语时间：`上午9点 写论文` / `晚上10点半 复盘`
        const zhTimeMatch = body.match(
          /^(?:早上|清晨|上午|中午|下午|傍晚|晚上|睡前)?\s*(\d{1,2})\s*[点时](半|(\d{1,2})分?)?[\s:：\-–—]+(.+)$/,
        );
        if (zhTimeMatch) {
          let h = Number(zhTimeMatch[1]);
          const m = zhTimeMatch[2] === '半' ? 30 : zhTimeMatch[3] ? Number(zhTimeMatch[3]) : 0;
          if (/下午|傍晚|晚上|睡前/.test(body.slice(0, 4)) && h >= 1 && h <= 11) {
            h += 12;
          }
          const t1 = normalizeTimePart(String(h), String(m));
          if (t1) {
            timeSlot = t1;
            body = zhTimeMatch[4].trim();
          }
        }
      }
    }

    // 清洗正文前后残余粗体符号或末尾标点
    body = body
      .replace(/^\*\*|\*\*$/g, '')
      .replace(/^[:：\-–—\s]+/, '')
      .replace(/[;；]+$/, '')
      .trim();

    if (!body || body.length < 2) continue;

    const { category, priority } = classifyTaskText(body);
    items.push({
      tempId: `imp_${i}_${body.slice(0, 8)}`,
      timeSlot,
      title: body,
      category,
      priority,
    });
  }

  return items;
}

/** 侦测用户是否不小心把一整段多条 AI 计划粘贴进了单行输入框 */
export function looksLikeBulkPlanText(text: string): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  const nonEmptyLines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length >= 2) return true;
  const timeHits = trimmed.match(/\d{1,2}[:：]\d{2}/g);
  return Boolean(timeHits && timeHits.length >= 2);
}

/** 提取起始排序键，确保导入与展示严格按 24 小时时间轴顺序排列 */
export function extractSlotSortKey(slot?: string): string {
  if (!slot) return '99:99';
  const m = slot.match(/(\d{1,2})[:：](\d{2})/);
  if (!m) return '99:99';
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** 获取下一个分类（供点击徽章快速原地循环切换分类） */
export function nextTaskCategory(current?: TaskCategory): TaskCategory {
  if (!current) return TASK_CATEGORY_ORDER[0];
  const idx = TASK_CATEGORY_ORDER.indexOf(current);
  return TASK_CATEGORY_ORDER[(idx + 1) % TASK_CATEGORY_ORDER.length];
}
