package com.roseonly.lifeos;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import androidx.core.app.NotificationCompat;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * 每日未复盘智能多次催促提醒引擎：
 * - 默认每天在 21:00 / 22:00 / 23:00 三轮渐进式主动推送高优先级通知 + 提示音 + 震动；
 * - 底层采用与系统闹钟同级的 AlarmManager.setAlarmClock，锁屏、划掉后台卡片照样准点唤醒；
 * - 只要当天已完成复盘，立刻取消今日剩余所有催促并顺延至明天第 1 轮，绝不误打扰；
 * - 通知栏附带「20 分钟后再提醒」快捷按钮，点击横幅秒进「3 分钟复盘」页面。
 */
public class ReviewReminderReceiver extends BroadcastReceiver {

    public static final String ACTION_REVIEW_NUDGE = "com.roseonly.lifeos.action.REVIEW_NUDGE";
    public static final String ACTION_SNOOZE_REVIEW = "com.roseonly.lifeos.action.REVIEW_SNOOZE";

    private static final String EXTRA_ROUND = "nudge_round";
    private static final String EXTRA_IS_SNOOZE = "is_snooze";

    private static final String PREFS_NAME = "roseonly_review_reminder";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TIMES_CSV = "times_csv";
    private static final String KEY_LAST_REVIEWED_DATE = "last_reviewed_date";
    private static final String KEY_NEXT_AT = "next_alarm_at";

    public static final String DEFAULT_TIMES_CSV = "21:00,22:00,23:00";
    public static final String REVIEW_CHANNEL_ID = "roseonly_review_nudge_v1";
    public static final int REVIEW_NOTIFICATION_ID = 202701;

    private static final int ALARM_REQ_MAIN = 202711;
    private static final int ALARM_REQ_SNOOZE = 202712;
    private static final int ALARM_REQ_SHOW = 202713;
    private static final int ACTION_REQ_SNOOZE_BTN = 202714;

    private static final long[] VIBRATE_PATTERN = new long[]{0, 260, 120, 260, 120, 360};

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();

        if (ACTION_SNOOZE_REVIEW.equals(action)) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(REVIEW_NOTIFICATION_ID);
            scheduleSnooze(context, 20);
            return;
        }

        if (ACTION_REVIEW_NUDGE.equals(action)) {
            int round = intent.getIntExtra(EXTRA_ROUND, 1);
            boolean isSnooze = intent.getBooleanExtra(EXTRA_IS_SNOOZE, false);

            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean enabled = prefs.getBoolean(KEY_ENABLED, true);
            String today = todayKey();
            String lastReviewed = prefs.getString(KEY_LAST_REVIEWED_DATE, "");

            // 如果已关闭提醒，或今天已经完成复盘，静默跳过并把下一次顺延到明天
            if (enabled && !today.equals(lastReviewed)) {
                fireNudgeNotification(context, round, isSnooze);
            }

            // 无论是否弹出，只要总开关开启，立即接力排好下一轮（今日下一档或明日第 1 档）
            if (enabled) {
                scheduleNext(context);
            }
        }
    }

    public static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.getDefault()).format(new Date());
    }

    public static boolean isEnabled(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ENABLED, true);
    }

    public static String getTimesCsv(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String csv = prefs.getString(KEY_TIMES_CSV, DEFAULT_TIMES_CSV);
        return (csv == null || csv.trim().isEmpty()) ? DEFAULT_TIMES_CSV : csv;
    }

    public static long getNextAlarmAt(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getLong(KEY_NEXT_AT, 0L);
    }

    public static String getLastReviewedDate(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_LAST_REVIEWED_DATE, "");
    }

    /** 保存用户开关与自定义提醒时刻列表，并立即重排系统闹钟 */
    public static long updateConfig(Context context, boolean enabled, String timesCsv) {
        String normalized = normalizeTimesCsv(timesCsv);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putString(KEY_TIMES_CSV, normalized)
                .apply();
        if (!enabled) {
            cancelAllAlarms(context);
            prefs.edit().putLong(KEY_NEXT_AT, 0L).apply();
            return 0L;
        }
        return scheduleNext(context);
    }

    /** 前端同步今日复盘状态：若今天已完成复盘，立刻清掉通知栏催促并将闹钟推至明天 */
    public static void syncReviewedState(Context context, String todayDate, boolean reviewDoneToday) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String cleanToday = (todayDate == null || todayDate.trim().isEmpty()) ? todayKey() : todayDate.trim();
        String prev = prefs.getString(KEY_LAST_REVIEWED_DATE, "");

        if (reviewDoneToday) {
            if (!cleanToday.equals(prev)) {
                prefs.edit().putString(KEY_LAST_REVIEWED_DATE, cleanToday).apply();
            }
            // 今日已复盘：撤销贪睡与残留横幅
            cancelSnoozeAlarm(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(REVIEW_NOTIFICATION_ID);
        } else if (cleanToday.equals(prev)) {
            // 如果用户删掉了今日复盘或切到一个今日未复盘的账号，立刻恢复今日催促
            prefs.edit().putString(KEY_LAST_REVIEWED_DATE, "").apply();
        }

        if (prefs.getBoolean(KEY_ENABLED, true)) {
            scheduleNext(context);
        }
    }

    /** 计算并向系统注册下一次未复盘提醒真闹钟 */
    public static long scheduleNext(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, true)) {
            cancelAllAlarms(context);
            prefs.edit().putLong(KEY_NEXT_AT, 0L).apply();
            return 0L;
        }

        List<int[]> slots = parseSlots(getTimesCsv(context));
        if (slots.isEmpty()) {
            slots = parseSlots(DEFAULT_TIMES_CSV);
        }

        String today = todayKey();
        boolean reviewedToday = today.equals(prefs.getString(KEY_LAST_REVIEWED_DATE, ""));
        long nowMs = System.currentTimeMillis();

        long triggerAt = 0L;
        int targetRound = 1;

        if (!reviewedToday) {
            for (int i = 0; i < slots.size(); i++) {
                int[] hm = slots.get(i);
                Calendar c = Calendar.getInstance();
                c.set(Calendar.HOUR_OF_DAY, hm[0]);
                c.set(Calendar.MINUTE, hm[1]);
                c.set(Calendar.SECOND, 0);
                c.set(Calendar.MILLISECOND, 0);
                // 留 15 秒缓冲，避免刚响完同分钟再次重入
                if (c.getTimeInMillis() > nowMs + 15000L) {
                    triggerAt = c.getTimeInMillis();
                    targetRound = i + 1;
                    break;
                }
            }
        }

        // 若今天已复盘或今日所有时刻已过，安排到明天第 1 轮
        if (triggerAt == 0L) {
            int[] first = slots.get(0);
            Calendar tomorrow = Calendar.getInstance();
            tomorrow.add(Calendar.DAY_OF_YEAR, 1);
            tomorrow.set(Calendar.HOUR_OF_DAY, first[0]);
            tomorrow.set(Calendar.MINUTE, first[1]);
            tomorrow.set(Calendar.SECOND, 0);
            tomorrow.set(Calendar.MILLISECOND, 0);
            triggerAt = tomorrow.getTimeInMillis();
            targetRound = 1;
        }

        scheduleExactAlarm(context, triggerAt, targetRound, false, ALARM_REQ_MAIN);
        prefs.edit().putLong(KEY_NEXT_AT, triggerAt).apply();
        return triggerAt;
    }

    /** 安排 20 分钟后再次催促（通知栏快捷贪睡） */
    public static void scheduleSnooze(Context context, int delayMinutes) {
        long at = System.currentTimeMillis() + Math.max(1, delayMinutes) * 60_000L;
        scheduleExactAlarm(context, at, 2, true, ALARM_REQ_SNOOZE);
    }

    /** 立即发送一条测试通知，供用户在设置页验证横幅与震动效果 */
    public static void sendTestNudge(Context context) {
        fireNudgeNotification(context, 1, false);
    }

    private static void scheduleExactAlarm(
            Context context,
            long triggerAt,
            int round,
            boolean isSnooze,
            int requestCode
    ) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        PendingIntent firePi = buildAlarmPendingIntent(context, round, isSnooze, requestCode);
        am.cancel(firePi);

        PendingIntent showPi = WidgetStateStore.buildRoutePendingIntent(
                context,
                "#/growth?tab=review",
                ALARM_REQ_SHOW
        );

        try {
            AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAt, showPi);
            am.setAlarmClock(info, firePi);
        } catch (SecurityException se) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, firePi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAt, firePi);
                }
            } catch (Throwable ignored) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, firePi);
                    }
                } catch (Throwable ignored2) {
                    // 忽略极端限制
                }
            }
        } catch (Throwable ignored) {
            // 忽略调度异常
        }
    }

    private static void cancelAllAlarms(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent mainPi = buildAlarmPendingIntent(context, 1, false, ALARM_REQ_MAIN);
        am.cancel(mainPi);
        mainPi.cancel();
        cancelSnoozeAlarm(context);
    }

    private static void cancelSnoozeAlarm(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent snoozePi = buildAlarmPendingIntent(context, 2, true, ALARM_REQ_SNOOZE);
        am.cancel(snoozePi);
        snoozePi.cancel();
    }

    private static void fireNudgeNotification(Context context, int round, boolean isSnooze) {
        PowerManager.WakeLock wl = null;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "roseonly:review_nudge_wake");
                wl.acquire(3000L);
            }
        } catch (Throwable ignored) {
            // 忽略省电限制
        }

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                ensureChannel(nm);

                String title;
                String body;
                if (isSnooze) {
                    title = "🔔 20 分钟到了 · 记得写今日复盘！";
                    body = "花 3 分钟记下今天的收获与明日聚焦，点我直达复盘页";
                } else if (round <= 1) {
                    title = "🌙 该写今日 3 分钟复盘了";
                    body = "趁记忆还热，花 3 分钟记录今天的状态、收获与明日重点";
                } else if (round == 2) {
                    title = "⏰ 今日复盘还未完成（第 2 次提醒）";
                    body = "别让连续自律断掉！点我 1 秒打开复盘页，写完即止不再催你";
                } else {
                    title = "🔥 睡前最后提醒：今日复盘待打卡！";
                    body = "今天快结束了，用 3 分钟完成今日复盘保住连续连击！";
                }

                PendingIntent openReviewPi = WidgetStateStore.buildRoutePendingIntent(
                        context,
                        "#/growth?tab=review",
                        ALARM_REQ_SHOW + 1
                );

                Intent snoozeIntent = new Intent(context, ReviewReminderReceiver.class);
                snoozeIntent.setAction(ACTION_SNOOZE_REVIEW);
                PendingIntent snoozePi = PendingIntent.getBroadcast(
                        context,
                        ACTION_REQ_SNOOZE_BTN,
                        snoozeIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

                Notification notif = new NotificationCompat.Builder(context, REVIEW_CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_stat_roseonly)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_REMINDER)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setDefaults(NotificationCompat.DEFAULT_LIGHTS)
                        .setSound(soundUri)
                        .setVibrate(VIBRATE_PATTERN)
                        .setAutoCancel(true)
                        .setContentIntent(openReviewPi)
                        .addAction(0, "20 分钟后再提醒", snoozePi)
                        .build();

                nm.notify(REVIEW_NOTIFICATION_ID, notif);
            }

            triggerVibration(context);
        } finally {
            if (wl != null && wl.isHeld()) {
                try {
                    wl.release();
                } catch (Throwable ignored) {
                    // 忽略
                }
            }
        }
    }

    public static void ensureChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(REVIEW_CHANNEL_ID) != null) return;

        NotificationChannel ch = new NotificationChannel(
                REVIEW_CHANNEL_ID,
                "每日未复盘多次提醒",
                NotificationManager.IMPORTANCE_HIGH
        );
        ch.setDescription("每天未写今日复盘时的多轮主动横幅提醒与震动");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.enableVibration(true);
        ch.setVibrationPattern(VIBRATE_PATTERN);
        ch.enableLights(true);

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (soundUri != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            ch.setSound(soundUri, attrs);
        }
        nm.createNotificationChannel(ch);
    }

    private static void triggerVibration(Context context) {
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
                vibrator.vibrate(VibrationEffect.createWaveform(VIBRATE_PATTERN, -1));
            } else {
                //noinspection deprecation
                vibrator.vibrate(VIBRATE_PATTERN, -1);
            }
        } catch (Throwable ignored) {
            // 忽略
        }
    }

    private static PendingIntent buildAlarmPendingIntent(
            Context context,
            int round,
            boolean isSnooze,
            int requestCode
    ) {
        Intent i = new Intent(context, ReviewReminderReceiver.class);
        i.setAction(ACTION_REVIEW_NUDGE);
        i.putExtra(EXTRA_ROUND, round);
        i.putExtra(EXTRA_IS_SNOOZE, isSnooze);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, requestCode, i, flags);
    }

    public static String normalizeTimesCsv(String rawCsv) {
        List<int[]> slots = parseSlots(rawCsv);
        if (slots.isEmpty()) return DEFAULT_TIMES_CSV;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < slots.size(); i++) {
            if (i > 0) sb.append(",");
            sb.append(String.format(Locale.US, "%02d:%02d", slots.get(i)[0], slots.get(i)[1]));
        }
        return sb.toString();
    }

    private static List<int[]> parseSlots(String rawCsv) {
        List<int[]> out = new ArrayList<>();
        if (rawCsv == null) return out;
        String[] parts = rawCsv.split(",");
        for (String p : parts) {
            String s = p.trim();
            String[] hm = s.split(":");
            if (hm.length != 2) continue;
            try {
                int h = Integer.parseInt(hm[0].trim());
                int m = Integer.parseInt(hm[1].trim());
                if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
                    boolean dup = false;
                    for (int[] ex : out) {
                        if (ex[0] == h && ex[1] == m) {
                            dup = true;
                            break;
                        }
                    }
                    if (!dup) out.add(new int[]{h, m});
                }
            } catch (NumberFormatException ignored) {
                // 跳过非法格式
            }
        }
        Collections.sort(out, (a, b) -> (a[0] * 60 + a[1]) - (b[0] * 60 + b[1]));
        return out;
    }
}
