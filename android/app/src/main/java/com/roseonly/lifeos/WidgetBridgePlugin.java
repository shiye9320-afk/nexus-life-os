package com.roseonly.lifeos;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

/**
 * Roseonly💐 桌面小组件 & 每日未复盘多次提醒统一原生桥接插件
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    @PluginMethod
    public void syncSnapshot(PluginCall call) {
        Context context = getContext();
        String dateKey = call.getString("dateKey", WidgetStateStore.todayDateKey());
        int waterMl = call.getInt("waterMl", 0);
        int waterGoalMl = call.getInt("waterGoalMl", 1800);
        int tasksDone = call.getInt("tasksDone", 0);
        int tasksTotal = call.getInt("tasksTotal", 0);
        String nextTaskTime = call.getString("nextTaskTime", "今日");
        String nextTaskTitle = call.getString("nextTaskTitle", "点此安排今日重点任务");
        String tasksJson = call.getString("tasksJson", "[]");
        int streakDays = call.getInt("streakDays", 0);
        boolean reviewDone = Boolean.TRUE.equals(call.getBoolean("reviewDone", false));
        String accountDbName = call.getString("accountDbName", "nexus-life-os");

        WidgetStateStore.saveSnapshotFromApp(
                context,
                dateKey,
                waterMl,
                waterGoalMl,
                tasksDone,
                tasksTotal,
                nextTaskTime,
                nextTaskTitle,
                tasksJson,
                streakDays,
                reviewDone,
                accountDbName
        );

        // 同步更新未复盘多次提醒引擎（写完今日复盘立刻停推，未写则确保今日闹钟就位）
        ReviewReminderReceiver.syncReviewedState(context, dateKey, reviewDone);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("nextReviewAlarmAt", ReviewReminderReceiver.getNextAlarmAt(context));
        call.resolve(ret);
    }

    @PluginMethod
    public void drainPendingWaterLogs(PluginCall call) {
        String rawJson = WidgetStateStore.drainPendingWaterLogsJson(getContext());
        JSObject ret = new JSObject();
        try {
            JSONArray arr = new JSONArray(rawJson);
            ret.put("logs", new JSArray(arr.toString()));
        } catch (Throwable ignored) {
            ret.put("logs", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPinWidget(PluginCall call) {
        Context context = getContext();
        String size = call.getString("size", "4x2");
        JSObject ret = new JSObject();

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            ret.put("supported", false);
            ret.put("requested", false);
            call.resolve(ret);
            return;
        }

        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) {
            ret.put("supported", false);
            ret.put("requested", false);
            call.resolve(ret);
            return;
        }

        Class<?> providerCls = "2x2".equals(size)
                ? RoseonlyWidget2x2Provider.class
                : RoseonlyWidget4x2Provider.class;
        ComponentName provider = new ComponentName(context, providerCls);

        boolean requested = false;
        try {
            requested = mgr.requestPinAppWidget(provider, null, null);
        } catch (Throwable ignored) {
            requested = false;
        }

        ret.put("supported", true);
        ret.put("requested", requested);
        call.resolve(ret);
    }

    @PluginMethod
    public void getReviewReminderConfig(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();
        ret.put("enabled", ReviewReminderReceiver.isEnabled(context));
        ret.put("timesCsv", ReviewReminderReceiver.getTimesCsv(context));
        ret.put("nextAlarmAt", ReviewReminderReceiver.getNextAlarmAt(context));
        ret.put("lastReviewedDate", ReviewReminderReceiver.getLastReviewedDate(context));
        ret.put("notificationsEnabled", NotificationManagerCompat.from(context).areNotificationsEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void setReviewReminderConfig(PluginCall call) {
        Context context = getContext();
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        String timesCsv = call.getString("timesCsv", ReviewReminderReceiver.DEFAULT_TIMES_CSV);
        long nextAt = ReviewReminderReceiver.updateConfig(context, enabled, timesCsv);

        JSObject ret = new JSObject();
        ret.put("enabled", ReviewReminderReceiver.isEnabled(context));
        ret.put("timesCsv", ReviewReminderReceiver.getTimesCsv(context));
        ret.put("nextAlarmAt", nextAt);
        ret.put("notificationsEnabled", NotificationManagerCompat.from(context).areNotificationsEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void testReviewReminder(PluginCall call) {
        Context context = getContext();
        ReviewReminderReceiver.sendTestNudge(context);
        JSObject ret = new JSObject();
        ret.put("sent", true);
        ret.put("notificationsEnabled", NotificationManagerCompat.from(context).areNotificationsEnabled());
        call.resolve(ret);
    }
}
