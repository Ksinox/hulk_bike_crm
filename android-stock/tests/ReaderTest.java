package ru.hulkbike.warehouse;
import com.google.zxing.*;
import com.google.zxing.common.BitMatrix;
import java.util.Arrays;

public final class ReaderTest {
    static byte[] label(BarcodeFormat format,String text,boolean portrait)throws Exception{
        BitMatrix code=new MultiFormatWriter().encode(text,format,480,130);
        byte[] image=new byte[1280*720];
        Arrays.fill(image,(byte)215);
        for(int y=0;y<130;y++)for(int x=0;x<480;x++){
            int i=portrait?(120+x)*1280+575+y:(295+y)*1280+400+x;
            if(code.get(x,y))image[i]=39;
        }
        return image;
    }
    public static void main(String[] args)throws Exception{
        for(boolean portrait:new boolean[]{true,false}){
            Reader r=new Reader();
            byte[] a=label(BarcodeFormat.EAN_13,"0016462372685",portrait);
            byte[] b=label(BarcodeFormat.CODE_128,"000-AbC-9002",portrait);
            if(!"0016462372685".equals(r.read(a,1280,720,portrait,100).getText()))throw new AssertionError();
            if(!"000-AbC-9002".equals(r.read(b,1280,720,portrait,160).getText()))throw new AssertionError();
            if(r.inside(a,1280,720,portrait?90:0,0,0,170,170,200,false)!=null)throw new AssertionError("outside");
            byte[] c=label(BarcodeFormat.CODE_39,"Z9002",portrait);
            if(r.read(c,1280,720,portrait,300)!=null||r.read(c,1280,720,portrait,1500)!=null)throw new AssertionError();
            if(!"Z9002".equals(r.read(c,1280,720,portrait,1560).getText()))throw new AssertionError();
            ScanLatch latch=new ScanLatch();
            if(!latch.update("0",1)||latch.update("0",1000)||latch.update(null,1100)||latch.update("0",1150))throw new AssertionError();
            latch.update(null,1200);latch.update(null,1900);
            if(!latch.update("0",1950)||!latch.update("1",2100))throw new AssertionError();
            Arrays.fill(a,(byte)128);
            if(r.read(a,1280,720,portrait,1610)!=null)throw new AssertionError();
            System.out.println("PASS NV21 luminance 1280x720, EAN13/128, conflict, timeout, blank, portrait="+portrait);
        }
    }
}
