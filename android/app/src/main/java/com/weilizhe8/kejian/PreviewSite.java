package com.weilizhe8.kejian;

import android.content.res.AssetManager;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.util.Collections;
import java.util.Locale;

/** Supplies bundled files only in the separate local-preview build. */
final class PreviewSite {
    private PreviewSite() {}

    static WebResourceResponse read(AssetManager assets, WebResourceRequest request) {
        URI uri = WorkspaceLinks.webAddress(request.getUrl().toString());
        if (!WorkspaceLinks.isSite(uri) || !"GET".equals(request.getMethod())) return missing();
        String path = uri.getPath();
        if (path == null || !path.startsWith("/") || path.contains("\\") || path.indexOf(0) >= 0) return missing();
        for (String part : path.split("/")) {
            if (part.equals(".") || part.equals("..")) return missing();
        }
        String file = path.substring(1);
        if (file.isEmpty() || file.endsWith("/")) file += "index.html";
        String extension = file.substring(file.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        if (extension.equals("js") || extension.equals("mjs")) mime = "application/javascript";
        if (extension.equals("css")) mime = "text/css";
        try {
            return new WebResourceResponse(mime == null ? "application/octet-stream" : mime, null,
                    200, "OK", Collections.singletonMap("Cache-Control", "no-store"), assets.open(file));
        } catch (IOException missingFile) {
            return missing();
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
}
