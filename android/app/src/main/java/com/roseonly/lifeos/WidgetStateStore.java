package com.roseonly.lifeos;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * 桌面小组件共享状态存储与双尺寸动态渲染引擎：
 * - 统一管理今日任务、下一条时段任务、饮水进度、连续连击天数与复盘状态；
 * - 内置 10 帧 8.7FPS 无缝循环全幅双层流动波浪水池渲染器（前浪顺流 + 后浪反相 + 液面呼吸 + 4 颗气泡摇摆上升 + 浪脊流珠）；
 * - 采用 RGB_565 轻量画布与主卡片纯白底无缝融合圆角，10 帧总量 < 440KB 严守 Binder 安全红线；
 * - 内置跨天自动清零防护与桌面免开 App「+250ml 喝水」待同步队列，回 App 零丢失入账。
 */
public class WidgetStateStore {

    public static final String ACTION_ADD_WATER = "com.roseonly.lifeos.action.WIDGET_ADD_WATER";

    private static final String PREFS_NAME = "roseonly_widget_state";
    private static final String KEY_DATE = "date_key";
    private static final String KEY_WATER_ML = "water_ml";
    private static final String KEY_WATER_GOAL = "water_goal_ml";
    private static final String KEY_TASKS_DONE = "tasks_done";
    private static final String KEY_TASKS_TOTAL = "tasks_total";
    private static final String KEY_NEXT_TIME = "next_task_time";
    private static final String KEY_NEXT_TITLE = "next_task_title";
    private static final String KEY_TASKS_JSON = "today_tasks_json";
    private static final String KEY_STREAK_DAYS = "streak_days";
    private static final String KEY_REVIEW_DONE = "review_done";
    private static final String KEY_ACCOUNT_DB = "account_db_name";
    private static final String KEY_PENDING_WATER = "pending_water_logs";
    private static final String KEY_WAVE_PHASE_STEP = "wave_phase_step";
    private static final String KEY_LAST_DRINK_TS = "last_drink_ts";

    /** 10 帧无缝闭环流动波浪帧 ID */
    private static final int WAVE_FRAME_COUNT = 10;
    private static final int[] W4_WAVE_FRAME_IDS = new int[]{
            R.id.w4_wave_f0, R.id.w4_wave_f1, R.id.w4_wave_f2, R.id.w4_wave_f3, R.id.w4_wave_f4,
            R.id.w4_wave_f5, R.id.w4_wave_f6, R.id.w4_wave_f7, R.id.w4_wave_f8, R.id.w4_wave_f9
    };
    private static final int[] W2_WAVE_FRAME_IDS = new int[]{
            R.id.w2_wave_f0, R.id.w2_wave_f1, R.id.w2_wave_f2, R.id.w2_wave_f3, R.id.w2_wave_f4,
            R.id.w2_wave_f5, R.id.w2_wave_f6, R.id.w2_wave_f7, R.id.w2_wave_f8, R.id.w2_wave_f9
    };

    private static final Object LOCK = new Object();

    public static String todayDateKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.getDefault()).format(new Date());
    }

    public static String todayShortDisplay() {
        Calendar c = Calendar.getInstance();
        int m = c.get(Calendar.MONTH) + 1;
        int d = c.get(Calendar.DAY_OF_MONTH);
        String[] wk = {"周日", "周一", "周二", "周三", "周四", "周五", "周六"};
        String w = wk[Math.max(0, Math.min(6, c.get(Calendar.DAY_OF_WEEK) - 1))];
        return String.format(Locale.getDefault(), "%02d/%02d %s", m, d, w);
    }

    /** 跨天防护：如果本地日期已翻转，自动归零昨日饮水/任务/复盘缓存 */
    private static void ensureSameDay(SharedPreferences prefs) {
        String today = todayDateKey();
        String savedDate = prefs.getString(KEY_DATE, "");
        if (!today.equals(savedDate)) {
            prefs.edit()
                    .putString(KEY_DATE, today)
                    .putInt(KEY_WATER_ML, 0)
                    .putInt(KEY_TASKS_DONE, 0)
                    .putInt(KEY_TASKS_TOTAL, 0)
                    .putString(KEY_NEXT_TIME, "今日")
                    .putString(KEY_NEXT_TITLE, "点此安排今日重点任务")
                    .putString(KEY_TASKS_JSON, "[]")
                    .putBoolean(KEY_REVIEW_DONE, false)
                    .apply();
        }
    }

    /** 读取当日任务精简 JSON 供 4×2 桌面小组件可滚动 ListView 渲染 */
    public static String getTodayTasksJson(Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            ensureSameDay(prefs);
            String raw = prefs.getString(KEY_TASKS_JSON, "[]");
            return (raw == null || raw.trim().isEmpty()) ? "[]" : raw;
        }
    }

    /** 接收前端 App 实时推送的完整快照并立即刷新桌面所有 4×2 / 2×2 小组件 */
    public static void saveSnapshotFromApp(
            Context context,
            String dateKey,
            int waterMl,
            int waterGoalMl,
            int tasksDone,
            int tasksTotal,
            String nextTaskTime,
            String nextTaskTitle,
            String tasksJson,
            int streakDays,
            boolean reviewDone,
            String accountDbName
    ) {
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String cleanDate = (dateKey == null || dateKey.trim().isEmpty()) ? todayDateKey() : dateKey.trim();
            int safeGoal = Math.max(500, waterGoalMl);
            String safeTime = (nextTaskTime == null || nextTaskTime.trim().isEmpty()) ? "今日" : nextTaskTime.trim();
            String safeTitle = (nextTaskTitle == null || nextTaskTitle.trim().isEmpty())
                    ? (tasksTotal > 0 && tasksDone >= tasksTotal ? "✓ 今日任务已全部完成" : "点此安排今日重点任务")
                    : nextTaskTitle.trim();
            String safeTasksJson = (tasksJson == null || tasksJson.trim().isEmpty()) ? "[]" : tasksJson.trim();
            int prevWater = prefs.getInt(KEY_WATER_ML, 0);
            int phaseStep = prefs.getInt(KEY_WAVE_PHASE_STEP, 0);
            if (waterMl != prevWater) {
                phaseStep = (phaseStep + 1) % 24;
            }

            SharedPreferences.Editor editor = prefs.edit()
                    .putString(KEY_DATE, cleanDate)
                    .putInt(KEY_WATER_ML, Math.max(0, waterMl))
                    .putInt(KEY_WATER_GOAL, safeGoal)
                    .putInt(KEY_TASKS_DONE, Math.max(0, tasksDone))
                    .putInt(KEY_TASKS_TOTAL, Math.max(0, tasksTotal))
                    .putString(KEY_NEXT_TIME, safeTime)
                    .putString(KEY_NEXT_TITLE, safeTitle)
                    .putString(KEY_TASKS_JSON, safeTasksJson)
                    .putInt(KEY_STREAK_DAYS, Math.max(0, streakDays))
                    .putBoolean(KEY_REVIEW_DONE, reviewDone)
                    .putString(KEY_ACCOUNT_DB, accountDbName == null ? "nexus-life-os" : accountDbName)
                    .putInt(KEY_WAVE_PHASE_STEP, phaseStep);
            if (waterMl > prevWater) {
                editor.putLong(KEY_LAST_DRINK_TS, System.currentTimeMillis());
            }
            editor.apply();
        }
        updateAllWidgets(context);
    }

    /** 桌面免开 App 直接点击「+250ml 喝水」：本地加量 + 激荡浪涌 + 入队 + 微震 + 秒刷双小组件 */
    public static int addWaterFromWidget(Context context, int deltaMl) {
        int nextMl;
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            ensureSameDay(prefs);
            int curr = prefs.getInt(KEY_WATER_ML, 0);
            nextMl = curr + Math.max(50, deltaMl);
            int nextPhase = (prefs.getInt(KEY_WAVE_PHASE_STEP, 0) + 1) % 24;
            String today = todayDateKey();
            String hhmm = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date());
            String dbName = prefs.getString(KEY_ACCOUNT_DB, "nexus-life-os");

            try {
                String raw = prefs.getString(KEY_PENDING_WATER, "[]");
                JSONArray arr = new JSONArray(raw);
                JSONObject item = new JSONObject();
                item.put("date", today);
                item.put("amount", deltaMl);
                item.put("time", hhmm);
                item.put("dbName", dbName);
                arr.put(item);
                prefs.edit()
                        .putInt(KEY_WATER_ML, nextMl)
                        .putInt(KEY_WAVE_PHASE_STEP, nextPhase)
                        .putLong(KEY_LAST_DRINK_TS, System.currentTimeMillis())
                        .putString(KEY_PENDING_WATER, arr.toString())
                        .apply();
            } catch (Throwable ignored) {
                prefs.edit()
                        .putInt(KEY_WATER_ML, nextMl)
                        .putInt(KEY_WAVE_PHASE_STEP, nextPhase)
                        .putLong(KEY_LAST_DRINK_TS, System.currentTimeMillis())
                        .apply();
            }
        }
        vibrateTap(context);
        updateAllWidgets(context);
        return nextMl;
    }

    /** 前端回到前台时原子取出并清空桌面喝水队列 */
    public static String drainPendingWaterLogsJson(Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING_WATER, "[]");
            prefs.edit().putString(KEY_PENDING_WATER, "[]").apply();
            return (raw == null || raw.trim().isEmpty()) ? "[]" : raw;
        }
    }

    /** 刷新桌面上全部 4×2 与 2×2 Roseonly💐 小组件实例 */
    public static void updateAllWidgets(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        if (mgr == null) return;

        int[] ids4x2 = mgr.getAppWidgetIds(new ComponentName(context, RoseonlyWidget4x2Provider.class));
        if (ids4x2 != null && ids4x2.length > 0) {
            for (int id : ids4x2) {
                RemoteViews rv4 = build4x2Views(context, id);
                mgr.updateAppWidget(id, rv4);
            }
            // 通知桌面小组件可滚动任务 ListView 立即刷新最新条目
            mgr.notifyAppWidgetViewDataChanged(ids4x2, R.id.w4_task_list);
        }

        int[] ids2x2 = mgr.getAppWidgetIds(new ComponentName(context, RoseonlyWidget2x2Provider.class));
        if (ids2x2 != null && ids2x2.length > 0) {
            RemoteViews rv2 = build2x2Views(context);
            for (int id : ids2x2) {
                mgr.updateAppWidget(id, rv2);
            }
        }
    }

    public static RemoteViews build4x2Views(Context context, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        synchronized (LOCK) {
            ensureSameDay(prefs);
        }

        int waterMl = prefs.getInt(KEY_WATER_ML, 0);
        int waterGoal = Math.max(500, prefs.getInt(KEY_WATER_GOAL, 1800));
        int waterPct = Math.min(100, Math.round((waterMl * 100f) / waterGoal));
        int tasksDone = prefs.getInt(KEY_TASKS_DONE, 0);
        int tasksTotal = prefs.getInt(KEY_TASKS_TOTAL, 0);
        String nextTime = prefs.getString(KEY_NEXT_TIME, "今日");
        String nextTitle = prefs.getString(KEY_NEXT_TITLE, "点此安排今日重点任务");
        int streakDays = prefs.getInt(KEY_STREAK_DAYS, 0);
        boolean reviewDone = prefs.getBoolean(KEY_REVIEW_DONE, false);
        long lastDrinkTs = prefs.getLong(KEY_LAST_DRINK_TS, 0L);
        boolean surgeMode = (System.currentTimeMillis() - lastDrinkTs) < 6000L;

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_4x2);
        views.setTextViewText(R.id.w4_date_text, todayShortDisplay());
        views.setTextViewText(R.id.w4_streak_badge, "🔥 " + streakDays + "天");
        views.setTextViewText(R.id.w4_task_progress, tasksDone + "/" + tasksTotal);
        views.setTextViewText(R.id.w4_next_time, nextTime);
        views.setTextViewText(R.id.w4_next_title, nextTitle);

        // 绑定原生可上下滚动任务列表服务（每条完整换行不截断，无任务时自动展示 w4_task_empty）
        Intent svcIntent = new Intent(context, RoseonlyTaskWidgetService.class);
        svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        svcIntent.setData(Uri.parse("roseonly://widget/tasks/" + appWidgetId));
        views.setRemoteAdapter(R.id.w4_task_list, svcIntent);
        views.setEmptyView(R.id.w4_task_list, R.id.w4_task_empty);
        views.setPendingIntentTemplate(R.id.w4_task_list, buildListTemplatePendingIntent(context, 30109));

        views.setTextViewText(R.id.w4_water_value, waterMl + " ml");
        views.setTextViewText(R.id.w4_water_pct, waterPct + "%");
        views.setTextViewText(R.id.w4_water_goal, "目标 " + waterGoal + "ml");

        // 10 帧 8.7FPS 无缝循环动态波浪水池（总流量约 430KB，安全丝滑零闪烁）
        for (int i = 0; i < WAVE_FRAME_COUNT; i++) {
            float progress = i / (float) WAVE_FRAME_COUNT;
            Bitmap frame = renderAnimatedWaveFrame(160, 138, waterPct, progress, surgeMode, 8.5f, 2.4f);
            views.setImageViewBitmap(W4_WAVE_FRAME_IDS[i], frame);
        }

        if (reviewDone) {
            views.setTextViewText(R.id.w4_review_btn, "✓ 已复盘");
            views.setInt(R.id.w4_review_btn, "setBackgroundResource", R.drawable.widget_box_green);
            views.setTextColor(R.id.w4_review_btn, 0xFFFFFFFF);
        } else {
            views.setTextViewText(R.id.w4_review_btn, "3分复盘 →");
            views.setInt(R.id.w4_review_btn, "setBackgroundResource", R.drawable.widget_box_black);
            views.setTextColor(R.id.w4_review_btn, 0xFFFFE600);
        }

        views.setOnClickPendingIntent(R.id.w4_header_home, buildRoutePendingIntent(context, "#/", 30101));
        views.setOnClickPendingIntent(R.id.w4_task_empty, buildRoutePendingIntent(context, "#/", 30102));
        views.setOnClickPendingIntent(R.id.w4_task_progress, buildRoutePendingIntent(context, "#/", 30107));
        views.setOnClickPendingIntent(R.id.w4_streak_badge, buildRoutePendingIntent(context, "#/me", 30103));
        views.setOnClickPendingIntent(R.id.w4_review_btn, buildRoutePendingIntent(context, "#/growth?tab=review", 30104));
        views.setOnClickPendingIntent(R.id.w4_water_info, buildRoutePendingIntent(context, "#/discipline?tab=diet", 30105));
        views.setOnClickPendingIntent(R.id.w4_add_water_btn, buildAddWaterPendingIntent(context, 30106));

        return views;
    }

    public static RemoteViews build2x2Views(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        synchronized (LOCK) {
            ensureSameDay(prefs);
        }

        int waterMl = prefs.getInt(KEY_WATER_ML, 0);
        int waterGoal = Math.max(500, prefs.getInt(KEY_WATER_GOAL, 1800));
        int waterPct = Math.min(100, Math.round((waterMl * 100f) / waterGoal));
        int tasksDone = prefs.getInt(KEY_TASKS_DONE, 0);
        int tasksTotal = prefs.getInt(KEY_TASKS_TOTAL, 0);
        int streakDays = prefs.getInt(KEY_STREAK_DAYS, 0);
        boolean reviewDone = prefs.getBoolean(KEY_REVIEW_DONE, false);
        long lastDrinkTs = prefs.getLong(KEY_LAST_DRINK_TS, 0L);
        boolean surgeMode = (System.currentTimeMillis() - lastDrinkTs) < 6000L;

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_2x2);
        views.setTextViewText(R.id.w2_streak_badge, "🔥" + streakDays + "天");
        views.setTextViewText(R.id.w2_task_progress, tasksDone + "/" + tasksTotal);
        views.setTextViewText(R.id.w2_water_value, waterMl + " ml");
        views.setTextViewText(R.id.w2_water_pct, waterPct + "%");

        for (int i = 0; i < WAVE_FRAME_COUNT; i++) {
            float progress = i / (float) WAVE_FRAME_COUNT;
            Bitmap frame = renderAnimatedWaveFrame(164, 74, waterPct, progress, surgeMode, 8.0f, 2.3f);
            views.setImageViewBitmap(W2_WAVE_FRAME_IDS[i], frame);
        }

        if (reviewDone) {
            views.setTextViewText(R.id.w2_review_status, "✓ 已写");
            views.setInt(R.id.w2_review_box, "setBackgroundResource", R.drawable.widget_box_green);
            views.setTextColor(R.id.w2_review_status, 0xFFFFFFFF);
        } else {
            views.setTextViewText(R.id.w2_review_status, "待打卡");
            views.setInt(R.id.w2_review_box, "setBackgroundResource", R.drawable.widget_box_black);
            views.setTextColor(R.id.w2_review_status, 0xFFFFE600);
        }

        views.setOnClickPendingIntent(R.id.w2_header_home, buildRoutePendingIntent(context, "#/me", 30201));
        views.setOnClickPendingIntent(R.id.w2_task_box, buildRoutePendingIntent(context, "#/", 30202));
        views.setOnClickPendingIntent(R.id.w2_review_box, buildRoutePendingIntent(context, "#/growth?tab=review", 30203));
        views.setOnClickPendingIntent(R.id.w2_water_info, buildRoutePendingIntent(context, "#/discipline?tab=diet", 30205));
        views.setOnClickPendingIntent(R.id.w2_add_water_btn, buildAddWaterPendingIntent(context, 30204));

        return views;
    }

    /**
     * 用原生 Canvas 实时绘制单帧动态波浪水池（RGB_565 轻量编码，10 帧严格 2π 周期无缝循环）：
     * 1. 外围铺纯白 #FFFFFF 与 widget_bg_card 完美融合，再圆角裁切绘瑞士米白池底，零尖角零双框；
     * 2. 前浪顺流向右 + 二次自然谐波拍打，后浪反相向左交错涌动，液面微幅呼吸起伏；
     * 3. 沿波面游走的晶亮折光高光丝线与漂浮流珠；
     * 4. 4 颗正圆气泡从水底匀速摇摆上升并在接近液面时自然淡出，循环零跳帧；
     * 5. 刚点击 +250ml 喝水时激活激荡浪涌模式（波幅更澎湃、气泡更明亮）。
     */
    private static Bitmap renderAnimatedWaveFrame(
            int width,
            int height,
            int percent,
            float loopProgress,
            boolean surgeMode,
            float cornerRadiusPx,
            float borderWidthPx
    ) {
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.RGB_565);
        Canvas canvas = new Canvas(bmp);

        // 0. 铺与外层主卡片同色的纯白底，使 RGB_565 保持平滑圆角同时节省 50% 内存
        canvas.drawColor(0xFFFFFFFF);

        float half = borderWidthPx / 2f;
        RectF cardRect = new RectF(half, half, width - half, height - half);
        Path clipPath = new Path();
        clipPath.addRoundRect(cardRect, cornerRadiusPx, cornerRadiusPx, Path.Direction.CW);

        canvas.save();
        canvas.clipPath(clipPath);

        // 1. 瑞士米白池底（与左侧任务卡完全一致）
        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setColor(0xFFF4F4F0);
        canvas.drawRect(0, 0, width, height, bgPaint);

        // 2. 严格 2π 闭环周期相位与微幅呼吸起伏
        double twoPi = Math.PI * 2.0;
        double frontPhase = -twoPi * loopProgress;
        double backPhase = twoPi * loopProgress + 1.15;
        float breathOffset = (float) (Math.sin(twoPi * loopProgress) * height * (surgeMode ? 0.025f : 0.015f));

        float clamped = Math.max(0f, Math.min(100f, percent));
        float baseWaterY = clamped <= 0f
                ? height * 0.85f
                : height * (0.81f - (clamped / 100f) * 0.61f);
        float waterY = baseWaterY + breathOffset;

        float ampScale = surgeMode ? 1.28f : 1.0f;
        float ampFront = Math.max(4.5f, height * 0.072f * ampScale);
        float ampBack = ampFront * 0.72f;
        float freqFront = (float) (twoPi * 1.0 / width);
        float freqBack = (float) (twoPi * 1.0 / width);

        // 3. 后层反相清透浅蓝波浪（向左涌动，营造立体水深视差）
        Path backWave = new Path();
        backWave.moveTo(0, height);
        for (int x = 0; x <= width; x += 2) {
            float y = waterY + 1.5f + (float) Math.sin(x * freqBack + backPhase) * ampBack;
            backWave.lineTo(x, y);
        }
        backWave.lineTo(width, height);
        backWave.close();

        Paint backPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        backPaint.setStyle(Paint.Style.FILL);
        backPaint.setColor(0x361A56FF);
        canvas.drawPath(backWave, backPaint);

        // 4. 前层主波浪水体（含二次自然谐波拍打 + 纵深渐变水体）
        Path frontFill = new Path();
        Path frontStroke = new Path();
        Path highlightStroke = new Path();
        frontFill.moveTo(0, height);
        for (int x = 0; x <= width; x += 2) {
            double mainSin = Math.sin(x * freqFront + frontPhase);
            double harmSin = Math.sin(x * freqFront * 2.0 + frontPhase * 2.0 + 0.7) * 0.16;
            float y = waterY + (float) (mainSin + harmSin) * ampFront;
            frontFill.lineTo(x, y);
            if (x == 0) {
                frontStroke.moveTo(x, y);
                highlightStroke.moveTo(x, y + 2.5f);
            } else {
                frontStroke.lineTo(x, y);
                highlightStroke.moveTo(x, y + 2.5f);
            }
        }
        frontFill.lineTo(width, height);
        frontFill.close();

        Paint frontFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        frontFillPaint.setStyle(Paint.Style.FILL);
        frontFillPaint.setShader(new LinearGradient(
                0f,
                Math.max(0f, waterY - ampFront),
                0f,
                height,
                0x4A1A56FF,
                0x851A56FF,
                Shader.TileMode.CLAMP
        ));
        canvas.drawPath(frontFill, frontFillPaint);

        // 5. 4 颗正圆气泡持续从水底缓缓摇摆上升至波面淡出（100% 闭环无缝循环）
        float waterDepth = height - waterY;
        if (clamped >= 10f && waterDepth > height * 0.18f) {
            Paint bubbleStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
            bubbleStroke.setStyle(Paint.Style.STROKE);
            Paint bubbleFill = new Paint(Paint.ANTI_ALIAS_FLAG);
            bubbleFill.setStyle(Paint.Style.FILL);

            float[] bxBase = new float[]{0.18f, 0.42f, 0.68f, 0.84f};
            float[] bPhaseOff = new float[]{0.05f, 0.35f, 0.62f, 0.84f};
            float[] bSizeFactor = new float[]{1.0f, 0.74f, 0.88f, 0.62f};
            float baseR = Math.max(2.2f, Math.min(width, height) * 0.025f);

            for (int b = 0; b < bxBase.length; b++) {
                float p = (loopProgress + bPhaseOff[b]) % 1.0f;
                float alphaRatio = p < 0.15f ? (p / 0.15f) : (p > 0.82f ? ((1f - p) / 0.18f) : 1f);
                int strokeAlpha = Math.max(0, Math.min(255, Math.round(alphaRatio * (surgeMode ? 225 : 190))));
                int fillAlpha = Math.max(0, Math.min(255, Math.round(alphaRatio * 72)));

                float r = baseR * bSizeFactor[b] * (0.85f + 0.25f * p);
                float sway = (float) Math.sin(twoPi * p + b * 1.4) * Math.max(2.5f, width * 0.022f);
                float cx = width * bxBase[b] + sway;
                float cy = height - 4f - p * Math.max(8f, waterDepth - ampFront - 4f);

                if (cy > waterY + ampFront * 0.4f && cy < height - 2f) {
                    bubbleFill.setColor((fillAlpha << 24) | 0x00FFFFFF);
                    canvas.drawCircle(cx, cy, r, bubbleFill);
                    bubbleStroke.setStrokeWidth(Math.max(1.1f, r * 0.34f));
                    bubbleStroke.setColor((strokeAlpha << 24) | 0x00FFFFFF);
                    canvas.drawCircle(cx, cy, r, bubbleStroke);
                }
            }
        }

        // 6. 液面微白折光高光丝线 + 鲜明电光蓝主波浪峰线 + 沿波峰游走的闪亮光点
        Paint hiPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        hiPaint.setStyle(Paint.Style.STROKE);
        hiPaint.setStrokeWidth(Math.max(1.3f, height * 0.013f));
        hiPaint.setStrokeCap(Paint.Cap.ROUND);
        hiPaint.setColor(0x99FFFFFF);
        canvas.drawPath(highlightStroke, hiPaint);

        Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(Math.max(2.6f, height * 0.024f));
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setColor(0xFF1A56FF);
        canvas.drawPath(frontStroke, strokePaint);

        float glintX = ((loopProgress + 0.25f) % 1.0f) * width;
        double glintSin = Math.sin(glintX * freqFront + frontPhase)
                + Math.sin(glintX * freqFront * 2.0 + frontPhase * 2.0 + 0.7) * 0.16;
        float glintY = waterY + (float) glintSin * ampFront;
        Paint glintPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        glintPaint.setColor(0xD9FFFFFF);
        canvas.drawCircle(glintX, glintY, Math.max(1.9f, height * 0.019f), glintPaint);

        canvas.restore();

        // 7. 最外层包豪斯实黑圆角粗边框（与左侧任务卡 100% 对齐）
        Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        borderPaint.setStyle(Paint.Style.STROKE);
        borderPaint.setStrokeWidth(borderWidthPx);
        borderPaint.setColor(0xFF0A0A0A);
        canvas.drawRoundRect(cardRect, cornerRadiusPx, cornerRadiusPx, borderPaint);

        return bmp;
    }

    /** 构造携带 Hash 路由的 Activity 启动意图（冷启动和后台热拉起皆直达指定页） */
    public static PendingIntent buildRoutePendingIntent(Context context, String route, int requestCode) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setAction(Intent.ACTION_MAIN);
        launch.addCategory(Intent.CATEGORY_LAUNCHER);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra(RestAlarmReceiver.EXTRA_OPEN_ROUTE, route);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, requestCode, launch, flags);
    }

    /** 构造 ListView 子项点击模板意图（显式目标组件 + Android 12+ FLAG_MUTABLE 兼容 fillInIntent） */
    private static PendingIntent buildListTemplatePendingIntent(Context context, int requestCode) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getActivity(context, requestCode, launch, flags);
    }

    private static PendingIntent buildAddWaterPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, RoseonlyWidget4x2Provider.class);
        intent.setAction(ACTION_ADD_WATER);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    private static void vibrateTap(Context context) {
        // 与 App 内喝水保持一致的双击水滴触感波形
        HapticsPlugin.playHaptic(context, "water");
    }
}
