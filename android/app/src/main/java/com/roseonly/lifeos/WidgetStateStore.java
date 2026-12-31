package com.roseonly.lifeos;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
 * - 内置跨天自动清零防护，第二天醒来绝不残留昨天的饮水与任务数；
 * - 支持用户在桌面零打开 App 直接点击「+250ml 喝水」：立刻更新桌面显示并写入待同步队列，
 *   下次打开 App 自动无损入账至当前账号 IndexedDB。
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
                    .apply();
        }
        updateAllWidgets(context);
    }

    /** 桌面免开 App 直接点击「+250ml 喝水」：本地加量 + 入待同步队列 + 清脆微震 + 立刻刷新全部小组件 */
    public static int addWaterFromWidget(Context context, int deltaMl) {
        int nextMl;
        synchronized (LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            ensureSameDay(prefs);
            int curr = prefs.getInt(KEY_WATER_ML, 0);
            nextMl = curr + Math.max(50, deltaMl);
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
                        .putString(KEY_PENDING_WATER, arr.toString())
                        .apply();
            } catch (Throwable ignored) {
                prefs.edit().putInt(KEY_WATER_ML, nextMl).apply();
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

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_4x2);
        views.setTextViewText(R.id.w4_date_text, todayShortDisplay());
        views.setTextViewText(R.id.w4_streak_badge, "🔥 " + streakDays + "天");
        views.setTextViewText(R.id.w4_task_progress, tasksDone + "/" + tasksTotal);
        views.setTextViewText(R.id.w4_next_time, nextTime);
        views.setTextViewText(R.id.w4_next_title, nextTitle);

        views.setTextViewText(R.id.w4_water_value, waterMl + " ml");
        views.setTextViewText(R.id.w4_water_pct, waterPct + "%");
        views.setProgressBar(R.id.w4_water_bar, 100, waterPct, false);

        if (reviewDone) {
            views.setTextViewText(R.id.w4_review_btn, "✓ 已复盘");
            views.setInt(R.id.w4_review_btn, "setBackgroundResource", R.drawable.widget_box_green);
            views.setTextColor(R.id.w4_review_btn, 0xFFFFFFFF);
        } else {
            views.setTextViewText(R.id.w4_review_btn, "3分复盘 →");
            views.setInt(R.id.w4_review_btn, "setBackgroundResource", R.drawable.widget_box_black);
            views.setTextColor(R.id.w4_review_btn, 0xFFFFE600);
        }

        // 绑定桌面点击交互（喝水不打开 App，任务/复盘/连击直达对应页）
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

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_2x2);
        views.setTextViewText(R.id.w2_streak_badge, "🔥" + streakDays + "天");
        views.setTextViewText(R.id.w2_task_progress, tasksDone + "/" + tasksTotal);
        views.setTextViewText(R.id.w2_water_value, waterMl + " ml");
        views.setTextViewText(R.id.w2_water_pct, waterPct + "%");
        views.setProgressBar(R.id.w2_water_bar, 100, waterPct, false);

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
        views.setOnClickPendingIntent(R.id.w2_add_water_btn, buildAddWaterPendingIntent(context, 30204));

        return views;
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
