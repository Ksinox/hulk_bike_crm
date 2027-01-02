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


abstract class Launcher extends Terminal {
    void navigate(int which){
        if(db==null)return;
        clearStack();requested=which;
        switch(which){case 0:home();break;case 1:categories();break;case 2:journal(0);break;case 3:preferences();break;}
    }
    public void back(){
        if(tab>0){home();return;}
        super.back();
    }
    TextView centered(String name,int size,int weight,int color){
        TextView v=type(name,size,weight,color);v.setGravity(17);return v;
    }
    LinearLayout centerBox(){LinearLayout box=column();box.setGravity(17);return box;}
    void gap(LinearLayout l,int n){l.addView(new Space(this),dp(n),1);}
    TextView titleLine(String name,LinearLayout root){
        TextView v=type(name,20,800,INK);flex(root,v);return v;
    }
    LinearLayout scanTile(){
        LinearLayout l=line();pad(l,compactHome()?16:21,compactHome()?8:13);l.setMinimumHeight(dp(compactHome()?88:116));press(l,0xff2054f4,26,()->choose("scan"));
        l.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x33ffffff),
            new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff1846db,0xff2158ff}){{setCornerRadius(dp(26));}},null));
        LinearLayout w=column();TextView t=type("Сканировать",25,800,Color.WHITE);
        t.setAutoSizeTextTypeUniformWithConfiguration(15,25,1,2);t.setMaxLines(1);w.addView(t,MATCH,dp(36));
        TextView subtitle=type("Найти по штрихкоду",14,650,Color.WHITE);subtitle.setMaxLines(1);subtitle.setAutoSizeTextTypeUniformWithConfiguration(11,14,1,2);w.addView(subtitle,MATCH,dp(22));flex(l,w);
        ImageView code=symbol(dark?"heroNight":"hero",94,0);
        l.addView(code,dp(getResources().getConfiguration().screenWidthDp<355?74:94),dp(63));return l;
    }
    boolean compactHome(){return getResources().getConfiguration().screenHeightDp<745;}
    boolean directorHome(){return admin()&&!adminView;}
    String homeKey(String section){return "home.3."+owner()+"."+section;}
    List<String> homeDefaults(){
        return new ArrayList<>(staff()?Arrays.asList("new:sale","create","ongoing"):Arrays.asList("floor","ongoing","incoming"));
    }
    List<String> defaultBlocks(){
        if(directorHome())return new ArrayList<>(Collections.singletonList("recent"));
        return new ArrayList<>(staff()?Arrays.asList("waiting","active","recent"):Arrays.asList("waiting","active"));
    }
    List<String> homeActions(){
        List<String> result=homeDefaults();
        for(String k:Arrays.asList("incoming","ongoing","floor","catalog","docs","requests","new:sale","return","basket"))
            if(!result.contains(k))result.add(k);
        if(staff())result.add("newTask");
        if(directorHome())Collections.addAll(result,"new:move","suppliers","locations","deletions");
        return result;
    }
    List<String> homeOrder(String section,List<String> allowed,List<String> defaults){
        String saved=prefs.getString(homeKey(section),null);
        if(saved==null)return defaults;
        ArrayList<String> order=new ArrayList<>();
        for(String k:saved.split(","))if(allowed.contains(k)&&!order.contains(k))order.add(k);
        return order;
    }
    String homeLabel(String k){
        switch(k){
            case "floor":return "Склад";
            case "ongoing":return staff()?"Ремонты":"Текущие ремонты";
            case "incoming":return "Заявки";
            case "new:sale":return staff()?"Выдать":"Взять";
            case "create":return "Добавить товар";
            case "catalog":return "Товары";
            case "docs":return "Журнал";
            case "requests":return staff()?"На выдачу":"Мои запросы";
            case "newTask":return "Создать заявку";
            case "return":return "Мастерская";
            case "basket":return "Набор деталей";
            case "new:move":return "Переместить";
            case "suppliers":return "Поставщики";
            case "locations":return "Склады";
            case "deletions":return "Удаление";
            case "recent":return "Последние операции";
            case "active":return "Текущие ремонты";
            case "waiting":return "Заявки на ремонт";
            default:return "";
        }
    }
    String homeIcon(String k){
        switch(k){
            case "floor":case "locations":return "Warehouse";
            case "ongoing":case "active":return "Wrench";
            case "incoming":case "waiting":return "ClipboardList";
            case "new:sale":return "PackageOpen";
            case "create":return "PackagePlus";
            case "catalog":return "Package";
            case "docs":case "recent":return "History";
            case "requests":return "PackageCheck";
            case "newTask":return "PlusCircle";
            case "return":return "Bike";
            case "basket":return "ShoppingBasket";
            case "new:move":return "ArrowLeftRight";
            case "suppliers":return "Truck";
            case "deletions":return "Trash2";
            default:return "LayoutGrid";
        }
    }
    ImageView homeImage(String k,int size){
        switch(k){
            case "floor":case "ongoing":case "incoming":{
                int n="floor".equals(k)?0:"ongoing".equals(k)?1:2;
                ImageView v=art17("work_art",n,size);v.setTag("work-"+n);v.setTransitionName("work-"+n);return v;
            }
            case "return":{
                ImageView v=symbol("hub1",size,0);v.setTag("shop-art");v.setTransitionName("shop-art");return v;
            }
            case "suppliers":return symbol("hub0",size,0);
        }
        String art=null;
        switch(k){
            case "new:sale":art="issue";break;
            case "create":art="new";break;
            case "docs":art="journal";break;
            case "catalog":art="catalog";break;
            case "basket":art="basket";break;
        }
        return art==null?symbol(homeIcon(k),size-6,BLUE):symbol("quick-"+art+(dark?"Night":""),size-5,0);
    }
    void homeAction(String k){
        if(!homeActions().contains(k))return;
        switch(k){
            case "floor":floor(0);break;
            case "requests":requests();break;
            case "deletions":deletions();break;
            case "suppliers":suppliers(null);break;
            case "newTask":newTask();break;
            case "create":if(directorHome())catalog("receive");else product(null,"");break;
            case "new:sale":case "basket":
                if(shop())load(1,()->{home();choose(k);});else choose(k);
                break;
            default:choose(k);
        }
    }
    void quietPreview(View child){
        child.setClickable(false);child.setFocusable(false);child.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        if(child instanceof ViewGroup){
            ViewGroup group=(ViewGroup)child;
            for(int i=0;i<group.getChildCount();i++)quietPreview(group.getChildAt(i));
        }
    }
    TextView shortText(String text,int size,int weight,int color){
        TextView v=type(text,size,weight,color);v.setMaxLines(1);v.setEllipsize(TextUtils.TruncateAt.END);return v;
    }
    void homeMovement(LinearLayout list,JSONObject m,boolean small){
        LinearLayout row=line(),description=column();pad(row,0,small?6:9);
        row.addView(thumbnail(part(m.optInt("part")),small?40:48));gap(row,4);
        TextView title=shortText(s(m,"name")+(m.optBoolean("archived")?" · архив":""),15,770,INK);
        title.setTag("row-title");description.addView(title);
        add(description,shortText(when(m,false)+" · "+route(m),12,590,DIM),4);flex(row,description);
        gap(row,4);String qty=signed(m);row.addView(type(qty,15,800,qty.startsWith("+")?GREEN:INK));
        row.setTag("flow:move:"+s(m,"id"));press(row,WHITE,12,()->movement(m));
        if(list.getChildCount()>0)divider(list);add(list,row,0);
    }

    // One instance per open screen. Navigation restores its view, its search state and its task subscription together.
    class Home {
        final boolean edit,small;
        final List<String> allowed=homeActions();
        final List<String> keys=homeOrder("buttons",allowed,homeDefaults());
        final List<String> blocks=homeOrder("blocks",Arrays.asList("waiting","active","recent"),defaultBlocks());
        final LinearLayout scan=scanTile(),deck=column(),priority=column(),blockMenu=column();
        final Map<String,LinearLayout> cards=new LinkedHashMap<>();
        final Map<String,TextView> badges=new LinkedHashMap<>();
        final Map<String,Switch> switches=new LinkedHashMap<>();
        boolean scanner=prefs.getBoolean(homeKey("scanner"),true);
        JSONObject data;
        List<JSONObject> open=new ArrayList<>(),currentJobs=new ArrayList<>(),tickets=new ArrayList<>();
        String marked="";
        int revision=0;
        Home(boolean editing){edit=editing;small=compactHome();}
        void attach(){
            if(edit){
                note("Удерживайте кнопку и перетащите её на нужное место. Можно также нажать две кнопки по очереди.");
                quietPreview(scan);
            }
            add(body,scan,small?10:16);
            add(body,deck,0);add(body,priority,0);
            showButtons();
            if(edit)settings();
            if(!edit)refresh=()->render(false);
            render(false);
            watchTasks(this::update);
        }
        void update(JSONObject next){
            int stamp=++revision;
            data=next;open.clear();currentJobs.clear();tickets.clear();
            int fresh=0;
            for(JSONObject t:rows(array(next,"tasks"))){
                if(t.isNull("employee")){open.add(t);if(unseen(t))fresh++;}
                else currentJobs.add(t);
            }
            badge("incoming",staff()?open.size():fresh,true);
            badge("ongoing",currentJobs.size(),false);
            badge("requests",requestCount(next),true);
            badge("deletions",next.optInt("deletions"),true);
            render(true);
            if(staff()&&requestCount(next)>0)fetch("stock/part-requests",null,result->{
                if(stamp!=revision)return;
                for(JSONObject item:rows(array(result,"items")))if("waiting".equals(s(item,"status")))tickets.add(item);
                render(true);
            },true,e->{if(stamp==revision)render(false);});
        }
        void badge(String k,int n,boolean highlight){
            TextView counter=badges.get(k);if(counter==null)return;
            counter.setText(String.valueOf(n));counter.setVisibility(n>0?View.VISIBLE:View.GONE);
            counter.setContentDescription((k.equals("incoming")&&!staff()?"Новых заявок · ":homeLabel(k)+" · ")+n);
            counter.setTextColor(highlight?WHITE:BLUE);round(counter,highlight?BLUE:PALE,12);
        }
        LinearLayout tile(String k){
            LinearLayout b=centerBox();b.setTag(k);b.setMinimumHeight(dp(small?82:96));
            FrameLayout box=new FrameLayout(Launcher.this);
            ImageView image=homeImage(k,small?35:41);
            FrameLayout.LayoutParams art=new FrameLayout.LayoutParams(image.getLayoutParams());art.gravity=Gravity.CENTER;
            box.addView(image,art);
            if(Arrays.asList("incoming","ongoing","requests","deletions").contains(k)){
                TextView badge=centered("",12,800,Color.WHITE);
                badge.setMinimumWidth(dp(21));pad(badge,5,0);
                badge.setVisibility(View.GONE);
                badge.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
                FrameLayout.LayoutParams p=new FrameLayout.LayoutParams(WRAP,dp(21),Gravity.TOP|Gravity.END);
                p.rightMargin=dp(6);box.addView(badge,p);badges.put(k,badge);
            }
            b.addView(box,MATCH,dp(small?36:43));
            TextView label=centered(homeLabel(k),14,780,INK);
            label.setMaxLines(2);pad(label,3,0);
            label.setAutoSizeTextTypeUniformWithConfiguration(11,14,1,2);
            add(b,label,small?3:5);label.getLayoutParams().height=dp(32);
            press(b,SURFACE,20,()->{
                if(!edit){homeAction(k);return;}
                if(!marked.isEmpty()){
                    String from=marked;marked="";highlight(from,false);reorder(keys,from,k,this::showButtons);
                }else{marked=k;highlight(k,true);}
            });
            if(edit)draggable(b,k,keys,this::showButtons);
            return b;
        }
        void highlight(String key,boolean active){
            View v=cards.get(key);if(v==null)return;
            v.setSelected(active);
            if(active)round(v,PALE,20);
            else v.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x192054f4),Dashboard.shape(SURFACE,dp(20)),null));
        }
        void draggable(View v,String key,List<String> group,Runnable repaint){
            v.setOnLongClickListener(item->{
                if(group.size()<2||!group.contains(key))return false;
                highlight(marked,false);marked="";
                return item.startDragAndDrop(ClipData.newPlainText("position",key),new View.DragShadowBuilder(item),key,0);
            });
            v.setOnDragListener((target,e)->{
                if(!group.contains(key)||!(e.getLocalState() instanceof String)||!group.contains((String)e.getLocalState()))return false;
                String from=(String)e.getLocalState();
                switch(e.getAction()){
                    case DragEvent.ACTION_DRAG_STARTED:if(from.equals(key))target.setAlpha(.45f);break;
                    case DragEvent.ACTION_DRAG_ENTERED:if(!from.equals(key))target.setAlpha(.7f);break;
                    case DragEvent.ACTION_DRAG_EXITED:if(!from.equals(key))target.setAlpha(1);break;
                    case DragEvent.ACTION_DROP:
                        target.setAlpha(1);
                        target.post(()->reorder(group,from,key,repaint));break;
                    case DragEvent.ACTION_DRAG_ENDED:target.setAlpha(1);break;
                }
                return true;
            });
        }
        void reorder(List<String> group,String from,String to,Runnable repaint){
            int n=group.indexOf(to);
            if(n<0||!group.contains(from)||from.equals(to))return;
            group.remove(from);group.add(n,from);repaint.run();
        }
        void animateLayout(ViewGroup target){
            if(!target.isLaidOut()||!ValueAnimator.areAnimatorsEnabled())return;
            android.transition.ChangeBounds change=new android.transition.ChangeBounds();
            change.setDuration(235);change.setInterpolator(new DecelerateInterpolator(1.7f));
            android.transition.TransitionManager.beginDelayedTransition(target,change);
        }
        void showButtons(){
            animateLayout(deck);
            scan.setVisibility(scanner?View.VISIBLE:View.GONE);
            int count=(keys.size()+2)/3;
            while(deck.getChildCount()<count)add(deck,line(),7);
            for(int i=0;i<deck.getChildCount();i++)((LinearLayout)deck.getChildAt(i)).removeAllViews();
            while(deck.getChildCount()>count)deck.removeViewAt(deck.getChildCount()-1);
            for(int i=0;i<keys.size();i++){
                String key=keys.get(i);
                if(!cards.containsKey(key))cards.put(key,tile(key));
                LinearLayout tile=cards.get(key);tile.setAlpha(1);
                flex((LinearLayout)deck.getChildAt(i/3),tile);
            }
            if(count>0)((LinearLayout.LayoutParams)deck.getChildAt(0).getLayoutParams()).topMargin=dp(small?9:13);
            if(data!=null){
                int fresh=0;for(JSONObject t:open)if(unseen(t))fresh++;
                badge("incoming",staff()?open.size():fresh,true);badge("ongoing",currentJobs.size(),false);
                badge("requests",requestCount(data),true);badge("deletions",data.optInt("deletions"),true);
            }
        }
        void section(String text,Runnable more){
            LinearLayout head=line();
            TextView title=titleLine(text,head);
            title.setMaxLines(1);title.setAutoSizeTextTypeUniformWithConfiguration(15,20,1,2);
            title.getLayoutParams().height=dp(32);
            LinearLayout all=line();all.addView(type("Все",14,730,BLUE));all.addView(symbol("ChevronRight",17,BLUE));
            all.setMinimumHeight(dp(44));all.setMinimumWidth(dp(54));all.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
            press(all,WHITE,12,more);head.addView(all);add(priority,head,small?5:12);
        }
        void repair(JSONObject item,boolean waiting){
            section(waiting?(unseen(item)?"Новая заявка":"Заявки на ремонт"):"Текущие ремонты",()->taskList(!waiting));
            LinearLayout list=column();add(priority,list,0);taskRow(list,item);
            if(waiting&&!staff())add(priority,iconButton("Взять в работу","Check",BLUE,()->takeTask(item)),6);
        }
        void issue(){
            section("На выдачу · "+requestCount(data),Launcher.this::requests);
            if(tickets.isEmpty()){
                add(priority,row("Запросы механиков","Посмотреть нужные детали","PackageOpen",Launcher.this::requests),0);return;
            }
            int n=0;
            for(JSONObject ticket:tickets){
                if(n++==3)break;
                if(n>1)divider(priority);
                LinearLayout item=line(),text=column();pad(item,0,small?6:9);item.setMinimumHeight(dp(56));
                JSONObject p=part(ticket.optInt("part"));
                item.addView(p==null?symbol("Package",38,BLUE):thumbnail(p,42));gap(item,4);
                text.addView(shortText(s(ticket,"name"),15,780,INK));
                add(text,shortText(s(ticket,"vehicle")+" · "+s(ticket,"mechanic"),12,610,DIM),4);flex(item,text);
                gap(item,4);item.addView(type(s(ticket,"amount")+" шт.",15,790,BLUE));item.addView(symbol("ChevronRight",16,DIM));
                press(item,WHITE,12,()->requestDecision(ticket));add(priority,item,0);
            }
        }
        void render(boolean changed){
            priority.removeAllViews();
            int deletions=data!=null&&directorHome()?data.optInt("deletions"):0;
            if(deletions>0){
                LinearLayout notification=row("На удаление · "+deletions,"Требуется решение директора","Trash2",Launcher.this::deletions);
                add(priority,notification,6);
            }
            if(staff()&&data!=null&&requestCount(data)>0)issue();
            else{
                JSONObject fresh=null;
                for(JSONObject t:open)if(unseen(t)){fresh=t;break;}
                if(fresh!=null)repair(fresh,true);
                else for(String key:blocks){
                    if("waiting".equals(key)&&!open.isEmpty()){repair(open.get(0),true);break;}
                    if("active".equals(key)&&!currentJobs.isEmpty()){repair(currentJobs.get(0),false);break;}
                    if("recent".equals(key)){
                        section(homeLabel(key),()->navigate(2));
                        LinearLayout list=column();add(priority,list,0);
                        int shown=0;for(JSONObject m:rows(array(db,"history"))){
                            homeMovement(list,m,small||deletions>0);if(++shown==3)break;
                        }
                        if(shown==0)add(list,label("Пока нет операций",14,DIM),2);
                        break;
                    }
                }
            }
            if(priority.getChildCount()==0&&(!blocks.isEmpty()||!scanner&&keys.isEmpty())){
                if(data==null)add(priority,label("Проверяем заявки…",14,DIM),10);
                else if(!blocks.isEmpty())add(priority,row("Нет активных заданий","Открыть мастерскую","Wrench",Launcher.this::shopHub),8);
                else if(!edit)add(priority,row("Настройка главной","Выбрать кнопки и блоки","LayoutGrid",Launcher.this::configureBlocks),8);
            }
            if(edit)quietPreview(priority);
            if(changed&&priority.isLaidOut())motion(priority,0,5,170);
        }
        void settings(){
            heading("Быстрые действия");
            for(String key:allowed){
                String title="floor".equals(key)?"Склад мастерской":homeLabel(key);
                LinearLayout r=row(title,"",homeIcon(key),null);
                Switch sw=toggle("",keys.contains(key));switches.put(key,sw);sw.setContentDescription(title);
                sw.setOnCheckedChangeListener((v,on)->{
                    if(on){if(!keys.contains(key))keys.add(key);}
                    else keys.remove(key);
                    highlight(marked,false);marked="";showButtons();render(false);
                });
                r.addView(sw);r.setOnClickListener(v->sw.toggle());add(body,r,0);divider(body);
            }
            heading("Блоки главной");
            LinearLayout r=row("Сканер","Над быстрыми действиями","ScanBarcode",null);
            Switch sw=toggle("",scanner);sw.setContentDescription("Сканер");
            sw.setOnCheckedChangeListener((v,on)->{scanner=on;showButtons();render(false);});
            r.addView(sw);r.setOnClickListener(v->sw.toggle());add(body,r,0);
            note("Под кнопками виден один блок. Перетащите нужный выше. Если он пуст, появится следующий. "+
                (staff()?"Запросы на выдачу всегда идут первыми.":"Новые заявки всегда идут первыми."));
            add(blockMenu);showBlockMenu();
            action("Вернуть по умолчанию",()->{
                for(String k:allowed)switches.get(k).setChecked(homeDefaults().contains(k));
                keys.clear();keys.addAll(homeDefaults());sw.setChecked(true);
                blocks.clear();blocks.addAll(defaultBlocks());
                showBlockMenu();showButtons();render(false);scroll.smoothScrollTo(0,0);
            });
            action("Посмотреть результат",()->scroll.smoothScrollTo(0,0));
            pinAction("Сохранить","Check",()->{
                prefs.edit().putString(homeKey("buttons"),String.join(",",keys)).putString(homeKey("blocks"),String.join(",",blocks))
                    .putBoolean(homeKey("scanner"),scanner).apply();home();
            });
        }
        final Map<String,LinearLayout> blockRows=new LinkedHashMap<>();
        void showBlockMenu(){
            animateLayout(blockMenu);blockMenu.removeAllViews();
            List<String> sequence=new ArrayList<>(blocks);
            for(String key:Arrays.asList("waiting","active","recent"))if(!sequence.contains(key))sequence.add(key);
            for(String key:sequence){
                if(!blockRows.containsKey(key)){
                    LinearLayout r=row(homeLabel(key),"","GripVertical",null);
                    Switch sw=toggle("",blocks.contains(key));sw.setContentDescription(homeLabel(key));sw.setTag("switch");
                    r.addView(sw);r.setOnClickListener(v->sw.toggle());
                    sw.setOnCheckedChangeListener((v,on)->{
                        if(on==blocks.contains(key))return;
                        if(on)blocks.add(key);else blocks.remove(key);
                        showBlockMenu();render(false);
                    });
                    draggable(r,key,blocks,()->{showBlockMenu();render(true);});
                    blockRows.put(key,r);
                }
                LinearLayout r=blockRows.get(key);r.setAlpha(1);
                ((Switch)r.findViewWithTag("switch")).setChecked(blocks.contains(key));
                add(blockMenu,r,0);
            }
        }
    }

    void configureBlocks(){
        screen("Настройка главной");new Home(true).attach();
    }
    void home(){
        clearStack();requested=0;screen("");
        LinearLayout top=line(),who=column(),brand=line(),where=line();
        brand.addView(symbol(dark?"logoNight":"logo",21,0));gap(brand,5);
        brand.addView(type("Халк Байк  ·  "+role(),13,650,DIM));who.addView(brand);
        TextView name=type(staff()?name(location):"Мастерская",27,800,INK);name.setMaxLines(2);name.setEllipsize(TextUtils.TruncateAt.END);
        where.addView(name,new LinearLayout.LayoutParams(WRAP,WRAP,1));gap(where,5);if(staff())where.addView(symbol("ChevronDown",21,INK));
        add(who,where,3);where.getLayoutParams().width=WRAP;if(staff())press(who,WHITE,14,this::chooseLocation);
        flex(top,who);top.addView(roundButton(adminView?"UserRoundCog":demo?"Wrench":staffIcon(me),"Профиль",PALE,this::profile));
        top.getChildAt(1).setTransitionName("profile");add(body,top,12);
        body.setPadding(dp(18),0,dp(18),dp(compactHome()?8:14));
        new Home(false).attach();
    }
    LinearLayout hubTile(boolean supplier){
        LinearLayout b=column();pad(b,getResources().getConfiguration().screenWidthDp<355?10:14,12);FrameLayout art=new FrameLayout(this);
        if(supplier)art.addView(symbol("hub0",116,0),MATCH,MATCH);
        else for(int i=1;i>=0;i--){
            ImageView p=art17("cat_art",i,100);p.setTag("catalogue-"+i);p.setTransitionName("catalogue-"+i);
            int w=dp(getResources().getConfiguration().screenWidthDp<365?78:96);
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(w,w,Gravity.CENTER);lp.leftMargin=dp(i==1?-28:28);art.addView(p,lp);
        }
        b.addView(art,MATCH,dp(110));TextView h=type(supplier?"Поставщики":"Товары",19,800,INK);
        h.setMaxLines(1);h.setAutoSizeTextTypeUniformWithConfiguration(13,19,1,2);b.addView(h,MATCH,dp(27));
        add(b,type(supplier?"Контакты":"Поиск и остатки",13,560,DIM),3);
        press(b,SURFACE,22,()->{if(supplier)suppliers(null);else catalogue();});return b;
    }
    void categories(){
        screen("Категории");LinearLayout two=line();flex(two,hubTile(false));if(directorHome())flex(two,hubTile(true));add(body,two,7);
        LinearLayout shop=line();pad(shop,19,9);LinearLayout word=column();
        word.addView(type("Мастерская",20,800,INK));add(word,type("Склад, ремонты\nи заявки",14,550,DIM),5);flex(shop,word);
        ImageView icon=symbol("hub1",110,0);icon.setTag("shop-art");icon.setTransitionName("shop-art");shop.addView(icon);press(shop,PALE,23,this::shopHub);add(body,shop,12);
        if(!staff()&&!shop())link("Набор деталей","","ShoppingBasket",this::basket);
    }
    void preferences(){
        screen("Настройки");identity(()->profile());
        heading("Приложение");
        link("Сканер","Считывание, звук и набор деталей","ScanBarcode",this::scannerSettings);
        link("Внешний вид",dark?"Тёмная тема":"Светлая тема","Palette",this::appearance);
        link("Настройка главной","Кнопки и блоки","LayoutGrid",this::configureBlocks);
        link("Проверить обновления","","Download",()->Update.check(this));
        heading("Склад");link("Склады",directorHome()?"Названия и изображения":name(location),"Warehouse",()->locations(0));
        if(directorHome()){
            link("Кто подтверждает расход","","ShieldCheck",this::policy);
            link("Удаление товаров","Запросы и восстановление","Trash2",this::deletions);
        }
    }
    void identity(Runnable click){
        LinearLayout r=row(s(me,"name"),role()+(click!=null?" · Профиль":""),null,click);
        ImageView badge=symbol(adminView?"UserRoundCog":demo?"Wrench":staffIcon(me),64,BLUE);badge.setTransitionName("profile");pad(badge,16,16);round(badge,PALE,21);
        r.addView(badge,0);r.addView(new Space(this),1,new LinearLayout.LayoutParams(dp(12),1));
        TextView identityName=r.findViewWithTag("row-title");identityName.setTextSize(25);
        if(click==null)identityName.setTag("focus15");add(body,r,0);divider(body);
    }
    void staffIcons(){
        screen("Значки сотрудников");
        get("stock/staff-icons",data->{
            for(JSONObject u:rows(array(data,"items"))){
                String role=s(u,"role");
                String label="mechanic".equals(role)?"Механик":"admin".equals(role)?"Администратор":
                    "director".equals(role)?"Директор":"Программист";
                link(s(u,"name"),label.equals(s(u,"name"))?"":label,staffIcon(u),()->selectIcon(u));
            }
        });
    }
    void selectIcon(JSONObject u){
        screen("Значок сотрудника");heading(s(u,"name"));
        String[] selected={staffIcon(u)};
        String[] titles={"Директор","Программист","Механик","Администратор"};
        String[][] names={{"Щит","Знак качества","Ключ"},{"Монитор","Телефон","Слои"},
            {"Гаечный ключ","Молоток","Шестерёнка"},{"Управление","Чек-лист","Команда"}};
        Map<String,ImageView> icons=new LinkedHashMap<>();
        Runnable mark=()->{
            for(Map.Entry<String,ImageView> entry:icons.entrySet()){
                boolean active=entry.getKey().equals(selected[0]);ImageView image=entry.getValue();
                image.setSelected(active);image.setColorFilter(active?BLUE:INK);
                GradientDrawable bg=Dashboard.shape(active?PALE:SURFACE,dp(16));
                if(active)bg.setStroke(dp(2),BLUE);
                image.setBackground(bg);
            }
        };
        for(int i=0;i<titles.length;i++){
            note(titles[i]);LinearLayout choices=line();
            for(int j=0;j<3;j++){
                String key=STAFF_ICONS[i][j];ImageView icon=symbol(key,30,INK);icons.put(key,icon);
                icon.setContentDescription(titles[i]+" · "+names[i][j]);pad(icon,12,16);
                icon.setOnClickListener(v->{selected[0]=key;mark.run();motion(icon,0,4,160);});
                flex(choices,icon);icon.getLayoutParams().height=dp(62);
            }
            add(body,choices,0);
        }
        mark.run();
        pinAction("Сохранить","Check",()->send("stock/staff-icons",obj("id",u.optLong("id"),"icon",selected[0]),res->{
            if(me.optLong("id")==u.optLong("id"))set(me,"stockIcon",selected[0]);
            home();profile();staffIcons();toast("Значок сохранён");
        }));
    }
    void profile(){
        screen("Профиль");identity(null);
        if(db.optBoolean("adminPreview")||db.optBoolean("canSwitch")){
            heading("Проверить другую роль");
            String[] titles={"Директор","Механик","Администратор"},keys={"ShieldCheck","Wrench","UserRoundCog"};
            int selected=adminView?2:demo?1:0;
            for(int i=0;i<titles.length;i++){
                int roleIndex=i;
                boolean available=i==0||db.optBoolean(i==1?"canSwitch":"adminPreview");
                LinearLayout item=line();pad(item,8,7);item.setMinimumHeight(dp(52));
                ImageView avatar=symbol(keys[i],34,i==selected?BLUE:INK);pad(avatar,9,9);
                round(avatar,i==selected?PALE:SURFACE,17);item.addView(avatar);gap(item,5);
                flex(item,type(titles[i],16,740,INK));
                if(i==selected){
                    item.addView(symbol("Check",18,BLUE));item.setSelected(true);
                    item.setElevation(dp(2));item.setTranslationZ(dp(1));
                }
                item.setContentDescription("Роль "+titles[i]);
                if(available)press(item,WHITE,15,()->{if(roleIndex!=selected)previewRole(roleIndex);});
                else item.setAlpha(.46f);
                add(body,item,0);
            }
            note("Переключение доступно только в Preview. Действия сохраняются в тестовой базе.");
        }
        if(admin()&&!adminView)link("Значки сотрудников","","UsersRound",this::staffIcons);
        link("Настройки приложения","","Settings",()->navigate(3));
        if(!demo){
            link("Изменить пароль","","KeyRound",this::changePassword);
            LinearLayout logout=row("Выйти","","LogOut",this::logout);
            ((TextView)logout.findViewWithTag("row-title")).setTextColor(RED);add(body,logout,0);
        }else link("Вернуться к директору","","Undo2",()->previewRole(0));
    }
    void appearance(){
        screen("Внешний вид");heading("Тема");
        add(segments(new String[]{"Светлая","Тёмная"},dark?1:0,i->{
            Rail selector=(Rail)body.getChildAt(1);
            View cell=selector.getChildAt(i);
            Rect r=new Rect();cell.getGlobalVisibleRect(r);
            int[] p=new int[2];shell.getLocationOnScreen(p);
            int offset=scroll.getScrollY();
            View old=current;
            prefs.edit().putBoolean("night",i==1).apply();
            palette(i==1);shell.getRootView().setBackgroundColor(WHITE);
            ((View)tabs.getParent()).setBackgroundColor(WHITE);tabs.setBackgroundColor(WHITE);
            navigate(3);appearance();flow.stop();
            ScrollView nextScroll=scroll;nextScroll.post(()->nextScroll.scrollTo(0,offset));
            if(ValueAnimator.areAnimatorsEnabled()){
                View fresh=current;
                shell.addView(old,0);old.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                fresh.setAlpha(0);
                fresh.post(()->{
                    fresh.setAlpha(1);
                    if(current!=fresh){shell.removeView(old);return;}
                    android.animation.Animator reveal=ViewAnimationUtils.createCircularReveal(fresh,
                        r.centerX()-p[0],r.centerY()-p[1],0,(float)Math.hypot(shell.getWidth(),shell.getHeight())*1.55f/(float)Math.sqrt(2));
                    reveal.setDuration(245);reveal.setInterpolator(new android.view.animation.PathInterpolator(.27f,.75f,.12f,1));
                    reveal.addListener(new android.animation.AnimatorListenerAdapter(){
                        public void onAnimationEnd(android.animation.Animator a){if(old!=current)shell.removeView(old);}
                    });
                    reveal.start();
                });
            }
        }));
        heading("Вид каталога");LinearLayout example=column();
        Runnable preview=()->{
            Runnable settle=flow.reflow(example);example.removeAllViews();boolean grid=prefs.getBoolean("grid",false);
            LinearLayout rows=grid?line():column();example.addView(rows,MATCH,WRAP);
            List<JSONObject> samples=rows(array(db,"items"));
            samples.sort(Comparator.comparingInt(p->p.optBoolean("has_photo")?0:1));
            int n=0;for(JSONObject p:samples){productRow(rows,p,"");if(++n==2)break;}
            if(grid&&n==1)flex(rows,new Space(this));settle.run();
        };
        add(segments(new String[]{"Сетка","Список"},prefs.getBoolean("grid",false)?0:1,i->{
            prefs.edit().putBoolean("grid",i==0).apply();preview.run();
        }));
        add(example);preview.run();
        pin(button("Открыть склад",BLUE,()->catalog("")));
    }

    void chooseLocation(){
        hideKeys();Dialog sheet=bottomSheet();filterDialog=sheet;
        LinearLayout l=column();pad(l,18,16);round(l,WHITE,28);
        LinearLayout head=line();titleLine("Выбор склада",head);head.addView(roundButton("X","Закрыть",SURFACE,sheet::dismiss));l.addView(head);
        ScrollView scroll=new ScrollView(this);LinearLayout rows=column();scroll.addView(rows);l.addView(scroll,new LinearLayout.LayoutParams(MATCH,WRAP,1));
        for(JSONObject loc:orderedLocations()){
            int id=loc.optInt("id");LinearLayout r=row(name(id),id==location?"Активный склад":"",null,()->{sheet.dismiss();switchLocation(id,0);});
            r.addView(art17("work_art",loc.optInt("avatar",3),48),0);
            if(id==location){r.removeViewAt(r.getChildCount()-1);r.addView(symbol("Check",20,BLUE));}
            rows.addView(r);divider(rows);
        }
        if(admin())rows.addView(row("Склады","Добавить или переименовать","Boxes",()->{sheet.dismiss();locations(0);}));
        sheet.setContentView(l);Window w=sheet.getWindow();w.setBackgroundDrawable(new ColorDrawable(0));w.setGravity(Gravity.BOTTOM);w.setWindowAnimations(0);
        sheet.setOnDismissListener(d->{if(filterDialog==sheet)filterDialog=null;});
        sheet.show();w.setLayout(Math.min(shell.getWidth(),dp(510)),Math.min(shell.getHeight()*82/100,dp(94+rows.getChildCount()*36)));
        slideSheet(sheet,head);
    }
    void catalogue(){
        screen("Товары");topAction("Ellipsis","Действия",()->menu(toolbar));
        LinearLayout line=line();EditText query=searchField("Найти товар");flex(line,query);gap(line,7);line.addView(roundButton("ScanBarcode","Сканировать",PALE,()->scan(x->find(x,""))));add(line);
        LinearLayout result=column(),categories=column();add(result);add(body,categories,0);
        Map<String,Integer> counts=new LinkedHashMap<>();
        int count=0;for(JSONObject p:rows(array(db,"items")))if(!shop()||p.optInt("quantity")>0){
            String key=s(p,"category");if(!key.isEmpty())counts.put(key,counts.getOrDefault(key,0)+1);count++;
        }
        categories.addView(row("Все товары",name(location)+" · "+count+" поз.","Boxes",()->catalog("")));divider(categories);
        int i=0;LinearLayout strip=null;
        for(String c:counts.keySet()){
            if(i++%3==0){strip=line();add(categories,strip,10);}
            LinearLayout b=centerBox();pad(b,4,10);b.addView(categoryArt(c,74));
            b.getChildAt(0).setTransitionName("category-"+c);b.addView(centered(c,14,800,INK));b.addView(centered(counts.get(c)+" поз.",12,570,DIM));
            press(b,SURFACE,19,()->catalog("",c));flex(strip,b);
        }
        if(strip!=null)while(strip.getChildCount()<3)flex(strip,new Space(this));
        if(admin())fetch("stock/desk",null,res->{
            JSONObject data=res.optJSONObject("data");groupInfo=data.optJSONObject("folderInfo");
            if(groupInfo==null)return;
            for(int j=0;j<categories.getChildCount();j++)if(categories.getChildAt(j) instanceof LinearLayout){
                LinearLayout r=(LinearLayout)categories.getChildAt(j);
                for(int k=0;k<r.getChildCount();k++)if(r.getChildAt(k) instanceof LinearLayout){
                    LinearLayout tile=(LinearLayout)r.getChildAt(k);
                    if(tile.getChildCount()>=2&&tile.getChildAt(0) instanceof ImageView&&tile.getChildAt(1) instanceof TextView)
                        applyGroupArt((ImageView)tile.getChildAt(0),s(groupInfo.optJSONObject(((TextView)tile.getChildAt(1)).getText().toString()),"photo"));
                }
            }
        },true,e->{});
        if(admin())add(categories,row("Группы товаров","Создать или переименовать группу","Layers",()->desk("groups",0)),10);
        watch(query,()->{
            Runnable settle=flow.reflow(result);
            result.removeAllViews();String key=normal(value(query));categories.setVisibility(key.isEmpty()?0:8);
            if(key.isEmpty()){motion(categories,0,6,180);return;}
            for(JSONObject p:rows(array(db,"items")))if((!shop()||p.optInt("quantity")>0)&&normal(s(p,"name")+codes(p)+shelf(p)).contains(key))productRow(result,p,"");
            if(result.getChildCount()==0)result.addView(label("Товар не найден",15,DIM));
            settle.run();
        });
    }
    JSONObject groupInfo;
    void applyGroupArt(ImageView image,String encoded){
        if(!encoded.startsWith("data:image/")||!encoded.contains(",")||encoded.length()>1400000)return;
        try{
            byte[] bytes=Base64.getDecoder().decode(encoded.substring(encoded.indexOf(',')+1));
            BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);
            o.inJustDecodeBounds=false;o.inSampleSize=1;while(Math.max(o.outWidth,o.outHeight)/o.inSampleSize>384)o.inSampleSize*=2;
            Bitmap imageData=BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);if(imageData==null)return;
            image.clearColorFilter();pad(image,0,0);image.setImageBitmap(imageData);
        }catch(IllegalArgumentException ignored){}
    }
    ImageView categoryArt(String key,int size){
        if(admin()&&groupInfo!=null&&!s(groupInfo.optJSONObject(key),"photo").isEmpty()){
            ImageView image=symbol("Boxes",size,DIM);applyGroupArt(image,s(groupInfo.optJSONObject(key),"photo"));return image;
        }
        int idx=Arrays.asList("Подвеска","Тормоза","Двигатель","Электрика","Кузов","Колёса").indexOf(key);
        if(idx>=0)return art17("cat_art",idx,size);
        ImageView v=symbol(key.isEmpty()?"LayoutGrid":"Boxes",size,DIM);pad(v,size/5,size/5);return v;
    }
    ImageView partImage(JSONObject p,int size){return thumbnail(p,size);}
    ImageView thumbnail(JSONObject p,int dpSize){
        ImageView v=symbol("Image",dpSize,DIM);v.setContentDescription("Фото товара");pad(v,dpSize/3,dpSize/3);round(v,SURFACE,Math.min(20,dpSize/4));
        if(p!=null&&p.optBoolean("has_photo")){v.setTransitionName("product-photo-"+p.optInt("id"));image(p,v);}
        return v;
    }
    String article(JSONObject p){return s(p,"sku").isEmpty()?s(p,"barcode"):s(p,"sku");}
    void productRow(LinearLayout list,JSONObject p,String op){
        boolean grid=list.getOrientation()==LinearLayout.HORIZONTAL;
        LinearLayout r=grid?column():line();pad(r,grid?9:0,10);
        if(grid){r.addView(thumbnail(p,105),MATCH,dp(107));}
        else {r.addView(thumbnail(p,55));gap(r,5);}
        LinearLayout w=column();TextView name=type(s(p,"name"),15,800,INK);name.setTag("row-title");w.addView(name);
        if(!article(p).isEmpty())add(w,type(article(p),12,580,DIM),2);
        if(!shelf(p).isEmpty())add(w,type(shelf(p),12,630,BLUE),2);
        if(p.optInt("held")>0)add(w,type("Выдано вам · "+p.optInt("held"),12,610,DIM),2);
        if(grid)add(r,w,6);else flex(r,w);
        int n=p.optInt("quantity");LinearLayout amount=line();
        View dot=new View(this);round(dot,n==0?DIM:n<=3?0xfff09d2d:0xff03a581,4);amount.addView(dot,dp(6),dp(6));gap(amount,5);
        amount.addView(type(n+" шт.",15,800,INK));amount.addView(symbol("ChevronRight",15,DIM));
        if(grid)add(r,amount,5);else{gap(r,4);r.addView(amount);}
        press(r,grid?SURFACE:WHITE,16,()->open(p,op));r.setTag("part-"+p.optInt("id"));if(op.isEmpty())gesture(r,p);
        if(grid)flex(list,r);else{add(list,r,0);divider(list);}
    }
    void hero(JSONObject p){
        ImageView photo=thumbnail(p,144);FrameLayout cover=new FrameLayout(this);
        cover.addView(photo,MATCH,MATCH);add(body,cover,5);cover.getLayoutParams().height=dp(Math.min(248,(getResources().getConfiguration().screenWidthDp-36)*.7f));
        round(photo,SURFACE,26);
        if(p.optBoolean("has_photo")){
            ImageView zoom=symbol("ZoomIn",31,INK);pad(zoom,7,7);round(zoom,WHITE,16);
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(dp(31),dp(31),Gravity.LEFT|Gravity.BOTTOM);
            lp.setMargins(dp(12),0,0,dp(12));cover.addView(zoom,lp);
        }
        if(p.optBoolean("has_photo"))photo.setOnClickListener(v->{
            Dialog d=new Dialog(this,android.R.style.Theme_Material_NoActionBar_Fullscreen);
            ImageView full=new ImageView(this);full.setImageDrawable(photo.getDrawable());full.setScaleType(ImageView.ScaleType.FIT_CENTER);
            full.setOnClickListener(x->d.dismiss());d.setContentView(full);d.show();
        });
        TextView t=centered(s(p,"name"),26,800,INK);t.setTag("shared-title");add(body,t,16);
        add(body,centered(article(p)+(s(p,"category").isEmpty()?"":" · "+s(p,"category")),14,550,DIM),3);
        if(!s(p,"barcode").isEmpty()&&!s(p,"sku").isEmpty())add(body,centered(s(p,"barcode"),13,600,DIM),3);
        LinearLayout row=line(),where=column();where.addView(type("Свободно сейчас",13,570,DIM));where.addView(type(name(location),17,800,INK));flex(row,where);
        row.addView(type(p.optInt("quantity")+" шт.",33,800,BLUE));add(body,row,17);
    }
    void productHeading(JSONObject p){
        LinearLayout r=line();r.addView(thumbnail(p,88));gap(r,6);
        LinearLayout w=column();TextView t=type(s(p,"name"),21,800,INK);t.setTag("shared-title");w.addView(t);
        add(w,type(article(p)+(s(p,"category").isEmpty()?"":" · "+s(p,"category")),14,600,DIM),4);flex(r,w);add(body,r,11);
    }
    String when(JSONObject m,boolean full){
        String raw=s(m,"created_at");
        try{return Instant.parse(raw.replace(" ","T").replaceFirst("([+-]\\d{2})$","$1:00")).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern(full?"dd.MM.yyyy · HH:mm":"HH:mm"));}catch(Exception e){return raw;}
    }
    String serviceOrJob(JSONObject m){
        String service=s(m,"serviceNumber").isEmpty()?s(m,"service"):s(m,"serviceNumber");
        if(!service.isEmpty())return "Обслуживание №"+service;
        return s(m,"job").isEmpty()?"":"Ремонт №"+s(m,"job");
    }
    String archiveTitle(JSONObject m){
        String action=s(m,"action"),kind=s(m,"kind");
        if(action.equals("delete_part")&&kind.equals("doc_out"))return "Удаление товара";
        if(action.equals("restore_part")&&kind.equals("doc_in"))return "Восстановление товара";
        return "";
    }
    String route(JSONObject m){
        String k=s(m,"kind"),a=s(m,"location"),b=s(m,"other_location");
        if(!archiveTitle(m).isEmpty())return archiveTitle(m)+(a.isEmpty()?"":" · "+a);
        if("repair_use".equals(s(m,"action")))return "Установлено"+(serviceOrJob(m).isEmpty()?"":" · "+serviceOrJob(m));
        return b.isEmpty()?title(k)+" · "+a:k.endsWith("_in")?b+" → "+a:a+" → "+b;
    }
    String signed(JSONObject m){
        String k=s(m,"kind");
        if(m.optLong("amount")==0)return "0 шт.";
        boolean gain=archiveTitle(m).isEmpty()?k.matches("receive|return|create|.*_in"):"restore_part".equals(s(m,"action"));
        return (gain?"+":"−")+s(m,"amount")+" шт.";
    }
    void movementRow(LinearLayout list,JSONObject m){
        LinearLayout r=line();pad(r,0,12);JSONObject p=part(m.optInt("part"));
        r.addView(thumbnail(p,54));gap(r,5);LinearLayout w=column();
        TextView t=type(s(m,"name")+(m.optBoolean("archived")?" · архив":""),15,780,INK);t.setTag("row-title");w.addView(t);
        add(w,type(route(m),12,560,DIM),2);add(w,type(s(m,"employee")+" · "+when(m,false),12,550,DIM),2);flex(r,w);
        gap(r,4);TextView amount=type(signed(m),15,800,signed(m).startsWith("+")?GREEN:INK);r.addView(amount);
        r.setTag("flow:move:"+s(m,"id"));press(r,WHITE,13,()->movement(m));add(list,r,0);divider(list);
    }
    void movement(JSONObject m){
        String kind=s(m,"kind");int id=m.optInt("part");JSONObject p=part(id);
        boolean archived=m.optBoolean("archived",p==null);
        boolean installation="repair_use".equals(s(m,"action"));
        boolean archive=!archiveTitle(m).isEmpty();
        screen(archive?archiveTitle(m):installation?"Установлено на скутер":title(kind));
        LinearLayout v=centerBox();v.addView(thumbnail(p,135));add(body,v,14);
        TextView name=centered(s(m,"name"),25,800,INK);name.setTag("shared-title");add(body,name,12);
        if(!archived&&p!=null)press(name,WHITE,12,()->card(id));add(body,centered(article(m),14,600,DIM),3);
        add(body,centered(archive?signed(m):s(m,"amount")+" шт.",45,800,BLUE),12);
        add(body,centered("Остаток после операции · "+s(m,"balance")+" шт.",14,580,DIM),3);
        add(body,new Space(this),16);divider(body);
        link(archive||installation?s(m,"location"):route(m),"","Warehouse",null);link(s(m,"employee"),when(m,true)+(m.optBoolean("tested")?" · тест":""),"UserRound",null);
        if(!s(m,"receiver").isEmpty())link(s(m,"receiver"),"Получатель","UserRoundCheck",null);
        if(!serviceOrJob(m).isEmpty())link(serviceOrJob(m),"","Bike",null);
        if(!s(m,"memo").isEmpty()){
            if(archive)link(s(m,"memo"),"Причина","ClipboardList",null);
            else note(s(m,"memo"));
        }
        if(archived&&directorHome())link("Восстановить товар","Перейти к удалённым товарам","Undo2",this::deletions);
        pin(soft("История товара",()->journal(id)));
    }
    FrameLayout warehouseCluster(List<JSONObject> locations){
        FrameLayout art=new FrameLayout(this);
        art.setLayoutParams(new LinearLayout.LayoutParams(dp(74),dp(51)));
        art.setTag("warehouse-cluster");
        int count=Math.min(3,Math.max(2,locations.size()));
        for(int i=0;i<count;i++){
            int avatar=i<locations.size()?locations.get(i).optInt("avatar",3):3;
            int side=count==2?44:i==0?39:37;
            int x=count==2?(i==0?2:28):i==0?18:i==1?3:34;
            int y=count==2?(i==0?0:7):i==0?0:14;
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(dp(side),dp(side),Gravity.TOP|Gravity.START);
            lp.leftMargin=dp(x);lp.topMargin=dp(y);
            art.addView(art17("work_art",avatar>=3&&avatar<=5?avatar:3,side),lp);
        }
        return art;
    }
    void journalScopes(Rail bar,List<String> places,Spinner loc,Runnable reload){
        List<JSONObject> order=orderedLocations();
        int selected=loc.getSelectedItemPosition();
        boolean narrow=getResources().getConfiguration().screenWidthDp<380;
        for(int i=0;i<places.size();i++){
            int idx=i;LinearLayout tile=centerBox();pad(tile,3,4);
            tile.setTag("scope-"+(i==0?0:order.get(i-1).optInt("id")));
            tile.setSelected(i==selected);
            tile.setContentDescription(places.get(i));
            tile.addView(i==0?warehouseCluster(order):art17("work_art",order.get(i-1).optInt("avatar",3),51));
            TextView t=centered(places.get(i),13,760,i==selected?BLUE:INK);
            t.setMaxLines(narrow?2:1);t.setEllipsize(TextUtils.TruncateAt.END);
            t.setAutoSizeTextTypeUniformWithConfiguration(10,13,1,2);
            tile.addView(t,MATCH,dp(narrow?34:21));
            press(tile,Color.TRANSPARENT,17,()->{
                if(tile.isSelected())return;
                loc.setSelection(idx);
                bar.select(idx,true);
                motion(tile.getChildAt(0),0,4,150);bar.post(reload);
            });
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(Math.max(84,(getResources().getConfiguration().screenWidthDp-52)/3)),dp(narrow?96:88));
            if(i>0)lp.leftMargin=dp(8);bar.addView(tile,lp);
        }
        bar.select(selected,false);
    }

    void scannerChoice(String key,String title,String desc,boolean initial){
        LinearLayout r=row(title,desc,null,null);
        Switch sw=toggle("",prefs.getBoolean(key,initial));sw.setContentDescription(title);
        sw.setOnCheckedChangeListener((v,on)->{
            if(key.startsWith("format.")&&!on){
                boolean other=false;
                for(com.google.zxing.BarcodeFormat f:StockDetector.formats)
                    if(!key.equals("format."+f)&&prefs.getBoolean("format."+f,true))other=true;
                if(!other){sw.setChecked(true);toast("Оставьте хотя бы один формат");return;}
            }
            prefs.edit().putBoolean(key,on).apply();
        });
        r.addView(sw);r.setOnClickListener(v->sw.toggle());add(body,r,0);divider(body);
    }
    void scannerSettings(){
        screen("Сканер");heading("Считывание");
        scannerChoice("verify","Сверять по фото","Перед открытием товара",false);
        scannerChoice("zoom","Автоприближение","Если ML Kit видит мелкий код",true);
        scannerChoice("beep","Звук","",true);
        scannerChoice("haptic","Вибрация","С учётом настроек телефона",true);
        heading("Набор деталей");
        scannerChoice("askQty","Спрашивать количество","По умолчанию добавляется 1 шт.",false);
        note("Чтобы добавить ту же деталь ещё раз, уберите код из рамки и наведите камеру снова.");
        heading("Распознавание");
        scannerChoice("zxing","Использовать ZXing","Вместо встроенного ML Kit",false);
        link("Форматы штрихкодов","","ScanBarcode",()->{
            screen("Форматы штрихкодов");
            for(int i=0;i<StockDetector.formats.length;i++)
                scannerChoice("format."+StockDetector.formats[i],StockDetector.titles[i],"",true);
        });
    }
}
