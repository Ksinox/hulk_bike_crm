package ru.hulkbike.warehouse;

import android.net.Uri;
import android.text.InputFilter;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;
import static ru.hulkbike.warehouse.NativeUI.*;

final class ClientPicker {
    private final Terminal app;
    private final JSONObject selected;
    private final Consumer<JSONObject> choose;
    private EditText search;
    private LinearLayout results;
    private List<JSONObject> clients=Collections.emptyList();
    private int page,version;
    private boolean more,closed,waiting,submit;
    private final Runnable request=this::search;

    ClientPicker(Terminal app,JSONObject selected,Consumer<JSONObject> choose){
        this.app=app;this.selected=selected;this.choose=choose;
    }

    static LinearLayout person(Terminal a,JSONObject client,boolean selected,Runnable click){
        String name=s(client,"name").trim(),phone=s(client,"phone");
        LinearLayout row=a.row(name,phone,null,click);
        StringBuilder initials=new StringBuilder();
        for(String word:name.split("\\s+")){
            if(word.isEmpty())continue;
            initials.appendCodePoint(word.codePointAt(0));
            if(initials.codePointCount(0,initials.length())==2)break;
        }
        TextView avatar=a.type(initials.toString().toUpperCase(Locale.ROOT),14,780,BLUE);
        avatar.setGravity(Gravity.CENTER);a.round(avatar,PALE,20);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(a.dp(40),a.dp(40));lp.rightMargin=a.dp(12);
        row.addView(avatar,0,lp);row.setSelected(selected);
        if(selected){
            row.removeViewAt(row.getChildCount()-1);
            row.addView(a.symbol("Check",20,BLUE));
        }
        return row;
    }

    static void aboveList(Terminal a,View child){
        LinearLayout root=(LinearLayout)a.current;
        root.addView(child,root.indexOfChild(a.scroll),new LinearLayout.LayoutParams(MATCH,WRAP));
    }

    void open(){
        app.screen("Выберите клиента");page=app.page;
        LinearLayout box=app.column();app.pad(box,18,6);
        search=app.searchField("Имя или телефон");search.setTag("client-search");
        search.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
        search.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        search.setOnEditorActionListener((v,id,event)->{
            if(event!=null&&event.getAction()!=KeyEvent.ACTION_DOWN)return true;
            if(waiting)submit=true;
            else if(clients.size()==1&&!more)pick(clients.get(0));
            else app.hideKeys();
            return true;
        });
        box.addView(search,MATCH,WRAP);aboveList(app,box);
        results=app.column();app.add(results);
        app.watch(search,()->{
            version++;waiting=true;submit=false;clients=Collections.emptyList();results.removeAllViews();
            search.removeCallbacks(request);search.postDelayed(request,180);
        });
        search();
    }
    private void pick(JSONObject client){
        if(page!=app.page||closed)return;
        closed=true;app.back();
        if(selected==null||client.optLong("id")!=selected.optLong("id"))choose.accept(client);
    }
    private void search(){
        if(page!=app.page)return;
        int ticket=++version;waiting=true;
        String q=app.value(search);
        results.removeAllViews();app.add(results,app.label("Ищем клиентов…",14,DIM),5);
        app.fetch("service-orders/clients?q="+Uri.encode(q),null,data->{
            if(ticket!=version)return;
            waiting=false;clients=rows(array(data,"clients"));more=data.optBoolean("hasMore");
            if(submit&&!more&&clients.size()==1){pick(clients.get(0));return;}
            submit=false;
            results.removeAllViews();app.scroll.scrollTo(0,0);
            if(clients.isEmpty()){
                app.add(results,app.label(q.isEmpty()?"В CRM пока нет клиентов.":"Клиент не найден. Проверьте имя или телефон.",15,DIM),8);
            }else render(0);
        },true,err->{
            if(ticket!=version)return;
            waiting=false;submit=false;results.removeAllViews();app.add(results,app.label(err.getMessage(),15,RED),6);
            app.add(results,app.soft("Повторить поиск",this::search),10);
        });
    }
    private void render(int start){
        int end=Math.min(start+40,clients.size());
        for(int i=start;i<end;i++){
            JSONObject client=clients.get(i);
            boolean current=selected!=null&&selected.optLong("id")==client.optLong("id");
            if(i>0)app.divider(results);
            app.add(results,person(app,client,current,()->pick(client)),0);
        }
        if(end<clients.size()){
            Button next=app.soft("Показать ещё",()->{results.removeViewAt(results.getChildCount()-1);render(end);});
            app.add(results,next,8);
        }else if(more)app.add(results,app.label("Уточните имя или номер телефона, чтобы найти остальных клиентов.",14,DIM),8);
    }
}
