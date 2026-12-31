package com.roseonly.lifeos;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/**
 * Roseonly💐 2×2 迷你速点桌面小组件 Provider
 */
public class RoseonlyWidget2x2Provider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        super.onUpdate(context, appWidgetManager, appWidgetIds);
        WidgetStateStore.updateAllWidgets(context);
    }
}
