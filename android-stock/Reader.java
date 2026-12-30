package ru.hulkbike.warehouse;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import java.util.*;

final class Reader {
    private final MultiFormatReader reader=new MultiFormatReader();
    private String previous="";
    private long time;
    private int count;
    private byte[] rotated;
    Reader(){
        Map<DecodeHintType,Object> hints=new EnumMap<>(DecodeHintType.class);
        // Keep 13 digits even when the first is zero. UPC_A would silently remove it.
        hints.put(DecodeHintType.POSSIBLE_FORMATS,EnumSet.of(BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,
            BarcodeFormat.CODE_128,BarcodeFormat.CODE_39,BarcodeFormat.CODE_93,BarcodeFormat.UPC_E,
            BarcodeFormat.ITF,BarcodeFormat.CODABAR,BarcodeFormat.QR_CODE,BarcodeFormat.DATA_MATRIX,
            BarcodeFormat.PDF_417,BarcodeFormat.AZTEC));
        reader.setHints(hints);
    }
    private Result tryRead(byte[] y,int w,int h){
        try {
            return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(
                new PlanarYUVLuminanceSource(y,w,h,0,0,w,h,false))));
        }catch(ReaderException|RuntimeException ex){return null;}
        finally{reader.reset();}
    }
    Result read(byte[] y,int w,int h,boolean portrait,long now){
        if(rotated==null||rotated.length!=w*h)rotated=new byte[w*h];
        if(portrait)rotate(y,w,h);
        Result r=portrait?tryRead(rotated,h,w):tryRead(y,w,h);
        if(r==null){
            if(!portrait)rotate(y,w,h);
            r=portrait?tryRead(y,w,h):tryRead(rotated,h,w);
        }
        if(r==null)return null;
        String value=r.getText(),key=r.getBarcodeFormat()+"|"+value;
        if(value.trim().isEmpty()||value.length()>64||value.matches("(?s).*\\p{Cntrl}.*"))return null;
        count=key.equals(previous)&&now-time<950?count+1:1;
        previous=key;time=now;
        switch(r.getBarcodeFormat()){
            case EAN_13:case EAN_8:case CODE_128:case QR_CODE:return count>=2?r:null;
            default:return count>=3?r:null;
        }
    }
    private void rotate(byte[] y,int w,int h){
        for(int i=0;i<h;i++)for(int j=0;j<w;j++)rotated[j*h+h-1-i]=y[i*w+j];
    }
}
