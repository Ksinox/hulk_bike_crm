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
import android.animation.ValueAnimator;
import android.view.animation.DecelerateInterpolator;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;


abstract class Visual extends Activity {
    static final int MATCH=-1, WRAP=-2;
    static int BLUE,PALE,INK,DIM,RED,GREEN,WHITE,SURFACE,EDGE;
    boolean dark;
    void palette(boolean night){
        dark=night;
        BLUE=night?0xff86acff:0xff2054f4;
        PALE=night?0xff1d3056:0xffeaf0ff;
        INK=night?0xfff4f5f8:0xff131720;
        DIM=night?0xffb3bdcf:0xff5e6b81;
        RED=night?0xffffa7a5:0xffb02929;
        GREEN=night?0xff48d8b8:0xff007660;
        WHITE=night?0xff0f1115:0xffffffff;
        SURFACE=night?0xff202328:0xfff1f3f6;
        EDGE=night?0xff343840:0xffe1e6ef;
        getWindow().setStatusBarColor(WHITE);getWindow().setNavigationBarColor(WHITE);
        getWindow().getDecorView().setSystemUiVisibility(night?0:0x2010);
    }
    int dp(float v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private final Map<Integer,Typeface> faces=new HashMap<>();
    Typeface face(int w){
        if(!faces.containsKey(w))faces.put(w,new Typeface.Builder(getAssets(),"visual/Manrope.ttf")
            .setFontVariationSettings("'wght' "+w).build());
        return faces.get(w);
    }
    TextView type(String name,int size,int weight,int color){
        TextView v=new TextView(this);v.setText(name);v.setTextSize(size);v.setTextColor(color);
        v.setTypeface(face(weight));v.setLetterSpacing(size>=19?-.037f:-.018f);v.setIncludeFontPadding(false);
        v.setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE);return v;
    }
    private final Map<String,Bitmap> symbols=new HashMap<>();
    ImageView symbol(String key,int size,int color){
        ImageView v=new ImageView(this);
        if(!symbols.containsKey(key))try(InputStream in=getAssets().open("visual/"+key+".png")){
            symbols.put(key,BitmapFactory.decodeStream(in));
        }catch(IOException ignored){}
        if(symbols.containsKey(key))v.setImageBitmap(symbols.get(key));else v.setImageDrawable(Dashboard.glyph(this,"catalog",color));
        if(color!=0)v.setColorFilter(color);
        v.setScaleType(ImageView.ScaleType.FIT_CENTER);v.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));return v;
    }
    void pad(View v,int x,int y){v.setPadding(dp(x),dp(y),dp(x),dp(y));}
    void round(View v,int color,int radius){v.setBackground(Dashboard.shape(color,dp(radius)));v.setClipToOutline(true);}
    void press(View v,int color,int radius,Runnable run){
        v.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(color==BLUE?0x38ffffff:0x192054f4),Dashboard.shape(color,dp(radius)),null));
        v.setFocusable(true);v.setOnClickListener(t->dispatch(t,run));
        android.animation.StateListAnimator states=new android.animation.StateListAnimator();
        for(boolean down:new boolean[]{true,false}){
            float s=down?.969f:1;
            android.animation.ObjectAnimator anim=android.animation.ObjectAnimator.ofPropertyValuesHolder(v,
                android.animation.PropertyValuesHolder.ofFloat("scaleX",s),android.animation.PropertyValuesHolder.ofFloat("scaleY",s));
            anim.setDuration(down?85:165);anim.setInterpolator(new DecelerateInterpolator(1.7f));
            states.addState(down?new int[]{android.R.attr.state_pressed}:new int[0],anim);
        }
        v.setStateListAnimator(states);
    }
    abstract void dispatch(View t,Runnable run);
    ImageView roundButton(String key,String desc,int color,Runnable click){
        ImageView b=symbol(key,44,color==BLUE?WHITE:color==PALE?BLUE:INK);
        pad(b,11,11);press(b,color,22,click);b.setContentDescription(desc);return b;
    }
    void divider(LinearLayout root){
        View d=new View(this);d.setBackgroundColor(EDGE);root.addView(d,MATCH,Math.max(1,dp(.65f)));
    }
    // При повторном тапе движение продолжается от текущей координаты плашки.
    class Rail extends LinearLayout {
        float pos;int selected;
        final boolean nav;
        boolean chips,warehouses;
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        Rail(boolean tabs){super(Visual.this);nav=tabs;setGravity(Gravity.CENTER_VERTICAL);setWillNotDraw(false);
            if(!nav){round(this,SURFACE,16);pad(this,4,4);}else setBackgroundColor(WHITE);}
        void tint(View v,int color){
            if(v instanceof ImageView)((ImageView)v).setColorFilter(color);
            if(v instanceof TextView)((TextView)v).setTextColor(color);
            if(v instanceof ViewGroup){ViewGroup g=(ViewGroup)v;for(int i=0;i<g.getChildCount();i++)tint(g.getChildAt(i),color);}
        }
        final Elastic ink=new Elastic();
        RectF frame(int i){
            View child=getChildAt(i);
            RectF box=Elastic.box(child);
            if(!warehouses){
                box.inset(dp(nav?4:chips?3:1),0);
                box.top=dp(nav?6:4);box.bottom=getHeight()-box.top;
            }
            return box;
        }
        protected void onLayout(boolean changed,int l,int t,int r,int b){
            super.onLayout(changed,l,t,r,b);
            if(getChildCount()>selected&&(changed||ink.current.isEmpty())){
                ink.jump(frame(selected));pos=selected;
            }
        }
        void select(int idx,boolean animate){
            if(idx<0||idx>=getChildCount())return;
            selected=idx;
            for(int i=0;i<getChildCount();i++){
                View v=getChildAt(i);v.setSelected(i==idx);
                if(warehouses)((TextView)((ViewGroup)v).getChildAt(1)).setTextColor(i==idx?BLUE:INK);
                else tint(v,i==idx?(nav?BLUE:chips?WHITE:INK):DIM);
            }
            if(!animate||!isShown()||!isLaidOut()){
                ink.jump(frame(idx));pos=idx;invalidate();return;
            }
            float start=pos;
            ink.to(this,frame(idx),false,288,t->{pos=start+(idx-start)*t;invalidate();});
        }
        protected void onDraw(Canvas c){
            if(getChildCount()<1||ink.current.isEmpty())return;
            if(nav){paint.setColor(EDGE);c.drawRect(0,0,getWidth(),dp(.7f),paint);}
            float radius=dp(warehouses?17:chips?24:nav?19:12);
            if(warehouses||chips){
                paint.setColor(SURFACE);
                for(int i=0;i<getChildCount();i++)c.drawRoundRect(frame(i),radius,radius,paint);
            }
            paint.setColor(nav||warehouses?PALE:chips?INK:WHITE);
            c.drawRoundRect(ink.current,radius,radius,paint);
        }
    }
    Rail segments(String[] titles,int initial,IntConsumer change){
        Rail rail=new Rail(false);
        for(int i=0;i<titles.length;i++){
            int idx=i;TextView v=type(titles[i],14,750,INK);v.setGravity(17);v.setMinHeight(dp(44));pad(v,3,5);v.setMaxLines(1);v.setAutoSizeTextTypeUniformWithConfiguration(11,14,1,2);
            v.setOnClickListener(x->{if(idx!=rail.selected){rail.select(idx,true);change.accept(idx);}});
            rail.addView(v,new LinearLayout.LayoutParams(0,WRAP,1));
        }
        rail.select(initial,false);return rail;
    }
}
