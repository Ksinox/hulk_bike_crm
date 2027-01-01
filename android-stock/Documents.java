package ru.hulkbike.warehouse;
import java.time.*;
import java.util.*;
import org.json.*;
import static ru.hulkbike.warehouse.NativeUI.*;

// Work only on a private copy. The server independently verifies deltas and revision.
final class Documents {
    static final String[] KEYS={"inc","sale","move","count","loss","kit","order","quote","back","vendor"};
    static final String[] NAMES={"Приход","Продажа","Перемещение","Инвентаризация","Списание","Сборка комплекта","Заказ поставщику","Заказ покупателя","Возврат покупателя","Возврат поставщику"};
    static String label(String k){int i=Arrays.asList(KEYS).indexOf(k);return i<0?k:NAMES[i];}
    static boolean has(String k,String...types){return Arrays.asList(types).contains(k);}
    static boolean commercial(String k){return has(k,"inc","sale","order","quote","back","vendor");}
    static boolean order(String k){return has(k,"order","quote");}
    static boolean vendor(String k){return has(k,"order","inc","vendor");}
    static String today(){return LocalDate.now().toString();}
    static String clock(){return LocalTime.now().toString().substring(0,5);}
    static void require(boolean valid,String message){if(!valid)throw new IllegalArgumentException(message);}
    static double number(String text){
        try{double v=Double.parseDouble(text.trim().replace(',','.'));if(v>=0&&Double.isFinite(v)&&v<=1e12)return v;}
        catch(Exception ignored){}
        throw new IllegalArgumentException("Проверьте сумму или количество");
    }
    static long cents(double v){require(Double.isFinite(v)&&Math.abs(v)<9e13,"Сумма вне диапазона");return Math.round((v+Math.ulp(1.0))*100);}
    static double total(JSONObject doc){
        double sum=0;for(JSONObject l:rows(array(doc,"lines")))sum+=l.optInt("q")*l.optDouble("price",0);
        return cents(cents(sum)/100.0*(1-doc.optDouble("discount",0)/100))/100.0;
    }
    static void date(String v){
        try{LocalDate.parse(v);}catch(Exception e){throw new IllegalArgumentException("Дата должна быть в формате ГГГГ-ММ-ДД");}
    }
    static void unlocked(JSONObject data,String v){
        date(v);String closed=s(data.optJSONObject("settings"),"closed");
        require(closed.isEmpty()||v.compareTo(closed)>0,"Период закрыт директором");
    }
    static void put(JSONArray a,int i,Object x){try{a.put(i,x);}catch(JSONException e){throw new IllegalArgumentException(e);}}
    static void prepend(JSONObject data,String key,JSONObject x){
        JSONArray a=new JSONArray().put(x);for(JSONObject r:rows(array(data,key)))a.put(r);set(data,key,a);
    }
    static void remove(JSONObject data,String key,String attr,Object id){
        JSONArray a=array(data,key);for(int i=a.length()-1;i>=0;i--)if(s(a.optJSONObject(i),attr).equals(String.valueOf(id)))a.remove(i);
    }
    static JSONObject product(JSONObject data,int i){return array(data,"items").optJSONObject(i);}
    static int stock(JSONObject p,int wh){return array(p,"stock").optInt(wh);}
    static long cost(JSONObject data,int i,int w){
        JSONObject p=product(data,i),val=data.optJSONObject("valuation");
        long regular=cents(stock(p,w)*p.optDouble("buy",0));
        return val==null?regular:val.optLong(w+":"+i,regular);
    }
    static int delta(String k,JSONObject l){
        int n=l.optInt("q");
        return order(k)?0:k.equals("count")?n-l.optInt("before"):has(k,"inc","back")||k.equals("kit")&&l.optBoolean("output")?n:-n;
    }
    static int remaining(JSONObject data,JSONObject src,int p){
        int n=0;if(src==null||!s(src,"cancel").isEmpty())return 0;
        for(JSONObject line:rows(array(src,"lines")))if(line.optInt("p")==p)n+=line.optInt("q");
        for(JSONObject d:rows(array(data,"docs")))if(s(d,"cancel").isEmpty()&&has(s(d,"k"),"back","vendor"))
            for(JSONObject l:rows(array(d,"lines")))if(l.optInt("p")==p&&l.optInt("sourceDoc",d.optInt("origin"))==src.optInt("id"))n-=l.optInt("q");
        return n;
    }
    static void change(JSONObject data,JSONObject d,boolean cancel){
        String k=s(d,"k");int wh=d.optInt("wh"),to=d.optInt("to",-1);
        unlocked(data,s(d,"date"));
        require(!k.equals("move")||to>=0&&to!=wh,"Выберите другой склад");
        List<JSONObject> lines=rows(array(d,"lines"));
        require(!lines.isEmpty(),"Добавьте товар");
        require(!k.equals("kit")||lines.size()>1&&lines.get(0).optBoolean("output"),"Добавьте комплект и его компоненты");
        JSONObject val=data.optJSONObject("valuation");if(val==null){val=obj();set(data,"valuation",val);}
        Set<Integer> seen=new HashSet<>();long basis=0;JSONArray log=new JSONArray();
        for(int j=lines.size()-1;j>=0;j--){
            JSONObject l=lines.get(j);int i=l.optInt("p"),q=l.optInt("q");
            JSONObject p=product(data,i);
            require(p!=null&&!p.optBoolean("hidden"),"Позиция в архиве");
            require(seen.add(i),"Повтор позиции в документе");
            require(q>0||q==0&&k.equals("count"),"Введите целое положительное количество");
            if(order(k))continue;
            int n=delta(k,l),have=stock(p,wh);
            if(!cancel&&k.equals("count"))require(l.optInt("before")==have,"Остаток изменился. Проверьте пересчёт");
            if(cancel){
                for(JSONObject newer:rows(array(data,"docs"))){
                    if(newer.optInt("id")<=d.optInt("id")||!s(newer,"cancel").isEmpty()||order(s(newer,"k")))continue;
                    int w=newer.optInt("wh"),dst="move".equals(s(newer,"k"))?newer.optInt("to"):-1;
                    if((w==wh||dst==wh||k.equals("move")&&(w==to||dst==to))&&by(array(newer,"lines"),"p",i)!=null&&
                        (d.has("costLog")||newer.has("costLog")))throw new IllegalArgumentException("Сначала отмените связанный документ №"+newer.optInt("id"));
                }
            }else{
                long amount=have>0&&Math.abs(n)<=have?Math.round(cost(data,i,wh)*(double)Math.abs(n)/have):cents(Math.abs(n)*p.optDouble("buy",0));
                if(k.equals("inc"))amount=cents(q*l.optDouble("price")*(1-d.optDouble("discount",0)/100));
                if(has(k,"vendor","back")){
                    int source=l.optInt("sourceDoc",d.optInt("origin"));JSONObject src=by(array(data,"docs"),"id",source);
                    int left=remaining(data,src,i);require(left>=q,"Превышено количество в исходном документе");
                    if(k.equals("back")){
                        JSONObject line=by(array(src,"lines"),"p",i);long rem=line.optLong("basis",cents(line.optInt("q")*line.optDouble("buy",0)));
                        for(JSONObject r:rows(array(data,"docs")))if("back".equals(s(r,"k"))&&s(r,"cancel").isEmpty()){
                            for(JSONObject ln:rows(array(r,"lines")))if(ln.optInt("p")==i&&ln.optInt("sourceDoc",r.optInt("origin"))==source)
                                rem-=ln.optLong("basis",cents(ln.optInt("q")*ln.optDouble("buy",0)));
                        }
                        amount=Math.round(rem*(double)q/left);
                    }
                }
                if(l.optBoolean("output"))amount=basis;else basis+=amount;
                set(l,"basis",amount);if(q>0)set(l,"buy",amount/(100.0*q));
                boolean tracked=val.has(wh+":"+i);
                if(n!=0&&(tracked||has(k,"inc","back")||l.optBoolean("output")))valuation(data,val,log,i,wh,Long.signum(n)*amount);
                if(k.equals("move")&&(tracked||val.has(to+":"+i)))valuation(data,val,log,i,to,amount);
            }
            int diff=cancel?-n:n;
            adjust(p,wh,diff);if(k.equals("move"))adjust(p,to,-diff);
        }
        if(cancel){
            for(JSONObject l:rows(array(d,"costLog"))){
                String key=l.optInt("w")+":"+l.optInt("p");
                if(l.isNull("before"))val.remove(key);else set(val,key,l.optLong("before"));
            }
        }else if(log.length()>0)set(d,"costLog",log);
    }
    static void valuation(JSONObject data,JSONObject val,JSONArray log,int i,int wh,long delta){
        String key=wh+":"+i;long after=cost(data,i,wh)+delta;
        require(after>=0&&after<=9007199254740991L,"Проверьте себестоимость");
        log.put(obj("p",i,"w",wh,"before",val.has(key)?val.opt(key):JSONObject.NULL,"after",after));set(val,key,after);
    }
    static void adjust(JSONObject p,int w,int q){
        long n=(long)stock(p,w)+q;require(n>=0&&n<=1000000000L,"Проверьте остаток · "+s(p,"name"));
        put(array(p,"stock"),w,n);
    }
}
