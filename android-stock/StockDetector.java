package ru.hulkbike.warehouse;

import android.graphics.Rect;
import android.hardware.Camera;
import android.content.SharedPreferences;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.barcode.*;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.Result;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** One instance per camera session. Invoked on the scanner worker only. */
@SuppressWarnings("deprecation")
final class StockDetector implements AutoCloseable {
    private BarcodeScanner scanner;
    private final Reader backup;
    int modelHits;
    static final BarcodeFormat[] formats={BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,
        BarcodeFormat.CODE_128,BarcodeFormat.CODE_39,BarcodeFormat.CODE_93,BarcodeFormat.UPC_E,
        BarcodeFormat.ITF,BarcodeFormat.CODABAR,BarcodeFormat.QR_CODE,BarcodeFormat.DATA_MATRIX,
        BarcodeFormat.PDF_417,BarcodeFormat.AZTEC};
    static final int[] flags={Barcode.FORMAT_EAN_13,Barcode.FORMAT_EAN_8,Barcode.FORMAT_CODE_128,
        Barcode.FORMAT_CODE_39,Barcode.FORMAT_CODE_93,Barcode.FORMAT_UPC_E,Barcode.FORMAT_ITF,
        Barcode.FORMAT_CODABAR,Barcode.FORMAT_QR_CODE,Barcode.FORMAT_DATA_MATRIX,
        Barcode.FORMAT_PDF417,Barcode.FORMAT_AZTEC};
    static final String[] titles={"EAN-13 / UPC-A","EAN-8","Code 128","Code 39","Code 93","UPC-E","ITF","Codabar","QR-код","Data Matrix","PDF417","Aztec"};

    StockDetector(SharedPreferences prefs, float maxZoom, ZoomSuggestionOptions.ZoomCallback zoom) {
        EnumSet<BarcodeFormat> enabled=EnumSet.noneOf(BarcodeFormat.class);
        int mask=0;
        for(int i=0;i<flags.length;i++)if(prefs.getBoolean("format."+formats[i],true)){
            mask|=flags[i]; enabled.add(formats[i]);
        }
        if(mask==0){mask=flags[0];enabled.add(formats[0]);}
        if((mask&Barcode.FORMAT_EAN_13)!=0)mask|=Barcode.FORMAT_UPC_A;
        backup=new Reader(enabled);
        if(prefs.getBoolean("zxing",false))return;
        try{
            BarcodeScannerOptions.Builder config=new BarcodeScannerOptions.Builder().setBarcodeFormats(mask);
            if(maxZoom>1&&prefs.getBoolean("zoom",true)){
                config.setZoomSuggestionOptions(new ZoomSuggestionOptions.Builder(zoom)
                    .setMaxSupportedZoomRatio(maxZoom).build());
            }
            scanner=BarcodeScanning.getClient(config.build());
        }catch(RuntimeException|LinkageError unavailable){close();}
    }
    boolean usingModel(){return scanner!=null;}
    // Preview has a center crop. Map the actual viewfinder into upright camera pixels.
    static Rect region(int w,int h,int rotation,int vw,int vh,int centerY){
        int width=rotation%180==0?w:h,height=rotation%180==0?h:w;
        float scale=Math.max((float)vw/width,(float)vh/height);
        int half=Math.round((vw/2f-vw/19)/scale),cy=Math.round(height/2f+(centerY-vh/2f)/scale);
        int radius=Math.round(vw/5f/scale);
        return new Rect(Math.max(0,width/2-half),Math.max(0,cy-radius),
            Math.min(width,width/2+half),Math.min(height,cy+radius));
    }
    Result read(byte[] bytes,int width,int height,int rotation,Rect box,long now,boolean manual){
        if(scanner!=null){
            try{
                InputImage frame=InputImage.fromByteArray(bytes,width,height,rotation,InputImage.IMAGE_FORMAT_NV21);
                Result result=null;
                double best=Double.MAX_VALUE;
                for(Barcode b:Tasks.await(scanner.process(frame),3,TimeUnit.SECONDS)){
                    Rect rect=b.getBoundingBox();
                    String value=b.getRawValue();
                    int format=b.getFormat();
                    if(format==Barcode.FORMAT_UPC_A&&value!=null&&value.length()==12){
                        value="0"+value;format=Barcode.FORMAT_EAN_13;
                    }
                    if(rect==null||!box.contains(rect.centerX(),rect.centerY())||!Reader.valid(value))continue;
                    double d=Math.hypot(rect.centerX()-box.centerX(),rect.centerY()-box.centerY());
                    if(d>=best)continue;
                    for(int i=0;i<flags.length;i++)if(format==flags[i]){
                        result=new Result(value,null,null,formats[i]);best=d;break;
                    }
                }
                if(result!=null){modelHits++;return result;}
                // A faint label can still decode on the centre scanline of the same frame.
            }catch(InterruptedException e){Thread.currentThread().interrupt();return null;}
            catch(Exception|LinkageError e){close();}
        }
        return backup.inside(bytes,width,height,rotation,box.left,box.top,box.width(),box.height(),now,manual);
    }
    public void close(){
        if(scanner!=null){scanner.close();scanner=null;}
    }
    static Camera.Size size(List<Camera.Size> sizes,int vw,int vh){
        float target=(float)Math.max(vw,vh)/Math.min(vw,vh);
        Camera.Size best=null,alternative=null;
        float delta=Float.MAX_VALUE;
        int distance=Integer.MAX_VALUE;
        for(Camera.Size s:sizes){
            int d=Math.abs(s.width-640)+Math.abs(s.height-360);
            if(d<distance){alternative=s;distance=d;}
            if(s.width<400||s.width>1300)continue;
            float diff=Math.abs(target-(float)s.width/s.height);
            if(best==null||diff<delta-.01f||(Math.abs(diff-delta)<.01f&&s.width>best.width)){
                best=s;delta=diff;
            }
        }
        return best==null?alternative:best;
    }
    static int[] fps(List<int[]> ranges){
        int[] best=null;
        int least=Integer.MAX_VALUE;
        if(ranges!=null)for(int[] range:ranges){
            int score=Math.abs(range[0]-30000)+Math.abs(range[1]-30000);
            if(score<least){least=score;best=range;}
        }
        return best;
    }
}
