import type { ReactNode } from "react";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Field, TextInput } from "../finance/ui";
import { cn } from "@/lib/utils";

export const ignore = () => {};
type Label = { children: ReactNode; cue?: string };
export function Sheet({title, sub, children, className}: {
  title:ReactNode; sub?:ReactNode; children:ReactNode; className?:string;
}) {
  return <section className={cn("flex flex-col gap-3 text-ink tabular-nums", className)}>
    <header>
      <h3 className="font-display text-[19px] font-extrabold leading-tight">{title}</h3>
      {sub && <div className="mt-1 text-[13px] text-muted">{sub}</div>}
    </header>
    {children}
  </section>;
}
export function Line({cue, children, value, sub, icon: Icon, go, selected}: Label & {
  value?:ReactNode; sub?:ReactNode; icon?:LucideIcon; go?:boolean; selected?:boolean;
}) {
  return <div data-cue={cue} className={cn("flex min-h-12 items-center gap-2.5 border-b border-border py-2.5 last:border-0",
    selected && "rounded-xl border-none bg-blue-50 px-3 text-blue-800")}>
    {Icon && <Icon size={20} className="shrink-0 text-blue-600"/>}
    <div className="min-w-0 flex-1 text-[14px] font-semibold">{children}
      {sub && <div className="mt-0.5 text-xs font-medium text-muted">{sub}</div>}
    </div>
    {value != null && <strong className="text-right">{value}</strong>}
    {go && <ChevronRight className="text-muted" size={16}/>}
    {selected && <Check size={18}/>}
  </div>;
}
export function Toggle({children, checked=true}:Label & {checked?:boolean}) {
  return <Line value={<Switch checked={checked} onChange={ignore}/>}>{children}</Line>;
}
export function Action({children, cue, muted=false}:Label & {muted?:boolean}) {
  return <Button data-cue={cue} type="button" className={cn("min-h-11 w-full rounded-full font-bold",
    muted ? "bg-blue-50 text-blue-700" : "bg-blue-600 text-white")}>{children}</Button>;
}
export function Input({label,value,cue,placeholder}: {label:string; value:string; cue?:string; placeholder?:string}) {
  return <Field label={label}><TextInput data-cue={cue} readOnly defaultValue={value} placeholder={placeholder}
    autoComplete="off" className="text-[16px] font-semibold"/></Field>;
}
export function Amount({children,cue,label,tone}: Label & {label:string; tone?:"good"|"late"}) {
  return <div data-cue={cue} className={cn("rounded-2xl bg-surface-soft p-4",
    tone === "good" && "bg-green-soft text-green-ink", tone === "late" && "bg-red-soft text-red-ink")}>
    <div className="text-[13px] font-semibold">{label}</div>
    <strong className="mt-1 block font-display text-[26px] font-extrabold leading-tight">{children}</strong>
  </div>;
}
