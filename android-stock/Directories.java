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
abstract class Directories extends Desk {

    abstract void sticker(JSONObject p);
    void directory(String route,int id){
        switch(route){
            case "address":address(id);return;
            case "item":attributes(id);return;
            case "goods":goods();return;
            case "customers":contacts("Покупатель");return;
            case "suppliers":contacts("Поставщик");return;
            case "groups":groups();return;
            case "places":places();return;
            case "expenses":costs();return;
            case "prefs":settings();return;

            case "log":
                screen("Журнал изменений");
                for(JSONObject x:rows(array(book,"log")))link(s(x,"t"),s(x,"at")+" · "+s(x,"who"),"docs",null);
                if(body.getChildCount()==0)note("Записей пока нет");
        }
    }
    List<String> strings(JSONArray a){List<String> l=new ArrayList<>();for(int i=0;i<a.length();i++)l.add(a.optString(i));return l;}
    List<String> prices(){List<String> labels=new ArrayList<>();labels.add("Розница");for(JSONObject rate:rows(array(book,"rates")))labels.add(s(rate,"name"));return labels;}
    void goods(){
        screen("Товары и цены");pair(soft("Добавить товар",()->product(null,"")),soft("Прайс-листы",this::rates));
        EditText search=field("Название, артикул, метка","");
        CheckBox hidden=check("Только архив",false);
        ArrayList<String> labels=new ArrayList<>();labels.add("Все группы");labels.addAll(strings(array(book,"groups")));
        Spinner group=select("Группа",labels,0);
        LinearLayout l=column();add(l);
        Runnable run=()->{
            l.removeAllViews();
            for(JSONObject p:rows(items())){
                if(hidden.isChecked()!=p.optBoolean("hidden")||!normal(s(p,"name")+s(p,"sku")+s(p,"code")+s(p,"tags")+s(p,"note")).contains(normal(value(search))))continue;
                if(group.getSelectedItemPosition()>0&&!s(p,"cat").equals(group.getSelectedItem()))continue;
                int i=p.optInt("id");
                boolean low=pref().optBoolean("showMin")&&stock(p,wh)<p.optInt("min");
                add(l,row(s(p,"name"),(low?"Ниже минимума · "+p.optInt("min")+" \n":"")+s(p,"sku")+" · "+stock(p,wh)+" "+s(p,"unit")+" · "+money(p.optDouble("sell",0)),"catalog",
                    ()->{if(p.optBoolean("hidden"))journal(array(snapshot,"partIds").optInt(i));else attributes(i);}),5);
                if(low)try{((TextView)l.getChildAt(l.getChildCount()-1).findViewWithTag("row-title")).setTextColor(Color.parseColor(s(pref(),"minColor")));}catch(Exception ignored){}
            }
            if(l.getChildCount()==0)add(l,label("Нет товаров",16,DIM),5);
        };
        group.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){public void onItemSelected(AdapterView<?> v,View child,int i,long id){run.run();}public void onNothingSelected(AdapterView<?> v){}});
        watch(search,run);hidden.setOnCheckedChangeListener((v,x)->run.run());run.run();
    }
    void address(int id){
        int i=lookup("partIds",id);JSONObject p=item(i);if(!admin()||p==null||part(id)==null){error("Позиция не найдена");return;}
        screen("Место хранения");productHeading(part(id));heading(name(location));
        String current=s(p,"place");String[] names={"Стеллаж","Полка","Ячейка"};String[] values={"","",""};
        boolean custom=false;
        for(String chunk:current.split(" · ")){
            boolean known=chunk.isEmpty();
            for(int j=0;j<3;j++)if(chunk.startsWith(names[j]+" ")){values[j]=chunk.substring(names[j].length()+1);known=true;break;}
            if(!known)custom=true;
        }
        LinearLayout row=line();EditText[] fields=new EditText[3];LinearLayout root=body;
        for(int j=0;j<3;j++){body=column();fields[j]=field(names[j],values[j]);flex(row,body);}body=root;add(row);
        EditText free=custom?field("Существующий адрес",current):null;
        note("Заполните только нужные части адреса. CRM хранит один адрес в карточке товара.");
        if(location!=1){for(EditText field:fields)field.setEnabled(false);if(free!=null)free.setEnabled(false);
            note("Отдельный адрес этого склада пока не поддерживается API. Сохранённое место относится к основному складу.");return;}
        pin(button("Сохранить",BLUE,()->{
            ArrayList<String> parts=new ArrayList<>();for(int j=0;j<3;j++)if(!value(fields[j]).isEmpty())parts.add(names[j]+" "+value(fields[j]));
            if(free!=null&&!value(free).isEmpty()&&!parts.isEmpty()){error("Чтобы заменить прежний адрес, очистите его поле");return;}
            String result=free!=null&&!value(free).isEmpty()?value(free):String.join(" · ",parts);
            JSONObject data=copy(book);set(Documents.product(data,i),"place",result);
            postBook(obj("identifiers",2,"data",data,"token",token(),"version",s(snapshot,"version")),r->load(location,()->{home();card(id);toast("Адрес сохранён");}));
        }));
    }
    void attributes(int i){
        JSONObject p=item(i);if(p==null){error("Позиция не найдена");return;}
        screen("Поля, цены и метки");heading(s(p,"name"));note(s(p,"sku")+" · "+s(p,"code"));
        int id=array(snapshot,"partIds").optInt(i);
        pair(soft("Карточка",()->card(id)),soft("Этикетка",()->sticker(p)));
        List<String> labels=strings(array(book,"groups"));
        if(!labels.contains(s(p,"cat")))labels.add(s(p,"cat"));
        Spinner group=select("Группа",labels,labels.indexOf(s(p,"cat")));
        String[] keys={"buy","sell","min","unit","place","tags","fit","expiry","field"};
        String[] titles={"Закупка","Розница","Минимальный остаток","Единица","Место хранения","Метки","Совместимость","Срок годности",s(pref(),"field").isEmpty()?"Дополнительное поле":s(pref(),"field")};
        EditText[] fields=new EditText[keys.length];for(int j=0;j<keys.length;j++)fields[j]=field(titles[j],s(p,keys[j]),j<2?8194:j==2?2:1);
        action("Выбрать метки",()->{
            List<String> choices=new ArrayList<>();for(JSONObject t:rows(array(book,"tags")))choices.add(s(t,"name"));
            Set<String> chosen=new LinkedHashSet<>();for(String t:value(fields[5]).split(","))if(!t.trim().isEmpty())chosen.add(t.trim());
            if(choices.isEmpty()){toast("Добавьте метки в настройках");return;}
            boolean[] checked=new boolean[choices.size()];for(int j=0;j<checked.length;j++)checked[j]=chosen.contains(choices.get(j));
            new AlertDialog.Builder(this).setTitle("Метки").setMultiChoiceItems(choices.toArray(new String[0]),checked,(d,j,b)->{
                if(b)chosen.add(choices.get(j));else chosen.remove(choices.get(j));
            }).setPositiveButton("Применить",(d,j)->fields[5].setText(String.join(", ",chosen))).setNegativeButton("Отмена",null).show();
        });
        primary("Сохранить",()->attempt(()->{
            JSONObject data=copy(book),target=Documents.product(data,i);
            require(integer(fields[2])>=0,"Минимальный остаток должен быть целым");
            require(!value(fields[3]).isEmpty(),"Укажите единицу");
            for(int j=0;j<keys.length;j++)set(target,keys[j],j<3?number(value(fields[j])):value(fields[j]));
            set(target,"cat",group.getSelectedItem());save(data,"Карточка сохранена","item",id);
        }));
        action("Создать копию",()->copyProduct(p));
        action("Редактировать название, коды и фото",()->product(part(id),""));
        action("История товара",()->journal(id));
    }
    void groups(){
        screen("Группы товаров");primary("Новая группа",()->editGroup(-1));
        JSONArray g=array(book,"groups");for(int i=0;i<g.length();i++){
            int index=i,count=0;for(JSONObject p:rows(items()))if(s(p,"cat").equals(g.optString(i)))count++;
            link(g.optString(i),count+" поз.","desk",()->editGroup(index));
        }
    }
    Consumer<String> pngTarget;
    void choosePng(Consumer<String> target){
        pngTarget=target;
        try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/png").addCategory(Intent.CATEGORY_OPENABLE),307);}
        catch(ActivityNotFoundException ex){error("Выбор файлов недоступен");}
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=307||result!=RESULT_OK||data==null||data.getData()==null||pngTarget==null||!admin())return;
        Consumer<String> cb=pngTarget;pngTarget=null;
        try{
            byte[] raw=StockApi.read(getContentResolver().openInputStream(data.getData()),6000000);
            BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;
            BitmapFactory.decodeByteArray(raw,0,raw.length,options);
            if(!"image/png".equals(options.outMimeType)||options.outWidth<=0||options.outHeight<=0||options.outWidth>4096||options.outHeight>4096)throw new IOException();
            options.inJustDecodeBounds=false;options.inSampleSize=1;
            while(Math.max(options.outWidth,options.outHeight)/options.inSampleSize>384&&options.inSampleSize>0)options.inSampleSize*=2;
            Bitmap bitmap=BitmapFactory.decodeByteArray(raw,0,raw.length,options);if(bitmap==null)throw new IOException();
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();bitmap.compress(Bitmap.CompressFormat.PNG,100,bytes);
            cb.accept("data:image/png;base64,"+Base64.getEncoder().encodeToString(bytes.toByteArray()));
        }catch(Exception e){error("Выберите PNG до 6 МБ и 4096 пикселей по стороне");}
    }
    void editGroup(int i){
        screen(i<0?"Новая группа":"Группа товаров");String old=array(book,"groups").optString(i,"");
        JSONObject info=book.optJSONObject("folderInfo"),before=info==null?null:info.optJSONObject(old);
        EditText title=field("Название",old);title.setHint("Например, Привод");
        LinearLayout row=line(),buttons=column();round(row,SURFACE,20);pad(row,12,10);
        ImageView picture=categoryArt(old,78);row.addView(picture);flex(row,buttons);buttons.addView(type("Добавьте картинку",16,800,INK));
        String[] photo={s(before,"photo")};boolean[] requested={before!=null&&before.optBoolean("artRequested")};
        Button ask=button(requested[0]?"Запрос сохранён":"Запросить картинку",SURFACE,()->{});
        Button upload=button("Загрузить PNG",SURFACE,()->choosePng(value->{
            photo[0]=value;requested[0]=false;ask.setText("Запросить картинку");applyGroupArt(picture,value);motion(picture,0,6,170);
        }));
        ask.setOnClickListener(v->{requested[0]=!requested[0];ask.setText(requested[0]?"Запрос добавлен":"Запросить картинку");});
        buttons.addView(upload);buttons.addView(ask);add(body,row,14);
        note("Запрос сохранится в группе после нажатия «Сохранить». Автоматическая генерация не подключена.");
        List<String> options=new ArrayList<>();options.add("Без группы");
        for(String c:strings(array(book,"groups")))if(!c.equals("Без группы")&&!c.equals(old))options.add(c);
        Spinner parent=select("Родительская группа",options,Math.max(0,options.indexOf(s(before,"parent"))));
        pin(button("Сохранить",BLUE,()->attempt(()->{
            String v=value(title);require(!v.isEmpty()&&v.length()<=120&&(v.equals(old)||!strings(array(book,"groups")).contains(v)),"Проверьте название");
            require(!old.equals("Без группы")&&!v.equals("__proto__")&&!v.equals("constructor")&&!v.equals("prototype"),"Недопустимое название");
            JSONObject data=copy(book);JSONArray groups=array(data,"groups");
            JSONObject all=data.optJSONObject("folderInfo");if(all==null){all=obj();set(data,"folderInfo",all);}
            String par=parent.getSelectedItemPosition()==0?"":parent.getSelectedItem().toString();
            Set<String> seen=new HashSet<>();seen.add(old);seen.add(v);
            for(String key=par;!key.isEmpty();key=s(all.optJSONObject(key),"parent"))require(seen.add(key),"Нельзя вложить группу саму в себя");
            JSONObject attributes=before==null?obj("code","","color","#2054f4","all",true,"stores",new JSONArray()):copy(before);
            set(attributes,"photo",photo[0]);set(attributes,"name",v);set(attributes,"parent",par);set(attributes,"artRequested",requested[0]);
            if(i<0)groups.put(v);else if(!old.equals(v)){
                put(groups,i,v);all.remove(old);
                for(JSONObject product:rows(array(data,"items")))if(s(product,"cat").equals(old))set(product,"cat",v);
                for(Iterator<String> it=all.keys();it.hasNext();){JSONObject child=all.optJSONObject(it.next());if(s(child,"parent").equals(old))set(child,"parent",v);}
            }
            set(all,v,attributes);save(data,"Группа сохранена","groups",0);
        })));
    }
    void rates(){
        screen("Прайс-листы");primary("Новый прайс-лист",()->rate(-1));
        int i=0;for(JSONObject r:rows(array(book,"rates"))){int index=i++;link(s(r,"name"),"Цены по товарам","catalog",()->rate(index));}
    }
    void rate(int index){
        screen("Прайс-лист");JSONObject r=array(book,"rates").optJSONObject(index);
        EditText name=field("Название",s(r,"name"));Map<Integer,EditText> inputs=new HashMap<>();
        for(JSONObject p:rows(items()))if(!p.optBoolean("hidden")){
            int i=p.optInt("id");Object values=r==null?null:r.opt("values");
            String price=values instanceof JSONArray?((JSONArray)values).optString(i,"0"):s((JSONObject)values,""+i);
            inputs.put(i,field(s(p,"name"),price.isEmpty()?"0":price,8194));
        }
        primary("Сохранить",()->attempt(()->{
            require(!value(name).isEmpty(),"Укажите название");JSONObject data=copy(book);
            JSONArray rates=array(data,"rates");set(data,"rates",rates);
            JSONObject out=index<0?obj():rates.optJSONObject(index);if(index<0)rates.put(out);
            set(out,"name",value(name));Object prices=out.opt("values");if(prices==null)prices=obj();
            for(int i:inputs.keySet()){
                double amount=number(value(inputs.get(i)));
                if(prices instanceof JSONArray)put((JSONArray)prices,i,amount);else set((JSONObject)prices,""+i,amount);
            }
            set(out,"values",prices);save(data,"Цены сохранены","",0);
        }));
    }
    void places(){
        screen("Склады");action("Выбрать или добавить склад",()->locations(0));
        for(int i=0;i<array(book,"places").length();i++){
            int w=i,id=array(snapshot,"ids").optInt(i);JSONObject loc=by(array(db,"locations"),"id",id);
            link(place(i),i==wh?"Активный склад":"",i==wh?"ok":"desk",()->{
                screen("Склад");EditText name=field("Название",place(w));name.setEnabled(admin());
                EditText color=field("Цвет · #RRGGBB",s(loc,"color"));
                Spinner rate=select("Прайс-лист",prices(),book.optJSONObject("storeTariffs")==null?0:book.optJSONObject("storeTariffs").optInt(""+w));
                primary("Сохранить",()->attempt(()->{
                    require(value(color).matches("#[0-9a-fA-F]{6}"),"Пример цвета #2156e5");JSONObject data=copy(book);
                    put(array(data,"places"),w,value(name));set(data.optJSONObject("placeInfo").optJSONObject(""+w),"color",value(color));
                    Object tariffs=data.opt("storeTariffs");if(tariffs==null)tariffs=obj();
                    if(tariffs instanceof JSONArray)put((JSONArray)tariffs,w,rate.getSelectedItemPosition());else set((JSONObject)tariffs,""+w,rate.getSelectedItemPosition());
                    set(data,"storeTariffs",tariffs);save(data,"Склад сохранён","places",0);
                }));
            });
        }
    }
    void contacts(String kind){
        screen(kind.equals("Покупатель")?"Покупатели":"Поставщики");
        primary("Добавить",()->contact(kind,-1));EditText q=field("Название, телефон или email","");
        LinearLayout l=column();add(l);Runnable run=()->{
            l.removeAllViews();
            for(int j=0;j<parties().length();j++){
                int i=j;JSONObject x=parties().optJSONObject(i);if(!s(x,"kind").equals(kind)||!normal(s(x,"name")+s(x,"tel")+s(x,"email")).contains(normal(value(q))))continue;
                add(l,row(s(x,"name"),(x.optBoolean("hidden")?"Скрыт · ":"")+s(x,"tel"),"user",()->contact(kind,i)),5);
            }
            if(l.getChildCount()==0)add(l,label("Нет записей",16,DIM),5);
        };watch(q,run);run.run();
    }
    void contact(String kind,int i){
        screen(kind);JSONObject p=parties().optJSONObject(i);
        String[] keys={"name","tel","email","address","tax","note"},titles={"Название","Телефон","Электронная почта","Адрес","ИНН","Примечание"};
        EditText[] fields=new EditText[keys.length];for(int j=0;j<keys.length;j++)fields[j]=field(titles[j],s(p,keys[j]));
        EditText discount=field("Скидка, %",p==null?"0":p.optString("discount","0"),8194);
        List<String> options=prices();options.add(0,"Как на складе");
        Spinner rate=kind.equals("Покупатель")?select("Прайс-лист",options,p==null?0:p.optInt("tariff",-1)+1):null;
        CheckBox hidden=check("Скрыть",p!=null&&p.optBoolean("hidden"));
        primary("Сохранить",()->attempt(()->{
            JSONObject data=copy(book);JSONObject out=i<0?obj("kind",kind):array(data,"parties").optJSONObject(i);
            String key=normal(value(fields[0]));require(!key.isEmpty(),"Укажите название");
            for(int j=0;j<parties().length();j++){JSONObject other=parties().optJSONObject(j);
                require(i==j||!s(other,"kind").equals(kind)||!normal(s(other,"name")).equals(key),"Такое название уже есть");}
            if(i<0)array(data,"parties").put(out);
            for(int j=0;j<keys.length;j++)set(out,keys[j],value(fields[j]));
            double amount=number(value(discount));require(amount<=100,"Проверьте скидку");set(out,"discount",amount);set(out,"hidden",hidden.isChecked());
            if(rate!=null)set(out,"tariff",rate.getSelectedItemPosition()==0?null:rate.getSelectedItemPosition()-1);
            save(data,"Запись сохранена","",0);
        }));
        if(i>=0){heading("Документы");for(JSONObject d:rows(docs()))if(d.optInt("party",-1)==i)link(numberTitle(d),subtitle(d),"docs",()->detail(d));}
    }
    void costs(){
        screen("Затраты");note(place(wh));primary("Добавить затраты",()->{
            screen("Новые затраты");EditText name=field("Название",""),amount=field("Сумма","",8194),date=field("Дата",today());
            primary("Сохранить",()->attempt(()->{
                unlocked(book,value(date));double sum=number(value(amount));require(sum>0&&!value(name).isEmpty(),"Укажите название и сумму");
                JSONObject data=copy(book);prepend(data,"expenses",obj("wh",wh,"name",value(name),"date",value(date),"amount",sum));save(data,"Затраты сохранены","",0);
            }));
        });
        for(JSONObject e:rows(array(book,"expenses")))if(e.optInt("wh")==wh)link(s(e,"name"),s(e,"date")+" · "+money(e.optDouble("amount")),null,null);
    }
    void units(){
        screen("Единицы измерения");
        ArrayList<String> labels=new ArrayList<>(Arrays.asList("шт.","компл.","л","кг","м"));
        labels.addAll(strings(array(book,"units")));
        Spinner unit=select("По умолчанию",labels,labels.indexOf(s(pref(),"unit")));
        EditText name=field("Новая единица","");
        note("Складские движения учитываются в целых единицах");
        primary("Сохранить",()->attempt(()->{
            String v=value(name);JSONObject data=copy(book);
            if(!v.isEmpty()){
                require(!labels.contains(v),"Единица уже есть");
                JSONArray list=array(data,"units");list.put(v);set(data,"units",list);
            }
            set(data.optJSONObject("settings"),"unit",v.isEmpty()?unit.getSelectedItem():v);
            save(data,"Единицы сохранены","",0);
        }));
    }
    void tags(){
        screen("Метки");EditText name=field("Название метки",""),color=field("Цвет · #RRGGBB","#2054da");
        primary("Создать метку",()->attempt(()->{
            String v=value(name);require(!v.isEmpty()&&!v.contains(",")&&by(array(book,"tags"),"name",v)==null,"Проверьте название метки");
            require(value(color).matches("#[0-9a-fA-F]{6}"),"Укажите цвет вида #2054da");
            JSONObject data=copy(book);JSONArray tags=array(data,"tags");tags.put(obj("name",v,"color",value(color)));set(data,"tags",tags);
            save(data,"Метка добавлена","",0);
        }));
        for(JSONObject tag:rows(array(book,"tags"))){
            TextView t=heading(s(tag,"name"));try{t.setTextColor(Color.parseColor(s(tag,"color")));}catch(Exception ignored){}
        }
    }
    void homeLayout(){configureBlocks();}
    void copyProduct(JSONObject p){
        screen("Копия товара");EditText name=field("Название",s(p,"name")),sku=field("Артикул",""),code=field("Штрихкод","");
        action("Сканировать",()->scan(code::setText));note("Будет создана новая карточка с нулевым остатком");
        primary("Создать копию",()->attempt(()->{
            require(!value(name).isEmpty()&&(!value(sku).isEmpty()||!value(code).isEmpty()),"Укажите название и новый артикул или штрихкод");
            JSONObject data=copy(book),out=copy(p);JSONArray entries=array(data,"items"),zero=new JSONArray();
            for(int w=0;w<array(data,"places").length();w++)zero.put(0);
            set(out,"id",entries.length());set(out,"stock",zero);set(out,"name",value(name));set(out,"sku",value(sku));set(out,"code",value(code));
            out.remove("kit");entries.put(out);save(data,"Копия создана","",0);
        }));
    }
    void settings(){
        screen("Настройки");
        action("Кто подтверждает расход",this::policy);
        action("Настройка главной",this::homeLayout);
        pair(soft("Единицы",this::units),soft("Метки",this::tags));
        String[] keys={"company","tel","email","address","tax","field","closed"};
        String[] labels={"Организация","Телефон","Электронная почта","Адрес","ИНН","Поле товара","Закрыто по дату · ГГГГ-ММ-ДД"};
        EditText[] fields=new EditText[keys.length];for(int i=0;i<keys.length;i++)fields[i]=field(labels[i],s(pref(),keys[i]));
        note("Закрытие периода распространяется на расширенные документы и затраты. Быстрые движения доступны.");
        Spinner rule=select("Розничная цена",Arrays.asList("Из карточки","Последняя продажа","Себестоимость × коэффициент"),Arrays.asList("fixed","recent","factor").indexOf(s(pref(),"saleRule")));
        EditText factor=field("Коэффициент",pref().optString("saleFactor","1"),8194);
        CheckBox min=check("Показывать минимальные остатки",pref().optBoolean("showMin"));
        EditText color=field("Цвет предупреждения",pref().optString("minColor","#af2923"));
        CheckBox paid=check("Приход и продажа сразу оплачены",pref().optBoolean("defaultPaid"));
        primary("Сохранить",()->attempt(()->{
            if(!value(fields[6]).isEmpty())date(value(fields[6]));
            JSONObject data=copy(book),x=data.optJSONObject("settings");
            for(int i=0;i<keys.length;i++)set(x,keys[i],value(fields[i]));
            require(value(color).matches("#[0-9a-fA-F]{6}"),"Проверьте цвет предупреждения");
            set(x,"showMin",min.isChecked());set(x,"minColor",value(color));set(x,"saleFactor",number(value(factor)));
            set(x,"saleRule",new String[]{"fixed","recent","factor"}[rule.getSelectedItemPosition()]);
            set(x,"defaultPaid",paid.isChecked());save(data,"Настройки сохранены","",0);
        }));
    }
}
