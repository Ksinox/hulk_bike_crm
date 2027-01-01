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
import android.graphics.pdf.PdfDocument;
import android.print.*;
import com.google.zxing.oned.Code128Writer;
import com.google.zxing.common.BitMatrix;
import static ru.hulkbike.warehouse.Documents.*;

public final class Warehouse extends Reports {
    byte[] outputBytes;
    void write(String type,String name,byte[] buffer){
        outputBytes=buffer;
        startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type).putExtra(Intent.EXTRA_TITLE,name),301);
    }
    protected void onActivityResult(int request,int result,Intent intent){
        super.onActivityResult(request,result,intent);
        if(request!=301||result!=RESULT_OK||intent==null||intent.getData()==null||!admin()||outputBytes==null)return;
        byte[] data=outputBytes;outputBytes=null;
        new Thread(()->{
            try(OutputStream out=getContentResolver().openOutputStream(intent.getData(),"wt")){
                out.write(data);runOnUiThread(()->toast("Файл сохранён"));
            }catch(Exception e){runOnUiThread(()->error("Не удалось записать файл"));}
        }).start();
    }
    Bitmap barcode(String data){
        try{
            BitMatrix m=new Code128Writer().encode(data,com.google.zxing.BarcodeFormat.CODE_128,900,175);
            Bitmap bmp=Bitmap.createBitmap(m.getWidth(),m.getHeight(),Bitmap.Config.ARGB_8888);
            for(int x=0;x<m.getWidth();x++)for(int y=0;y<m.getHeight();y++)bmp.setPixel(x,y,m.get(x,y)?Color.BLACK:Color.WHITE);
            return bmp;
        }catch(Exception e){return null;}
    }
    void sticker(JSONObject p){
        screen("Этикетка");String code=s(p,"code").isEmpty()?s(p,"sku"):s(p,"code");
        Bitmap image=barcode(code);
        if(image==null){note("Для Code 128 нужен код из цифр и латинских символов");return;}
        heading(s(p,"name"));ImageView v=new ImageView(this);v.setImageBitmap(image);v.setAdjustViewBounds(true);add(v);
        note(code);CheckBox price=check("Показывать цену",true);
        Runnable run=()->{
            List<String> lines=new ArrayList<>(Arrays.asList(s(p,"name"),code));
            if(price.isChecked())lines.add(money(p.optDouble("sell",0)));
            pdf("Этикетка",lines,image);
        };primary("Предпросмотр",run);
    }
    void output(JSONObject d){
        List<String> lines=new ArrayList<>();
        lines.add(s(pref(),"company"));lines.add(s(pref(),"address")+" "+s(pref(),"tel"));lines.add(numberTitle(d));lines.add(subtitle(d));
        if(!s(d,"cancel").isEmpty())lines.add("ОТМЕНЁН · "+s(d,"cancel"));
        if("move".equals(s(d,"k")))lines.add("Куда · "+place(d.optInt("to")));
        int index=1;
        for(JSONObject l:rows(array(d,"lines"))){
            JSONObject p=item(l.optInt("p"));
            lines.add(index+++". "+s(p,"name")+" · "+s(p,"sku"));
            lines.add((l.optBoolean("output")?"Выпуск · ":"")+l.optInt("q")+" "+s(p,"unit")+(commercial(s(d,"k"))?" × "+money(l.optDouble("price",0)):""));
        }
        if(commercial(s(d,"k"))){lines.add("Скидка "+s(d,"discount")+"%");lines.add("Итого "+money(d.optDouble("total",0))+" · оплачено "+money(d.optDouble("paid",0)));}
        lines.add(s(d,"note"));lines.add("Подпись _____________________");pdf(numberTitle(d),lines,null);
    }
    void pdf(String name,List<String> lines,Bitmap code){
        screen("Предпросмотр");ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        PdfDocument doc=new PdfDocument();try{
            boolean label=code!=null;
            int w=label?283:595,h=label?160:842,m=label?10:32,y=m,pageNo=0;
            Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);pen.setColor(INK);pen.setTextSize(label?10:13);
            PdfDocument.Page page=doc.startPage(new PdfDocument.PageInfo.Builder(w,h,++pageNo).create());
            int i=0;
            for(String text:lines){
                if(i==1&&label){page.getCanvas().drawBitmap(code,null,new Rect(m,y+4,w-m,y+60),pen);y+=62;ImageView v=new ImageView(this);v.setImageBitmap(code);v.setAdjustViewBounds(true);add(v);}
                if(i==0)heading(text);else note(text);
                i++;
                while(!text.isEmpty()){
                    int count=Math.max(1,pen.breakText(text,true,w-2*m,null));y+=label?13:19;
                    if(y>h-m){
                        doc.finishPage(page);page=doc.startPage(new PdfDocument.PageInfo.Builder(w,h,++pageNo).create());y=m+18;
                    }
                    page.getCanvas().drawText(text.substring(0,count),m,y,pen);text=text.substring(count);
                }
            }
            doc.finishPage(page);doc.writeTo(bytes);
        }catch(IOException e){error("Не удалось создать PDF");return;}finally{doc.close();}
        primary("Сохранить PDF",()->write("application/pdf",name+".pdf",bytes.toByteArray()));
        action("Печать",()->getSystemService(PrintManager.class).print(name,new PrintDocumentAdapter(){
            public void onLayout(PrintAttributes old,PrintAttributes now,CancellationSignal signal,LayoutResultCallback cb,Bundle extra){
                if(signal.isCanceled()){cb.onLayoutCancelled();return;}
                cb.onLayoutFinished(new PrintDocumentInfo.Builder(name+".pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(),true);
            }
            public void onWrite(PageRange[] pages,ParcelFileDescriptor file,CancellationSignal signal,WriteResultCallback cb){
                if(signal.isCanceled()){cb.onWriteCancelled();return;}
                try(OutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(file)){bytes.writeTo(out);cb.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});}
                catch(IOException e){cb.onWriteFailed("Ошибка печати");}
            }
        },null));
    }
}
