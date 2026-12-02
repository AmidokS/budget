package com.amidoks.budget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Телефон перезагрузили или приложение обновили — будильники сбрасываются, ставим их заново. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent != null ? intent.getAction() : null;
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Reminders.restore(ctx);
    }
}
