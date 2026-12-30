package ru.hulkbike.warehouse;
import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;
import org.json.*;

public final class Warehouse extends Activity {
    private FrameLayout root;
    private ScrollView home;
    private int scanId;
    private int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private static final int NAVY=0xff0f2947, WHITE=0xffffffff, BLUE=0xff165ccc;
    private Button tile(String label,String action,int bg,int color) {
        Button b=new Button(this);
        b.setAllCaps(false);b.setTextSize(16);b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setText(label);b.setTextColor(color);b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(54));b.setPadding(dp(6),dp(10),dp(6),dp(10));
        GradientDrawable shape=new GradientDrawable();shape.setColor(bg);shape.setCornerRadius(dp(15));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x302873DD),shape,null));
        b.setOnClickListener(v->{
            if(action.equals("update"))Update.check(this);
            else web.evaluateJavascript("window.androidAction("+JSONObject.quote(action)+")",null);
        });
        return b;
    }
    private void add(LinearLayout box,View v){
        boolean row=box.getOrientation()==LinearLayout.HORIZONTAL;
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(row?0:-1,row?-1:-2,row?1:0);
        lp.setMargins(dp(4),dp(4),dp(4),dp(4));box.addView(v,lp);
    }
    private void display(JSONObject model)throws JSONException{
        if(home!=null){root.removeView(home);home=null;}
        if(model==null)return;
        home=new ScrollView(this);home.setBackgroundColor(0xffeff4fa);
        LinearLayout list=new LinearLayout(this);list.setOrientation(1);
        list.setPadding(dp(10),dp(8),dp(10),dp(18));home.addView(list);
        LinearLayout bar=new LinearLayout(this);
        add(bar,tile("☰  Меню","drawer",WHITE,NAVY));
        add(bar,tile(model.getString("role"),"profile",WHITE,NAVY));add(list,bar);
        Button place=tile(model.getString("title")+"  ▾\n"+model.getInt("items")+" поз.   ·   "+model.getLong("qty")+" шт.","locations",NAVY,WHITE);
        place.setTextSize(19);place.setMinHeight(dp(82));add(list,place);
        Button scan=tile("▥    Сканировать код","scan",0xff71edc6,NAVY);scan.setTextSize(18);add(list,scan);
        JSONArray actions=model.getJSONArray("buttons");
        LinearLayout row=null;
        Button mode=null,desk=null;
        for(int i=0;i<actions.length();i++){
            JSONArray entry=actions.getJSONArray(i);
            String key=entry.getString(0),text=entry.getString(1);
            if(key.equals("catalog"))text="Товары";
            if(key.equals("docs"))text=text.split(" · ")[0];
            if(key.equals("scan")||key.equals("drawer")||key.equals("profile")||key.equals("locations"))continue;
            if(key.equals("testProfile")){mode=tile(text,key,0xffffedc5,NAVY);continue;}
            if(key.equals("desk")){desk=tile(text,key,BLUE,WHITE);continue;}
            if(row==null){row=new LinearLayout(this);row.setMinimumHeight(dp(76));list.addView(row);}
            add(row,tile(text,key,WHITE,NAVY));
            if(row.getChildCount()==2)row=null;
        }
        if(desk!=null)add(list,desk);
        if(mode!=null)add(list,mode);
        add(list,tile("Обновиться  ·  "+Update.installed(this),"update",0xffdbe8ff,BLUE));
        root.addView(home);
    }
    private boolean trusted(String url){
        return url!=null&&url.split("[?#]",2)[0].equals(Channel.URL);
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=81||!trusted(web.getUrl()))return;
        String mode=result==RESULT_OK&&data!=null?data.getStringExtra("mode"):"cancel";
        String code=data==null?"":data.getStringExtra("code");
        web.evaluateJavascript("window.androidRead("+scanId+","+JSONObject.quote(mode)+","+JSONObject.quote(code)+")",null);
    }
    private WebView web;
    private PermissionRequest pending;
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code!=11 || pending==null)return;
        if(results.length==1 && results[0]==0)pending.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else pending.deny();
        pending=null;
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        root=new FrameLayout(this);
        root.addView(web);setContentView(root);
        getWindow().setStatusBarColor(NAVY);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        WebView.setWebContentsDebuggingEnabled(Channel.LOCAL);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                Uri uri=req.getUrl(),base=Uri.parse(Channel.URL);
                if(!base.getScheme().equals(uri.getScheme())||!base.getAuthority().equals(uri.getAuthority()))return null;
                String name=uri.getLastPathSegment();
                if(name!=null&&uri.getEncodedPath().equals("/stock-terminal/"+name)&&name.matches("[a-zA-Z0-9._-]+[.](js|html|css|txt)")){
                    String mime=name.endsWith(".js")?"application/javascript":name.endsWith(".css")?"text/css":name.endsWith(".html")?"text/html":"text/plain";
                    try{
                        return new WebResourceResponse(mime,"UTF-8",200,"OK",java.util.Collections.singletonMap("Cache-Control","no-store"),getAssets().open(name));
                    }catch(java.io.IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not bundled",null,null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !trusted(request.getUrl().toString());
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame() && !isFinishing())
                    new AlertDialog.Builder(Warehouse.this).setTitle("Нет связи с CRM")
                        .setMessage("Проверьте интернет и повторите попытку.")
                        .setPositiveButton("Повторить", (dialog, id) -> web.loadUrl(Channel.URL))
                        .setNegativeButton("Закрыть", (dialog, id) -> finish()).show();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onJsPrompt(WebView view,String url,String message,String value,JsPromptResult result){
                if(!trusted(url)||!"stock.android".equals(message)||!trusted(view.getUrl()))return false;
                try{
                    JSONObject model=new JSONObject(value);
                    if(model.has("camera")){
                        scanId=model.getInt("camera");
                        startActivityForResult(new Intent(Warehouse.this,ScanActivity.class),81);
                    }else display(model.optJSONObject("home"));
                    result.confirm("ok");
                }catch(Exception ex){result.cancel();}
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request){
                Uri origin=Uri.parse(Channel.URL);
                if(pending!=null || !origin.getScheme().equals(request.getOrigin().getScheme())
                    || !origin.getAuthority().equals(request.getOrigin().getAuthority())
                    || !java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)){
                    request.deny();
                    return;
                }
                if(checkSelfPermission(android.Manifest.permission.CAMERA)==0)
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else{
                    pending=request;
                    requestPermissions(new String[]{android.Manifest.permission.CAMERA},11);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){
                if(request==pending)pending=null;
            }
        });
        web.loadUrl(Channel.URL);
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }
    @Override protected void onPause() {
        CookieManager.getInstance().flush();
        web.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        web.onResume();
    }
}
