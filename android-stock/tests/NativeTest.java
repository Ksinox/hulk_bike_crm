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
            runOnMainSync(()->v[0]=find(app.filterDialog!=null?app.filterDialog.getWindow().getDecorView():app.current,t));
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
            if(group.startsWith("ui17")){try(FileInputStream source=app.openFileInput("test.name")){byte[] bytes=new byte[256];int n=source.read(bytes);click(new String(bytes,0,n,"UTF-8").trim());}}
            else click("Директор");
            try(FileInputStream in=app.openFileInput("test.pw")){
                type("Пароль Preview",new String(StockApi.read(in,200)).trim());
            }
            click("Войти");
        }
        get(group.equals("ui17mechanic")?"Мастерская":"Добавить товар");pass("login");
        if(group.startsWith("ui17"))ui17();
        if(group.equals("desk"))documents();
        if(group.equals("round"))round();
        if(group.equals("workshop"))workshop();
        if(group.equals("dirs"))dirs();
        if(group.equals("size"))size();
        if(group.equals("extended"))extended();
    }
    void ui17()throws Exception{
        get("Мастерская");snap("home17");click("Мастерская");get("Текущие ремонты");snap("hub17");
        click("Заявки");get("Поиск по технике или номеру");snap("tasks17");
        if(group.equals("ui17mechanic")){
            click("Android Test 17");get("Взять в работу");snap("take17");click("Взять в работу");get("Текущие ремонты");get("Android Test 17");snap("claimed17");return;
        }
        goBack();click("Создать заявку");type("Имя","Локальный тест");type("Название техники","Android Test 17");snap("external17");
        click("Создать заявку");get("Поиск по технике или номеру");get("Android Test 17");click("Android Test 17");click("Добавить из прайса");get("Замена фильтра 17");snap("price17");
        click("Замена фильтра 17");click("Добавить в заказ");get("Осталось оплатить · 500 ₽");snap("billed17");
        goBack();click("Товары");click("Фильтры");snap("filter17");click("Все");click("Показать товары");goBack();
        click("Мой профиль");click("Настройка главной");if(((CheckBox)get("Последние операции")).isChecked())click("Последние операции");if(!((CheckBox)get("Заявки на ремонт")).isChecked())click("Заявки на ремонт");click("Сохранить");get("Заявки на ремонт");snap("blocks17");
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
