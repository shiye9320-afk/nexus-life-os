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
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import androidx.core.app.NotificationCompat;

/**
 * 健身组间休息真闹钟广播接收器（v1.6.2 四重必响架构）：
 * 1. 使用系统最高优先级的 AlarmManager.setAlarmClock 穿透 Doze 休眠与国产 ROM 后台冻结；
 * 2. 即使 App 被切后台、锁屏甚至划掉任务卡片，到点强制唤醒：
 *    ① 申请 CPU + 亮屏 WakeLock 点亮屏幕；
 *    ② 发出全新 v3 闹钟级高优渠道通知（IMPORTANCE_HIGH + FullScreenIntent + 锁屏公开可见）；
 *    ③ 主动通过 USAGE_ALARM 闹钟声道播清脆提示音（绕过国产 ROM 默认折叠/静音普通通知的坑）；
 *    ④ 使用 USAGE_ALARM 震动属性触发三段强震（穿透普通勿扰模式）；
 * 3. 用 SharedPreferences + 同步锁做严格幂等去重，确保前台服务与系统闹钟双保险绝不重响两遍。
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

    /** 全新 v3 闹钟级响铃渠道，彻底摆脱旧版被 ROM 降级/静默的历史渠道配置 */
    public static final String DONE_CHANNEL_ID = "roseonly_rest_alarm_v3";
    public static final int DONE_NOTIFICATION_ID = 202602;
    private static final int ALARM_REQUEST_CODE = 202611;
    private static final int SHOW_APP_REQUEST_CODE = 202612;
    private static final int FULLSCREEN_REQUEST_CODE = 202613;

    private static final long[] VIBRATION_PATTERN = new long[]{0, 340, 130, 340, 130, 520};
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

    /**
     * 注册系统真闹钟：优先 AlarmManager.setAlarmClock（与系统时钟同级最高唤醒权）。
     * 返回调度模式：alarmClock | exact | inexact | failed
     */
    public static String scheduleAlarm(Context context, long endAt, int totalSec, String label) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return "failed";

        // 先彻底撤销旧 PendingIntent，再创建全新 PendingIntent 注册，避免定制 ROM 状态错乱
        cancelAlarmOnly(context);

        PendingIntent fireIntent = buildAlarmPendingIntent(context, endAt, totalSec, label);
        PendingIntent showIntent = buildOpenWorkoutPendingIntent(context, SHOW_APP_REQUEST_CODE);

        try {
            AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(endAt, showIntent);
            am.setAlarmClock(clockInfo, fireIntent);
            return "alarmClock";
        } catch (SecurityException se) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, fireIntent);
                    return "exact";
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
                return "inexact";
            } catch (Throwable ignored) {
                return "failed";
            }
        } catch (Throwable ignored) {
            return "failed";
        }
    }

    /** 仅取消系统闹钟，不改动运行态 */
    public static void cancelAlarmOnly(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(context, RestAlarmReceiver.class);
        intent.setAction(ACTION_ALARM_FIRED);
        PendingIntent existing = PendingIntent.getBroadcast(
                context,
                ALARM_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (existing != null) {
            am.cancel(existing);
            existing.cancel();
        }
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

    /** 到点触发：亮屏唤醒 + 高优闹钟渠道通知(含全屏意图) + 主动闹钟声道提示音 + 三段闹钟强震 */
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

        // 1. 短暂申请 CPU 唤醒锁与亮屏锁（最多 5 秒自动释放），确保锁屏时完整送达声音、震动与弹窗
        PowerManager.WakeLock cpuWakeLock = null;
        PowerManager.WakeLock screenWakeLock = null;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                cpuWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "roseonly:rest_alarm_cpu");
                cpuWakeLock.acquire(5000L);
                if (!pm.isInteractive()) {
                    //noinspection deprecation
                    screenWakeLock = pm.newWakeLock(
                            PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                                    | PowerManager.ACQUIRE_CAUSES_WAKEUP
                                    | PowerManager.ON_AFTER_RELEASE,
                            "roseonly:rest_alarm_screen"
                    );
                    screenWakeLock.acquire(3500L);
                }
            }
        } catch (Throwable ignored) {
            // 忽略极少数设备亮屏限制
        }

        try {
            // 2. 发出高优先级闹钟级通知（带 FullScreenIntent，穿透锁屏与折叠栏）
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                ensureDoneChannel(nm);
                nm.cancel(RestTimerService.ONGOING_NOTIFICATION_ID);

                PendingIntent openIntent = buildOpenWorkoutPendingIntent(context, SHOW_APP_REQUEST_CODE + 1);
                PendingIntent fullScreenIntent = buildOpenWorkoutPendingIntent(context, FULLSCREEN_REQUEST_CODE);
                Uri soundUri = resolveAlertSoundUri();

                NotificationCompat.Builder builder = new NotificationCompat.Builder(context, DONE_CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_stat_roseonly)
                        .setContentTitle("⏱️ 组间休息结束 · 上重量！")
                        .setContentText(label + "（" + totalSec + "秒）已到，点此准备开始下一组")
                        .setStyle(new NotificationCompat.BigTextStyle()
                                .bigText(label + "（" + totalSec + "秒）已到，准备开始下一组！"))
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_ALARM)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setDefaults(NotificationCompat.DEFAULT_LIGHTS)
                        .setVibrate(VIBRATION_PATTERN)
                        .setAutoCancel(true)
                        .setContentIntent(openIntent)
                        .setFullScreenIntent(fullScreenIntent, true);

                if (soundUri != null) {
                    builder.setSound(soundUri, AudioManager.STREAM_ALARM);
                }

                nm.notify(DONE_NOTIFICATION_ID, builder.build());
            }

            // 3. 主动通过 USAGE_ALARM 闹钟声道播放 2.2 秒清脆提示音（绕开 ROM 静默通知限制）
            playNativeAlarmSound(context.getApplicationContext());

            // 4. 主动触发 USAGE_ALARM 三段强震（绕开普通勿扰拦截）
            triggerHapticVibration(context);
        } finally {
            final PowerManager.WakeLock finalCpu = cpuWakeLock;
            final PowerManager.WakeLock finalScreen = screenWakeLock;
            // 延迟 3 秒释放锁，确保异步铃声和震动完整播完
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                releaseWakeLockQuietly(finalScreen);
                releaseWakeLockQuietly(finalCpu);
            }, 3000L);
        }
    }

    private static void releaseWakeLockQuietly(PowerManager.WakeLock wl) {
        if (wl != null && wl.isHeld()) {
            try {
                wl.release();
            } catch (Throwable ignored) {
                // 忽略已超时释放的异常
            }
        }
    }

    private static Uri resolveAlertSoundUri() {
        Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (uri == null) {
            uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        }
        return uri;
    }

    /**
     * 主动使用闹钟声道（USAGE_ALARM）通过纯原生 AudioTrack 合成播放清脆三连健身房和弦提示音：
     * - 不依赖手机系统铃声 URI、不受通知渠道静音/折叠影响、连蓝牙耳机同样清晰可闻；
     * - 仅在播放失败时平滑降级到系统 Ringtone / ToneGenerator。
     */
    private static void playNativeAlarmSound(Context appContext) {
        try {
            AudioManager am = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
            if (am != null && am.getStreamVolume(AudioManager.STREAM_ALARM) <= 0) {
                // 尊重用户把闹钟音量完全拉成 0 的习惯，此时仅靠三段强震和横幅提醒
                return;
            }
        } catch (Throwable ignored) {
            // 继续尝试播放
        }

        // 1. 首选：纯 PCM 合成清脆三连升调和弦（880Hz → 1175Hz → 1568Hz，重复 2 轮共约 1.85 秒）
        if (playSynthesizedAlarmChime()) {
            return;
        }

        // 2. 降级：系统铃声
        try {
            Uri uri = resolveAlertSoundUri();
            if (uri != null) {
                Ringtone ringtone = RingtoneManager.getRingtone(appContext, uri);
                if (ringtone != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        ringtone.setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build());
                    }
                    ringtone.play();
                    new Handler(Looper.getMainLooper()).postDelayed(() -> {
                        try {
                            if (ringtone.isPlaying()) {
                                ringtone.stop();
                            }
                        } catch (Throwable ignored) {
                            // 忽略停止异常
                        }
                    }, 2200L);
                    return;
                }
            }
        } catch (Throwable ignored) {
            // 降级为内置蜂鸣三连音
        }

        // 3. 兜底：使用 Android 原生 ToneGenerator 在闹钟声道发出清脆双滴声
        try {
            ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_ALARM, 90);
            Handler mainHandler = new Handler(Looper.getMainLooper());
            tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 320);
            mainHandler.postDelayed(() -> {
                try {
                    tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 320);
                } catch (Throwable ignored) {
                    // 忽略
                }
            }, 460L);
            mainHandler.postDelayed(() -> {
                try {
                    tg.release();
                } catch (Throwable ignored) {
                    // 忽略
                }
            }, 1300L);
        } catch (Throwable ignored) {
            // 忽略设备无音频输出能力
        }
    }

    /** 用纯 Java PCM 合成两轮清脆三连响铃（USAGE_ALARM 闹钟声道）并在独立线程播完自动释放 */
    private static boolean playSynthesizedAlarmChime() {
        try {
            final int sampleRate = 22050;
            final double totalSec = 1.85;
            final int totalSamples = (int) (sampleRate * totalSec);
            final short[] pcm = new short[totalSamples];

            // 两轮清脆升调提示音：叮(880Hz)-叮(1175Hz)-叮(1568Hz)
            final double[] starts = new double[]{0.00, 0.19, 0.38, 0.92, 1.11, 1.30};
            final double[] freqs = new double[]{880.0, 1174.66, 1567.98, 880.0, 1174.66, 1567.98};
            final double[] durs = new double[]{0.15, 0.15, 0.34, 0.15, 0.15, 0.42};

            for (int n = 0; n < starts.length; n++) {
                int sIdx = (int) (starts[n] * sampleRate);
                int len = (int) (durs[n] * sampleRate);
                double f = freqs[n];
                for (int i = 0; i < len && (sIdx + i) < totalSamples; i++) {
                    double t = (double) i / sampleRate;
                    double progress = (double) i / len;
                    // 快速起音 + 自然指数衰减（防止爆音且清脆悦耳）
                    double attack = Math.min(1.0, i / (sampleRate * 0.008));
                    double decay = Math.exp(-progress * 3.2);
                    double env = attack * decay;
                    double wave = Math.sin(2.0 * Math.PI * f * t) * 0.72
                            + Math.sin(2.0 * Math.PI * (f * 2.0) * t) * 0.18;
                    int val = (int) Math.round(pcm[sIdx + i] + wave * env * 27000.0);
                    if (val > Short.MAX_VALUE) val = Short.MAX_VALUE;
                    if (val < Short.MIN_VALUE) val = Short.MIN_VALUE;
                    pcm[sIdx + i] = (short) val;
                }
            }

            final AudioTrack track = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build())
                    .setAudioFormat(new AudioFormat.Builder()
                            .setSampleRate(sampleRate)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                    .setBufferSizeInBytes(totalSamples * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build();

            track.write(pcm, 0, totalSamples);
            track.play();

            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try {
                    if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                        track.stop();
                    }
                } catch (Throwable ignored) {
                    // 忽略
                }
                try {
                    track.release();
                } catch (Throwable ignored) {
                    // 忽略
                }
            }, 2200L);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** 创建高优先级闹钟响铃渠道（Android 8+ 抬头横幅 + 锁屏公开 + 闹钟声道 + 震动 + 绕过勿扰） */
    public static void ensureDoneChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(DONE_CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
                DONE_CHANNEL_ID,
                "健身倒计时到点响铃（高优）",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("组间休息结束时的锁屏唤醒、悬浮横幅、闹钟提示音与震动");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        channel.setVibrationPattern(VIBRATION_PATTERN);
        channel.enableLights(true);
        channel.setBypassDnd(true);

        Uri soundUri = resolveAlertSoundUri();
        if (soundUri != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            channel.setSound(soundUri, attrs);
        }
        nm.createNotificationChannel(channel);
    }

    /** 检查高优先级到点响铃渠道是否被系统/用户降级为无弹窗或关闭 */
    public static boolean isDoneChannelDegraded(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;
        ensureDoneChannel(nm);
        NotificationChannel ch = nm.getNotificationChannel(DONE_CHANNEL_ID);
        if (ch == null) return false;
        return ch.getImportance() < NotificationManager.IMPORTANCE_HIGH;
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

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationAttributes attrs = new VibrationAttributes.Builder()
                        .setUsage(VibrationAttributes.USAGE_ALARM)
                        .build();
                vibrator.vibrate(VibrationEffect.createWaveform(VIBRATION_PATTERN, -1), attrs);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                //noinspection deprecation
                vibrator.vibrate(VibrationEffect.createWaveform(VIBRATION_PATTERN, -1), attrs);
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
