package ru.hulkbike.warehouse;

import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;
import static ru.hulkbike.warehouse.NativeUI.*;

// В счёте запчасти и услуги независимы от физической установки и выдачи.
final class OrderPrices {
    private final Terminal app;
    private final JSONObject task;
    private final boolean fleet;
    private final Map<Long,Integer> cart=new LinkedHashMap<>();
    private final Map<Long,JSONObject> entries=new HashMap<>();
    private final Set<Long> parts=new HashSet<>();
    private final JSONObject[] data=new JSONObject[2];
    private final String[] zones={"",""};
    private final String[] queries={"",""};
    private LinearLayout list,filters;
    private TextView total,caption;
    private EditText search;
    private Button submit;
    private int kind,model,version;
    private boolean switching,unknown,sending;
    private Visual.Rail tabs;
    private static final String[] MODELS={"Все модели","Gear","Jog AY01","Jog, Vino","Dio","Tank, GY6 150","Электро"};
    private static final String[] GUESS={"","gear","ay01","jog|vino|джог|вино","dio|дио","tank|танк|gy6|150|китай","aima|электр|u-5|u-2"};
    private static final String[] FIT={"","gear","ay01","jog 4t|jog,|jog \\(|vino","dio","tank|gy6|китайские 1","электро"};
    OrderPrices(Terminal a,JSONObject t){
        app=a;task=t;fleet="fleet".equals(s(t,"source"));
        model=guess(s(t,"vehicle"));
    }
    static int guess(String vehicle){
        for(int i=1;i<GUESS.length;i++)if(vehicle.toLowerCase(Locale.ROOT).matches(".*("+GUESS[i]+").*"))return i;
        return 0;
    }
    static boolean fits(String name,int model){
        String n=name.toLowerCase(Locale.ROOT);
        return model==0||n.contains("все модели")||n.matches(".*("+FIT[model]+").*");
    }
    private static String key(String s){return s.trim().toLowerCase(Locale.ROOT).replace('ё','е');}
    static boolean matches(String name,String query){
        String text=key(name);
        for(String word:key(query).split("\\s+"))if(!text.contains(word))return false;
        return true;
    }
    void open(){
        app.screen(fleet?"Прайс работ":"Добавить из прайса");
        LinearLayout header=app.column();app.pad(header,18,4);
        if(!fleet){tabs=app.segments(new String[]{"Работы","Запчасти"},0,i->{
            if(sending)return;
            queries[kind]=value(search);kind=i;
            switching=true;search.setHint(kind==0?"Найти работу в прайсе":"Запчасть или модель");
            search.setText(queries[i]);search.setSelection(search.length());switching=false;
            filters.removeAllViews();load();
        });header.addView(tabs,MATCH,WRAP);}
        search=app.searchField("Найти работу в прайсе");search.setTag("price-search");app.add(header,search,8);
        filters=app.column();header.addView(filters,MATCH,WRAP);ClientPicker.aboveList(app,header);
        app.current.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            int available=b-t;
            if(available>0)filters.setVisibility(available<app.dp(480)?View.GONE:View.VISIBLE);
        });
        list=app.column();app.add(list);
        LinearLayout bottom=app.column(),sum=app.line();
        caption=app.type("",14,660,DIM);app.flex(sum,caption);
        total=app.type("0 ₽",19,800,INK);sum.addView(total);bottom.addView(sum);
        submit=app.iconButton(fleet?"Сохранить работы":"Добавить в заказ","Check",BLUE,()->{
            if(!app.busy&&!sending&&!unknown&&app.staff()&&!cart.isEmpty()){
                sending=true;app.hideKeys();update();post();
            }
        });
        app.add(bottom,submit,8);app.pin(bottom);
        app.watch(search,()->{if(!switching&&data[kind]!=null)render(false);});
        update();load();
    }
    private void load(){
        int ticket=++version;
        if(data[kind]!=null){render(true);return;}
        list.removeAllViews();app.add(list,app.label("Загружаем прайс…",15,DIM),8);
        int requested=kind;
        app.fetch("price-list?kind="+(kind==0?"service":"part"),null,result->{
            data[requested]=result;
            if(ticket==version)render(true);
        },true,e->{
            if(ticket!=version)return;
            list.removeAllViews();app.add(list,app.label(e.getMessage(),15,RED),8);
            app.add(list,app.soft("Загрузить ещё раз",this::load),8);
        });
    }
    private void choices(List<String> labels,int selected,java.util.function.IntConsumer onChange){
        HorizontalScrollView strip=new HorizontalScrollView(app);
        strip.setHorizontalScrollBarEnabled(false);
        Visual.Rail rail=app.new Rail(false);rail.chips=true;rail.setBackgroundColor(WHITE);app.pad(rail,0,4);
        for(int i=0;i<labels.size();i++){
            int index=i;
            TextView label=app.type(labels.get(i),14,720,INK);label.setGravity(Gravity.CENTER);
            label.setMinimumHeight(app.dp(44));app.pad(label,15,4);
            label.setOnClickListener(v->{
                if(sending||selected==index)return;
                onChange.accept(index);render(true);
            });
            rail.addView(label,WRAP,WRAP);
        }
        rail.select(selected,false);strip.addView(rail);filters.addView(strip,MATCH,WRAP);
        if(selected>0)strip.post(()->{
            View item=rail.getChildAt(selected);
            if(item.getRight()>strip.getWidth())strip.scrollTo(item.getRight()-strip.getWidth()+app.dp(12),0);
        });
    }
    private static String zone(String name){
        int split=name.indexOf(" · ");return split>0?name.substring(0,split):"";
    }
    private void render(boolean animate){
        String q=value(search);List<JSONObject> groups=rows(array(data[kind],"groups"));
        list.removeAllViews();filters.removeAllViews();app.scroll.scrollTo(0,0);
        if(kind==1)choices(Arrays.asList(MODELS),model,i->model=i);
        List<String> options=new ArrayList<>();options.add("Все");
        for(JSONObject g:groups){
            String z=zone(s(g,"name"));if(!z.isEmpty()&&!options.contains(z))options.add(z);
        }
        if(q.isEmpty()&&options.size()>2)choices(options,Math.max(0,options.indexOf(zones[kind])),i->zones[kind]=i==0?"":options.get(i));
        for(JSONObject group:groups){
            String title=s(group,"name");
            if(q.isEmpty()&&!zones[kind].isEmpty()&&!zones[kind].equals(zone(title)))continue;
            boolean first=true;
            for(JSONObject item:rows(array(group,"items"))){
                String name=s(item,"name");
                if(item.isNull("priceA")||!matches(name+" "+s(item,"code")+" "+title,q)||kind==1&&!fits(name,model))continue;
                if(first){app.add(list,app.type(title,16,800,INK),12);first=false;}
                else app.divider(list);
                long id=item.optLong("id");entries.put(id,item);if(kind==1)parts.add(id);
                app.add(list,itemRow(item),0);
            }
        }
        if(list.getChildCount()==0){
            app.add(list,app.label(q.isEmpty()?"Нет позиций с указанной ценой":"Ничего не найдено. Проверьте запрос.",15,DIM),10);
            if(kind==1&&model>0)app.add(list,app.soft("Искать по всем моделям",()->{model=0;render(true);}),8);
        }
        if(animate)app.motion(list,0,6,165);
    }
    private LinearLayout itemRow(JSONObject item){
        long id=item.optLong("id");String name=s(item,"name");
        LinearLayout row=app.line(),words=app.column(),controls=app.line();
        words.addView(app.type(name,15,720,INK));app.add(words,app.type(s(item,"priceA")+" ₽",14,580,DIM),3);
        app.flex(row,words);app.pad(row,0,9);row.addView(controls);
        class Counter {
            void draw(){
                controls.removeAllViews();
                int n=cart.getOrDefault(id,0);
                if(n>0){
                    controls.addView(app.roundButton("Minus","Убрать "+name,SURFACE,()->change(-1)));
                    TextView count=app.type(String.valueOf(n),16,800,INK);count.setGravity(Gravity.CENTER);
                    controls.addView(count,app.dp(32),app.dp(44));
                }
                ImageView plus=app.roundButton("Plus","Добавить "+name,PALE,()->change(1));
                plus.setEnabled(n<99);plus.setAlpha(n<99?1f:.4f);controls.addView(plus);
            }
            void change(int diff){
                if(sending||unknown)return;
                int n=cart.getOrDefault(id,0)+diff;
                if(n>99)return;
                if(n<=0)cart.remove(id);else cart.put(id,n);
                draw();app.motion(controls,0,3,140);update();
            }
        }
        Counter counter=new Counter();counter.draw();
        app.press(words,WHITE,10,()->counter.change(1));words.setMinimumHeight(app.dp(44));
        return row;
    }
    private void update(){
        java.math.BigDecimal price=java.math.BigDecimal.ZERO;int qty=0;
        for(Map.Entry<Long,Integer> line:cart.entrySet()){
            qty+=line.getValue();
            price=price.add(new java.math.BigDecimal(s(entries.get(line.getKey()),"priceA")).multiply(java.math.BigDecimal.valueOf(line.getValue())));
        }
        total.setText(new java.text.DecimalFormat("#,##0.##",java.text.DecimalFormatSymbols.getInstance(new Locale("ru","RU"))).format(price)+" ₽");
        caption.setText(kind==1?"В счёт без списания · "+qty:"Выбрано · "+qty);
        if(sending)caption.setText("Сохраняем…");
        if(tabs!=null)for(int i=0;i<tabs.getChildCount();i++)tabs.getChildAt(i).setEnabled(!sending);
        search.setEnabled(!sending);
        submit.setEnabled(!sending&&!cart.isEmpty()&&!unknown);submit.setAlpha(submit.isEnabled()?1f:.5f);
    }
    private void post(){
        if(cart.isEmpty()){
            app.home();app.taskList(!task.isNull("employee"));app.taskDetail(task);
            app.toast(fleet?"Работы добавлены":"Счёт обновлён");return;
        }
        long id=cart.keySet().iterator().next();
        JSONObject line=fleet?obj("priceId",id,"qty",cart.get(id),"token",token()):
            obj("kind",parts.contains(id)?"part":"work","priceItemId",id,"name",s(entries.get(id),"name"),"qty",cart.get(id));
        app.fetch(fleet?"stock/tasks/fleet/"+s(task,"id")+"/work":"service-orders/"+s(task,"id")+"/items",line,result->{
            cart.remove(id);post();
        },false,err->{
            sending=false;unknown=err.status==0;render(false);update();
            app.error(unknown?"Связь прервалась. Проверьте позиции в заказе перед повтором.":err.getMessage());
        });
    }
}
