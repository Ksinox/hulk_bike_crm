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

// Одна шкала времени для прямого и обратного перехода, включая фото и подпись.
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
    private ImageView picture(View v,String expected){
        if(v==null)return null;
        if(v instanceof ImageView&&v.getTransitionName()!=null&&(expected==null||expected.equals(v.getTransitionName())))return (ImageView)v;
        if(v instanceof ViewGroup){
            ViewGroup group=(ViewGroup)v;
            for(int i=0;i<group.getChildCount();i++){ImageView child=picture(group.getChildAt(i),expected);if(child!=null)return child;}
        }
        return null;
    }
    void stop(){
        if(animator!=null){animator.removeAllListeners();animator.cancel();animator=null;}
        if(settle!=null){Runnable r=settle;settle=null;r.run();}
        detail=null;
    }
    void run(View list,View page,View source,boolean back){
        float start=back?(detail==page?fraction:1):0;
        stop();
        a.shell.removeAllViews();a.shell.addView(list);a.shell.addView(page);
        page.setAlpha(start);detail=page;fraction=start;
        page.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
            public boolean onPreDraw(){
                if(page.getViewTreeObserver().isAlive())page.getViewTreeObserver().removeOnPreDrawListener(this);
                if(detail!=page)return true;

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
                if(from==null||from.height()<a.dp(28)||!ValueAnimator.areAnimatorsEnabled()||start==0&&back){
                    stop();return true;
                }
                list.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                boolean shared=text!=null&&to!=null&&TextUtils.equals(name.getText(),title.getText());
                TextView floating=shared?a.type(name.getText().toString(),15,780,NativeUI.INK):null;
                if(shared){
                    floating.setMaxLines(2);floating.setEllipsize(TextUtils.TruncateAt.END);
                    floating.setImportantForAccessibility(2);
                    a.shell.addView(floating,Math.min(text.width(),to.width()),ViewGroup.LayoutParams.WRAP_CONTENT);
                    title.setAlpha(0);
                }
                ImageView small=picture(source,null),large=small==null?null:picture(page,small.getTransitionName());
                Rect one=bounds(small),two=bounds(large);
                boolean photo=one!=null&&two!=null&&small.getDrawable()!=null&&small.getPaddingTop()==0;
                ImageView ghost=photo?new ImageView(a):null;
                if(photo){
                    ghost.setImageDrawable(small.getDrawable().getConstantState().newDrawable());
                    ghost.setImportantForAccessibility(2);ghost.setScaleType(ImageView.ScaleType.CENTER_CROP);
                    a.round(ghost,NativeUI.SURFACE,18);a.shell.addView(ghost,two.width(),two.height());
                    if(large.getPaddingTop()>0){
                        large.setImageDrawable(ghost.getDrawable().getConstantState().newDrawable());
                        large.setScaleType(ImageView.ScaleType.CENTER_CROP);large.clearColorFilter();large.setPadding(0,0,0,0);
                    }
                    large.setAlpha(0f);
                }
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
                    if(shared){floating.setX(text.left*u+to.left*t);floating.setY(text.top*u+to.top*t);
                    floating.setPivotX(0);floating.setPivotY(0);
                    floating.setScaleX(1+.1f*t);floating.setScaleY(1+.1f*t);
                    }float reveal=Math.max(0,Math.min(1,(t-.23f)/.77f));
                    for(int i=0;i<((ViewGroup)page).getChildCount();i++)((ViewGroup)page).getChildAt(i).setAlpha(reveal);
                    if(shared){floating.setAlpha(1-reveal);title.setAlpha(1);}
                    if(photo){
                        int l=Math.round(one.left*u+two.left*t),r=Math.round(one.right*u+two.right*t);
                        int top=Math.round(one.top*u+two.top*t),bottom=Math.round(one.bottom*u+two.bottom*t);
                        ghost.layout(l,top,r,bottom);
                        ghost.setAlpha(Math.min(1f,(1-t)*10));large.setAlpha(1-ghost.getAlpha());
                    }
                });
                Runnable clean=settle;settle=()->{
                    for(int i=0;i<((ViewGroup)page).getChildCount();i++)((ViewGroup)page).getChildAt(i).setAlpha(1);
                    if(photo){large.setAlpha(1f);a.shell.removeView(ghost);}
                    if(shared)a.shell.removeView(floating);clean.run();
                };
                v.addListener(new AnimatorListenerAdapter(){public void onAnimationEnd(Animator animation){stop();}});
                v.start();return true;
            }
        });
    }
}
