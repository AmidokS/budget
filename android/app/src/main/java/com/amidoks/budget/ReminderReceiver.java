package com.amidoks.budget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Сработал будильник напоминания — показать уведомление. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null || !Reminders.ACTION.equals(intent.getAction())) return;
        String id = intent.getData() != null ? intent.getData().toString() : "reminder";
        Reminders.show(ctx, id, intent.getStringExtra("title"), intent.getStringExtra("text"), intent.getStringExtra("url"));
    }
}
