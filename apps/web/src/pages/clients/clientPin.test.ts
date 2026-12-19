import {it,expect} from "vitest";
import {anchorAt,paperAt} from "./clientPin";

const card={x:0,y:0,width:900,height:710};
const areas={card,profile:{...card,width:500,height:164},photo:{x:20,y:10,width:140,height:160}};
const size={width:132,height:92};
it("сохраняет относительную привязку к фото при смене экрана",()=>{
  const pos=anchorAt(areas,{x:90,y:90});
  expect(pos).toEqual({anchor:"photo",x:0.5,y:0.5});
  expect(paperAt({...areas,photo:{x:60,y:20,width:80,height:100}},pos,size)).toEqual({left:34,top:56});
});
it("оставляет края стикера внутри карточки и при исчезновении блока",()=>{
  expect(paperAt(areas,{anchor:"history",x:1,y:1},size)).toEqual({left:764,top:613});
  expect(paperAt(areas,anchorAt(areas,{x:-20,y:0}),size)).toEqual({left:4,top:5});
  expect(anchorAt(areas,{x:333,y:46}).anchor).toBe("profile");
});
