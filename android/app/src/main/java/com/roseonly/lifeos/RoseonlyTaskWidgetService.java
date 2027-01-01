package com.roseonly.lifeos;

import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Roseonly💐 4×2 桌面小组件原生可滚动任务清单服务（RemoteViewsService）：
 * - 在手机桌面直接上下滑动查看今天全部任务，全文自动换行不截断；
 * - 未完成任务优先排在上方，当前进行中（NOW）条目电光蓝高亮，已完成项带删除线灰态；
 * - 点击任意条目直达 App 今日时间轴。
 */
public class RoseonlyTaskWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TaskListRemoteViewsFactory(getApplicationContext());
    }

    private static class TaskEntry {
        final String time;
        final String title;
        final boolean done;
        final boolean now;

        TaskEntry(String time, String title, boolean done, boolean now) {
            this.time = time;
            this.title = title;
            this.done = done;
            this.now = now;
        }
    }

    private static class TaskListRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private final List<TaskEntry> items = new ArrayList<>();

        TaskListRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            reload();
        }

        @Override
        public void onDataSetChanged() {
            reload();
        }

        private void reload() {
            items.clear();
            String raw = WidgetStateStore.getTodayTasksJson(context);
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    String title = obj.optString("title", "").trim();
                    if (title.isEmpty()) continue;
                    String time = obj.optString("time", "待办").trim();
                    if (time.isEmpty()) time = "待办";
                    boolean done = obj.optBoolean("done", false);
                    boolean now = obj.optBoolean("now", false);
                    items.add(new TaskEntry(time, title, done, now));
                }
            } catch (Throwable ignored) {
                // 解析失败保持空列表，由 emptyView 兜底展示
            }
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_roseonly_task_item);
            if (position < 0 || position >= items.size()) {
                return rv;
            }
            TaskEntry entry = items.get(position);

            rv.setTextViewText(R.id.w4_item_time, entry.time);
            rv.setTextViewText(R.id.w4_item_title, entry.title);

            if (entry.done) {
                rv.setTextViewText(R.id.w4_item_check, "✓");
                rv.setTextColor(R.id.w4_item_check, 0xFF1A56FF);
                rv.setInt(R.id.w4_item_time, "setBackgroundResource", R.drawable.widget_box_surface);
                rv.setTextColor(R.id.w4_item_time, 0xFF7A7A72);
                rv.setViewVisibility(R.id.w4_item_now, View.GONE);
                rv.setTextColor(R.id.w4_item_title, 0xFF8A8A82);
                rv.setInt(R.id.w4_item_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG | Paint.STRIKE_THRU_TEXT_FLAG);
            } else if (entry.now) {
                rv.setTextViewText(R.id.w4_item_check, "☐");
                rv.setTextColor(R.id.w4_item_check, 0xFF1A56FF);
                rv.setInt(R.id.w4_item_time, "setBackgroundResource", R.drawable.widget_box_blue);
                rv.setTextColor(R.id.w4_item_time, 0xFFFFFFFF);
                rv.setViewVisibility(R.id.w4_item_now, View.VISIBLE);
                rv.setTextColor(R.id.w4_item_title, 0xFF0A0A0A);
                rv.setInt(R.id.w4_item_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG);
            } else {
                rv.setTextViewText(R.id.w4_item_check, "☐");
                rv.setTextColor(R.id.w4_item_check, 0xFF0A0A0A);
                rv.setInt(R.id.w4_item_time, "setBackgroundResource", R.drawable.widget_box_black);
                rv.setTextColor(R.id.w4_item_time, 0xFFFFE600);
                rv.setViewVisibility(R.id.w4_item_now, View.GONE);
                rv.setTextColor(R.id.w4_item_title, 0xFF0A0A0A);
                rv.setInt(R.id.w4_item_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG);
            }

            Intent fillIn = new Intent();
            fillIn.putExtra(RestAlarmReceiver.EXTRA_OPEN_ROUTE, "#/");
            rv.setOnClickFillInIntent(R.id.w4_item_root, fillIn);
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
