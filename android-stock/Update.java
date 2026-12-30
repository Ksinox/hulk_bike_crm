package ru.hulkbike.warehouse;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.provider.Settings;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.util.Arrays;
import org.json.JSONObject;

// Explicit manual flow. Android is the only installer and always retains its confirmation step.
final class Update {
    static int installed(Activity a){
        try{return a.getPackageManager().getPackageInfo(a.getPackageName(),0).versionCode;}
        catch(Exception ex){throw new IllegalStateException(ex);}
    }
    private static InputStream get(String resource)throws IOException{
        URL url=new URL(new URL(Channel.URL),resource);
        HttpURLConnection c=(HttpURLConnection)url.openConnection();
        c.setUseCaches(false);c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(8000);c.setReadTimeout(18000);
        if(c.getResponseCode()!=200){c.disconnect();throw new IOException();}
        return c.getInputStream();
    }
    private static void notice(Activity a,String label){
        a.runOnUiThread(()->{if(!a.isDestroyed()&&!a.isFinishing())Toast.makeText(a,label,Toast.LENGTH_LONG).show();});
    }
    static void check(Activity a){
        notice(a,"Проверяем обновления…");
        new Thread(()->{
            try(InputStream in=get("update.json");ByteArrayOutputStream data=new ByteArrayOutputStream()){
                int b;
                while((b=in.read())!=-1){if(data.size()>4096)throw new IOException();data.write(b);}
                JSONObject j=new JSONObject(data.toString("UTF-8"));
                if(!j.getString("package").equals(a.getPackageName()))throw new IOException();
                int n=j.getInt("version");
                if(n<=installed(a)){notice(a,"Установлена последняя версия · "+installed(a));return;}
                a.runOnUiThread(()->{
                    if(a.isFinishing()||a.isDestroyed())return;
                    new AlertDialog.Builder(a).setTitle("Обновить склад до версии "+n+"?")
                        .setMessage("Android попросит подтвердить установку. Удалять склад не нужно.")
                        .setNegativeButton("Позже",null)
                        .setPositiveButton("Обновиться",(d,i)->{
                            if(!a.getPackageManager().canRequestPackageInstalls()){
                                notice(a,"Разрешите установку из этого приложения, затем снова нажмите «Обновиться»");
                                try{a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+a.getPackageName())));}
                                catch(Exception e){notice(a,"Установка ограничена настройками Android");}
                            }else new Thread(()->download(a,n)).start();
                        }).show();
                });
            }catch(Exception e){notice(a,"Не удалось проверить версию. Проверьте сеть и повторите позже.");}
        }).start();
    }
    private static synchronized void download(Activity a,int n){
        if(a.isFinishing()||a.isDestroyed())return;
        notice(a,"Загрузка и проверка подписи…");
        File file=new File(a.getCacheDir(),"candidate.apk");
        PackageInstaller installer=a.getPackageManager().getPackageInstaller();
        int id=-1;
        try{
            try(InputStream in=get("HulkStock-"+(Channel.LOCAL?"local":"preview")+"-"+n+".apk");
                FileOutputStream out=new FileOutputStream(file)){
                int total=0,k;byte[] buf=new byte[32768];
                while((k=in.read(buf))!=-1){if((total+=k)>64000000)throw new IOException();out.write(buf,0,k);}
            }
            PackageManager pm=a.getPackageManager();
            PackageInfo src=pm.getPackageInfo(a.getPackageName(),PackageManager.GET_SIGNATURES);
            PackageInfo dst=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNATURES);
            if(dst==null||!src.packageName.equals(dst.packageName)||dst.versionCode!=n||n<=src.versionCode||
                src.signatures==null||src.signatures.length!=1||!Arrays.equals(src.signatures,dst.signatures))
                throw new SecurityException();
            PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(src.packageName);
            if(android.os.Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            id=installer.createSession(params);
            try(PackageInstaller.Session session=installer.openSession(id)){
                try(FileInputStream in=new FileInputStream(file);OutputStream out=session.openWrite("base.apk",0,file.length())){
                    byte[] buf=new byte[32768];int k;
                    while((k=in.read(buf))!=-1)out.write(buf,0,k);
                    session.fsync(out);
                }
                Intent result=new Intent(a,InstallResult.class);
                PendingIntent callback=PendingIntent.getBroadcast(a,id,result,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_MUTABLE);
                session.commit(callback.getIntentSender());id=-1;
            }
        }catch(Exception e){notice(a,"Проверка обновления не пройдена. Текущая версия сохранена.");}
        finally{if(id!=-1)installer.abandonSession(id);file.delete();}
    }
}
