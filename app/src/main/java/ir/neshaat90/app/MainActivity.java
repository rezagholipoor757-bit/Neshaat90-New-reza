package ir.neshaat90.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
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

import com.googlecode.tesseract.android.TessBaseAPI;
import com.googlecode.tesseract.android.ResultIterator;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {

    private static final int REQUEST_SAVE_TEXT_FILE = 9107;
    private static final int REQUEST_FIXTURE_IMAGE = 9108;

    private WebView webView;
    private String pendingFileName;
    private String pendingFileData;

    // API-Football statistics requests can run concurrently; four workers
    // prevent the recent-form/H2H queue from serializing every fixture.
    private final ExecutorService apiExecutor =
            Executors.newFixedThreadPool(4);

    public class AndroidBridge {
        @JavascriptInterface
        public void openFixtureImagePicker() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.setType("image/*");
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(
                    Intent.createChooser(intent, "انتخاب عکس مسابقات"),
                    REQUEST_FIXTURE_IMAGE
                );
            });
        }


        @JavascriptInterface
        public void saveTextFile(String name, String data) {
            final String safeName =
                    (name == null || name.trim().isEmpty())
                            ? "neshaat90-export.json"
                            : name.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
            final String safeData = data == null ? "" : data;

            runOnUiThread(() -> {
                pendingFileName = safeName;
                pendingFileData = safeData;

                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, pendingFileName);
                    startActivityForResult(intent, REQUEST_SAVE_TEXT_FILE);
                } catch (Exception e) {
                    pendingFileName = null;
                    pendingFileData = null;
                    Toast.makeText(
                            MainActivity.this,
                            "باز کردن محل ذخیره فایل ممکن نشد.",
                            Toast.LENGTH_LONG
                    ).show();
                }
            });
        }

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


    private void runArabicFixtureOcr(Uri imageUri) {
        apiExecutor.execute(() -> {
            TessBaseAPI tess = null;
            Bitmap bitmap = null;
            try {
                File root = new File(getFilesDir(), "tesseract");
                File dataDir = new File(root, "tessdata");
                if (!dataDir.exists() && !dataDir.mkdirs()) throw new Exception("ساخت پوشه OCR ناموفق بود");
                for (String language : new String[]{"fas", "ara", "eng"}) {
                    File trained = new File(dataDir, language + ".traineddata");
                    if (!trained.exists() || trained.length() < 500000) {
                        URL modelUrl = new URL("https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/" + language + ".traineddata");
                        HttpURLConnection connection = (HttpURLConnection) modelUrl.openConnection();
                        connection.setConnectTimeout(20000);
                        connection.setReadTimeout(60000);
                        try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(trained)) {
                            byte[] buffer = new byte[16384];
                            int count;
                            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                        } finally { connection.disconnect(); }
                    }
                }
                try (InputStream input = getContentResolver().openInputStream(imageUri)) {
                    bitmap = BitmapFactory.decodeStream(input);
                }
                if (bitmap == null) throw new Exception("تصویر قابل خواندن نیست");
                tess = new TessBaseAPI();
                if (!tess.init(root.getAbsolutePath() + File.separator, "fas+ara+eng", TessBaseAPI.OEM_LSTM_ONLY))
                    throw new Exception("راه‌اندازی مدل OCR فارسی/عربی ناموفق بود");
                tess.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO);
                tess.setImage(bitmap);
                String allText = tess.getUTF8Text();
                ResultIterator iterator = tess.getResultIterator();
                org.json.JSONArray lines = new org.json.JSONArray();
                if (iterator != null) {
                    iterator.begin();
                    do {
                        String line = iterator.getUTF8Text(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE);
                        Rect box = iterator.getBoundingRect(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE);
                        if (line != null && !line.trim().isEmpty() && box != null) {
                            org.json.JSONObject item = new org.json.JSONObject();
                            item.put("text", line.trim());
                            item.put("left", box.left);
                            item.put("top", box.top);
                            item.put("right", box.right);
                            item.put("bottom", box.bottom);
                            lines.put(item);
                        }
                    } while (iterator.next(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE));
                    iterator.delete();
                }
                org.json.JSONObject payload = new org.json.JSONObject();
                payload.put("text", allText == null ? "" : allText);
                payload.put("lines", lines);
                String js = "window.onFixtureImageOcrResult(" + JSONObject.quote(payload.toString()) + ");";
                runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
            } catch (Exception error) {
                String message = "خواندن عکس ناموفق بود: " + String.valueOf(error.getMessage());
                runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
            } finally {
                if (bitmap != null && !bitmap.isRecycled()) bitmap.recycle();
                if (tess != null) tess.recycle();
            }
        });
    }

    @Override
    protected void onActivityResult(
            int requestCode,
            int resultCode,
            Intent data
    ) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQUEST_FIXTURE_IMAGE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                runArabicFixtureOcr(data.getData());
            }
            return;
        }

        if (requestCode != REQUEST_SAVE_TEXT_FILE) {
            return;
        }

        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            pendingFileName = null;
            pendingFileData = null;
            Toast.makeText(
                    this,
                    "ذخیره فایل لغو شد.",
                    Toast.LENGTH_SHORT
            ).show();
            return;
        }

        Uri uri = data.getData();
        String content = pendingFileData == null ? "" : pendingFileData;

        try (OutputStream output = getContentResolver().openOutputStream(uri)) {
            if (output == null) {
                throw new Exception("مسیر ذخیره فایل در دسترس نیست.");
            }

            output.write(content.getBytes(StandardCharsets.UTF_8));
            output.flush();

            Toast.makeText(
                    this,
                    "فایل با موفقیت ذخیره شد.",
                    Toast.LENGTH_LONG
            ).show();

        } catch (Exception e) {
            Toast.makeText(
                    this,
                    "ذخیره فایل انجام نشد: " +
                            (e.getMessage() == null ? "خطای نامشخص" : e.getMessage()),
                    Toast.LENGTH_LONG
            ).show();
        } finally {
            pendingFileName = null;
            pendingFileData = null;
        }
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
