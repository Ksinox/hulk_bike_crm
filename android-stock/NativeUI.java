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

abstract class NativeUI extends Visual {
    Rail tabs;
    View tapped;
    LinearLayout toolbar;
    int tab=-1,requested=-1;
    abstract void navigate(int i);
    void dispatch(View t,Runnable run){
        if(busy)return;
        tapped=t;
        try{run.run();}finally{tapped=null;}
    }
    void makeTabs(){
        tabs=new Rail(true);
        String[] names={"Главная","Категории","Журнал","Настройки"},icons={"House","Grid2X2","History","Settings"};
        for(int i=0;i<4;i++){
            int idx=i;LinearLayout v=column();v.setGravity(17);v.addView(symbol(icons[i],23,DIM));
            TextView label=type(names[i],13,760,DIM);label.setGravity(17);label.setPadding(0,dp(2),0,0);
            label.setMaxLines(1);label.setAutoSizeTextTypeUniformWithConfiguration(10,13,1,2);
            v.addView(label,MATCH,dp(20));v.setContentDescription(names[i]);
            v.setOnClickListener(t->{if(busy)return;if(tab==idx){if(scroll!=null)scroll.smoothScrollTo(0,0);}else navigate(idx);});
            tabs.addView(v,new LinearLayout.LayoutParams(0,MATCH,1));
        }
        tabs.setVisibility(8);
    }
    void dock(int which){
        if(which>=0){tabs.select(which,tab>=0);tabs.setVisibility(0);}else tabs.setVisibility(8);
        tab=which;
    }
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
        View source;int tab;LinearLayout toolbar;View view;LinearLayout body;ScrollView scroll;Runnable refresh;
        Entry(NativeUI a){tab=a.tab;toolbar=a.toolbar;source=a.anchor!=null?a.current.findViewWithTag(a.anchor):a.tapped;view=a.current;body=a.body;scroll=a.scroll;refresh=a.refresh;}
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
        palette(prefs.getBoolean("night",false));
        LinearLayout root=column();root.setBackgroundColor(WHITE);
        banner=label("",14,RED);banner.setBackgroundColor(0xffffece6);banner.setVisibility(View.GONE);
        root.addView(banner,MATCH,WRAP);
        shell=new FrameLayout(this);root.addView(shell,new LinearLayout.LayoutParams(MATCH,0,1));
        makeTabs();root.addView(tabs,MATCH,dp(66));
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
        Entry e=stack.pop();tapped=e.source;requested=e.tab;show(e.view,true);tapped=null;toolbar=e.toolbar;body=e.body;scroll=e.scroll;refresh=e.refresh;
        if(refresh!=null&&(e.source==null||!e.source.isAttachedToWindow()))refresh.run();
    }
    public void onBackPressed(){back();}
    void motion(View v,int dx,int dy,int ms){
        if(!ValueAnimator.areAnimatorsEnabled())return;
        v.animate().cancel();v.setTranslationX(dp(dx));v.setTranslationY(dp(dy));v.setAlpha(.48f);
        v.animate().translationX(0).translationY(0).alpha(1).setDuration(ms).setInterpolator(new DecelerateInterpolator(1.6f)).start();
    }
    void show(View next,boolean returning){
        hideKeys();page++;
        boolean transit=!replacing||returning;
        Entry entry=current!=null&&!returning&&transit?new Entry(this):null;
        if(entry!=null)stack.push(entry);
        View source=returning?tapped:entry==null?null:entry.source;
        int old=tab;dock(requested);requested=-1;replacing=false;
        View previous=current;current=next;refresh=null;body=null;scroll=null;anchor=null;toolbar=null;
        if(previous!=null&&transit&&source!=null)flow.run(returning?next:previous,returning?previous:next,source,returning);
        else{
            flow.stop();shell.removeAllViews();shell.addView(next);
            if(old>=0&&tab>=0&&old!=tab&&ValueAnimator.areAnimatorsEnabled()){
                next.setAlpha(.65f);next.setScaleX(.978f);next.setScaleY(.978f);next.setTranslationX(dp(old<tab?8:-8));
                next.animate().translationX(0).scaleX(1).scaleY(1).alpha(1).setDuration(215)
                    .setInterpolator(new android.view.animation.PathInterpolator(.22f,.8f,.26f,1)).start();
            }
            else if(transit)motion(next,0,14,205);
        }
        banner.setVisibility(View.GONE);
    }
    LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(1);return l;}
    LinearLayout line(){LinearLayout l=new LinearLayout(this);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    TextView label(String name,int size,int color){
        TextView v=type(name,size,560,color);v.setPadding(0,dp(4),0,dp(4));return v;
    }
    void add(LinearLayout l,View v,int gap){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH,WRAP);lp.topMargin=dp(gap);l.addView(v,lp);
    }
    void add(View v){add(body,v,7);}
    void flex(LinearLayout l,View v){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,WRAP,1);if(l.getChildCount()>0)p.leftMargin=dp(6);l.addView(v,p);}
    void pair(View a,View b){LinearLayout l=line();flex(l,a);flex(l,b);add(l);}
    void tap(View v,int color,Runnable click){
        press(v,color,16,click);v.setMinimumHeight(dp(52));
    }
    Button button(String text,int color,Runnable run){
        Button b=new Button(this,null,0);b.setGravity(Gravity.CENTER);b.setText(text);b.setAllCaps(false);b.setTextSize(15);b.setTypeface(face(780));b.setLetterSpacing(-.02f);
        b.setTextColor(color==BLUE||color==RED?WHITE:BLUE);b.setPadding(dp(8),dp(10),dp(8),dp(10));
        b.setStateListAnimator(null);tap(b,color,run);return b;
    }
    Button soft(String t,Runnable r){return button(t,PALE,r);}
    void action(String t,Runnable r){add(soft(t,r));}
    void primary(String t,Runnable r){add(button(t,BLUE,r));}
    TextView heading(String text){TextView v=type(text,20,800,INK);v.setPadding(0,0,0,dp(6));add(body,v,19);return v;}
    TextView note(String text){TextView v=label(text,14,DIM);add(body,v,6);return v;}
    ImageView icon(String key,int size){
        ImageView v=new ImageView(this);v.setImageDrawable(Dashboard.glyph(this,key,BLUE));
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));return v;
    }
    LinearLayout row(String title,String detail,String key,Runnable r){
        LinearLayout l=line();pad(l,0,11);l.setMinimumHeight(dp(62));
        if(key!=null){
            String symbol=key.equals("user")?"UserRound":key.equals("catalog")?"Package":key.equals("docs")?"History":key.equals("desk")?"LayoutGrid":key.equals("reports")?"FileText":key;
            ImageView glyph=symbol(symbol,40,INK);pad(glyph,10,10);round(glyph,SURFACE,14);
            l.addView(glyph);l.addView(new Space(this),dp(5),1);
        }
        LinearLayout words=column();
        TextView t=type(title,15,780,INK);t.setTag("row-title");words.addView(t);
        if(!detail.isEmpty())add(words,type(detail,13,550,DIM),2);
        flex(l,words);
        if(r!=null){l.addView(symbol("ChevronRight",17,DIM));press(l,WHITE,12,r);}
        return l;
    }
    void link(String t,String d,String key,Runnable r){add(body,row(t,d,key,r),0);divider(body);}
    void screen(String title){
        LinearLayout root=column();root.setBackgroundColor(WHITE);show(root,false);
        toolbar=line();pad(toolbar,17,7);
        if(tab<0){
            toolbar.addView(roundButton("ArrowLeft","Назад",SURFACE,this::back));
            TextView head=type(title,20,800,INK);head.setGravity(17);head.setPadding(0,dp(3),dp(6),dp(3));head.setMaxLines(2);
            if(Build.VERSION.SDK_INT>=28)head.setAccessibilityHeading(true);flex(toolbar,head);
            toolbar.addView(new Space(this),dp(44),dp(44));
        }else if(!title.isEmpty()){
            TextView h=type(title,28,800,INK);pad(h,0,6);flex(toolbar,h);
        }else toolbar.setVisibility(8);
        root.addView(toolbar,MATCH,WRAP);
        scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setVerticalScrollBarEnabled(false);
        body=column();body.setPadding(dp(18),0,dp(18),dp(24));scroll.addView(body,MATCH,WRAP);
        root.addView(scroll,new LinearLayout.LayoutParams(MATCH,0,1));
    }
    void topAction(String key,String label,Runnable click){
        toolbar.removeViewAt(toolbar.getChildCount()-1);toolbar.addView(roundButton(key,label,SURFACE,click));
    }
    void pin(View v){
        if(v.getParent() instanceof ViewGroup)((ViewGroup)v.getParent()).removeView(v);
        LinearLayout frame=column();pad(frame,18,10);frame.addView(v,MATCH,WRAP);
        ((LinearLayout)current).addView(frame,MATCH,WRAP);
    }
    EditText field(String name,String val,int type){
        TextView title=note(name);EditText v=new EditText(this);v.setId(View.generateViewId());title.setLabelFor(v.getId());
        v.setInputType(type);if((type&InputType.TYPE_TEXT_FLAG_MULTI_LINE)==0)v.setSingleLine(true);v.setInputType(type);
        v.setTextColor(INK);v.setHintTextColor(DIM);v.setTypeface(face(580));v.setTextSize(16);v.setText(val);v.setMinHeight(dp(50));
        v.setPadding(dp(13),dp(9),dp(12),dp(9));v.setBackground(Dashboard.shape(SURFACE,dp(15)));
        v.setOnFocusChangeListener((w,f)->((GradientDrawable)w.getBackground()).setStroke(f?dp(2):0,BLUE));
        add(body,v,0);return v;
    }
    EditText field(String name,String val){return field(name,val,1);}
    EditText qty(int n){
        LinearLayout l=line();EditText v=field("Количество, шт.",String.valueOf(n),2);body.removeView(v);
        v.setGravity(Gravity.CENTER);v.setSelectAllOnFocus(true);v.setTextSize(28);v.setTypeface(face(800));
        round(l,SURFACE,18);pad(l,6,6);l.addView(roundButton("Minus","Уменьшить",WHITE,()->v.setText(""+Math.max(1,integer(v)-1))));
        flex(l,v);l.addView(new Space(this),dp(6),1);l.addView(roundButton("Plus","Увеличить",WHITE,()->v.setText(""+Math.min(100000,Math.max(1,integer(v)+1)))));
        add(l);return v;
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
        sp.setGravity(Gravity.FILL_HORIZONTAL|Gravity.CENTER_VERTICAL);sp.setPrompt(title);sp.setId(View.generateViewId());v.setLabelFor(sp.getId());
        sp.setBackground(Dashboard.shape(SURFACE,dp(15)));
        sp.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,labels){
            public View getView(int i,View old,ViewGroup p){
                TextView l=type(getItem(i),15,650,INK);pad(l,14,12);
                Drawable d=symbol("ChevronDown",18,DIM).getDrawable();d.setBounds(0,0,dp(18),dp(18));d.setTint(DIM);
                l.setCompoundDrawables(null,null,d,null);return l;
            }
        });
        sp.setMinimumHeight(dp(50));if(index>=0&&index<labels.size())sp.setSelection(index);
        add(body,sp,0);return sp;
    }
    CheckBox check(String name,boolean value){CheckBox c=new CheckBox(this);c.setText(name);c.setTextSize(15);c.setTypeface(face(650));c.setTextColor(INK);c.setMinHeight(dp(48));c.setChecked(value);add(c);return c;}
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
