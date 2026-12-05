package com.weilizhe8.kejian;

import android.content.Context;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;

final class WorkbenchAssets {
    private WorkbenchAssets() {}

    static String text(Context context, int resource) {
        try (BufferedReader input = new BufferedReader(new InputStreamReader(
                context.getResources().openRawResource(resource), StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            for (String line; (line = input.readLine()) != null; ) text.append(line).append('\n');
            return text.toString();
        } catch (IOException error) {
            throw new IllegalStateException("Cannot read packaged workbench resource", error);
        }
    }

    static void applyPhoneLayout(WebView web, String loadedUrl) {
        URI page = WorkspaceLinks.webAddress(loadedUrl);
        if (!WorkspaceLinks.isSite(page) || !"/".equals(page.getPath())) return;
        String css = JSONObject.quote(text(web.getContext(), R.raw.mobile_ui));
        String controls = text(web.getContext(), R.raw.mobile_controls);
        String script = "(function(){"
                + "if(location.origin!=='https://weilizhe8.com'||location.pathname!=='/'"
                + "||!document.querySelector('#desk')||!document.querySelector('#overview'))return;"
                + "if(!document.getElementById('kejian-android-style')){"
                + "const style=document.createElement('style');style.id='kejian-android-style';"
                + "style.textContent=" + css + ";document.head.appendChild(style);}"
                + controls + "\n})()";
        web.evaluateJavascript(script, null);
    }
}
