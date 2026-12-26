package ir.neshaat90.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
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

import androidx.exifinterface.media.ExifInterface;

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


    private Bitmap orientFixtureBitmap(Uri imageUri, Bitmap source) throws Exception {
        int orientation = ExifInterface.ORIENTATION_NORMAL;
        try (InputStream exifInput = getContentResolver().openInputStream(imageUri)) {
            if (exifInput != null) orientation = new ExifInterface(exifInput).getAttributeInt(
                ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL
            );
        }
        Matrix matrix = new Matrix();
        if (orientation == ExifInterface.ORIENTATION_ROTATE_90) matrix.setRotate(90);
        else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) matrix.setRotate(180);
        else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) matrix.setRotate(270);
        else if (orientation == ExifInterface.ORIENTATION_FLIP_HORIZONTAL) matrix.setScale(-1, 1);
        else if (orientation == ExifInterface.ORIENTATION_FLIP_VERTICAL) matrix.setScale(1, -1);
        else return source;
        Bitmap oriented = Bitmap.createBitmap(source, 0, 0, source.getWidth(), source.getHeight(), matrix, true);
        if (oriented != source) source.recycle();
        return oriented;
    }

    private Bitmap prepareFixtureOcrBitmap(Bitmap source, boolean threshold) {
        int width = source.getWidth();
        int height = source.getHeight();
        int longest = Math.max(width, height);
        float scale = longest > 2200 ? 2200f / longest :
            (longest < 1500 ? Math.min(1.7f, 1500f / longest) : 1f);
        int targetWidth = Math.max(1, Math.round(width * scale));
        int targetHeight = Math.max(1, Math.round(height * scale));
        Bitmap scaled = (targetWidth == width && targetHeight == height) ?
            source : Bitmap.createScaledBitmap(source, targetWidth, targetHeight, true);

        Bitmap gray = Bitmap.createBitmap(targetWidth, targetHeight, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(gray);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        ColorMatrix color = new ColorMatrix(new float[] {
            0.38272f, 0.75136f, 0.14592f, 0, -30,
            0.38272f, 0.75136f, 0.14592f, 0, -30,
            0.38272f, 0.75136f, 0.14592f, 0, -30,
            0, 0, 0, 1, 0
        });
        paint.setColorFilter(new ColorMatrixColorFilter(color));
        canvas.drawBitmap(scaled, 0, 0, paint);
        if (scaled != source && !scaled.isRecycled()) scaled.recycle();

        if (threshold) {
            int[] pixels = new int[targetWidth * targetHeight];
            gray.getPixels(pixels, 0, targetWidth, 0, 0, targetWidth, targetHeight);
            for (int i = 0; i < pixels.length; i++) {
                int luminance = (Color.red(pixels[i]) * 299 +
                    Color.green(pixels[i]) * 587 + Color.blue(pixels[i]) * 114) / 1000;
                pixels[i] = luminance >= 174 ? Color.WHITE : Color.BLACK;
            }
            gray.setPixels(pixels, 0, targetWidth, 0, 0, targetWidth, targetHeight);
        }
        return gray;
    }

    private org.json.JSONObject runFixtureOcrPass(
        TessBaseAPI tess, Bitmap image, TessBaseAPI.PageSegMode mode, String label
    ) throws Exception {
        tess.setPageSegMode(mode);
        tess.setImage(image);
        String recognized = tess.getUTF8Text();
        ResultIterator iterator = tess.getResultIterator();
        org.json.JSONArray words = new org.json.JSONArray();
        int score = 0;
        int wordCount = 0;
        if (iterator != null) {
            try {
                iterator.begin();
                do {
                    String token = iterator.getUTF8Text(TessBaseAPI.PageIteratorLevel.RIL_WORD);
                    Rect box = iterator.getBoundingRect(TessBaseAPI.PageIteratorLevel.RIL_WORD);
                    if (token == null || token.trim().isEmpty() || box == null) continue;
                    token = token.trim();
                    org.json.JSONObject item = new org.json.JSONObject();
                    item.put("text", token);
                    item.put("left", box.left);
                    item.put("top", box.top);
                    item.put("right", box.right);
                    item.put("bottom", box.bottom);
                    words.put(item);
                    int letters = 0;
                    int digits = 0;
                    for (int offset = 0; offset < token.length();) {
                        int cp = token.codePointAt(offset);
                        if (Character.isLetter(cp)) letters++;
                        if (Character.isDigit(cp)) digits++;
                        offset += Character.charCount(cp);
                    }
                    if (letters >= 2) score += 5 + Math.min(letters, 12);
                    else if (letters == 1) score -= 2;
                    if (digits > 0) score += 2;
                    wordCount++;
                } while (iterator.next(TessBaseAPI.PageIteratorLevel.RIL_WORD));
            } finally {
                iterator.delete();
            }
        }
        org.json.JSONObject result = new org.json.JSONObject();
        result.put("text", recognized == null ? "" : recognized);
        result.put("lines", words);
        result.put("score", score);
        result.put("wordCount", wordCount);
        result.put("pass", label);
        return result;
    }

    private void runArabicFixtureOcr(Uri imageUri) {
        apiExecutor.execute(() -> {
            TessBaseAPI tess = null;
            Bitmap bitmap = null;
            Bitmap enhanced = null;
            Bitmap threshold = null;
            try {
                File root = new File(getFilesDir(), "tesseract");
                File dataDir = new File(root, "tessdata_best");
                if (!dataDir.exists() && !dataDir.mkdirs()) throw new Exception("ساخت پوشه OCR ناموفق بود");
                for (String language : new String[]{"fas", "ara", "eng"}) {
                    File trained = new File(dataDir, language + ".traineddata");
                    if (!trained.exists() || trained.length() < 500000) {
                        URL modelUrl = new URL("https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/" + language + ".traineddata");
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
                bitmap = orientFixtureBitmap(imageUri, bitmap);

                tess = new TessBaseAPI();
                if (!tess.init(root.getAbsolutePath() + File.separator, "fas+ara+eng", TessBaseAPI.OEM_LSTM_ONLY))
                    throw new Exception("راه‌اندازی مدل OCR فارسی/عربی ناموفق بود");
                tess.setVariable("preserve_interword_spaces", "1");

                org.json.JSONArray passAudit = new org.json.JSONArray();
                org.json.JSONObject best = runFixtureOcrPass(
                    tess, bitmap, TessBaseAPI.PageSegMode.PSM_AUTO, "original-auto"
                );
                passAudit.put(new org.json.JSONObject(best.toString()));

                enhanced = prepareFixtureOcrBitmap(bitmap, false);
                org.json.JSONObject sparse = runFixtureOcrPass(
                    tess, enhanced, TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT, "enhanced-sparse"
                );
                passAudit.put(new org.json.JSONObject(sparse.toString()));
                if (sparse.optInt("score", 0) > best.optInt("score", 0)) best = sparse;

                org.json.JSONObject block = runFixtureOcrPass(
                    tess, enhanced, TessBaseAPI.PageSegMode.PSM_SINGLE_BLOCK, "enhanced-block"
                );
                passAudit.put(new org.json.JSONObject(block.toString()));
                if (block.optInt("score", 0) > best.optInt("score", 0)) best = block;

                threshold = prepareFixtureOcrBitmap(bitmap, true);
                org.json.JSONObject binary = runFixtureOcrPass(
                    tess, threshold, TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT, "contrast-sparse"
                );
                passAudit.put(new org.json.JSONObject(binary.toString()));
                if (binary.optInt("score", 0) > best.optInt("score", 0)) best = binary;

                org.json.JSONObject payload = new org.json.JSONObject();
                payload.put("text", best.optString("text", ""));
                payload.put("lines", best.optJSONArray("lines"));
                payload.put("engine", "tesseract-multipass");
                payload.put("selectedPass", best.optString("pass", ""));
                payload.put("passes", passAudit);
                payload.put("score", best.optInt("score", 0));
                String js = "window.onFixtureImageOcrResult(" + JSONObject.quote(payload.toString()) + ");";
                runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
            } catch (Exception error) {
                String message = "خواندن عکس ناموفق بود: " + String.valueOf(error.getMessage());
                runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
            } finally {
                if (threshold != null && !threshold.isRecycled()) threshold.recycle();
                if (enhanced != null && !enhanced.isRecycled()) enhanced.recycle();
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
