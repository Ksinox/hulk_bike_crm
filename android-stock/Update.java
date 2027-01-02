package ru.hulkbike.warehouse;
import android.app.*;
import android.content.*;
import android.net.Uri;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import org.json.JSONObject;

// Updates are opened in the browser. The stock client never installs packages.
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
                        .setMessage("Скачайте подписанный APK в браузере. Текущую версию удалять не нужно.")
                        .setNegativeButton("Позже",null)
                        .setPositiveButton("Открыть в браузере",(d,i)->{
                            try{
                                URL base=new URL(Channel.URL);
                                URL apk=new URL(base,"HulkStock-preview-"+n+".apk");
                                if(!apk.getProtocol().equals("https"))throw new IOException();
                                a.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(apk.toString())));
                            }catch(Exception e){notice(a,"Не удалось открыть ссылку обновления");}
                        }).show();
                });
            }catch(Exception e){notice(a,"Не удалось проверить версию. Проверьте сеть и повторите позже.");}
        }).start();
    }
}
