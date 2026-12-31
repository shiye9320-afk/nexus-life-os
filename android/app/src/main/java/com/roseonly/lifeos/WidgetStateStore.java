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
 * 桌面小组件共享状态存储与双尺寸渲染引擎：
 * - 统一管理今日任务、下一条时段任务、饮水进度、连续连击天数与复盘状态；
 * - 内置高精度 Canvas 双层正弦波浪水位线渲染器（右侧刻度标尺 + 动态相位起伏）；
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
    private static final String KEY_STREAK_DAYS = "streak_days";
    private static final String KEY_REVIEW_DONE = "review_done";
    private static final String KEY_ACCOUNT_DB = "account_db_name";
    private static final String KEY_PENDING_WATER = "pending_water_logs";
    private static final String KEY_WAVE_PHASE_STEP = "wave_phase_step";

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
                    .putBoolean(KEY_REVIEW_DONE, false)
                    .apply();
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
            int prevWater = prefs.getInt(KEY_WATER_ML, 0);
            int phaseStep = prefs.getInt(KEY_WAVE_PHASE_STEP, 0);
            if (waterMl != prevWater) {
                phaseStep = (phaseStep + 1) % 24;
            }

            prefs.edit()
                    .putString(KEY_DATE, cleanDate)
                    .putInt(KEY_WATER_ML, Math.max(0, waterMl))
                    .putInt(KEY_WATER_GOAL, safeGoal)
                    .putInt(KEY_TASKS_DONE, Math.max(0, tasksDone))
                    .putInt(KEY_TASKS_TOTAL, Math.max(0, tasksTotal))
                    .putString(KEY_NEXT_TIME, safeTime)
                    .putString(KEY_NEXT_TITLE, safeTitle)
                    .putInt(KEY_STREAK_DAYS, Math.max(0, streakDays))
                    .putBoolean(KEY_REVIEW_DONE, reviewDone)
                    .putString(KEY_ACCOUNT_DB, accountDbName == null ? "nexus-life-os" : accountDbName)
                    .putInt(KEY_WAVE_PHASE_STEP, phaseStep)
                    .apply();
        }
        updateAllWidgets(context);
    }

    /** 桌面免开 App 直接点击「+250ml 喝水」：本地加量 + 推进波浪相位 + 入队 + 微震 + 秒刷双小组件 */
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
                        .putString(KEY_PENDING_WATER, arr.toString())
                        .apply();
            } catch (Throwable ignored) {
                prefs.edit()
                        .putInt(KEY_WATER_ML, nextMl)
                        .putInt(KEY_WAVE_PHASE_STEP, nextPhase)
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
            RemoteViews rv4 = build4x2Views(context);
            for (int id : ids4x2) {
                mgr.updateAppWidget(id, rv4);
            }
        }

        int[] ids2x2 = mgr.getAppWidgetIds(new ComponentName(context, RoseonlyWidget2x2Provider.class));
        if (ids2x2 != null && ids2x2.length > 0) {
            RemoteViews rv2 = build2x2Views(context);
            for (int id : ids2x2) {
                mgr.updateAppWidget(id, rv2);
            }
        }
    }

    public static RemoteViews build4x2Views(Context context) {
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
        int phaseStep = prefs.getInt(KEY_WAVE_PHASE_STEP, 0);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_4x2);
        views.setTextViewText(R.id.w4_date_text, todayShortDisplay());
        views.setTextViewText(R.id.w4_streak_badge, "🔥 " + streakDays + "天");
        views.setTextViewText(R.id.w4_task_progress, tasksDone + "/" + tasksTotal);
        views.setTextViewText(R.id.w4_next_time, nextTime);
        views.setTextViewText(R.id.w4_next_title, nextTitle);

        views.setTextViewText(R.id.w4_water_value, waterMl + " ml");
        views.setTextViewText(R.id.w4_water_pct, waterPct + "%");
        views.setTextViewText(R.id.w4_water_goal, "目标 " + waterGoal + "ml");

        // 高清矢量绘制通栏全幅双层电光蓝大波浪水池（圆角与左侧任务卡严丝合缝）
        Bitmap wave4 = renderFullCardWaveBitmap(420, 360, waterPct, phaseStep * 0.92f, 22f, 5.5f);
        views.setImageViewBitmap(R.id.w4_water_wave_img, wave4);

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
        views.setOnClickPendingIntent(R.id.w4_task_card, buildRoutePendingIntent(context, "#/", 30102));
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
        int phaseStep = prefs.getInt(KEY_WAVE_PHASE_STEP, 0);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_2x2);
        views.setTextViewText(R.id.w2_streak_badge, "🔥" + streakDays + "天");
        views.setTextViewText(R.id.w2_task_progress, tasksDone + "/" + tasksTotal);
        views.setTextViewText(R.id.w2_water_value, waterMl + " ml");
        views.setTextViewText(R.id.w2_water_pct, waterPct + "%");

        Bitmap wave2 = renderFullCardWaveBitmap(360, 168, waterPct, phaseStep * 0.92f, 20f, 5.2f);
        views.setImageViewBitmap(R.id.w2_water_wave_img, wave2);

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
     * 用原生 Canvas 实时绘制通栏全幅双层电光蓝大波浪水池（一体式圆角粗黑边，与 App 首页同款）：
     * - 透明画布 + 圆角裁切，与左侧任务卡 8dp 圆角、2dp 实黑边、#F4F4F0 瑞士米白底严丝合缝；
     * - 双层反相大起伏正弦波浪横贯卡片最左到最右，配柔和液面渐变、白高光浪脊与正圆水下微泡；
     * - 每次点击 +250ml 推进波浪相位，呈现自然流动与水位漫升感。
     */
    private static Bitmap renderFullCardWaveBitmap(
            int width,
            int height,
            int percent,
            float phaseRad,
            float cornerRadiusPx,
            float borderWidthPx
    ) {
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);

        float half = borderWidthPx / 2f;
        RectF cardRect = new RectF(half, half, width - half, height - half);
        Path clipPath = new Path();
        clipPath.addRoundRect(cardRect, cornerRadiusPx, cornerRadiusPx, Path.Direction.CW);

        canvas.save();
        canvas.clipPath(clipPath);

        // 1. 瑞士米白底（与左侧任务卡片底色完全一致）
        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setColor(0xFFF4F4F0);
        canvas.drawRect(0, 0, width, height, bgPaint);

        // 2. 水位高度映射（0% 贴底留优雅低波；50%~60% 舒展起伏在卡片正中；100% 满盈至顶徽章下方）
        float clamped = Math.max(0f, Math.min(100f, percent));
        float waterY = clamped <= 0f
                ? height * 0.87f
                : height * (0.83f - (clamped / 100f) * 0.63f);

        float ampFront = Math.max(8f, height * 0.068f);
        float ampBack = ampFront * 0.72f;
        // 1.15 个完整舒展大波横贯整张喝水卡片
        float freq = (float) (Math.PI * 2.0 * 1.15 / width);

        // 3. 后层反相清透浅蓝波浪
        Path backWave = new Path();
        backWave.moveTo(0, height);
        for (int x = 0; x <= width; x += 2) {
            float y = waterY + 3f + (float) Math.sin(x * freq + phaseRad + Math.PI * 0.85) * ampBack;
            backWave.lineTo(x, y);
        }
        backWave.lineTo(width, height);
        backWave.close();

        Paint backPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        backPaint.setStyle(Paint.Style.FILL);
        backPaint.setColor(0x301A56FF);
        canvas.drawPath(backWave, backPaint);

        // 4. 前层主波浪水体（液面清透浅蓝 -> 水底饱满电光蓝柔和渐变）
        Path frontFill = new Path();
        Path frontStroke = new Path();
        Path highlightStroke = new Path();
        frontFill.moveTo(0, height);
        for (int x = 0; x <= width; x += 2) {
            float y = waterY + (float) Math.sin(x * freq + phaseRad) * ampFront;
            frontFill.lineTo(x, y);
            if (x == 0) {
                frontStroke.moveTo(x, y);
                highlightStroke.moveTo(x, y + 4.5f);
            } else {
                frontStroke.lineTo(x, y);
                highlightStroke.lineTo(x, y + 4.5f);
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
                0x451A56FF,
                0x7D1A56FF,
                Shader.TileMode.CLAMP
        ));
        canvas.drawPath(frontFill, frontFillPaint);

        // 5. 水下正圆精致微泡（按短边定半径，100% 正圆绝不压扁）
        if (clamped >= 15f && (height - waterY) > height * 0.24f) {
            Paint bubblePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            bubblePaint.setStyle(Paint.Style.STROKE);
            float baseR = Math.max(4f, Math.min(width, height) * 0.022f);
            bubblePaint.setStrokeWidth(Math.max(2f, baseR * 0.35f));
            bubblePaint.setColor(0x99FFFFFF);

            float spanY = height - waterY;
            canvas.drawCircle(width * 0.20f, waterY + spanY * 0.38f, baseR, bubblePaint);
            canvas.drawCircle(width * 0.78f, waterY + spanY * 0.30f, baseR * 0.78f, bubblePaint);
            canvas.drawCircle(width * 0.56f, waterY + spanY * 0.58f, baseR * 0.62f, bubblePaint);
        }

        // 6. 液面微白折射高光 + 鲜明电光蓝主波浪峰线
        Paint hiPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        hiPaint.setStyle(Paint.Style.STROKE);
        hiPaint.setStrokeWidth(Math.max(2.5f, height * 0.011f));
        hiPaint.setStrokeCap(Paint.Cap.ROUND);
        hiPaint.setColor(0x88FFFFFF);
        canvas.drawPath(highlightStroke, hiPaint);

        Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(Math.max(5.5f, height * 0.021f));
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setColor(0xFF1A56FF);
        canvas.drawPath(frontStroke, strokePaint);

        canvas.restore();

        // 7. 最外层包豪斯实黑圆角粗边框（与左侧任务卡片 2dp 8dp 圆角 100% 一致）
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

    private static PendingIntent buildAddWaterPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, RoseonlyWidget4x2Provider.class);
        intent.setAction(ACTION_ADD_WATER);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    private static void vibrateTap(Context context) {
        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vibrator = vm.getDefaultVibrator();
            } else {
                vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(32L, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                //noinspection deprecation
                vibrator.vibrate(32L);
            }
        } catch (Throwable ignored) {
            // 忽略无震动权限设备
        }
    }
}
