package ru.hulkbike.warehouse.demo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintManager;
import android.webkit.*;

public class Warehouse extends Activity {
    private String exportData;
    private WebView web;
    private ValueCallback<Uri[]> picker;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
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
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> answer, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = answer;
                try { startActivityForResult(params.createIntent(), 1); }
                catch (Exception ex) { picker.onReceiveValue(null); picker = null; }
                return true;
            }
        });
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void exportFile(final String name, final String data, final String type, final boolean share) {
                if (!"text/html".equals(type) && !"application/json".equals(type)) return;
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
                    exportData = data;
                    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                    create.setType(type).putExtra(Intent.EXTRA_TITLE, name);
                    startActivityForResult(create, 2);
                }});
            }
            @JavascriptInterface public void printDocument() {
                runOnUiThread(new Runnable(){public void run() {
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    pm.print("Склад", web.createPrintDocumentAdapter("Склад"), null);
                }});
            }
        }, "WarehousePreview");
        web.loadUrl("file:///android_asset/index.html");
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 2 && exportData != null) {
            if (result == RESULT_OK && data != null && data.getData() != null) {
                try (java.io.OutputStream dest = getContentResolver().openOutputStream(data.getData())) {
                    dest.write(exportData.getBytes(java.nio.charset.StandardCharsets.UTF_8));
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

