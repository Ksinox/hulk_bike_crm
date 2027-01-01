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
    private Dashboard home;
    private int scanId;
    private void display(JSONObject model)throws JSONException{
        if(model==null){
            if(home!=null){root.removeView(home);home=null;}
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            return;
        }
        Dashboard next=new Dashboard(this,model,action->{
            if(action.equals("update"))Update.check(this);
            else web.evaluateJavascript("window.androidAction("+JSONObject.quote(action)+")",null);
        });
        if(home!=null){next.setScrollY(home.getScrollY());root.removeView(home);}
        home=next;
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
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
        getWindow().setStatusBarColor(Color.WHITE);
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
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
                    if(model.has("toast")){
                        Toast.makeText(Warehouse.this,model.getString("toast"),Toast.LENGTH_SHORT).show();
                    }else if(model.has("camera")){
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
