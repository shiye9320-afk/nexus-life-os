package com.roseonly.lifeos;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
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
 * Roseonly💐 组间倒计时原生 Capacitor 插件：
 * 提供启动状态栏实时倒数 + 真闹钟双保险、取消、同步状态、打开系统通知/闹钟设置页能力。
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

        // 先确保高优先级响铃渠道已建好
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            RestAlarmReceiver.ensureDoneChannel(nm);
        }

        RestAlarmReceiver.saveRunningState(context, endAt, totalSec, label);
        boolean alarmOk = RestAlarmReceiver.scheduleAlarm(context, endAt, totalSec, label);

        boolean serviceOk = false;
        try {
            RestTimerService.start(context, endAt, totalSec, label);
            serviceOk = true;
        } catch (Throwable ignored) {
            // 极少数 ROM 若禁止后台拉起前台服务，仍有系统级真闹钟兜底准点响铃
            serviceOk = false;
        }

        JSObject ret = new JSObject();
        ret.put("alarmScheduled", alarmOk);
        ret.put("foregroundRunning", serviceOk);
        ret.put("notificationsEnabled", areNotificationsEnabled(context));
        ret.put("exactAlarmAllowed", canScheduleExactAlarms(context));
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
        ret.put("exactAlarmAllowed", canScheduleExactAlarms(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void checkStatus(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();
        ret.put("notificationsEnabled", areNotificationsEnabled(context));
        ret.put("exactAlarmAllowed", canScheduleExactAlarms(context));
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
}
