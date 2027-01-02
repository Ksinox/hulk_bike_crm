package ru.hulkbike.warehouse;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ReplacementSpan;
import android.widget.Button;

/** A single centered, measurable icon + caption. The gap belongs to the icon. */
final class ButtonGlyph extends ReplacementSpan {
    private final Drawable icon;
    private final int gap;
    private ButtonGlyph(Drawable d,int spacing){icon=d;gap=spacing;}
    static void set(Button b,String title,Drawable d,int gap){
        SpannableString caption=new SpannableString("\ufffc"+title);
        caption.setSpan(new ButtonGlyph(d,gap),0,1,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        b.setIncludeFontPadding(false);
        b.setText(caption);
        b.setContentDescription(title);
    }
    public int getSize(Paint p,CharSequence text,int start,int end,Paint.FontMetricsInt fm){
        if(fm!=null){
            p.getFontMetricsInt(fm);
            int h=icon.getBounds().height(),center=(fm.ascent+fm.descent)/2;
            fm.ascent=Math.min(fm.ascent,center-h/2);fm.descent=Math.max(fm.descent,center+(h+1)/2);
            fm.top=Math.min(fm.top,fm.ascent);fm.bottom=Math.max(fm.bottom,fm.descent);
        }
        return icon.getBounds().width()+gap;
    }
    public void draw(Canvas c,CharSequence text,int start,int end,float x,int top,int y,int bottom,Paint p){
        int saved=c.save();
        c.translate(x,Math.round(y+(p.ascent()+p.descent()-icon.getBounds().height())/2f));
        icon.draw(c);c.restoreToCount(saved);
    }
}
