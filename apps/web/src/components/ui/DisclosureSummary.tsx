import type {ReactNode} from "react";
import {ChevronDown, FileText} from "lucide-react";
import {cn} from "@/lib/utils";

/** Оставляем нативное управление details с клавиатуры и чтение состояния. */
export function DisclosureSummary({children,className,document=false}:{
  children:ReactNode;className?:string;document?:boolean;
}){
  return <summary className={cn("crm-disclosure",className)}>
    {document&&<FileText size={17} aria-hidden className="shrink-0 text-blue-600"/>}
    <span className="min-w-0 flex-1">{children}</span>
    <ChevronDown size={17} aria-hidden className="shrink-0"/>
  </summary>
}
