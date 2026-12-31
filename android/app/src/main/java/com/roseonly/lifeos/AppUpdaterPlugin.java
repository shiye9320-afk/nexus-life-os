package com.roseonly.lifeos;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Roseonly💐 原生应用内自动检测更新 + 覆盖安装插件：
 * 1. 读取本机真实 PackageInfo 版本号，原生拉取远端 version.json（绕开 WebView 缓存与跨域限制）；
 * 2. 后台线程流式下载最新同签名 APK，实时推送百分比进度，并校验 SHA-256 防止残包损坏；
 * 3. 自动检查 Android 8+ 未知来源安装权限，授权后通过 FileProvider 一键拉起系统原位覆盖安装（保留全部数据）。
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final String DEFAULT_MANIFEST_URL =
            "https://shiye9320-afk.github.io/nexus-life-os/version.json";
    private static final String FALLBACK_MANIFEST_URL =
            "https://raw.githubusercontent.com/shiye9320-afk/nexus-life-os/gh-pages/version.json";
    private static final String UPDATE_DIR_NAME = "updates";
    private static final String UPDATE_APK_NAME = "Roseonly-update.apk";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean isDownloading = false;

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();
        ret.put("versionCode", getLocalVersionCode(context));
        ret.put("versionName", getLocalVersionName(context));
        ret.put("packageName", context.getPackageName());
        ret.put("canInstallPackages", canInstallPackages(context));
        ret.put("hasDownloadedApk", getUpdateApkFile(context).exists());
        call.resolve(ret);
    }

    @PluginMethod
    public void checkUpdate(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String baseUrl = call.getString("manifestUrl", DEFAULT_MANIFEST_URL);

        executor.execute(() -> {
            try {
                String sep = baseUrl.contains("?") ? "&" : "?";
                String fetchUrl = baseUrl + sep + "t=" + System.currentTimeMillis();
                String rawJson;
                try {
                    rawJson = fetchTextFollowingRedirects(fetchUrl, 10000);
                } catch (Throwable primaryErr) {
                    if (!FALLBACK_MANIFEST_URL.equals(baseUrl)) {
                        String fbUrl = FALLBACK_MANIFEST_URL + "?t=" + System.currentTimeMillis();
                        rawJson = fetchTextFollowingRedirects(fbUrl, 10000);
                    } else {
                        throw primaryErr;
                    }
                }
                JSONObject remote = new JSONObject(rawJson);

                long localCode = getLocalVersionCode(context);
                String localName = getLocalVersionName(context);

                long remoteCode = remote.optLong("versionCode", 0L);
                String remoteName = remote.optString("versionName", "");
                String releasedAt = remote.optString("releasedAt", "");
                String apkUrl = remote.optString("apkUrl", "");
                String sha256 = remote.optString("sha256", "");
                long sizeBytes = remote.optLong("sizeBytes", 0L);

                JSONArray notesArr = remote.optJSONArray("notes");
                JSArray notesOut = new JSArray();
                if (notesArr != null) {
                    for (int i = 0; i < notesArr.length(); i++) {
                        notesOut.put(notesArr.optString(i, ""));
                    }
                }

                JSONArray fbArr = remote.optJSONArray("fallbackUrls");
                JSArray fbOut = new JSArray();
                if (fbArr != null) {
                    for (int i = 0; i < fbArr.length(); i++) {
                        String u = fbArr.optString(i, "").trim();
                        if (!u.isEmpty()) fbOut.put(u);
                    }
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("hasUpdate", remoteCode > localCode && !apkUrl.isEmpty());
                ret.put("localVersionCode", localCode);
                ret.put("localVersionName", localName);
                ret.put("remoteVersionCode", remoteCode);
                ret.put("remoteVersionName", remoteName);
                ret.put("releasedAt", releasedAt);
                ret.put("apkUrl", apkUrl);
                ret.put("fallbackUrls", fbOut);
                ret.put("sha256", sha256);
                ret.put("sizeBytes", sizeBytes);
                ret.put("notes", notesOut);
                ret.put("canInstallPackages", canInstallPackages(context));
                call.resolve(ret);
            } catch (Throwable e) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("hasUpdate", false);
                ret.put("localVersionCode", getLocalVersionCode(context));
                ret.put("localVersionName", getLocalVersionName(context));
                ret.put("error", e.getMessage() != null ? e.getMessage() : "网络连接失败");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        if (isDownloading) {
            call.reject("正在下载更新包，请稍候");
            return;
        }
        final Context context = getContext().getApplicationContext();
        final String primaryUrl = call.getString("apkUrl", "");
        final String expectedSha256 = call.getString("sha256", "");
        JSArray fbJs = call.getArray("fallbackUrls");

        final List<String> candidateUrls = new ArrayList<>();
        if (primaryUrl != null && !primaryUrl.trim().isEmpty()) {
            candidateUrls.add(primaryUrl.trim());
        }
        if (fbJs != null) {
            for (int i = 0; i < fbJs.length(); i++) {
                try {
                    String u = fbJs.getString(i);
                    if (u != null && !u.trim().isEmpty() && !candidateUrls.contains(u.trim())) {
                        candidateUrls.add(u.trim());
                    }
                } catch (Throwable ignored) {
                    // 跳过无效条目
                }
            }
        }

        if (candidateUrls.isEmpty()) {
            call.reject("缺少安装包下载地址");
            return;
        }

        isDownloading = true;
        executor.execute(() -> {
            File targetApk = getUpdateApkFile(context);
            File tempApk = new File(targetApk.getParentFile(), UPDATE_APK_NAME + ".tmp");
            if (targetApk.getParentFile() != null && !targetApk.getParentFile().exists()) {
                //noinspection ResultOfMethodCallIgnored
                targetApk.getParentFile().mkdirs();
            }

            try {
                emitProgress(0, 0L, 0L, "connecting");
                Throwable lastErr = null;
                boolean downloaded = false;

                for (String urlStr : candidateUrls) {
                    try {
                        downloadFileWithProgress(urlStr, tempApk);
                        downloaded = true;
                        break;
                    } catch (Throwable e) {
                        lastErr = e;
                        if (tempApk.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            tempApk.delete();
                        }
                    }
                }

                if (!downloaded || !tempApk.exists() || tempApk.length() < 100_000L) {
                    String msg = lastErr != null && lastErr.getMessage() != null
                            ? lastErr.getMessage()
                            : "下载失败，请检查网络后重试";
                    call.reject("更新包下载失败：" + msg);
                    return;
                }

                emitProgress(98, tempApk.length(), tempApk.length(), "verifying");

                // 若清单提供 SHA-256，做严格完整性校验杜绝残包
                if (expectedSha256 != null && expectedSha256.trim().length() == 64) {
                    String actual = sha256OfFile(tempApk);
                    if (!expectedSha256.trim().equalsIgnoreCase(actual)) {
                        //noinspection ResultOfMethodCallIgnored
                        tempApk.delete();
                        call.reject("安装包完整性校验未通过，请重试下载");
                        return;
                    }
                }

                if (targetApk.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetApk.delete();
                }
                if (!tempApk.renameTo(targetApk)) {
                    call.reject("写入本地更新包失败");
                    return;
                }

                emitProgress(100, targetApk.length(), targetApk.length(), "ready");

                JSObject ret = new JSObject();
                ret.put("filePath", targetApk.getAbsolutePath());
                ret.put("sizeBytes", targetApk.length());

                if (!canInstallPackages(context)) {
                    ret.put("status", "need_install_permission");
                    call.resolve(ret);
                    return;
                }

                launchSystemInstaller(context, targetApk);
                ret.put("status", "installing");
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "安装更新失败");
            } finally {
                isDownloading = false;
            }
        });
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        Context context = getContext().getApplicationContext();
        File targetApk = getUpdateApkFile(context);
        if (!targetApk.exists() || targetApk.length() < 100_000L) {
            call.reject("未找到已下载的安装包，请重新下载");
            return;
        }
        if (!canInstallPackages(context)) {
            JSObject ret = new JSObject();
            ret.put("status", "need_install_permission");
            call.resolve(ret);
            return;
        }
        try {
            launchSystemInstaller(context, targetApk);
            JSObject ret = new JSObject();
            ret.put("status", "installing");
            call.resolve(ret);
        } catch (Throwable e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "无法拉起系统安装界面");
        }
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + context.getPackageName())
                );
            } else {
                intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Throwable e) {
            call.reject("无法打开安装未知应用设置", e.getMessage());
        }
    }

    private void launchSystemInstaller(Context context, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apkFile
        );
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        context.startActivity(intent);
    }

    private void emitProgress(int percent, long downloaded, long total, String phase) {
        JSObject data = new JSObject();
        data.put("percent", percent);
        data.put("downloadedBytes", downloaded);
        data.put("totalBytes", total);
        data.put("phase", phase);
        notifyListeners("downloadProgress", data);
    }

    private void downloadFileWithProgress(String urlStr, File destFile) throws Exception {
        HttpURLConnection conn = openConnectionWithRedirects(urlStr, 15000, 30000);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new Exception("HTTP " + code);
            }
            long totalBytes = conn.getContentLengthLong();
            long downloaded = 0L;
            int lastPercent = -1;
            long lastEmitTs = 0L;

            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(destFile)) {
                byte[] buf = new byte[16 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    downloaded += n;
                    int pct = totalBytes > 0
                            ? (int) Math.min(97L, (downloaded * 97L) / totalBytes)
                            : 50;
                    long now = System.currentTimeMillis();
                    if (pct != lastPercent && (pct - lastPercent >= 2 || now - lastEmitTs >= 200L)) {
                        lastPercent = pct;
                        lastEmitTs = now;
                        emitProgress(pct, downloaded, totalBytes, "downloading");
                    }
                }
                out.flush();
            }
        } finally {
            conn.disconnect();
        }
    }

    private String fetchTextFollowingRedirects(String urlStr, int timeoutMs) throws Exception {
        HttpURLConnection conn = openConnectionWithRedirects(urlStr, timeoutMs, timeoutMs);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new Exception("HTTP " + code);
            }
            try (InputStream in = conn.getInputStream();
                 ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) {
                    bos.write(buf, 0, n);
                }
                return new String(bos.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            conn.disconnect();
        }
    }

    private HttpURLConnection openConnectionWithRedirects(String urlStr, int connectTimeout, int readTimeout)
            throws Exception {
        String current = urlStr;
        for (int hops = 0; hops < 6; hops++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectTimeout);
            conn.setReadTimeout(readTimeout);
            conn.setUseCaches(false);
            conn.setRequestProperty("User-Agent", "Roseonly-Android-Updater/1.0");
            conn.setRequestProperty("Cache-Control", "no-cache");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new Exception("重定向地址为空");
                }
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return conn;
        }
        throw new Exception("重定向次数过多");
    }

    private String sha256OfFile(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        byte[] digest = md.digest();
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private File getUpdateApkFile(Context context) {
        return new File(new File(context.getCacheDir(), UPDATE_DIR_NAME), UPDATE_APK_NAME);
    }

    private boolean canInstallPackages(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        return context.getPackageManager().canRequestPackageInstalls();
    }

    private long getLocalVersionCode(Context context) {
        try {
            PackageInfo pi = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return pi.getLongVersionCode();
            }
            //noinspection deprecation
            return pi.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 1L;
        }
    }

    private String getLocalVersionName(Context context) {
        try {
            PackageInfo pi = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return pi.versionName != null ? pi.versionName : "1.0.0";
        } catch (PackageManager.NameNotFoundException e) {
            return "1.0.0";
        }
    }
}
