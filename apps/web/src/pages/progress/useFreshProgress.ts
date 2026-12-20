import {currentProgressItems} from "@/data/progress";
import {queryClient} from "@/lib/queryClient";
import {authKeys, type AuthUser} from "@/lib/api/auth";

export const PROGRESS_SEEN_EVENT="hulk:progress-seen";
export const progressKey=(user?:number)=>"hulk-progress-viewed-v2:"+user;
export function readProgress(key:string): Record<string,string>{
  try{
    const parsed=JSON.parse(localStorage.getItem(key)??"{}");
    return parsed && typeof parsed==="object" ? parsed : {};
  }catch{return {}}
}
export function countFreshProgress(){
  const user=queryClient.getQueryData<AuthUser|null>(authKeys.me);
  if(!user)return 0;
  const seen=readProgress(progressKey(user.id));
  return currentProgressItems.filter(i=>seen[i.id] !== (i.updatedAt??"1")).length;
}
