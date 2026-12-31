package com.roseonly.lifeos;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 开机、覆盖升级、修改系统时间后自动恢复：
 * 1. 重新挂载每日未复盘多次提醒闹钟链；
 * 2. 刷新桌面上所有 Roseonly💐 小组件显示。
 */
public class BootCompletedReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            ReviewReminderReceiver.scheduleNext(context);
            WidgetStateStore.updateAllWidgets(context);
        }
    }
}
