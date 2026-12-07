package com.weilizhe8.kejian;

import java.net.URI;
import java.net.URISyntaxException;

final class WorkspaceLinks {
    static final boolean PREVIEW = "preview".equals(BuildConfig.BUILD_TYPE);
    private static final String SITE_HOST = PREVIEW ? "appassets.androidplatform.net" : "weilizhe8.com";
    static final String ROOT = "https://" + SITE_HOST + "/";
    static final String DESK = ROOT + "#desk";
    static final String CALENDAR = ROOT + "#calendar";
    private static final String LOGIN_HOST = "cool-dawn-efca.cloudflareaccess.com";

    private WorkspaceLinks() {}

    static URI webAddress(String raw) {
        if (raw == null) return null;
        try {
            URI address = new URI(raw);
            String scheme = address.getScheme();
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return null;
            if (address.getHost() == null || address.getRawUserInfo() != null) return null;
            return address;
        } catch (URISyntaxException invalid) {
            return null;
        }
    }

    static boolean isTrusted(URI address) {
        return isSite(address) || (!PREVIEW && isHost(address, LOGIN_HOST));
    }

    static boolean isSite(URI address) {
        return isHost(address, SITE_HOST);
    }

    private static boolean isHost(URI address, String host) {
        return address != null && "https".equalsIgnoreCase(address.getScheme())
                && host.equalsIgnoreCase(address.getHost())
                && (address.getPort() == -1 || address.getPort() == 443);
    }

    // Restore workspace views and document links. Login URLs are transient.
    static String section(URI address) {
        if (!isSite(address) || address.getRawQuery() != null) return null;
        String path = address.getPath();
        if (!"".equals(path) && !"/".equals(path)) return null;
        String section = address.getRawFragment();
        if (section == null) return null;
        switch (section) {
            case "overview": case "desk": case "calendar": case "inbox":
            case "courses": case "projects": case "tools": case "notebook":
            case "focus": case "todos": case "review":
                return ROOT + "#" + section;
            default:
                if (section.matches("notebook/[A-Za-z0-9_-]{1,160}(/[^/?#]{1,2048})?")) return ROOT + "#" + section;
                return section.matches("desk/[0-9]{4}-[0-9]{2}-[0-9]{2}") ? ROOT + "#" + section : null;
        }
    }

    static boolean isLanding(URI address) {
        return isSite(address) && address.getRawQuery() == null && address.getRawFragment() == null
                && (address.getPath().isEmpty() || "/".equals(address.getPath()));
    }
}
