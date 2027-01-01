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

abstract class NativeUI extends Activity {
    static final int BLUE=0xff2054da, PALE=0xffedf3ff, INK=0xff121b2c, DIM=0xff53657c,
        RED=0xffaf2923, GREEN=0xff00755c, WHITE=Color.WHITE, MATCH=-1, WRAP=-2;
    static JSONObject obj(Object...pairs){
        JSONObject o=new JSONObject();
        for(int i=0;i<pairs.length;i+=2)set(o,pairs[i].toString(),pairs[i+1]);
        return o;
    }
    static void set(JSONObject o,String key,Object value){try{o.put(key,value);}catch(JSONException e){throw new IllegalArgumentException(e);}}
    static String s(JSONObject o,String key){return o==null||o.isNull(key)?"":o.optString(key);}
    static JSONArray array(JSONObject o,String key){JSONArray a=o==null?null:o.optJSONArray(key);return a==null?new JSONArray():a;}
    static ArrayList<JSONObject> rows(JSONArray a){
        ArrayList<JSONObject> list=new ArrayList<>();
        for(int i=0;i<a.length();i++)if(a.optJSONObject(i)!=null)list.add(a.optJSONObject(i));
        return list;
    }
    static JSONObject copy(JSONObject o){try{return new JSONObject(o.toString());}catch(Exception e){throw new IllegalArgumentException(e);}}
    static JSONObject by(JSONArray a,String key,Object value){
        for(JSONObject p:rows(a))if(s(p,key).equals(String.valueOf(value)))return p;return null;
    }
    static String normal(String q){return java.text.Normalizer.normalize(q,java.text.Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("\\s+","");}
    static String value(EditText v){return v.getText().toString().trim();}
    static int integer(EditText t){try{return Integer.parseInt(value(t));}catch(Exception e){return -1;}}
    static String token(){return UUID.randomUUID().toString();}
    int dp(float v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    StockApi api;
    SharedPreferences prefs;
    boolean demo,busy,visible;
    FrameLayout shell;
    ProgressBar progress;
    TextView banner;
    View current;
    final Continuity flow=new Continuity(this);
    String anchor;
    LinearLayout body;
    ScrollView scroll;
    Runnable refresh;
    int page;
    private static class Entry {
        String source;View view;LinearLayout body;ScrollView scroll;Runnable refresh;
        Entry(NativeUI a){source=a.anchor;view=a.current;body=a.body;scroll=a.scroll;refresh=a.refresh;}
    }
    private final Deque<Entry> stack=new ArrayDeque<>();
    private boolean replacing;
    void replace(){replacing=true;}
    void clearStack(){stack.clear();replace();}
    abstract void startSession();
    abstract void poll();
    final Runnable tick=new Runnable(){public void run(){
        if(visible&&!busy&&refresh!=null)poll();
        if(visible)shell.postDelayed(this,2750);
    }};
    protected void onCreate(Bundle b){
        super.onCreate(b);api=new StockApi(this);prefs=getSharedPreferences("stock",0);
        getWindow().setStatusBarColor(WHITE);getWindow().setNavigationBarColor(WHITE);
        getWindow().getDecorView().setSystemUiVisibility(0x2010);
        LinearLayout root=column();root.setBackgroundColor(WHITE);
        banner=label("",14,RED);banner.setBackgroundColor(0xffffece6);banner.setVisibility(View.GONE);
        root.addView(banner,MATCH,WRAP);
        shell=new FrameLayout(this);root.addView(shell,new LinearLayout.LayoutParams(MATCH,0,1));
        progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);progress.setVisibility(View.INVISIBLE);
        FrameLayout container=new FrameLayout(this);container.addView(root);container.addView(progress,MATCH,dp(5));
        setContentView(container);startSession();
    }
    protected void onResume(){super.onResume();visible=true;shell.postDelayed(tick,2500);}
    protected void onPause(){visible=false;shell.removeCallbacks(tick);super.onPause();}
    protected void onDestroy(){queue.shutdownNow();super.onDestroy();}
    void hideKeys(){getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(shell.getWindowToken(),0);}
    void back(){
        if(busy){toast("Дождитесь сохранения");return;}
        if(stack.isEmpty()){finish();return;}
        Entry e=stack.pop();anchor=e.source;show(e.view,true);body=e.body;scroll=e.scroll;refresh=e.refresh;
        if(e.source==null&&refresh!=null)refresh.run();
    }
    public void onBackPressed(){back();}
    void motion(View v,int dx,int dy,int ms){
        if(!ValueAnimator.areAnimatorsEnabled())return;
        v.animate().cancel();v.setTranslationX(dp(dx));v.setTranslationY(dp(dy));v.setAlpha(.48f);
        v.animate().translationX(0).translationY(0).alpha(1).setDuration(ms).setInterpolator(new DecelerateInterpolator(1.6f)).start();
    }
    void show(View next,boolean returning){
        hideKeys();page++;
        if(current!=null&&!returning&&!replacing)stack.push(new Entry(this));
        boolean transition=!replacing||returning;replacing=false;
        View previous=current;current=next;refresh=null;body=null;scroll=null;
        if(anchor!=null&&transition&&previous!=null){
            flow.run(returning?next:previous,returning?previous:next,anchor,returning);
            anchor=null;banner.setVisibility(8);return;
        }
        anchor=null;flow.stop();shell.removeAllViews();shell.addView(next);
        if(transition)motion(next,returning?-14:22,0,195);
        banner.setVisibility(View.GONE);
    }
    LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(1);return l;}
    LinearLayout line(){LinearLayout l=new LinearLayout(this);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    TextView label(String name,int size,int color){
        TextView v=new TextView(this);v.setText(name);v.setTextSize(size);v.setTextColor(color);
        v.setPadding(dp(6),dp(6),dp(6),dp(6));v.setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE);return v;
    }
    void add(LinearLayout l,View v,int gap){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH,WRAP);lp.topMargin=dp(gap);l.addView(v,lp);
    }
    void add(View v){add(body,v,7);}
    void flex(LinearLayout l,View v){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,WRAP,1);if(l.getChildCount()>0)p.leftMargin=dp(6);l.addView(v,p);}
    void pair(View a,View b){LinearLayout l=line();flex(l,a);flex(l,b);add(l);}
    void tap(View v,int color,Runnable click){
        v.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(color==BLUE?0x50ffffff:0x292050dc),Dashboard.shape(color,dp(13)),null));
        v.setMinimumHeight(dp(50));v.setFocusable(true);
        v.setOnClickListener(t->{if(!busy)click.run();});
    }
    Button button(String text,int color,Runnable run){
        Button b=new Button(this,null,0){
            public void setPressed(boolean down){
                boolean change=isPressed()!=down;super.setPressed(down);
                if(change&&isAttachedToWindow()&&ValueAnimator.areAnimatorsEnabled()){
                    float scale=down?.978f:1;
                    animate().scaleX(scale).scaleY(scale).setDuration(down?100:145).setInterpolator(new DecelerateInterpolator()).start();
                }
            }
        };
        b.setGravity(Gravity.CENTER);b.setText(text);b.setAllCaps(false);b.setTextSize(16);b.setTypeface(Typeface.create("sans-serif-medium",0));
        b.setTextColor(color==BLUE||color==RED?WHITE:BLUE);b.setPadding(dp(8),dp(10),dp(8),dp(10));
        b.setStateListAnimator(null);tap(b,color,run);return b;
    }
    Button soft(String t,Runnable r){return button(t,PALE,r);}
    void action(String t,Runnable r){add(soft(t,r));}
    void primary(String t,Runnable r){add(button(t,BLUE,r));}
    TextView heading(String text){TextView v=label(text,19,INK);v.setTypeface(Typeface.DEFAULT_BOLD);add(body,v,11);return v;}
    TextView note(String text){TextView v=label(text,15,DIM);add(body,v,2);return v;}
    ImageView icon(String key,int size){
        ImageView v=new ImageView(this);v.setImageDrawable(Dashboard.glyph(this,key,BLUE));
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));return v;
    }
    LinearLayout row(String title,String detail,String key,Runnable r){
        LinearLayout l=line();l.setPadding(dp(10),dp(5),dp(10),dp(5));
        if(key!=null)l.addView(icon(key,24));
        LinearLayout words=column();
        TextView t=label(title,17,INK);t.setTypeface(Typeface.create("sans-serif-medium",0));t.setTag("row-title");words.addView(t);
        if(!detail.isEmpty()){
            TextView sub=label(detail,14,DIM);sub.setPadding(dp(6),0,dp(6),dp(6));words.addView(sub);
        }
        flex(l,words);
        if(r!=null){l.addView(icon("right",17));tap(l,0xfff5f8fe,r);}
        return l;
    }
    void link(String t,String d,String key,Runnable r){add(row(t,d,key,r));}
    void screen(String title){
        LinearLayout root=column();root.setBackgroundColor(WHITE);
        LinearLayout bar=line();bar.setPadding(dp(9),dp(7),dp(9),dp(6));
        Button nav=soft("←",this::back);nav.setTextSize(24);nav.setContentDescription("Назад");
        bar.addView(nav,dp(48),dp(48));
        TextView head=label(title,20,INK);head.setTypeface(Typeface.DEFAULT_BOLD);if(Build.VERSION.SDK_INT>=28)head.setAccessibilityHeading(true);flex(bar,head);
        root.addView(bar,MATCH,WRAP);
        show(root,false);scroll=new ScrollView(this);scroll.setFillViewport(true);
        body=column();body.setPadding(dp(12),0,dp(12),dp(32));scroll.addView(body,MATCH,WRAP);
        root.addView(scroll,new LinearLayout.LayoutParams(MATCH,0,1));
    }
    EditText field(String name,String val,int type){
        TextView title=note(name);EditText v=new EditText(this);v.setId(View.generateViewId());title.setLabelFor(v.getId());
        v.setInputType(type);if((type&InputType.TYPE_TEXT_FLAG_MULTI_LINE)==0)v.setSingleLine(true);v.setInputType(type);
        v.setTextColor(INK);v.setTextSize(18);v.setText(val);v.setMinHeight(dp(54));
        v.setPadding(dp(13),dp(9),dp(12),dp(9));v.setBackground(Dashboard.shape(0xfff0f4fb,dp(12)));
        v.setOnFocusChangeListener((w,f)->((GradientDrawable)w.getBackground()).setStroke(f?dp(2):0,BLUE));
        add(body,v,0);return v;
    }
    EditText field(String name,String val){return field(name,val,1);}
    EditText qty(int n){
        LinearLayout l=line();EditText v=field("Количество, шт.",String.valueOf(n),2);body.removeView(v);
        v.setGravity(Gravity.CENTER);v.setSelectAllOnFocus(true);v.setTextSize(22);
        l.addView(soft("−",()->v.setText(""+Math.max(1,integer(v)-1))),dp(58),dp(54));
        flex(l,v);Button plus=soft("+",()->v.setText(""+Math.min(100000,Math.max(1,integer(v)+1))));
        l.addView(new Space(this),dp(6),1);l.addView(plus,dp(58),dp(54));add(l);return v;
    }
    void watch(EditText t,Runnable r){
        t.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence v,int a,int b,int c){}
            public void onTextChanged(CharSequence v,int a,int b,int c){}
            public void afterTextChanged(Editable e){r.run();}
        });
    }
    Spinner select(String title,List<String> labels,int index){
        TextView v=note(title);Spinner sp=new Spinner(this,Spinner.MODE_DIALOG);
        sp.setPrompt(title);sp.setId(View.generateViewId());v.setLabelFor(sp.getId());
        sp.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,labels));
        sp.setMinimumHeight(dp(50));if(index>=0&&index<labels.size())sp.setSelection(index);
        add(body,sp,0);return sp;
    }
    CheckBox check(String name,boolean value){CheckBox c=new CheckBox(this);c.setText(name);c.setTextSize(16);c.setMinHeight(dp(48));c.setChecked(value);add(c);return c;}
    void confirm(String title,String info,String label,Runnable run){
        hideKeys();new AlertDialog.Builder(this).setTitle(title).setMessage(info).setNegativeButton("Отмена",null)
            .setPositiveButton(label,(d,w)->{if(!busy)run.run();}).show();
    }
    void toast(String message){Toast.makeText(this,message,Toast.LENGTH_SHORT).show();}
    void error(String message){banner.setText(message);banner.setVisibility(View.VISIBLE);banner.setOnClickListener(v->banner.setVisibility(View.GONE));motion(banner,0,-6,140);banner.announceForAccessibility(message);}
    void send(String path,JSONObject data,Consumer<JSONObject> done){fetch(path,data,done,false,null);}
    void get(String path,Consumer<JSONObject> done){fetch(path,null,done,false,null);}
    void fetch(String path,JSONObject data,Consumer<JSONObject> done,boolean silent,Consumer<StockApi.Failure> failure){
        if(busy)return;
        final boolean test=demo;
        int ticket=page;
        if(!silent)progress.setVisibility(View.VISIBLE);
        if(data!=null){busy=true;hideKeys();}
        queue.execute(()->{
            JSONObject response=null;StockApi.Failure fault=null;
            try{response=api.call(path,data==null?null:data.toString(),test);}
            catch(StockApi.Failure e){fault=e;}
            catch(Exception e){fault=new StockApi.Failure(0,data==null?"Нет связи со складом":"Ответ не получен. Проверьте запись перед повтором.");}
            final StockApi.Failure err=fault;final JSONObject result=response;
            runOnUiThread(()->{
                if(isDestroyed())return;
                if(data!=null)busy=false;
                if(!silent)progress.setVisibility(View.INVISIBLE);
                if(page!=ticket||test!=demo||busy)return;
                if(err==null){if(!silent)banner.setVisibility(View.GONE);done.accept(result);}
                else if(err.status==401&&path.startsWith("stock"))startSession();
                else if(failure!=null)failure.accept(err);
                else error(err.getMessage());
            });
        });
    }
    private Consumer<String> scanning,photograph;
    void scan(Consumer<String> target){scanning=target;hideKeys();startActivityForResult(new Intent(this,ScanActivity.class),81);}
    void photo(Consumer<String> target){photograph=target;hideKeys();startActivityForResult(new Intent(this,ScanActivity.class).putExtra("photo",true),82);}
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(result!=RESULT_OK||data==null)return;
        if(request==82&&photograph!=null){
            try{photograph.accept(Base64.getEncoder().encodeToString(StockApi.read(openFileInput("photo.jpg"),600000)));}
            catch(Exception e){error("Не удалось открыть снимок");}
            finally{deleteFile("photo.jpg");}
        }else if(request==81&&scanning!=null){
            String code=data.getStringExtra("code");
            if("read".equals(data.getStringExtra("mode")))scanning.accept(code);
            else manual(scanning);
        }
    }
    void manual(Consumer<String> cb){
        EditText code=new EditText(this);code.setHint("Штрихкод или артикул");code.setSingleLine(true);
        new AlertDialog.Builder(this).setTitle("Ввести вручную").setView(code).setNegativeButton("Отмена",null)
            .setPositiveButton("Найти",(d,w)->{if(!value(code).isEmpty())cb.accept(value(code));}).show();
    }
}
