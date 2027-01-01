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

// Native launcher. The server-backed terminal supplies the permitted actions,
// warehouse and role. Clicking dispatches the same action as the original tile.
final class Dashboard extends ScrollView {
    interface Handler { void choose(String action); }
    private static final int WHITE=0xffffffff, INK=0xff121b2c, BLUE=0xff2054da;
    private static final int PALE=0xffeff4ff;
    private final Handler handler;
    private final LinearLayout content;
    private final Map<String,String> labels=new LinkedHashMap<>();
    private final JSONObject data;
    private int gap,round,h,iconSize;
    private float textSize;
    private int oldW,oldH;
    private static final int WRAP=LayoutParams.WRAP_CONTENT;
    private int dp(float x){return Math.round(x*getResources().getDisplayMetrics().density);}
    Dashboard(Warehouse context,JSONObject data,Handler handler)throws JSONException {
        super(context);
        this.handler=handler;this.data=data;
        setBackgroundColor(WHITE);
        setVerticalScrollBarEnabled(false);
        setOverScrollMode(OVER_SCROLL_IF_CONTENT_SCROLLS);
        JSONArray actions=data.getJSONArray("buttons");
        for(int i=0;i<actions.length();++i){
            JSONArray item=actions.getJSONArray(i);
            labels.put(item.getString(0),item.getString(1));
        }
        labels.put("update","Обновиться");
        content=box(true);
        addView(content,new FrameLayout.LayoutParams(-1,WRAP,Gravity.CENTER_HORIZONTAL));
    }
    private LinearLayout box(boolean vertical){
        LinearLayout v=new LinearLayout(getContext());
        v.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        v.setGravity(Gravity.CENTER);return v;
    }
    static GradientDrawable shape(int color,float radius){
        GradientDrawable bg=new GradientDrawable();bg.setColor(color);bg.setCornerRadius(radius);return bg;
    }
    private TextView label(String t,float size,int color){
        TextView v=new TextView(getContext());
        v.setText(t);v.setTextColor(color);v.setTextSize(size);v.setGravity(Gravity.CENTER);
        v.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        v.setIncludeFontPadding(false);v.setLetterSpacing(-0.018f);return v;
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
    private ImageView image(String key,int size,int color){
        ImageView v=new ImageView(getContext());
        v.setImageDrawable(glyph(getContext(),key,color));v.setScaleType(ImageView.ScaleType.FIT_CENTER);
        v.setLayoutParams(new LinearLayout.LayoutParams(size,size));return v;
    }
    private final class Action extends LinearLayout {
        Action(String key,String description,Drawable bg,boolean onBlue){
            super(Dashboard.this.getContext());
            setGravity(Gravity.CENTER);setOrientation(VERTICAL);
            setContentDescription(description);setFocusable(true);
            setDescendantFocusability(FOCUS_BLOCK_DESCENDANTS);
            setMinimumHeight(dp(48));
            setBackground(new RippleDrawable(ColorStateList.valueOf(onBlue?0x45ffffff:0x24245ef1),bg,null));
            setOnClickListener(v->{if(key.equals("drawer"))((Warehouse)getContext()).menu(v);else handler.choose(key);});
            if(android.os.Build.VERSION.SDK_INT>=28)setScreenReaderFocusable(true);
        }
        @Override public CharSequence getAccessibilityClassName(){return Button.class.getName();}
        @Override public void setPressed(boolean down){
            boolean changed=down!=isPressed();
            super.setPressed(down);
            if(!changed||!isAttachedToWindow()||!ValueAnimator.areAnimatorsEnabled())return;
            float target=down?.975f:1f;
            animate().scaleX(target).scaleY(target).setInterpolator(new DecelerateInterpolator())
                .setDuration(down?100:145).start();
        }
    }
    private void header(){
        LinearLayout bar=box(false);
        bar.setMinimumHeight(dp(54));
        Action menu=new Action("drawer","Меню",shape(0xfff0f3f8,dp(13)),false);
        menu.addView(image("drawer",dp(22),INK));bar.addView(menu,dp(48),dp(48));
        String store=data.optString("title"),role=data.optString("role");
        Action switcher=new Action("locations",role+". Сменить склад. "+store,shape(WHITE,dp(10)),false);
        switcher.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        TextView title=label("Халк Байк · "+role,16,INK);
        title.setTypeface(Typeface.DEFAULT_BOLD);title.setGravity(Gravity.START);
        switcher.addView(title);
        LinearLayout pill=box(false);pill.setPadding(dp(11),dp(3),dp(9),dp(3));
        pill.setBackground(shape(BLUE,dp(22)));
        TextView name=label(store,12.5f,WHITE);name.setSingleLine();name.setEllipsize(TextUtils.TruncateAt.END);
        name.setMaxWidth(Math.max(dp(82),oldW-dp(174)));
        pill.addView(name);
        ImageView down=image("down",dp(13),WHITE);
        ((LinearLayout.LayoutParams)down.getLayoutParams()).leftMargin=dp(6);
        pill.addView(down);
        LinearLayout.LayoutParams place=new LinearLayout.LayoutParams(WRAP,WRAP);place.topMargin=dp(3);
        switcher.addView(pill,place);
        LinearLayout.LayoutParams middle=new LinearLayout.LayoutParams(0,WRAP,1);middle.setMargins(gap,0,gap,0);
        bar.addView(switcher,middle);
        Action profile=new Action("profile","Мой профиль",shape(WHITE,dp(14)),false);
        profile.addView(image("profile",dp(23),0xff576273));bar.addView(profile,dp(48),dp(48));
        content.addView(bar,-1,WRAP);
    }
    private View tile(String key){
        String title=labels.get(key);
        String sub=key.equals("catalog")?data.optInt("items")+" поз.":key.equals("docs")?data.optString("history"):"";
        boolean accent=key.equals("scan");
        GradientDrawable fill=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,accent?new int[]{0xff1d51d8,0xff245ef1}:new int[]{0xfff0f3f8,0xfff0f3f8});
        fill.setCornerRadius(round);
        Action b=new Action(key,title+(sub.isEmpty()?"":", "+sub),fill,accent);
        b.setMinimumHeight(h);b.setPadding(dp(5),dp(7),dp(5),dp(7));
        b.addView(image(key,iconSize,accent?WHITE:BLUE));
        TextView t=label(title,textSize,accent?WHITE:INK);t.setPadding(0,dp(4),0,0);b.addView(t);
        if(!sub.isEmpty()){
            TextView detail=label(sub,13,0xff53657c);detail.setPadding(0,dp(2),0,0);b.addView(detail);
        }
        return b;
    }
    private View tool(String key,String text){
        boolean test=key.equals("testProfile")&&data.optString("role").contains("тест");
        int color=test?0xff774607:BLUE;
        Action button=new Action(key,text,shape(test?0xffffefce:PALE,dp(13)),false);
        button.setOrientation(LinearLayout.HORIZONTAL);button.setPadding(dp(7),dp(8),dp(7),dp(8));
        button.addView(image(key.equals("incoming")?"docs":key.equals("ongoing")?"return":key,dp(20),color));
        TextView t=label(text,14,color);t.setPadding(dp(7),0,0,0);button.addView(t);return button;
    }
    private void row(View... kids){
        LinearLayout line=box(false);
        for(int i=0;i<kids.length;i++){
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-1,1);
            if(i!=0)lp.leftMargin=gap;
            line.addView(kids[i],lp);
        }
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,WRAP);lp.topMargin=gap;
        content.addView(line,lp);
    }
    private JSONArray tasks;
    void updateTasks(JSONArray value){
        tasks=value;
        if(oldW>0)render(oldW,oldH);
    }
    private void block(String key,String heading,JSONArray rows,boolean assignments,boolean ongoing){
        row(tool(key,heading));
        if(rows==null)return;
        int n=0;
        for(int i=0;i<rows.length()&&n<3;i++){
            JSONObject r=rows.optJSONObject(i);
            if(r==null||assignments&&ongoing==r.isNull("employee"))continue;
            String title=assignments?r.optString("vehicle"):r.optString("name");
            String info=assignments?("fleet".equals(r.optString("source"))?"Парк":"Обслуживание")+" №"+r.optString("number"):
                Terminal.title(r.optString("kind"))+" · "+r.optInt("amount")+" шт.";
            Warehouse app=(Warehouse)getContext();
            View line=assignments?app.illustrated(title,info,ongoing?1:2,()->app.taskDetail(r)):app.row(title,info,"docs",()->handler.choose("docs"));
            row(line);n++;
        }
        if(n==0)row(label(assignments?"Нет заданий":"Пока нет операций",14,0xff53657c));
    }
    private void render(int w,int height){
        oldW=w;oldH=height;
        content.removeAllViews();
        float width=w/getResources().getDisplayMetrics().density;
        gap=dp(Math.max(8,Math.min(14,width*.0222f)));
        round=dp(Math.max(12,Math.min(22,width*.039f)));
        textSize=Math.max(14,Math.min(19,width*.041f));
        iconSize=dp(Math.max(31,Math.min(52,width*.104f)));
        content.setPadding(gap,gap,gap,dp(14));header();
        ArrayList<String> order=new ArrayList<>();
        for(String k:new String[]{"catalog","docs","reports","create","new:inc","new:sale","scan","return","basket"})
            if(labels.containsKey(k)&&!k.equals("docs")&&!k.equals("reports"))order.add(k);
        if(!data.optString("layout").isEmpty()){
            List<String> desired=Arrays.asList(data.optString("layout").split(","));
            order.sort(Comparator.comparingInt(desired::indexOf));
        }
        if(labels.containsKey("basket")&&order.size()%2==0){
            order.remove("scan");order.add(order.size()-1,"scan");
        }
        boolean first=true;
        order.remove("scan");
        if(data.optBoolean("scannerFirst")){
            order.remove("catalog");
            order.add(0,"catalog");
            labels.put("catalog","Склад");
        }
        int rows=(order.size()+1)/2+(first?1:0);
        int tools=(labels.containsKey("desk")?1:0)+(labels.containsKey("testProfile")?1:0)+1;
        int available=height-dp(76)-gap*(tools+rows+1)-dp(48)*tools;
        h=Math.max(dp(92),Math.min(Math.round(w*.294f),available/Math.max(1,rows)));
        if(first)row(tile("scan"));
        for(int i=0;i<order.size();i+=2){
            View left=tile(order.get(i));
            if(i+1<order.size())row(left,tile(order.get(i+1)));else row(left);
        }
        if(data.optBoolean("blockLog"))block("docs","Последние операции",data.optJSONArray("recent"),false,false);
        if(data.optBoolean("incoming"))block("incoming","Заявки на ремонт",tasks,true,false);
        if(data.optBoolean("ongoing"))block("ongoing","Текущие ремонты",tasks,true,true);
        if(labels.containsKey("desk")){
            if(labels.containsKey("new:move"))row(tool("new:move","Переместить"),tool("desk","Все разделы"));
            else row(tool("desk","Все разделы склада"));
        }
        if(labels.containsKey("testProfile"))row(tool("testProfile",labels.get("testProfile")));
        row(tool("update","Обновиться · "+Update.installed((Warehouse)getContext())));
    }
    @Override protected void onMeasure(int widthSpec,int heightSpec){
        int w=Math.min(dp(620),MeasureSpec.getSize(widthSpec)),h=MeasureSpec.getSize(heightSpec);
        if(w>0&&h>0&&(w!=oldW||h!=oldH)){
            content.getLayoutParams().width=w;render(w,h);
        }
        super.onMeasure(widthSpec,heightSpec);
    }
}
