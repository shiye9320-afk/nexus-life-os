package com.roseonly.lifeos;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

/**
 * Roseonly💐 安卓主入口 Activity：
 * - 在 super.onCreate 之前注册原生 RestTimerPlugin（符合 Capacitor 7 插件加载规范）；
 * - 响应状态栏倒计时/到点通知点击，冷启动与热切换均精准跳转至健身训练页。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RestTimerPlugin.class);
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(HapticsPlugin.class);
        super.onCreate(savedInstanceState);
        handleNotificationIntent(getIntent(), false);
        // 首次启动即确保每日未复盘多次提醒闹钟链处于激活就绪态
        ReviewReminderReceiver.scheduleNext(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent, true);
    }

    private void handleNotificationIntent(Intent intent, boolean tryImmediateJs) {
        if (intent == null) return;
        String route = intent.getStringExtra(RestAlarmReceiver.EXTRA_OPEN_ROUTE);
        if (route == null || route.trim().isEmpty()) return;

        // 清除 extra 避免横竖屏重建时重复跳转
        intent.removeExtra(RestAlarmReceiver.EXTRA_OPEN_ROUTE);
        RestAlarmReceiver.setPendingRoute(this, route);

        if (tryImmediateJs && this.bridge != null) {
            WebView webView = this.bridge.getWebView();
            if (webView != null) {
                final String safeRoute = route.replace("'", "");
                webView.post(() -> webView.evaluateJavascript(
                        "window.location.hash='" + safeRoute + "';",
                        null
                ));
            }
        }
    }
}
