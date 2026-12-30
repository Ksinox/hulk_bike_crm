package ru.hulkbike.warehouse;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

public final class InstallResult extends BroadcastReceiver {
    @Override public void onReceive(Context ctx,Intent result){
        int status=result.getIntExtra(PackageInstaller.EXTRA_STATUS,1);
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION){
            Intent prompt=result.getParcelableExtra(Intent.EXTRA_INTENT);
            if(prompt!=null){
                try{ctx.startActivity(prompt.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));return;}
                catch(RuntimeException ignored){}
            }
        }
        Toast.makeText(ctx,status==PackageInstaller.STATUS_SUCCESS?"Склад обновлён":"Обновление не установлено",Toast.LENGTH_LONG).show();
    }
}
