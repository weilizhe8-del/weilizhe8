package com.weilizhe8.kejian;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.MotionEvent;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final int PICK_BACKUP = 10;
    private static final String ACTION_CALENDAR = "com.weilizhe8.kejian.CALENDAR";
    private static final String ACTION_DESK = "com.weilizhe8.kejian.DESK";
    private WebView web;
    private WidgetSnapshotReader widget;
    private View failure;
    private ProgressBar progress;
    private String currentSection = WorkspaceLinks.DESK;
    private String requestedLanding;
    private boolean completingLogin;
    private boolean checkingDialogBack;
    private ValueCallback<Uri[]> selectedFiles;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        setContentView(R.layout.activity_main);
        applyWindowInsets(findViewById(R.id.root));
        web = findViewById(R.id.web);
        widget = new WidgetSnapshotReader(web);
        failure = findViewById(R.id.failure);
        progress = findViewById(R.id.progress);
        findViewById(R.id.retry).setOnClickListener(v -> {
            if (web == null) recreate();
            else loadSection(currentSection);
        });
        findViewById(R.id.open_browser).setOnClickListener(v -> openBrowser(currentSection));
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setBackgroundColor(getColor(R.color.desk_paper));
        web.setSaveEnabled(false);
        web.setWebViewClient(new Navigation());
        web.setWebChromeClient(new BrowserControls());
        web.setDownloadListener((url, agent, disposition, mime, size) -> explainDownload(url));
        String restore = savedState == null ? null : WorkspaceLinks.section(
                WorkspaceLinks.webAddress(savedState.getString("section")));
        loadSection(restore == null ? launchSection(getIntent()) : restore);
    }

    private void applyWindowInsets(View root) {
        Window window = getWindow();
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= 26) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            window.setNavigationBarColor(Color.TRANSPARENT);
        }
        window.setStatusBarColor(Color.TRANSPARENT);
        window.getDecorView().setSystemUiVisibility(flags);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets space = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(space.left, space.top, space.right, space.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        root.requestApplyInsets();
    }

    private String launchSection(Intent intent) {
        return ACTION_CALENDAR.equals(intent.getAction()) ? WorkspaceLinks.CALENDAR : WorkspaceLinks.DESK;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // Tapping the launcher after checking mail returns to the existing OTP form.
        if (ACTION_CALENDAR.equals(intent.getAction()) || ACTION_DESK.equals(intent.getAction())) {
            if (web == null) return;
            URI current = WorkspaceLinks.webAddress(web.getUrl());
            String destination = launchSection(intent);
            if (WorkspaceLinks.isTrusted(current) && (!WorkspaceLinks.isSite(current)
                    || current.getPath().startsWith("/cdn-cgi/access/"))) {
                currentSection = destination;
                requestedLanding = destination;
            } else {
                loadSection(destination);
            }
        }
    }

    private void loadSection(String section) {
        currentSection = section;
        requestedLanding = section;
        failure.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        progress.setVisibility(View.VISIBLE);
        web.loadUrl(section);
    }

    private void showFailure() {
        if (web != null) web.setVisibility(View.INVISIBLE);
        progress.setVisibility(View.GONE);
        failure.setVisibility(View.VISIBLE);
    }

    private void openBrowser(String raw) {
        URI address = WorkspaceLinks.webAddress(raw);
        if (address == null) return;
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(address.toASCIIString()));
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException missing) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_SHORT).show();
        }
    }

    private boolean route(String raw) {
        URI address = WorkspaceLinks.webAddress(raw);
        if (WorkspaceLinks.isTrusted(address)) return false;
        if (address != null) openBrowser(raw);
        return true;
    }

    private final class Navigation extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return false;
            return route(request.getUrl().toString());
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return route(url);
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (WorkspaceLinks.PREVIEW) return PreviewSite.read(getAssets(), request);
            // POST navigations do not always call shouldOverrideUrlLoading.
            if (request.isForMainFrame() && !WorkspaceLinks.isTrusted(
                    WorkspaceLinks.webAddress(request.getUrl().toString()))) {
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            return null;
        }

        @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
            widget.navigating(url);
            URI address = WorkspaceLinks.webAddress(url);
            if (WorkspaceLinks.isTrusted(address) && !WorkspaceLinks.isSite(address)) completingLogin = true;
            failure.setVisibility(View.GONE);
            view.setVisibility(View.VISIBLE);
            progress.setVisibility(View.VISIBLE);
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (failure.getVisibility() == View.VISIBLE) return;
            URI address = WorkspaceLinks.webAddress(url);
            boolean workspacePage = WorkspaceLinks.isLanding(address) || WorkspaceLinks.section(address) != null;
            if (!workspacePage) return;
            WorkbenchAssets.applyPhoneLayout(view, url);
            widget.capture();
            if (completingLogin) {
                // Back on the workbench should not revisit email verification pages.
                view.clearHistory();
                completingLogin = false;
            }
            String landing = requestedLanding;
            requestedLanding = null;
            if (landing != null && !landing.equals(url)) view.loadUrl(landing);
        }

        @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
            String section = WorkspaceLinks.section(WorkspaceLinks.webAddress(url));
            if (section != null) currentSection = section;
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showFailure();
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            widget.stop();
            widget = null;
            ((ViewGroup) view.getParent()).removeView(view);
            view.destroy();
            web = null;
            showFailure();
            return true;
        }
    }

    private final class BrowserControls extends WebChromeClient {
        @Override public void onProgressChanged(WebView view, int value) {
            progress.setProgress(value);
            progress.setVisibility(value < 100 && failure.getVisibility() != View.VISIBLE ? View.VISIBLE : View.GONE);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                FileChooserParams params) {
            if (!WorkspaceLinks.isSite(WorkspaceLinks.webAddress(view.getUrl()))) return false;
            finishPicker(null);
            selectedFiles = callback;
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*");
            try {
                startActivityForResult(pick, PICK_BACKUP);
            } catch (ActivityNotFoundException missing) {
                finishPicker(null);
                Toast.makeText(MainActivity.this, R.string.no_picker, Toast.LENGTH_SHORT).show();
            }
            return true;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_BACKUP) return;
        Uri document = result == RESULT_OK && data != null ? data.getData() : null;
        finishPicker(document != null && "content".equals(document.getScheme()) ? new Uri[]{document} : null);
    }

    private void finishPicker(Uri[] files) {
        if (selectedFiles != null) {
            selectedFiles.onReceiveValue(files);
            selectedFiles = null;
        }
    }

    private void explainDownload(String raw) {
        if (!WorkspaceLinks.isSite(WorkspaceLinks.webAddress(web.getUrl()))) return;
        boolean backup = raw != null && raw.startsWith("blob:" + WorkspaceLinks.ROOT);
        if (!backup && WorkspaceLinks.webAddress(raw) == null) return;
        new AlertDialog.Builder(this).setTitle(R.string.download_title)
                .setMessage(backup ? R.string.export_message : R.string.download_message)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.browser, (dialog, which) ->
                        openBrowser(backup ? WorkspaceLinks.ROOT + "#inbox" : raw)).show();
    }

    private void goBack() {
        if (checkingDialogBack) return;
        WebView view = web;
        URI page = view == null ? null : WorkspaceLinks.webAddress(view.getUrl());
        if (WorkspaceLinks.isSite(page) && "/".equals(page.getPath()) && failure.getVisibility() != View.VISIBLE) {
            checkingDialogBack = true;
            view.evaluateJavascript("(function(){"
                    + "if(location.origin+'/'!=='" + WorkspaceLinks.ROOT + "'||location.pathname!=='/')return false;"
                    + "const dialogs=document.querySelectorAll('dialog[open]');"
                    + "const dialog=dialogs[dialogs.length-1];if(!dialog)return false;"
                    + "if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();"
                    + "return true;})()", result -> {
                checkingDialogBack = false;
                if (web == view && !isFinishing() && !"true".equals(result)) navigateBack();
            });
        } else {
            navigateBack();
        }
    }

    private void navigateBack() {
        if (web != null && failure.getVisibility() != View.VISIBLE) {
            WebBackForwardList history = web.copyBackForwardList();
            URI current = WorkspaceLinks.webAddress(web.getUrl());
            for (int index = history.getCurrentIndex() - 1; index >= 0; index--) {
                URI previous = WorkspaceLinks.webAddress(history.getItemAtIndex(index).getUrl());
                if (!WorkspaceLinks.isTrusted(previous) || previous.equals(current)) continue;
                if (WorkspaceLinks.isSite(current) && (!WorkspaceLinks.isSite(previous)
                        || previous.getPath().startsWith("/cdn-cgi/") || WorkspaceLinks.isLanding(previous))) {
                    continue;
                }
                web.goBackOrForward(index - history.getCurrentIndex());
                return;
            }
        }
        finish();
    }

    @Override public void onBackPressed() { goBack(); }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        boolean handled = super.dispatchTouchEvent(event);
        if (widget != null && event.getActionMasked() == MotionEvent.ACTION_UP) widget.tapped();
        return handled;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("section", currentSection);
    }

    @Override protected void onPause() {
        if (widget != null) widget.pause();
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        if (widget != null) widget.resume();
    }

    @Override protected void onDestroy() {
        if (widget != null) widget.stop();
        finishPicker(null);
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
