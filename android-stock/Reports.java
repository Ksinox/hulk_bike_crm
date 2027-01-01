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
import static ru.hulkbike.warehouse.Documents.*;
abstract class Reports extends Directories {
    static long basis(JSONObject l){return l.optLong("basis",cents(l.optDouble("buy",0)*l.optInt("q")));}
    static long basisDoc(JSONObject d){long amount=0;for(JSONObject l:rows(array(d,"lines")))if(!l.optBoolean("output"))amount+=basis(l);return amount;}
    void analysis(){
        screen("Отчёты и касса");note(place(wh));
        EditText first=field("С даты",LocalDate.now().withDayOfMonth(1).toString()),last=field("По дату",today());
        CheckBox all=check("Все склады",false);
        for(String name:new String[]{"Остатки","Ниже минимума","Продажи","Прибыль и убытки","Касса","Задолженность","Возвраты","По дням","По месяцам","По товарам","По покупателям","По поставщикам","Движение товаров"}){
            link(name,"","reports",()->attempt(()->{
                String a=value(first),b=value(last);date(a);date(b);require(a.compareTo(b)<=0,"Проверьте даты");
                breakdown(name,a,b,all.isChecked());
            }));
        }
    }
    boolean within(String date,String a,String b){return date.compareTo(a)>=0&&date.compareTo(b)<=0;}
    void breakdown(String mode,String a,String b,boolean all){
        screen(mode);note((all?"Все склады":place(wh))+" · "+a+" — "+b);
        long revenue=0,costs=0,outlay=0,cash=0,due=0;
        ArrayList<JSONObject> selected=new ArrayList<>();Map<String,Long> groups=new TreeMap<>();
        if(has(mode,"Остатки","Ниже минимума")){
            long count=0,total=0;
            for(JSONObject p:rows(items())){
                if(p.optBoolean("hidden"))continue;
                int i=p.optInt("id");long n=0,value=0;
                for(int w=0;w<array(book,"places").length();w++)if(all||wh==w){n+=stock(p,w);value+=cost(book,i,w);}
                if(mode.startsWith("Ниже")&&n>=p.optDouble("min",0))continue;
                total+=value;count+=n;link(s(p,"name"),n+" "+s(p,"unit")+" · "+money(value/100.0),"catalog",()->attributes(i));
            }
            heading("Всего · "+count+" ед.");note("Себестоимость · "+money(total/100.0));return;
        }
        for(JSONObject e:rows(array(book,"expenses")))if((all||wh==e.optInt("wh"))&&within(s(e,"date"),a,b))outlay+=cents(e.optDouble("amount"));
        for(JSONObject d:rows(docs())){
            String k=s(d,"k"),date=s(d,"date");if(order(k)||!s(d,"cancel").isEmpty()||!all&&wh!=d.optInt("wh"))continue;
            boolean sale=has(k,"sale","back"),pay=commercial(k),sup=has(k,"inc","vendor");
            long sign=has(k,"back","vendor")?-1:1,amount=sign*cents(d.optDouble("total",0)),paid=cents(d.optDouble("paid",0));
            if(mode.equals("Касса")){
                if(!pay)continue;long sum=0;
                for(JSONObject x:rows(array(d,"payments"))){
                    long v=cents(x.optDouble("v"));paid-=v;if(within(s(x,"date"),a,b))sum+=v;
                }
                if(within(date,a,b))sum+=paid;cash+=(sup?-1:1)*sign*sum;if(sum>0)selected.add(d);continue;
            }
            if(!within(date,a,b))continue;
            if(sale){revenue+=amount;costs+=sign*basisDoc(d);}
            if(mode.equals("Задолженность")){
                long open=Math.abs(amount)-paid;if(!pay||open<=0)continue;due+=open;
                String key=party(d)+" · "+Documents.label(k);groups.put(key,groups.getOrDefault(key,0L)+open);selected.add(d);continue;
            }
            if(mode.equals("Возвраты")&&!has(k,"vendor","back"))continue;
            if(mode.equals("По поставщикам")?!sup:!has(mode,"Возвраты","Движение товаров")&&!sale)continue;
            selected.add(d);
            String key=mode.equals("По дням")?date:mode.equals("По месяцам")?date.substring(0,7):has(mode,"По покупателям","По поставщикам")?party(d):"";
            if(!key.isEmpty())groups.put(key,groups.getOrDefault(key,0L)+amount);
            if(mode.equals("По товарам"))for(JSONObject l:rows(array(d,"lines"))){
                String t=s(item(l.optInt("p")),"name")+" · "+s(item(l.optInt("p")),"sku");
                groups.put(t,groups.getOrDefault(t,0L)+sign*cents(l.optInt("q")*l.optDouble("price",0)*(1-d.optDouble("discount",0)/100)));
            }
        }
        if(mode.equals("Прибыль и убытки")){
            heading("Прибыль · "+money((revenue-costs-outlay)/100.0));note("Выручка · "+money(revenue/100.0)+"\nСебестоимость · "+money(costs/100.0)+"\nЗатраты · "+money(outlay/100.0));
        }else if(mode.equals("Продажи"))heading("С учётом возвратов · "+money(revenue/100.0));
        else if(mode.equals("Задолженность"))heading("Без оплаты · "+money(due/100.0));
        else if(mode.equals("Касса")){heading("Сальдо за период · "+money((cash-outlay)/100.0));note("Затраты · "+money(outlay/100.0));}
        for(String g:groups.keySet())link(g,money(groups.get(g)/100.0),null,null);
        heading("Документы · "+selected.size());
        for(JSONObject d:selected)link(numberTitle(d),subtitle(d),"docs",()->detail(d));
    }
}
