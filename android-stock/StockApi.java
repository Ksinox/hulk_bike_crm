package ru.hulkbike.warehouse;
import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.text.*;
import android.net.Uri;
import java.io.*;
import java.util.*;
import java.util.function.*;
import org.json.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.net.*;
import java.security.KeyStore;
import android.security.keystore.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import static java.nio.charset.StandardCharsets.UTF_8;

final class StockApi {
    static final String BASE=Channel.LOCAL?"http://127.0.0.1:45439/api/":"https://api-preview.104-128-128-96.sslip.io/api/";
    private final SharedPreferences storage;
    private static final String SESSION="stockSession";
    StockApi(Context activity){storage=activity.getSharedPreferences("stock",0);}
    static class Failure extends IOException {
        final int status;
        Failure(int status,String message){super(message);this.status=status;}
    }
    private SecretKey key() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(SESSION))return (SecretKey)store.getKey(SESSION,null);
        KeyGenerator g=KeyGenerator.getInstance("AES","AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(SESSION,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return g.generateKey();
    }
    private String session;
    void clear(){session="";storage.edit().remove(SESSION).apply();}
    private String getSession(){
        if(session==null)try{
            String entry=storage.getString(SESSION,"");
            if(entry.isEmpty())return session="";
            String[] p=entry.split(":");
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.getDecoder().decode(p[0])));
            session=new String(c.doFinal(Base64.getDecoder().decode(p[1])),UTF_8);
        }catch(Exception e){clear();}
        return session;
    }
    private void save(String value)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key());
        String entry=Base64.getEncoder().encodeToString(c.getIV())+":"+Base64.getEncoder().encodeToString(c.doFinal(value.getBytes(UTF_8)));
        storage.edit().putString(SESSION,entry).apply();session=value;
    }
    static byte[] read(InputStream is,int max)throws IOException{
        try(InputStream input=is;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[16384];int n;
            while((n=input.read(buf))!=-1){
                if(n+out.size()>max)throw new Failure(413,"Файл слишком большой");
                out.write(buf,0,n);
            }
            return out.toByteArray();
        }
    }
    JSONObject call(String path,String json,boolean demo,boolean adminView)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL(BASE+path).openConnection();
        try{
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(10000);c.setReadTimeout(25000);
            c.setUseCaches(false);
            if(!getSession().isEmpty())c.setRequestProperty("Cookie",session);
            if(demo&&path.startsWith("stock"))c.setRequestProperty("X-Stock-Preview",adminView?"admin-demo":"mechanic-demo");
            if(json!=null){
                c.setDoOutput(true);c.setRequestMethod("POST");c.setRequestProperty("Content-Type","application/json");
                byte[] bytes=json.getBytes(UTF_8);c.setFixedLengthStreamingMode(bytes.length);
                try(OutputStream o=c.getOutputStream()){o.write(bytes);}
            }
            int code=c.getResponseCode();
            if(code<200||code>=300){
                String msg=code==401?"Проверьте профиль и пароль":code==403?"Нет доступа":code==429?"Слишком много попыток. Попробуйте позже":"Ошибка сервера · "+code;
                try{msg=new JSONObject(new String(read(c.getErrorStream(),64000),UTF_8)).optString("message",msg);}catch(Exception ignored){}
                if(code==401)clear();
                throw new Failure(code,msg);
            }
            if(path.equals("auth/logout"))clear();
            if(path.equals("auth/login")){
                String cookie=c.getHeaderField("Set-Cookie");
                if(cookie==null||!cookie.startsWith("hulk_session="))throw new Failure(401,"Не удалось получить сеанс");
                save(cookie.split(";",2)[0]);
            }
            byte[] result=read(c.getInputStream(),24*1024*1024);
            if(path.startsWith("stock/photo/"))return new JSONObject().put("jpeg",result);
            String text=new String(result,UTF_8).trim();
            return text.isEmpty()?new JSONObject():text.startsWith("[")?new JSONObject().put("items",new JSONArray(text)):new JSONObject(text);
        }finally{c.disconnect();}
    }
}
