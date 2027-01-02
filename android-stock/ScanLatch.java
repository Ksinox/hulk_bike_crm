package ru.hulkbike.warehouse;

/** A stationary label counts once. Require sustained absence before re-arming it. */
final class ScanLatch {
    private String previous;
    private long blankSince=-1;
    boolean update(String code,long now){
        if(code==null){
            if(blankSince<0)blankSince=now;
            if(now-blankSince>=500)previous=null;
            return false;
        }
        blankSince=-1;
        if(code.equals(previous))return false;
        previous=code;return true;
    }
}
