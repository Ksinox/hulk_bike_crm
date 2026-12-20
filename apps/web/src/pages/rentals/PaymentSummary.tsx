import {ArrowDownLeft, ArrowUpRight, ChevronDown} from "lucide-react";
import {money} from "../dashboard/journalLine";
import "./rental-finance-history.css";

export function PaymentSummary({name,label,periodText,net,amount,refund=false}:{
  name:string;label:string;periodText?:string;net:number;amount:number;refund?:boolean;
}){
  const Icon=refund?ArrowUpRight:ArrowDownLeft;
  return (
      <summary><i data-flow={net>0?"in":net<0?"out":"other"}><Icon size={18}/></i>
        <span><b>{name}</b><small>{label}</small>{periodText&&<small>За {periodText}</small>}</span>
        <strong data-flow={net>0?"in":net<0?"out":"other"}>{refund?"−":""}{money(amount)}</strong><ChevronDown size={16}/></summary>
  );
}
