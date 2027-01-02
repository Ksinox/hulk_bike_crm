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
    private StockDetector decoder;
    private android.content.SharedPreferences options;
    private final ScanLatch latch=new ScanLatch();
    private android.media.ToneGenerator tone;
    private boolean selecting;
    private final org.json.JSONArray additions=new org.json.JSONArray();
    private org.json.JSONArray products;
    private int total;
    private Button done;
    private boolean batch(){return products!=null;}
    private void feedback(){
        if(tone!=null)tone.startTone(android.media.ToneGenerator.TONE_PROP_BEEP,90);
        if(options.getBoolean("haptic",true))hint.performHapticFeedback(Build.VERSION.SDK_INT>=30?HapticFeedbackConstants.CONFIRM:HapticFeedbackConstants.VIRTUAL_KEY);
    }
    private void complete(){
        if(total>0)setResult(RESULT_OK,new Intent().putExtra("mode","basket").putExtra("lines",additions.toString()));
        finish();
    }
    public void onBackPressed(){complete();}
    private void accept(String code){
        if(!batch()){finishRead("read",code);return;}
        String key=NativeUI.normal(code);if(key.isEmpty())return;
        for(org.json.JSONObject p:NativeUI.rows(products)){
            if(!key.equals(NativeUI.normal(NativeUI.s(p,"sku")))&&!key.equals(NativeUI.normal(NativeUI.s(p,"barcode"))))continue;
            int left=p.optInt("quantity");
            if(left<1){hint.setText("Нет свободных деталей · "+p.optString("name"));return;}
            if(!options.getBoolean("askQty",false)){append(p,1);return;}
            selecting=true;
            EditText field=new EditText(this);field.setInputType(2);field.setText("1");field.selectAll();
            AlertDialog dialog=new AlertDialog.Builder(this).setTitle(p.optString("name")).setMessage("Доступно · "+left+" шт.")
                .setView(field).setPositiveButton("Добавить",null).setNegativeButton("Отмена",null).create();
            dialog.setOnDismissListener(d->selecting=false);dialog.show();
            dialog.getButton(-1).setOnClickListener(v->{
                int n=0;try{n=Integer.parseInt(field.getText().toString());}catch(Exception ignored){}
                if(n<=0||n>left){field.setError("От 1 до "+left);return;}
                append(p,n);dialog.dismiss();
            });
            return;
        }
        hint.setText("Нет в каталоге · "+code);
    }
    private void append(org.json.JSONObject p,int n){
        int id=p.optInt("id");
        NativeUI.set(p,"quantity",p.optInt("quantity")-n);
        org.json.JSONObject line=NativeUI.by(additions,"part",id);
        if(line==null)additions.put(NativeUI.obj("part",id,"amount",n));
        else NativeUI.set(line,"amount",line.optInt("amount")+n);
        total+=n;done.setText("Готово · "+total+" шт.");hint.setText(p.optString("name")+" · +"+n);
    }
    private void manual(){
        if(!batch()){finishRead("manual","");return;}
        selecting=true;
        EditText code=new EditText(this);code.setSingleLine(true);code.setHint("Штрихкод или артикул");
        new AlertDialog.Builder(this).setTitle("Ввести вручную").setView(code).setNegativeButton("Отмена",null)
            .setPositiveButton("Добавить",(d,w)->{
                String value=code.getText().toString().trim();
                if(Reader.valid(value))hint.post(()->accept(value));
            }).setOnDismissListener(d->selecting=false).show();
    }
    private final StringBuilder external=new StringBuilder();
    private long lastKey;
    public boolean dispatchKeyEvent(KeyEvent event){
        if(photoMode()||reviewing||selecting||closing||hint==null||!event.isFromSource(android.view.InputDevice.SOURCE_KEYBOARD))
            return super.dispatchKeyEvent(event);
        int k=event.getKeyCode();
        boolean enter=k==KeyEvent.KEYCODE_ENTER||k==KeyEvent.KEYCODE_NUMPAD_ENTER||k==KeyEvent.KEYCODE_TAB||k==KeyEvent.KEYCODE_SPACE;
        if(!enter&&event.getUnicodeChar()<32)return super.dispatchKeyEvent(event);
        if(event.getAction()==KeyEvent.ACTION_DOWN){
            long now=event.getEventTime();
            if(now-lastKey>600)external.setLength(0);
            lastKey=now;
            if(enter){
                String code=external.toString();external.setLength(0);
                if(Reader.valid(code)){feedback();accept(code);}
            }else if(external.length()<65)external.appendCodePoint(event.getUnicodeChar());
        }
        return true;
    }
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
        ButtonGlyph.set(b,label,glyph(icon,19,fg),dp(8));b.setOnClickListener(v->task.run());return b;
    }
    private LinearLayout header(String title,boolean check){
        LinearLayout top=row();top.setPadding(dp(16),dp(8),dp(16),dp(8));
        top.addView(round("ArrowLeft","Закрыть",check,this::complete));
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
    private long captureUntil;
    private LinearLayout row(){LinearLayout v=new LinearLayout(this);v.setGravity(Gravity.CENTER);return v;}
    private void weight(LinearLayout parent,View child){
        parent.addView(child,new LinearLayout.LayoutParams(parent.getOrientation()==0?0:-1,parent.getOrientation()==0?-2:0,1));
    }
    private void finishRead(String mode,String code){
        if(total>0&&batch()){complete();return;}
        if(photoMode()&&!mode.equals("photo")){finish();return;}
        setResult(RESULT_OK,new Intent().putExtra("mode",mode).putExtra("code",code));finish();
    }
    public void onCreate(Bundle state){
        super.onCreate(state);
        options=getSharedPreferences("stock",0);
        if(getIntent().hasExtra("basket")){
            try(java.io.InputStream in=openFileInput(getIntent().getStringExtra("basket"))){
                products=new org.json.JSONArray(new String(StockApi.read(in,12000000),"UTF-8"));
            }catch(Exception e){finishRead("fallback","");return;}
        }
        if(!photoMode()&&options.getBoolean("beep",true))worker.execute(()->{try{
            android.media.ToneGenerator created=new android.media.ToneGenerator(android.media.AudioManager.STREAM_MUSIC,65);
            runOnUiThread(()->{if(closing||isDestroyed())created.release();else tone=created;});
        }catch(RuntimeException ignored){}});
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(navy);
        if(checkSelfPermission(android.Manifest.permission.CAMERA)!=0)requestPermissions(new String[]{android.Manifest.permission.CAMERA},7);
        else start();
    }
    public void onRequestPermissionsResult(int n,String[] p,int[] r){
        if(r.length==1&&r[0]==0)start();else finishRead("manual","");
    }
    protected void onResume(){super.onResume();active=true;open();}
    protected void onPause(){active=false;stop();super.onPause();}
    protected void onDestroy(){if(tone!=null)tone.release();worker.shutdown();super.onDestroy();}
    private boolean closing,opening;
    private void unfold(View root,boolean reverse){
        Rect source=getIntent().getParcelableExtra("origin");
        Rect origin=source==null?null:new Rect(source);
        if(origin==null||!android.animation.ValueAnimator.areAnimatorsEnabled()){
            if(reverse)closeNow();
            return;
        }
        int[] location=new int[2];root.getLocationOnScreen(location);
        origin.offset(-location[0],-location[1]);
        morph(root,origin,reverse);
    }
    private void morph(View layer,Rect origin,boolean reverse){
        final int w=layer.getWidth(),h=layer.getHeight();
        if(w==0||h==0||!origin.intersect(0,0,w,h)){
            layer.setAlpha(1);if(reverse)closeNow();return;
        }
        Rect mask=new Rect(origin);
        float[] radius={dp(20)};
        layer.setOutlineProvider(new ViewOutlineProvider(){
            public void getOutline(View view,Outline out){out.setRoundRect(mask,radius[0]);}
        });
        layer.setClipToOutline(true);layer.setAlpha(1);
        android.animation.ValueAnimator clip=android.animation.ValueAnimator.ofFloat(reverse?1:0,reverse?0:1);
        clip.setDuration(reverse?245:308);clip.setInterpolator(reverse?new android.view.animation.PathInterpolator(.36f,.03f,.45f,1)
            :new android.view.animation.PathInterpolator(.27f,.73f,.17f,1));
        clip.addUpdateListener(v->{
            float t=(float)v.getAnimatedValue(),u=1-t;
            mask.set(Math.round(origin.left*u),Math.round(origin.top*u),Math.round(w*t+origin.right*u),Math.round(h*t+origin.bottom*u));
            radius[0]=dp(20)*u;layer.invalidateOutline();
        });
        clip.addListener(new android.animation.AnimatorListenerAdapter(){
            public void onAnimationEnd(android.animation.Animator a){
                if(reverse)closeNow();else layer.setClipToOutline(false);
            }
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
        reviewing=false;captureUntil=0;preview=new TextureView(this);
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
        if(!photoMode())bottom.addView(btn("Ввести вручную","Pencil",Color.TRANSPARENT,Color.WHITE,this::manual),-1,-2);
        Button capture=btn(photoMode()?"Снять":"Зафиксировать код",photoMode()?"Camera":"ScanLine",blue,Color.WHITE,()->{
            if(photoMode()){snap=true;return;}
            captureUntil=SystemClock.elapsedRealtime()+1800;
            hint.setText("Считываю код…");
            focus();
            hint.postDelayed(()->{
                if(!reviewing&&!closing&&SystemClock.elapsedRealtime()>=captureUntil)hint.setText("Код не виден. Поднесите ближе");
            },1850);
        });
        if(batch()){
            done=btn("Готово","Check",blue,Color.WHITE,this::complete);bottom.addView(done,-1,-2);
        }else bottom.addView(capture,-1,-2);
        root.addView(bottom,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        if(android.animation.ValueAnimator.areAnimatorsEnabled()&&getIntent().hasExtra("origin"))root.setAlpha(0);
        setContentView(root);
        root.addOnLayoutChangeListener(new View.OnLayoutChangeListener(){
            public void onLayoutChange(View v,int l,int t,int r,int b,int ol,int ot,int or,int ob){
                root.removeOnLayoutChangeListener(this);
                if(!closing&&root.isAttachedToWindow()){root.setAlpha(1);unfold(root,false);}
            }
        });
        preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){open();}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture t){stop();return true;}
            public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){fit();}
            public void onSurfaceTextureUpdated(SurfaceTexture t){}
        });
        preview.setOnClickListener(v->focus());
    }
    private void fit(){
        if(camera==null||width==0||preview.getWidth()==0||preview.getHeight()==0)return;
        float aspect=angle%180==0?(float)width/height:(float)height/width;
        float scale=aspect*preview.getHeight()/preview.getWidth();
        Matrix m=new Matrix();m.setScale(Math.max(1,scale),Math.max(1,1/scale),preview.getWidth()/2f,preview.getHeight()/2f);
        preview.setTransform(m);
    }
    private void stop(){
        epoch++;opening=false;
        Camera c=camera;camera=null;
        StockDetector old=decoder;decoder=null;
        if(old!=null&&!worker.isShutdown())worker.execute(old::close);
        if(c!=null){
            try{c.setPreviewCallbackWithBuffer(null);}catch(RuntimeException ignored){}
            Runnable release=()->{try{c.stopPreview();}catch(RuntimeException ignored){}finally{c.release();}};
            if(worker.isShutdown())release.run();else worker.execute(release);
        }
    }
    private void focus(){
        if(camera==null)return;
        try{camera.cancelAutoFocus();camera.autoFocus((ok,c)->{if(c==camera)try{c.cancelAutoFocus();}catch(RuntimeException ignored){}});}
        catch(RuntimeException ignored){}
    }
    private boolean zoom(int run,float ratio){
        if(epoch!=run||camera==null||closing||reviewing||selecting)return false;
        try{
            Camera.Parameters params=camera.getParameters();
            if(!params.isZoomSupported())return false;
            java.util.List<Integer> ratios=params.getZoomRatios();
            int best=0;
            for(int i=1;i<ratios.size();i++)if(Math.abs(ratios.get(i)-ratio*100)<Math.abs(ratios.get(best)-ratio*100))best=i;
            params.setZoom(best);camera.setParameters(params);return true;
        }catch(RuntimeException unsupported){return false;}
    }
    private void refocus(int run){
        if(run!=epoch||camera==null||closing)return;
        if(!selecting)focus();
        preview.postDelayed(()->refocus(run),2000);
    }
    private void open(){
        if(!active||opening||closing||camera!=null||reviewing||preview==null||!preview.isAvailable())return;
        opening=true;
        final int request=++epoch;
        // Camera.open can synchronously block for hundreds of milliseconds. Let the
        // origin morph draw immediately. A worker without a Looper delivers callbacks
        // to the main Looper, where the camera is owned after this handoff.
        worker.execute(()->{
            try{
                Camera.CameraInfo info=new Camera.CameraInfo();int id=0;
                for(int i=0;i<Camera.getNumberOfCameras();i++){
                    Camera.getCameraInfo(i,info);if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK){id=i;break;}
                }
                Camera.getCameraInfo(id,info);
                Camera opened=Camera.open(id);
                runOnUiThread(()->{
                    if(request!=epoch||!active||closing||!preview.isAvailable()){opened.release();return;}
                    opening=false;
                    int degrees=getWindowManager().getDefaultDisplay().getRotation()*90;
                    angle=info.facing==Camera.CameraInfo.CAMERA_FACING_BACK?(info.orientation-degrees+360)%360:
                        (360-(info.orientation+degrees)%360)%360;
                    camera=opened;configure(opened);
                });
            }catch(RuntimeException e){
                runOnUiThread(()->{if(request==epoch&&!closing){opening=false;finishRead("fallback","");}});
            }
        });
    }
    private void configure(Camera c){
        try{
            Camera.Parameters params=c.getParameters();
            int vw=preview.getWidth(),vh=preview.getHeight();
            Camera.Size best=StockDetector.size(params.getSupportedPreviewSizes(),vw,vh);
            width=best.width;height=best.height;params.setPreviewSize(width,height);
            params.setPreviewFormat(ImageFormat.NV21);
            String[] modes=photoMode()?new String[]{"continuous-picture","continuous-video","auto"}:
                new String[]{"continuous-video","continuous-picture","auto"};
            for(String mode:modes)if(params.getSupportedFocusModes().contains(mode)){params.setFocusMode(mode);break;}
            c.setParameters(params);
            if(!photoMode())try{
                Camera.Parameters tuned=c.getParameters();
                int[] fps=StockDetector.fps(tuned.getSupportedPreviewFpsRange());
                if(fps!=null){tuned.setPreviewFpsRange(fps[0],fps[1]);c.setParameters(tuned);}
            }catch(RuntimeException ignored){} // Some drivers reject an advertised size/FPS pair.
            c.setDisplayOrientation(angle);
            c.setPreviewTexture(preview.getSurfaceTexture());fit();
            if(params.getSupportedFlashModes()!=null&&params.getSupportedFlashModes().contains("torch"))flash.setVisibility(View.VISIBLE);

            final int run=++epoch;
            if(!photoMode()){
                float max=1;
                if(params.isZoomSupported()&&params.getZoomRatios()!=null)max=params.getZoomRatios().get(params.getMaxZoom())/100f;
                decoder=new StockDetector(options,max,ratio->zoom(run,ratio));
            }
            c.setPreviewCallbackWithBuffer((bytes,cam)->{
                if(cam!=camera||run!=epoch||bytes==null)return;
                if(selecting||closing||photoMode()&&!snap){cam.addCallbackBuffer(bytes);return;}
                snap=false;
                if(!busy.compareAndSet(false,true)){cam.addCallbackBuffer(bytes);return;}
                final int w=width,h=height,rot=angle;
                final StockDetector reader=decoder;
                final boolean isPhoto=photoMode(),verify=!isPhoto&&!batch()&&options.getBoolean("verify",false);
                int pw=preview.getWidth(),ph=preview.getHeight();
                Rect region=StockDetector.region(w,h,rot,pw,ph,Math.min(ph/2,ph-dp(261)-pw/5));
                final boolean capture=SystemClock.elapsedRealtime()<captureUntil;
                worker.execute(()->{
                    Result r=isPhoto?null:reader.read(bytes,w,h,rot,region,SystemClock.elapsedRealtime(),capture);
                    if(!isPhoto&&!verify){
                        runOnUiThread(()->{
                            busy.set(false);
                            if(run!=epoch||cam!=camera||closing)return;
                            if(!selecting&&latch.update(r==null?null:r.getText(),SystemClock.elapsedRealtime())){
                                feedback();accept(r.getText());
                            }
                            if(!closing&&run==epoch)cam.addCallbackBuffer(bytes);
                        });
                        return;
                    }
                    Bitmap photo=null;
                    if(r!=null||isPhoto){
                        ByteArrayOutputStream jpeg=new ByteArrayOutputStream();
                        new YuvImage(bytes,ImageFormat.NV21,w,h,null).compressToJpeg(new Rect(0,0,w,h),96,jpeg);
                        byte[] image=jpeg.toByteArray();Bitmap raw=BitmapFactory.decodeByteArray(image,0,image.length);
                        Matrix m=new Matrix();m.setRotate(rot);photo=Bitmap.createBitmap(raw,0,0,w,h,m,true);
                    }
                    if(isPhoto&&photo!=null){
                        try(java.io.OutputStream out=openFileOutput("photo.jpg",MODE_PRIVATE)){
                            photo.compress(Bitmap.CompressFormat.JPEG,82,out);
                            runOnUiThread(()->{busy.set(false);if(run==epoch)finishRead("photo","");});
                        }catch(Exception e){runOnUiThread(this::finish);}
                        return;
                    }
                    final Bitmap still=photo;
                    runOnUiThread(()->{
                        busy.set(false);
                        if(run!=epoch||cam!=camera||closing)return;
                        if(r!=null){feedback();review(r,still);}else cam.addCallbackBuffer(bytes);
                    });
                });
            });
            for(int i=0;i<3;i++)c.addCallbackBuffer(new byte[width*height*3/2]);
            c.startPreview();
            if("auto".equals(params.getFocusMode()))refocus(run);
            if(!photoMode())hint.postDelayed(()->{if(epoch==run&&captureUntil==0&&total==0&&!batch())hint.setText("Держите код в рамке без бликов");},3500);
        }catch(Exception e){stop();finishRead("fallback","");}
    }
    void review(Result r,Bitmap image){
        reviewing=true;stop();
        ViewGroup host=findViewById(android.R.id.content);
        View cameraLayer=host.getChildAt(0);
        LinearLayout screen=new LinearLayout(this);screen.setOrientation(1);screen.setBackgroundColor(NativeUI.WHITE);
        screen.addView(header("Проверка кода",true));
        ScrollView scroll=new ScrollView(this);screen.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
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

        Button again=btn("Сканировать ещё раз","ScanLine",Color.TRANSPARENT,NativeUI.BLUE,()->{
            getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(code.getWindowToken(),0);start();
        });
        LinearLayout footer=row();footer.setOrientation(1);footer.setPadding(dp(18),0,dp(18),dp(10));
        footer.addView(again,-1,-2);footer.addView(use,-1,-2);screen.addView(footer,-1,-2);
        scroll.addOnLayoutChangeListener((v,l,t,rr,b,oldL,oldT,oldR,oldB)->{
            if(code.hasFocus()&&b<oldB)scroll.post(()->scroll.smoothScrollTo(0,Math.max(0,code.getBottom()-scroll.getHeight()+dp(8))));
        });
        if(!android.animation.ValueAnimator.areAnimatorsEnabled()||cameraLayer==null){
            setContentView(screen);return;
        }
        host.addView(screen,-1,-1);screen.setAlpha(0);
        screen.addOnLayoutChangeListener(new View.OnLayoutChangeListener(){
            public void onLayoutChange(View v,int l,int t,int r,int b,int ol,int ot,int or,int ob){
                screen.removeOnLayoutChangeListener(this);
                int w=r-l,h=b-t,cy=Math.min(h/2,h-dp(261)-w/5);
                morph(screen,new Rect(w/19,cy-w/5,w-w/19,cy+w/5),false);
                shot.setTranslationY(cy-shot.getTop()-shot.getHeight()/2f-dp(60));
                shot.setScaleY((w*.4f)/Math.max(1,shot.getHeight()));
                shot.animate().translationY(0).scaleY(1).setDuration(308)
                    .setInterpolator(new android.view.animation.PathInterpolator(.27f,.73f,.17f,1))
                    .withEndAction(()->host.removeView(cameraLayer)).start();
            }
        });
    }
}
