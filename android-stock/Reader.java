package ru.hulkbike.warehouse;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import java.util.*;

final class Reader {
    private final MultiFormatReader reader=new MultiFormatReader();
    private String previous="";
    private long time;
    private byte[] crop,rotated;
    Reader(){this(EnumSet.of(BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,
            BarcodeFormat.CODE_128,BarcodeFormat.CODE_39,BarcodeFormat.CODE_93,BarcodeFormat.UPC_E,
            BarcodeFormat.ITF,BarcodeFormat.CODABAR,BarcodeFormat.QR_CODE,BarcodeFormat.DATA_MATRIX,
            BarcodeFormat.PDF_417,BarcodeFormat.AZTEC));}
    Reader(EnumSet<BarcodeFormat> formats){
        Map<DecodeHintType,Object> hints=new EnumMap<>(DecodeHintType.class);
        // Keep 13 digits even when the first is zero. UPC_A would silently remove it.
        hints.put(DecodeHintType.POSSIBLE_FORMATS,formats);
        reader.setHints(hints);
    }
    static boolean valid(String text){
        if(text==null||text.length()>64||text.trim().isEmpty())return false;
        for(int i=0;i<text.length();i++)if(Character.isISOControl(text.charAt(i)))return false;
        return true;
    }
    private Result tryRead(byte[] y,int w,int h){
        try {
            return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(
                new PlanarYUVLuminanceSource(y,w,h,0,0,w,h,false))));
        }catch(ReaderException|RuntimeException ex){return null;}
        finally{reader.reset();}
    }
    Result read(byte[] y,int w,int h,boolean portrait,long now){
        return inside(y,w,h,portrait?90:0,0,0,portrait?h:w,portrait?w:h,now,false);
    }
    Result inside(byte[] y,int w,int h,int rotation,int left,int top,int width,int height,long now,boolean capture){
        if(width<1||height<1||left<0||top<0||left+width>(rotation%180==0?w:h)||
           top+height>(rotation%180==0?h:w)||y.length<w*h)return null;
        if(crop==null||crop.length!=width*height){crop=new byte[width*height];rotated=new byte[crop.length];}
        // Copy luminance only, in display orientation. No JPEG, RGB or full-frame rotation.
        int step=rotation==90?-w:rotation==270?w:rotation==180?-1:1;
        for(int i=0;i<height;i++){
            int row=top+i;
            int k=rotation==90?(h-1-left)*w+row:rotation==270?left*w+w-1-row:
                rotation==180?(h-1-row)*w+w-1-left:row*w+left;
            for(int j=0;j<width;j++,k+=step)crop[i*width+j]=y[k];
        }
        Result r=tryRead(crop,width,height);
        if(r==null){
            for(int i=0;i<height;i++)for(int j=0;j<width;j++)rotated[j*height+height-1-i]=crop[i*width+j];
            r=tryRead(rotated,height,width);
        }
        if(r==null||!valid(r.getText()))return null;
        switch(r.getBarcodeFormat()){
            case CODE_39:case ITF:case CODABAR:
                String key=r.getBarcodeFormat()+"|"+r.getText();
                boolean repeat=key.equals(previous)&&now-time<950;
                previous=key;time=now;
                return capture||repeat?r:null;
            default:return r;
        }
    }
}
