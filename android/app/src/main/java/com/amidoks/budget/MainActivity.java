package com.amidoks.budget;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * «Наш бюджет» для Android: открывает сайт приложения во встроенном окне (WebView).
 * Не зависит от браузера телефона. Сам код приложения — это сайт, поэтому обновления приходят без переустановки.
 * Приложение добавляет то, чего сайт не умеет сам: напоминания, голосовой ввод, сохранение файлов.
 */
public class MainActivity extends Activity {
    private static final String HOME = "https://amidoks.github.io/budget/";
    private static final String HOST = "amidoks.github.io";
    private static final int REQ_FILE_PICK = 1;
    private static final int REQ_FILE_SAVE = 2;
    private static final int REQ_SPEECH = 3;
    private static final int REQ_NOTIFY = 4;
    private static final int BG = Color.parseColor("#0C0C0E");

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSaveContent;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window w = getWindow();
        w.setStatusBarColor(BG);
        w.setNavigationBarColor(BG);

        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " NashBudgetApp/2");

        web.addJavascriptInterface(new Bridge(), "AndroidApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if (HOST.equals(uri.getHost()) && path != null && path.startsWith("/budget")) return false;
                openExternal(uri);
                return true;
            }
        });

        // Скачивание файлов (например, новой версии приложения) — через браузер телефона
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> {
            if (url != null && url.startsWith("http")) openExternal(Uri.parse(url));
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                boolean images = false;
                for (String t : params.getAcceptTypes()) if (t != null && t.startsWith("image")) images = true;
                Intent intent;
                if (images && Build.VERSION.SDK_INT >= 33) {
                    // Системный выбор фото (галерея) — Android 13+
                    intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
                } else if (images) {
                    // Галерея / Google Фото
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("image/*");
                    intent = Intent.createChooser(intent, "Выберите фото");
                } else {
                    intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                try {
                    startActivityForResult(intent, REQ_FILE_PICK);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(startUrl(getIntent()));
    }

    /**
     * Ссылка-приглашение (https://amidoks.github.io/budget/#join=...) открывается прямо в приложении,
     * а нажатие на напоминание — на нужном экране (#/money/week и т.п.).
     */
    private String startUrl(Intent intent) {
        String hash = hashOf(intent);
        if (hash != null) return HOME + hash;
        Uri data = intent != null ? intent.getData() : null;
        if (data != null && HOST.equals(data.getHost())) return data.toString();
        return HOME;
    }

    private static String hashOf(Intent intent) {
        String hash = intent != null ? intent.getStringExtra("hash") : null;
        return hash != null && hash.startsWith("#/") ? hash : null;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String hash = hashOf(intent);
        if (hash != null) web.evaluateJavascript("location.hash=" + JSONObject.quote(hash), null);
        else if (intent.getData() != null) web.loadUrl(startUrl(intent));
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Не удалось открыть ссылку", Toast.LENGTH_SHORT).show();
        }
    }

    /** Ответ распознавания речи — в сайт: window.__androidSpeech(текст, ошибка). */
    private void speechResult(String text, String error) {
        String js = "window.__androidSpeech&&window.__androidSpeech(" + (text == null ? "null" : JSONObject.quote(text)) + ","
                + (error == null ? "null" : JSONObject.quote(error)) + ")";
        web.evaluateJavascript(js, null);
    }

    private boolean notificationsAllowed() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        return nm == null || nm.areNotificationsEnabled();
    }

    private void askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
        } else if (!notificationsAllowed() && Build.VERSION.SDK_INT >= 26) {
            // Уведомления выключены вручную — открыть их настройки
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
            } catch (ActivityNotFoundException ignored) {
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQ_NOTIFY && (results.length == 0 || results[0] != PackageManager.PERMISSION_GRANTED)) {
            Toast.makeText(this, "Без разрешения напоминания не придут. Его можно дать в настройках телефона.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_PICK && fileCallback != null) {
            Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
            fileCallback.onReceiveValue(uri != null ? new Uri[]{uri} : null);
            fileCallback = null;
        } else if (requestCode == REQ_FILE_SAVE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingSaveContent != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    out.write(pendingSaveContent.getBytes(StandardCharsets.UTF_8));
                    Toast.makeText(this, "Файл сохранён", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Не удалось сохранить файл", Toast.LENGTH_LONG).show();
                }
            }
            pendingSaveContent = null;
        } else if (requestCode == REQ_SPEECH) {
            ArrayList<String> said = resultCode == RESULT_OK && data != null ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
            speechResult(said != null && !said.isEmpty() ? said.get(0) : null, null);
        }
    }

    /** То, что сайт может попросить у приложения: файлы, «поделиться», вибрация, напоминания, голос. */
    private class Bridge {
        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "?";
            }
        }

        @JavascriptInterface
        public void saveFile(String name, String content, String mime) {
            runOnUiThread(() -> {
                pendingSaveContent = content;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                intent.putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(intent, REQ_FILE_SAVE);
                } catch (ActivityNotFoundException e) {
                    pendingSaveContent = null;
                    Toast.makeText(MainActivity.this, "Не удалось сохранить файл", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void share(String title, String text) {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("text/plain");
                intent.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(intent, title));
            });
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createOneShot(Math.max(1, ms), VibrationEffect.DEFAULT_AMPLITUDE));
        }

        /** Сайт присылает весь список напоминаний на месяц вперёд: [{ id, at, title, text, url }]. */
        @JavascriptInterface
        public void setReminders(String json) {
            Reminders.replace(getApplicationContext(), json);
        }

        @JavascriptInterface
        public void testReminder(String title, String text) {
            runOnUiThread(() -> {
                if (!notificationsAllowed()) { askNotifications(); return; }
                new Handler(Looper.getMainLooper()).postDelayed(
                        () -> Reminders.show(getApplicationContext(), "test", title, text, "#/settings/notify"), 5000);
            });
        }

        @JavascriptInterface
        public void requestNotifications() {
            runOnUiThread(MainActivity.this::askNotifications);
        }

        @JavascriptInterface
        public boolean notificationsAllowed() {
            return MainActivity.this.notificationsAllowed();
        }

        /** Системное окно распознавания речи Google; ответ уходит в window.__androidSpeech. */
        @JavascriptInterface
        public void listen(String lang) {
            runOnUiThread(() -> {
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang == null || lang.isEmpty() ? "ru-RU" : lang)
                        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                        .putExtra(RecognizerIntent.EXTRA_PROMPT, "Например: «Лидл 86 40»");
                try {
                    startActivityForResult(i, REQ_SPEECH);
                } catch (ActivityNotFoundException e) {
                    speechResult(null, "На телефоне нет распознавания речи (нужно приложение Google)");
                }
            });
        }
    }
}
