package com.roseonly.lifeos;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;

/**
 * Roseonly💐 4×2 全能自律桌面小组件 Provider
 * 同时承接 4×2 与 2×2 的桌面「+250ml 喝水」快捷广播，实现免开 App 即时记水与双组件联动。
 */
public class RoseonlyWidget4x2Provider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        super.onUpdate(context, appWidgetManager, appWidgetIds);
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
