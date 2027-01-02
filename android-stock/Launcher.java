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
        LinearLayout l=line();pad(l,21,13);l.setMinimumHeight(dp(116));press(l,0xff2054f4,26,()->choose("scan"));
        l.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x33ffffff),
            new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff1846db,0xff2158ff}){{setCornerRadius(dp(26));}},null));
        LinearLayout w=column();TextView t=type("Сканировать",25,800,Color.WHITE);
        t.setAutoSizeTextTypeUniformWithConfiguration(15,25,1,2);t.setMaxLines(1);w.addView(t,MATCH,dp(36));
        w.addView(type("Найти по штрихкоду",14,650,Color.WHITE));flex(l,w);
        ImageView code=symbol(dark?"heroNight":"hero",94,0);
        l.addView(code,dp(getResources().getConfiguration().screenWidthDp<355?74:94),dp(63));return l;
    }
    List<String> shortcuts(){
        List<String> keys=new ArrayList<>(Arrays.asList(canIssue()?"new:sale":"return",admin()?"create":staff()?"incoming":shop()?"ongoing":"basket","catalog"));
        String saved=prefs.getString("quick."+owner()+"."+shop(),"");
        if(!saved.isEmpty()){List<String> order=new ArrayList<>(Arrays.asList(saved.split(",")));if(order.size()==3&&order.containsAll(keys))return order;}
        return keys;
    }
    LinearLayout quick(List<String> keys,boolean edit){
        LinearLayout strip=line();
        for(String k:keys){
            int index=Arrays.asList("new:sale","create","catalog","basket","return","incoming","ongoing").indexOf(k);
            String title=new String[]{staff()?"Выдать":"Взять","Добавить товар","Товары","Набор","Мастерская","Заявки","Ремонты"}[index];
            LinearLayout b=centerBox();b.setMinimumHeight(dp(94));String art=new String[]{"issue","new","catalog","basket","work","journal","work"}[index];b.addView(symbol("quick-"+art+(dark?"Night":""),31,0));b.setTag(k);
            TextView t=centered(title,14,780,INK);t.setMaxLines(1);t.setAutoSizeTextTypeUniformWithConfiguration(10,14,1,2);
            add(b,t,11);t.getLayoutParams().height=dp(21);
            press(b,SURFACE,20,()->{if(!edit){if(k.equals("create"))catalog("receive");else choose(k);}
                else{int i=keys.indexOf(k);Collections.swap(keys,i,(i+1)%3);arrange(strip,keys);}});
            if(edit){
                b.setOnLongClickListener(v->v.startDragAndDrop(ClipData.newPlainText("action",k),new View.DragShadowBuilder(b),k,0));
                b.setOnDragListener((v,e)->{if(!(e.getLocalState() instanceof String)||!keys.contains(e.getLocalState()))return false;
                    if(e.getAction()==DragEvent.ACTION_DROP){Collections.swap(keys,keys.indexOf(k),keys.indexOf(e.getLocalState()));arrange(strip,keys);}return true;});
            }
            flex(strip,b);
        }return strip;
    }
    void arrange(LinearLayout strip,List<String> keys){
        android.transition.TransitionManager.beginDelayedTransition(strip,new android.transition.ChangeBounds().setDuration(210));
        Map<String,View> old=new HashMap<>();
        for(int i=0;i<3;i++){View v=strip.getChildAt(i);old.put((String)v.getTag(),v);}
        strip.removeAllViews();for(String k:keys)flex(strip,old.get(k));
    }
    void configureBlocks(){
        screen("Настройка главной");heading(name(location));add(scanTile());List<String> keys=shortcuts();add(body,quick(keys,true),12);
        note("Зажмите кнопку и перетащите её на нужное место. Нажатие меняет её с соседней.");
        heading("Блоки под кнопками");android.widget.Switch[] controls=new android.widget.Switch[3];
        for(int i=0;i<3;i++){
            LinearLayout r=row(new String[]{"Последние операции","Заявки на ремонт","Текущие ремонты"}[i],"",new String[]{"History","ClipboardList","Wrench"}[i],null);
            Switch sw=controls[i]=toggle("",enabledBlock(i));r.addView(sw);
            sw.setContentDescription(new String[]{"Последние операции","Заявки на ремонт","Текущие ремонты"}[i]);
            r.setOnClickListener(v->sw.toggle());add(body,r,0);divider(body);
        }
        pin(button("Сохранить",BLUE,()->{
            SharedPreferences.Editor edit=prefs.edit().putString("quick."+owner()+"."+shop(),String.join(",",keys));
            for(int i=0;i<3;i++)edit.putBoolean(blockKey(i),controls[i].isChecked());
            edit.apply();home();
        }));
    }
    void home(){
        clearStack();requested=0;screen("");
        LinearLayout top=line(),who=column(),brand=line(),where=line();
        brand.addView(symbol(dark?"logoNight":"logo",21,0));gap(brand,5);
        brand.addView(type("Халк Байк  ·  "+role(),13,650,DIM));who.addView(brand);
        TextView name=type(name(location),27,800,INK);name.setMaxLines(2);name.setEllipsize(TextUtils.TruncateAt.END);
        where.addView(name,new LinearLayout.LayoutParams(WRAP,WRAP,1));gap(where,5);where.addView(symbol("ChevronDown",21,INK));
        add(who,where,3);where.getLayoutParams().width=WRAP;press(who,WHITE,14,this::chooseLocation);
        flex(top,who);top.addView(roundButton("UserRound","Профиль",PALE,this::profile));
        top.getChildAt(1).setTransitionName("profile");add(body,top,12);add(body,scanTile(),18);add(body,quick(shortcuts(),false),14);
        LinearLayout[] parts=new LinearLayout[3];
        for(int i=0;i<3;i++)if(enabledBlock(i)){
            LinearLayout head=line();titleLine(new String[]{"Последние операции","Заявки на ремонт","Текущие ремонты"}[i],head);
            int n=i;LinearLayout more=line();more.addView(symbol("ChevronRight",20,BLUE));more.addView(type("Все",14,730,BLUE));more.setMinimumHeight(dp(44));
            press(more,WHITE,14,()->{if(n==0)navigate(2);else taskList(n==2);});head.addView(more);add(body,head,15);
            parts[i]=column();add(body,parts[i],0);
        }
        if(parts[0]!=null){
            for(JSONObject m:rows(array(db,"history"))){movementRow(parts[0],m);if(parts[0].getChildCount()>=6)break;}
            if(parts[0].getChildCount()==0)note("Пока нет операций");
        }
        refresh=this::home;
        if(parts[1]!=null||parts[2]!=null)watchTasks(res->{
            for(int i=1;i<=2;i++)if(parts[i]!=null){
                parts[i].removeAllViews();
                for(JSONObject t:rows(array(res,"tasks")))if((i==1)==t.isNull("employee")&&parts[i].getChildCount()<5)
                    taskRow(parts[i],t);
                if(parts[i].getChildCount()==0)add(parts[i],label("Нет заданий",14,DIM),2);
            }
        });
    }
    LinearLayout hubTile(boolean supplier){
        LinearLayout b=column();pad(b,getResources().getConfiguration().screenWidthDp<355?10:14,12);FrameLayout art=new FrameLayout(this);
        if(supplier)art.addView(symbol("hub0",116,0),MATCH,MATCH);
        else for(int i=1;i>=0;i--){
            ImageView p=art17("cat_art",i,100);
            int w=dp(getResources().getConfiguration().screenWidthDp<365?78:96);
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(w,w,Gravity.CENTER);lp.leftMargin=dp(i==1?-28:28);art.addView(p,lp);
        }
        b.addView(art,MATCH,dp(110));TextView h=type(supplier?"Поставщики":"Товары",19,800,INK);
        h.setMaxLines(1);h.setAutoSizeTextTypeUniformWithConfiguration(13,19,1,2);b.addView(h,MATCH,dp(27));
        add(b,type(supplier?"Контакты":"Поиск и остатки",13,560,DIM),3);
        press(b,SURFACE,22,()->{if(supplier)suppliers(null);else catalogue();});return b;
    }
    void categories(){
        screen("Категории");LinearLayout two=line();flex(two,hubTile(false));if(admin())flex(two,hubTile(true));add(body,two,7);
        LinearLayout shop=line();pad(shop,19,9);LinearLayout word=column();
        word.addView(type("Мастерская",20,800,INK));add(word,type("Остатки и текущие\nремонты",14,550,DIM),5);flex(shop,word);
        ImageView icon=symbol("hub1",110,0);icon.setTag("shop-art");icon.setTransitionName("shop-art");shop.addView(icon);press(shop,PALE,23,this::shopHub);add(body,shop,12);
        if(!staff()&&!shop())link("Набор деталей","","ShoppingBasket",this::basket);
    }
    void preferences(){
        screen("Настройки");identity(()->profile());
        heading("Приложение");
        link("Внешний вид",dark?"Тёмная тема":"Светлая тема","Palette",this::appearance);
        link("Настройка главной","Кнопки и блоки","LayoutGrid",this::configureBlocks);
        link("Проверить обновления","","Download",()->Update.check(this));
        heading("Склад");link("Склады",admin()?"Названия и изображения":name(location),"Warehouse",()->locations(0));
        if(admin())link("Кто подтверждает расход","","ShieldCheck",this::policy);
    }
    void identity(Runnable click){
        LinearLayout r=row(s(me,"name"),role()+(click!=null?" · Профиль":""),null,click);
        ImageView badge=symbol("ShieldCheck",64,BLUE);badge.setTransitionName("profile");pad(badge,16,16);round(badge,PALE,21);
        r.addView(badge,0);r.addView(new Space(this),1,new LinearLayout.LayoutParams(dp(12),1));
        ((TextView)r.findViewWithTag("row-title")).setTextSize(25);add(body,r,0);divider(body);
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
            note(adminView?"Просмотр администратора. Изменения отключены.":"Тестовый механик работает в Preview. В журнале сохраняется автор операции.");
        }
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
                        r.centerX()-p[0],r.centerY()-p[1],0,(float)Math.hypot(shell.getWidth(),shell.getHeight()));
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
            int n=0;for(JSONObject p:rows(array(db,"items"))){productRow(rows,p,"");if(++n==2)break;}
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
    String route(JSONObject m){
        String k=s(m,"kind"),a=s(m,"location"),b=s(m,"other_location");
        if("repair_use".equals(s(m,"action")))return "Установлено · Ремонт № "+s(m,"job");
        return b.isEmpty()?title(k)+" · "+a:k.endsWith("_in")?b+" → "+a:a+" → "+b;
    }
    String signed(JSONObject m){
        String k=s(m,"kind");
        boolean gain=k.matches("receive|return|create|.*_in");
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
        screen("repair_use".equals(s(m,"action"))?"Установлено на скутер":title(kind));
        LinearLayout v=centerBox();v.addView(thumbnail(p,135));add(body,v,14);
        TextView name=centered(s(m,"name"),25,800,INK);name.setTag("shared-title");add(body,name,12);
        if(p!=null)press(name,WHITE,12,()->card(id));add(body,centered(article(m),14,600,DIM),3);
        add(body,centered(s(m,"amount")+" шт.",45,800,BLUE),12);
        add(body,centered("Остаток после операции · "+s(m,"balance")+" шт.",14,580,DIM),3);
        add(body,new Space(this),16);divider(body);
        link(route(m),"","Warehouse",null);link(s(m,"employee"),when(m,true)+(m.optBoolean("tested")?" · тест":""),"UserRound",null);
        if(!s(m,"receiver").isEmpty())link(s(m,"receiver"),"Получатель","UserRoundCheck",null);
        if(!s(m,"job").isEmpty())link("Ремонт №"+s(m,"job"),"","Bike",null);
        if(!s(m,"memo").isEmpty())note(s(m,"memo"));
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

}
