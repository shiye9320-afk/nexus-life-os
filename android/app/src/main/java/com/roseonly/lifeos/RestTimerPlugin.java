package com.roseonly.lifeos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Roseonly💐 组间倒计时原生 Capacitor 插件（v1.6.2 四重必响增强版）：
 * 提供启动状态栏实时倒数 + 真闹钟双保险、取消、同步状态、电池优化白名单一键放行、
 * 精确闹钟授权与高优通知渠道直达能力。
 */
@CapacitorPlugin(
        name = "RestTimer",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = {Manifest.permission.POST_NOTIFICATIONS}
                )
        }
)
public class RestTimerPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        Context context = getContext();
        int totalSec = Math.max(5, call.getInt("totalSec", 60));
        long endAt = call.getLong("endAt", System.currentTimeMillis() + totalSec * 1000L);
        String label = call.getString("label", "组间休息");
        if (label == null || label.trim().isEmpty()) {
            label = "组间休息";
        }

        // 确保全新 v3 闹钟级响铃渠道已建好
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            RestAlarmReceiver.ensureDoneChannel(nm);
        }

        RestAlarmReceiver.saveRunningState(context, endAt, totalSec, label);
        String alarmMode = RestAlarmReceiver.scheduleAlarm(context, endAt, totalSec, label);
        boolean alarmOk = !"failed".equals(alarmMode);

        boolean serviceOk = false;
        String serviceError = "";
        try {
            RestTimerService.start(context, endAt, totalSec, label);
            serviceOk = true;
        } catch (Throwable e) {
            serviceOk = false;
            serviceError = e.getClass().getSimpleName();
        }

        JSObject ret = new JSObject();
        ret.put("alarmScheduled", alarmOk);
        ret.put("alarmMode", alarmMode);
        ret.put("foregroundRunning", serviceOk);
        ret.put("serviceError", serviceError);
        ret.put("notificationsEnabled", areNotificationsEnabled(context));
        ret.put("doneChannelDegraded", RestAlarmReceiver.isDoneChannelDegraded(context));
        ret.put("exactAlarmAllowed", canScheduleExactAlarms(context));
        ret.put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizations(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        RestAlarmReceiver.cancelAll(getContext(), false);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void finishFromFrontend(PluginCall call) {
        long endAt = call.getLong("endAt", 0L);
        RestAlarmReceiver.markFinishedFromFrontend(getContext(), endAt);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
                RestAlarmReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
        );
        long activeEndAt = prefs.getLong(RestAlarmReceiver.KEY_ACTIVE_END_AT, 0L);
        int activeTotalSec = prefs.getInt(RestAlarmReceiver.KEY_ACTIVE_TOTAL_SEC, 60);
        String activeLabel = prefs.getString(RestAlarmReceiver.KEY_ACTIVE_LABEL, "组间休息");
        long firedEndAt = prefs.getLong(RestAlarmReceiver.KEY_FIRED_END_AT, 0L);
        String status = prefs.getString(RestAlarmReceiver.KEY_STATUS, "idle");
        String pendingRoute = RestAlarmReceiver.consumePendingRoute(context);

        JSObject ret = new JSObject();
        ret.put("status", status);
        ret.put("activeEndAt", activeEndAt);
        ret.put("activeTotalSec", activeTotalSec);
        ret.put("activeLabel", activeLabel);
        ret.put("firedEndAt", firedEndAt);
        ret.put("pendingRoute", pendingRoute);
        ret.put("notificationsEnabled", areNotificationsEnabled(context));
        ret.put("doneChannelDegraded", RestAlarmReceiver.isDoneChannelDegraded(context));
        ret.put("exactAlarmAllowed", canScheduleExactAlarms(context));
        ret.put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizations(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void checkStatus(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();
        ret.put("notificationsEnabled", areNotificationsEnabled(context));
        ret.put("doneChannelDegraded", RestAlarmReceiver.isDoneChannelDegraded(context));
        ret.put("exactAlarmAllowed", canScheduleExactAlarms(context));
        ret.put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizations(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("granted", areNotificationsEnabled(context));
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", areNotificationsEnabled(context));
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "onNotificationPermResult");
    }

    @PermissionCallback
    private void onNotificationPermResult(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", areNotificationsEnabled(getContext()));
        call.resolve(ret);
    }

    /** 一键弹窗申请系统「忽略电池优化 / 允许后台不受限制」（彻底破解 vivo/小米/OPPO 后台冻结） */
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || isIgnoringBatteryOptimizations(context)) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("alreadyIgnoring", true);
            call.resolve(ret);
            return;
        }

        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("alreadyIgnoring", false);
            call.resolve(ret);
            return;
        } catch (Throwable ignored) {
            // 个别 ROM 不支持直接弹窗时，降级跳转到电池优化列表或应用详情
        }

        try {
            Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(fallback);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("alreadyIgnoring", false);
            call.resolve(ret);
        } catch (Throwable e) {
            try {
                Intent appDetail = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                appDetail.setData(Uri.parse("package:" + context.getPackageName()));
                appDetail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(appDetail);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                ret.put("alreadyIgnoring", false);
                call.resolve(ret);
            } catch (Throwable e2) {
                call.reject("无法打开系统后台电池设置", e2.getMessage());
            }
        }
    }

    /** 直接跳转到本 App 的「健身倒计时到点响铃（高优）」具体通知渠道设置页 */
    @PluginMethod
    public void openAlarmChannelSettings(PluginCall call) {
        Context context = getContext();
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                RestAlarmReceiver.ensureDoneChannel(nm);
            }
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                intent.putExtra(Settings.EXTRA_CHANNEL_ID, RestAlarmReceiver.DONE_CHANNEL_ID);
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Throwable e) {
            // 降级到应用总通知设置
            openNotificationSettings(call);
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Throwable e) {
            call.reject("无法打开系统通知设置", e.getMessage());
        }
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Throwable e) {
            call.reject("无法打开系统闹钟权限设置", e.getMessage());
        }
    }

    private boolean areNotificationsEnabled(Context context) {
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    private boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private boolean isIgnoringBatteryOptimizations(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
    }
}
