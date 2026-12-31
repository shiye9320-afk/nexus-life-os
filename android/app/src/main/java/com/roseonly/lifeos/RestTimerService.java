package com.roseonly.lifeos;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 健身组间实时倒计时前台服务（v1.6.3 抗墓碑冻结终极必响版）：
 * 1. 使用 FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK + 静态全 0 静音 AudioTrack（不抢音乐焦点、零噪音），
 *    让系统 AudioFlinger 保持极短期的活跃输出流，从内核层免疫 vivo OriginOS / 小米 / OPPO 后台墓碑冻结；
 * 2. 倒计时期间同步持有安全限时 PARTIAL_WAKE_LOCK（上限 6 分钟），到点或取消立即释放；
 * 3. 使用独立高优线程基于 SystemClock.elapsedRealtime() 精准守护，绝不受主线程 Looper 挂起影响，
 *    到点 30ms 内立刻停止静音流并触发闹钟声道三连响铃 + 强震 + 亮屏弹窗；
 * 4. 通知自带 setTimeoutAfter 自动过期保护，彻底杜绝通知栏出现 -00:03 等负数倒计时。
 */
public class RestTimerService extends Service {

    public static final String ONGOING_CHANNEL_ID = "roseonly_rest_ongoing_v2";
    public static final int ONGOING_NOTIFICATION_ID = 202601;
    private static final int CANCEL_REQUEST_CODE = 202621;
    private static final long MAX_WAKE_LOCK_MS = 6L * 60L * 1000L;

    private PowerManager.WakeLock timerWakeLock;
    private AudioTrack silentKeepAliveTrack;
    private Thread watchdogThread;
    private volatile boolean watchdogRunning = false;
    private volatile long activeSessionToken = 0L;

    public static void start(Context context, long endAt, int totalSec, String label) {
        Intent intent = new Intent(context, RestTimerService.class);
        intent.putExtra(RestAlarmReceiver.EXTRA_END_AT, endAt);
        intent.putExtra(RestAlarmReceiver.EXTRA_TOTAL_SEC, totalSec);
        intent.putExtra(RestAlarmReceiver.EXTRA_LABEL, label);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void stop(Context context) {
        try {
            Intent intent = new Intent(context, RestTimerService.class);
            context.stopService(intent);
        } catch (Throwable ignored) {
            // 忽略服务未运行时的停止异常
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        final long endAt = intent.getLongExtra(RestAlarmReceiver.EXTRA_END_AT, 0L);
        final int totalSec = intent.getIntExtra(RestAlarmReceiver.EXTRA_TOTAL_SEC, 60);
        String rawLabel = intent.getStringExtra(RestAlarmReceiver.EXTRA_LABEL);
        final String label = (rawLabel == null || rawLabel.trim().isEmpty()) ? "组间休息" : rawLabel;

        long now = System.currentTimeMillis();
        long remainMs = endAt - now;
        if (remainMs <= 80L) {
            RestAlarmReceiver.fireFinishAlert(getApplicationContext(), endAt, totalSec, label);
            stopSelf();
            return START_NOT_STICKY;
        }

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            ensureOngoingChannel(nm);
            nm.cancel(RestAlarmReceiver.DONE_NOTIFICATION_ID);
        }

        Notification notification = buildOngoingNotification(endAt, remainMs, totalSec, label);
        startForegroundCompat(notification);

        acquireShortWakeLock(remainMs);
        startSilentKeepAliveTrack();
        startElapsedWatchdog(endAt, remainMs, totalSec, label);

        return START_REDELIVER_INTENT;
    }

    private void startForegroundCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        ONGOING_NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
                return;
            }
        } catch (Throwable ignored) {
            // 极端设备回退 specialUse 或普通前台服务
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                        ONGOING_NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
                return;
            }
        } catch (Throwable ignored) {
            // 继续兜底
        }
        startForeground(ONGOING_NOTIFICATION_ID, notification);
    }

    /**
     * 启动极轻量静态零音量 AudioTrack（仅在倒计时运行的数十秒内活跃，绝不申请音频焦点、不打断音乐）：
     * 使系统 AudioFlinger 保持合法音频播放会话，彻底免疫国产 ROM 后台墓碑冻结。
     */
    private synchronized void startSilentKeepAliveTrack() {
        stopSilentKeepAliveTrack();
        try {
            int sampleRate = 8000;
            int frames = sampleRate; // 1 秒全零静音缓冲，硬件循环零 CPU 占用
            short[] silence = new short[frames];
            int bufferBytes = frames * 2;

            AudioTrack track = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build())
                    .setAudioFormat(new AudioFormat.Builder()
                            .setSampleRate(sampleRate)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                    .setBufferSizeInBytes(bufferBytes)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build();

            track.write(silence, 0, frames);
            track.setLoopPoints(0, frames, -1);
            track.setVolume(0.0f);
            track.play();
            silentKeepAliveTrack = track;
        } catch (Throwable ignored) {
            silentKeepAliveTrack = null;
        }
    }

    private synchronized void stopSilentKeepAliveTrack() {
        if (silentKeepAliveTrack != null) {
            try {
                if (silentKeepAliveTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                    silentKeepAliveTrack.stop();
                }
            } catch (Throwable ignored) {
                // 忽略停止异常
            }
            try {
                silentKeepAliveTrack.release();
            } catch (Throwable ignored) {
                // 忽略释放异常
            }
            silentKeepAliveTrack = null;
        }
    }

    /** 仅在短时组间休息倒计时期间申请限时 CPU 唤醒锁，到点或销毁立即释放 */
    private synchronized void acquireShortWakeLock(long remainMs) {
        releaseTimerWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                long timeoutMs = Math.min(Math.max(remainMs + 6000L, 12000L), MAX_WAKE_LOCK_MS);
                timerWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "roseonly:rest_timer_running");
                timerWakeLock.setReferenceCounted(false);
                timerWakeLock.acquire(timeoutMs);
            }
        } catch (Throwable ignored) {
            // 忽略异常
        }
    }

    private synchronized void releaseTimerWakeLock() {
        if (timerWakeLock != null) {
            try {
                if (timerWakeLock.isHeld()) {
                    timerWakeLock.release();
                }
            } catch (Throwable ignored) {
                // 忽略
            }
            timerWakeLock = null;
        }
    }

    /** 独立线程基于 SystemClock.elapsedRealtime 单调时钟精确守秒，不受主线程与系统校时干扰 */
    private synchronized void startElapsedWatchdog(
            final long targetEndAt,
            final long initialRemainMs,
            final int totalSec,
            final String label
    ) {
        stopWatchdogThread();
        final long sessionToken = ++activeSessionToken;
        final long targetElapsed = SystemClock.elapsedRealtime() + initialRemainMs;
        watchdogRunning = true;

        watchdogThread = new Thread(() -> {
            while (watchdogRunning && activeSessionToken == sessionToken) {
                long remainElapsed = targetElapsed - SystemClock.elapsedRealtime();
                long remainWall = targetEndAt - System.currentTimeMillis();
                long remain = Math.min(remainElapsed, remainWall);
                if (remain <= 40L) {
                    // 精确到点：先停静音保活流，再触发闹钟声道响铃 + 强震 + 亮屏弹窗
                    stopSilentKeepAliveTrack();
                    releaseTimerWakeLock();
                    RestAlarmReceiver.fireFinishAlert(
                            getApplicationContext(),
                            targetEndAt,
                            totalSec,
                            label
                    );
                    stopSelf();
                    return;
                }
                try {
                    Thread.sleep(Math.min(250L, Math.max(25L, remain)));
                } catch (InterruptedException ie) {
                    if (!watchdogRunning || activeSessionToken != sessionToken) {
                        return;
                    }
                }
            }
        }, "roseonly-rest-watchdog");
        watchdogThread.setPriority(Thread.MAX_PRIORITY);
        watchdogThread.start();
    }

    private synchronized void stopWatchdogThread() {
        watchdogRunning = false;
        activeSessionToken++;
        if (watchdogThread != null) {
            watchdogThread.interrupt();
            watchdogThread = null;
        }
    }

    private Notification buildOngoingNotification(long endAt, long remainMs, int totalSec, String label) {
        PendingIntent openIntent = RestAlarmReceiver.buildOpenWorkoutPendingIntent(
                this,
                ONGOING_NOTIFICATION_ID
        );

        Intent cancelIntent = new Intent(this, RestAlarmReceiver.class);
        cancelIntent.setAction(RestAlarmReceiver.ACTION_CANCEL_TIMER);
        PendingIntent cancelPi = PendingIntent.getBroadcast(
                this,
                CANCEL_REQUEST_CODE,
                cancelIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String endClockText = new SimpleDateFormat("HH:mm:ss", Locale.getDefault())
                .format(new Date(endAt));

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, ONGOING_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_roseonly)
                .setContentTitle("⏱️ " + label + " · 实时倒计时")
                .setContentText("共 " + totalSec + " 秒 · 预计 " + endClockText + " 响铃提醒")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setShowWhen(true)
                .setWhen(endAt)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                // 到点自动过期销毁，从根源上杜绝通知中心停留并显示 -00:03 等负数
                .setTimeoutAfter(Math.max(1500L, remainMs + 800L))
                .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setContentIntent(openIntent)
                .addAction(0, "取消倒计时", cancelPi);

        return builder.build();
    }

    private void ensureOngoingChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(ONGOING_CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
                ONGOING_CHANNEL_ID,
                "健身实时倒计时状态栏",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription("在状态栏顶部与锁屏首屏实时显示组间休息剩余秒数（静音不打扰）");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        nm.createNotificationChannel(channel);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // 用户划掉后台任务卡片时，系统真闹钟（AlarmManager.setAlarmClock）仍留在系统底层准点唤醒
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        stopWatchdogThread();
        stopSilentKeepAliveTrack();
        releaseTimerWakeLock();
        super.onDestroy();
    }
}
