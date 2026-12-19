// Из корня: node scripts/test-client-sticker.mjs (при необходимости задать BROWSER_PATH).
// Реальная доска и React Query. Ответы сервера вручную отпускает тест.
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {createRequire} from "node:module";
import path from "node:path";
import puppeteer from "puppeteer-core";

const requireWeb=createRequire(path.resolve("apps/web/package.json"));
const {build}=createRequire(requireWeb.resolve("vite"))("esbuild");
const executablePath=[process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/chromium","/usr/bin/google-chrome"].find(file=>file&&existsSync(file));
assert(executablePath,"Задайте BROWSER_PATH для Chromium");
const bundle=await build({
  write:false, bundle:true, jsx:"automatic", outdir:"test-dist",
  define:{"import.meta.env.VITE_API_URL":'""',"process.env.NODE_ENV":'"production"'},
  alias:{"@":path.resolve("apps/web/src")},
  plugins:[{name:"standalone-board",setup(b){
    b.onResolve({filter:/\/dashboard\/DashboardDrawer$/},()=>({path:"drawer",namespace:"test"}));
    b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:"export const useDashboardDrawer=()=>({inDrawer:false})"}));
  }}],
  stdin:{loader:"tsx",resolveDir:path.resolve("apps/web"),contents:[
    'import {createRoot} from "react-dom/client";',
    'import {QueryClient,QueryClientProvider} from "@tanstack/react-query";',
    'import {ClientStickerBoard,useClientBoard} from "@/pages/clients/ClientStickerBoard";',
    'function Card(){const {bind,launch,history,shelf}=useClientBoard();return <div>{launch}<div ref={bind} className="cp-grid"><div className="cp-photo"/>{shelf}</div>{history}</div>}',
    'createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient()}><ClientStickerBoard clientId={1}><Card/></ClientStickerBoard></QueryClientProvider>)'
  ].join("\n")}
});
const browser=await puppeteer.launch({executablePath,headless:true});
try{
  for(const width of [1152,390]){
    const p=await browser.newPage();
    const errors=[];
    p.on("pageerror",error=>errors.push(error.message));
    await p.setViewport({width,height:800,hasTouch:width<500});
    await p.setContent('<style>*{box-sizing:border-box}.cp-grid{position:relative;height:400px}.cp-photo{height:135px}dialog{border:none}</style><main id="root"></main>');
    await p.evaluate(()=>{
      const rows=[];
      window.saves=[];
      window.fetch=async (url,options)=>{
        const method=options.method??"GET";
        if(method==="GET")return Response.json(rows);
        const body=JSON.parse(options.body);
        window.saves.push(method);
        return new Promise(resolve=>{
          window.answer=(ok=true)=>{
            if(!ok)return resolve(Response.json({error:"offline"},{status:503}));
            if(method==="POST")rows.push({...body,id:rows.length+1,createdAt:new Date().toISOString()});
            else Object.assign(rows[0],body);
            resolve(Response.json(rows[0]));
          };
        });
      };
    });
    for(const file of bundle.outputFiles){
      if(file.path.endsWith(".css"))await p.addStyleTag({content:file.text});
      else await p.addScriptTag({content:file.text});
    }
    const waitFor=selector=>p.waitForSelector(selector,{timeout:3500});
    const place=async(method,fail=false)=>{
      await waitFor(".cs-stage");
      const {x,y}=await p.$eval(".cs-stage",el=>{
        const r=el.getBoundingClientRect();
        return {x:r.left+r.width*.5,y:r.top+150};
      });
      if(width>500){
        await p.mouse.click(x,y,{count:2});
        await p.mouse.move(x+18,y+32);
      }else{
        await p.touchscreen.tap(x,y);
        await p.touchscreen.tap(x,y);
      }
      await p.keyboard.press("Enter");
      await p.waitForFunction(()=>window.answer);
      const calls=await p.evaluate(()=>window.saves);
      assert.deepEqual(calls,[method],"Одно прикрепление должно вызывать ровно один запрос");
      await p.evaluate(ok=>{window.answer(ok);window.answer=null;window.saves=[]},!fail);
      await p.waitForSelector(".cs-stage",{hidden:true,timeout:2500});
      if(!fail)await waitFor(".cs-floating[data-pin]");
      const summary=await p.evaluate(()=>({
        tiles:document.querySelectorAll(".cs-tile").length,
        pins:document.querySelectorAll("[data-pin]").length,ghosts:document.querySelectorAll(".cs-ghost").length
      }));
      console.log(width,method,fail?"отказ":"успех",summary);
      assert.equal(summary.tiles,fail?0:1);
      assert.equal(summary.pins,fail?0:1);
      assert.equal(summary.ghosts,0);
      assert.deepEqual(errors,[]);
    };
    await waitFor(".cs-launch button");
    await p.click(".cs-launch button");
    await waitFor(".cs-write textarea");
    await p.type(".cs-write textarea","Проверить крепление");
    await p.click(".cs-submit .cs-pick");
    await place("POST",true);
    await waitFor(".cs-write textarea");
    assert.equal(await p.$eval(".cs-write textarea",el=>el.value),"Проверить крепление");
    await p.click(".cs-submit .cs-pick");
    await place("POST");
    await p.click(".cs-preview");
    await waitFor(".cs-focus footer");
    await p.focus(".cs-focus footer button");
    await p.keyboard.press("Enter");
    await place("PATCH");
    const pin=await p.$(".cs-grip");
    const r=await pin.boundingBox();
    await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
    await p.mouse.down();
    await p.mouse.move(r.x+80,r.y+50,{steps:5});
    await waitFor(".cs-ghost");
    await p.$eval("[data-pin]",el=>el.releasePointerCapture(1));
    await p.mouse.move(r.x+86,r.y+50);
    await p.mouse.up();
    await p.waitForSelector(".cs-ghost",{hidden:true,timeout:2500});
    assert.deepEqual(await p.evaluate(()=>window.saves),[]);
    assert.deepEqual(errors,[]);
    assert.equal(await p.$("dialog[open]"),null,"Сброс захвата не открывает стикер");
    await p.click(".cs-launch button");
    await waitFor(".cs-write textarea");
    await p.type(".cs-write textarea","После 18:00");
    await p.click(".cs-submit .cs-primary",{count:2});
    await p.waitForFunction(()=>window.answer);
    assert.deepEqual(await p.evaluate(()=>window.saves),["POST"]);
    await p.evaluate(()=>{window.answer(true);window.answer=null;window.saves=[]});
    await waitFor(".cs-shelf button");
    assert.equal(await p.$$eval("[data-pin]",els=>els.length),1);
    assert.equal(await p.$$eval(".cs-tile",els=>els.length),2);
    await p.click(".cs-shelf button");
    await waitFor(".cs-focus footer");
    assert.match(await p.$eval(".cs-focus",el=>el.innerText),/Выбрать место/);
    assert.deepEqual(errors,[]);
    await p.close();
  }
}finally{await browser.close()}
