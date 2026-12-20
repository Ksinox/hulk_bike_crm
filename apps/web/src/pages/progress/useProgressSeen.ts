import {useCallback,useSyncExternalStore} from "react";
import {useMe} from "@/lib/api/auth";
import {progressKey,PROGRESS_SEEN_EVENT,readProgress} from "./useFreshProgress";
export {PROGRESS_SEEN_EVENT} from "./useFreshProgress";

export type ViewFilter="all"|"new"|"seen";
type RecordVersion={id:string;updatedAt?:string};
const cache=new Map<string,Record<string,string>>();
function subscribe(change:()=>void){
  const sync=(e:StorageEvent)=>{if(e.key)cache.delete(e.key);else cache.clear();change()};
  window.addEventListener(PROGRESS_SEEN_EVENT,change);
  window.addEventListener("storage",sync);
  return ()=>{window.removeEventListener(PROGRESS_SEEN_EVENT,change);window.removeEventListener("storage",sync)};
}
function snapshot(key:string){
  if(!cache.has(key))cache.set(key,readProgress(key));
  return cache.get(key)!;
}
export function useProgressSeen(){
  const user=useMe().data?.id;
  const key=progressKey(user);
  const seen=useSyncExternalStore(subscribe,()=>snapshot(key));
  const isFresh=useCallback((id:string,version="1")=>seen[id]!==version,[seen]);
  const markMany=useCallback((records:RecordVersion[])=>{
    if(!user)return;
    const updated={...snapshot(key)};
    let changed=false;
    for(const {id,updatedAt="1"} of records)if(updated[id]!==updatedAt){updated[id]=updatedAt;changed=true}
    if(!changed)return;
    cache.set(key,updated);
    try{localStorage.setItem(key,JSON.stringify(updated))}catch{/* В приватном режиме сохраняем на время сеанса. */}
    window.dispatchEvent(new Event(PROGRESS_SEEN_EVENT));
  },[user,key]);
  const markSeen=useCallback((id:string,updatedAt?:string)=>markMany([{id,updatedAt}]),[markMany]);
  return {isFresh,markSeen,markMany};
}
