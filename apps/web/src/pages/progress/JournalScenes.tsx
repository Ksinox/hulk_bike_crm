import { EventDetails } from "../dashboard/JournalDetail";
import { SubjectOption } from "../dashboard/JournalSubjectPicker";
import { Row } from "../dashboard/Journal";
import type { ApiActivityItem } from "@/lib/api/activity";
import { Sheet, Input, ignore } from "./SceneUI";

const person = "Алексей Волков";
function search(rental:boolean) {
  return <Sheet title="Журнал действий">
    <Input label="Клиент или аренда" cue="query" value={rental?"0063":"Волк"}/>
    <div data-depends="">
      {!rental && <SubjectOption option={{id:77,kind:"client",title:person,hint:"Клиент №0077",label:person}} pick={ignore}/>}
      <SubjectOption option={{id:63,kind:"rental",title:"Аренда №0063",hint:person+" · 12.12.2026",label:"Аренда №0063"}} pick={ignore}/>
    </div>
  </Sheet>;
}
function item(split=false):ApiActivityItem {
  return { id:981,userId:2,userName:"Артём",userRole:"admin",entity:"debtor",entityId:split?26:23,
    action:"payment_received",summary:"Платёж по делу",createdAt:"2026-12-16T12:43:00+03:00",
    meta:split ? {amount:1500,cash:1500,transfer:0} : {amount:500,cash:180,transfer:320},
    links:{rentalId:split?69:63,caseNumber:split?"D-026":"D-023",receipt:split?[
      {id:981,caseNumber:"D-026",amount:1500,cash:1500,transfer:0},
      {id:980,caseNumber:"D-025",amount:1000,cash:1000,transfer:0},
    ]:undefined}};
}
function detail(split=false) {
  return <div className="jr" data-cue="sum">
    <EventDetails item={item(split)} parts={{client:{id:77,name:person}}}
      exit={ignore} subject={ignore} actor={ignore}/>
  </div>;
}
export const journal = {
  search:search(false),find:search(true),payment:detail(),share:detail(true),
  clientPay:<Sheet title={person} sub="Журнал · 16 декабря"><div className="jr" data-cue="sum">
    <Row item={item()} selected={false} open={ignore}/>
    <Row item={{...item(),id:979,createdAt:"2026-12-16T09:30:00+03:00",action:"call_logged",meta:{},summary:"Итог звонка"}} selected={false} open={ignore}/>
  </div></Sheet>,
  events:<Sheet title="Аренда №0069" sub="Платежи · 16 декабря"><div className="jr">
    <Row item={item(true)} selected={false} open={ignore}/>
    <Row item={{...item(true),id:980,entityId:25,links:{caseNumber:"D-025",rentalId:69},meta:{amount:1000,cash:1000}}} selected={false} open={ignore}/>
  </div></Sheet>,
};
