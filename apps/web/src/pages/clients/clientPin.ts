import type { StickerPlacement } from "@/lib/api/stickers";

type Point={x:number;y:number};
type Size={width:number;height:number};
type Area=Point & Size;
type Anchors=Partial<Record<StickerPlacement["anchor"],Area>> & {card:Area};
const clamp=(n:number,max:number)=>Math.max(0,Math.min(n,max));

export function readAnchors(root:HTMLElement):Anchors {
  const box=root.getBoundingClientRect();
  const anchors:Anchors={card:{x:0,y:0,width:root.clientWidth,height:root.clientHeight}};
  const selectors={photo:".cp-photo",profile:".cp-profile",rental:".cp-summary",funds:".cp-funds",history:".cp-history"};
  for(const [key,selector] of Object.entries(selectors)){
    const r=root.querySelector(selector)?.getBoundingClientRect();
    if(r?.width&&r.height) anchors[key as keyof typeof selectors]={
      x:r.left-box.left-root.clientLeft,y:r.top-box.top-root.clientTop,width:r.width,height:r.height,
    };
  }
  return anchors;
}

export function anchorAt(areas:Anchors,point:Point):StickerPlacement {
  for(const anchor of ["photo","rental","funds","profile","history"] as const){
    const area=areas[anchor];
    if(!area)continue;
    const x=(point.x-area.x)/area.width,y=(point.y-area.y)/area.height;
    if(x>=0&&y>=0&&x<=1&&y<=1)return {anchor,x,y};
  }
  return {anchor:"card",x:clamp(point.x/areas.card.width,1),y:clamp(point.y/areas.card.height,1)};
}

export function paperAt(areas:Anchors,position:StickerPlacement,size:Pick<Size,"width"> & {height?:number}) {
  const box=areas[position.anchor]??areas.card;
  const x=box.x+position.x*box.width,y=box.y+position.y*box.height;
  // В пределах доски остаётся только скотч. Бумага может свисать.
  const inset=Math.min(33,areas.card.width/2);
  return {left:inset+clamp(x-inset,areas.card.width-inset*2)-size.width/2,
    top:10+clamp(y-18,areas.card.height-44)};
}
