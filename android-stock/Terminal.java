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
abstract class Terminal extends NativeUI {
    JSONObject me,db;
    int location=1;
    boolean admin(){return !demo&&("director".equals(s(me,"role"))||"creator".equals(s(me,"role")));}
    String owner(){return me.optInt("id")+"."+(adminView?"admin":String.valueOf(demo));}
    String name(int loc){return s(by(array(db,"locations"),"id",loc),"name");}
    boolean shop(){JSONObject l=by(array(db,"locations"),"id",location);return l!=null&&l.optBoolean("workshop");}
    JSONObject part(int id){return by(array(db,"items"),"id",id);}
    String codes(JSONObject p){String a=s(p,"sku"),b=s(p,"barcode");return (a.isEmpty()?"":"Арт. "+a)+(b.isEmpty()?"":(a.isEmpty()?"":"  ·  ")+b);}
    String role(){return adminView?"Администратор · тест":demo?"Механик · тест":admin()?"Директор":"admin".equals(s(me,"role"))?"Администратор":"Механик";}
    abstract void desk(String route,int part);
    void startSession(){
        clearStack();images.evictAll();me=db=null;demo=false;adminView=false;refresh=null;
        screen("Халк Байк · Склад");note("Открываем склад…");
        fetch("auth/me",null,user->{
            me=user;
            if(me.optBoolean("mustChangePassword")){changePassword();return;}
            if(!staff()&&!"mechanic".equals(s(me,"role"))){
                note("У этого профиля нет доступа к складу");action("Сменить профиль",this::logout);return;
            }
            location=prefs.getInt("location"+owner(),1);load(location,this::home);
        },false,e->{if(e.status==401)login();else retry(e.getMessage(),this::startSession);});
    }
    void retry(String msg,Runnable r){error(msg);action("Повторить",r);}
    static final String[][] STAFF_ICONS={
        {"ShieldCheck","BadgeCheck","KeyRound"},{"Monitor","Smartphone","Layers"},
        {"Wrench","Hammer","Cog"},{"UserRoundCog","ClipboardList","UsersRound"}
    };
    String staffIcon(JSONObject u){
        String key=s(u,"stockIcon"),role=s(u,"role");
        for(String[] family:STAFF_ICONS)for(String icon:family)if(icon.equals(key))return key;
        return "mechanic".equals(role)?"Wrench":"admin".equals(role)?"UserRoundCog":"creator".equals(role)?"Monitor":"ShieldCheck";
    }
    void login(){
        clearStack();screen("Вход");toolbar.getChildAt(0).setVisibility(4);heading("Халк Байк").setTextSize(29);note("Выберите профиль для входа в склад");
        fetch("auth/tiles",null,list->{
            for(JSONObject u:rows(array(list,"items")))link(s(u,"name"),s(u,"login"),staffIcon(u),()->{
                screen("Вход в склад");
                String r=s(u,"role");
                LinearLayout identity=row(s(u,"name"),"mechanic".equals(r)?"Механик":"admin".equals(r)?"Администратор":
                    "director".equals(r)||"creator".equals(r)?"Директор":s(u,"login"),null,null);
                ImageView badge=symbol(staffIcon(u),68,BLUE);
                pad(badge,17,17);round(badge,PALE,22);identity.addView(badge,0);
                identity.addView(new Space(this),1,new LinearLayout.LayoutParams(dp(12),1));
                ((TextView)identity.findViewWithTag("row-title")).setTextSize(27);add(identity);divider(body);
                note("Используйте пароль от CRM Preview.");
                EditText pass=field("Пароль Preview","",129);
                Button login=iconButton("Войти","LogIn",BLUE,()->send("auth/login",obj("login",s(u,"login"),"password",pass.getText().toString(),"remember",true),x->startSession()));
                add(login);pass.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
                pass.setOnEditorActionListener((v,a,e)->{login.performClick();return true;});
                pass.requestFocus();
            });
            link("Обновить список","","RefreshCw",this::login);
        },false,e->retry(e.getMessage(),this::login));
    }
    void logout(){send("auth/logout",obj(),x->startSession());}
    void changePassword(){
        clearStack();screen("Изменить пароль");note("Введите текущий пароль и дважды новый.");
        EditText old=field("Текущий пароль","",129),next=field("Новый пароль","",129),again=field("Повторите пароль","",129);
        primary("Сохранить",()->{
            if(!next.getText().toString().equals(again.getText().toString())){again.setError("Пароли не совпадают");return;}
            send("auth/change-password",obj("currentPassword",old.getText().toString(),"newPassword",next.getText().toString()),x->startSession());
        });
        pin(body.getChildAt(body.getChildCount()-1));link("Выйти","","LogOut",this::logout);
    }
    void load(int loc,Runnable done){
        fetch("stock?location="+loc,null,res->{
            if(res.optInt("workshopVersion")<1){retry("Для этой сборки нужно обновление сервера склада",()->load(loc,done));return;}
            if(demo!=res.optBoolean("demo")||adminView!=s(res,"previewRole").equals("admin")){error("Проверка роли недоступна");return;}
            location=loc;db=res;prefs.edit().putInt("location"+owner(),loc).apply();done.run();
        },false,e->retry(e.getMessage(),()->load(loc,done)));
    }
    boolean polling;
    void poll(){
        if(polling||db==null)return;
        polling=true;
        shell.postDelayed(()->polling=false,2400);
        fetch("stock?location="+location,null,res->{
            if(res.optBoolean("demo")!=demo||adminView!=s(res,"previewRole").equals("admin"))return;
            if(banner.getTag()!=null){banner.setVisibility(8);banner.setTag(null);}
            if(!res.toString().equals(db.toString())){db=res;if(refresh!=null)refresh.run();}
        },true,e->{if(banner.getTag()==null){error(e.getMessage());banner.setTag(true);}});
    }
    abstract void home();
    abstract ImageView categoryArt(String key,int size);
    abstract void configureBlocks();
    abstract void profile();
    abstract void movementRow(LinearLayout list,JSONObject m);
    abstract void productRow(LinearLayout list,JSONObject p,String op);
    abstract void hero(JSONObject p);
    abstract void productHeading(JSONObject p);
    abstract void chooseLocation();
    abstract void journalScopes(Rail bar,List<String> places,Spinner loc,Runnable reload);
    void menu(View trigger){
        final LinearLayout panel=column();
        panel.setBackground(Dashboard.shape(WHITE,dp(18)));panel.setPadding(dp(9),dp(10),dp(9),dp(10));
        ScrollView content=new ScrollView(this);content.addView(panel);
        PopupWindow window=new PopupWindow(content,Math.min(shell.getWidth()-dp(20),dp(308)),WRAP,true);
        window.setBackgroundDrawable(Dashboard.shape(WHITE,dp(18)));window.setOutsideTouchable(true);
        window.setElevation(dp(14));window.setAnimationStyle(0);
        Runnable close=()->{
            if(!android.animation.ValueAnimator.areAnimatorsEnabled()){window.dismiss();return;}
            content.animate().scaleX(.82f).scaleY(.75f).alpha(0).setDuration(145).withEndAction(window::dismiss).start();
        };
        LinearLayout top=line();flex(top,label("Халк Байк · "+role(),16,INK));
        Button cross=soft("×",close);cross.setContentDescription("Закрыть меню");top.addView(cross,dp(48),dp(48));panel.addView(top);
        String[][] keys={{"locations","Склады","desk"},{"catalog","Товары","catalog"},{"docs",staff()?"Журнал":"Мои выдачи","docs"},
            {"profile","Мой профиль","user"}};
        for(String[] k:keys)add(panel,row(k[1],"",k[2],()->{window.dismiss();choose(k[0]);}),5);
        if(admin())add(panel,row("Добавить товар","","PackagePlus",()->{window.dismiss();catalog("receive");}),5);
        if(admin())add(panel,row("Поставщики","","user",()->{window.dismiss();suppliers(null);}),5);
        content.setOnKeyListener((v,k,e)->{if(k!=4)return false;if(e.getAction()==1)close.run();return true;});
        content.setFocusableInTouchMode(true);content.requestFocus();
        int[] xy=new int[2];trigger.getLocationInWindow(xy);
        window.showAtLocation(trigger,Gravity.TOP|Gravity.START,xy[0],xy[1]);
        if(android.animation.ValueAnimator.areAnimatorsEnabled()){
            content.setPivotX(dp(24));content.setPivotY(dp(24));content.setScaleX(.7f);content.setScaleY(.6f);content.setAlpha(.2f);
            content.animate().scaleX(1).scaleY(1).alpha(1).setDuration(185).setInterpolator(new android.view.animation.PathInterpolator(.27f,.58f,.21f,1)).start();
        }
    }
    void previewRole(int index){
        if(!db.optBoolean("adminPreview")&&!db.optBoolean("canSwitch"))return;
        if(index<0||index>2||index==2&&!db.optBoolean("adminPreview")||index==1&&!db.optBoolean("canSwitch"))return;
        // До подтверждения сервером оставляем текущий профиль и его права без изменений.
        boolean mechanicTest=index!=0,adminTest=index==2;
        View source=tapped;
        fetch("stock?location="+location,null,res->{
            if(mechanicTest!=res.optBoolean("demo")||adminTest!=s(res,"previewRole").equals("admin")){
                error("Режим недоступен");return;
            }
            demo=mechanicTest;adminView=adminTest;
            images.evictAll();db=res;openHomeFrom(source,this::home);
        },false,e->error(e.getMessage()),mechanicTest,adminTest,true);
    }
    void choose(String a){
        if(busy)return;
        switch(a){
            case "catalog":catalog("");break;
            case "docs":journal(0);break;
            case "reports":reports();break;
            case "create":product(null,"");break;
            case "new:inc":catalog("receive");break;
            case "new:sale":catalog("issue");break;
            case "new:move":catalog("transfer");break;
            case "return":shopHub();break;
            case "incoming":taskList(false);break;
            case "ongoing":taskList(true);break;
            case "blocks":configureBlocks();break;
            case "scan":scan(x->find(x,""));break;
            case "basket":basket();break;
            case "locations":locations(0);break;
            case "update":Update.check(this);break;
            case "desk":desk("",0);break;
            case "testProfile":previewRole(demo?0:1);break;
            case "profile":profile();break;case "drawer":
                screen(a.equals("profile")?"Мой профиль":"Меню");
                heading(demo?"Механик · тест":s(me,"name"));note(role()+" · "+name(location));
                link("Настройка главной","Действия и блоки","desk",this::configureBlocks);
                link("Склады",name(location),"desk",()->locations(0));
                link("Товары","Каталог и поиск","catalog",()->catalog(""));
                link(staff()?"Журнал":"Мои выдачи","Движения деталей","docs",()->journal(0));
                if(admin()){
                    link("Поставщики","Справочник","user",()->suppliers(null));
                    link("Группы товаров","Создать или переименовать группу","Layers",()->desk("groups",0));
                }else if(!staff()&&!shop())action("Набор деталей",this::basket);
                if(db.optBoolean("canSwitch"))action(demo?"Вернуться к директору":"Проверить как механик",()->choose("testProfile"));
                action("Обновиться · "+Update.installed(this),()->Update.check(this));
                action("Сменить профиль",this::logout);
        }
    }

    ImageView art17(String file,int n,int size){
        ImageView image=new ImageView(this);
        int resource=getResources().getIdentifier(file+n,"drawable",getPackageName());
        if(resource!=0)image.setImageResource(resource);else image.setImageDrawable(Dashboard.glyph(this,"catalog",BLUE));
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);image.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));
        return image;
    }
    LinearLayout illustrated(String title,String detail,int art,Runnable click){
        LinearLayout l=row(title,detail,null,click);
        pad(l,12,8);if(click!=null)press(l,art==1?PALE:SURFACE,20,click);
        ImageView mark=art17("work_art",art,68);mark.setTransitionName("work-"+art);mark.setTag("work-"+art);l.addView(mark,0);
        return l;
    }
    String blockKey(int i){return "home-block."+owner()+"."+location+"."+i;}
    boolean enabledBlock(int i){return prefs.getBoolean(blockKey(i),i==0);}
    void editLocation(JSONObject old,int pid){
        if(!admin())return;
        screen(old==null?"Новый склад":"Изменить склад");
        EditText name=field("Название",s(old,"name"));name.setHint("Например, запчасти");
        heading("Изображение");
        int[] selected={old==null?5:old.optInt("avatar",3)};
        LinearLayout list=line();add(list);
        Runnable mark=()->{for(int j=0;j<list.getChildCount();j++){
            View v=list.getChildAt(j);boolean on=j+3==selected[0];
            v.setSelected(on);v.setBackground(Dashboard.shape(on?PALE:SURFACE,dp(14)));
        }};
        for(int j=3;j<=5;j++){
            final int n=j;ImageView image=art17("work_art",n,88);
            image.setContentDescription(new String[]{"Синий склад","Гараж","Ангар"}[j-3]);
            image.setPadding(dp(5),dp(5),dp(5),dp(5));image.setMinimumHeight(dp(88));image.setAdjustViewBounds(true);
            image.setOnClickListener(v->{selected[0]=n;mark.run();if(android.animation.ValueAnimator.areAnimatorsEnabled()){
                v.animate().cancel();v.animate().scaleX(.91f).scaleY(.91f).setDuration(75).withEndAction(()->v.animate().scaleX(1).scaleY(1).setDuration(130).start()).start();}});
            flex(list,image);
        }
        mark.run();
        primary(old==null?"Создать склад":"Сохранить",()->{
            String t=value(name);if(t.isEmpty()||t.length()>90){error("Укажите название до 90 символов");return;}
            JSONObject data=obj("name",t,"avatar",selected[0]);
            if(old==null)set(data,"color","#2156e5");else{
                set(data,"id",old.optInt("id"));set(data,"original",s(old,"name"));set(data,"previous",old.optInt("avatar",3));
            }
            send(old==null?"stock/locations":"stock/locations/edit",data,r->{
                int active=old==null?r.optInt("id"):location;
                load(active,()->{home();locations(pid);toast("Склад сохранён");});
            });
        });
    }
    int workshopId(){for(JSONObject l:rows(array(db,"locations")))if(l.optBoolean("workshop"))return l.optInt("id");return -1;}
    // Обновление очереди не зависит от того, менялись ли остатки на складе.
    void watchTasks(Consumer<JSONObject> render){
        String[] last={null};
        taskRefresh=()->fetch("stock/tasks",null,result->{
            String signature=result.toString()+prefs.getStringSet(seenKey(),Collections.emptySet()).size();
            if(signature.equals(last[0]))return;
            last[0]=signature;render.accept(result);
        },last[0]!=null,e->{if(last[0]==null)error(e.getMessage());});
        taskRefresh.run();
    }
    void shopHub(){
        screen("Мастерская");workshopTiles(false);
    }
    int requestCount(JSONObject r){
        JSONObject summary=r.optJSONObject("requests");return summary==null?0:summary.optInt("count");
    }
    String seenKey(){return "tasks-seen."+owner();}
    String taskKey(JSONObject t){return s(t,"source")+"-"+s(t,"id");}
    boolean unseen(JSONObject t){
        return !staff()&&t.isNull("employee")&&!prefs.getStringSet(seenKey(),Collections.emptySet()).contains(taskKey(t));
    }
    void workshopTiles(boolean main){
        LinearLayout store=illustrated("Склад","Детали в наличии",0,()->floor(0)),
            jobs=illustrated("Текущие ремонты","В работе",1,()->taskList(true)),
            tickets=illustrated("Заявки","Ожидают механика",2,()->taskList(false));
        add(store);add(jobs);add(tickets);
        LinearLayout inbox=row(staff()?"На выдачу":"Мои запросы","Запросы деталей","Package",this::requests);
        add(body,inbox,6);
        LinearLayout recent=column();add(body,recent,0);
        if(staff())primary("Создать заявку",this::newTask);
        LinearLayout pending=row("Согласование расхода","Ожидают решения","ClipboardList",()->floor(2));
        if(!main){
        heading("Движение деталей");add(body,pending,0);divider(body);link("Выдачи в мастерскую","","ArrowLeftRight",()->floor(3));
        link("Журнал мастерской","","History",()->journal(0,workshopId()));
        }
        if(workshopId()>0)get("stock?location="+workshopId(),data->{
            int count=0;for(JSONObject item:rows(array(data,"items")))if(item.optInt("quantity")>0)count++;
            subtitleAt(store,count+" поз. в мастерской");
        });
        watchTasks(res->{
            int waiting=0,ongoing=0,fresh=0;JSONObject latest=null;
            for(JSONObject t:rows(array(res,"tasks")))if(t.isNull("employee")){
                waiting++;if(unseen(t)){fresh++;if(latest==null)latest=t;}
            }else ongoing++;
            subtitleAt(inbox,"Ожидают выдачи · "+requestCount(res));
            subtitleAt(jobs,"В работе · "+ongoing);
            subtitleAt(tickets,"Ожидают · "+waiting+(fresh==0?"":"    Новых · "+fresh));
            TextView counter=(TextView)((LinearLayout)tickets.findViewWithTag("row-title").getParent()).getChildAt(1);
            counter.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            counter.setTextColor(fresh>0?BLUE:DIM);
            if(main){
                recent.removeAllViews();
                if(latest!=null){
                    taskRow(recent,latest);
                }
            }
        });
        if(!main)get("stock/workshop",res->{int count=0;for(JSONObject l:rows(array(res,"lines")))if(l.optInt("proposed")>0)count++;subtitleAt(pending,"Ожидают · "+count);});
    }
    void subtitleAt(View row,String value){
        LinearLayout w=(LinearLayout)row.findViewWithTag("row-title").getParent();((TextView)w.getChildAt(1)).setText(value);
    }
    EditText searchField(String hint){
        EditText q=new EditText(this);q.setSingleLine(true);q.setHint(hint);q.setTextSize(15);q.setTextColor(INK);q.setTypeface(face(570));q.setHintTextColor(DIM);
        pad(q,13,12);round(q,SURFACE,16);q.setMinHeight(dp(48));Drawable glass=symbol("Search",18,DIM).getDrawable();glass.setTint(DIM);glass.setBounds(0,0,dp(18),dp(18));
        q.setCompoundDrawables(glass,null,null,null);q.setCompoundDrawablePadding(dp(7));return q;
    }
    void floor(int initial){
        int id=workshopId();if(id<1){error("Склад мастерской не найден");return;}
        screen("Склад мастерской");topAction("Plus","Взять со склада",()->{if(canIssue())catalog("issue");else load(1,()->{home();catalog("issue");});});
        EditText q=searchField("Товар, код или ячейка");add(q);
        LinearLayout list=column();int[] active={initial};JSONObject[] data=new JSONObject[3];
        Runnable draw=()->{
            Runnable settle=flow.reflow(list);
            list.removeAllViews();int selected=active[0];JSONObject source=data[Math.min(selected,2)];
            if(source==null){list.addView(label("Загрузка…",14,DIM));return;}
            String key=normal(value(q));
            if(selected==0){
                for(JSONObject p:rows(array(source,"items")))if(p.optInt("quantity")>0&&normal(s(p,"name")+codes(p)+(perShelf()?s(p,"shelf"):"")).contains(key)){
                    String bin=perShelf()?s(p,"shelf"):"";
                    LinearLayout r=row(s(p,"name"),s(p,"sku")+(bin.isEmpty()?"":"\n"+bin),null,()->workPart(p));
                    r.setTag("part-"+s(p,"id"));r.addView(partImage(p,51),0);r.addView(type(p.optInt("quantity")+" шт.",15,790,INK),r.getChildCount()-1);
                    add(list,r,0);divider(list);
                }
            }else if(selected==1){
                for(JSONObject t:rows(array(source,"tasks")))if(!t.isNull("employee")&&normal(s(t,"vehicle")+taskInfo(t)).contains(key))
                    taskRow(list,t);
            }else for(JSONObject l:rows(array(source,"lines"))){
                if(selected==2&&l.optInt("proposed")==0)continue;
                String detail=s(l,"origin")+" → "+name(id)+(!l.isNull("service")?" · Заказ № "+s(l,"serviceNumber"):l.isNull("job")?"":" · № "+s(l,"job"));
                if(!normal(s(l,"name")+s(l,"sku")+detail).contains(key))continue;
                issueRow(list,l,detail+"\n"+(selected==2?"На согласовании · "+l.optInt("proposed"):
                    "Установлено "+l.optInt("used")+" из "+l.optInt("amount")+" · осталось "+l.optInt("remaining"))+" шт.",s(source,"mode"));
            }
            if(list.getChildCount()==0)list.addView(label(key.isEmpty()?new String[]{"Склад пуст","Нет текущих ремонтов","Нет заявок на согласование","Выдач пока нет"}[selected]:"Ничего не найдено",15,DIM));
            settle.run();
        };
        String[] names={"На складе","Ремонты","Согласования","Выдачи"};
        HorizontalScrollView strip=new HorizontalScrollView(this);strip.setHorizontalScrollBarEnabled(false);
        Rail rail=segments(names,initial,i->{active[0]=i;q.setHint(i==0?"Товар, код или ячейка":"Товар, сотрудник, ремонт");draw.run();strip.smoothScrollTo(Math.max(0,dp(112*i)-dp(70)),0);});
        rail.chips=true;rail.setBackgroundColor(WHITE);rail.select(initial,false);
        rail.setMinimumWidth(dp(452));strip.addView(rail,new FrameLayout.LayoutParams(dp(456),WRAP));
        strip.post(()->strip.scrollTo(Math.max(0,rail.getChildAt(initial).getLeft()-dp(20)),0));
        add(body,strip,14);add(list);watch(q,draw);draw.run();
        Runnable reload=()->{
            get("stock?location="+id,res->{data[0]=res;if(active[0]==0)draw.run();});
            get("stock/workshop",res->{data[2]=res;if(active[0]>=2)draw.run();});
        };
        watchTasks(res->{data[1]=res;if(active[0]==1)draw.run();});
        reload.run();refresh=reload;
        if(!adminView&&!"admin".equals(s(me,"role")))link("Прежние выдачи","","Undo2",()->catalog("return"));
        link("Журнал мастерской","","History",()->journal(0,id));
    }
    abstract ImageView partImage(JSONObject p,int size);
    void workPart(JSONObject p){
        screen("Свободно в мастерской");productHeading(p);
        if(perShelf()&&!s(p,"shelf").isEmpty())note(s(p,"shelf"));
        int part=p.optInt("id");
        TextView amount=type(p.optInt("quantity")+" шт.",42,820,INK);amount.setGravity(17);add(body,amount,20);
        TextView what=type("Свободно в мастерской",16,670,DIM);what.setGravity(17);add(body,what,0);
        TextView reserved=note("");reserved.setVisibility(View.GONE);
        divider(body);
        LinearLayout other=column();add(body,other,0);
        link("История детали","","History",()->journal(part));
        link("Карточка товара","","Package",()->switchLocation(workshopId(),part));
        get("stock/availability/"+part,res->{
            for(JSONObject b:rows(array(res,"locations"))){
                int loc=b.optInt("id"),free=Math.max(0,b.optInt("quantity")-b.optInt("pending"));
                if(loc==workshopId()){
                    amount.setText(free+" шт.");
                    if(b.optInt("pending")>0){
                        reserved.setText("На согласовании · "+b.optInt("pending")+" шт. Не входят в свободный остаток.");
                        reserved.setVisibility(View.VISIBLE);
                    }
                }else if(loc==1||free>0){
                    LinearLayout r=row(s(b,"name"),"Свободно","Warehouse",()->switchLocation(loc,part));
                    r.addView(type(free+" шт.",17,790,INK),r.getChildCount()-1);add(other,r,0);divider(other);
                }
            }
        });
        get("stock/workshop",r->{
            List<JSONObject> open=new ArrayList<>();
            for(JSONObject l:rows(array(r,"lines")))if(l.optInt("part")==part&&l.optInt("remaining")>0)open.add(l);
            if(!open.isEmpty())link("Установка и возврат","","Wrench",()->{
                if(open.size()==1){usage(open.get(0),s(r,"mode"));return;}
                screen("Выберите выдачу");
                for(JSONObject l:open)link(s(l,"origin")+" · "+l.optInt("remaining")+" шт.",
                    "Выдача № "+s(l,"movement")+" · "+s(l,"receiver"),"Package",()->usage(l,s(r,"mode")));
            });
        });
    }
    String taskInfo(JSONObject task){
        String number="№ "+s(task,"number"),who=s(task,"assignee");
        boolean fleet="fleet".equals(s(task,"source"));
        String customer=staff()?s(task,"customerName").trim():"";
        if("rental".equals(s(task,"source")))return "Заявка "+number+(task.optBoolean("onRent",true)?" · Ещё в аренде":" · Техника сдана")+(who.isEmpty()?"":" · "+who);
        String info=fleet?"Парк · "+number:(customer.isEmpty()?"":customer+" · ")+"Обслуживание · "+number;
        if(!who.isEmpty())return info+" · "+who;
        return fleet&&task.isNull("employee")?info+" · Переведён в ремонт":info;
    }
    int taskArt(JSONObject task){
        return task.isNull("employee")&&"service".equals(s(task,"source"))?2:1;
    }
    void taskRow(LinearLayout list,JSONObject task){
        if(list.getChildCount()>0)divider(list);
        LinearLayout row=line(),words=column();row.setMinimumHeight(dp(84));pad(row,1,11);
        ImageView art=art17("work_art",taskArt(task),60);art.setTransitionName("task-art-"+s(task,"source")+s(task,"id"));row.addView(art);row.addView(new Space(this),dp(9),1);
        TextView title=type(vehicleCaption(task),16,790,INK);title.setTag("row-title");words.addView(title);
        if(unseen(task))add(words,type("Новая заявка",13,780,BLUE),4);
        add(words,type(taskInfo(task),14,550,DIM),5);
        if(!s(task,"description").isEmpty()){
            TextView desc=type(s(task,"description"),14,610,INK);desc.setMaxLines(2);desc.setEllipsize(TextUtils.TruncateAt.END);add(words,desc,3);
        }
        flex(row,words);row.addView(symbol("ChevronRight",17,DIM));
        row.setTag("flow:task:"+s(task,"source")+":"+s(task,"id"));press(row,WHITE,12,()->taskDetail(task));add(list,row,0);
    }
    void taskList(boolean claimed){
        screen(claimed?"Текущие ремонты":"Заявки");
        if(staff()&&!claimed)pinCreate("Создать заявку",this::newTask);
        LinearLayout search=line();
        EditText query=searchField("Поиск по технике или номеру");flex(search,query);
        query.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        query.setOnEditorActionListener((v,a,e)->{hideKeys();return true;});
        search.addView(new Space(this),dp(6),1);
        LinearLayout root=(LinearLayout)current;
        search.setPadding(dp(18),0,dp(18),dp(6));search.setVisibility(View.GONE);
        root.addView(search,1,new LinearLayout.LayoutParams(MATCH,WRAP));
        TextView section=heading(claimed?"В работе":"Ожидают механика");section.setTextSize(19);
        ((LinearLayout.LayoutParams)section.getLayoutParams()).topMargin=dp(12);
        LinearLayout list=column();add(body,list,1);
        class Queue {
            JSONArray tasks;
            void render(){
                if(tasks==null)return;
                Runnable settle=flow.reflow(list);
                list.removeAllViews();
                String key=normal(value(query));
                for(JSONObject t:rows(tasks)){
                    if(claimed==t.isNull("employee")||!normal(taskInfo(t)+vehicleCaption(t)+s(t,"description")+s(t,"rentalId")).contains(key))continue;
                    taskRow(list,t);
                }
                if(list.getChildCount()==0)add(list,label(!key.isEmpty()?"Ничего не найдено":
                    claimed?"Нет текущих ремонтов":"Нет ожидающих заявок",16,DIM),10);
                settle.run();
            }
        }
        Queue queue=new Queue();
        search.addView(roundButton("RefreshCw","Обновить",SURFACE,()->{hideKeys();taskRefresh.run();}));
        ImageView toggle=roundButton("Search","Поиск заявок",WHITE,()->{
            boolean opening=search.getVisibility()!=View.VISIBLE;
            ImageView icon=(ImageView)toolbar.getChildAt(toolbar.getChildCount()-1);
            icon.setImageDrawable(symbol(opening?"X":"Search",22,DIM).getDrawable());
            icon.setContentDescription(opening?"Закрыть поиск":"Поиск заявок");
            if(opening){
                search.setVisibility(View.VISIBLE);motion(search,0,-8,160);query.requestFocus();
                query.post(()->{if(query.hasFocus())getSystemService(android.view.inputmethod.InputMethodManager.class).showSoftInput(query,0);});
            }else{
                hideKeys();query.clearFocus();query.setText("");search.setVisibility(View.GONE);
            }
        });
        pad(toggle,13,13);toggle.setColorFilter(DIM);
        toolbar.removeViewAt(toolbar.getChildCount()-1);toolbar.addView(toggle);
        watch(query,queue::render);watchTasks(res->{queue.tasks=array(res,"tasks");queue.render();});
    }
    void takeTask(JSONObject t){
        send("stock/tasks/take",obj("source",s(t,"source"),"id",t.optLong("id")),r->{
                get("stock/tasks",res->{
                    home();taskList(true);
                    for(JSONObject next:rows(array(res,"tasks")))if(taskKey(t).equals(taskKey(next))&&!next.isNull("employee")){
                        taskDetail(next);break;
                    }
                    toast("Заявка принята");
                });
            });
    }
    void taskDetail(JSONObject t){
        boolean fleet="fleet".equals(s(t,"source")),waiting=t.isNull("employee");
        screen(waiting?"Заявка":"Ремонт");
        if(unseen(t)){
            Set<String> seen=new HashSet<>(prefs.getStringSet(seenKey(),Collections.emptySet()));
            seen.add(taskKey(t));prefs.edit().putStringSet(seenKey(),seen).apply();
        }
        int artSize=waiting?150:staff()?122:100;
        ImageView picture=art17("work_art",taskArt(t),artSize);picture.setTransitionName("task-art-"+s(t,"source")+s(t,"id"));add(picture);picture.getLayoutParams().height=dp(artSize+4);
        TextView hero=type(vehicleCaption(t),25,800,INK);hero.setGravity(17);hero.setTag("shared-title");add(hero);
        TextView info=type(taskInfo(t),14,630,DIM);info.setGravity(17);add(body,info,5);
        if(!waiting){
            TextView state=type("В работе",14,730,BLUE);state.setGravity(17);add(body,state,4);
        }
        divider(body);
        if(!s(t,"description").isEmpty()){
            heading("Проблема");add(type(s(t,"description"),16,600,INK));
        }
        if(!t.isNull("rentalId")){
            String who=staff()?s(t,"customerName"):"";
            link("Аренда № "+s(t,"rentalId"),who.isEmpty()?"":(fleet?"Последний арендатор · ":"Клиент · ")+who,"Bike",null);
            if(fleet&&!t.isNull("requestId"))link("Заявка № "+s(t,"requestId"),"Связана с ремонтом","ClipboardList",null);
            if(!fleet)note((t.optBoolean("onRent",true)?"Техника ещё у клиента.":"Техника сдана.")+" Детали можно списать после перевода в ремонт.");
            for(String key:new String[]{"reportedAt","receivedAt","opened"})if(!t.isNull(key)&&(!key.equals("opened")||t.isNull("reportedAt")&&t.isNull("receivedAt"))){
                String date=s(t,key);
                try{date=Instant.parse(date.replace(" ","T").replaceFirst("([+-]\\d{2})$","$1:00")).atZone(ZoneId.of("Europe/Moscow")).format(DateTimeFormatter.ofPattern("dd.MM.yyyy · HH:mm"))+" мск";}catch(Exception ignored){}
                link(key.equals("reportedAt")?"Заявка зарегистрирована":key.equals("receivedAt")?"Приняли технику":"Переведён в ремонт",date,"History",null);
            }
        }
        if(waiting&&!staff()){
            pinAction("Взять в работу","Check",()->takeTask(t));
        }
        if(waiting&&!"rental".equals(s(t,"source"))){
            watchTasks(data->{
                for(JSONObject next:rows(array(data,"tasks")))if(taskKey(t).equals(taskKey(next))){
                    if(!next.isNull("employee")){replace();taskDetail(next);}
                    return;
                }
                back();toast("Заявка уже принята или закрыта");
            });
        }
        if("rental".equals(s(t,"source"))){
            watchTasks(data->{
                for(JSONObject next:rows(array(data,"tasks")))if(!next.isNull("requestId")&&next.optLong("requestId")==t.optLong("id")){
                    if(!"rental".equals(s(next,"source"))||!s(next,"employee").equals(s(t,"employee"))||
                       next.optBoolean("onRent",true)!=t.optBoolean("onRent",true)){replace();taskDetail(next);}
                    return;
                }
            });
        }
        if(!"rental".equals(s(t,"source"))&&(!waiting||!fleet&&staff()))repairSections(t,fleet,waiting);
    }
    void repairSections(JSONObject t,boolean fleet,boolean waiting){
        get("stock/tasks/"+s(t,"source")+"/"+s(t,"id")+"/detail",data->{
            LinearLayout title=line();flex(title,type("Работы",19,800,INK));
            if(data.optBoolean("canPrice")){
                Button more=iconButton("Добавить из прайса","Plus",WHITE,()->pricePicker(t));
                more.setTextSize(13);more.setPadding(dp(4),dp(8),dp(4),dp(8));title.addView(more);
            }
            add(body,title,8);
            JSONArray works=array(data,"works");
            if(works.length()==0)note("Работы ещё не добавлены.");
            for(JSONObject item:rows(works)){
                String detail=s(item,"qty")+" × "+s(item,"price")+" ₽";
                add(body,row(s(item,"name"),item.isNull("price")?s(item,"qty")+" шт.":detail,null,null),0);
            }
            if(!fleet&&data.optBoolean("canPrice")){
                TextView balance=type("",15,740,INK);add(body,balance,4);
                get("service-orders/"+s(t,"id"),res->{
                    JSONObject o=res.optJSONObject("order");
                    if(o!=null)balance.setText("Осталось оплатить · "+s(o.optJSONObject("totals"),"left")+" ₽");
                });
            }
            if(waiting)return;
            heading("В мастерской");
            JSONArray reserved=array(data,"waiting"),review=array(data,"pending");
            if(reserved.length()==0&&review.length()==0)note("Нет деталей, ожидающих установки.");
            for(JSONObject item:rows(reserved))link(s(item,"name"),s(item,"amount")+" шт. · Ожидают установки","Package",null);
            for(JSONObject item:rows(review)){
                link(s(item,"name"),s(item,"amount")+" шт. · На согласовании","History",null);
                if(admin()&&!adminView){
                    LinearLayout options=line();
                    flex(options,soft("Отклонить",()->repairSpend(t,item,"reject",item.optInt("amount"))));
                    flex(options,soft("Подтвердить",()->repairSpend(t,item,"approve",item.optInt("amount"))));
                    add(body,options,4);
                }
            }
            heading("Установлено");
            if(array(data,"installed").length()==0)note("Расход ещё не подтверждён.");
            for(JSONObject item:rows(array(data,"installed")))link(s(item,"name"),s(item,"amount")+" шт.","Wrench",null);

            LinearLayout status=column();add(status);
            String[] last={null};
            taskRefresh=()->fetch("stock/part-requests",null,result->{
                String signature=result.toString();
                if(last[0]!=null&&!last[0].equals(signature)){
                    replace();taskDetail(t);return;
                }
                if(last[0]!=null)return;
                last[0]=signature;
                for(JSONObject item:rows(array(result,"items")))if(s(item,"source").equals(s(t,"source"))&&item.optLong("task")==t.optLong("id")){
                    boolean open="waiting".equals(s(item,"status"));
                    if("issued".equals(s(item,"status")))continue;
                    add(status,row(s(item,"name")+" · "+s(item,"amount")+" шт.",requestState(item),"Package",
                        open&&staff()?()->requestDecision(item):null),0);
                }
            },true,e->{});
            taskRefresh.run();
            LinearLayout actions=column();
            if(!staff())add(actions,iconButton("Запросить со склада","Warehouse",data.optBoolean("canUse")?PALE:BLUE,()->requestPart(t)),0);
            if(data.optBoolean("canUse"))add(actions,iconButton("Выбрать деталь в мастерской","Plus",BLUE,()->pickRepairPart(t,data)),staff()?0:7);
            else if(!staff())note("Расход оформляет директор или администратор.");
            if(actions.getChildCount()>0){divider((LinearLayout)current);pin(actions);}
        });
    }
    void pickRepairPart(JSONObject t,JSONObject data){
        screen("Детали мастерской");
        EditText search=searchField("Название или артикул");add(search);
        LinearLayout list=column();add(list);
        Runnable draw=()->{
            list.removeAllViews();
            for(JSONObject b:rows(array(data,"choices"))){
                if(!normal(s(b,"name")+s(b,"sku")).contains(normal(value(search))))continue;
                String source=b.optBoolean("assigned")?"Для этого ремонта":s(b,"origin");
                String hint=source+" · Выдача № "+s(b,"movement")+" · "+s(b,"quantity")+" шт.";
                add(list,row(s(b,"name"),hint,"Package",()->{
                    screen("Установка детали");heading(s(b,"name"));note(vehicleCaption(t));
                    int max=b.optInt("quantity");note("Можно установить до "+max+" шт.");
                    EditText n=qty(1);
                    String label=!staff()&&"approval".equals(s(data,"mode"))?"Отправить директору":"Подтвердить установку";
                    pinAction(label,"Check",()->{if(valid(n,max))repairSpend(t,b,"use",integer(n));});
                }),0);divider(list);
            }
            if(list.getChildCount()==0)add(list,label(value(search).isEmpty()?
                "Нет свободных деталей по выдачам. Передайте детали в мастерскую и откройте ремонт снова.":"Ничего не найдено",15,DIM),14);
        };
        draw.run();watch(search,draw);
    }
    void repairSpend(JSONObject t,JSONObject b,String op,int n){
        JSONObject data=obj("action",op,"amount",n,"token",token(),"movement",s(b,"movement"),"revision",s(b,"revision"));
        if(op.equals("use"))set(data,"fleet".equals(s(t,"source"))?"job":"service",t.optLong("id"));
        send("stock/workshop/action",data,r->{
            String msg="pending".equals(s(r,"outcome"))?"Отправлено директору":"reject".equals(op)?"Расход отклонён":"Установка подтверждена";
            load(location,()->{home();taskList(true);taskDetail(t);toast(msg);});
        });
    }
    String requestState(JSONObject item){
        switch(s(item,"status")){
            case "issued":return "Выдано в мастерскую";
            case "rejected":return "В выдаче отказано";
            default:return "Ожидает выдачи";
        }
    }
    void requests(){
        screen(staff()?"На выдачу":"Мои запросы");
        LinearLayout list=column();add(list);
        String[] last={null};
        taskRefresh=()->fetch("stock/part-requests",null,result->{
            if(result.toString().equals(last[0]))return;
            last[0]=result.toString();list.removeAllViews();
            for(JSONObject item:rows(array(result,"items"))){
                boolean open="waiting".equals(s(item,"status"));
                if(staff()&&!open)continue;
                add(list,row(s(item,"name")+" · "+s(item,"amount")+" шт.",s(item,"vehicle")+" · "+(staff()?s(item,"mechanic"):requestState(item)),
                    "Package",open&&staff()?()->requestDecision(item):null),0);divider(list);
            }
            if(list.getChildCount()==0)add(list,type("Нет запросов на выдачу",16,600,DIM),12);
        },last[0]!=null,e->error(e.getMessage()));
        taskRefresh.run();
    }
    void requestDecision(JSONObject item){
        screen("Выдача в мастерскую");heading(s(item,"name"));note(s(item,"sku"));
        heading(s(item,"amount")+" шт.").setTextSize(34);
        link(s(item,"vehicle"),"Ремонт · "+s(item,"task"),"Bike",null);
        link(s(item,"mechanic"),"Запросил деталь","Wrench",null);
        link(name(1),"В наличии · "+s(item,"available")+" шт.","Warehouse",null);
        Consumer<Boolean> decide=approve->send("stock/part-requests/decision",obj("id",item.optLong("id"),"approve",approve),result->{
            load(location,()->{home();requests();toast(approve?"Выдано в мастерскую":"Запрос отклонён");});
        });
        action("Отклонить",()->confirm("Отклонить запрос?",s(item,"name"),"Отклонить",()->decide.accept(false)));
        if(item.optInt("available")>=item.optInt("amount"))pinAction("Выдать "+s(item,"amount")+" шт.","Check",()->decide.accept(true));
        else note("На складе недостаточно деталей.");
    }
    void requestPart(JSONObject t){
        screen("Запросить со склада");heading(name(1));
        EditText search=searchField("Название, артикул или ячейка");add(search);
        LinearLayout list=column();add(list);
        get("stock?location=1",data->{
            Runnable render=()->{
                list.removeAllViews();
                for(JSONObject p:rows(array(data,"items")))if(p.optInt("quantity")>0&&normal(s(p,"name")+codes(p)+s(p,"shelf")).contains(normal(value(search)))){
                    LinearLayout r=row(s(p,"name"),s(p,"sku")+" · "+s(p,"quantity")+" шт.",null,()->{
                        screen("Запрос детали");productHeading(p);note(vehicleCaption(t));
                        EditText n=qty(1);String key=token();
                        pinAction("Запросить выдачу","Check",()->{
                            if(valid(n,p.optInt("quantity")))send("stock/part-requests",obj("source",s(t,"source"),"task",t.optLong("id"),
                                "part",p.optLong("id"),"amount",integer(n),"token",key),res->{
                                    home();taskList(true);taskDetail(t);toast("Запрос отправлен");
                                });
                        });
                    });
                    r.addView(partImage(p,50),0);add(list,r,0);divider(list);
                }
                if(list.getChildCount()==0)add(list,type("Нет подходящих деталей в наличии",15,600,DIM),10);
            };
            watch(search,render);render.run();
        });
    }
    void pricePicker(JSONObject t){
        if(!staff())return;
        screen("Прайс работ");heading(s(t,"vehicle"));
        get("price-list?kind=service",data->{
            EditText q=searchField("Найти работу");add(q);LinearLayout list=column();add(list);
            LinearLayout cost=line();flex(cost,type("К оплате",19,780,INK));TextView total=type("0 ₽",19,800,INK);cost.addView(total);add(body,cost,16);
            Map<Long,Integer> quantities=new LinkedHashMap<>();Map<Long,JSONObject> byId=new LinkedHashMap<>();
            Button submit=iconButton("Сохранить работы","Check",BLUE,()->{});pin(submit);boolean[] unknown={false};
            Runnable sum=()->{
                double value=0;boolean any=false;
                for(Map.Entry<Long,Integer> e:quantities.entrySet()){value+=e.getValue()*byId.get(e.getKey()).optDouble("priceA",0);any|=e.getValue()>0;}
                total.setText(new java.text.DecimalFormat("#,##0.##").format(value)+" ₽");submit.setEnabled(any&&!unknown[0]);submit.setAlpha(any&&!unknown[0]?1f:.46f);
            };
            Runnable render=()->{
                list.removeAllViews();
                for(JSONObject g:rows(array(data,"groups")))for(JSONObject p:rows(array(g,"items"))){
                    if(!normal(s(p,"name")+s(g,"name")).contains(normal(value(q)))||p.isNull("priceA"))continue;
                    long id=p.optLong("id");byId.put(id,p);
                    LinearLayout r=line(),words=column();words.addView(type(s(p,"name"),15,800,INK));words.addView(type(s(p,"priceA")+" ₽",13,560,DIM));flex(r,words);pad(r,0,9);
                    TextView n=type(""+quantities.getOrDefault(id,0),16,800,INK);n.setGravity(17);
                    IntConsumer adjust=diff->{int value=Math.max(0,Math.min(99,quantities.getOrDefault(id,0)+diff));
                        quantities.put(id,value);n.setText(""+value);motion(n,0,diff*5,130);sum.run();};
                    r.addView(roundButton("Minus","Убрать "+s(p,"name"),PALE,()->adjust.accept(-1)));
                    r.addView(n,dp(38),dp(44));r.addView(roundButton("Plus","Добавить "+s(p,"name"),PALE,()->adjust.accept(1)));
                    add(list,r,0);divider(list);
                }
                if(list.getChildCount()==0)add(list,label("Нет работ с указанной ценой",16,DIM),10);
            };
            class Post {
                void next(){
                    for(Map.Entry<Long,Integer> e:quantities.entrySet())if(e.getValue()>0){
                        long id=e.getKey();JSONObject item=byId.get(id);
                        JSONObject line=obj("kind","work","priceItemId",id,"name",s(item,"name"),"qty",e.getValue());
                        boolean fleet="fleet".equals(s(t,"source"));
                        if(fleet)line=obj("priceId",id,"qty",e.getValue(),"token",token());
                        fetch(fleet?"stock/tasks/fleet/"+s(t,"id")+"/work":"service-orders/"+s(t,"id")+"/items",line,r->{quantities.put(id,0);next();},false,f->{
                            render.run();sum.run();if(f.status==0){unknown[0]=true;submit.setEnabled(false);error("Связь прервалась. Проверьте уже добавленные работы в заказе перед повтором.");}
                            else error(f.getMessage());
                        });return;
                    }
                    home();taskList(!t.isNull("employee"));taskDetail(t);toast("Работы добавлены");
                }
            }
            submit.setOnClickListener(v->{if(!busy&&staff()&&!unknown[0])new Post().next();});
            watch(q,render);render.run();sum.run();
        });
    }
    String vehicleCaption(JSONObject r){
        return s(r,"vehicle")+(r.isNull("slot")?"":" · № "+s(r,"slot"));
    }
    void newTask(){
        if(!staff())return;
        screen("Новая заявка");
        get("service-orders/clients",data->{
            ArrayList<JSONObject> clients=rows(array(data,"clients"));
            List<String> names=new ArrayList<>();names.add("Выберите клиента");
            for(JSONObject u:clients)names.add(s(u,"name")+" · "+s(u,"phone"));
            LinearLayout form=body,internal=column(),external=column(),machines=column(),manual=column();
            body=internal;Spinner client=select("Клиент",names,clients.size()==1?1:0);add(machines);
            body=external;EditText person=field("Имя","");
            body=manual;EditText vehicle=field("Название техники","");vehicle.setHint("Например, Honda Dio");body=form;
            class Intake {
                boolean outside=clients.isEmpty(),loading,failed;
                int seq;
                JSONObject selected,rental;
                String key=token();
                void render(){
                    internal.setVisibility(outside?8:0);external.setVisibility(outside?0:8);
                    manual.setVisibility(outside||selected!=null&&!loading&&!failed&&rental==null?0:8);
                }
                void chooseClient(int position){
                    int ticket=++seq;machines.removeAllViews();rental=null;failed=false;key=token();
                    selected=position>0?clients.get(position-1):null;loading=selected!=null;
                    render();if(!loading)return;
                    fetch("stock/tasks/rentals/"+s(selected,"id"),null,r->{
                        if(ticket!=seq)return;loading=false;
                        List<JSONObject> rentals=rows(array(r,"rentals"));
                        if(rentals.isEmpty()){
                            add(machines,type("Нет действующей аренды. Укажите технику клиента.",14,550,DIM),5);
                        }else{
                            List<String> choices=new ArrayList<>();
                            for(JSONObject entry:rentals)choices.add(vehicleCaption(entry)+" · аренда № "+s(entry,"id"));
                            choices.add("Собственная техника клиента");
                            LinearLayout old=body;body=machines;
                            Spinner bike=select("Техника",choices,0);body=old;
                            TextView status=type("",14,550,DIM);add(machines,status,8);
                            rental=rentals.get(0);
                            bike.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                                public void onNothingSelected(AdapterView<?> v){}
                                public void onItemSelected(AdapterView<?> v,View child,int i,long id){
                                    if(ticket!=seq)return;
                                    rental=i<rentals.size()?rentals.get(i):null;key=token();render();
                                    status.setVisibility(rental==null?8:0);
                                    if(rental!=null)status.setText(rental.isNull("requestId")?
                                        "До сдачи или замены техника останется в аренде.":"Уже есть заявка № "+s(rental,"requestId"));
                                }
                            });
                        }
                        render();motion(machines,0,6,165);
                    },false,e->{
                        if(ticket!=seq)return;
                        loading=false;failed=true;render();add(machines,label(e.getMessage(),14,RED),4);
                        add(machines,soft("Загрузить аренду ещё раз",()->chooseClient(position)),6);
                    });
                }
            }
            Intake f=new Intake();
            if(!clients.isEmpty())add(segments(new String[]{"Клиент из CRM","Сторонний"},0,i->{
                f.outside=i==1;f.render();motion(f.outside?external:internal,0,5,160);
            }));
            add(internal);add(external);add(manual);f.render();
            client.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                public void onNothingSelected(AdapterView<?> v){}
                public void onItemSelected(AdapterView<?> v,View child,int i,long id){f.chooseClient(i);}
            });
            EditText reason=field("Проблема","",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
            reason.setHint("Что нужно проверить или устранить");reason.setMinLines(3);reason.setGravity(Gravity.TOP|Gravity.START);
            watch(reason,()->f.key=token());
            pinCreate("Создать заявку",()->{
                JSONObject u=f.outside?null:f.selected;
                if(!f.outside&&(u==null||f.loading||f.failed)){error("Выберите клиента и дождитесь загрузки аренды");return;}
                String complaint=value(reason);
                if(complaint.length()>2000){error("Описание до 2000 символов");return;}
                Consumer<JSONObject> done=r->{home();taskList(false);toast("Заявка создана");};
                if(!f.outside&&f.rental!=null){
                    if(!f.rental.isNull("requestId")){error("Уже есть заявка № "+s(f.rental,"requestId"));return;}
                    if(complaint.isEmpty()){error("Опишите проблему с техникой");reason.requestFocus();return;}
                    send("stock/tasks/rental",obj("token",f.key,"client",u.optLong("id"),"rental",f.rental.optLong("id"),
                        "scooter",f.rental.optLong("scooterId"),"complaint",complaint),done);return;
                }
                String name=u==null?value(person):s(u,"name");
                if(name.isEmpty()||value(vehicle).isEmpty()||name.length()>200||value(vehicle).length()>200){error("Проверьте имя и технику, до 200 символов");return;}
                JSONObject payload=obj("customerName",name,"vehicle",value(vehicle),"complaint",complaint);
                if(u!=null){set(payload,"clientId",u.optLong("id"));set(payload,"customerPhone",s(u,"phone"));}
                send("service-orders",payload,done);
            });
        });
    }
    List<JSONObject> orderedLocations(){
        List<JSONObject> places=rows(array(db,"locations"));
        places.sort(Comparator.comparingInt(l->l.optInt("id")==1?0:l.optBoolean("workshop")?1:2));
        return places;
    }
    void pinCreate(String label,Runnable click){pinAction(label,"Plus",click);}
    void locations(int pid){
        screen("Склады");
        if(admin())pinCreate("Добавить склад",()->editLocation(null,pid));
        List<JSONObject> all=orderedLocations();
        for(JSONObject l:all){
            int id=l.optInt("id");LinearLayout row=line(),inside=line(),word=column();
            if(l!=all.get(0))divider(body);
            pad(inside,4,10);inside.setMinimumHeight(dp(92));
            inside.addView(art17("work_art",l.optInt("avatar",3),66));inside.addView(new Space(this),dp(8),1);
            TextView title=type(s(l,"name"),17,790,INK);title.setTag("row-title");word.addView(title);
            String desc=id==1?"Приём товара":l.optBoolean("workshop")?"Ремонт техники":"";
            if(!desc.isEmpty())add(word,type(desc,14,560,DIM),4);
            flex(inside,word);press(inside,WHITE,12,()->switchLocation(id,pid));flex(row,inside);
            if(admin()){
                ImageView edit=roundButton("Pencil","Изменить "+s(l,"name"),WHITE,()->editLocation(l,pid));
                edit.setColorFilter(DIM);pad(edit,13,13);row.addView(edit);
            }
            add(body,row,0);
        }
    }
    void switchLocation(int id,int pid){load(id,()->{home();if(pid!=0)card(pid);});}
    void suppliers(Consumer<JSONObject> picked){
        screen("Поставщики");EditText q=searchField("Найти поставщика");add(q);
        pin(button("Добавить поставщика",BLUE,()->supplier(null,picked)));
        LinearLayout list=column();add(list);
        Runnable run=()->{
            list.removeAllViews();
            for(JSONObject x:rows(array(db,"suppliers")))if(normal(s(x,"name")).contains(normal(value(q))))
                add(list,row(s(x,"name"),x.optBoolean("hidden")?"Скрыт":"","Truck",()->supplier(x,picked)),6);
        };watch(q,run);refresh=run;run.run();
    }
    void supplier(JSONObject x,Consumer<JSONObject> picked){
        screen(x==null?"Новый поставщик":"Поставщик");
        EditText name=field("Название",s(x,"name"));Switch hide=x==null?null:check("Скрыть из выбора",x.optBoolean("hidden"));
        primary("Сохранить",()->{
            JSONObject data=obj("name",value(name));
            if(x!=null){set(data,"id",s(x,"id"));set(data,"version",x.optInt("version"));set(data,"hidden",hide.isChecked());}
            send("stock/suppliers",data,r->load(location,()->{back();if(picked!=null){back();picked.accept(r);}}));
        });
    }
    static String title(String k){
        switch(k){
            case "receive":return "Приход";case "issue":return "Выдача";case "return":return "Возврат";
            case "transfer":return "Перемещение";case "create":return "Создание";
            case "transfer_out":return "Перемещение со склада";case "transfer_in":return "Перемещение на склад";
            case "workshop_out":return "Из мастерской";case "workshop_in":return "В мастерскую";
            case "doc_in":return "Поступление по документу";case "doc_out":return "Расход по документу";
            case "basket":return "В набор";default:return "Товары";
        }
    }
    void find(String value,String op){
        String key=normal(value);if(key.isEmpty())return;
        for(JSONObject p:rows(array(db,"items")))if(normal(s(p,"sku")).equals(key)||normal(s(p,"barcode")).equals(key)){
            open(p,op);return;
        }
        screen("Товар не найден");heading(value);note("Такого кода нет в каталоге");
        if(staff())primary("Добавить товар",()->product(null,value));
        action("Сканировать снова",()->scan(x->find(x,op)));
        action("Ввести вручную",()->manual(x->find(x,op)));
    }
    void open(JSONObject p,String op){
        if(op.isEmpty())card(p.optInt("id"));else move(p,op);
    }
    void gesture(View row,JSONObject p){
        if(!admin())return;
        Runnable menu=()->new AlertDialog.Builder(this).setTitle(s(p,"name")).setItems(new String[]{"Открыть","Редактировать","Переместить","Удалить"},(d,i)->{
            if(i==0)card(p.optInt("id"));if(i==1)product(p,"");if(i==2)move(p,"transfer");if(i==3)archive(p);
        }).show();
        row.setOnLongClickListener(v->{menu.run();return true;});
        row.setOnTouchListener(new View.OnTouchListener(){
            float x,y;boolean sideways;
            public boolean onTouch(View v,MotionEvent e){
                float dx=e.getRawX()-x,dy=e.getRawY()-y;
                switch(e.getActionMasked()){
                    case 0:x=e.getRawX();y=e.getRawY();sideways=false;break;
                    case 2:
                        if(!sideways&&Math.abs(dx)>dp(12)&&Math.abs(dx)>Math.abs(dy)*2){
                            sideways=true;v.cancelLongPress();v.getParent().requestDisallowInterceptTouchEvent(true);
                        }
                        if(sideways){v.setPressed(false);v.setTranslationX(Math.signum(dx)*Math.min(dp(54),Math.abs(dx)*.6f));return true;}break;
                    case 1:case 3:
                        if(sideways){v.animate().translationX(0).setDuration(160).start();if(e.getActionMasked()==1&&Math.abs(dx)>dp(42))menu.run();return true;}
                }return false;
            }
        });
    }
    Dialog filterDialog;
    void slideSheet(Dialog dialog,View header){
        boolean animate=android.animation.ValueAnimator.areAnimatorsEnabled();
        View panel=dialog.getWindow().getDecorView();
        if(animate)panel.setTranslationY(getResources().getDisplayMetrics().heightPixels);
        if(animate)panel.post(()->{
            if(!dialog.isShowing()||!panel.isAttachedToWindow())return;
            panel.setTranslationY(panel.getHeight()+dp(24));
            panel.animate().translationY(0).setDuration(288)
                .setInterpolator(new android.view.animation.PathInterpolator(.22f,.77f,.2f,1)).start();
        });
        header.setOnTouchListener(new View.OnTouchListener(){
            float origin;long began;
            public boolean onTouch(View v,MotionEvent e){
                if(e.getActionMasked()==MotionEvent.ACTION_DOWN){
                    panel.animate().cancel();origin=e.getRawY()-panel.getTranslationY();began=e.getEventTime();return true;
                }
                float y=Math.max(0,e.getRawY()-origin);
                if(e.getActionMasked()==MotionEvent.ACTION_MOVE)panel.setTranslationY(y);
                if(e.getActionMasked()==MotionEvent.ACTION_UP||e.getActionMasked()==MotionEvent.ACTION_CANCEL){
                    if(e.getActionMasked()==MotionEvent.ACTION_UP&&(y>panel.getHeight()*.24f||y>dp(40)&&e.getEventTime()-began<220))
                        dialog.dismiss();
                    else panel.animate().translationY(0).setDuration(215)
                        .setInterpolator(new android.view.animation.PathInterpolator(.27f,.75f,.12f,1)).start();
                }
                return true;
            }
        });
    }
    Dialog bottomSheet(){
        return new Dialog(this,android.R.style.Theme_Material_Light_Dialog_NoActionBar){
            boolean closing;
            public void dismiss(){
                if(!isShowing()||!android.animation.ValueAnimator.areAnimatorsEnabled()||Terminal.this.isDestroyed()){super.dismiss();return;}
                if(closing)return;closing=true;
                View panel=getWindow().getDecorView();
                int travel=panel.getHeight()+dp(24);
                long duration=Math.max(90,Math.round(225*(1-panel.getTranslationY()/travel)));
                panel.animate().translationY(travel).setDuration(duration)
                    .setInterpolator(new android.view.animation.PathInterpolator(.37f,0,.65f,.45f)).withEndAction(this::finishClose).start();
            }
            void finishClose(){if(!Terminal.this.isDestroyed())super.dismiss();}
        };
    }
    void catalog(String op){catalog(op,"");}
    void catalog(String op,String group){
        boolean receive=op.equals("receive");
        if(receive&&location!=1){load(1,()->{home();catalog(op,group);});return;}
        screen(receive?"Добавить товар":op.equals("issue")?(staff()?"Выдать в мастерскую":"Взять в мастерскую"):op.isEmpty()?"Все товары":title(op));
        topAction("Menu","Меню",()->menu(toolbar));
        if(receive&&!admin()&&staff()){replace();product(null,"");return;}
        if(receive){
            LinearLayout loc=row(name(location),"Склад поступления","Warehouse",null);round(loc,SURFACE,18);pad(loc,11,6);add(loc);
            primary("Создать новый товар",()->product(null,""));heading("Пополнить остаток");
        }
        TextView count=type("",13,620,DIM);
        if(!receive){LinearLayout above=line();above.addView(symbol("Warehouse",18,INK));flex(above,type(name(location),14,720,INK));above.addView(count);add(above);}
        LinearLayout search=line(),filter=column();add(search);
        ImageView filters=roundButton("SlidersHorizontal","Фильтры",SURFACE,()->{});search.addView(filters,dp(46),dp(46));
        EditText q=searchField(receive?"Название, артикул или код":"Товар, код, ячейка");q.setTag("search");
        if(getResources().getConfiguration().screenWidthDp<360){q.setHint("Товар или код");q.setTextSize(14);}q.setPadding(dp(10),0,dp(8),0);flex(search,q);
        ImageView scan=symbol("ScanBarcode",24,BLUE);scan.setContentDescription("Сканировать");scan.setPadding(dp(11),dp(11),dp(11),dp(11));tap(scan,PALE,()->scan(x->find(x,op)));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(48),dp(50));lp.leftMargin=dp(6);search.addView(scan,lp);
        Button active=soft("",()->{});add(active);active.setVisibility(8);
        ImageView selectedMark=null;
        if(!group.isEmpty()){
            ImageView mark=categoryArt(group,31);
            mark.setTransitionName("category-"+group);selectedMark=mark;
            if(toolbar.getChildAt(1) instanceof TextView){
                TextView text=(TextView)toolbar.getChildAt(1);
                toolbar.removeView(text);LinearLayout groupTitle=line();groupTitle.setGravity(Gravity.CENTER);
                groupTitle.addView(mark);groupTitle.addView(text,new LinearLayout.LayoutParams(WRAP,WRAP));
                toolbar.addView(groupTitle,1,new LinearLayout.LayoutParams(0,WRAP,1));
            }
        }
        String[] category={group},draft={group};active.setText(group+"   ×");active.setVisibility(group.isEmpty()?8:0);
        Map<String,LinearLayout> tiles=new LinkedHashMap<>();
        Set<String> names=new LinkedHashSet<>();names.add("");
        for(JSONObject p:rows(array(db,"items")))if(!s(p,"category").isEmpty()&&(!shop()||p.optInt("quantity")>0))names.add(s(p,"category"));
        LinearLayout strip=null;int index=0;
        LinearLayout categoryBar=line();flex(categoryBar,type("Категория",16,780,INK));
        TextView clear=type("Сбросить",14,700,BLUE);clear.setGravity(17);clear.setMinimumHeight(dp(44));press(clear,WHITE,12,()->tiles.get("").performClick());categoryBar.addView(clear);filter.addView(categoryBar,0);
        Runnable[] repaint={()->{}};
        final ImageView mark=selectedMark;
        Consumer<String> choose=c->{
            if(mark!=null)mark.setVisibility(c.equals(group)?0:8);
            category[0]=c;active.setText(c+"   ×");active.setVisibility(c.isEmpty()?8:0);repaint[0].run();};
        active.setOnClickListener(v->choose.accept(""));
        for(String c:names){
            if(index++%3==0){strip=line();add(filter,strip,6);}
            LinearLayout tile=column();tile.setGravity(Gravity.CENTER);tile.setPadding(dp(3),dp(6),dp(3),dp(6));
            tile.addView(categoryArt(c,50));TextView txt=label(c.isEmpty()?"Все":c,13,INK);txt.setGravity(Gravity.CENTER);tile.addView(txt);
            tiles.put(c,tile);
            tap(tile,SURFACE,()->{
                draft[0]=c;
                for(Map.Entry<String,LinearLayout> e:tiles.entrySet()){
                    boolean selected=e.getKey().equals(c);e.getValue().setSelected(selected);
                    e.getValue().setBackground(Dashboard.shape(selected?PALE:SURFACE,dp(14)));
                }
                if(android.animation.ValueAnimator.areAnimatorsEnabled()){
                    View pic=tile.getChildAt(0);pic.animate().cancel();
                    pic.animate().scaleX(.88f).scaleY(.88f).setDuration(72).withEndAction(()->pic.animate().scaleX(1).scaleY(1).setDuration(120).start()).start();
                }
            });flex(strip,tile);
        }
        while(strip!=null&&strip.getChildCount()<3)flex(strip,new Space(this));
        filter.setPadding(0,0,0,dp(10));
        LinearLayout parent=body;body=filter;
        boolean[] grid={prefs.getBoolean("grid",false)};
        boolean[] draftGrid={grid[0]};
        heading("Карточки");Rail layout=segments(new String[]{"Сетка","Список"},grid[0]?0:1,i->draftGrid[0]=i==0);add(layout);
        Spinner order=select("Сортировка",Arrays.asList("По умолчанию","По названию","Код","Сначала мало","Сначала много"),0),
            stock=select("Наличие",Arrays.asList("Весь справочник","Свободные детали","Нет в наличии","У меня"),op.equals("return")?3:(shop()||op.equals("issue"))?1:0),
            field=select("Где искать",Arrays.asList("Везде","Название","Код"),0);
        Switch phrase=check("Фраза целиком",false);
        action("Сбросить",()->{field.setSelection(0);stock.setSelection(0);order.setSelection(0);phrase.setChecked(false);tiles.get("").performClick();});
        body=parent;
        int[] applied={0,stock.getSelectedItemPosition(),0,0};
        filters.setOnClickListener(v->{
            hideKeys();
            Dialog sheet=bottomSheet();
            filterDialog=sheet;
            LinearLayout frame=column();frame.setBackground(Dashboard.shape(WHITE,dp(24)));frame.setPadding(dp(16),dp(12),dp(16),dp(14));
            LinearLayout bar=line();TextView h=label("Фильтры",21,INK);h.setTypeface(face(800));flex(bar,h);
            bar.addView(roundButton("X","Закрыть",SURFACE,sheet::dismiss));
            frame.addView(bar,MATCH,WRAP);
            if(filter.getParent()!=null)((ViewGroup)filter.getParent()).removeView(filter);
            ScrollView wrap=new ScrollView(this);wrap.addView(filter,MATCH,WRAP);
            frame.addView(wrap,new LinearLayout.LayoutParams(MATCH,0,1));
            draftGrid[0]=grid[0];layout.select(grid[0]?0:1,false);
            field.setSelection(applied[0]);stock.setSelection(applied[1]);order.setSelection(applied[2]);phrase.setChecked(applied[3]==1);
            tiles.get(tiles.containsKey(category[0])?category[0]:"").performClick();
            add(frame,button("Показать товары",BLUE,()->{
                applied[0]=field.getSelectedItemPosition();applied[1]=stock.getSelectedItemPosition();applied[2]=order.getSelectedItemPosition();applied[3]=phrase.isChecked()?1:0;
                grid[0]=draftGrid[0];prefs.edit().putBoolean("grid",grid[0]).apply();choose.accept(draft[0]);sheet.dismiss();
            }),8);
            sheet.setContentView(frame);Window window=sheet.getWindow();
            window.setGravity(Gravity.BOTTOM);window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));window.setWindowAnimations(0);
            sheet.setOnDismissListener(x->{if(filterDialog==sheet)filterDialog=null;});
            sheet.show();window.setLayout(Math.min(shell.getWidth(),dp(510)),(int)(shell.getHeight()*.87));
            slideSheet(sheet,bar);
        });
        if(!shop()&&(!staff()||op.equals("issue")))action("Набор деталей",this::basket);
        LinearLayout list=column();add(list);int[] limit={50};
        refresh=()->{
            List<JSONObject> matches=rows(array(db,"items"));
            int f=applied[0],mode=applied[1];
            String[] words=applied[3]==1?new String[]{value(q)}:value(q).split("\\s+");
            matches.removeIf(p->{
                if(!category[0].isEmpty()&&!category[0].equals(s(p,"category")))return true;
                String data=normal((f==0?shelf(p)+" ":"")+(f==2?"":s(p,"name"))+" "+(f==1?"":s(p,"sku")+" "+s(p,"barcode")));
                for(String w:words)if(!data.contains(normal(w)))return true;
                return mode==1&&p.optInt("quantity")==0||mode==2&&p.optInt("quantity")>0||mode==3&&p.optInt("held")==0;
            });
            int sort=applied[2];
            if(sort!=0)matches.sort((a,b)->sort<3?s(a,sort==1?"name":"sku").compareToIgnoreCase(s(b,sort==1?"name":"sku")):
                Integer.compare(a.optInt("quantity"),b.optInt("quantity"))*(sort==3?1:-1));
            Runnable settle=flow.reflow(list);count.setText(matches.size()+" поз.");list.removeAllViews();
            LinearLayout gridRow=null;int idx=0;
            for(JSONObject p:matches.subList(0,Math.min(matches.size(),limit[0]))){
                if(grid[0]&&idx++%2==0){gridRow=line();add(list,gridRow,7);}
                productRow(grid[0]?gridRow:list,p,op);
            }
            if(gridRow!=null&&gridRow.getChildCount()==1)flex(gridRow,new Space(this));
            if(matches.isEmpty())add(list,label("Товар не найден",18,DIM),5);
            if(matches.size()>limit[0])add(list,soft("Ещё",()->{limit[0]+=50;refresh.run();}),6);
            settle.run();
        };
        Runnable draw=refresh;repaint[0]=draw;
        for(Spinner sp:new Spinner[]{field,stock,order})sp.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onNothingSelected(AdapterView<?> v){}
            public void onItemSelected(AdapterView<?> v,View child,int i,long id){if(list.isAttachedToWindow()&&filterDialog==null)draw.run();}
        });
        watch(q,draw);draw.run();
    }
    private final android.util.LruCache<String,Bitmap> images=new android.util.LruCache<String,Bitmap>(16*1024*1024){
        protected int sizeOf(String key,Bitmap image){return image.getAllocationByteCount();}
    };
    void paintImage(ImageView v,Bitmap picture){
        if(v.getTag()!=null||picture==null)return;
        v.setPadding(0,0,0,0);v.clearColorFilter();v.setScaleType(ImageView.ScaleType.CENTER_CROP);
        v.setImageBitmap(picture);v.setVisibility(0);
    }
    void image(JSONObject p,ImageView view){
        if(p==null||!p.optBoolean("has_photo"))return;
        String key=owner()+"."+p.optInt("id")+"."+s(p,"detail_version");
        Bitmap hit=images.get(key);if(hit!=null){paintImage(view,hit);return;}
        fetch("stock/photo/"+p.optInt("id"),null,r->{
            byte[] data=(byte[])r.opt("jpeg");if(data==null)return;
            Bitmap picture=BitmapFactory.decodeByteArray(data,0,data.length);
            if(picture!=null){images.put(key,picture);paintImage(view,picture);}
        },true,null);
    }
    ImageView preview(){
        ImageView v=new ImageView(this);v.setAdjustViewBounds(true);v.setMaxHeight(dp(240));v.setVisibility(8);add(v);return v;
    }
    void card(int id){
        JSONObject p=part(id);if(p==null){toast("Товар в архиве");return;}
        if(current.findViewWithTag("part-"+id)!=null)anchor="part-"+id;
        screen("Карточка товара");hero(p);
        if(admin())topAction("Pencil","Редактировать",()->product(p,""));
        if((!shelf(p).isEmpty()||admin())&&(location==1||perShelf()))link(shelf(p).isEmpty()?"Указать место хранения":shelf(p),name(location),"Layers",admin()?()->desk("address",id):null);
        if(p.optInt("held")!=0)note("Выдано вам без возврата · "+p.optInt("held")+" шт."+(admin()?" на руках":" в мастерской"));
        if(!s(p,"description").isEmpty())note(s(p,"description"));
        JSONObject supplier=by(array(db,"suppliers"),"id",s(p,"supplier_ref"));if(supplier!=null)note("Поставщик · "+s(supplier,"name"));
        LinearLayout places=line();flex(places,type("По складам",19,800,INK));
        TextView history=type("История товара",13,740,BLUE);history.setMinHeight(dp(44));history.setGravity(17);press(history,WHITE,14,()->journal(id));places.addView(history);add(places);
        LinearLayout balances=column();add(body,balances,0);
        get("stock/availability/"+id,res->{List<JSONObject> ordered=rows(array(res,"locations"));ordered.sort(Comparator.comparingInt(l->l.optInt("id")==location?0:l.optInt("quantity")>0?1:2));for(JSONObject l:ordered){
            int loc=l.optInt("id");LinearLayout r=row(s(l,"name"),"","Warehouse",()->switchLocation(loc,id));
            r.addView(type(s(l,"quantity")+" шт.",15,790,INK),r.getChildCount()-1);add(balances,r,0);divider(balances);
        }});
        LinearLayout actions=line();
        if(admin()){
            if(location==1){actions.addView(roundButton("PackagePlus","Добавить товар",SURFACE,()->move(p,"receive")));actions.addView(new Space(this),dp(6),1);}
            actions.addView(roundButton("ArrowLeftRight","Переместить",SURFACE,()->move(p,"transfer")));
        }
        if(canIssue())flex(actions,button(staff()?"Выдать":"Взять в мастерскую",BLUE,()->handoff(p)));
        else flex(actions,button("Мастерская",BLUE,this::workshop));
        pin(actions);
        if(!shop())link("Добавить в набор","","ShoppingBasket",()->move(p,"basket"));
        if(p.optInt("held")>0)action("Вернуть",()->move(p,"return"));
        link("Мастерская и ремонты","","Wrench",this::workshop);
        if(admin()){
            link("Поля, цены и метки","","Tag",()->desk("item",id));
        }
        if(staff())link(admin()?"Удалить":"Запросить удаление","","Trash2",()->archive(p));
        refresh=()->{
            if(part(id)==null){home();return;}
            int y=scroll.getScrollY();replace();card(id);ScrollView sc=scroll;sc.post(()->sc.scrollTo(0,y));
        };
    }
    void archive(JSONObject p){
        int id=p.optInt("id");screen("Удаление товара");
        get("stock/deletions?part="+id,data->{
            JSONObject item=array(data,"items").optJSONObject(0);
            if(item==null){note("Товар недоступен");return;}
            deletionDetails(item);
        });
    }
    void deletions(){
        screen("Удаление товаров");
        LinearLayout list=column();add(list);
        String[] last={null};
        taskRefresh=()->fetch("stock/deletions",null,data->{
            if(data.toString().equals(last[0]))return;
            last[0]=data.toString();list.removeAllViews();
            for(String status:new String[]{"waiting","deleted"}){
                int n=0;
                for(JSONObject item:rows(array(data,"items")))if(status.equals(s(item,"status"))){
                    if(n++==0)add(list,type(status.equals("waiting")?"На подтверждение":"Можно восстановить",19,800,INK),14);
                    JSONObject product=obj("id",item.optInt("part"),"name",s(item,"name"),"sku",s(item,"sku"),
                        "detail_version",s(item,"detail_version"),"has_photo",item.optBoolean("has_photo"));
                    LinearLayout r=row(s(item,"name"),s(item,"total")+" шт. · "+s(item,"reason"),null,()->archive(product));
                    r.addView(partImage(product,54),0);add(list,r,0);divider(list);
                }
            }
            if(list.getChildCount()==0)add(list,label("Нет запросов или удалённых товаров",16,DIM),14);
        },last[0]!=null,e->error(e.getMessage()));
        taskRefresh.run();
    }
    void deletionDetails(JSONObject item){
        int id=item.optInt("part");boolean deleted="deleted".equals(s(item,"status")),pending="waiting".equals(s(item,"status"));
        JSONObject product=obj("id",id,"name",s(item,"name"),"sku",s(item,"sku"),"has_photo",item.optBoolean("has_photo"),"detail_version",s(item,"detail_version"));
        productHeading(product);divider(body);
        TextView amount=type(s(item,"total")+" шт.",40,820,INK);amount.setGravity(17);add(body,amount,16);
        TextView title=type(deleted?"Будет восстановлено":"Остаток на складах",15,650,DIM);title.setGravity(17);add(body,title,1);
        for(JSONObject b:rows(array(item,"balances"))){
            LinearLayout row=row(s(b,"name"),"","Warehouse",null);
            row.addView(type(s(b,"quantity")+" шт.",16,800,INK));add(body,row,0);divider(body);
        }
        EditText reason=pending||deleted?null:field("Причина удаления","",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        if(reason!=null){reason.setMinLines(2);reason.setHint("Почему товар нужно удалить?");}
        else {heading("Причина удаления");add(type(s(item,"reason"),16,650,INK));note("Указал · "+s(item,"author"));}
        Consumer<String> submit=op->{
            JSONObject data=obj("action",op,"part",id,"revision",s(item,"revision"));
            if(!item.isNull("id"))set(data,"id",item.optLong("id"));
            if(reason!=null)set(data,"reason",value(reason));
            send("stock/deletions",data,res->load(location,()->{
                home();
                if(op.equals("restore"))card(id);
                else if(admin())deletions();
                toast(op.equals("restore")?"Товар восстановлен":op.equals("request")?"Отправлено директору":
                    op.equals("reject")?"Запрос отклонён":"Товар удалён. Можно восстановить.");
            }));
        };
        if(admin()&&pending)action("Отклонить",()->confirm("Отклонить удаление?",s(item,"name"),"Отклонить",()->submit.accept("reject")));
        if(deleted&&admin())pinAction("Восстановить товар","Undo2",()->confirm("Восстановить товар?",s(item,"name")+" · "+s(item,"total")+" шт.","Восстановить",()->submit.accept("restore")));
        else if(pending&&!admin())note("Ожидает подтверждения директора.");
        else if(!deleted){
            String blocked=s(item,"blocked");
            if(!blocked.isEmpty()&&admin())note(blocked);
            else pinAction(admin()?"Подтвердить удаление":"Отправить директору",admin()?"Trash2":"Check",()->{
                if(reason!=null&&(value(reason).isEmpty()||value(reason).length()>500)){reason.setError("Укажите причину до 500 символов");return;}
                if(!admin()){submit.accept("request");return;}
                confirm("Действительно удалить товар?",s(item,"name")+" · "+s(item,"total")+" шт.\nТовар и остатки можно восстановить.","Удалить",()->submit.accept("delete"));
            });
        }
        link("История товара","","History",()->journal(id));
    }
    JSONObject previous(JSONObject p){return obj("name",s(p,"name"),"sku",s(p,"sku"));}
    void saved(String msg){
        toast(msg);clearStack();screen("Склад");note("Сохранено. Обновляем остатки…");load(location,()->{home();catalog("");});
    }
    abstract void choosePng(Consumer<String> target);
    abstract void applyGroupArt(ImageView image,String encoded);
    boolean perShelf(){return db.optInt("shelfVersion")>=1;}
    String shelf(JSONObject p){return location==1||perShelf()?s(p,"shelf"):"";}
    class Bin {
        final String[] names={"Стеллаж","Полка","Ячейка"};
        EditText[] fields=new EditText[3];
        EditText other;
        Bin(String original){
            boolean custom=false;
            String[] values={"","",""};
            for(String chunk:original.split(" · ")){
                boolean known=chunk.isEmpty();
                for(int j=0;j<3;j++)if(chunk.startsWith(names[j]+" ")&&values[j].isEmpty()){
                    values[j]=chunk.substring(names[j].length()+1);known=true;break;
                }
                if(!known)custom=true;
            }
            LinearLayout row=line(),root=body;
            for(int j=0;j<3;j++){
                body=column();fields[j]=field(names[j],custom?"":values[j]);flex(row,body);
            }
            body=root;add(row);
            if(custom)other=field("Существующий адрес",original);
        }
        String read(){
            ArrayList<String> parts=new ArrayList<>();
            for(int j=0;j<3;j++)if(!value(fields[j]).isEmpty())parts.add(names[j]+" "+value(fields[j]));
            if(other!=null&&!value(other).isEmpty()&&!parts.isEmpty()){
                error("Чтобы заменить прежний адрес, очистите его поле");return null;
            }
            String result=other!=null&&!value(other).isEmpty()?value(other):String.join(" · ",parts);
            if(result.length()>240){error("Сократите адрес до 240 символов");return null;}
            return result;
        }
    }
    // Одинаковая плитка в справочнике и при добавлении группы из товара.
    class GroupArt {
        final EditText title;
        final LinearLayout tile,upload,request;
        final FrameLayout preview;
        final TextView label,uploadText,requestText,caption;
        final ImageView uploadIcon,requestIcon;
        final boolean inline;
        final String original;
        String photo;
        boolean requested;
        GroupArt(String old,JSONObject before,boolean inline){
            this.inline=inline;original=old;photo=s(before,"photo");requested=before!=null&&before.optBoolean("artRequested");
            LinearLayout panel=line();int width=getResources().getConfiguration().screenWidthDp;
            int side=width<345?99:width<385?111:123;
            tile=column();tile.setGravity(Gravity.CENTER);pad(tile,6,9);
            preview=new FrameLayout(Terminal.this);tile.addView(preview,dp(78),dp(78));
            label=type("",15,800,INK);label.setGravity(Gravity.CENTER);label.setMaxLines(2);
            label.setEllipsize(TextUtils.TruncateAt.END);label.setTag("group-preview");
            label.setAutoSizeTextTypeUniformWithConfiguration(12,15,1,2);
            add(tile,label,2);label.getLayoutParams().height=dp(38);
            press(tile,SURFACE,22,this::pick);tile.setContentDescription("Выбрать изображение группы");
            panel.addView(tile,dp(side),dp(143));panel.addView(new Space(Terminal.this),dp(width<345?4:8),1);
            LinearLayout buttons=column();flex(panel,buttons);
            upload=line();uploadIcon=symbol("ImagePlus",22,BLUE);upload.addView(uploadIcon);
            uploadText=type("",15,770,BLUE);flex(upload,uploadText);
            request=line();requestIcon=symbol("Sparkles",22,INK);request.addView(requestIcon);
            requestText=type("",15,740,INK);flex(request,requestText);
            for(LinearLayout b:new LinearLayout[]{upload,request}){
                pad(b,width<350?10:14,8);b.setMinimumHeight(dp(66));add(buttons,b,b==upload?0:10);
            }
            add(body,panel,inline?12:19);
            caption=type("",13,580,DIM);caption.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            add(body,caption,10);
            title=field(inline?"Название группы":"Название",old);
            TextView heading=(TextView)body.getChildAt(body.indexOfChild(title)-1);
            heading.setTextSize(15);heading.setTextColor(INK);heading.setTypeface(face(760));
            ((LinearLayout.LayoutParams)heading.getLayoutParams()).topMargin=dp(inline?13:17);
            title.setHint("Например, Привод");title.setTextSize(18);title.setMinHeight(dp(54));
            title.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
            ((LinearLayout.LayoutParams)title.getLayoutParams()).topMargin=dp(7);
            title.setOnEditorActionListener((v,a,e)->{
                if(a!=android.view.inputmethod.EditorInfo.IME_ACTION_DONE)return false;
                hideKeys();title.clearFocus();return true;
            });
            watch(title,this::rename);rename();paint(false);
        }
        void rename(){
            String name=value(title);label.setText(name.isEmpty()?"Новая группа":name);
        }
        void pick(){
            hideKeys();choosePng(this::photo);
        }
        void photo(String value){
            if(inline&&value.length()>500000){error("Уменьшите PNG группы и попробуйте ещё раз");return;}
            photo=value;requested=false;paint(true);
        }
        void paint(boolean animate){
            boolean has=!photo.isEmpty();
            ImageView image=symbol(requested?"Sparkles":"ImagePlus",74,BLUE);
            pad(image,16,16);
            if(has)applyGroupArt(image,photo);
            else if(!original.isEmpty()&&!requested){
                int n=Arrays.asList("Подвеска","Тормоза","Двигатель","Электрика","Кузов","Колёса").indexOf(original);
                if(n>=0)image=art17("cat_art",n,74);
            }
            preview.removeAllViews();preview.addView(image,new FrameLayout.LayoutParams(dp(74),dp(74),Gravity.CENTER));
            uploadText.setText(has?"Заменить PNG":"Загрузить PNG");
            press(upload,PALE,17,this::pick);
            int color=requested?BLUE:has?RED:INK;
            requestIcon.setImageDrawable(symbol(requested?"CircleCheck":has?"Trash2":"Sparkles",22,color).getDrawable());
            requestIcon.setColorFilter(color);requestText.setTextColor(color);
            requestText.setText(requested?"Отменить запрос":has?"Убрать PNG":"Запросить картинку");
            request.setSelected(requested);
            press(request,SURFACE,17,()->{
                if(!photo.isEmpty()&&!requested)photo="";
                else requested=!requested;
                paint(true);
            });
            caption.setText(requested?(inline?"Запрос сохранится вместе с товаром.":"Запрос на иллюстрацию сохранится с группой."):
                has?"Так группа будет выглядеть в каталоге.":"Можно сохранить без картинки.");
            caption.setTextColor(requested?BLUE:DIM);
            if(animate&&android.animation.ValueAnimator.areAnimatorsEnabled()){
                image.setScaleX(.78f);image.setScaleY(.78f);image.setAlpha(.32f);
                image.animate().scaleX(1).scaleY(1).alpha(1).setDuration(210)
                    .setInterpolator(new android.view.animation.PathInterpolator(.2f,.78f,.24f,1)).start();
                motion(requestIcon,0,4,150);motion(caption,0,4,170);
            }
        }
    }
    class Placement {
        Bin bin;
        Spinner group;
        EditText title;
        String old,oldCategory;
        GroupArt artwork;
        int custom;
        Placement(JSONObject p){
            old=shelf(p);oldCategory=p==null?"Без группы":s(p,"category");
            LinearLayout head=line();flex(head,type("Место хранения",18,800,INK));
            TextView place=type(name(location),12,580,DIM);place.setMaxWidth(dp(118));head.addView(place);
            add(body,head,17);bin=new Bin(old);
            List<String> options=new ArrayList<>();options.add("Без группы");
            JSONArray groups=array(db,"groups");
            for(int j=0;j<groups.length();j++)if(!options.contains(groups.optString(j)))options.add(groups.optString(j));
            if(!options.contains(oldCategory))options.add(oldCategory);
            custom=options.size();if(admin())options.add("＋ Свой вариант");group=select("Группа",options,options.indexOf(oldCategory));
            LinearLayout root=body,customGroup=column();body=customGroup;
            artwork=new GroupArt("",null,true);title=artwork.title;
            body=root;add(customGroup);customGroup.setVisibility(8);
            group.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                public void onNothingSelected(AdapterView<?> v){}
                public void onItemSelected(AdapterView<?> v,View child,int i,long id){
                    customGroup.setVisibility(i==custom?0:8);if(i==custom)motion(customGroup,0,8,180);
                }
            });
        }
        boolean attach(JSONObject extra,boolean create){
            String place=bin.read();if(place==null)return false;
            boolean customGroup=group.getSelectedItemPosition()==custom;
            String selected=customGroup?value(title):group.getSelectedItem().toString();
            if(selected.isEmpty()||selected.length()>120){title.setError("Введите название группы до 120 символов");title.requestFocus();return false;}
            JSONObject data=obj("shelf",place,"category",selected,"location",location);
            if(!create)set(data,"previous",obj("shelf",old,"category",oldCategory));
            if(customGroup){
                JSONObject add=obj("request",artwork.requested);if(!artwork.photo.isEmpty())set(add,"photo",artwork.photo);set(data,"newGroup",add);
            }
            set(extra,"placement",data);return true;
        }
    }
    void product(JSONObject p,String code){
        if(p==null&&location!=1){load(1,()->{home();product(null,code);});return;}
        boolean create=p==null;screen(create?"Новый товар":"Редактировать");
        JSONObject extra=obj();ImageView shot=new ImageView(this);shot.setScaleType(ImageView.ScaleType.CENTER_CROP);shot.setVisibility(8);image(p,shot);
        FrameLayout frame=new FrameLayout(this);round(frame,SURFACE,24);
        LinearLayout insert=column();insert.setGravity(17);ImageView camera=symbol("Camera",58,BLUE);pad(camera,15,15);round(camera,WHITE,20);insert.addView(camera);
        add(insert,type("Добавить фото",15,740,BLUE),9);((TextView)insert.getChildAt(1)).setGravity(17);
        frame.addView(insert,MATCH,MATCH);frame.addView(shot,MATCH,MATCH);
        LinearLayout buttons=line();pad(buttons,10,9);buttons.setGravity(Gravity.RIGHT);
        buttons.setVisibility(!create&&p.optBoolean("has_photo")?0:8);
        Runnable shoot=()->photo(b->{
            set(extra,"photo",b);byte[] bytes=Base64.getDecoder().decode(b);shot.setTag(true);
            shot.setImageBitmap(BitmapFactory.decodeByteArray(bytes,0,bytes.length));shot.setVisibility(0);buttons.setVisibility(0);motion(shot,0,6,180);
        });
        frame.setOnClickListener(v->shoot.run());frame.setContentDescription("Сделать фото");
        buttons.addView(roundButton("Camera","Переснять",WHITE,shoot));buttons.addView(new Space(this),dp(8),1);
        buttons.addView(roundButton("Trash2","Удалить фото",WHITE,()->{shot.setTag(true);set(extra,"photo",JSONObject.NULL);shot.setVisibility(8);buttons.setVisibility(8);}));
        frame.addView(buttons,new FrameLayout.LayoutParams(MATCH,WRAP,Gravity.BOTTOM));add(frame);
        frame.getLayoutParams().height=dp(Math.min(248,(getResources().getConfiguration().screenWidthDp-36)*.7f));
        EditText name=field("Наименование",s(p,"name"));name.setTextSize(19);name.setMinHeight(dp(56));name.setHint("Ремень вариатора");
        EditText bar=field("Штрихкод",create?code:s(p,"barcode"));bar.setHint("Сканируйте или введите");body.removeView(bar);
        LinearLayout scanRow=line();flex(scanRow,bar);scanRow.addView(new Space(this),dp(8),1);
        scanRow.addView(roundButton("ScanBarcode","Сканировать штрихкод",PALE,()->scan(x->{bar.setText(x);motion(bar,0,4,150);})));add(body,scanRow,0);
        EditText sku=field("Артикул",s(p,"sku"));sku.setHint("Код поставщика");
        if(create)link(name(location),"Поступление на склад","Warehouse",null);
        EditText amount=create?qty(1):null;
        Placement placement=perShelf()?new Placement(p):null;
        EditText desc=field("Описание",s(p,"description"),131073);
        ArrayList<String> ids=new ArrayList<>(),labels=new ArrayList<>();ids.add("");labels.add("Без поставщика");
        for(JSONObject u:rows(array(db,"suppliers")))if(!u.optBoolean("hidden")||s(u,"id").equals(s(p,"supplier_ref"))){
            ids.add(s(u,"id"));labels.add(s(u,"name"));
        }
        Spinner supplier=admin()?select("Поставщик",labels,ids.indexOf(s(p,"supplier_ref"))):null;
        if(admin())action("＋ Свой поставщик",()->suppliers(u->{
            int i=ids.indexOf(s(u,"id"));
            if(i<0){i=ids.size();ids.add(s(u,"id"));labels.add(s(u,"name"));}else labels.set(i,s(u,"name"));
            ((ArrayAdapter<?>)supplier.getAdapter()).notifyDataSetChanged();supplier.setSelection(u.optBoolean("hidden")?0:i);
        }));
        note(create?"Начальный приход · "+name(location):"Остаток меняется отдельно через движения");
        String key=token();
        primary(create?"Добавить":"Сохранить",()->{
            if(value(name).isEmpty()){name.setError("Укажите название");return;}
            if(value(sku).isEmpty()&&value(bar).isEmpty()){bar.setError("Укажите артикул или штрихкод");return;}
            if(placement!=null&&!placement.attach(extra,create))return;
            set(extra,"description",value(desc));int selected=supplier==null?0:supplier.getSelectedItemPosition();
            set(extra,"supplier",selected<1?JSONObject.NULL:ids.get(selected));
            JSONObject data=obj("name",value(name),"sku",value(sku),"barcode",value(bar),"extra",extra);
            if(create){
                if(!valid(amount,100000))return;
                set(data,"location",location);set(data,"amount",integer(amount));set(data,"kind","create");set(data,"token",key);
            }else{
                set(data,"part",p.optInt("id"));set(data,"previous",previous(p));set(extra,"version",p.optInt("detail_version"));
            }
            send(create?"stock":"stock/edit",data,r->saved("Сохранено"));
        });pin(body.getChildAt(body.getChildCount()-1));
    }
    boolean valid(EditText q,int max){
        if(integer(q)>0&&integer(q)<=max)return true;
        q.setError(max<1?"Нет доступных деталей":"От 1 до "+max);q.requestFocus();return false;
    }
    void move(JSONObject p,String op){
        if(p==null){toast("Обновите каталог");return;}
        if(op.equals("issue")){handoff(p);return;}
        boolean transfer=op.equals("transfer"),ret=op.equals("return"),inc=op.equals("receive"),basket=op.equals("basket"),origin=ret&&!admin()&&shop();
        screen(title(op));productHeading(p);
        note(name(location)+" · "+p.optInt("quantity")+" шт."+(ret?" · выдано вам "+p.optInt("held"):""));
        ArrayList<Integer> ids=new ArrayList<>(),limits=new ArrayList<>();ArrayList<String> labels=new ArrayList<>();
        if(transfer||origin){
            for(JSONObject l:rows(array(db,transfer?"locations":"origins"))){
                int i=l.optInt(transfer?"id":"origin");if(i==location||origin&&l.optInt("part")!=p.optInt("id"))continue;
                ids.add(i);limits.add(l.optInt("held"));labels.add(name(i)+(origin?" · "+l.optInt("held")+" шт.":""));
            }
            if(ids.isEmpty()){note(transfer?"Добавьте ещё один склад":"У вас нет открытой выдачи");return;}
        }
        Spinner to=ids.isEmpty()?null:select(transfer?"Куда переместить":"Куда вернуть",labels,0);
        EditText q=qty(1);TextView balance=note("");
        Runnable info=()->{int n=integer(q);long left=(long)p.optInt("quantity")+(inc||ret&&!origin?n:-n);
            balance.setText(n<1?"Укажите количество":left<0?"Недостаточно на складе":"После операции · "+left+" шт.");
            balance.setTextColor(left<0?RED:GREEN);};info.run();watch(q,info);
        String key=token();
        Runnable put=()->{if(valid(q,p.optInt("quantity")))putCart(p,integer(q));};
        if(basket){primary("Добавить в набор",put);return;}
        String verb=transfer?"Переместить":inc?"Принять":"Вернуть";
        primary(verb,()->{
            int i=to==null?-1:to.getSelectedItemPosition();
            if(!valid(q,Math.min(100000,origin?limits.get(i):ret?p.optInt("held"):inc?100000:p.optInt("quantity"))))return;
            JSONObject data=obj("kind",op,"token",key,"part",p.optInt("id"),"amount",integer(q),"location",origin?ids.get(i):location);
            if(transfer)set(data,"to",ids.get(i));
            confirm(verb+"?",s(p,"name")+" · "+integer(q)+" шт.\n"+name(location)+(to!=null?" → "+name(ids.get(i)):!admin()&&!ret?" → Мастерская":""),verb,
                ()->send("stock",data,r->{
                    if(transfer)receipt("Перемещение завершено",p,data.optInt("amount"),location,data.optInt("to"),p.optInt("quantity"),-1);
                    else saved("Сохранено · "+data.optInt("amount")+" шт.");
                }));
        });

    }
    String cartKey(){return "basket."+owner()+"."+location;}
    JSONArray cart(){try{return new JSONArray(prefs.getString(cartKey(),"[]"));}catch(Exception e){return new JSONArray();}}
    void cartSave(JSONArray c){prefs.edit().putString(cartKey(),c.toString()).remove(cartKey()+"token").apply();}
    void putCart(JSONObject p,int n){
        JSONArray c=cart();int id=p.optInt("id");JSONObject l=by(c,"part",id);
        if(n<1||n>p.optInt("quantity")-(l==null?0:l.optInt("amount"))){toast("В наборе уже есть детали. Проверьте остаток");return;}
        if(l==null)c.put(obj("part",id,"amount",n));else set(l,"amount",l.optInt("amount")+n);
        cartSave(c);home();basket();
    }
    boolean staff(){return adminView||admin()||!demo&&"admin".equals(s(me,"role"));}
    boolean canIssue(){return !shop();}
    static String modeLabel(String mode){
        return mode.equals("staff")?"Директор и администратор":mode.equals("approval")?"Механик подаёт, директор подтверждает":"Механик по своей выдаче, директор и администратор";
    }
    void policy(){
        if(!admin())return;
        screen("Расход на ремонт");heading("Кто подтверждает\nрасход деталей?").setTextSize(26);
        get("stock/workshop",data->{
            String[] modes={"own","staff","approval"};
            String[] titles={"Механик в мастерской","Директор и администратор","Согласование с директором"};
            String[] details={"По умолчанию. Расход оформляется из мастерской.",
                "Расход по ремонту оформляет директор или администратор.",
                "Механик указывает количество. Директор принимает или отклоняет заявку."};
            String[] selected={s(data,"mode")};
            LinearLayout[] cards=new LinearLayout[3];ImageView[] marks=new ImageView[3];
            LinearLayout options=column();
            add(body,options,22);
            Elastic outline=new Elastic();
            GradientDrawable stroke=Dashboard.shape(Color.TRANSPARENT,dp(19));stroke.setStroke(dp(2),BLUE);
            options.getOverlay().add(stroke);
            Runnable draw=()->{
                for(int i=0;i<3;i++){
                    boolean on=modes[i].equals(selected[0]);cards[i].setSelected(on);
                    marks[i].setImageDrawable(symbol(on?"CircleCheck":"Circle",20,INK).getDrawable());
                }
            };
            for(int i=0;i<3;i++){
                int index=i;
                LinearLayout card=cards[i]=column(),title=line();pad(card,15,14);
                marks[i]=symbol("CircleCheck",20,INK);title.addView(marks[i]);flex(title,type(titles[i],16,760,INK));
                card.addView(title);add(card,type(details[i],14,550,DIM),4);
                press(card,SURFACE,19,()->{
                    if(selected[0].equals(modes[index]))return;
                    selected[0]=modes[index];draw.run();motion(marks[index],0,4,150);
                    outline.to(options,Elastic.box(card),true,288,t->Elastic.frame(stroke,outline.current));
                });
                add(options,card,i==0?0:10);
                card.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
                    if(v.isSelected()){outline.jump(Elastic.box(v));Elastic.frame(stroke,outline.current);}
                });
            }
            draw.run();note("Пока заявка на согласовании, детали остаются в мастерской. Остаток изменится после решения директора.");
            pinAction("Сохранить","Check",()->send("stock/workshop/policy",obj("mode",selected[0]),x->{toast("Порядок подтверждения сохранён");back();}));
        });
    }

    String jobName(JSONObject job){return "№"+s(job,"id")+" · "+(s(job,"name").isEmpty()?"Скутер "+s(job,"scooter_id"):s(job,"name")+" · "+s(job,"model"));}
    CharSequence balanceDelta(int before,long after){
        String prefix=before+" → ";
        SpannableString line=new SpannableString(prefix+(after<0?"—":Long.toString(after)));
        line.setSpan(new android.text.style.RelativeSizeSpan(.66f),0,prefix.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        line.setSpan(new android.text.style.ForegroundColorSpan(DIM),0,prefix.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if(Build.VERSION.SDK_INT>=28)line.setSpan(new android.text.style.TypefaceSpan(face(560)),0,prefix.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return line;
    }
    final class RoutePreview {
        final TextView[] counts=new TextView[2];
        final LinearLayout arrow=column();
        final TextView caption;
        final TextView amountLabel=type("1 шт.",13,720,BLUE);
        ImageView arrival;
        RoutePreview(int src,int dst,boolean done){
            LinearLayout preview=column();round(preview,SURFACE,21);pad(preview,13,16);
            caption=type(done?"Свободно после операции, шт.":"Свободно до и после передачи, шт.",13,580,DIM);caption.setGravity(17);preview.addView(caption);
            LinearLayout route=line();arrow.setGravity(17);
            arrow.addView(amountLabel);
            for(int i=0;i<2;i++){
                LinearLayout dest=column();dest.setGravity(17);
                JSONObject warehouse=by(array(db,"locations"),"id",i==0?src:dst);
                ImageView icon=art17("work_art",warehouse==null?(i==0?3:4):warehouse.optInt("avatar",i==0?3:4),50);
                dest.addView(icon);if(i==1)arrival=icon;
                TextView label=type(name(i==0?src:dst),14,730,INK);label.setGravity(17);add(dest,label,5);
                counts[i]=type("…",23,800,i==0?INK:GREEN);counts[i].setGravity(17);
                counts[i].setMaxLines(2);counts[i].setAutoSizeTextTypeUniformWithConfiguration(13,23,1,2);
                add(dest,counts[i],4);flex(route,dest);
                if(i==0){
                    View path=new View(Terminal.this){
                        final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
                        final DashPathEffect dots=new DashPathEffect(new float[]{dp(6),dp(4)},0);
                        protected void onDraw(Canvas c){
                            float y=getHeight()/2f,x=getWidth()-dp(3);
                            pen.setColor(BLUE);pen.setStrokeWidth(dp(1.5f));pen.setStrokeCap(Paint.Cap.ROUND);pen.setPathEffect(dots);
                            c.drawLine(dp(3),y,x,y,pen);pen.setPathEffect(null);
                            c.drawLine(x-dp(5),y-dp(5),x,y,pen);c.drawLine(x-dp(5),y+dp(5),x,y,pen);
                        }
                    };
                    arrow.addView(path,MATCH,dp(18));arrow.setGravity(Gravity.TOP|Gravity.CENTER_HORIZONTAL);
                    route.addView(arrow,new LinearLayout.LayoutParams(dp(72),MATCH));
                }
            }
            add(preview,route,10);add(body,preview,16);
        }
        void animateDelivery(){
            if(!android.animation.ValueAnimator.areAnimatorsEnabled())return;
            ImageView packet=symbol("Package",21,BLUE);packet.setAlpha(0);
            arrow.setClipChildren(false);((ViewGroup)arrow.getParent()).setClipChildren(false);
            arrow.addView(packet);
            packet.post(()->{
                if(!packet.isAttachedToWindow())return;
                float span=arrow.getWidth()/2f;
                android.animation.ValueAnimator flight=android.animation.ValueAnimator.ofFloat(0,1);
                flight.setDuration(610);flight.setInterpolator(new android.view.animation.PathInterpolator(.33f,.04f,.3f,1));
                flight.addUpdateListener(v->{
                    float t=(float)v.getAnimatedValue(),lift=t<.46f?t/.46f:(1-t)/.54f;
                    packet.setTranslationX((t<.46f?lift-1:1-lift)*span);packet.setTranslationY(-dp(14)*lift);
                    float scale=(t<.46f?.5f+.55f*lift:.65f+.4f*lift);
                    packet.setScaleX(scale);packet.setScaleY(scale);packet.setAlpha(lift);
                });
                flight.start();
                android.animation.ObjectAnimator pulse=android.animation.ObjectAnimator.ofPropertyValuesHolder(arrival,
                    android.animation.PropertyValuesHolder.ofFloat("scaleX",1,1.16f,1),
                    android.animation.PropertyValuesHolder.ofFloat("scaleY",1,1.16f,1));
                pulse.setStartDelay(357);pulse.setDuration(238);pulse.start();
            });
        }
    }
    void receipt(String title,JSONObject p,int units,int src,int dst,int beforeFrom,int beforeTo){
        // Перечитываем остатки, чтобы параллельная выдача с другого терминала тоже была учтена.
        int id=p.has("movement")?p.optInt("part"):p.optInt("id");
        load(location,()->{
            showResult(()->screen(title),this::home);
            LinearLayout hero=column();hero.setGravity(Gravity.CENTER_HORIZONTAL);
            final float[] progress={0};
            View tick=new View(this){
                final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
                final Path path=new Path(),visible=new Path();
                final PathMeasure measure=new PathMeasure();
                protected void onDraw(Canvas canvas){
                    float t=progress[0];
                    pen.setColor(Color.WHITE);pen.setStyle(Paint.Style.STROKE);pen.setStrokeWidth(dp(3));
                    pen.setStrokeCap(Paint.Cap.ROUND);pen.setStrokeJoin(Paint.Join.ROUND);
                    path.reset();path.moveTo(dp(15),dp(28));path.lineTo(dp(24),dp(37));path.lineTo(dp(41),dp(19));
                    measure.setPath(path,false);visible.reset();measure.getSegment(0,t*measure.getLength(),visible,true);canvas.drawPath(visible,pen);
                }
            };
            round(tick,0xff007660,28);hero.addView(tick,dp(56),dp(56));
            TextView name=type(s(p,"name"),23,800,INK);name.setGravity(17);add(hero,name,13);
            SpannableString quantity=new SpannableString(units+" шт.");
            quantity.setSpan(new android.text.style.RelativeSizeSpan(.52f),quantity.length()-4,quantity.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            TextView amount=type("",44,800,GREEN);amount.setText(quantity);amount.setGravity(17);add(hero,amount,6);add(body,hero,20);
            RoutePreview trip=new RoutePreview(src,dst,true);
            trip.amountLabel.setText(units+" шт.");
            for(TextView v:trip.counts)v.setText("—");
            LinearLayout links=column();add(body,links,14);
            add(links,row("История товара","","History",()->journal(id)),0);
            if(dst==workshopId()){
                divider(links);add(links,row("Открыть в мастерской","","Wrench",()->switchLocation(dst,id)),0);
            }
            pinAction("Готово","Check",this::back);
            if(android.animation.ValueAnimator.areAnimatorsEnabled()){
                trip.animateDelivery();
                android.animation.ValueAnimator check=android.animation.ValueAnimator.ofFloat(0,1);
                check.setDuration(316);check.setInterpolator(new android.view.animation.PathInterpolator(.27f,.75f,.12f,1));
                check.addUpdateListener(v->{
                    float t=(float)v.getAnimatedValue();
                    tick.setScaleX(t<.58f?2.5f-1.61f*t/.58f:.89f+.11f*(t-.58f)/.42f);
                    tick.setScaleY(t<.58f?.65f+.47f*t/.58f:1.12f-.12f*(t-.58f)/.42f);
                });check.start();
                android.animation.ValueAnimator draw=android.animation.ValueAnimator.ofFloat(0,1);
                draw.setDuration(440);draw.addUpdateListener(v->{progress[0]=(float)v.getAnimatedValue();tick.invalidate();});draw.start();
                int delay=0;
                for(int i=0;i<links.getChildCount();i++){
                    View link=links.getChildAt(i);if(!link.isClickable())continue;
                    link.setAlpha(0);link.setTranslationY(dp(12));
                    link.animate().alpha(1).translationY(0).setStartDelay(delay).setDuration(192).start();delay+=55;
                }
            }else progress[0]=1;
            get("stock/availability/"+id,res->{
                int[] after={-1,-1};
                for(int i=0;i<2;i++){
                    JSONObject b=by(array(res,"locations"),"id",i==0?src:dst);
                    if(b!=null)after[i]=Math.max(0,b.optInt("quantity")-b.optInt("pending"));
                }
                // Не восстанавливаем из текущего остатка неизвестные значения до операции.
                boolean exact=beforeFrom>=units&&beforeTo>=0&&after[0]==beforeFrom-units&&after[1]==(long)beforeTo+units;
                if(exact)trip.caption.setText("Свободно до и после операции, шт.");
                for(int i=0;i<2;i++)if(after[i]>=0){
                    trip.counts[i].setText(exact?balanceDelta(i==0?beforeFrom:beforeTo,after[i]):String.valueOf(after[i]));
                    motion(trip.counts[i],0,i==0?-4:4,160);
                }
            });
        });
    }
    void handoff(JSONObject p){
        if(!canIssue()){error("Деталь уже в мастерской");return;}
        screen(staff()?"Выдача в мастерскую":"Взять в мастерскую");productHeading(p);
        RoutePreview route=new RoutePreview(location,workshopId(),false);
        TextView[] counts=route.counts;LinearLayout arrow=route.arrow;TextView amountLabel=route.amountLabel;
        EditText amount=qty(1);amount.setTextSize(34);
        TextView amountTitle=(TextView)body.getChildAt(body.getChildCount()-2);
        amountTitle.setTextColor(INK);amountTitle.setTypeface(face(790));amountTitle.setTextSize(18);
        ((LinearLayout.LayoutParams)amountTitle.getLayoutParams()).topMargin=dp(14);
        TextView balance=note("");int[] target={-1};
        Runnable info=()->{int n=integer(amount),left=p.optInt("quantity")-n;
            amountLabel.setText(n>0&&left>=0?n+" шт.":"—");
            if(arrow.isAttachedToWindow()&&n>0&&left>=0){
                motion(arrow.getChildAt(1),-13,0,205);motion(counts[0],0,-4,150);motion(counts[1],0,4,150);
            }
            counts[0].setText(balanceDelta(p.optInt("quantity"),n<1?-1:left));
            counts[1].setText(target[0]<0?"—":balanceDelta(target[0],n<1||left<0?-1:(long)target[0]+n));
            balance.setVisibility(n<1||left<0?View.VISIBLE:View.GONE);
            balance.setText(n<1?"Укажите количество":left<0?"Недостаточно на складе":"Останется на складе · "+left+" шт.");
            balance.setTextColor(left<0?RED:GREEN);};info.run();watch(amount,info);
        get("stock/availability/"+p.optInt("id"),res->{for(JSONObject b:rows(array(res,"locations"))){
            JSONObject l=by(array(db,"locations"),"id",b.optInt("id"));if(l!=null&&l.optBoolean("workshop"))target[0]=Math.max(0,b.optInt("quantity")-b.optInt("pending"));}info.run();});
        EditText memo=field("Комментарий","");memo.setHint("Необязательно");
        link("История товара","","History",()->journal(p.optInt("id")));
        String key=token();
        pinAction(staff()?"Выдать в мастерскую":"Взять в мастерскую","ArrowUpRight",()->{
            if(!valid(amount,Math.min(100000,p.optInt("quantity"))))return;
            int units=integer(amount);
            JSONObject payload=obj("token",key,"location",location,"memo",value(memo),"lines",new JSONArray().put(obj("part",p.optInt("id"),"amount",units)));
            confirm("Переместить в мастерскую?",s(p,"name")+" · "+units+" шт.\n"+name(location)+" → "+name(workshopId()),"Переместить",
                ()->send("stock/workshop/dispatch",payload,x->receipt("Выдача завершена",p,units,location,workshopId(),p.optInt("quantity"),target[0])));
        });
        if(!staff())action("Добавить в набор",()->{if(valid(amount,p.optInt("quantity")))putCart(p,integer(amount));});
    }
    void afterWorkshop(String title){
        // Показываем результат только после ответа сервера. Навигация не зависит от анимации.
        load(location,()->{
            showResult(this::workshop,this::home);
            if(!android.animation.ValueAnimator.areAnimatorsEnabled()){toast(title);return;}
            View target=current;
            LinearLayout status=line();pad(status,15,12);round(status,PALE,23);
            status.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            status.setContentDescription(title);
            ImageView tick=symbol("Check",34,Color.WHITE);round(tick,0xff2054f4,17);pad(tick,7,7);
            status.addView(tick);status.addView(new Space(this),dp(10),1);
            status.addView(type(title,16,760,INK));
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(WRAP,WRAP,Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
            lp.setMargins(dp(14),0,dp(14),dp(26));shell.addView(status,lp);
            status.announceForAccessibility(title);
            status.setTranslationY(dp(26));status.setAlpha(0);
            status.animate().translationY(0).alpha(1).setDuration(215)
                .setInterpolator(new android.view.animation.PathInterpolator(.27f,.75f,.12f,1)).start();
            android.animation.ValueAnimator check=android.animation.ValueAnimator.ofFloat(0,1);
            check.setDuration(326);check.setInterpolator(new android.view.animation.PathInterpolator(.27f,.75f,.12f,1));
            check.addUpdateListener(v->{
                float t=(float)v.getAnimatedValue();
                tick.setScaleX(t<.58f?2.45f-1.56f*t/.58f:.89f+.11f*(t-.58f)/.42f);
                tick.setScaleY(t<.58f?.65f+.47f*t/.58f:1.12f-.12f*(t-.58f)/.42f);
                tick.setImageAlpha(Math.min(255,Math.max(0,Math.round((t-.34f)*555))));
            });check.start();
            if("Детали в мастерской".equals(title)||"Детали возвращены".equals(title)){
                ImageView packet=symbol("Package",28,BLUE);status.addView(packet,0);
                packet.post(()->{
                    if(!packet.isAttachedToWindow())return;
                    android.animation.ValueAnimator flight=android.animation.ValueAnimator.ofFloat(0,1);
                    flight.setDuration(610);flight.setInterpolator(new android.view.animation.PathInterpolator(.33f,.04f,.3f,1));
                    flight.addUpdateListener(v->{
                        float t=(float)v.getAnimatedValue(),lift=(float)Math.sin(t*Math.PI);
                        packet.setTranslationX((t-.5f)*dp(43));packet.setTranslationY(-dp(12)*lift);
                        packet.setScaleX(.55f+.5f*lift);packet.setScaleY(.55f+.5f*lift);
                        packet.setAlpha(lift);
                    });flight.start();
                });
            }
            status.postDelayed(()->{if(current==target&&status.isAttachedToWindow())status.animate().translationY(dp(12)).alpha(0)
                .setDuration(145).withEndAction(()->shell.removeView(status)).start();},1480);
        });
    }
    void workshop(){workshop(0);}
    void workshop(long task){
        screen("Выдачи в мастерскую");topAction("RefreshCw","Обновить",()->{replace();workshop(task);});
        get("stock/workshop",res->{
            String mode=s(res,"mode");
            EditText q=field("Товар, сотрудник или № ремонта","");Switch pending=new Switch(this);
            add(segments(new String[]{"Все выдачи","Согласование"},0,i->pending.setChecked(i==1)));
            LinearLayout list=column();add(list);
            Runnable run=()->{
                Runnable settle=flow.reflow(list);
                list.removeAllViews();
                for(JSONObject l:rows(array(res,"lines"))){
                    if(task>0&&task!=l.optLong("job"))continue;
                    boolean request=l.optInt("proposed")>0;
                    String line=s(l,"origin")+" → "+name(workshopId())+" · Выдал "+s(l,"issuer");
                    String job=!l.isNull("service")?"Обслуживание № "+s(l,"serviceNumber"):l.isNull("job")?"Без ремонта":"Ремонт №"+s(l,"job")+" · "+s(l,"scooter");
                    if(pending.isChecked()&&!request||!normal(s(l,"name")+s(l,"sku")+line+job).contains(normal(value(q))))continue;
                    String detail=job+"\n"+line+"\nВыдано "+l.optInt("amount")+" · установлено "+l.optInt("used")+" · возвращено "+l.optInt("returned");
                    if(request)detail+="\nЖдёт решения · "+l.optInt("proposed")+" шт.";
                    issueRow(list,l,detail,mode);
                }
                if(list.getChildCount()==0)add(list,label("Выдач пока нет",16,DIM),5);
                settle.run();
            };
            if(!adminView&&!"admin".equals(s(me,"role")))link("Прежние выдачи","Вернуть на склад","RotateCcw",()->catalog("return"));
            if(admin())link("Кто подтверждает расход",modeLabel(mode),"ShieldCheck",this::policy);
            watch(q,run);pending.setOnCheckedChangeListener((v,x)->run.run());run.run();
        });
    }
    void issueRow(LinearLayout list,JSONObject l,String detail,String mode){
        LinearLayout row=row(s(l,"name"),detail,l.optInt("proposed")>0?"History":"Package",()->usage(l,mode));
        row.setTag("flow:issue:"+s(l,"movement"));
        usageMeter((LinearLayout)row.findViewWithTag("row-title").getParent(),l);
        add(list,row,0);divider(list);
    }
    // Учитываем только подтверждённую установку. Возвращённая деталь не была израсходована.
    void usageMeter(LinearLayout parent,JSONObject l){
        int total=l.optInt("amount"),used=l.optInt("used");
        if(total<=0)return;
        float fraction=Math.max(0,Math.min(1,used/(float)total));
        FrameLayout track=new FrameLayout(this);round(track,EDGE,4);
        View fill=new View(this);round(fill,BLUE,4);fill.setTag("used-fraction");
        fill.setPivotX(0);fill.setScaleX(fraction);
        track.addView(fill,MATCH,MATCH);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH,dp(5));lp.topMargin=dp(8);parent.addView(track,lp);
        if(fraction>0&&android.animation.ValueAnimator.areAnimatorsEnabled()){
            fill.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
                public boolean onPreDraw(){
                    fill.getViewTreeObserver().removeOnPreDrawListener(this);
                    if(fill.isShown()&&fill.getLocalVisibleRect(new Rect())){
                        fill.setScaleX(0);
                        fill.animate().scaleX(fraction).setDuration(300)
                            .setInterpolator(new android.view.animation.PathInterpolator(.27f,.75f,.12f,1)).start();
                    }
                    return true;
                }
            });
        }
    }
    void usage(JSONObject l,String mode){
        screen("Детали в мастерской");JSONObject product=part(l.optInt("part"));productHeading(product==null?l:product);
        int available=l.optInt("available"),remaining=l.optInt("remaining"),max=Math.min(l.optInt("free",available),remaining);
        LinearLayout summary=column();round(summary,SURFACE,19);pad(summary,16,15);
        summary.addView(type("Осталось по выдаче",13,580,DIM));summary.addView(type(remaining+" шт.",30,800,INK));
        add(summary,type("Выдано "+l.optInt("amount")+" · Установлено "+l.optInt("used")+" · Возвращено "+l.optInt("returned"),13,580,DIM),4);usageMeter(summary,l);add(body,summary,12);
        link(s(l,"origin")+" → "+name(workshopId()),"Выдал · "+s(l,"issuer")+(l.optBoolean("shared")?"":"\nПолучил · "+s(l,"receiver")),"Warehouse",null);
        note("Всего в мастерской · "+available+" шт.");
        boolean service=!l.isNull("service"),attached=service||!l.isNull("job"),closed=attached&&!(service?"in_work":"in_progress").equals(s(l,"status"));
        if(attached)heading((service?"Обслуживание № "+s(l,"serviceNumber"):"Ремонт № "+s(l,"job"))+" · "+s(l,"scooter"));
        if(l.optInt("proposed")>0){
            int n=l.optInt("proposed");note("Отправлено директору · "+n+" шт.");
            if(admin()){
                if(!closed)pinAction("Подтвердить расход","Check",()->workshopAction(l,"approve",n,0));
                action("Отклонить",()->workshopAction(l,"reject",n,0));
            }
        }else if(max>0){
            EditText amount=qty(1);TextView left=note("");
            Runnable update=()->{int n=integer(amount);left.setText(n<1||n>max?"Доступно по выдаче · "+max:"В мастерской останется "+(available-n)+" шт.");if(left.isAttachedToWindow())motion(left,0,3,160);};
            watch(amount,update);update.run();
            if(closed)note("Ремонт закрыт. Остаток остаётся в мастерской.");
            else if(staff()||!mode.equals("staff")){
                String verb=!staff()&&mode.equals("approval")?"На подтверждение директору":"Установлено на скутер";
                if(attached)pinAction(verb,"Check",()->{if(valid(amount,max))workshopAction(l,"use",integer(amount),l.optLong("job"));});
                else {
                    LinearLayout destination=column();add(body,destination,0);
                    get("stock/jobs",r->{
                    LinearLayout old=body;body=destination;
                    List<String> labels=new ArrayList<>();labels.add("Выберите ремонт");
                    for(JSONObject j:rows(array(r,"items")))labels.add(jobName(j));
                    Spinner job=select("Ремонт",labels,0);
                    body=old;pinAction(verb,"Check",()->{
                        int i=job.getSelectedItemPosition();if(i<1){error("Выберите ремонт");return;}
                        if(valid(amount,max))workshopAction(l,"use",integer(amount),array(r,"items").optJSONObject(i-1).optLong("id"));
                    });
                });
                }
            }else note("Расход подтверждает директор или администратор");
            link("Вернуть на "+s(l,"origin"),"","Undo2",()->{if(valid(amount,max))workshopAction(l,"return",integer(amount),0);});
        }
        link("История товара","","History",()->journal(l.optInt("part")));
    }
    void workshopAction(JSONObject line,String op,int amount,long job){
        JSONObject data=obj("token",token(),"movement",s(line,"movement"),"revision",s(line,"revision"),"action",op,"amount",amount);
        if(job>0)set(data,"job",job);
        String verb=op.equals("return")?"Вернуть на исходный склад":op.equals("reject")?"Отклонить заявку":"Подтвердить количество";
        confirm(verb+"?",s(line,"name")+" · "+amount+" шт."+(job>0?"\nРемонт №"+job:""),"Подтвердить",()->send("stock/workshop/action",data,r->{
            if("return".equals(op)){
                for(JSONObject origin:rows(array(db,"locations")))if(s(origin,"name").equals(s(line,"origin"))){
                    JSONObject before=origin.optInt("id")==location?part(line.optInt("part")):null;
                    receipt("Детали возвращены",line,amount,workshopId(),origin.optInt("id"),-1,before==null?-1:before.optInt("quantity"));return;
                }
            }
            String result=s(r,"outcome");afterWorkshop(result.equals("pending")?"Заявка у директора":result.equals("reject")?"Заявка отклонена":result.equals("used")?"Расход подтверждён":"Детали возвращены");
        }));
    }
    void scanBasket(){
        JSONArray choices=new JSONArray(),existing=cart();String key=cartKey();
        for(JSONObject p:rows(array(db,"items"))){
            JSONObject line=by(existing,"part",p.optInt("id"));
            choices.put(obj("id",p.optInt("id"),"name",s(p,"name"),"barcode",s(p,"barcode"),"sku",s(p,"sku"),
                "quantity",p.optInt("quantity")-(line==null?0:line.optInt("amount"))));
        }
        batchScan(choices,lines->{
            if(!key.equals(cartKey())){error("Склад изменился. Откройте набор заново");return;}
            JSONArray draft=cart();
            for(JSONObject add:rows(lines)){
                int id=add.optInt("part"),n=add.optInt("amount");
                JSONObject p=part(id),line=by(draft,"part",id);
                int current=line==null?0:line.optInt("amount");
                if(p==null||n<1||n>p.optInt("quantity")-current){error("Остаток изменился. Проверьте набор");return;}
                if(line==null)draft.put(obj("part",id,"amount",n));else set(line,"amount",current+n);
            }
            cartSave(draft);replace();basket();
        },code->find(code,"basket"));
    }
    void basket(){
        screen("Набор деталей");JSONArray lines=cart();String k=cartKey();
        LinearLayout place=line();place.addView(symbol("Warehouse",20,INK));
        TextView name=type(name(location),16,770,INK);pad(name,6,0);place.addView(name);
        place.addView(symbol("ChevronDown",16,DIM));place.setMinimumHeight(dp(48));press(place,WHITE,12,()->{
            List<JSONObject> sources=new ArrayList<>();ArrayList<String> names=new ArrayList<>();
            for(JSONObject loc:orderedLocations())if(!loc.optBoolean("workshop")){sources.add(loc);names.add(s(loc,"name"));}
            new AlertDialog.Builder(this).setTitle("Взять со склада").setItems(names.toArray(new String[0]),(d,n)->{
                int to=sources.get(n).optInt("id");if(to!=location)load(to,()->{home();basket();});
            }).show();
        });
        add(body,place,0);topAction("Ellipsis","Действия с набором",()->{
            ArrayList<String> options=new ArrayList<>(Arrays.asList("Выбрать склад","История выдач"));
            if(lines.length()>0)options.add("Очистить набор");
            new AlertDialog.Builder(this).setItems(options.toArray(new String[0]),(d,n)->{
                if(n==0)place.performClick();else if(n==1)journal(0,location);else confirm("Очистить набор?","Остатки не изменятся","Очистить",()->{
                    cartSave(new JSONArray());prefs.edit().remove(k+"memo").apply();replace();basket();
                });
            }).show();
        });
        if(lines.length()==0){
            ImageView basket=symbol("ShoppingBasket",35,DIM);add(body,basket,36);basket.getLayoutParams().height=dp(35);
            TextView msg=type("Набор пока пуст",22,800,INK);msg.setGravity(17);add(body,msg,12);
            TextView hint=type("Соберите несколько деталей на один ремонт.",14,560,DIM);hint.setGravity(17);add(body,hint,6);
        }
        LinearLayout actions=line();flex(actions,iconButton("Каталог","Plus",SURFACE,()->catalog("basket")));
        flex(actions,iconButton("Сканер","ScanBarcode",PALE,this::scanBasket));divider((LinearLayout)current);pin(actions);
        for(JSONObject x:rows(lines)){
            JSONObject p=part(x.optInt("part"));
            EditText q=field(p==null?"Товар недоступен":s(p,"name")+" · есть "+p.optInt("quantity"),s(x,"amount"),2);
            watch(q,()->{set(x,"amount",integer(q));cartSave(lines);});
            action("Убрать",()->{for(int i=0;i<lines.length();i++)if(lines.opt(i)==x)lines.remove(i);cartSave(lines);replace();basket();});
        }
        if(lines.length()==0)return;
        EditText memo=field("Комментарий",prefs.getString(k+"memo",""));
        watch(memo,()->prefs.edit().putString(k+"memo",value(memo)).remove(k+"token").apply());
        Consumer<JSONObject> setup=r->{
            List<String> labels=new ArrayList<>();labels.add("Без привязки");
            JSONArray jobs=array(r,"items");
            for(JSONObject j:rows(jobs))labels.add(jobName(j));
            Spinner job=staff()?null:select("Ремонт",labels,0);
            pinAction(staff()?"Выдать в мастерскую":"Взять в мастерскую","Check",()->{
                int total=0;
                for(JSONObject x:rows(lines)){
                    JSONObject p=part(x.optInt("part"));int n=x.optInt("amount");
                    if(n<=0||p==null||n>p.optInt("quantity")){error("Проверьте количество · "+s(p,"name"));return;}total+=n;
                }
                JSONObject payload=obj("lines",lines,"location",location,"memo",value(memo));
                int i=job==null?0:job.getSelectedItemPosition();if(i>0)set(payload,"job",jobs.optJSONObject(i-1).optLong("id"));
                String key=prefs.getString(k+"token",token());set(payload,"token",key);
                confirm("Подтвердить выдачу?",(i==0?name(location)+" → "+name(workshopId()):labels.get(i))+" · "+total+" шт.",staff()?"Выдать":"Взять",()->{
                    prefs.edit().putString(k+"token",key).apply();
                    send("stock/workshop/dispatch",payload,x->{
                        cartSave(new JSONArray());prefs.edit().remove(k+"memo").apply();
                        if(lines.length()==1){
                            JSONObject first=lines.optJSONObject(0),part=part(first.optInt("part"));
                            receipt("Выдача завершена",part,first.optInt("amount"),location,workshopId(),part.optInt("quantity"),-1);
                        }else afterWorkshop("Детали в мастерской");
                    });
                });
            });
        };
        if(staff())setup.accept(obj());else get("stock/jobs",setup);
    }
    void reports(){
        screen("Отчёты");long n=0;for(JSONObject p:rows(array(db,"items")))n+=p.optInt("quantity");
        heading(name(location)+" · "+n+" шт.");note("Товаров · "+array(db,"items").length());
        action("Расширенные отчёты",()->desk("reports",0));
        for(JSONObject p:rows(array(db,"items")))link(s(p,"name"),p.optInt("quantity")+" шт.",null,()->card(p.optInt("id")));
        refresh=()->{replace();reports();};
    }
    void journal(int pid){journal(pid,0);}
    void journal(int pid,int scope){
        screen(pid==0?(staff()?"Журнал":"Мои выдачи"):"История товара");
        if(pid!=0&&part(pid)!=null)heading(s(part(pid),"name"));
        Rail bar=new Rail(false);bar.warehouses=true;bar.setBackground(null);pad(bar,0,0);bar.setClipToOutline(false);bar.setWillNotDraw(false);
        HorizontalScrollView placesScroll=new HorizontalScrollView(this);placesScroll.setHorizontalScrollBarEnabled(false);
        placesScroll.addView(bar);add(placesScroll);
        LinearLayout filters=column(),search=line();EditText q=searchField("Товар, код или операция");
        round(q,SURFACE,16);pad(q,13,12);q.setSingleLine(true);q.setMinHeight(dp(48));flex(search,q);
        search.addView(new Space(this),dp(6),1);
        search.addView(roundButton("SlidersHorizontal","Фильтры и даты",SURFACE,()->{filters.setVisibility(filters.getVisibility()==0?8:0);motion(filters,0,-6,155);}));add(body,search,12);
        add(body,filters,0);filters.setVisibility(8);LinearLayout base=body;body=filters;
        EditText from=field("С даты · ГГГГ-ММ-ДД",""),until=field("По дату · ГГГГ-ММ-ДД","");
        List<String> kinds=Arrays.asList("","create","receive","issue","return","transfer_in","transfer_out","workshop_in","workshop_out","doc_in","doc_out");
        List<String> labels=new ArrayList<>();for(String k:kinds)labels.add(k.isEmpty()?"Все движения":title(k));
        Spinner type=select("Операция",labels,0);
        ArrayList<String> places=new ArrayList<>();places.add("Все склады");List<JSONObject> scoped=orderedLocations();for(JSONObject l:scoped)places.add(s(l,"name"));
        Spinner loc=select("Склад",places,scope>0?places.indexOf(name(scope)):0);loc.setVisibility(8);filters.getChildAt(filters.getChildCount()-2).setVisibility(8);
        action("Сбросить",()->{requested=tab;replace();journal(pid);});
        LinearLayout list=column();
        class History {
            String url;
            void first(){
                url="stock/history?q="+Uri.encode(value(q));
                if(pid>0)url+="&part="+pid;
                if(loc.getSelectedItemPosition()>0)url+="&location="+scoped.get(loc.getSelectedItemPosition()-1).optInt("id");
                if(type.getSelectedItemPosition()>0)url+="&kind="+kinds.get(type.getSelectedItemPosition());
                try{
                    if(!value(from).isEmpty())url+="&from="+LocalDate.parse(value(from)).atStartOfDay(ZoneId.systemDefault()).toInstant();
                    if(!value(until).isEmpty())url+="&until="+LocalDate.parse(value(until)).plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant();
                }catch(Exception e){error("Укажите дату в формате ГГГГ-ММ-ДД");return;}
                next(null);
            }
            void next(Button more){
                String request=url;
                get(request,r->{
                    if(!url.equals(request))return;
                    Runnable settle=flow.reflow(list);
                    if(more==null)list.removeAllViews();else list.removeView(more);
                    for(JSONObject m:rows(array(r,"items")))movementRow(list,m);
                    settle.run();
                    if(list.getChildCount()==0)add(list,label("Движений нет",16,DIM),8);
                    if(!s(r,"next").isEmpty()){
                        url=url.split("&before=")[0]+"&before="+s(r,"next");Button btn=soft("Ещё",()->{});btn.setOnClickListener(v->next(btn));add(list,btn,6);
                    }
                });
            }
        }
        History h=new History();action("Обновить журнал",h::first);body=base;add(list);refresh=h::first;
        journalScopes(bar,places,loc,h::first);
        if(scope>0&&loc.getSelectedItemPosition()>2){int idx=loc.getSelectedItemPosition();placesScroll.post(()->placesScroll.scrollTo(Math.max(0,bar.getChildAt(idx).getLeft()-dp(18)),0));}
        Runnable run=()->{if(list.isAttachedToWindow())h.first();};
        watch(q,()->{q.removeCallbacks(run);q.postDelayed(run,240);});h.first();
    }
}
