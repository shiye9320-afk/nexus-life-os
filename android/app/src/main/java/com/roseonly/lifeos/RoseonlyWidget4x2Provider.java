package com.roseonly.lifeos;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/**
 * Roseonly💐 4×2 全能自律桌面小组件 Provider
 * - 同时承接 4×2 与 2×2 的桌面「+250ml 喝水」快捷广播；
 * - 响应桌面尺寸拖拽变化（可拉大至 4×3 / 4×4 展示更多完整任务行）。
 */
public class RoseonlyWidget4x2Provider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        super.onUpdate(context, appWidgetManager, appWidgetIds);
        WidgetStateStore.updateAllWidgets(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, Bundle newOptions) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        WidgetStateStore.updateAllWidgets(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (context == null || intent == null) return;
        if (WidgetStateStore.ACTION_ADD_WATER.equals(intent.getAction())) {
            WidgetStateStore.addWaterFromWidget(context, 250);
        }
    }
}
