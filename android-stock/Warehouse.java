package ru.hulkbike.warehouse;
import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;

public final class Warehouse extends Activity {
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
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        WebView.setWebContentsDebuggingEnabled(Channel.LOCAL);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl(), origin = Uri.parse(Channel.URL);
                return !origin.getScheme().equals(target.getScheme()) || !origin.getAuthority().equals(target.getAuthority());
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
