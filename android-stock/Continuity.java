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
import android.animation.*;
import android.view.animation.PathInterpolator;

// One timeline controls the moving surface and label in both directions.
final class Continuity {
    private final NativeUI a;
    private ValueAnimator animator;
    private Runnable settle;
    private float fraction;
    private View detail;
    Continuity(NativeUI a){this.a=a;}
    private Rect bounds(View v){
        Rect r=new Rect();
        if(v==null||!v.isAttachedToWindow()||!v.getGlobalVisibleRect(r))return null;
        int[] p=new int[2];a.shell.getLocationOnScreen(p);r.offset(-p[0],-p[1]);return r;
    }
    void stop(){
        if(animator!=null){animator.removeAllListeners();animator.cancel();animator=null;}
        if(settle!=null){Runnable r=settle;settle=null;r.run();}
        detail=null;
    }
    void run(View list,View page,String id,boolean back){
        float start=back?(detail==page?fraction:1):0;
        stop();
        a.shell.removeAllViews();a.shell.addView(list);a.shell.addView(page);
        page.setAlpha(start);detail=page;fraction=start;
        page.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
            public boolean onPreDraw(){
                if(page.getViewTreeObserver().isAlive())page.getViewTreeObserver().removeOnPreDrawListener(this);
                if(detail!=page)return true;
                View source=list.findViewWithTag(id);
                TextView title=page.findViewWithTag("shared-title");
                TextView name=source==null?null:source.findViewWithTag("row-title");
                Rect from=bounds(source),text=bounds(name),to=bounds(title);
                settle=()->{
                    list.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                    page.setTranslationY(0);page.setClipBounds(null);page.setAlpha(1);page.setClipToOutline(false);
                    page.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
                    if(title!=null){title.setTranslationX(0);title.setTranslationY(0);title.setAlpha(1);}
                    if(source!=null)source.setAlpha(1);
                    a.shell.removeView(back?page:list);
                    if(back&&source!=null&&a.getResources().getConfiguration().keyboard!=1)source.requestFocus();
                };
                if(from==null||text==null||to==null||from.height()<a.dp(28)||!ValueAnimator.areAnimatorsEnabled()||start==0&&back){
                    stop();return true;
                }
                list.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                TextView floating=a.label(name.getText().toString(),17,NativeUI.INK);
                floating.setTypeface(Typeface.DEFAULT_BOLD);floating.setMaxLines(2);floating.setEllipsize(TextUtils.TruncateAt.END);
                floating.setImportantForAccessibility(2);
                a.shell.addView(floating,Math.min(text.width(),to.width()),ViewGroup.LayoutParams.WRAP_CONTENT);
                title.setAlpha(0);
                int w=page.getWidth(),h=page.getHeight();
                Rect mask=new Rect();
                page.setOutlineProvider(new ViewOutlineProvider(){
                    public void getOutline(View view,Outline out){out.setRoundRect(mask,(1-fraction)*a.dp(13));}
                });page.setClipToOutline(true);
                ValueAnimator v=animator=ValueAnimator.ofFloat(start,back?0:1);
                v.setInterpolator(new PathInterpolator(.18f,.76f,.24f,1));v.setDuration(back?Math.max(80,(long)(215*start)):275);
                v.addUpdateListener(x->{
                    float t=fraction=(float)x.getAnimatedValue(),u=1-t;
                    mask.set(Math.round(from.left*u),Math.round(from.top*u),Math.round(from.right*u+w*t),Math.round(from.bottom*u+h*t));
                    page.invalidateOutline();page.setAlpha(Math.min(1,t*5));source.setAlpha(Math.max(0,1-t*5));
                    floating.setX(text.left*u+to.left*t);floating.setY(text.top*u+to.top*t);
                    floating.setPivotX(0);floating.setPivotY(0);
                    floating.setScaleX(1+.1f*t);floating.setScaleY(1+.1f*t);
                    float reveal=Math.max(0,Math.min(1,(t-.64f)/.36f));
                    ((ViewGroup)page).getChildAt(0).setAlpha(reveal);
                    ((ViewGroup)page).getChildAt(1).setAlpha(reveal);
                    floating.setAlpha(1-reveal);title.setAlpha(1);
                });
                Runnable clean=settle;settle=()->{((ViewGroup)page).getChildAt(0).setAlpha(1);((ViewGroup)page).getChildAt(1).setAlpha(1);a.shell.removeView(floating);clean.run();};
                v.addListener(new AnimatorListenerAdapter(){public void onAnimationEnd(Animator animation){stop();}});
                v.start();return true;
            }
        });
    }
}
