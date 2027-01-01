package ru.hulkbike.warehouse;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.text.TextUtils;
import android.view.*;
import android.view.animation.DecelerateInterpolator;
import android.widget.*;
import java.io.*;
import java.util.*;
import org.json.*;

final class Dashboard {
    private static final int WHITE=Color.WHITE;
    static GradientDrawable shape(int color,float radius){
        GradientDrawable bg=new GradientDrawable();bg.setColor(color);bg.setCornerRadius(radius);return bg;
    }
    static Drawable glyph(Context c,String key,int color){
        try(InputStream in=c.getAssets().open("glyphs/"+key.replace(':','_')+".png")){
            Bitmap image=BitmapFactory.decodeStream(in);
            BitmapDrawable d=new BitmapDrawable(c.getResources(),image);
            // Receipt and issue symbols already contain blue plus/minus cutouts.
            if(color!=WHITE)d.setTint(color);
            d.setFilterBitmap(true);return d;
        }catch(IOException error){throw new IllegalStateException("Missing icon: "+key,error);}
    }
    }
