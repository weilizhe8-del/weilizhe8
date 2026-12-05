package com.weilizhe8.kejian;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import java.net.URI;

/** Copies only review titles, dates and checkmarks from the authenticated workbench. */
final class WidgetSnapshotReader {
    private final Context context;
    private final WebView web;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final String reader;
    private boolean active;
    private boolean synced;
    private int navigation;
    private long lastApplied;
    private long request;

    WidgetSnapshotReader(WebView web) {
        this.web = web;
        this.context = web.getContext().getApplicationContext();
        reader = WorkbenchAssets.text(context, R.raw.widget_snapshot);
    }

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            if (!active || !TodayWidget.isPlaced(context)) return;
            capture();
            handler.postDelayed(this, 8000);
        }
    };
    private final Runnable afterTap = this::capture;

    void resume() {
        active = true;
        handler.removeCallbacks(poll);
        handler.post(poll);
    }

    void pause() {
        active = false;
        handler.removeCallbacksAndMessages(null);
        capture();
    }

    void stop() {
        active = false;
        navigation++;
        handler.removeCallbacksAndMessages(null);
    }

    void tapped() {
        if (!active || !TodayWidget.isPlaced(context)) return;
        handler.removeCallbacks(afterTap);
        handler.postDelayed(afterTap, 200);
    }

    void navigating(String raw) {
        navigation++;
        synced = false;
        URI address = WorkspaceLinks.webAddress(raw);
        if (WorkspaceLinks.isTrusted(address) && !WorkspaceLinks.isSite(address)) {
            TodayWidget.clearSnapshot(context);
        }
    }

    private boolean onWorkbench() {
        URI address = WorkspaceLinks.webAddress(web.getUrl());
        return WorkspaceLinks.isSite(address) && "/".equals(address.getPath());
    }

    void capture() {
        if (!TodayWidget.isPlaced(context) || !onWorkbench()) return;
        final int page = navigation;
        final long call = ++request;
        web.evaluateJavascript(reader + "(" + synced + ")", value -> {
            if (page != navigation || call <= lastApplied || !onWorkbench()) return;
            if ("\"sign-in\"".equals(value)) {
                synced = false;
                lastApplied = call;
                TodayWidget.clearSnapshot(context);
            } else if (value != null && value.startsWith("{")) {
                synced = true;
                lastApplied = call;
                TodayWidget.saveSnapshot(context, value);
            }
        });
    }
}
