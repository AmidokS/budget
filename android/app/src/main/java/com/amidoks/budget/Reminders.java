package com.amidoks.budget;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Напоминания: сайт приложения сам считает, что и когда напомнить, и присылает список,
 * а здесь для каждого ставится будильник. Список хранится в настройках приложения,
 * чтобы после перезагрузки телефона будильники поставились заново (BootReceiver).
 */
final class Reminders {
    static final String ACTION = "com.amidoks.budget.REMINDER";
    static final String CHANNEL = "reminders";
    private static final String PREFS = "reminders";
    private static final String KEY = "list";

    private Reminders() {}

    /** Заменить все напоминания новым списком: [{ id, at, title, text, url }]. */
    static void replace(Context ctx, String json) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        cancelAll(ctx, prefs.getString(KEY, "[]"));
        prefs.edit().putString(KEY, json == null ? "[]" : json).apply();
        scheduleAll(ctx, json);
    }

    /** После перезагрузки или обновления приложения — поставить сохранённые будильники заново. */
    static void restore(Context ctx) {
        scheduleAll(ctx, ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]"));
    }

    static void scheduleAll(Context ctx, String json) {
        try {
            JSONArray list = new JSONArray(json == null ? "[]" : json);
            long now = System.currentTimeMillis();
            for (int i = 0; i < list.length(); i++) {
                JSONObject r = list.getJSONObject(i);
                long at = r.optLong("at", 0);
                if (at > now) schedule(ctx, r.optString("id"), at, r.optString("title"), r.optString("text"), r.optString("url", "#/home"));
            }
        } catch (Exception ignored) {
            // испорченный список — просто ничего не ставим
        }
    }

    private static void cancelAll(Context ctx, String json) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            JSONArray list = new JSONArray(json);
            for (int i = 0; i < list.length(); i++) {
                PendingIntent pi = pending(ctx, list.getJSONObject(i).optString("id"), null, null, null, PendingIntent.FLAG_NO_CREATE);
                if (pi != null) { am.cancel(pi); pi.cancel(); }
            }
        } catch (Exception ignored) {
        }
    }

    static void schedule(Context ctx, String id, long at, String title, String text, String url) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = pending(ctx, id, title, text, url, PendingIntent.FLAG_UPDATE_CURRENT);
        // Неточный будильник, который срабатывает и в режиме сна (разрешение на точные не нужно)
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    private static PendingIntent pending(Context ctx, String id, String title, String text, String url, int flags) {
        Intent i = new Intent(ctx, ReminderReceiver.class)
                .setAction(ACTION)
                .setData(Uri.parse("reminder://" + Uri.encode(id)));
        if (title != null) i.putExtra("title", title).putExtra("text", text).putExtra("url", url);
        return PendingIntent.getBroadcast(ctx, 0, i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Напоминания", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("Платежи, зарплата, редкие траты, поводы для подарков");
        nm.createNotificationChannel(ch);
    }

    /** Показать уведомление; нажатие открывает нужный экран приложения. */
    static void show(Context ctx, String id, String title, String text, String url) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        Intent open = new Intent(ctx, MainActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .putExtra("hash", url == null || url.isEmpty() ? "#/home" : url)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(ctx, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFFC7E85A)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(content)
                .setAutoCancel(true);
        try {
            nm.notify(id.hashCode(), b.build());
        } catch (SecurityException ignored) {
            // уведомления запрещены в настройках телефона
        }
    }
}
