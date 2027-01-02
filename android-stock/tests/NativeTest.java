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
public final class NativeTest extends Instrumentation {
    Warehouse app;
    Bundle result=new Bundle();
    String group;
    public void onCreate(Bundle args){super.onCreate(args);group=args.getString("group","workshop");start();}
    void sleep(int ms){SystemClock.sleep(ms);waitForIdleSync();}
    String name(View v){return v instanceof TextView?((TextView)v).getText().toString():String.valueOf(v.getContentDescription());}
    View find(View v,String label){
        if(v.getVisibility()!=0)return null;
        if((name(v).equals(label)||label.contentEquals(String.valueOf(v.getContentDescription())))&&(!label.equals("Взять в мастерскую")||v.isClickable()))return v;
        if(v instanceof ViewGroup){ViewGroup g=(ViewGroup)v;for(int i=0;i<g.getChildCount();i++){View r=find(g.getChildAt(i),label);if(r!=null)return r;}}
        return null;
    }
    View get(String t){
        View[] v={null};for(int i=0;i<38;i++){
            runOnMainSync(()->{v[0]=find(app.filterDialog!=null?app.filterDialog.getWindow().getDecorView():app.current,t);
                if(v[0]==null&&app.tab>=0)v[0]=find(app.tabs,t);});
            if(v[0]!=null)return v[0];sleep(130);
        }
        throw new AssertionError("Нет элемента "+t+" "+app.banner.getText());
    }
    void click(String t){
        View v=get(t);while(!v.isClickable()&&v.getParent() instanceof View)v=(View)v.getParent();
        View button=v;
        runOnMainSync(()->{button.requestRectangleOnScreen(new Rect(0,0,button.getWidth(),button.getHeight()),true);});
        sleep(70);
        runOnMainSync(()->button.performClick());sleep(310);
    }
    void type(String t,String value){
        View label=get(t);
        runOnMainSync(()->((EditText)app.current.findViewById(label.getLabelFor())).setText(value));
    }
    void goBack(){runOnMainSync(()->app.onBackPressed());sleep(270);}
    void snap(String id)throws Exception{
        sleep(305);Bitmap image=getUiAutomation().takeScreenshot();
        try(FileOutputStream file=new FileOutputStream("/sdcard/Android/data/ru.hulkbike.warehouse.local/files/"+id+".png")){
            image.compress(Bitmap.CompressFormat.PNG,100,file);
        }image.recycle();pass(id);
    }
    void pass(String id){Bundle b=new Bundle();b.putString("stream","PASS "+id+"\n");sendStatus(0,b);}
    void yes(){sleep(360);android.view.accessibility.AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
        for(android.view.accessibility.AccessibilityNodeInfo n:root.findAccessibilityNodeInfosByViewId("android:id/button1")){
            if(n.performAction(16)){sleep(1100);return;}
        }
        throw new AssertionError("Нет подтверждения");}
    void startTest()throws Exception{
        app=(Warehouse)startActivitySync(new Intent(getTargetContext(),Warehouse.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        android.accessibilityservice.AccessibilityServiceInfo info=getUiAutomation().getServiceInfo();
        info.flags|=android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        getUiAutomation().setServiceInfo(info);
        app.getExternalFilesDir(null);sleep(1750);
        if(app.me==null){
            if(group.startsWith("ui")){if(group.equals("ui18"))snap("login");try(FileInputStream source=app.openFileInput("test.name")){byte[] bytes=new byte[256];int n=source.read(bytes);click(new String(bytes,0,n,"UTF-8").trim());}}
            else click("Директор");
            try(FileInputStream in=app.openFileInput("test.pw")){
                if(group.equals("ui18"))snap("password");type("Пароль Preview",new String(StockApi.read(in,200)).trim());
            }
            click("Войти");
        }
        get("Сканировать");pass("login");
        if(group.startsWith("ui18"))review18();
        if(group.startsWith("ui17"))ui17();
        if(group.equals("desk"))documents();
        if(group.equals("round"))round();
        if(group.equals("workshop"))workshop();
        if(group.equals("dirs"))dirs();
        if(group.equals("size"))size();
        if(group.equals("extended"))extended();
    }
    void scene(String id,Runnable open)throws Exception{
        runOnMainSync(()->{app.clearStack();open.run();});sleep(485);snap(id);
        if(app.banner.getVisibility()==0)pass("banner-"+id);
    }
    void swipePanel(int x,int y,int distance){
        long start=SystemClock.uptimeMillis();
        for(int i=0;i<=12;i++){
            MotionEvent event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),i==0?0:i==12?1:2,x,y+distance*i/12f,0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);sendPointerSync(event);event.recycle();SystemClock.sleep(16);
        }
    }
    void filter(String tag,String query){
        runOnMainSync(()->((EditText)app.current.findViewWithTag(tag)).setText(query));sleep(390);
    }
    void testPickers()throws Exception{
        if(!Channel.LOCAL)throw new AssertionError("Только локальная проверка");
        boolean write=group.equals("ui18pickSave");
        runOnMainSync(()->app.newTask());
        type("Проблема","Стук на неровностях");
        click("Выберите клиента");get("Семён Романов");snap("clients43");
        filter("client-search","романов семен");get("Семён Романов");
        filter("client-search","неттакойфамилии");get("Клиент не найден. Проверьте имя или телефон.");
        filter("client-search","8 (999) 777-20-42");get("Семён Романов");snap("phone43");
        click("Семён Романов");get("Стук на неровностях");get("Название техники");snap("selected43");
        click("Семён Романов");goBack();get("Стук на неровностях");get("Семён Романов");
        click("Семён Романов");filter("client-search","романов");get("Семён Романов");
        runOnMainSync(()->{
            EditText input=app.current.findViewWithTag("client-search");
            input.setText("251823");input.onEditorAction(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        });get("Техника");sleep(540);snap("rental43");
        click("Сторонний");get("Имя");click("Клиент из CRM");get("Стук на неровностях");
        JSONObject job=NativeUI.obj("id",2,"source","service","vehicle","Yamaha Gear","number","2");
        runOnMainSync(()->app.pricePicker(job));click("Добавить Проверка подвески");snap("services43");
        click("Запчасти");get("Колодки передние Yamaha Gear");click("Привод");
        if(find(app.current,"Колодки передние Yamaha Gear")!=null)throw new AssertionError("Раздел");
        filter("price-search","Gear колодки");click("Добавить Колодки передние Yamaha Gear");click("Добавить Колодки передние Yamaha Gear");
        snap("prices43");click("Работы");get("Проверка подвески");click("Запчасти");get("Gear колодки");
        filter("price-search","");click("Все");snap("allprices43");
        if(write){
            click("Добавить в заказ");get("Запчасти в счёте");get("Осталось оплатить · 2850 ₽");snap("billed43");
        }else goBack();
        runOnMainSync(()->app.pricePicker(NativeUI.obj("id",1,"source","fleet")));
        get("Проверка подвески");if(find(app.current,"Запчасти")!=null)throw new AssertionError("Парк");
        pass("CRM search, rental, draft, service, part, model, group, mixed quantities, fleet");
    }
    void recordPair(int id,String name)throws Exception{
        String[] sequence={"Категории","Товары","Все товары","Фильтры","Сетка","Список","Показать товары","@part","Выдать","Увеличить","Назад","Назад","Назад","Назад","Мастерская","Склад","Назад","Заявки","Создать заявку","Назад","Назад","Назад","Журнал","Мастерская","Все склады","Настройки","Кто подтверждает расход","Согласование с директором","Механик в мастерской","Назад","Внешний вид","Тёмная","Светлая","Сетка","Список","Назад","Главная","Профиль","Назад","Сканировать","@frame"};
        ActivityMonitor observer=addMonitor(ScanActivity.class.getName(),null,false);
        ScanActivity[] camera={null};
        // Warm both lists and images before recording the timed sequence.
        for(int tab:new int[]{1,0}){runOnMainSync(()->app.navigate(tab));SystemClock.sleep(1850);}
        SystemClock.sleep(650);
        for(int i=0;i<sequence.length;i++){
            String label=sequence[i];
            Runnable fire;
            if(label.equals("@frame")){
                Bitmap shot=app.barcode("0046010214438");
                fire=()->camera[0].review(new com.google.zxing.Result("0046010214438",null,null,com.google.zxing.BarcodeFormat.CODE_128),shot);
            }else{
                View v;
                if(label.equals("@part")){
                    runOnMainSync(()->((EditText)app.current.findViewWithTag("search")).setText(name));sleep(900);
                    v=app.current.findViewWithTag("part-"+id);
                }else v=get(label);
                while(!v.isClickable()&&v.getParent() instanceof View)v=(View)v.getParent();
                View button=v;
                runOnMainSync(()->button.requestRectangleOnScreen(new Rect(0,0,button.getWidth(),button.getHeight()),true));
                SystemClock.sleep(175);
                fire=button::performClick;
            }
            long[] start={0};
            runOnMainSync(()->{start[0]=SystemClock.elapsedRealtimeNanos();fire.run();});
            pass("pair "+i+" "+start[0]+" "+label);
            if(label.equals("Сканировать"))camera[0]=(ScanActivity)waitForMonitorWithTimeout(observer,8500);
            SystemClock.sleep(label.equals("@frame")?4800:1630);
        }
        removeMonitor(observer);
    }
    void review18()throws Exception{
        String tag=group.endsWith("small")?"320":group.endsWith("medium")?"360":"";
        if(group.startsWith("ui18role")){
            snap(group);click("Категории");snap(group+"hub");click("Мастерская");snap(group+"shop");click("Заявки");sleep(400);snap(group+"tasks");
            runOnMainSync(()->app.home());click("Товары");sleep(360);snap(group+"pick");return;
        }
        if(!group.equals("ui18video"))runOnMainSync(()->app.prefs.edit().putBoolean("grid",false).commit());
        JSONObject item=app.db.getJSONArray("items").getJSONObject(0);
        for(JSONObject p:NativeUI.rows(app.db.getJSONArray("items")))if(p.optInt("quantity")>0){item=p;if(p.optBoolean("has_photo"))break;}
        JSONObject p=item;int id=p.optInt("id");String name=p.optString("name");
        if(group.equals("ui18delete")){
            String stockName="Катушка "+System.currentTimeMillis();
            click("Профиль");click("Роль Администратор");click("Добавить товар");type("Наименование",stockName);
            type("Артикул","DEL-"+System.currentTimeMillis());click("Добавить");sleep(1700);
            JSONObject added=NativeUI.by(NativeUI.array(app.db,"items"),"name",stockName);
            if(added==null)throw new AssertionError("Товар не добавлен");
            int key=added.optInt("id"),count=added.optInt("quantity");
            runOnMainSync(()->app.card(key));click("Запросить удаление");
            type("Причина удаления","Повторный ввод");snap("delete35");click("Отправить директору");
            get("Сканировать");if(app.part(key)==null)throw new AssertionError("До согласования");
            click("Профиль");click("Роль Директор");get("Сканировать");runOnMainSync(app::deletions);
            click(stockName);get("Повторный ввод");snap("approve35");click("Подтвердить удаление");
            if(app.part(key)==null)throw new AssertionError("До подтверждения");
            yes();get("Можно восстановить");if(app.part(key)!=null)throw new AssertionError("После подтверждения");
            click(stockName);get("Восстановить товар");snap("restore35");click("Восстановить товар");yes();
            get(stockName);if(app.part(key).optInt("quantity")!=count)throw new AssertionError("Не восстановлен остаток");
            pass("admin create, request, double confirm, restore "+count);return;
        }
        if(group.equals("ui18blank")){
            if(!Channel.LOCAL)throw new AssertionError("fixture");if(app.cart().length()==0)return;
            JSONObject only=app.cart().getJSONObject(0);
            if(app.cart().length()!=1||!app.part(only.optInt("part")).optString("name").equals("Проверка выдачи 31"))throw new AssertionError("fixture");
            runOnMainSync(()->{app.home();app.prefs.edit().putString(app.cartKey(),"[]").remove(app.cartKey()+"token").commit();});return;
        }
        if(group.equals("ui18detect")){
            android.content.SharedPreferences prefs=app.getSharedPreferences("stock",0);
            prefs.edit().remove("zxing").remove("verify").commit();
            try(StockDetector detect=new StockDetector(prefs,2f,v->true)){
                if(!detect.usingModel())throw new AssertionError("ML Kit unavailable");
                int w=1280,h=720;
                byte[] nv=new byte[w*h*3/2];Arrays.fill(nv,(byte)128);
                String[] samples={"0016462372685","000-AbC-9002","0123456789012","0046010214438"};
                long[] timings=new long[40];
                for(int i=0;i<timings.length;i++){
                    int rot=(i%4)*90,fw=rot%180==0?w:h,fh=rot%180==0?h:w;
                    Arrays.fill(nv,0,w*h,(byte)(i%3==2?112:222));
                    String text=samples[(i/4)%samples.length];
                    int target=i<20?480:320;
                    com.google.zxing.common.BitMatrix label=new com.google.zxing.MultiFormatWriter().encode(text,
                        text.startsWith("0016")?com.google.zxing.BarcodeFormat.EAN_13:com.google.zxing.BarcodeFormat.CODE_128,target,112);
                    for(int y=0;y<112;y++)for(int x=0;x<target;x++)if(label.get(x,y)){
                        int u=fw/2-target/2+x,v=fh/2-56+y;
                        int k=rot==0?v*w+u:rot==90?(h-u-1)*w+v:rot==180?(h-v-1)*w+w-u-1:u*w+w-v-1;
                        nv[k]=31;
                    }
                    long start=SystemClock.elapsedRealtimeNanos();
                    com.google.zxing.Result result=detect.read(nv,w,h,rot,new Rect(0,0,fw,fh),1,false);
                    timings[i]=(SystemClock.elapsedRealtimeNanos()-start)/1000000;
                    if(!detect.usingModel()||result==null||!text.equals(result.getText()))throw new AssertionError("MLKit sample "+i+" got "+result+" model="+detect.usingModel());
                    if(i==0)pass("ML Kit cold "+timings[0]+" ms");
                }
                Arrays.sort(timings,1,timings.length);
                pass("NV21 40/40, ML Kit="+detect.modelHits+" warm median="+timings[20]+" p95="+timings[38]);
                Arrays.fill(nv,(byte)140);
                if(detect.read(nv,w,h,0,new Rect(0,0,w,h),100,false)!=null)throw new AssertionError("blank");
            }
            return;
        }
        if(group.equals("ui18fast")){
            JSONObject source=NativeUI.by(NativeUI.array(app.db,"items"),"name","Проверка выдачи 31");
            ActivityMonitor observer=addMonitor(ScanActivity.class.getName(),null,false);
            click("Сканировать");ScanActivity camera=(ScanActivity)waitForMonitorWithTimeout(observer,8500);
            sleep(1050);
            if(camera==null)throw new AssertionError("Не открылась камера");
            String sku=source.optString("sku").toLowerCase(Locale.ROOT);
            for(KeyEvent event:KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents((sku+"\n").toCharArray()))
                runOnMainSync(()->camera.dispatchKeyEvent(event));
            get("Проверка выдачи 31");pass("scanner to known item without confirm");return;
        }
        if(group.equals("ui18batch")){
            JSONObject source=NativeUI.by(NativeUI.array(app.db,"items"),"name","Проверка выдачи 31");
            if(source==null||source.optInt("quantity")<2)throw new AssertionError("Нет детали");
            int key=source.optInt("id");
            if(app.cart().length()!=0)throw new AssertionError("Набор не пуст");
            runOnMainSync(app::basket);
            ActivityMonitor observer=addMonitor(ScanActivity.class.getName(),null,false);
            click("Сканер");ScanActivity camera=(ScanActivity)waitForMonitorWithTimeout(observer,8500);sleep(900);
            if(camera==null)throw new AssertionError();
            String sku=source.optString("sku").toLowerCase(Locale.ROOT);
            for(int i=0;i<2;i++){
                for(KeyEvent event:KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents((sku+"\n").toCharArray()))
                    runOnMainSync(()->camera.dispatchKeyEvent(event));
            }
            sleep(450);snap("batch35");runOnMainSync(camera::onBackPressed);sleep(900);
            if(NativeUI.by(app.cart(),"part",key).optInt("amount")!=2)throw new AssertionError("Нет двух деталей");
            if(app.part(key).optInt("quantity")!=source.optInt("quantity"))throw new AssertionError("Остаток изменён");
            runOnMainSync(()->{app.home();app.prefs.edit().putString(app.cartKey(),"[]").remove(app.cartKey()+"token").commit();});pass("external +1, +1 draft");return;
        }
        if(group.equals("ui18home")){
            runOnMainSync(()->app.basket());sleep(500);snap("basket31");
            JSONObject[] data={null};
            runOnMainSync(()->app.get("stock?location="+app.workshopId(),r->data[0]=r));
            sleep(1050);
            for(JSONObject w:NativeUI.rows(NativeUI.array(data[0],"items")))if(w.optInt("quantity")>0){
                scene("loose31",()->app.workPart(w));break;
            }
            runOnMainSync(()->app.home());click("Профиль");click("Роль Механик");get("Сканировать");sleep(750);
            snap("home31");return;
        }
        if(group.equals("ui18request")){
            click("Профиль");click("Роль Механик");get("Сканировать");sleep(800);
            snap("mechanic31");click("Заявки");sleep(800);snap("queue31");
            LinearLayout rows=(LinearLayout)app.body.getChildAt(app.body.getChildCount()-1);
            View ticket=null;
            for(int i=0;i<rows.getChildCount();i++){
                View row=rows.getChildAt(i);
                if(row.isClickable()&&String.valueOf(row.getTag()).startsWith("flow:task:service:")){ticket=row;break;}
            }
            if(ticket==null)throw new AssertionError("Нет заявки");
            View picked=ticket;
            runOnMainSync(()->picked.performClick());get("Взять в работу");snap("take31");
            click("Взять в работу");get("Запросить со склада");sleep(2100);snap("repair31");
            click("Запросить со склада");click("Проверка выдачи 31");click("Запросить выдачу");get("Ожидает выдачи");snap("waiting31");
            runOnMainSync(app::home);click("Профиль");click("Роль Администратор");
            get("Проверка выдачи 31");snap("adminhome31");click("Проверка выдачи 31");get("Выдать 1 шт.");snap("adminissue31");click("Выдать 1 шт.");sleep(1300);
            runOnMainSync(app::home);click("Профиль");click("Роль Механик");get("Сканировать");click("Текущие ремонты");
            sleep(700);
            View next=app.current.findViewWithTag(picked.getTag());
            if(next==null)throw new AssertionError("Заявка исчезла");
            runOnMainSync(()->next.performClick());get("Выбрать деталь в мастерской");snap("assigned31");
            click("Выбрать деталь в мастерской");click("Проверка выдачи 31");click("Подтвердить установку");get("Установлено");sleep(2100);runOnMainSync(()->app.scroll.fullScroll(View.FOCUS_DOWN));snap("installed31");
            runOnMainSync(app::home);click("Профиль");click("Роль Директор");get("Сканировать");
            click("Профиль");click("Значки сотрудников");sleep(410);snap("staff31");
            runOnMainSync(()->app.body.getChildAt(0).performClick());get("Сохранить");snap("icon31");
            click("Механик · Молоток");click("Сохранить");get("Значки сотрудников");
            return;
        }
        if(group.startsWith("ui18pick")){testPickers();return;}
        if(group.equals("ui18pair")){recordPair(id,name);return;}
        if(group.equals("ui18basket")){
            if(!app.staff())throw new AssertionError("Нужен администратор или директор");
            JSONArray old=app.cart();
            try{
                runOnMainSync(()->{app.cartSave(new JSONArray().put(NativeUI.obj("part",id,"amount",1)));app.basket();});
                get("Выдать в мастерскую");
                if(find(app.current,"Ремонт")!=null)throw new AssertionError("Привязка ремонта сотрудником склада");
            }finally{runOnMainSync(()->app.cartSave(old));}
            pass("Без выбора ремонта при выдаче набора");return;
        }
        if(group.equals("ui18ledger")){
            String sku="UI-"+System.currentTimeMillis(),partName="Кольца · "+sku;
            runOnMainSync(()->app.send("stock",NativeUI.obj("token",NativeUI.token(),"kind","create","name",partName,"sku",sku,"amount",10),
                reply->app.load(1,()->{app.home();app.catalog("issue");})));
            click(partName);get("Выдача в мастерскую");type("Количество, шт.","10");sleep(420);snap("dispatch10");
            if(find(app.current,"Получатель")!=null||find(app.current,"Назначение")!=null)throw new AssertionError("Лишние поля выдачи");
            click("Выдать в мастерскую");yes();get("Выдача завершена");get(partName);get("Открыть в мастерской");get("10 → 0");get("0 → 10");sleep(720);snap("receipt10");
            click("История товара");get("История товара");goBack();get("Выдача завершена");click("Готово");get("Сканировать");sleep(390);
            if(app.tab!=0||app.shell.getChildCount()!=1)throw new AssertionError("Слои после подтверждения");
            click("Профиль");click("Роль Механик");get("Сканировать");
            runOnMainSync(app::workshop);click(partName);get("Ремонт");selectOne("Ремонт");type("Количество, шт.","8");snap("install8");
            click("Установлено на скутер");yes();get("Выдачи в мастерскую");click(partName);get("2 шт.");get("Ремонт");sleep(470);snap("rest2");
            View meter=app.current.findViewWithTag("used-fraction");
            if(meter==null||Math.abs(meter.getScaleX()-.8f)>.001f)throw new AssertionError("Расход не 80%");
            pass("80% confirmed");
            type("Количество, шт.","2");click("Вернуть на "+app.name(1));yes();get("Детали возвращены");get("2");sleep(710);snap("receipt2");click("Готово");get("Сканировать");sleep(390);
            if(app.tab!=0||app.shell.getChildCount()!=1)throw new AssertionError("Слои после подтверждения");
            click("Профиль");click("Роль Директор");get("Сканировать");
            JSONObject[] itemAfter={null};for(JSONObject x:NativeUI.rows(NativeUI.array(app.db,"items")))if(sku.equals(x.optString("sku")))itemAfter[0]=x;
            if(itemAfter[0]==null||itemAfter[0].optInt("quantity")!=2)throw new AssertionError("Остаток после возврата");
            runOnMainSync(()->app.journal(itemAfter[0].optInt("id")));sleep(500);snap("ledger2");pass("10-8-2=0 / 2");return;
        }
        if(group.equals("ui18queue")){
            runOnMainSync(()->app.taskList(false));get("Ожидают механика");sleep(440);
            click("Поиск заявок");sleep(400);
            EditText field=(EditText)((LinearLayout)((LinearLayout)app.current).getChildAt(1)).getChildAt(0);
            for(String q:new String[]{"a","т","тест","тест12","", "а",""}){
                runOnMainSync(()->field.setText(q));SystemClock.sleep(42);
            }
            sleep(450);
            LinearLayout rows=(LinearLayout)app.body.getChildAt(app.body.getChildCount()-1);
            int found=0;
            for(int i=0;i<rows.getChildCount();i++){
                View row=rows.getChildAt(i);
                if(!row.isClickable())continue;
                found++;
                if(row.getAlpha()!=1||row.getTranslationY()!=0||row.getScaleX()!=1)throw new AssertionError("Смещение после поиска");
            }
            if(found==0)throw new AssertionError("Пустая очередь");
            pass("Очередь после прерванного поиска");return;
        }
        if(group.equals("ui18motions")){
            if(!android.animation.ValueAnimator.areAnimatorsEnabled())throw new AssertionError("Анимации выключены");
            runOnMainSync(()->app.navigate(1));
            for(int next:new int[]{3,0,1,3,1,0,1,3}){
                SystemClock.sleep(88+next*7);
                RectF before=new RectF(),after=new RectF();
                runOnMainSync(()->{
                    before.set(app.tabs.ink.current);app.navigate(next);after.set(app.tabs.ink.current);
                });
                if(!before.equals(after))throw new AssertionError("Прыжок при прерывании "+before+" → "+after);
            }
            pass("8 прерываний без смещения");
            sleep(410);if(app.shell.getChildCount()!=1)throw new AssertionError("Лишний слой");
            click("Внешний вид");click("Тёмная");click("Светлая");click("Сетка");click("Список");
            if(app.dark||app.shell.getChildCount()!=1)throw new AssertionError("Слои темы");
            goBack();click("Категории");click("Товары");click("Все товары");click("Фильтры");
            View header=get("Фильтры");int[] xy=new int[2];
            for(int i=0;i<30&&app.filterDialog.getWindow().getDecorView().getTranslationY()!=0;i++)sleep(60);
            sleep(160);runOnMainSync(()->header.getLocationOnScreen(xy));pass("panel "+xy[0]+" "+xy[1]);
            swipePanel(xy[0]+app.dp(40),xy[1]+header.getHeight()/2,app.dp(245));
            for(int i=0;i<20&&app.filterDialog!=null;i++)sleep(60);
            if(app.filterDialog!=null){snap("stuck37");throw new AssertionError("Панель не закрылась");}
            goBack();goBack();click("Мастерская");click("Склад");sleep(420);
            if(app.shell.getChildCount()!=1)throw new AssertionError("Слои после открытия склада");
            goBack();goBack();click("Журнал");click("Мастерская");sleep(390);
            if(!get("Мастерская").isSelected())throw new AssertionError("Склад журнала");
            return;
        }
        if(group.startsWith("ui18polish")){
            for(String role:new String[]{"Администратор","Механик","Директор"}){
                click("Профиль");click("Роль "+role);get("Сканировать");sleep(360);
                if(app.adminView!=role.equals("Администратор")||app.admin()!=role.equals("Директор")||
                    app.staff()==role.equals("Механик"))throw new AssertionError("Права "+role);
                pass("Права "+role);
            }
            scene("policy"+tag,app::policy);click("Согласование с директором");snap("approval"+tag);
            scene("archive"+tag,()->app.archive(p));get("Причина удаления");
            scene("basket"+tag,app::basket);click("Каталог");goBack();
            JSONObject print=new JSONObject(p.toString());print.put("barcode","0046010214438");
            scene("print"+tag,()->app.sticker(print));click("Показывать цену");snap("printoff"+tag);
            if(((Switch)get("Показывать цену")).isChecked())throw new AssertionError("тумблер");
            scene("scannerPrefs"+tag,app::scannerSettings);get("Автоприближение");return;
        }
        if(group.equals("ui18rental")){
            String suffix;
            try(FileInputStream source=new FileInputStream(new File(app.getExternalFilesDir(null),"rental.txt"))){
                suffix=new String(StockApi.read(source,100),"UTF-8").trim();
            }
            runOnMainSync(()->app.newTask());View label=get("Клиент");
            Spinner spin=app.current.findViewById(label.getLabelFor());
            int choice=-1;
            for(int j=0;j<spin.getCount();j++)if(spin.getItemAtPosition(j).toString().contains("Тест аренды "+suffix+" "))choice=j;
            if(choice<1)throw new AssertionError("Клиент с арендой");
            int selected=choice;
            runOnMainSync(()->spin.setSelection(selected));get("Техника");sleep(350);
            get("До сдачи или замены техника останется в аренде.");
            String symptom="Стук вариатора при разгоне · "+suffix;
            type("Проблема",symptom);snap("rental");click("Создать заявку");get("Ожидают механика");get(symptom);click(symptom);
            get("Проблема");snap("rentalDetail");return;
        }
        if(group.startsWith("ui18design")){
            click("Категории");click("Мастерская");click("Заявки");get("Ожидают механика");get("Android Test 17");
            snap("tasks"+tag);click("Поиск заявок");sleep(460);
            EditText q=(EditText)((ViewGroup)((ViewGroup)app.current).getChildAt(1)).getChildAt(0);
            runOnMainSync(()->q.setText("нет_такой_заявки"));get("Ничего не найдено");
            runOnMainSync(()->q.setText("Android"));get("Android Test 17");snap("tasksearch"+tag);
            click("Обновить");get("Android Test 17");click("Закрыть поиск");click("Android Test 17");
            get("Заявка");snap("service"+tag);goBack();get("Ожидают механика");click("Создать заявку");get("Сторонний");goBack();
            scene("ongoing"+tag,()->app.taskList(true));
            scene("warehouse"+tag,()->app.locations(0));
            click("Изменить "+app.name(app.workshopId()));get("Изменить склад");snap("wh-edit"+tag);goBack();
            click("Добавить склад");get("Новый склад");snap("wh-new"+tag);
            scene("log"+tag,()->app.navigate(2));get("Все склады");
            FrameLayout cluster=app.current.findViewWithTag("warehouse-cluster");
            if(cluster.getChildCount()!=3)throw new AssertionError("warehouse thumbnails");
            runOnMainSync(()->{
                FrameLayout pair=app.warehouseCluster(app.orderedLocations().subList(0,2));
                if(pair.getChildCount()!=2)throw new AssertionError("two warehouses");
                LinearLayout tile=(LinearLayout)cluster.getParent();tile.removeView(cluster);tile.addView(pair,0);
            });
            snap("logpair"+tag);
            for(int lid:new int[]{app.workshopId(),1,0}){
                String label=lid==0?"Все склады":app.name(lid);click(label);sleep(470);
                if(!app.current.findViewWithTag("scope-"+lid).isSelected())throw new AssertionError("selection "+lid);
                snap((lid==0?"logall":lid==1?"logmain":"logwork")+tag);
            }
            scene("scoped"+tag,()->app.journal(0,app.workshopId()));
            if(!app.current.findViewWithTag("scope-"+app.workshopId()).isSelected())throw new AssertionError("scope");
            scene("desk"+tag,()->app.desk("",0));get("Новый документ");
            scene("groupnew"+tag,()->app.editGroup(-1));
            if(get("Сохранить").isEnabled())throw new AssertionError("empty group");
            type("Название","Привод");get("Привод");
            click("Запросить картинку");snap("requested"+tag);click("Отменить запрос");get("Запросить картинку");
            File imageFile=new File(app.getCacheDir(),"asset.png");
            try(InputStream is=app.getResources().openRawResource(app.getResources().getIdentifier("cat_art1","drawable",app.getPackageName()));
                OutputStream os=new FileOutputStream(imageFile)){os.write(StockApi.read(is,6000000));}
            IntentFilter filter=new IntentFilter(Intent.ACTION_OPEN_DOCUMENT);
            filter.addCategory(Intent.CATEGORY_OPENABLE);filter.addDataType("image/png");
            ActivityMonitor picker=addMonitor(filter,new ActivityResult(Activity.RESULT_OK,new Intent().setData(Uri.fromFile(imageFile))),true);
            click("Загрузить PNG");get("Заменить PNG");snap("groupimage"+tag);click("Заменить PNG");get("Убрать PNG");
            if(picker.getHits()!=2)throw new AssertionError("PNG intents");
            click("Убрать PNG");get("Загрузить PNG");
            if(tag.isEmpty()){
                click("Загрузить PNG");get("Заменить PNG");
                String category="Привод "+System.currentTimeMillis();type("Название",category);click("Сохранить");
                get("Группы товаров");get(category);
                scene("desk-reload",()->app.desk("",0));get("Новый документ");
                JSONObject info=app.book.getJSONObject("folderInfo").getJSONObject(category);
                if(!info.optString("photo").startsWith("data:image/png;base64,")||info.optBoolean("artRequested"))throw new AssertionError("persist PNG");
            }
            removeMonitor(picker);pass("PNG/undo");return;
        }
        if(group.equals("ui18placement")){
            if(!app.perShelf())throw new AssertionError("Старая версия API");
            click("Добавить товар");click("Создать новый товар");String key="000"+System.currentTimeMillis(),groupName="Детали "+key.substring(11);
            type("Наименование","Вариатор тест");type("Штрихкод",key);type("Артикул","ART-"+key);
            type("Стеллаж","А");type("Ячейка","017");
            View header=get("Группа");
            runOnMainSync(()->{Spinner g=app.current.findViewById(header.getLabelFor());g.setSelection(g.getCount()-1);});
            type("Название группы",groupName);click("Запросить картинку");snap("custom-category");click("Добавить");get("Все товары");
            JSONObject created=null;for(JSONObject it:NativeUI.rows(NativeUI.array(app.db,"items")))if(key.equals(it.optString("barcode")))created=it;
            if(created==null||!groupName.equals(created.optString("category"))||!"Стеллаж А · Ячейка 017".equals(created.optString("shelf")))throw new AssertionError("new group");
            int pid=created.optInt("id");runOnMainSync(()->app.switchLocation(app.workshopId(),pid));get("Указать место хранения");
            click("Редактировать");type("Ячейка","Б-008");click("Сохранить");get("Все товары");
            if(!"Ячейка Б-008".equals(app.part(pid).optString("shelf")))throw new AssertionError("shop shelf");
            runOnMainSync(()->app.card(pid));get("Ячейка Б-008");snap("shelf-workshop");
            runOnMainSync(()->app.switchLocation(1,pid));get("Стеллаж А · Ячейка 017");snap("shelf-main");
            if(app.part(pid).optInt("quantity")!=1)throw new AssertionError("quantity");
            pass("independent shelves and group");return;
        }
        if(group.equals("ui18save")){
            scene("desk",()->app.desk("",0));get("Новый документ");
            scene("address",()->app.address(id));type("Стеллаж","А");type("Полка","3");type("Ячейка","12");click("Сохранить");
            get("Стеллаж А · Полка 3 · Ячейка 12");snap("saved-address");
            scene("desk",()->app.desk("",0));get("Новый документ");
            scene("groupnew",()->app.editGroup(-1));String g="Пластик "+System.currentTimeMillis();type("Название",g);
            click("Запросить картинку");click("Сохранить");sleep(1500);snap("group-result");get("Группы товаров");get(g);if(!app.book.getJSONObject("folderInfo").getJSONObject(g).getBoolean("artRequested"))throw new AssertionError("request");pass("group request saved");
            JSONObject[] t={null};runOnMainSync(()->app.get("stock/tasks",r->t[0]=r));sleep(940);
            for(JSONObject job:NativeUI.rows(NativeUI.array(t[0],"tasks")))if("service".equals(job.optString("source"))&&!job.isNull("employee")){
                scene("price",()->app.pricePicker(job));click("Добавить Замена фильтра 17");click("Сохранить работы");get("Текущий ремонт");sleep(720);snap("price-saved");break;
            }
            return;
        }
        if(group.equals("ui18work")){
            click("Категории");click("Мастерская");sleep(540);snap("shop");click("Склад");sleep(670);snap("floor");
            click("Ремонты");snap("floorjobs");click("Согласования");snap("approvals");click("Выдачи");snap("floorissues");
            click("Журнал мастерской");sleep(520);snap("shoplog");
            scene("shop",app::shopHub);click("Заявки");sleep(470);snap("tasks");click("Создать заявку");sleep(520);snap("create");click("Сторонний");snap("external");
            scene("desk",()->app.desk("",0));get("Новый документ");
            scene("groupnew",()->app.editGroup(-1));click("Запросить картинку");snap("requested");
            scene("address",()->app.address(id));JSONObject labelCopy=new JSONObject(p.toString());labelCopy.put("barcode","0046010214438");scene("print",()->app.sticker(labelCopy));click("Предпросмотр печати");snap("printed");
            JSONObject[] floorData={null};runOnMainSync(()->app.get("stock?location="+app.workshopId(),r->floorData[0]=r));sleep(650);
            for(JSONObject w:NativeUI.rows(NativeUI.array(floorData[0],"items")))if(w.optInt("quantity")>0){scene("loose",()->app.workPart(w));break;}
            JSONObject[] tasks={null};runOnMainSync(()->app.get("stock/tasks",r->tasks[0]=r));sleep(650);
            for(JSONObject t:NativeUI.rows(NativeUI.array(tasks[0],"tasks")))if("service".equals(t.optString("source"))&&!t.isNull("employee")){
                scene("repair-service",()->app.taskDetail(t));scene("price",()->app.pricePicker(t));get("Добавить в заказ");click("Добавить Замена фильтра 17");snap("priceplus");break;
            }
            scene("suppliers",()->app.suppliers(null));scene("ongoing",()->app.taskList(true));
            scene("appearance",app::appearance);click("Сетка");click("Открыть склад");sleep(400);snap("grid");runOnMainSync(()->app.prefs.edit().putBoolean("grid",false).commit());
            return;
        }
        if(group.equals("ui18keyboard")){
            click("Товары");click("Фильтры");click("Сетка");click("Закрыть");sleep(330);
            click("Фильтры");if(!get("Список").isSelected())throw new AssertionError("cancel layout");click("Закрыть");sleep(380);goBack();pass("cancelled grid");
            click("Добавить товар");click("Создать новый товар");get("Наименование");
            runOnMainSync(()->{
                EditText v=app.current.findViewById(find(app.current,"Наименование").getLabelFor());
                v.requestFocus();app.getSystemService(android.view.inputmethod.InputMethodManager.class).showSoftInput(v,0);
            });
            sleep(1050);snap("keyboard");type("Наименование","Амортизатор");
            runOnMainSync(()->{
                EditText v=app.current.findViewById(find(app.current,"Описание").getLabelFor());v.requestFocus();v.setText("Задний");
                v.requestRectangleOnScreen(new Rect(0,0,v.getWidth(),v.getHeight()),true);
            });sleep(620);snap("keyboard-description");runOnMainSync(app::hideKeys);sleep(420);
            runOnMainSync(()->app.home());click("Товары");click("Фильтры");click("Тормоза");click("Показать товары");sleep(490);get("Диск тормозной");snap("filtered");
            if(find(app.current,"Амортизатор задний")!=null)throw new AssertionError("filter");
            return;
        }
        if(group.equals("ui18video")){
            pass("video_ready");sleep(2400);click("Категории");sleep(490);click("Товары");sleep(440);click("Все товары");sleep(780);
            click("Фильтры");sleep(490);click("Сетка");click("Список");click("Показать товары");sleep(500);
            runOnMainSync(()->((EditText)app.current.findViewWithTag("search")).setText(name));sleep(520);
            runOnMainSync(()->app.current.findViewWithTag("part-"+id).performClick());get("Карточка товара");sleep(1450);
            click("Выдать");sleep(700);click("Увеличить");sleep(730);goBack();sleep(500);
            goBack();sleep(430);goBack();sleep(390);goBack();click("Журнал");sleep(480);click("Мастерская");sleep(410);click("Все склады");click("Настройки");sleep(440);
            click("Кто подтверждает расход");click("Согласование с директором");click("Механик в мастерской");goBack();
            click("Внешний вид");click("Тёмная");sleep(400);click("Светлая");click("Сетка");click("Список");goBack();
            click("Главная");sleep(900);
            return;
        }
        if(group.startsWith("ui18camera")){
            ActivityMonitor observer=addMonitor(ScanActivity.class.getName(),null,false);
            click("Сканировать");ScanActivity camera=(ScanActivity)waitForMonitorWithTimeout(observer,8500);
            sleep(1600);if(camera==null||app.checkSelfPermission(android.Manifest.permission.CAMERA)!=0)throw new AssertionError("camera");
            snap("camera"+tag);
            runOnMainSync(()->{
                Bitmap shot=app.barcode("0046010214438");
                camera.review(new com.google.zxing.Result("0046010214438",null,null,com.google.zxing.BarcodeFormat.CODE_128),shot);
            });
            sleep(410);snap("frame"+tag);
            runOnMainSync(()->{
                View code=find(camera.getWindow().getDecorView(),"0046010214438");
                if(!(code instanceof EditText))throw new AssertionError("Нет редактируемого кода");
                ((EditText)code).setText("0046010214439");
                camera.finish();
            });return;
        }
        if(group.equals("ui18desk")){
            scene("desk",()->app.desk("",0));get("Новый документ");
            scene("operations",app::operations);scene("records",()->app.records(false));scene("orders",()->app.records(true));
            scene("reports",app::analysis);
            for(String route:new String[]{"goods","groups","customers","suppliers","places","prefs","log","expenses"})scene("dir-"+route,()->app.directory(route,0));
            scene("groupnew",()->app.editGroup(-1));scene("attributes",()->app.attributes(app.lookup("partIds",id)));
            scene("rate",app::rates);scene("units",app::units);scene("tags",app::tags);
            scene("print",()->app.sticker(p));scene("contact",()->app.contact("Покупатель",-1));
            return;
        }
        if(group.equals("ui18more")){
            scene("shop",app::shopHub);click("Заявки");sleep(300);snap("tasks");
            scene("ongoing",()->app.taskList(true));scene("create",app::newTask);scene("work",app::workshop);
            JSONObject[] res={null};runOnMainSync(()->app.get("stock/tasks",r->res[0]=r));sleep(860);
            boolean a=false,b=false;for(JSONObject t:NativeUI.rows(NativeUI.array(res[0],"tasks"))){
                if(!a&&t.isNull("employee")){scene("ticket",()->app.taskDetail(t));a=true;}
                if(!b&&!t.isNull("employee")){scene("repair",()->app.taskDetail(t));scene("price",()->app.pricePicker(t));b=true;}
            }
            res[0]=null;runOnMainSync(()->app.get("stock/workshop",r->res[0]=r));sleep(850);
            for(JSONObject line:NativeUI.rows(NativeUI.array(res[0],"lines"))){scene("usage",()->app.usage(line,res[0].optString("mode")));break;}
            scene("profile",app::profile);scene("policy",app::policy);scene("layout",app::configureBlocks);scene("appearance",app::appearance);
            click("Тёмная");sleep(250);snap("night");click("Светлая");
            scene("warehouse",()->app.locations(0));scene("wh-edit",()->app.editLocation(app.db.optJSONArray("locations").optJSONObject(0),0));scene("wh-new",()->app.editLocation(null,0));
            scene("supplier",()->app.supplier(null,null));scene("suppliers",()->app.suppliers(null));scene("account",app::changePassword);
            scene("basket",app::basket);scene("archive",()->app.archive(p));scene("bin",()->app.move(p,"transfer"));
            scene("intake",()->app.move(p,"receive"));scene("edit",()->app.product(p,""));scene("unknown",()->app.find("qa-missing-000",""));
            scene("history",()->app.journal(id));return;
        }
        snap("home"+tag);click("Категории");snap("more"+tag);click("Товары");snap("group"+tag);click("Все товары");snap("catalog"+tag);
        click("Фильтры");snap("filter"+tag);click("Показать товары");runOnMainSync(()->((EditText)app.current.findViewWithTag("search")).setText(name));sleep(300);runOnMainSync(()->app.current.findViewWithTag("part-"+id).performClick());get("Карточка товара");sleep(660);snap("card"+tag);
        if(p.optBoolean("has_photo"))runOnMainSync(()->{
            ImageView photo=(ImageView)find(app.current,"Фото товара");
            if(photo==null||photo.getImageAlpha()!=255||photo.getAlpha()<.99f||photo.getDrawable()==null||photo.getPaddingTop()!=0)
                throw new AssertionError("card photo alpha");
        });
        goBack();get("Фильтры");pass("reverse");
        scene("move"+tag,()->app.handoff(p));scene("pick"+tag,()->app.catalog("issue"));scene("add"+tag,()->app.catalog("receive"));click("Создать новый товар");snap("new"+tag);
        runOnMainSync(()->app.home());click("Журнал");sleep(480);snap("log"+tag);
        if(app.db.getJSONArray("history").length()>0)scene("movement"+tag,()->app.movement(app.db.optJSONArray("history").optJSONObject(0)));
        scene("settings"+tag,()->app.navigate(3));
        if(!tag.isEmpty())return;
        runOnMainSync(()->app.home());click(app.name(app.location));snap("locations");click("Закрыть");
        runOnMainSync(()->app.navigate(1));SystemClock.sleep(67);runOnMainSync(()->app.navigate(3));SystemClock.sleep(55);runOnMainSync(()->app.navigate(0));
        sleep(450);if(app.tabs.pos!=0||app.tab!=0)throw new AssertionError("rail");pass("rapid tabs");
        runOnMainSync(()->{app.catalog("");((EditText)app.current.findViewWithTag("search")).setText(name);});sleep(410);runOnMainSync(()->app.current.findViewWithTag("part-"+id).performClick());
        SystemClock.sleep(94);goBack();get("Фильтры");sleep(460);if(app.shell.getChildCount()!=1)throw new AssertionError("layers");pass("interrupt");
    }
    void ui17()throws Exception{
        get("Мастерская");snap("home17");click("Мастерская");get("Текущие ремонты");snap("hub17");
        click("Заявки");get("Ожидают механика");snap("tasks17");
        if(group.equals("ui17mechanic")){
            click("Android Test 17");get("Взять в работу");snap("take17");click("Взять в работу");get("Текущие ремонты");get("Android Test 17");snap("claimed17");return;
        }
        goBack();click("Создать заявку");click("Сторонний");type("Имя","Локальный тест");type("Название техники","Android Test 17");snap("external17");
        click("Создать заявку");get("Ожидают механика");get("Android Test 17");click("Android Test 17");click("Добавить из прайса");get("Замена фильтра 17");snap("price17");
        click("Замена фильтра 17");click("Добавить в заказ");get("Осталось оплатить · 500 ₽");snap("billed17");
        goBack();click("Товары");click("Фильтры");snap("filter17");click("Все");click("Показать товары");goBack();
        click("Мой профиль");click("Настройка главной");if(((Switch)get("Последние операции")).isChecked())click("Последние операции");if(!((Switch)get("Заявки на ремонт")).isChecked())click("Заявки на ремонт");click("Сохранить");get("Заявки на ремонт");snap("blocks17");
        click("Мой профиль");click("Склады");click("Добавить склад");type("Название","Ангар "+System.currentTimeMillis());click("Гараж");snap("avatar17");click("Создать склад");get("Добавить склад");
    }
    void size()throws Exception{
        snap("home");click("Товары");snap("catalog");goBack();click("Добавить товар");snap("new");goBack();
        click("Проверить как механик");get("Мои выдачи");snap("mechanic");
    }
    void dirs()throws Exception{
        click("Все разделы");get("Новый документ");
        for(String t:new String[]{"Документы","Заказы и черновики","Затраты","Товары и цены","Группы товаров","Покупатели","Поставщики","Склады","Настройки","Журнал изменений"}){
            click(t);pass(t);snap("dir"+t.length());goBack();
        }
        click("Отчёты и касса");snap("reports");
        for(String t:new String[]{"Остатки","Ниже минимума","Продажи","Прибыль и убытки","Касса","Задолженность","Возвраты","По дням","По месяцам","По товарам","По покупателям","По поставщикам","Движение товаров"}){
            click(t);pass(t);goBack();
        }
    }
    void selectOne(String name){
        View label=get(name);
        runOnMainSync(()->{
            Spinner sp=app.current.findViewById(label.getLabelFor());
            if(sp.getCount()>1)sp.setSelection(1);
        });sleep(120);
    }
    void workshop()throws Exception{
        String name="Кольца "+System.currentTimeMillis();click("Добавить товар");type("Наименование",name);type("Артикул","00"+System.currentTimeMillis());type("Количество, шт.","10");click("Добавить");
        get(name);goBack();click("Проверить как механик");get("Склад");snap("scanfirst");click("Склад");click(name);
        click("Взять в мастерскую");get("Назначение");type("Количество, шт.","10");selectOne("Назначение");snap("handoff");
        click("Взять в мастерскую");yes();get(name);click(name);type("Количество, шт.","8");snap("usage");
        click("Установлено на скутер");yes();get(name);click(name);get("В мастерской · 2 шт.");snap("two");
        goBack();goBack();click("Вернуться к директору");click("Мастерская");click("Кто подтверждает расход");snap("modes");
        get("Директор и администратор");pass("10-8=2");
    }
    void round()throws Exception{
        String key=app.db.optJSONArray("items").optJSONObject(0).optString("name"),other=app.db.optJSONArray("items").optJSONObject(1).optString("name");
        for(String k:new String[]{"inc","vendor","sale","back","move","count","kit","order","quote"}){
            if(k.equals("vendor"))click("Вернуть поставщику");
            else if(k.equals("back"))click("Оформить возврат");
            else {
                if(!k.equals("inc")){goBack();sleep(500);}
                click("Все разделы");click("Новый документ");click(Documents.label(k));
                if(Documents.commercial(k))selectOne(Documents.vendor(k)?"Поставщик":"Покупатель");
            }
            if(k.equals("kit")){click("Выбрать комплект");click(other);click("Добавить компонент");}
            else click("Добавить позицию");
            click(key);
            if(k.equals("inc")||k.equals("sale"))type("Цена","50");
            if(k.equals("count"))type("Фактически, шт.","5");
            click("Проверить документ");click(Documents.order(k)?"Сохранить заказ":"Провести");
            get("Отменить документ");snap("posted"+k);
        }
    }
    void documents()throws Exception{
        click("Все разделы");get("Новый документ");snap("sections");click("Новый документ");snap("operations");
        for(String t:Documents.NAMES){click(t);pass(t);goBack();}
        String key=app.db.optJSONArray("items").optJSONObject(0).optString("name");
        click("Списание");click("Добавить позицию");click(key);type("Причина списания","QA5");snap("loss");
        click("Проверить документ");get("Провести");snap("review");click("Провести");get("Отменить документ");snap("doc");
        click("Отменить документ");type("Причина","Тест");click("Подтвердить отмену");get("Причина отмены · Тест");pass("cancel");
    }
    void extended()throws Exception{
        click("Меню");snap("menu");sendKeyDownUpSync(4);sleep(420);
        click("Товары");get("Фильтры");
        String key=app.db.optJSONArray("items").optJSONObject(5).optString("name");
        runOnMainSync(()->app.scroll.scrollTo(0,app.dp(400)));sleep(200);
        int y=app.scroll.getScrollY();snap("scrolled");click(key);get("История товара");snap("opened");goBack();snap("closed");
        if(Math.abs(y-app.scroll.getScrollY())>6)throw new AssertionError("scroll");
        click(key);goBack();get("Фильтры");pass("reverse");
    }
    public void onStart(){
        try{startTest();result.putString("stream","PASS "+group);finish(Activity.RESULT_OK,result);}
        catch(Throwable x){result.putString("stream","FAIL "+android.util.Log.getStackTraceString(x));finish(Activity.RESULT_CANCELED,result);}
    }
}
