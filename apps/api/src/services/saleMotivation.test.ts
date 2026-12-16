import { expect, test } from "vitest";
import { program, rewards, saleMonth } from "./saleMotivation.js";

const config = program.parse({ base:"profit", tiers:[{from:1,pct:15},{from:3,pct:20}] });
const sales = Array.from({length:3}, () => ({urgent:false,price:10000,purchasePrice:6000}));
test("повышение с третьей продажи, отмена и разные базы", () => {
  expect(rewards(config,sales).map(d=>d.managerCommission)).toEqual([800,800,800]);
  expect(rewards(config,sales.slice(1)).map(d=>d.managerCommission)).toEqual([600,600]);
  expect(rewards({...config, mode:"progressive",base:"revenue"},sales).map(d=>d.managerCommission)).toEqual([1500,1500,2000]);
  expect(rewards(config,[{urgent:false,price:10,purchasePrice:11}])[0]?.managerCommission).toBe(0);
  expect(program.safeParse({...config, tiers:[{from:2,pct:10}]}).success).toBe(false);
  expect(saleMonth(new Date("2026-12-31T21:00Z"))).toBe("2027-01");
});

test("обычная сделка и срочный выкуп используют общую ставку, но разную базу", () => {
  const plan = program.parse({ base:"revenue", tiers:[{from:1,pct:5},{from:3,pct:10}] });
  const regular = {urgent:false, price:68000, purchasePrice:50000};
  const urgent = {...regular, urgent:true};
  const loss = {...urgent, price:47000};
  const mixed = [regular, urgent, loss];
  expect(rewards(plan, mixed.slice(0,2)).map(r=>r.managerCommission)).toEqual([3400,900]);
  expect(rewards(plan, mixed).map(r=>r.managerCommission)).toEqual([6800,1800,0]);
  expect(rewards({...plan, mode:"progressive"}, [urgent, loss, regular]).map(r=>r.managerCommission)).toEqual([900,0,6800]);
});
