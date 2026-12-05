package com.weilizhe8.kejian;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Pattern;

public final class TodayWidget extends AppWidgetProvider {
    private static final String PREFS = "today_review_widget";
    private static final String SNAPSHOT = "snapshot";
    private static final String READ_AT = "read_at";
    private static final long DAY = 86400000L;
    private static final long DUPLICATE_INTERVAL = 15 * 60000L;
    private static final int[] ROWS = {R.id.widget_task1, R.id.widget_task2, R.id.widget_task3,
            R.id.widget_task4, R.id.widget_task5};
    private static final Pattern ISO_DATE = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");

    private static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context)
                .getAppWidgetIds(new ComponentName(context, TodayWidget.class));
    }

    static boolean isPlaced(Context context) {
        return ids(context).length != 0;
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void clearSnapshot(Context context) {
        SharedPreferences prefs = preferences(context);
        if (!prefs.contains(SNAPSHOT)) return;
        prefs.edit().clear().apply();
        refresh(context, AppWidgetManager.getInstance(context), ids(context));
    }

    static void saveSnapshot(Context context, String json) {
        int[] widgets = ids(context);
        if (widgets.length == 0 || json == null || json.length() > 500000) return;
        final String snapshot;
        try {
            snapshot = validated(new JSONObject(json)).toString();
        } catch (JSONException | IllegalArgumentException | ParseException invalid) {
            return;
        }
        SharedPreferences prefs = preferences(context);
        long now = System.currentTimeMillis();
        long last = prefs.getLong(READ_AT, 0);
        if (now >= last && now - last < DUPLICATE_INTERVAL && snapshot.equals(prefs.getString(SNAPSHOT, ""))) return;
        prefs.edit().putString(SNAPSHOT, snapshot).putLong(READ_AT, now).apply();
        refresh(context, AppWidgetManager.getInstance(context), widgets);
    }

    private static String requiredString(JSONObject object, String key) throws JSONException {
        Object value = object.get(key);
        if (!(value instanceof String)) throw new JSONException(key);
        return (String) value;
    }

    private static long dayNumber(String key, SimpleDateFormat utc) throws ParseException {
        if (!ISO_DATE.matcher(key).matches()) throw new IllegalArgumentException("date");
        return utc.parse(key).getTime() / DAY;
    }

    // Only the title, local calendar date and completion flag cross into widget storage.
    private static JSONObject validated(JSONObject input) throws JSONException, ParseException {
        SimpleDateFormat utc = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        utc.setLenient(false);
        String from = requiredString(input, "from");
        String through = requiredString(input, "through");
        long span = dayNumber(through, utc) - dayNumber(from, utc);
        if (span < 0 || span > 61) throw new IllegalArgumentException("window");
        JSONArray incoming = input.getJSONArray("tasks");
        if (incoming.length() > 1500) throw new IllegalArgumentException("task count");
        JSONArray tasks = new JSONArray();
        for (int i = 0; i < incoming.length(); i++) {
            JSONObject task = incoming.getJSONObject(i);
            String date = requiredString(task, "date");
            dayNumber(date, utc);
            String title = requiredString(task, "title").replace('\n', ' ').replace('\r', ' ').trim();
            Object done = task.get("done");
            if (date.compareTo(from) < 0 || date.compareTo(through) > 0 || title.isEmpty() || !(done instanceof Boolean)) {
                throw new IllegalArgumentException("task");
            }
            if (title.codePointCount(0, title.length()) > 180) {
                title = title.substring(0, title.offsetByCodePoints(0, 179)) + "…";
            }
            tasks.put(new JSONObject().put("date", date).put("title", title).put("done", done));
        }
        return new JSONObject().put("from", from).put("through", through).put("tasks", tasks);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] widgets) {
        refresh(context, manager, widgets);
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int widget, Bundle options) {
        refresh(context, manager, new int[]{widget});
    }

    @Override public void onDisabled(Context context) {
        preferences(context).edit().clear().apply();
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_DATE_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)) {
            refresh(context, AppWidgetManager.getInstance(context), ids(context));
        } else {
            super.onReceive(context, intent);
        }
    }

    private static int rowLimit(Context context, Bundle options) {
        boolean landscape = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        String key = landscape ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT;
        int height = options.getInt(key, 110);
        float scale = context.getResources().getConfiguration().fontScale;
        // Reserve padding, header, count and footer before placing task lines.
        int available = Math.round((height - 22 - 57 * scale) / (19 * scale));
        return Math.max(1, Math.min(ROWS.length, available));
    }

    private static void refresh(Context context, AppWidgetManager manager, int[] widgets) {
        if (widgets.length == 0) return;
        SharedPreferences prefs = preferences(context);
        Date now = new Date();
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now);
        String label = new SimpleDateFormat("M月d日", Locale.CHINA).format(now);
        long read = prefs.getLong(READ_AT, 0);
        List<String> pending = new ArrayList<>();
        List<String> finished = new ArrayList<>();
        boolean covered = false;
        if (prefs.contains(SNAPSHOT)) {
            try {
                JSONObject data = new JSONObject(prefs.getString(SNAPSHOT, ""));
                covered = data.getString("from").compareTo(today) <= 0 && data.getString("through").compareTo(today) >= 0;
                JSONArray rows = data.getJSONArray("tasks");
                for (int i = 0; covered && i < rows.length(); i++) {
                    JSONObject row = rows.getJSONObject(i);
                    if (!today.equals(row.getString("date"))) continue;
                    (row.getBoolean("done") ? finished : pending).add(row.getString("title"));
                }
            } catch (JSONException malformed) {
                covered = false;
                pending.clear();
                finished.clear();
            }
        }
        int total = pending.size() + finished.size();
        Intent open = new Intent(context, MainActivity.class).setAction("com.weilizhe8.kejian.DESK")
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent click = PendingIntent.getActivity(context, 1, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String readTime = "";
        if (read > 0) {
            Date stamp = new Date(read);
            boolean readToday = today.equals(new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(stamp));
            String format = readToday ? "HH:mm" : "M/d HH:mm";
            readTime = context.getString(R.string.widget_checked, new SimpleDateFormat(format, Locale.CHINA).format(stamp));
        }
        for (int widget : widgets) {
            RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.today_widget);
            view.setOnClickPendingIntent(R.id.widget_root, click);
            view.setTextViewText(R.id.widget_date, label);
            String summary;
            if (!covered) {
                summary = context.getString(read == 0 ? R.string.widget_initial : R.string.widget_expired);
            } else if (total == 0) {
                summary = context.getString(R.string.widget_empty);
            } else if (pending.isEmpty()) {
                summary = context.getString(R.string.widget_finished, total);
            } else {
                summary = context.getString(R.string.widget_progress, finished.size(), total);
            }
            view.setTextViewText(R.id.widget_summary, summary);
            int show = Math.min(total, rowLimit(context, manager.getAppWidgetOptions(widget)));
            for (int index = 0; index < ROWS.length; index++) {
                int row = ROWS[index];
                boolean visible = covered && index < show;
                view.setViewVisibility(row, visible ? View.VISIBLE : View.GONE);
                if (visible) {
                    boolean done = index >= pending.size();
                    String task = done ? finished.get(index - pending.size()) : pending.get(index);
                    view.setTextViewText(row, (done ? "✓  " : "•  ") + task);
                    view.setTextColor(row, context.getColor(done ? R.color.muted : R.color.ink));
                }
            }
            String footer = readTime;
            if (covered && total > show) {
                String extra = context.getString(R.string.widget_more, total - show);
                footer = context.getString(R.string.widget_foot, extra, readTime);
            }
            view.setTextViewText(R.id.widget_foot, footer);
            view.setViewVisibility(R.id.widget_foot, footer.isEmpty() ? View.GONE : View.VISIBLE);
            manager.updateAppWidget(widget, view);
        }
    }
}
