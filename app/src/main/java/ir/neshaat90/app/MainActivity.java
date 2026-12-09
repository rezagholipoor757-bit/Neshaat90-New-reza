
package ir.neshaat90.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {

    private WebView webView;
    private final ExecutorService apiExecutor =
            Executors.newSingleThreadExecutor();

    public class AndroidBridge {

        @JavascriptInterface
        public void openSofaScore() {
            runOnUiThread(() -> {
                try {
                    Intent launchIntent =
                        getPackageManager().getLaunchIntentForPackage(
                            "com.sofascore.results"
                        );

                    if (launchIntent != null) {
                        startActivity(launchIntent);
                    } else {
                        Toast.makeText(
                            MainActivity.this,
                            "اپلیکیشن SofaScore پیدا نشد",
                            Toast.LENGTH_LONG
                        ).show();

                        startActivity(new Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse(
                                "market://details?id=com.sofascore.results"
                            )
                        ));
                    }
                } catch (Exception e) {
                    try {
                        startActivity(new Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://www.sofascore.com/football")
                        ));
                    } catch (Exception ignored) {
                        Toast.makeText(
                            MainActivity.this,
                            "باز کردن SofaScore ممکن نشد",
                            Toast.LENGTH_LONG
                        ).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void apiGet(String path, String key, String requestId) {

            apiExecutor.execute(() -> {
                HttpURLConnection connection = null;
                String responseText;

                try {
                    if (path == null || key == null ||
                            key.trim().isEmpty()) {
                        throw new Exception("کلید API وارد نشده است.");
                    }

                    String safePath = path.trim();

                    if (!safePath.startsWith("/")) {
                        safePath = "/" + safePath;
                    }

                    if (safePath.contains("://") ||
                            safePath.contains("..")) {
                        throw new Exception("مسیر درخواست نامعتبر است.");
                    }

                    URL url = new URL(
                        "https://v3.football.api-sports.io" + safePath
                    );

                    connection = (HttpURLConnection) url.openConnection();
                    connection.setRequestMethod("GET");
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(20000);
                    connection.setRequestProperty(
                        "x-apisports-key", key.trim()
                    );
                    connection.setRequestProperty(
                        "Accept", "application/json"
                    );

                    int status = connection.getResponseCode();

                    InputStream stream = status >= 200 && status < 300
                        ? connection.getInputStream()
                        : connection.getErrorStream();

                    StringBuilder body = new StringBuilder();

                    if (stream != null) {
                        BufferedReader reader = new BufferedReader(
                            new InputStreamReader(stream, "UTF-8")
                        );

                        String line;
                        while ((line = reader.readLine()) != null) {
                            body.append(line);
                        }

                        reader.close();
                    }

                    responseText = body.toString();

                    if (responseText.isEmpty()) {
                        throw new Exception(
                            "پاسخ خالی از سرور دریافت شد. HTTP " + status
                        );
                    }

                    if (status < 200 || status >= 300) {
                        throw new Exception(
                            "خطای سرور HTTP " + status + ": " +
                            responseText
                        );
                    }

                } catch (Exception e) {
                    try {
                        JSONObject error = new JSONObject();
                        JSONObject errors = new JSONObject();
                        errors.put(
                            "android",
                            e.getMessage() == null
                                ? "خطای نامشخص"
                                : e.getMessage()
                        );
                        error.put("errors", errors);
                        responseText = error.toString();
                    } catch (Exception ignored) {
                        responseText =
                            "{\"errors\":{\"android\":\"خطای ارتباط\"}}";
                    }

                } finally {
                    if (connection != null) {
                        connection.disconnect();
                    }
                }

                final String result = responseText;

                runOnUiThread(() -> {
                    if (webView != null) {
                        String js =
                            "window.onFootballApiResult(" +
                            JSONObject.quote(requestId) + "," +
                            JSONObject.quote(result) +
                            ");";

                        webView.evaluateJavascript(js, null);
                    }
                });
            });
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);

        webView.addJavascriptInterface(
            new AndroidBridge(),
            "Android"
        );

        webView.setWebViewClient(new WebViewClient());

        webView.setWebChromeClient(new WebChromeClient() {

            @Override
            public boolean onJsAlert(
                WebView view,
                String url,
                String message,
                JsResult result
            ) {
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setCancelable(false)
                    .setPositiveButton(
                        android.R.string.ok,
                        (dialog, which) -> result.confirm()
                    )
                    .setOnCancelListener(
                        dialog -> result.cancel()
                    )
                    .show();

                return true;
            }

            @Override
            public boolean onJsConfirm(
                WebView view,
                String url,
                String message,
                JsResult result
            ) {
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setCancelable(false)
                    .setPositiveButton(
                        "تأیید",
                        (dialog, which) -> result.confirm()
                    )
                    .setNegativeButton(
                        "انصراف",
                        (dialog, which) -> result.cancel()
                    )
                    .setOnCancelListener(
                        dialog -> result.cancel()
                    )
                    .show();

                return true;
            }

            @Override
            public boolean onJsPrompt(
                WebView view,
                String url,
                String message,
                String defaultValue,
                JsPromptResult result
            ) {
                return super.onJsPrompt(
                    view, url, message, defaultValue, result
                );
            }
        });

        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        apiExecutor.shutdownNow();
        super.onDestroy();
    }
}
