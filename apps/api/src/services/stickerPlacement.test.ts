import { expect, it } from "vitest";
import { moveSticker } from "./stickerPlacement.js";

it("допускает размещение на краю аватарки и возврат в список",()=>{
  for (const placement of [{anchor:"photo",x:0,y:1},null]) {
    expect(moveSticker.safeParse({clientId:43,placement}).success).toBe(true);
  }
});
it("не позволяет передать произвольный селектор, выйти за границы или изменить чужое поле",()=>{
  const base={anchor:"card",x:0.5,y:0};
  for (const patch of [{x:-0.1},{y:1.01},{anchor:"body"},{x:"1"},{color:"red"}]) {
    expect(moveSticker.safeParse({clientId:43,placement:{...base,...patch}}).success).toBe(false);
  }
  expect(moveSticker.safeParse({placement:base}).success).toBe(false);
});
