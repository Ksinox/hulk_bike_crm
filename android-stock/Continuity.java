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
    private long turn;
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
    private void positions(View root,Map<String,Rect> old,List<View> visible){
        Object key=root.getTag();
        if(key instanceof String&&(((String)key).startsWith("part-")||((String)key).startsWith("flow:"))){
            Rect full=new Rect();
            if(root.getGlobalVisibleRect(full)){
                int[] xy=new int[2];root.getLocationOnScreen(xy);
                if(visible!=null)visible.add(root);
                else old.put((String)root.getTag(),new Rect(xy[0],xy[1],xy[0]+root.getWidth(),xy[1]+root.getHeight()));
            }
        }else if(root instanceof ViewGroup){
            ViewGroup group=(ViewGroup)root;
            for(int i=0;i<group.getChildCount();i++)positions(group.getChildAt(i),old,visible);
        }
    }
    // Для поиска и переключения сетки сопоставляем строки по id, а не по номеру строки.
    Runnable reflow(View list){
        if(!list.isLaidOut()||!ValueAnimator.areAnimatorsEnabled())return ()->{};
        Map<String,Rect> old=new HashMap<>();
        positions(list,old,null);Object generation=new Object();list.setTag(generation);
        return ()->list.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
            public boolean onPreDraw(){
                if(list.getViewTreeObserver().isAlive())list.getViewTreeObserver().removeOnPreDrawListener(this);
                if(list.getTag()!=generation||!list.isShown())return true;
                List<View> visible=new ArrayList<>();positions(list,null,visible);
                int delay=0;
                for(View item:visible){
                    Rect before=old.get(item.getTag());
                    int[] xy=new int[2];item.getLocationOnScreen(xy);
                    // Не уводим совпадение за высоту нового короткого списка.
                    if(before!=null&&Math.abs(before.top-xy[1])>a.dp(112))before=null;
                    if(before!=null){
                        item.setTranslationX(before.left-xy[0]);item.setTranslationY(before.top-xy[1]);
                        item.setScaleX(before.width()/(float)item.getWidth());item.setScaleY(before.height()/(float)item.getHeight());
                    }else{
                        item.setScaleX(.93f);item.setScaleY(.93f);item.setAlpha(.15f);
                        item.setTranslationY(a.dp(12));delay=Math.min(27,delay+5);
                    }
                    item.setPivotX(0);item.setPivotY(0);
                    item.animate().translationX(0).translationY(0).scaleX(1).scaleY(1).alpha(1)
                        .setDuration(before==null?205:248).setStartDelay(before==null?delay:0)
                        .setInterpolator(new PathInterpolator(.27f,.73f,.17f,1))
                        .withEndAction(()->{item.setPivotX(item.getWidth()/2f);item.setPivotY(item.getHeight()/2f);}).start();
                }
                return true;
            }
        });
    }
    void stop(){
        turn++;
        if(animator!=null){animator.removeAllListeners();animator.cancel();animator=null;}
        if(settle!=null){Runnable r=settle;settle=null;r.run();}
        detail=null;
    }
    // Координаты привязаны к нажатой строке, а не к центру телефона.
    private void tiles(View root,View skip,List<View> out){
        if(root==skip||out.size()>=6||!root.isShown()||root.getHeight()==0)return;
        if(root instanceof LinearLayout&&root.isClickable()&&root.getHeight()>=a.dp(44)&&bounds(root)!=null){
            out.add(root);return;
        }
        if(root instanceof ViewGroup){
            ViewGroup group=(ViewGroup)root;
            for(int i=0;i<group.getChildCount()&&out.size()<6;i++)tiles(group.getChildAt(i),skip,out);
        }
    }
    void run(View list,View page,View source,boolean back){run(list,page,source,back,false);}
    void run(View list,View page,View source,boolean back,boolean tab){
        float start=back?(detail==page?fraction:1):0;
        boolean reversed=detail==page;stop();long generation=turn;
        a.shell.removeAllViews();a.shell.addView(list);a.shell.addView(page);
        page.setAlpha(start);detail=page;fraction=start;
        settle=()->{page.setAlpha(1);a.shell.removeView(back?page:list);};
        page.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
            public boolean onPreDraw(){
                if(page.getViewTreeObserver().isAlive())page.getViewTreeObserver().removeOnPreDrawListener(this);
                if(detail!=page||generation!=turn)return true;

                TextView title=page.findViewWithTag("shared-title");
                TextView name=source==null?null:source.findViewWithTag("row-title");
                Rect origin=bounds(source),text=bounds(name),to=bounds(title);
                int w=page.getWidth(),h=page.getHeight();
                if(origin==null||origin.height()<a.dp(12)){
                    origin=new Rect(w/2-a.dp(26),h-a.dp(72),w/2+a.dp(26),h-a.dp(22));
                }else if(tab)origin.offset(0,h-origin.bottom);
                final Rect from=origin;
                settle=()->{
                    list.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                    list.setScaleX(1);list.setScaleY(1);list.setAlpha(1);
                    page.setTranslationY(0);page.setClipBounds(null);page.setAlpha(1);page.setClipToOutline(false);
                    page.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
                    if(title!=null){title.setTranslationX(0);title.setTranslationY(0);title.setAlpha(1);}
                    if(source!=null)source.setAlpha(1);
                    a.shell.removeView(back?page:list);
                    if(back&&source!=null&&a.getResources().getConfiguration().keyboard!=1)source.requestFocus();
                };
                if(!ValueAnimator.areAnimatorsEnabled()||start==0&&back){
                    stop();return true;
                }
                list.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                boolean shared=text!=null&&to!=null&&TextUtils.equals(name.getText(),title.getText());
                TextView floating=shared?a.type(name.getText().toString(),15,780,NativeUI.INK):null;
                if(shared){
                    floating.setMaxLines(2);floating.setEllipsize(TextUtils.TruncateAt.END);
                    floating.setImportantForAccessibility(2);
                    a.shell.addView(floating,Math.min(text.width(),to.width()),ViewGroup.LayoutParams.WRAP_CONTENT);
                    floating.setX(text.left);floating.setY(text.top);
                    title.setAlpha(0);
                }
                ImageView small=picture(source,null),large=small==null?null:picture(page,small.getTransitionName());
                Rect one=bounds(small),two=bounds(large);
                boolean photo=one!=null&&two!=null&&small.getDrawable()!=null&&small.getDrawable().getConstantState()!=null&&(small.getPaddingTop()==0||!small.getTransitionName().startsWith("product-photo"));
                ImageView ghost=photo?new ImageView(a):null;
                if(photo){
                    ghost.setImageDrawable(small.getDrawable().getConstantState().newDrawable());
                    ghost.setImportantForAccessibility(2);ghost.setScaleType(large.getScaleType());
                    ghost.setColorFilter(small.getColorFilter());
                    if(!small.getTransitionName().startsWith("product-photo")){
                        one.inset(small.getPaddingLeft(),small.getPaddingTop());
                        two.inset(large.getPaddingLeft(),large.getPaddingTop());
                        ghost.setScaleType(ImageView.ScaleType.FIT_CENTER);
                    }
                    boolean product=small.getTransitionName().startsWith("product-photo");
                    if(product){
                        ghost.setScaleType(ImageView.ScaleType.CENTER_CROP);
                        a.round(ghost,NativeUI.SURFACE,18);
                        from.set(one);
                    }
                    ghost.setPivotX(0);ghost.setPivotY(0);
                    ghost.setTranslationX(one.left);ghost.setTranslationY(one.top);
                    ghost.setScaleX(one.width()/(float)two.width());ghost.setScaleY(one.height()/(float)two.height());
                    a.shell.addView(ghost,two.width(),two.height());
                    ghost.measure(View.MeasureSpec.makeMeasureSpec(two.width(),View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(two.height(),View.MeasureSpec.EXACTLY));
                    ghost.layout(0,0,two.width(),two.height());
                    if(large.getPaddingTop()>0&&product){
                        large.setImageDrawable(ghost.getDrawable().getConstantState().newDrawable());
                        large.setScaleType(ImageView.ScaleType.CENTER_CROP);large.clearColorFilter();large.setPadding(0,0,0,0);
                    }
                    large.setAlpha(0f);
                }
                ArrayList<View> cards=new ArrayList<>();
                if(!back&&!shared&&!photo)tiles(page,source,cards);
                float[] dx=new float[cards.size()],dy=new float[cards.size()];
                for(int i=0;i<cards.size();i++){
                    Rect at=bounds(cards.get(i));if(at==null)continue;
                    dx[i]=(from.centerX()-at.centerX())*.045f;dy[i]=(from.centerY()-at.centerY())*.04f;
                }
                list.setPivotX(from.centerX());list.setPivotY(from.centerY());
                Rect mask=new Rect();
                page.setOutlineProvider(new ViewOutlineProvider(){
                    public void getOutline(View view,Outline out){out.setRoundRect(mask,(1-fraction)*a.dp(tab?19:18));}
                });page.setClipToOutline(true);
                ValueAnimator v=animator=ValueAnimator.ofFloat(start,back?0:1);
                v.setInterpolator(back?new PathInterpolator(.36f,.03f,.45f,1):new PathInterpolator(.27f,.73f,.17f,1));
                v.setDuration(reversed?175:tab?235:back?245:308);
                v.addUpdateListener(x->{
                    float t=fraction=(float)x.getAnimatedValue(),u=1-t;
                    mask.set(Math.round(from.left*u),Math.round(from.top*u),Math.round(from.right*u+w*t),Math.round(from.bottom*u+h*t));
                    page.invalidateOutline();page.setAlpha(1);if(!tab&&source!=null)source.setAlpha(Math.max(0,1-t*5));
                    float depth=1-(tab?.01f:.027f)*t;
                    list.setScaleX(depth);list.setScaleY(depth);list.setAlpha(1-(tab?.32f:.46f)*t);
                    for(int i=0;i<cards.size();i++){
                        float delay=.06f+.032f*i;
                        float rest=1-Math.max(0,(t-delay)/(1-delay));View tile=cards.get(i);
                        tile.setAlpha(1-.88f*rest);tile.setTranslationX(dx[i]*rest);tile.setTranslationY(dy[i]*rest);
                        float scale=1-(tab?.025f:.05f)*rest;tile.setScaleX(scale);tile.setScaleY(scale);
                    }
                    if(shared){floating.setX(text.left*u+to.left*t);floating.setY(text.top*u+to.top*t);
                    floating.setPivotX(0);floating.setPivotY(0);
                    floating.setScaleX(1+.1f*t);floating.setScaleY(1+.1f*t);
                    }float reveal=Math.max(0,Math.min(1,(t-.23f)/.77f));
                    for(int i=0;i<((ViewGroup)page).getChildCount();i++)((ViewGroup)page).getChildAt(i).setAlpha(reveal);
                    if(shared){floating.setAlpha(Math.min(1,4*t)*(1-reveal));title.setAlpha(1);}
                    if(photo){
                        int l=Math.round(one.left*u+two.left*t),r=Math.round(one.right*u+two.right*t);
                        int top=Math.round(one.top*u+two.top*t),bottom=Math.round(one.bottom*u+two.bottom*t);
                        ghost.setPivotX(0);ghost.setPivotY(0);ghost.setX(l);ghost.setY(top);
                        ghost.setScaleX((r-l)/(float)two.width());ghost.setScaleY((bottom-top)/(float)two.height());
                        float fade=Math.min(1f,(1-t)*10);
                        ghost.setAlpha(fade);
                        large.setAlpha(1-fade);
                    }
                });
                Runnable clean=settle;settle=()->{
                    for(int i=0;i<((ViewGroup)page).getChildCount();i++)((ViewGroup)page).getChildAt(i).setAlpha(1);
                    for(View tile:cards){
                        tile.setAlpha(1);tile.setScaleX(1);tile.setScaleY(1);tile.setTranslationX(0);tile.setTranslationY(0);
                    }
                    if(photo){large.setAlpha(1f);a.shell.removeView(ghost);}
                    if(shared)a.shell.removeView(floating);clean.run();
                };
                v.addListener(new AnimatorListenerAdapter(){public void onAnimationEnd(Animator animation){stop();}});
                v.start();return true;
            }
        });
    }
}
