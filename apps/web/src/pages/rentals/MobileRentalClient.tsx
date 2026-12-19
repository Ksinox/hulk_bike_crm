import { useEffect } from "react";
import { onNavigate } from "@/app/navigationStore";
import { MobileClientCard } from "@/mobile/cards/MobileClientCard";
import { useAllClients } from "../clients/clientStore";

export function MobileRentalClient({id,onBack}:{id:number;onBack:()=>void}){
  const client=useAllClients().find(c=>c.id===id);
  useEffect(()=>{
    const back=(e:KeyboardEvent)=>{
      if(e.key==="Escape"&&!e.defaultPrevented&&!document.querySelector("dialog[open]"))onBack();
    };
    document.addEventListener("keydown",back);
    const stop=onNavigate(onBack);
    return ()=>{stop();document.removeEventListener("keydown",back)};
  },[onBack]);
  if(!client)return null;
  return <MobileClientCard client={client} onBack={onBack}/>;
}
