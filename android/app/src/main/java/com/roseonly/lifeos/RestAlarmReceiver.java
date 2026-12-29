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

/**
 * 健身组间休息真闹钟广播接收器：
 * 1. 使用系统最高优先级的 AlarmManager.setAlarmClock 穿透 Doze 休眠与国产 ROM 后台冻结；
 * 2. 即使 App 被切后台、锁屏甚至划掉任务卡片，到点仍强制唤醒发出高优先级横幅通知 + 提示音 + 三段震动；
 * 3. 同时接收状态栏倒计时通知上的「取消倒计时」快捷操作，并用 SharedPreferences 做跨进程幂等去重，绝不响两遍。
 */
public class RestAlarmReceiver extends BroadcastReceiver {

    public static final String ACTION_ALARM_FIRED = "com.roseonly.lifeos.action.REST_ALARM_FIRED";
    public static final String ACTION_CANCEL_TIMER = "com.roseonly.lifeos.action.REST_CANCEL_TIMER";

    public static final String EXTRA_END_AT = "end_at";
    public static final String EXTRA_TOTAL_SEC = "total_sec";
    public static final String EXTRA_LABEL = "label";
    public static final String EXTRA_OPEN_ROUTE = "open_route";

    public static final String PREFS_NAME = "roseonly_rest_timer_native";
    public static final String KEY_ACTIVE_END_AT = "active_end_at";
    public static final String KEY_ACTIVE_TOTAL_SEC = "active_total_sec";
    public static final String KEY_ACTIVE_LABEL = "active_label";
    public static final String KEY_FIRED_END_AT = "fired_end_at";
    public static final String KEY_STATUS = "status"; // idle | running | fired | cancelled
    public static final String KEY_PENDING_ROUTE = "pending_route";

    public static final String DONE_CHANNEL_ID = "roseonly_rest_done_v2";
    public static final int DONE_NOTIFICATION_ID = 202602;
    private static final int ALARM_REQUEST_CODE = 202611;
    private static final int SHOW_APP_REQUEST_CODE = 202612;

    private static final long[] VIBRATION_PATTERN = new long[]{0, 320, 140, 320, 140, 480};
    private static final Object FIRE_LOCK = new Object();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();

        if (ACTION_CANCEL_TIMER.equals(action)) {
            cancelAll(context, true);
            return;
        }

        if (ACTION_ALARM_FIRED.equals(action)) {
            long endAt = intent.getLongExtra(EXTRA_END_AT, 0L);
            int totalSec = intent.getIntExtra(EXTRA_TOTAL_SEC, 60);
            String label = intent.getStringExtra(EXTRA_LABEL);
            if (label == null || label.trim().isEmpty()) {
                label = "组间休息";
            }
            fireFinishAlert(context, endAt, totalSec, label);
        }
    }

    /** 保存当前倒计时运行态到原生 SharedPreferences，供划后台/锁屏/冷启动恢复同步 */
    public static void saveRunningState(Context context, long endAt, int totalSec, String label) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putLong(KEY_ACTIVE_END_AT, endAt)
                .putInt(KEY_ACTIVE_TOTAL_SEC, totalSec)
                .putString(KEY_ACTIVE_LABEL, label)
                .putString(KEY_STATUS, "running")
                .apply();
    }

    /** 记录冷启动跳转路由（点击通知栏进入训练页） */
    public static void setPendingRoute(Context context, String route) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_PENDING_ROUTE, route).apply();
    }

    /** 消费并返回冷启动跳转路由 */
    public static String consumePendingRoute(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String route = prefs.getString(KEY_PENDING_ROUTE, "");
        if (route != null && !route.isEmpty()) {
            prefs.edit().remove(KEY_PENDING_ROUTE).apply();
        }
        return route == null ? "" : route;
    }

    /** 注册系统真闹钟：优先 AlarmManager.setAlarmClock（与系统时钟同级唤醒权） */
    public static boolean scheduleAlarm(Context context, long endAt, int totalSec, String label) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;

        PendingIntent fireIntent = buildAlarmPendingIntent(context, endAt, totalSec, label);
        am.cancel(fireIntent);

        PendingIntent showIntent = buildOpenWorkoutPendingIntent(context, SHOW_APP_REQUEST_CODE);

        try {
            AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(endAt, showIntent);
            am.setAlarmClock(clockInfo, fireIntent);
            return true;
        } catch (SecurityException se) {
            // 极少数未授精确闹钟权限的机型降级到允许休眠唤醒闹钟
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, fireIntent);
                    return true;
                }
            } catch (Throwable ignored) {
                // 继续降级
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, fireIntent);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, endAt, fireIntent);
                }
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** 仅取消系统闹钟，不改动状态 */
    public static void cancelAlarmOnly(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = buildAlarmPendingIntent(context, 0L, 60, "组间休息");
        am.cancel(pi);
        pi.cancel();
    }

    /** 全面停止前台倒计时服务、取消系统闹钟并清掉常驻通知 */
    public static void cancelAll(Context context, boolean markCancelled) {
        synchronized (FIRE_LOCK) {
            cancelAlarmOnly(context);
            RestTimerService.stop(context);

            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(RestTimerService.ONGOING_NOTIFICATION_ID);
                nm.cancel(DONE_NOTIFICATION_ID);
            }

            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putLong(KEY_ACTIVE_END_AT, 0L)
                    .putString(KEY_STATUS, markCancelled ? "cancelled" : "idle")
                    .apply();
        }
    }

    /** 前端已经在前台直接完成了倒计时：标记该次 endAt 已处理并静默清理原生后台服务与闹钟 */
    public static void markFinishedFromFrontend(Context context, long endAt) {
        synchronized (FIRE_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long targetEndAt = endAt > 0L ? endAt : prefs.getLong(KEY_ACTIVE_END_AT, 0L);
            prefs.edit()
                    .putLong(KEY_ACTIVE_END_AT, 0L)
                    .putLong(KEY_FIRED_END_AT, targetEndAt)
                    .putString(KEY_STATUS, "fired")
                    .apply();
            cancelAlarmOnly(context);
            RestTimerService.stop(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(RestTimerService.ONGOING_NOTIFICATION_ID);
            }
        }
    }

    /** 到点触发高优先级系统通知 + 提示音 + 三段强震动（带严格去重锁） */
    public static void fireFinishAlert(Context context, long endAt, int totalSec, String label) {
        synchronized (FIRE_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long activeEndAt = prefs.getLong(KEY_ACTIVE_END_AT, 0L);
            long firedEndAt = prefs.getLong(KEY_FIRED_END_AT, 0L);
            String status = prefs.getString(KEY_STATUS, "idle");

            long effectiveEndAt = endAt > 0L ? endAt : activeEndAt;
            // 若已被取消、或本次时间戳已响过、或已有更新的倒计时覆盖，直接跳过防重复打扰
            if ("cancelled".equals(status) && activeEndAt == 0L) {
                return;
            }
            if (effectiveEndAt > 0L && effectiveEndAt == firedEndAt) {
                return;
            }
            if (activeEndAt > 0L && effectiveEndAt > 0L && Math.abs(activeEndAt - effectiveEndAt) > 2000L) {
                return;
            }

            prefs.edit()
                    .putLong(KEY_ACTIVE_END_AT, 0L)
                    .putLong(KEY_FIRED_END_AT, effectiveEndAt > 0L ? effectiveEndAt : System.currentTimeMillis())
                    .putString(KEY_STATUS, "fired")
                    .apply();

            cancelAlarmOnly(context);
            RestTimerService.stop(context);
        }

        // 短暂申请 CPU 唤醒锁，保证锁屏状态下完整送出通知与震动
        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "roseonly:rest_alarm_wake");
                wakeLock.acquire(3500L);
            }
        } catch (Throwable ignored) {
            // 忽略省电限制
        }

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                ensureDoneChannel(nm);
                nm.cancel(RestTimerService.ONGOING_NOTIFICATION_ID);

                PendingIntent openIntent = buildOpenWorkoutPendingIntent(context, SHOW_APP_REQUEST_CODE + 1);
                Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

                Notification notification = new NotificationCompat.Builder(context, DONE_CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_stat_roseonly)
                        .setContentTitle("⏱️ 组间休息结束 · 上重量！")
                        .setContentText(label + "（" + totalSec + "秒）已到，点此准备开始下一组")
                        .setStyle(new NotificationCompat.BigTextStyle()
                                .bigText(label + "（" + totalSec + "秒）已到，准备开始下一组！"))
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_ALARM)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setDefaults(NotificationCompat.DEFAULT_LIGHTS)
                        .setSound(soundUri)
                        .setVibrate(VIBRATION_PATTERN)
                        .setAutoCancel(true)
                        .setContentIntent(openIntent)
                        .build();

                nm.notify(DONE_NOTIFICATION_ID, notification);
            }

            triggerHapticVibration(context);
        } finally {
            if (wakeLock != null && wakeLock.isHeld()) {
                try {
                    wakeLock.release();
                } catch (Throwable ignored) {
                    // 忽略释放异常
                }
            }
        }
    }

    /** 创建高优先级完成提醒渠道（Android 8+ 抬头横幅 + 锁屏可见 + 铃声 + 震动） */
    public static void ensureDoneChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(DONE_CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
                DONE_CHANNEL_ID,
                "健身倒计时到点响铃",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("组间休息结束时的锁屏弹出、横幅提醒与震动");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        channel.setVibrationPattern(VIBRATION_PATTERN);
        channel.enableLights(true);
        channel.setBypassDnd(true);

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (soundUri != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            channel.setSound(soundUri, attrs);
        }
        nm.createNotificationChannel(channel);
    }

    private static void triggerHapticVibration(Context context) {
        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    vibrator = vm.getDefaultVibrator();
                }
            } else {
                vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(VIBRATION_PATTERN, -1));
            } else {
                //noinspection deprecation
                vibrator.vibrate(VIBRATION_PATTERN, -1);
            }
        } catch (Throwable ignored) {
            // 忽略设备不支持震动
        }
    }

    private static PendingIntent buildAlarmPendingIntent(Context context, long endAt, int totalSec, String label) {
        Intent intent = new Intent(context, RestAlarmReceiver.class);
        intent.setAction(ACTION_ALARM_FIRED);
        intent.putExtra(EXTRA_END_AT, endAt);
        intent.putExtra(EXTRA_TOTAL_SEC, totalSec);
        intent.putExtra(EXTRA_LABEL, label);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, ALARM_REQUEST_CODE, intent, flags);
    }

    public static PendingIntent buildOpenWorkoutPendingIntent(Context context, int requestCode) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setAction(Intent.ACTION_MAIN);
        launch.addCategory(Intent.CATEGORY_LAUNCHER);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra(EXTRA_OPEN_ROUTE, "#/discipline?tab=workout");

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, requestCode, launch, flags);
    }
}
