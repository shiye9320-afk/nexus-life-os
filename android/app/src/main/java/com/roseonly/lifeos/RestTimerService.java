package com.roseonly.lifeos;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 健身组间实时倒计时前台服务：
 * - 通过系统原生 Chronometer 倒计时通知，在状态栏与锁屏界面每秒实时走秒，切到微信或关闭屏幕也能直接查看剩余秒数；
 * - 通知栏附带「取消倒计时」按钮，随时一键关闭；
 * - 内置精确 Handler 与 RestAlarmReceiver 系统真闹钟形成双保险，确保准点响铃震动绝不延迟。
 */
public class RestTimerService extends Service {

    public static final String ONGOING_CHANNEL_ID = "roseonly_rest_ongoing_v2";
    public static final int ONGOING_NOTIFICATION_ID = 202601;
    private static final int CANCEL_REQUEST_CODE = 202621;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable finishRunnable;
    private long currentEndAt = 0L;
    private int currentTotalSec = 60;
    private String currentLabel = "组间休息";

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

        long endAt = intent.getLongExtra(RestAlarmReceiver.EXTRA_END_AT, 0L);
        int totalSec = intent.getIntExtra(RestAlarmReceiver.EXTRA_TOTAL_SEC, 60);
        String label = intent.getStringExtra(RestAlarmReceiver.EXTRA_LABEL);
        if (label == null || label.trim().isEmpty()) {
            label = "组间休息";
        }

        long now = System.currentTimeMillis();
        if (endAt <= now) {
            RestAlarmReceiver.fireFinishAlert(getApplicationContext(), endAt, totalSec, label);
            stopSelf();
            return START_NOT_STICKY;
        }

        currentEndAt = endAt;
        currentTotalSec = totalSec;
        currentLabel = label;

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            ensureOngoingChannel(nm);
            // 开启新一轮倒计时时，清掉上一轮残留的「已结束」横幅
            nm.cancel(RestAlarmReceiver.DONE_NOTIFICATION_ID);
        }

        Notification notification = buildOngoingNotification(endAt, totalSec, label);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                    ONGOING_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            );
        } else {
            startForeground(ONGOING_NOTIFICATION_ID, notification);
        }

        scheduleLocalFinishCheck(endAt - now);
        return START_REDELIVER_INTENT;
    }

    private void scheduleLocalFinishCheck(long delayMs) {
        if (finishRunnable != null) {
            handler.removeCallbacks(finishRunnable);
        }
        final long targetEndAt = currentEndAt;
        final int targetTotalSec = currentTotalSec;
        final String targetLabel = currentLabel;

        finishRunnable = () -> {
            RestAlarmReceiver.fireFinishAlert(
                    getApplicationContext(),
                    targetEndAt,
                    targetTotalSec,
                    targetLabel
            );
            stopSelf();
        };
        // 延迟毫秒与绝对时间同步，到点即响（与 AlarmManager 共用幂等锁防重复）
        handler.postDelayed(finishRunnable, Math.max(50L, delayMs));
    }

    private Notification buildOngoingNotification(long endAt, int totalSec, String label) {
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
        // 用户划掉后台任务卡片时，系统真闹钟（AlarmManager.setAlarmClock）仍留在系统底层准点唤醒；
        // 这里仅确保服务本身不被异常残留，不撤销系统闹钟。
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (finishRunnable != null) {
            handler.removeCallbacks(finishRunnable);
            finishRunnable = null;
        }
        super.onDestroy();
    }
}
