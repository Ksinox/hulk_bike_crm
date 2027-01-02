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
    private Typeface face(int w){return new Typeface.Builder(getAssets(),"visual/Manrope.ttf").setFontVariationSettings("'wght' "+w).build();}
    private android.graphics.drawable.Drawable glyph(String key,int size,int tint){
        try(java.io.InputStream input=getAssets().open("visual/"+key+".png")){
            android.graphics.drawable.Drawable d=new android.graphics.drawable.BitmapDrawable(getResources(),BitmapFactory.decodeStream(input));
            d.setTint(tint);d.setBounds(0,0,dp(size),dp(size));return d;
        }catch(Exception e){throw new IllegalStateException(key,e);}
    }
    private ImageButton round(String icon,String name,boolean light,Runnable click){
        ImageButton b=new ImageButton(this);
        b.setImageDrawable(glyph(icon,22,light?NativeUI.INK:Color.WHITE));b.setContentDescription(name);
        b.setScaleType(ImageView.ScaleType.FIT_CENTER);b.setPadding(dp(11),dp(11),dp(11),dp(11));
        b.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x302054f4),Dashboard.shape(light?NativeUI.SURFACE:0x800e172a,dp(22)),null));
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(44),dp(44)));
        b.setOnClickListener(v->click.run());return b;
    }
    private Button btn(String label,String icon,int bg,int fg,Runnable task){
        Button b=new Button(this,null,0);b.setTypeface(face(770));b.setAllCaps(false);b.setTextSize(15);
        b.setGravity(Gravity.CENTER);b.setMinimumHeight(dp(52));b.setMinHeight(dp(52));b.setTextColor(fg);
        b.setPadding(dp(7),dp(7),dp(7),dp(7));b.setContentDescription(label);
        b.setStateListAnimator(null);b.setElevation(0);
        b.setBackground(new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x402578ff),Dashboard.shape(bg,dp(17)),null));
        android.text.SpannableString caption=new android.text.SpannableString("  "+label);
        caption.setSpan(new android.text.style.ImageSpan(glyph(icon,19,fg),android.text.style.ImageSpan.ALIGN_BASELINE),0,1,33);
        b.setText(caption);b.setOnClickListener(v->task.run());return b;
    }
    private LinearLayout header(String title,boolean check){
        LinearLayout top=row();top.setPadding(dp(16),dp(8),dp(16),dp(8));
        top.addView(round("ArrowLeft","Закрыть",check,this::finish));
        TextView t=text(title,20);t.setTypeface(face(800));if(check)t.setTextColor(NativeUI.INK);weight(top,t);
        if(check)top.addView(new Space(this),dp(44),dp(44));
        else{
            flash=round("Flashlight","Фонарик",false,this::torch);flash.setVisibility(View.INVISIBLE);top.addView(flash);
        }
        return top;
    }
    private void torch(){
        if(camera==null)return;
        try{
            Camera.Parameters params=camera.getParameters();
            boolean on=!"torch".equals(params.getFlashMode());params.setFlashMode(on?"torch":"off");camera.setParameters(params);
            flash.setImageDrawable(glyph(on?"FlashlightOff":"Flashlight",22,on?0xffffdf7c:Color.WHITE));
            flash.setSelected(on);
        }catch(RuntimeException e){hint.setText("Фонарик недоступен");}
    }
    private ImageButton flash;
    private Button zoom;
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
    private boolean closing;
    private void unfold(View root,boolean reverse){
        Rect origin=getIntent().getParcelableExtra("origin");
        if(origin==null||!android.animation.ValueAnimator.areAnimatorsEnabled()){
            if(reverse)closeNow();
            return;
        }
        int[] location=new int[2];root.getLocationOnScreen(location);
        int x=origin.centerX()-location[0],y=origin.centerY()-location[1];
        float radius=(float)Math.hypot(root.getWidth(),root.getHeight()),small=Math.min(origin.width(),origin.height())*.45f;
        android.animation.Animator clip=ViewAnimationUtils.createCircularReveal(root,x,y,reverse?radius:small,reverse?small:radius);
        clip.setDuration(reverse?245:308);clip.setInterpolator(reverse?new android.view.animation.PathInterpolator(.36f,.03f,.45f,1)
            :new android.view.animation.PathInterpolator(.27f,.73f,.17f,1));
        if(reverse)clip.addListener(new android.animation.AnimatorListenerAdapter(){
            public void onAnimationEnd(android.animation.Animator a){closeNow();}
        });
        clip.start();
    }
    private void closeNow(){super.finish();overridePendingTransition(0,0);}
    public void finish(){
        if(closing)return;
        closing=true;
        View root=getWindow().getDecorView().findViewById(android.R.id.content);
        if(root!=null&&root.isAttachedToWindow()&&root.isLaidOut()&&active)unfold(root,true);else closeNow();
    }
    private void start(){
        reviewing=false;preview=new TextureView(this);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(navy);root.addView(preview);
        if(!photoMode())root.addView(new View(this){
            final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            protected void onDraw(Canvas c){
                int w=getWidth(),h=getHeight(),m=w/19,cy=Math.min(h/2,h-dp(261)-w/5),a=cy-w/5,b=cy+w/5;
                paint.setColor(0x70020c19);c.drawRect(0,0,w,a,paint);c.drawRect(0,b,w,h,paint);
                paint.setColor(Color.WHITE);paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(dp(2));
                c.drawRoundRect(m,a,w-m,b,dp(14),dp(14),paint);
                paint.setColor(0xff77e1ff);c.drawLine(m+10,cy,w-m-10,cy,paint);paint.setStyle(Paint.Style.FILL);
            }
        });
        root.addView(header(photoMode()?"Фото товара":"Сканер",false),new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        LinearLayout bottom=row();bottom.setOrientation(1);bottom.setPadding(dp(18),0,dp(18),dp(12));
        android.graphics.drawable.GradientDrawable gradient=new android.graphics.drawable.GradientDrawable(
          android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,new int[]{0x00141922,0xc4141922,navy});
        bottom.setBackground(gradient);
        hint=text(photoMode()?"Коснитесь товара для фокусировки":"Поместите код в рамку",19);
        bottom.addView(hint,-1,-2);
        Button capture=btn(photoMode()?"Снять":"Сфокусироваться",photoMode()?"Camera":"ScanLine",blue,Color.WHITE,()->{if(photoMode())snap=true;else focus();});
        bottom.addView(capture,-1,-2);
        zoom=btn("Приблизить","ZoomIn",0x38ffffff,Color.WHITE,()->{
            if(camera==null)return;
            try{
                Camera.Parameters p=camera.getParameters();int target=0;
                if(p.getZoom()==0)while(target<p.getMaxZoom()&&p.getZoomRatios().get(target)<180)target++;
                p.setZoom(target);camera.setParameters(p);zoom.setSelected(target>0);
                String caption=target>0?"Вернуть масштаб":"Приблизить";
                zoom.setText(caption);zoom.setContentDescription(caption);
            }catch(RuntimeException e){hint.setText("Масштаб недоступен");}
        });
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(10);bottom.addView(zoom,lp);
        zoom.setVisibility(View.GONE);
        if(!photoMode())bottom.addView(btn("Ввести вручную","Pencil",Color.TRANSPARENT,Color.WHITE,()->finishRead("manual","")),-1,-2);
        root.addView(bottom,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        setContentView(root);
        root.post(()->{if(!closing&&root.isAttachedToWindow())unfold(root,false);});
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
            if(params.getSupportedFlashModes()!=null&&params.getSupportedFlashModes().contains("torch"))flash.setVisibility(View.VISIBLE);
            if(params.isZoomSupported())zoom.setVisibility(View.VISIBLE);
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
                        if(run!=epoch||cam!=camera||closing)return;
                        if(r!=null)review(r,still);else cam.addCallbackBuffer(bytes);
                    });
                });
            });
            for(int i=0;i<3;i++)c.addCallbackBuffer(new byte[width*height*3/2]);
            c.startPreview();
            if("auto".equals(params.getFocusMode()))focus();
            if(!photoMode())hint.postDelayed(()->{if(epoch==run)hint.setText("Держите код в рамке без бликов");},3500);
        }catch(Exception e){stop();finishRead("fallback","");}
    }
    void review(Result r,Bitmap image){
        reviewing=true;stop();
        LinearLayout screen=new LinearLayout(this);screen.setOrientation(1);screen.setBackgroundColor(NativeUI.WHITE);
        screen.addView(header("Проверка кода",true));
        ScrollView scroll=new ScrollView(this);screen.addView(scroll,-1,-1);
        LinearLayout body=new LinearLayout(this);body.setOrientation(1);body.setPadding(dp(18),dp(8),dp(18),dp(16));scroll.addView(body,-1,-2);
        ImageView shot=new ImageView(this);
        Bitmap crop=image;
        if(image.getHeight()>image.getWidth()*.73){
            int h=Math.max(1,(int)(image.getWidth()*.68));
            crop=Bitmap.createBitmap(image,0,(image.getHeight()-h)/2,image.getWidth(),h);
        }
        shot.setImageBitmap(crop);shot.setScaleType(ImageView.ScaleType.FIT_CENTER);
        shot.setBackground(Dashboard.shape(0xff3f495c,dp(21)));shot.setClipToOutline(true);
        shot.setPadding(dp(9),dp(9),dp(9),dp(9));shot.setContentDescription("Увеличить снимок этикетки");
        shot.setOnClickListener(v->{
            android.app.Dialog dialog=new android.app.Dialog(this,android.R.style.Theme_Material_NoActionBar);
            FrameLayout box=new FrameLayout(this);ImageView full=new ImageView(this);full.setImageBitmap(image);
            full.setOnClickListener(t->dialog.dismiss());box.addView(full);
            box.addView(round("X","Закрыть снимок",false,dialog::dismiss),new FrameLayout.LayoutParams(dp(44),dp(44),Gravity.END));
            dialog.setContentView(box);dialog.show();
        });
        body.addView(shot,-1,Math.min(dp(210),getResources().getDisplayMetrics().widthPixels/2));
        TextView label=text("Штрихкод",14);label.setTextColor(NativeUI.DIM);label.setGravity(Gravity.START);
        label.setPadding(dp(4),dp(15),0,dp(7));body.addView(label,-1,-2);
        EditText code=new EditText(this);code.setText(r.getText());code.setSingleLine(true);code.setTextSize(r.getText().length()>16?18:24);
        code.setTextColor(NativeUI.INK);code.setBackground(Dashboard.shape(NativeUI.SURFACE,dp(16)));code.setGravity(Gravity.CENTER);
        code.setMinHeight(dp(64));code.setPadding(dp(10),dp(7),dp(10),dp(7));code.setLetterSpacing(.035f);
        code.setInputType(r.getText().matches("[0-9]+")?2:android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|1);
        code.setTypeface(face(800));code.setId(View.generateViewId());label.setLabelFor(code.getId());
        body.addView(code,-1,-2);
        TextView note=text("Сверьте код с этикеткой. Неверный символ можно исправить вручную.",14);
        note.setTypeface(face(560));note.setTextColor(NativeUI.DIM);note.setGravity(Gravity.START);
        note.setPadding(0,dp(11),0,dp(15));body.addView(note,-1,-2);
        Button use=btn("Подтвердить","Check",blue,Color.WHITE,()->{
            String v=code.getText().toString().trim();
            if(v.isEmpty()||v.length()>64||v.matches("(?s).*\\p{Cntrl}.*"))code.setError("Нужен код до 64 знаков");
            else finishRead("read",v);
        });
        body.addView(use,-1,-2);
        Button again=btn("Сканировать ещё раз","ScanLine",Color.TRANSPARENT,NativeUI.BLUE,()->{
            getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(code.getWindowToken(),0);start();
        });
        again.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);body.addView(again,-1,-2);
        scroll.addOnLayoutChangeListener((v,l,t,rr,b,oldL,oldT,oldR,oldB)->{
            if(code.hasFocus()&&b<oldB)scroll.post(()->scroll.smoothScrollTo(0,Math.max(0,use.getBottom()-scroll.getHeight()+dp(8))));
        });
        setContentView(screen);
        if(android.animation.ValueAnimator.areAnimatorsEnabled()){
            shot.setScaleX(1.04f);shot.setScaleY(.87f);shot.setTranslationY(Math.max(dp(62),getResources().getDisplayMetrics().heightPixels*.36f-dp(130)));
            shot.animate().translationY(0).scaleX(1).scaleY(1).setDuration(288).setInterpolator(new android.view.animation.PathInterpolator(.22f,.77f,.2f,1)).start();
        }
    }
}
