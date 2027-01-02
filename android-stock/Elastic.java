package ru.hulkbike.warehouse;

import android.animation.ValueAnimator;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.view.View;
import android.view.animation.LinearInterpolator;
import java.util.function.Consumer;

// Геометрия elasticFrames из макета 17, в пикселях экрана. Без дискретизации в 37 кадров.
final class Elastic {
    final RectF current=new RectF();
    private ValueAnimator animator;
    private static float smooth(float t){
        t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);
    }
    private static float pulse(float t,float peak,float end){
        return t<=peak?smooth(t/peak):1-smooth((t-peak)/(end-peak));
    }
    void stop(){
        if(animator!=null){animator.cancel();animator=null;}
    }
    void jump(RectF r){stop();current.set(r);}
    void to(View host,RectF target,boolean vertical,int duration,Consumer<Float> paint){
        stop();
        RectF a=new RectF(current),b=new RectF(target);
        if(!host.isLaidOut()||!ValueAnimator.areAnimatorsEnabled()||a.isEmpty()||a.equals(b)){
            current.set(b);paint.accept(1f);return;
        }
        float d=host.getResources().getDisplayMetrics().density;
        float dx=b.centerX()-a.centerX(),dy=b.centerY()-a.centerY(),travel=vertical?dy:dx;
        float w=vertical?b.height():b.width(),h=vertical?b.width():b.height();
        float start=vertical?a.height():a.width(),distance=Math.abs(travel);
        float amp=Math.min(1,distance/Math.min(74*d,w*.82f));
        float pullSize=Math.min(62*d,Math.min(distance*.57f,Math.max(0,Math.max(start,w)*1.62f-(start+w)/2)));
        float squish=h>100*d?.035f:.21f;
        animator=ValueAnimator.ofFloat(0,1);
        animator.setDuration(duration);animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(v->{
            float t=(float)v.getAnimatedValue(),phase=smooth(t/.74f);
            float pull=pulse(t,.34f,.68f),bounce=pulse(t-.42f,.29f,.58f)*amp;
            float drift=Math.signum(travel)*Math.min(3.1f*d,w*.05f)*bounce;
            float cx=a.centerX()+dx*phase+(vertical?0:drift),cy=a.centerY()+dy*phase+(vertical?drift:0);
            float width=a.width()+(b.width()-a.width())*phase,height=a.height()+(b.height()-a.height())*phase;
            float along=pullSize*pull-w*.085f*bounce;
            float across=(h*(1-squish)-(vertical?width:height))*amp*pull+h*squish*.38f*bounce;
            float rx=(width+(vertical?across:along))/2,ry=(height+(vertical?along:across))/2;
            // В первом кадре прерванного движения сохраняем исходные границы побитно.
            // Пересчёт через центр и полуоси теряет младшие биты дробных координат.
            if(t==0)current.set(a);
            else if(t==1)current.set(b);
            else current.set(cx-rx,cy-ry,cx+rx,cy+ry);
            paint.accept(phase);
        });
        animator.start();
    }

    static RectF box(View child){return new RectF(child.getLeft(),child.getTop(),child.getRight(),child.getBottom());}
    static void frame(GradientDrawable ink,RectF r){
        ink.setBounds(Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom));
    }
}
