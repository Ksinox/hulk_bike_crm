package ru.hulkbike.warehouse.demo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintManager;
import android.webkit.*;

public class Warehouse extends Activity {
    // Только файлы предпросмотра, доступ получателю выдаётся через системный диалог.
    public static final class PhotoProvider extends android.content.ContentProvider {
        @Override public boolean onCreate() { return true; }
        private java.io.File photo(Uri uri) {
            String name = uri.getLastPathSegment();
            if (name == null || !name.matches(CACHE_NAME) || uri.getPathSegments().size() != 1)
                throw new IllegalArgumentException();
            return new java.io.File(getContext().getCacheDir(), name);
        }
        @Override public String getType(Uri uri) {
            String name=photo(uri).getName();
            return name.endsWith(".pdf")?"application/pdf":name.endsWith(".xlsx")?XLS:"image/jpeg";
        }
        @Override public android.os.ParcelFileDescriptor openFile(Uri uri, String mode) throws java.io.FileNotFoundException {
            if (!"r".equals(mode)) throw new java.io.FileNotFoundException();
            return android.os.ParcelFileDescriptor.open(photo(uri), android.os.ParcelFileDescriptor.MODE_READ_ONLY);
        }
        @Override public android.database.Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
            java.io.File f = photo(uri);
            android.database.MatrixCursor c = new android.database.MatrixCursor(new String[]{"_display_name","_size"});
            c.addRow(new Object[]{f.getName().endsWith(".jpg")?"Фото.jpg":uri.getQueryParameter("name"), f.length()});
            return c;
        }
        @Override public Uri insert(Uri uri, android.content.ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, android.content.ContentValues values, String where, String[] args) { throw new UnsupportedOperationException(); }
        @Override public int delete(Uri uri, String where, String[] args) { throw new UnsupportedOperationException(); }
    }
    private void sharePhoto(String data) {
        try {
            if(data == null || data.length() > 900000 || !data.startsWith("/9j/")) return;
            final String key = "photo-" + java.util.UUID.randomUUID() + ".jpg";
            java.io.File folder = getCacheDir();
            java.io.File[] files = folder.listFiles();
            if (files != null) for (java.io.File old : files)
                if (old.getName().matches("photo-[a-f0-9-]{36}[.]jpg") && old.lastModified() < System.currentTimeMillis() - 86400000L) old.delete();
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(folder,key))) {
                out.write(android.util.Base64.decode(data, android.util.Base64.DEFAULT));
            }
            final Uri photo = Uri.parse("content://" + getPackageName() + ".photos/" + key);
            runOnUiThread(new Runnable(){ public void run(){
                if (isFinishing() || !HOME.equals(web.getUrl())) return;
                Intent send = new Intent(Intent.ACTION_SEND).setType("image/jpeg");
                send.putExtra(Intent.EXTRA_STREAM, photo);
                send.setClipData(android.content.ClipData.newRawUri("Фото",photo));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(send,"Поделиться фотографией"));
            }});
        } catch(Exception error) {
            runOnUiThread(new Runnable(){ public void run(){
                android.widget.Toast.makeText(Warehouse.this,"Не удалось подготовить фотографию",android.widget.Toast.LENGTH_SHORT).show();
            }});
        }
    }
    // Сохраняем файлы по одному. В памяти находится только один готовый PDF.
    private static final String XLS = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final int PICK_JOURNAL = 206;
    private static final String CACHE_NAME = "(photo-[a-f0-9-]{36}[.]jpg|batch-[a-f0-9-]{36}[.](pdf|xlsx))";
    private Uri lastFolder;
    private Batch batch;
    private void message(String text) {
        android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show();
    }
    private final class Batch {
        final org.json.JSONArray files;
        final boolean sharing;
        final int width;
        final String mime;
        final java.util.ArrayList<Uri> streams = new java.util.ArrayList<>();
        int index;
        Uri folder;
        Batch(String json,int w,boolean share) throws Exception {
            files=new org.json.JSONArray(json);
            width=w;
            sharing=share;
            mime=w==0?XLS:"application/pdf";
            if(files.length()==0 || w<0 || w>5000)throw new IllegalArgumentException();
            for(int i=0;i<files.length();i++){
                org.json.JSONObject row=files.getJSONObject(i);
                String name=row.getString("name");
                if(!name.endsWith(width==0?".xlsx":".pdf") || name.contains("/") || name.contains("\\")
                    || name.length()>140 || row.getString("data").isEmpty())throw new IllegalArgumentException();
            }
        }
        void begin(){
            if(sharing){next();return;}
            if(lastFolder==null){pick();return;}
            new android.app.AlertDialog.Builder(Warehouse.this)
                .setTitle("Куда сохранить документы?")
                .setMessage(Uri.decode(lastFolder.getLastPathSegment()))
                .setPositiveButton("В эту папку",new android.content.DialogInterface.OnClickListener(){public void onClick(android.content.DialogInterface d,int w){use(lastFolder);}})
                .setNegativeButton("В другую",new android.content.DialogInterface.OnClickListener(){public void onClick(android.content.DialogInterface d,int w){pick();}})
                .setOnCancelListener(new android.content.DialogInterface.OnCancelListener(){public void onCancel(android.content.DialogInterface d){batch=null;}}).show();
        }
        void pick(){
            try {
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION),PICK_JOURNAL);
            }catch(RuntimeException e){fail();}
        }
        void use(Uri uri){
            try {
                folder=android.provider.DocumentsContract.buildDocumentUriUsingTree(uri,
                    android.provider.DocumentsContract.getTreeDocumentId(uri));
                lastFolder=uri;
                next();
            } catch(RuntimeException e){fail();}
        }
        void fail(){
            if(batch!=this)return;
            batch=null;
            if(!sharing)lastFolder=null;
            message(sharing?"Не удалось подготовить файлы":"Выгрузка остановлена. Сохранено "+index+" из "+files.length());
        }
        void next(){
            if(batch!=this || isDestroyed())return;
            if(index==files.length()){
                try {
                    if(sharing)send();
                    else message("Сохранено файлов: "+index);
                    batch=null;
                }catch(RuntimeException e){fail();}
                return;
            }
            org.json.JSONObject row=files.optJSONObject(index);
            if(width>0)makePdf(row.optString("name"),row.optString("data"),width);
            else write(null);
        }
        void write(final byte[] pdf){
            final org.json.JSONObject row=files.optJSONObject(index);
            final String name=row.optString("name");
            new Thread(new Runnable(){public void run(){
                try{
                    byte[] data=pdf!=null ? pdf : android.util.Base64.decode(row.getString("data"),android.util.Base64.DEFAULT);
                    if(sharing){
                        String key="batch-"+java.util.UUID.randomUUID()+(width==0?".xlsx":".pdf");
                        java.io.File[] old=getCacheDir().listFiles();
                        if(old!=null && index==0)for(java.io.File f:old)
                            if(f.getName().matches(CACHE_NAME) && f.lastModified()<System.currentTimeMillis()-86400000L) f.delete();
                        try(java.io.OutputStream dest=new java.io.FileOutputStream(new java.io.File(getCacheDir(),key))){
                            dest.write(data);
                        }
                        streams.add(Uri.parse("content://"+getPackageName()+".photos/"+key)
                            .buildUpon().appendQueryParameter("name",name).build());
                    }else{
                        Uri target=android.provider.DocumentsContract.createDocument(getContentResolver(),folder,mime,name);
                        if(target==null)throw new java.io.IOException();
                        try(java.io.OutputStream dest=getContentResolver().openOutputStream(target)){
                            dest.write(data);
                        }catch(Exception e){
                            try{android.provider.DocumentsContract.deleteDocument(getContentResolver(),target);}catch(Exception ignored){}
                            throw e;
                        }
                    }
                    runOnUiThread(new Runnable(){public void run(){index++;next();}});
                }catch(Exception e){runOnUiThread(new Runnable(){public void run(){fail();}});}
            }},"JournalFile").start();
        }
        void send(){
            Intent intent=new Intent(streams.size()==1?Intent.ACTION_SEND:Intent.ACTION_SEND_MULTIPLE).setType(mime);
            if(streams.size()==1)intent.putExtra(Intent.EXTRA_STREAM,streams.get(0));
            else intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM,streams);
            android.content.ClipData clip=android.content.ClipData.newRawUri("Документы",streams.get(0));
            for(int i=1;i<streams.size();i++)clip.addItem(new android.content.ClipData.Item(streams.get(i)));
            intent.setClipData(clip);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(intent,"Отправить документы"));
        }
    }

    private byte[] exportData;
    private WebView web;
    private static final String HOME = "file:///android_asset/index.html";
    private PermissionRequest pendingCamera;
    private void answerCamera(boolean allowed) {
        PermissionRequest request = pendingCamera;
        pendingCamera = null;
        if (request == null) return;
        if (allowed && HOME.equals(web.getUrl())) request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        else request.deny();
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == 3) answerCamera(results.length == 1 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED);
    }
    @Override protected void onPause() {
        web.evaluateJavascript("window.pauseStockCamera?.();window.stockVisibility?.(true)", null);
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.stockVisibility?.(false)", null);
    }
    @Override protected void onDestroy() {
        answerCamera(false);
        closePdfView();
        web.destroy();
        super.onDestroy();
    }
    // Снимок каждой страницы отдельно. В PDF не должны попадать кнопки или соседние страницы.
    private WebView pdfView;
    private void closePdfView() {
        if (pdfView == null) return;
        if (pdfView.getParent() instanceof android.view.ViewGroup)
            ((android.view.ViewGroup)pdfView.getParent()).removeView(pdfView);
        pdfView.destroy();
        pdfView = null;
    }
    private void pdfError() {
        closePdfView();
        if(batch!=null){batch.fail();return;}
        android.widget.Toast.makeText(this, "Не удалось создать PDF. Проверьте размер страницы.", android.widget.Toast.LENGTH_LONG).show();
    }
    private void makePdf(final String name, String html, int sheetWidth) {
        if (pdfView != null || exportData != null || !HOME.equals(web.getUrl())) return;
        final WebView view = new WebView(this);
        pdfView = view;
        WebSettings settings = view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setJavaScriptEnabled(true);
        settings.setTextZoom(100);
        view.setImportantForAccessibility(android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);
        // Фиксируем CSS-масштаб до загрузки. Изменение ширины после загрузки
        // заставляет WebView масштабировать уже свёрстанный лист второй раз.
        view.setInitialScale(100);
        settings.setUseWideViewPort(false);
        view.setTranslationX(-20000);
        addContentView(view,new android.view.ViewGroup.LayoutParams(Math.max(80, Math.min(5000, sheetWidth + 2)),1200));
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r){ return true; }
            @Override public void onPageFinished(WebView w, String url){
                if (pdfView != view) return;
                view.evaluateJavascript("Array.from(document.querySelectorAll('.pfSheet'),el=>{const r=el.getBoundingClientRect();return [r.top,r.width,r.height]})", new ValueCallback<String>() {
                    public void onReceiveValue(String result) {
                        if (pdfView != view) return;
                        try {
                            final org.json.JSONArray sizes = new org.json.JSONArray(result);
                            if (sizes.length()==0 || sizes.length()>500) throw new IllegalArgumentException();
                            final float density = 1;
                            final android.graphics.pdf.PdfDocument doc = new android.graphics.pdf.PdfDocument();
                            nextPage(view,doc,sizes,0,density,name);
                        } catch(Exception ex){ pdfError(); }
                    }
                });
            }
        });
        String meta = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\"><style>body{margin:0}*{-webkit-text-size-adjust:none}</style>";
        view.loadData(android.util.Base64.encodeToString((meta+html).getBytes(java.nio.charset.StandardCharsets.UTF_8),android.util.Base64.NO_WRAP),"text/html","base64");
    }
    private void nextPage(final WebView view, final android.graphics.pdf.PdfDocument doc,
                          final org.json.JSONArray sizes, final int index, final float density, final String name) {
        try {
            if (pdfView != view) { doc.close(); return; }
            final org.json.JSONArray size=sizes.getJSONArray(index);
            final float width=(float)size.getDouble(1),height=(float)size.getDouble(2);
            if(width<1||height<1||width*density>12000||height*density>20000) throw new IllegalArgumentException();
            android.view.ViewGroup.LayoutParams bounds=view.getLayoutParams();

            bounds.height=(int)Math.ceil(height*density)+2;
            view.setLayoutParams(bounds);
            view.evaluateJavascript("document.querySelectorAll('.pfSheet').forEach((el,i)=>el.style.display=i==="+index+"?'flex':'none')",null);
            view.postOnAnimation(new Runnable() {
                public void run() {
                    if (pdfView != view) { doc.close(); return; }
                    if(view.getWidth()!=bounds.width || view.getHeight()!=bounds.height){
                        int exact=android.view.View.MeasureSpec.EXACTLY;
                        view.measure(android.view.View.MeasureSpec.makeMeasureSpec(bounds.width,exact),
                            android.view.View.MeasureSpec.makeMeasureSpec(bounds.height,exact));
                        view.layout(0,0,bounds.width,bounds.height);
                    }
                    // При снимке WebView узкие полосы округляются до экранного пикселя.
                    // Переносим только штрихи JsBarcode в векторный слой текущей страницы.
                    String script = "(()=>{const page=document.querySelectorAll('.pfSheet')["+index+"],box=page.getBoundingClientRect();"+
                        "return Array.from(page.querySelectorAll('svg.pfBarcode g rect'),el=>{const b=el.getBoundingClientRect();"+
                        "el.style.visibility='hidden';return [b.left-box.left,b.top-box.top,b.right-box.left,b.bottom-box.top]})})()";
                    view.evaluateJavascript(script, new ValueCallback<String>() {
                      public void onReceiveValue(final String bars) {
                        if (pdfView != view) { doc.close(); return; }
                        view.postVisualStateCallback(index, new WebView.VisualStateCallback(){
                        @Override public void onComplete(long id) {
                            if (pdfView != view) { doc.close(); return; }
                            try {
                                int w=Math.round(width*.75f),h=Math.round(height*.75f);
                                android.graphics.pdf.PdfDocument.Page p=doc.startPage(new android.graphics.pdf.PdfDocument.PageInfo.Builder(w,h,index+1).create());
                                try {
                                    android.graphics.Canvas c=p.getCanvas();
                                    float scale=view.getScale();
                                    c.scale(w/(width*scale),h/(height*scale));
                                    c.save();
                                    view.draw(c);
                                    c.restore();
                                    c.scale(scale,scale);
                                    android.graphics.Paint ink=new android.graphics.Paint();
                                    ink.setColor(android.graphics.Color.BLACK);
                                    org.json.JSONArray lines=new org.json.JSONArray(bars);
                                    for(int j=0;j<lines.length();j++) {
                                        org.json.JSONArray r=lines.getJSONArray(j);
                                        c.drawRect((float)r.getDouble(0),(float)r.getDouble(1),
                                            (float)r.getDouble(2),(float)r.getDouble(3),ink);
                                    }
                                } finally { doc.finishPage(p); }
                                if(index+1<sizes.length()){ nextPage(view,doc,sizes,index+1,density,name); return; }
                                java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream();
                                doc.writeTo(bytes);
                                closePdfView();
                                if(batch!=null){
                                    batch.write(bytes.toByteArray());
                                    doc.close();
                                    return;
                                }
                                Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                                save.setType("application/pdf").putExtra(Intent.EXTRA_TITLE,name);
                                exportData=bytes.toByteArray();
                                startActivityForResult(save,2);
                            } catch(Exception ex){exportData=null;pdfError();}
                            doc.close();
                        }
                        });
                      }
                    });
                }
            });
        } catch(Exception ex){doc.close();pdfError();}
    }
    private ValueCallback<Uri[]> picker;
    private volatile boolean usePhotoPicker;
    private void applySystemBars(String mode) {
        boolean dark = "dark".equals(mode);
        boolean lesson = "lesson".equals(mode);
        android.view.Window window = getWindow();
        android.view.View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        flags &= ~(android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR |
                android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (!dark && !lesson) flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (!dark) flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(flags);
        window.setStatusBarColor(lesson ? 0xff2054d3 : dark ? 0xff101724 : 0xffffffff);
        window.setNavigationBarColor(dark ? 0xff101724 : 0xffe7efff);
        if (android.os.Build.VERSION.SDK_INT >= 30 && window.getInsetsController() != null) {
            int nav = android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            int status = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
            window.getInsetsController().setSystemBarsAppearance(
                    dark ? 0 : lesson ? nav : nav | status, nav | status);
        }
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // На тестовом AVD программный слой в аппаратном окне дважды растеризует WebView.
        // Выбираем режим всего окна до создания контента. Телефоны используют ускорение.
        boolean stockAvd = "ranchu".equals(android.os.Build.HARDWARE) &&
                android.os.Build.PRODUCT.startsWith("sdk_phone64_x86");
        if (!stockAvd) {
            getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        }
        web = new WebView(this);
        web.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
        setContentView(web);
        applySystemBars("light");
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] inputs = request.getResources();
                if (pendingCamera != null || !HOME.equals(web.getUrl()) || !"file".equals(request.getOrigin().getScheme())
                        || inputs.length != 1 || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(inputs[0])) {
                    request.deny();
                    return;
                }
                pendingCamera = request;
                String camera = android.Manifest.permission.CAMERA;
                if (checkSelfPermission(camera) == android.content.pm.PackageManager.PERMISSION_GRANTED) answerCamera(true);
                else requestPermissions(new String[] { camera }, 3);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == pendingCamera) pendingCamera = null;
            }
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> answer, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = answer;
                try {
                    Intent pick = params.createIntent();
                    if ("image/*".equals(pick.getType())) {
                        if (usePhotoPicker && params.getMode() != FileChooserParams.MODE_OPEN_MULTIPLE) {
                            Intent photos = new Intent(Intent.ACTION_PICK, android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI);
                            try {
                                startActivityForResult(photos.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), 1);
                                return true;
                            } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                                android.widget.Toast.makeText(Warehouse.this, "Галерея недоступна. Выберите файл.", android.widget.Toast.LENGTH_SHORT).show();
                            }
                        }
                        pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
                        pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    }
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(pick, 1);
                }
                catch (Exception ex) { picker.onReceiveValue(null); picker = null; }
                return true;
            }
        });
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void photoPicker(boolean enabled) { usePhotoPicker = enabled; }
            @JavascriptInterface public void systemBars(final String mode) {
                runOnUiThread(new Runnable() { public void run() {
                    if (!isFinishing() && HOME.equals(web.getUrl())) applySystemBars(mode);
                }});
            }
            @JavascriptInterface public boolean softwareVideo() { return stockAvd; }
            @JavascriptInterface public void contactAction(final String mode, final String value) {
                runOnUiThread(new Runnable() { public void run() {
                    String action;
                    Uri uri;
                    if ("wa".equals(mode) || "business".equals(mode)) {
                        if (value == null || !value.matches("[1-9][0-9]{6,14}")) return;
                        boolean business = "business".equals(mode);
                        Intent chat = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + value))
                            .setPackage(business ? "com.whatsapp.w4b" : "com.whatsapp");
                        try { startActivity(chat); }
                        catch (android.content.ActivityNotFoundException ex) {
                            message(business ? "Установите WhatsApp Business" : "Установите WhatsApp");
                        }
                        return;
                    }
                    if ("tel".equals(mode) || "sms".equals(mode)) {
                        if (!value.matches("[+]?[0-9]{3,15}")) return;
                        action = "tel".equals(mode) ? Intent.ACTION_DIAL : Intent.ACTION_SENDTO;
                        uri = Uri.fromParts(mode, value, null);
                    } else if ("mailto".equals(mode)) {
                        action = Intent.ACTION_SENDTO;
                        uri = Uri.fromParts(mode, value, null);
                    } else if ("geo".equals(mode)) {
                        action = Intent.ACTION_VIEW;
                        uri = Uri.parse("geo:0,0?q=" + Uri.encode(value));
                    } else return;
                    try { startActivity(new Intent(action, uri)); }
                    catch (android.content.ActivityNotFoundException ex) {
                        android.widget.Toast.makeText(Warehouse.this, "Нет подходящего приложения", android.widget.Toast.LENGTH_SHORT).show();
                    }
                }});
            }
            @JavascriptInterface public void pickContact() {
                runOnUiThread(new Runnable() { public void run() {
                    try {
                        startActivityForResult(new Intent(Intent.ACTION_PICK,
                            android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI), 3);
                    } catch (android.content.ActivityNotFoundException ex) {
                        android.widget.Toast.makeText(Warehouse.this, "Нет приложения контактов", android.widget.Toast.LENGTH_SHORT).show();
                    }
                }});
            }
            @JavascriptInterface public void batchFiles(final String json, final int width, final boolean share) {
                try{
                    final Batch job=new Batch(json,width,share);
                    runOnUiThread(new Runnable(){public void run(){
                        if(!HOME.equals(web.getUrl()) || isDestroyed())return;
                        if(batch!=null || pdfView!=null || exportData!=null){message("Дождитесь окончания выгрузки");return;}
                        batch=job;
                        batch.begin();
                    }});
                }catch(Exception e){runOnUiThread(new Runnable(){public void run(){message("Проверьте документы перед выгрузкой");}});}
            }
            @JavascriptInterface public void savePdf(final String name, final String html, final int sheetWidth) {
                runOnUiThread(new Runnable(){ public void run(){ if(batch==null) makePdf(name,html,sheetWidth); else message("Дождитесь окончания выгрузки"); }});
            }
            @JavascriptInterface public void exportFile(final String name, final String data, final String type, final boolean share) {
                if ("image/jpeg".equals(type) && share) { sharePhoto(data); return; }
                final boolean binary = "application/zip".equals(type) || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(type);
                if (!binary && !"text/csv".equals(type) && !"text/html".equals(type) && !"application/json".equals(type)) return;
                final byte[] bytes;
                try {
                    bytes = binary ? android.util.Base64.decode(data, android.util.Base64.DEFAULT)
                            : data.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                } catch (IllegalArgumentException ex) { return; }
                runOnUiThread(new Runnable(){public void run() {
                    if (share && data.length() < 150000) {
                        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain");
                        send.putExtra(Intent.EXTRA_SUBJECT, name);
                        send.putExtra(Intent.EXTRA_TEXT, data);
                        if(send.resolveActivity(getPackageManager())!=null) {
                            startActivity(Intent.createChooser(send, name));
                            return;
                        }
                    }
                    if (exportData != null || batch!=null) return;
                    exportData = bytes;
                    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                    // Для application/json DocumentsUI дописывает .json к уже готовому имени .pf.
                    boolean isPrintForm = "application/json".equals(type) && name != null && name.endsWith(".pf");
                    create.setType(isPrintForm ? "application/x-stodo-print-form" : type)
                            .putExtra(Intent.EXTRA_TITLE, name);
                    try { startActivityForResult(create, 2); }
                    catch (android.content.ActivityNotFoundException ex) {
                        exportData = null;
                        android.widget.Toast.makeText(Warehouse.this, "Нет приложения для сохранения файлов", android.widget.Toast.LENGTH_LONG).show();
                    }
                }});
            }
            @JavascriptInterface public void printDocument() {
                runOnUiThread(new Runnable(){public void run() {
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    pm.print("Склад", web.createPrintDocumentAdapter("Склад"), null);
                }});
            }
        }, "WarehousePreview");
        web.loadUrl(HOME);
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if(request==PICK_JOURNAL && batch!=null){
            if(result==RESULT_OK && data!=null && data.getData()!=null)batch.use(data.getData());
            else batch=null;
            return;
        }
        if (request == 3 && result == RESULT_OK && data != null && data.getData() != null) {
            Uri selected = data.getData();
            if (!android.provider.ContactsContract.AUTHORITY.equals(selected.getAuthority())) return;
            String[] fields = {android.provider.ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                               android.provider.ContactsContract.CommonDataKinds.Phone.NUMBER};
            try (android.database.Cursor c = getContentResolver().query(selected, fields, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    web.evaluateJavascript("window.stockContact?.(" + org.json.JSONObject.quote(c.getString(0))
                        + "," + org.json.JSONObject.quote(c.getString(1)) + ")", null);
                }
            } catch (RuntimeException ex) {
                android.widget.Toast.makeText(this, "Не удалось открыть контакт", android.widget.Toast.LENGTH_SHORT).show();
            }
        }
        if (request == 2 && exportData != null) {
            if (result == RESULT_OK && data != null && data.getData() != null) {
                try (java.io.OutputStream dest = getContentResolver().openOutputStream(data.getData())) {
                    dest.write(exportData);
                    android.widget.Toast.makeText(this, "Файл сохранён", android.widget.Toast.LENGTH_SHORT).show();
                } catch (Exception ex) {
                    android.widget.Toast.makeText(this, "Не удалось записать файл", android.widget.Toast.LENGTH_LONG).show();
                }
            }
            exportData = null;
        }
        if (request == 1 && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            picker = null;
        }
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.warehouseBack?.()", new ValueCallback<String>(){ public void onReceiveValue(String handled) {
            if (!"true".equals(handled)) finish();
        }});
    }
}

