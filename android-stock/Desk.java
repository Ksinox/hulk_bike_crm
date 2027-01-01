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

abstract class Desk extends Launcher {
    JSONObject book,snapshot;
    int wh;
    String money(double v){return String.format(Locale.forLanguageTag("ru"),"%,.2f ₽",v);}
    JSONObject pref(){return book.optJSONObject("settings");}
    JSONArray docs(){return array(book,"docs");}
    JSONArray parties(){return array(book,"parties");}
    JSONArray items(){return array(book,"items");}
    JSONObject item(int i){return items().optJSONObject(i);}
    String place(int i){return array(book,"places").optString(i);}
    int lookup(String list,int id){
        JSONArray a=array(snapshot,list);for(int i=0;i<a.length();i++)if(a.optInt(i)==id)return i;return -1;
    }
    void attempt(Runnable f){
        try{f.run();}catch(IllegalArgumentException ex){error(ex.getMessage());}
    }
    abstract void directory(String route,int id);
    abstract void output(JSONObject d);
    abstract void analysis();
    void desk(String route,int id){
        if(!admin())return;
        screen("Все разделы");note("Читаем документы…");
        fetch("stock/desk",null,r->{
            snapshot=r;book=r.optJSONObject("data");groupInfo=book.optJSONObject("folderInfo");wh=lookup("ids",location);
            if(wh<0){error("Выберите склад заново");return;}
            set(book,"wh",wh);replace();
            switch(route){
                case "address":directory("address",id);break;
                case "groups":directory("groups",0);break;
                case "item":directory("item",lookup("partIds",id));break;
                case "loss":JSONObject d=fresh("loss");addLine(d,lookup("partIds",id));editor(d);break;
                case "doc":detail(by(docs(),"id",id));break;
                case "reports":analysis();break;
                case "places":directory("places",0);break;
                default:sections();
            }
        },false,e->retry(e.getMessage(),()->{replace();desk(route,id);}));
    }
    void save(JSONObject data,String what,String route,int id){
        JSONObject input=obj("identifiers",2,"data",data,"token",token(),"version",s(snapshot,"version"));
        Consumer<JSONObject> ok=r->{toast(what);clearStack();screen("Обновляем склад…");load(location,()->{home();desk(route,id);});};
        postBook(input,ok);
    }
    void postBook(JSONObject input,Consumer<JSONObject> ok){
        fetch("stock/desk",input,ok,false,e->{
            error(e.getMessage());
            if(e.status==0)confirm("Связь прервалась","Повторить отправку с тем же номером операции?","Повторить",()->postBook(input,ok));
            if(e.status==409)action("Заново загрузить документы",()->confirm("Перечитать данные?","Несохранённые изменения будут потеряны.","Обновить",()->{home();desk("",0);}));
        });
    }
    void sections(){
        screen("Все разделы");note(place(wh)+" · "+role());
        primary("Новый документ",this::operations);
        link("Документы","Проведённые и отменённые","docs",()->records(false));
        link("Заказы и черновики","Поставщики и покупатели","basket",()->records(true));
        link("Отчёты и касса","Продажи, прибыль и задолженность","reports",this::analysis);
        link("Затраты","Расходы склада","new:move",()->directory("expenses",0));
        heading("Справочники");
        for(String[] pair:new String[][]{{"goods","Товары и цены","catalog"},{"groups","Группы товаров","desk"},{"customers","Покупатели","user"},{"suppliers","Поставщики","user"},{"places","Склады","desk"},{"prefs","Настройки","drawer"},{"log","Журнал изменений","docs"}})
            link(pair[1],"",pair[2],()->directory(pair[0],0));
        action("Обновить",()->{replace();desk("",0);});
    }
    void operations(){
        screen("Новый документ");note(place(wh));int i=0;
        for(String k:KEYS)link(Documents.label(k),"",new String[]{"new:inc","new:sale","new:move","ok","new:sale","desk","basket","basket","return","return"}[i++],()->{
            if(has(k,"back","vendor"))sources(k);else editor(fresh(k));
        });
    }
    String party(JSONObject d){return s(parties().optJSONObject(d.optInt("party",-1)),"name");}
    String numberTitle(JSONObject d){return Documents.label(s(d,"k"))+(d.has("id")?" №"+s(d,"id"):" · черновик");}
    String subtitle(JSONObject d){return s(d,"date")+" · "+place(d.optInt("wh"))+" "+party(d)+
            (commercial(s(d,"k"))?" · "+money(d.optDouble("total",0)):"")+(s(d,"cancel").isEmpty()?d.has("fulfilled")?" · исполнен":"":" · отменён");}
    void records(boolean orders){
        screen(orders?"Заказы и черновики":"Документы");
        action("Новый документ",this::operations);
        EditText q=field("Номер, товар или контрагент","");CheckBox all=check("Все склады",false);
        LinearLayout l=column();add(l);
        Runnable run=()->{
            l.removeAllViews();
            for(String key:orders?new String[]{"drafts","docs"}:new String[]{"docs"}){
                boolean draft=key.equals("drafts");
                for(JSONObject d:rows(array(book,key))){
                    if(!draft&&order(s(d,"k"))!=orders||!all.isChecked()&&d.optInt("wh")!=wh&&!("move".equals(s(d,"k"))&&d.optInt("to")==wh))continue;
                    String text=numberTitle(d)+subtitle(d)+s(d,"ref")+s(d,"note");
                    for(JSONObject x:rows(array(d,"lines")))text+=s(item(x.optInt("p")),"name");
                    if(normal(text).contains(normal(value(q))))add(l,row(numberTitle(d),subtitle(d),"docs",()->{
                        if(draft)editor(copy(d));else detail(d);
                    }),6);
                }
            }
            if(l.getChildCount()==0)add(l,label("Нет документов",16,DIM),5);
        };
        all.setOnCheckedChangeListener((v,x)->run.run());watch(q,run);run.run();
    }
    JSONObject fresh(String k){return obj("k",k,"date",today(),"wh",wh,"party",-1,"who",2,"discount",0,"paid",0,"lines",new JSONArray());}
    void sources(String k){
        screen("Исходный документ");
        for(JSONObject src:rows(docs()))if(s(src,"k").equals(k.equals("back")?"sale":"inc")&&s(src,"cancel").isEmpty())
            link(numberTitle(src),subtitle(src),"docs",()->refund(src));
        if(body.getChildCount()==0)note("Подходящих документов пока нет");
    }
    void refund(JSONObject src){
        JSONObject d=fresh(s(src,"k").equals("inc")?"vendor":"back");
        set(d,"origin",src.optInt("id"));set(d,"party",src.optInt("party"));set(d,"discount",src.optDouble("discount",0));editor(d);
    }
    int assigned(int w,int party){
        JSONObject x=parties().optJSONObject(party);
        Object stores=book.opt("storeTariffs");
        int idx=stores instanceof JSONArray?((JSONArray)stores).optInt(w):stores instanceof JSONObject?((JSONObject)stores).optInt(""+w):0;
        if(x!=null)idx=x.optInt("tariff",idx);
        return idx>0&&idx<=array(book,"rates").length()?idx:0;
    }
    double retail(JSONObject p,JSONObject d){
        int i=p.optInt("id"),w=d.optInt("wh"),rate=d.optInt("tariff");
        if(rate>0){
            JSONObject r=array(book,"rates").optJSONObject(rate-1);if(r==null)return 0;
            Object values=r.opt("values");
            return values instanceof JSONArray?((JSONArray)values).optDouble(i,0):values instanceof JSONObject?((JSONObject)values).optDouble(""+i,0):0;
        }
        if("factor".equals(s(pref(),"saleRule"))){
            int quantity=stock(p,w);
            double basis=quantity>0?cost(book,i,w)/(100.0*quantity):p.optDouble("buy",0);
            return cents(basis*pref().optDouble("saleFactor",1))/100.0;
        }
        if("recent".equals(s(pref(),"saleRule"))){
            JSONObject latest=null;
            for(JSONObject old:rows(docs())){
                if(!"sale".equals(s(old,"k"))||old.optInt("wh")!=w||old.optInt("tariff")!=0||!s(old,"cancel").isEmpty()||
                   s(old,"date").compareTo(s(d,"date"))>0||old.optInt("id")<pref().optInt("saleSince"))continue;
                if(latest!=null&&(s(old,"date").compareTo(s(latest,"date"))<0||s(old,"date").equals(s(latest,"date"))&&old.optInt("id")<latest.optInt("id")))continue;
                if(by(array(old,"lines"),"p",i)!=null)latest=old;
            }
            if(latest!=null)return by(array(latest,"lines"),"p",i).optDouble("price",0);
        }
        return p.optDouble("sell",0);
    }
    void payChange(JSONObject doc,int index){
        JSONObject payment=array(doc,"payments").optJSONObject(index);
        screen("Изменить платёж");
        EditText amount=field("Сумма",s(payment,"v"),8194),date=field("Дата",s(payment,"date")),method=field("Способ оплаты",s(payment,"method")),memo=field("Комментарий",s(payment,"comment"));
        Consumer<Boolean> apply=delete->attempt(()->{
            JSONObject data=copy(book),target=by(array(data,"docs"),"id",doc.optInt("id"));
            unlocked(book,s(payment,"date"));double v=delete?0:number(value(amount));
            double total=cents(doc.optDouble("paid")-payment.optDouble("v")+v)/100.0;
            require(total>=0&&total<=doc.optDouble("total"),"Проверьте сумму");
            JSONArray list=array(target,"payments");
            if(delete)list.remove(index);else{
                unlocked(book,value(date));
                require(value(date).compareTo(s(doc,"date"))>=0,"Платёж раньше даты документа");
                require(v>0&&v==cents(v)/100.0,"Проверьте сумму");
                put(list,index,obj("date",value(date),"method",value(method),"comment",value(memo),"v",v));
            }
            set(target,"paid",total);save(data,"Платежи обновлены","doc",doc.optInt("id"));
        });
        primary("Сохранить",()->apply.accept(false));
        action("Удалить платёж",()->confirm("Удалить платёж?",money(payment.optDouble("v")),"Удалить",()->apply.accept(true)));
    }
    void addLine(JSONObject d,int i){
        if(i<0||item(i)==null)return;
        JSONArray lines=array(d,"lines");String k=s(d,"k");JSONObject p=item(i);
        JSONObject old=by(lines,"p",i);
        if(old!=null){if(!has(k,"count","kit"))set(old,"q",old.optInt("q")+1);return;}
        int n=stock(p,d.optInt("wh"));double price=has(k,"sale","quote")?retail(p,d):p.optDouble(vendor(k)?"buy":"sell",0);
        JSONObject l=obj("p",i,"q",k.equals("count")?n:1,"before",n,"buy",p.optDouble("buy",0),"price",price);
        if(d.has("origin")){
            JSONObject src=by(docs(),"id",d.optInt("origin"));JSONObject line=by(array(src,"lines"),"p",i);
            if(line==null||remaining(book,src,i)<1){error("В исходном документе нет доступного количества");return;}
            set(l,"sourceDoc",src.optInt("id"));set(l,"price",line.optDouble("price",0));
        }
        if(k.equals("kit")&&lines.length()==0)set(l,"output",true);
        lines.put(l);
    }
    void pick(JSONObject d){
        screen("Выбор товара");EditText q=field("Поиск по названию или коду","");
        action("Сканировать",()->scan(x->{
            for(JSONObject p:rows(items()))if(!p.optBoolean("hidden")&&(normal(x).equals(normal(s(p,"sku")))||normal(x).equals(normal(s(p,"code"))))){
                addLine(d,p.optInt("id"));back();replace();editor(d);return;
            }
            error("Код не найден");
        }));
        LinearLayout l=column();add(l);JSONObject src=by(docs(),"id",d.optInt("origin"));
        Runnable draw=()->{
            l.removeAllViews();
            for(JSONObject p:rows(items())){
                int i=p.optInt("id");if(p.optBoolean("hidden")||!normal(s(p,"name")+s(p,"sku")+s(p,"code")).contains(normal(value(q))))continue;
                int available=src==null?stock(p,d.optInt("wh")):remaining(book,src,i);
                if(src!=null&&available<1)continue;
                add(l,row(s(p,"name"),s(p,"sku")+" · "+available+" шт.","catalog",()->{addLine(d,i);back();replace();editor(d);}),6);
            }
            if(l.getChildCount()==0)add(l,label("Нет доступных позиций",16,DIM),4);
        };watch(q,draw);draw.run();
    }
    void editor(JSONObject d){
        String k=s(d,"k");boolean cash=commercial(k),kit=k.equals("kit"),count=k.equals("count");
        screen(Documents.label(k));note(place(d.optInt("wh"))+(d.has("origin")?" · по документу №"+d.optInt("origin"):""));
        ArrayList<Runnable> reads=new ArrayList<>();
        if(k.equals("move")){
            List<String> names=new ArrayList<>();List<Integer> ids=new ArrayList<>();
            for(int i=0;i<array(book,"places").length();i++)if(i!=d.optInt("wh")){names.add(place(i));ids.add(i);}
            if(ids.isEmpty()){note("Нужен второй склад");return;}
            Spinner target=select("Куда",names,ids.indexOf(d.optInt("to",-1)));
            reads.add(()->set(d,"to",ids.get(target.getSelectedItemPosition())));
        }
        if(cash&&!d.has("origin")){
            String type=vendor(k)?"Поставщик":"Покупатель";List<Integer> ids=new ArrayList<>();List<String> names=new ArrayList<>();
            ids.add(-1);names.add("Выберите из списка");
            for(int i=0;i<parties().length();i++){
                JSONObject p=parties().optJSONObject(i);if(!type.equals(s(p,"kind"))||p.optBoolean("hidden"))continue;
                ids.add(i);names.add(s(p,"name"));
            }
            Spinner party=select(type,names,ids.indexOf(d.optInt("party",-1)));
            if(has(k,"sale","quote")){
                if(!d.has("tariff"))set(d,"tariff",assigned(d.optInt("wh"),d.optInt("party")));
                List<String> rates=new ArrayList<>();rates.add("Розница");for(JSONObject rate:rows(array(book,"rates")))rates.add(s(rate,"name"));
                Spinner rate=select("Прайс-лист",rates,d.optInt("tariff"));
                party.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                    public void onNothingSelected(AdapterView<?> v){}
                    public void onItemSelected(AdapterView<?> v,View child,int i,long id){
                        if(ids.get(i)!=d.optInt("party")){
                            rate.setSelection(assigned(d.optInt("wh"),ids.get(i)));
                            JSONObject u=parties().optJSONObject(ids.get(i));View l=current.findViewWithTag("discount");
                            if(l instanceof EditText)((EditText)l).setText(""+(u==null?0:u.optDouble("discount",0)));
                        }
                    }
                });
                reads.add(()->{
                    int next=rate.getSelectedItemPosition();
                    if(next!=d.optInt("tariff")&&array(d,"lines").length()>0){
                        set(d,"tariff",next);set(d,"party",ids.get(party.getSelectedItemPosition()));
                        View l=current.findViewWithTag("discount");if(l instanceof EditText)set(d,"discount",number(value((EditText)l)));
                        for(JSONObject line:rows(array(d,"lines")))set(line,"price",retail(item(line.optInt("p")),d));
                        replace();editor(d);throw new IllegalArgumentException("Проверьте цены по новому прайс-листу");
                    }
                    set(d,"tariff",next);set(d,"tariffTitle",rates.get(next));
                });
            }
            reads.add(()->set(d,"party",ids.get(party.getSelectedItemPosition())));
            if(ids.size()<2)action("Справочник",()->directory(vendor(k)?"suppliers":"customers",0));
        }else if(cash)note(party(d));
        EditText date=field("Дата",s(d,"date")),ref=field("Внешний номер",s(d,"ref"));
        reads.add(()->{set(d,"date",value(date));set(d,"ref",value(ref));});
        heading("Позиции");JSONArray lines=array(d,"lines");
        for(JSONObject l:rows(lines)){
            int i=l.optInt("p");JSONObject p=item(i);
            note((l.optBoolean("output")?"Выпуск · ":"")+s(p,"name")+" · остаток "+stock(p,d.optInt("wh")));
            EditText q=field(count?"Фактически, шт.":"Количество, шт.",s(l,"q"),2);
            reads.add(()->{require(integer(q)>=(count?0:1),"Проверьте количество");set(l,"q",integer(q));});
            if(cash){
                EditText price=field("Цена",s(l,"price"),8194);reads.add(()->set(l,"price",number(value(price))));
            }
            action("Убрать позицию",()->attempt(()->{
                reads.forEach(Runnable::run);if(l.optBoolean("output"))set(d,"lines",new JSONArray());else remove(d,"lines","p",i);replace();editor(d);
            }));
        }
        action(kit?(lines.length()==0?"Выбрать комплект":"Добавить компонент"):"Добавить позицию",()->attempt(()->{reads.forEach(Runnable::run);pick(d);}));
        if(count)action("Заполнить по остаткам",()->attempt(()->{reads.forEach(Runnable::run);for(JSONObject p:rows(items()))if(!p.optBoolean("hidden"))addLine(d,p.optInt("id"));replace();editor(d);}));
        if(cash){
            EditText discount=field("Скидка, %",s(d,"discount"),8194),paid=field("Оплачено",s(d,"paid"),8194);
            discount.setTag("discount");CheckBox full=check("Оплатить полностью",d.optBoolean("fullPayment",pref().optBoolean("defaultPaid")&&has(k,"inc","sale")));
            reads.add(()->{
                set(d,"discount",number(value(discount)));require(d.optDouble("discount")<=100,"Проверьте скидку");
                set(d,"total",total(d));set(d,"fullPayment",full.isChecked());set(d,"paid",full.isChecked()?total(d):number(value(paid)));
            });
        }
        EditText note=field(k.equals("loss")?"Причина списания":"Комментарий",s(d,"note"),131073);
        reads.add(()->set(d,"note",value(note)));
        primary("Проверить документ",()->attempt(()->{
            reads.forEach(Runnable::run);require(!cash||d.optInt("party")>=0,"Выберите контрагента");
            require(!cash||d.optDouble("paid")<=total(d),"Оплата превышает итог");
            require(!k.equals("loss")||!value(note).isEmpty(),"Укажите причину списания");
            review(d);
        }));
        action("Сохранить черновик",()->attempt(()->{
            reads.forEach(Runnable::run);JSONObject data=copy(book);
            if(!d.has("temp"))set(d,"temp",System.currentTimeMillis());
            remove(data,"drafts","temp",s(d,"temp"));prepend(data,"drafts",d);save(data,"Черновик сохранён","",0);
        }));
        if(d.has("temp"))action("Удалить черновик",()->confirm("Удалить черновик?",Documents.label(k),"Удалить",()->{
            JSONObject data=copy(book);remove(data,"drafts","temp",s(d,"temp"));save(data,"Черновик удалён","",0);
        }));
    }
    void summary(JSONObject d){
        note(subtitle(d));if("move".equals(s(d,"k")))heading(place(d.optInt("wh"))+" → "+place(d.optInt("to")));
        if(!s(d,"ref").isEmpty())note("Внешний номер · "+s(d,"ref"));
        for(JSONObject x:rows(array(d,"lines"))){
            JSONObject p=item(x.optInt("p"));String text=(x.optBoolean("output")?"Выпуск · ":"")+s(x,"q")+" "+s(p,"unit");
            if(commercial(s(d,"k")))text+=" × "+money(x.optDouble("price",0));
            if("count".equals(s(d,"k")))text+=" · было "+s(x,"before");
            link(s(p,"name"),text,"catalog",null);
        }
        if(commercial(s(d,"k"))){
            heading("Итого · "+money(d.optDouble("total",0)));note("Скидка "+s(d,"discount")+"% · оплачено "+money(d.optDouble("paid",0)));
        }
        if(!s(d,"note").isEmpty())note(s(d,"note"));
    }
    void review(JSONObject draft){
        JSONObject data=copy(book),d=copy(draft);String k=s(d,"k");int id=book.optInt("next");
        set(d,"id",id);set(d,"time",clock());set(d,"who",2);d.remove("fullPayment");
        change(data,d,false);set(data,"next",id+1);
        if(k.equals("kit")){
            JSONArray parts=new JSONArray();JSONObject first=array(d,"lines").optJSONObject(0);
            for(JSONObject x:rows(array(d,"lines")))if(!x.optBoolean("output"))parts.put(obj("p",x.optInt("p"),"q",(double)x.optInt("q")/first.optInt("q")));
            set(d,"recipe",parts);set(Documents.product(data,first.optInt("p")),"kit",parts);
        }
        if(d.has("temp"))remove(data,"drafts","temp",s(d,"temp"));
        if(d.has("source"))set(by(array(data,"docs"),"id",d.optInt("source")),"fulfilled",id);
        prepend(data,"docs",d);prepend(data,"log",obj("who",s(me,"name"),"t",numberTitle(d),"at",today()+" · "+clock()));
        screen("Проверка");heading(numberTitle(d));summary(d);
        primary(order(k)?"Сохранить заказ":"Провести",()->save(data,"Документ сохранён","doc",id));
        action("Исправить",this::back);
    }
    void detail(JSONObject d){
        if(d==null){sections();error("Документ не найден");return;}
        screen(numberTitle(d));summary(d);String k=s(d,"k");int id=d.optInt("id");
        String employee=s(snapshot.optJSONObject("staff"),s(d,"employee"));if(!employee.isEmpty())note(employee);
        action("Печатная форма",()->output(d));
        if(!s(d,"cancel").isEmpty()){note("Причина отмены · "+s(d,"cancel"));return;}
        if(has(k,"inc","sale"))action(k.equals("inc")?"Вернуть поставщику":"Оформить возврат",()->refund(d));
        if(commercial(k)&&!order(k))action("Платежи",()->payments(d));
        if(order(k)&&!d.has("fulfilled"))action("Исполнить заказ",()->{
            JSONObject doc=fresh(k.equals("order")?"inc":"sale");for(String x:new String[]{"lines","discount","party","paid","note"})set(doc,x,copy(d).opt(x));
            set(doc,"wh",d.optInt("wh"));set(doc,"source",id);editor(doc);
        });
        if(!has(k,"vendor","back","count"))action("Создать копию",()->{
            JSONObject doc=fresh(k);for(String x:new String[]{"lines","party","discount","note","to"})set(doc,x,copy(d).opt(x));editor(doc);
        });
        action("Отменить документ",()->{
            screen("Отмена документа");heading(numberTitle(d));EditText reason=field("Причина","");
            add(button("Подтвердить отмену",RED,()->attempt(()->{
                require(!value(reason).isEmpty(),"Укажите причину");
                require(!d.has("fulfilled"),"Сначала проверьте исполнение заказа");
                JSONObject data=copy(book),target=by(array(data,"docs"),"id",id);
                change(data,target,true);set(target,"cancel",value(reason));
                if(target.has("source"))by(array(data,"docs"),"id",target.optInt("source")).remove("fulfilled");
                save(data,"Документ отменён","doc",id);
            })));
        });
    }
    void payments(JSONObject d){
        screen("Платежи");int id=d.optInt("id");
        double owed=d.optDouble("total")-d.optDouble("paid");heading("К оплате · "+money(owed));
        double first=d.optDouble("paid",0);
        int index=0;for(JSONObject pay:rows(array(d,"payments"))){int n=index++;
            first-=pay.optDouble("v",0);
            link(money(pay.optDouble("v")),s(pay,"date")+" · "+s(pay,"method")+" "+s(pay,"comment"),null,()->payChange(d,n));
        }
        if(first>.001)note("При проведении · "+money(first));
        if(owed>.001){
            EditText amount=field("Сумма",String.format(Locale.US,"%.2f",owed),8194),date=field("Дата",today()),method=field("Способ оплаты","Наличные"),memo=field("Комментарий","");
            primary("Добавить платёж",()->attempt(()->{
                double v=number(value(amount));unlocked(book,value(date));
                require(value(date).compareTo(s(d,"date"))>=0,"Платёж раньше даты документа");
                require(v>0&&cents(v)<=cents(owed)&&v==cents(v)/100.0,"Проверьте сумму");
                JSONObject data=copy(book),target=by(array(data,"docs"),"id",id);
                JSONArray list=array(target,"payments");list.put(obj("date",value(date),"method",value(method),"comment",value(memo),"v",v));
                set(target,"payments",list);set(target,"paid",cents(target.optDouble("paid")+v)/100.0);
                save(data,"Платёж добавлен","doc",id);
            }));
        }
    }
}
