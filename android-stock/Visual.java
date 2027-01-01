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
        float pos;int selected;ValueAnimator move;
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
        void select(int idx,boolean animate){
            if(move!=null)move.cancel();
            selected=idx;
            for(int i=0;i<getChildCount();i++){
                View v=getChildAt(i);v.setSelected(i==idx);
                if(warehouses)((TextView)((ViewGroup)v).getChildAt(1)).setTextColor(i==idx?BLUE:INK);
                else tint(v,i==idx?(nav?BLUE:chips?WHITE:INK):DIM);
            }
            if(!animate||!isShown()||!ValueAnimator.areAnimatorsEnabled()||pos==idx){pos=idx;invalidate();return;}
            move=ValueAnimator.ofFloat(pos,idx);move.setDuration(255);move.setInterpolator(new android.view.animation.PathInterpolator(.22f,.8f,.26f,1));
            move.addUpdateListener(v->{pos=(float)v.getAnimatedValue();invalidate();});move.start();
        }
        protected void onDraw(Canvas c){
            if(getChildCount()<1)return;
            if(warehouses){
                View first=getChildAt(0);
                float stride=getChildCount()>1?getChildAt(1).getLeft()-first.getLeft():first.getWidth();
                float left=first.getLeft()+stride*pos;
                float stretch=.04f*stride*Math.abs((float)Math.sin(pos*Math.PI));
                paint.setColor(SURFACE);
                for(int i=0;i<getChildCount();i++){
                    View child=getChildAt(i);
                    c.drawRoundRect(child.getLeft(),0,child.getRight(),getHeight(),dp(17),dp(17),paint);
                }
                paint.setColor(PALE);
                c.drawRoundRect(left-stretch,0,left+first.getWidth()+stretch,getHeight(),dp(17),dp(17),paint);
                return;
            }
            if(nav){paint.setColor(EDGE);c.drawRect(0,0,getWidth(),dp(.7f),paint);}
            float step=(getWidth()-getPaddingLeft()-getPaddingRight())/(float)getChildCount();
            float x=getPaddingLeft()+step*pos,margin=dp(nav?4:1),top=dp(nav?6:4),radius=dp(nav?19:12);
            float stretch=.047f*step*Math.abs((float)Math.sin(pos*Math.PI));
            if(chips){radius=dp(24);margin=dp(3);paint.setColor(SURFACE);for(int i=0;i<getChildCount();i++){float a=i*step+getPaddingLeft();c.drawRoundRect(a+margin,top,a+step-margin,getHeight()-top,radius,radius,paint);}}
            paint.setColor(nav?PALE:chips?INK:WHITE);c.drawRoundRect(x+margin-stretch,top,x+step-margin+stretch,getHeight()-top,radius,radius,paint);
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
