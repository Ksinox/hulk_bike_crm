const minute=60_000;

function unit(n:number,one:string,few:string,many:string){
  const last=n%10;
  const word=n%100>=11&&n%100<=14?many:last===1?one:last>=2&&last<=4?few:many;
  return n+" "+word;
}

// Считаем от времени сервера. Смена даты в полночь не уменьшает срок на сутки.
export function depositExpiry(remainingMs:number){
  if(!Number.isFinite(remainingMs))return "Срок уточняется";
  if(remainingMs<=0)return "Срок истёк";
  if(remainingMs<minute)return "Сгорит меньше чем через минуту";
  const prefix="Сгорит через ";
  const minutes=Math.ceil(remainingMs/minute);
  if(minutes<60)return prefix+unit(minutes,"минуту","минуты","минут");
  const hours=Math.floor(minutes/60);
  if(hours<24)return prefix+unit(hours,"час","часа","часов")+
    (minutes%60?" "+unit(minutes%60,"минуту","минуты","минут"):"");
  const rest=hours%24;
  return prefix+unit(Math.floor(hours/24),"день","дня","дней")+
    (rest?" "+unit(rest,"час","часа","часов"):"");
}
