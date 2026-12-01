package ir.neshaat90.app;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.webkit.JavascriptInterface;
import android.content.Intent;
import android.net.Uri;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private static final int FILE_CHOOSER = 1001;
    private static final int CREATE_FILE = 1002;
    private byte[] pendingBytes;

    public class AndroidBridge {
        @JavascriptInterface
        public void apiGet(String path, String apiKey, String callbackId) {
            if (path == null || !(path.startsWith("/fixtures?") || path.startsWith("/fixtures/lineups?") || path.startsWith("/fixtures/headtohead?") || path.startsWith("/odds?") || path.startsWith("/injuries?") || path.startsWith("/standings?") || path.startsWith("/predictions?")) || path.contains("..") || path.contains("\\") || apiKey == null || apiKey.trim().isEmpty()) {
                deliverApiResult(callbackId, "{\"errors\":{\"request\":\"invalid request\"}}");
                return;
            }
            new Thread(() -> {
                HttpURLConnection connection = null;
                String result;
                try {
                    URL url = new URL("https://v3.football.api-sports.io" + path);
                    connection = (HttpURLConnection) url.openConnection();
                    connection.setRequestMethod("GET");
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(20000);
                    connection.setRequestProperty("x-apisports-key", apiKey.trim());
                    connection.setRequestProperty("Accept", "application/json");
                    int code = connection.getResponseCode();
                    InputStream in = code >= 200 && code < 300 ? connection.getInputStream() : connection.getErrorStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buffer = new byte[8192];
                    int n;
                    while (in != null && (n = in.read(buffer)) != -1) out.write(buffer, 0, n);
                    if (in != null) in.close();
                    result = out.toString("UTF-8");
                    if (code < 200 || code >= 300) result = "{\"errors\":{\"http\":" + JSONObject.quote("HTTP " + code + " " + result) + "}}";
                } catch (Exception e) {
                    result = "{\"errors\":{\"network\":" + JSONObject.quote(e.getMessage() == null ? "network error" : e.getMessage()) + "}}";
                } finally {
                    if (connection != null) connection.disconnect();
                }
                deliverApiResult(callbackId, result);
            }).start();
        }

        private void deliverApiResult(String callbackId, String result) {
            runOnUiThread(() -> {
                if (webView != null) webView.evaluateJavascript("window.onFootballApiResult(" + JSONObject.quote(callbackId) + "," + JSONObject.quote(result) + ")", null);
            });
        }

        @JavascriptInterface
        public void saveTextFile(String name, String content) {
            runOnUiThread(() -> {
                try {
                    pendingBytes = content.getBytes(StandardCharsets.UTF_8);
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, name);
                    startActivityForResult(intent, CREATE_FILE);
                } catch (Exception e) {
                    pendingBytes = null;
                    if (webView != null) webView.evaluateJavascript("alert('امکان ذخیره فایل فراهم نشد')", null);
                }
            });
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        webView = new WebView(this);
        setContentView(webView);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setDefaultTextEncodingName("UTF-8");
        webView.addJavascriptInterface(new AndroidBridge(), "Android");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view,
                    ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = params.createIntent();
                try { startActivityForResult(intent, FILE_CHOOSER); }
                catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        if (state == null) webView.loadUrl("file:///android_asset/index.html");
        else webView.restoreState(state);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER && fileCallback != null) {
            Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        } else if (requestCode == CREATE_FILE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingBytes != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out != null) out.write(pendingBytes);
                    if (webView != null) webView.evaluateJavascript("alert('فایل با موفقیت ذخیره شد')", null);
                } catch (Exception e) {
                    if (webView != null) webView.evaluateJavascript("alert('ذخیره فایل ناموفق بود')", null);
                }
            }
            pendingBytes = null;
        }
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }
    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack(); else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        if (webView != null) { webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
