package ru.hulkbike.warehouse;
import android.app.*;
import android.content.Intent;
import android.graphics.*;
import android.hardware.Camera;
import android.os.*;
import android.view.*;
import android.widget.*;
import com.google.zxing.Result;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity {
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy=new AtomicBoolean();
    private Camera camera;
    private TextureView preview;
    private TextView hint;
    private int width,height,angle,epoch;
    private boolean reviewing,active,snap;
    private boolean photoMode(){return getIntent().getBooleanExtra("photo",false);}
    private Reader decoder;
    private final int navy=0xff141922, blue=0xff2054f4;
    private int dp(int x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private TextView text(String title,int size){
        TextView v=new TextView(this);v.setText(title);v.setTextColor(Color.WHITE);
        v.setTypeface(new Typeface.Builder(getAssets(),"visual/Manrope.ttf").setFontVariationSettings("'wght' 720").build());v.setTextSize(size);v.setGravity(Gravity.CENTER);v.setPadding(dp(8),dp(8),dp(8),dp(8));return v;
    }
    private Button btn(String label,Runnable task){
        Button b=new Button(this);b.setText(label);b.setTypeface(new Typeface.Builder(getAssets(),"visual/Manrope.ttf").setFontVariationSettings("'wght' 750").build());b.setAllCaps(false);b.setTextSize(14);
        boolean primary=label.equals("Подтвердить"),close=label.equals("× Закрыть");
        int fg=primary?Color.WHITE:blue;
        b.setMinHeight(dp(50));b.setMinimumHeight(dp(50));b.setMinWidth(dp(48));b.setMinimumWidth(dp(48));
        b.setPadding(dp(9),dp(8),dp(9),dp(8));b.setTextColor(fg);
        b.setStateListAnimator(null);b.setElevation(0);
        b.setBackground(new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x282578ff),
            Dashboard.shape(primary?blue:0xfff1f5ff,dp(14)),null));
        if(close||primary||label.equals("Ещё раз")){
            if(close)b.setText("Закрыть");
            android.graphics.drawable.Drawable icon=Dashboard.glyph(this,close?"close":primary?"ok":"retry",fg);
            icon.setBounds(0,0,dp(17),dp(17));b.setCompoundDrawablePadding(dp(4));
            b.setCompoundDrawables(icon,null,null,null);
        }
        b.setOnClickListener(v->task.run());return b;
    }
    private LinearLayout row(){LinearLayout v=new LinearLayout(this);v.setGravity(Gravity.CENTER);return v;}
    private void weight(LinearLayout parent,View child){
        parent.addView(child,new LinearLayout.LayoutParams(parent.getOrientation()==0?0:-1,parent.getOrientation()==0?-2:0,1));
    }
    private void finishRead(String mode,String code){
        if(photoMode()&&!mode.equals("photo")){finish();return;}
        setResult(RESULT_OK,new Intent().putExtra("mode",mode).putExtra("code",code));finish();
    }
    public void onCreate(Bundle state){
        super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(navy);
        if(checkSelfPermission(android.Manifest.permission.CAMERA)!=0)requestPermissions(new String[]{android.Manifest.permission.CAMERA},7);
        else start();
    }
    public void onRequestPermissionsResult(int n,String[] p,int[] r){
        if(r.length==1&&r[0]==0)start();else finishRead("manual","");
    }
    protected void onResume(){super.onResume();active=true;open();}
    protected void onPause(){active=false;stop();super.onPause();}
    protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
    private LinearLayout controls;
    private void start(){
        reviewing=false;preview=new TextureView(this);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(navy);root.addView(preview);
        if(!photoMode())root.addView(new View(this){
            final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            protected void onDraw(Canvas c){
                int w=getWidth(),h=getHeight(),m=w/14,a=h/2-w/4,b=h/2+w/4;
                paint.setColor(0x70020c19);c.drawRect(0,0,w,a,paint);c.drawRect(0,b,w,h,paint);
                paint.setColor(Color.WHITE);paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(dp(2));
                c.drawRoundRect(m,a,w-m,b,dp(14),dp(14),paint);
                paint.setColor(0xff77e1ff);c.drawLine(m+10,h/2,w-m-10,h/2,paint);paint.setStyle(Paint.Style.FILL);
            }
        });
        LinearLayout top=row();top.setPadding(dp(8),dp(7),dp(8),dp(7));top.setBackgroundColor(0xb510233b);
        weight(top,text(photoMode()?"Фото товара":"Сканировать",18));top.addView(btn("×  Закрыть",this::finish));
        root.addView(top,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        LinearLayout bottom=row();bottom.setOrientation(1);bottom.setBackgroundColor(0xc010233b);
        hint=text(photoMode()?"Коснитесь товара для фокусировки":"Наведите рамку на весь код",16);bottom.addView(hint);
        controls=row();controls.setPadding(dp(4),0,dp(4),dp(10));
        controls.setDividerDrawable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT){
            @Override public int getIntrinsicWidth(){return dp(7);}
        });
        controls.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
        if(photoMode())controls.addView(btn("Снять",()->snap=true));else controls.addView(btn("Ввести вручную",()->finishRead("manual","")));
        bottom.addView(controls);root.addView(bottom,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        setContentView(root);
        preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){open();}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture t){stop();return true;}
            public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){fit();}
            public void onSurfaceTextureUpdated(SurfaceTexture t){}
        });
        preview.setOnClickListener(v->focus());
    }
    private void fit(){
        if(camera==null||width==0)return;
        float aspect=angle%180==0?(float)width/height:(float)height/width;
        float scale=aspect*preview.getHeight()/preview.getWidth();
        Matrix m=new Matrix();m.setScale(Math.max(1,scale),Math.max(1,1/scale),preview.getWidth()/2f,preview.getHeight()/2f);
        preview.setTransform(m);
    }
    private void stop(){
        epoch++;
        Camera c=camera;camera=null;
        if(c!=null){try{c.setPreviewCallbackWithBuffer(null);c.stopPreview();}catch(RuntimeException ignored){}c.release();}
    }
    private void focus(){
        if(camera==null)return;
        try{camera.cancelAutoFocus();camera.autoFocus((ok,c)->{if(c==camera)try{c.cancelAutoFocus();}catch(RuntimeException ignored){}});}
        catch(RuntimeException ignored){}
    }
    private void open(){
        if(!active||camera!=null||reviewing||preview==null||!preview.isAvailable())return;
        try{
            Camera.CameraInfo info=new Camera.CameraInfo();int id=0;
            for(int i=0;i<Camera.getNumberOfCameras();i++){
                Camera.getCameraInfo(i,info);if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK){id=i;break;}
            }
            Camera.getCameraInfo(id,info);angle=info.orientation;
            Camera c=camera=Camera.open(id);
            Camera.Parameters params=c.getParameters();
            Camera.Size best=null;
            for(Camera.Size s:params.getSupportedPreviewSizes()){
                if(best==null||Math.abs(s.width*s.height-921600)<Math.abs(best.width*best.height-921600))best=s;
            }
            width=best.width;height=best.height;params.setPreviewSize(width,height);
            params.setPreviewFormat(ImageFormat.NV21);
            for(String mode:new String[]{"continuous-picture","continuous-video","auto"}){
                if(params.getSupportedFocusModes().contains(mode)){params.setFocusMode(mode);break;}
            }
            c.setParameters(params);c.setDisplayOrientation(angle);
            c.setPreviewTexture(preview.getSurfaceTexture());fit();
            while(controls.getChildCount()>1)controls.removeViewAt(1);
            if(params.getSupportedFlashModes()!=null&&params.getSupportedFlashModes().contains("torch"))
                controls.addView(btn("Фонарик",()->{
                    try{Camera.Parameters p=c.getParameters();p.setFlashMode("torch".equals(p.getFlashMode())?"off":"torch");c.setParameters(p);}
                    catch(RuntimeException e){hint.setText("Фонарик недоступен");}
                }));
            if(params.isZoomSupported())controls.addView(btn("Зум",()->{
                try{Camera.Parameters p=c.getParameters();int target=0;
                    if(p.getZoom()==0)while(target<p.getMaxZoom()&&p.getZoomRatios().get(target)<180)target++;
                    p.setZoom(target);c.setParameters(p);
                }catch(RuntimeException ignored){}
            }));
            final int run=++epoch;
            decoder=new Reader();
            c.setPreviewCallbackWithBuffer((bytes,cam)->{
                if(cam!=camera||run!=epoch||bytes==null)return;
                if(photoMode()&&!snap){cam.addCallbackBuffer(bytes);return;}
                snap=false;
                if(!busy.compareAndSet(false,true)){cam.addCallbackBuffer(bytes);return;}
                final int w=width,h=height,rot=angle;
                final Reader reader=decoder;
                worker.execute(()->{
                    Result r=photoMode()?null:reader.read(bytes,w,h,rot%180!=0,SystemClock.elapsedRealtime());
                    Bitmap photo=null;
                    if(r!=null||photoMode()){
                        ByteArrayOutputStream jpeg=new ByteArrayOutputStream();
                        new YuvImage(bytes,ImageFormat.NV21,w,h,null).compressToJpeg(new Rect(0,0,w,h),96,jpeg);
                        byte[] image=jpeg.toByteArray();Bitmap raw=BitmapFactory.decodeByteArray(image,0,image.length);
                        Matrix m=new Matrix();m.setRotate(rot);photo=Bitmap.createBitmap(raw,0,0,w,h,m,true);
                    }
                    if(photoMode()&&photo!=null){
                        try(java.io.OutputStream out=openFileOutput("photo.jpg",MODE_PRIVATE)){
                            photo.compress(Bitmap.CompressFormat.JPEG,82,out);
                            runOnUiThread(()->{if(run==epoch)finishRead("photo","");});
                        }catch(Exception e){runOnUiThread(this::finish);}
                        return;
                    }
                    final Bitmap still=photo;
                    runOnUiThread(()->{
                        busy.set(false);
                        if(run!=epoch||cam!=camera)return;
                        if(r!=null)review(r,still);else cam.addCallbackBuffer(bytes);
                    });
                });
            });
            for(int i=0;i<3;i++)c.addCallbackBuffer(new byte[width*height*3/2]);
            c.startPreview();
            if("auto".equals(params.getFocusMode()))focus();
            hint.postDelayed(()->{if(epoch==run)hint.setText("Уберите блик. Коснитесь экрана для фокусировки");},1800);
        }catch(Exception e){stop();finishRead("fallback","");}
    }
    void review(Result r,Bitmap image){
        reviewing=true;stop();
        LinearLayout body=row();body.setOrientation(1);body.setBackgroundColor(NativeUI.WHITE);body.setPadding(dp(12),0,dp(12),dp(10));
        LinearLayout top=row();top.setPadding(dp(8),dp(7),dp(8),dp(7));TextView title=text("Проверка кода",19);title.setTextColor(NativeUI.INK);weight(top,title);top.addView(btn("× Закрыть",this::finish));body.addView(top);
        ImageView shot=new ImageView(this);shot.setImageBitmap(image);shot.setBackground(Dashboard.shape(0xff3f495c,dp(21)));shot.setClipToOutline(true);shot.setPadding(dp(10),dp(10),dp(10),dp(10));
        shot.setOnClickListener(v->shot.setScaleType(shot.getScaleType()==ImageView.ScaleType.CENTER_CROP?ImageView.ScaleType.FIT_CENTER:ImageView.ScaleType.CENTER_CROP));
        weight(body,shot);
        TextView note=text(r.getBarcodeFormat().toString().replace('_','-')+" · Сверьте цифры с этикеткой. Нажмите на код для правки.",14);note.setTextColor(NativeUI.DIM);body.addView(note);
        EditText code=new EditText(this);code.setText(r.getText());code.setSingleLine(true);code.setTextSize(23);
        code.setTextColor(NativeUI.INK);code.setBackground(Dashboard.shape(NativeUI.SURFACE,dp(14)));code.setGravity(Gravity.CENTER);code.setMinHeight(dp(54));
        code.setInputType(r.getText().matches("[0-9]+")?2:android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|1);
        LinearLayout.LayoutParams edit=new LinearLayout.LayoutParams(-1,-2);
        edit.setMargins(dp(10),dp(2),dp(10),dp(9));body.addView(code,edit);
        LinearLayout actions=row();actions.setPadding(dp(10),0,dp(10),dp(10));
        weight(actions,btn("Ещё раз",this::start));actions.addView(new Space(this),dp(8),1);
        Button use=btn("Подтвердить",()->{
            String v=code.getText().toString().trim();
            if(v.isEmpty()||v.length()>64||v.matches("(?s).*\\p{Cntrl}.*"))code.setError("Нужен код до 64 знаков");
            else finishRead("read",v);
        });
        weight(actions,use);body.addView(actions);
        setContentView(body);
    }
}
