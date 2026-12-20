const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

async function test() {
  const server = spawn(process.execPath, ["start-pwa.cjs", "--test"],
    { cwd: path.resolve(__dirname, ".."), windowsHide: true, stdio: "inherit" });
  const address = "http://127.0.0.1:49278/";
  const url = address + "reminder_easy.html";
  let context;
  try {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (server.exitCode !== null) throw Error("Server failed");
      if (await fetch(url).catch(() => null)) break;
      await delay(200);
    }
    assert.equal((await fetch(address + "reminders.json")).status, 404);
    const manifest = await (await fetch(address + "app.webmanifest")).json();
    assert.equal(new URL(manifest.start_url, address).href, url);
    assert.equal(manifest.display, "standalone");
    fs.mkdirSync("output", {recursive:true});
    const profile = fs.mkdtempSync(path.resolve("output", "edge-test-"));
    const launch = () => chromium.launchPersistentContext(profile, {channel:"msedge", headless:true});
    context = await launch();
    let page = context.pages()[0];
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(url);
    page.setDefaultTimeout(4000);
    await page.getByText("Готово к работе без интернета").waitFor({timeout:12000});
    await page.locator("#install").waitFor({timeout:10000});
    await page.click("#newCar");
    await page.fill("#vehicleName", "Тест");
    await page.fill("#currentMileage","12000");
    await page.fill("#avgDailyMileage","20");
    await page.click("#addVehicleButton");
    await page.click("#newService");
    await page.fill("#nextDate","2027-12-21");
    await page.fill("#note","Проверка");
    await page.click("#saveButton");
    await page.locator('[data-action="separate"]').click();
    assert.equal(await page.inputValue("#customTitle"),"Проверка");
    assert.equal(await page.inputValue("#datePicker"),"2027-12-21");
    await page.click("#saveButton");
    await page.reload();
    assert.equal(await page.locator(".item").count(),2);
    await page.getByText(/Автокопия на ПК · 2/).waitFor();
    const copy=JSON.parse(fs.readFileSync("output/test-backups/car-reminders-backup-latest.json"));
    assert.deepEqual(copy.reminders.map(i=>i.kind),["inspection","fixed"]);
    const stale=await fetch(address+"backup",{method:"POST",headers:{"Content-Type":"application/json",Origin:address.slice(0,-1)},
      body:JSON.stringify({...copy,sequence:copy.sequence-1,reminders:copy.reminders.slice(0,1)})});
    assert.equal(stale.status,409);
    assert.equal(JSON.parse(fs.readFileSync("output/test-backups/car-reminders-backup-latest.json")).reminders.length,2);
    await page.click("#newCar");
    await page.fill("#vehicleName","Другая");
    await page.fill("#currentMileage","12000");
    await page.fill("#avgDailyMileage","20");
    await page.click("#addVehicleButton");
    await page.click("#newService");
    await page.selectOption("#kind","engine_oil");
    for (const [key, value] of Object.entries({datePicker:"2026-02-01",lastMileage:11000, intervalKm:6000,cost:500})) {
      await page.fill("#" + key, String(value));
    }
    await page.fill("#lastMileage","13000");
    page.once("dialog",dialog=>{assert.match(dialog.message(),/выше/);dialog.accept()});
    await page.click("#saveButton");
    assert.ok(await page.isVisible("#service"));
    await page.fill("#lastMileage","11000");
    await page.click("#saveButton");
    await page.locator(".item").getByText(/5000 км/).waitFor({timeout:5000});
    page.on("dialog", dialog => dialog.accept());
    await page.click("#settings");
    await page.setInputFiles("#importInput", {
      name:"desktop.json", mimeType:"application/json",
      buffer:Buffer.from(JSON.stringify({format:"car-reminder-desktop", version:1,
        reminders:[{kind:"Техосмотр", due_date:"25.02.2027", note:"Тест"}]}))
    });
    await page.locator(".item").getByText("25.02.2027").waitFor({timeout:5000});
    assert.equal(await page.locator(".item").count(),2);
    for (const width of [1440, 900, 390]) {
      await page.setViewportSize({width, height:850});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.screenshot({path:"output/pwa-" + width + ".png", fullPage:true});
    }
    assert.deepEqual(errors, []);
    await page.locator(".item").filter({hasText:"Масло в двигателе"}).locator('[data-action="done"]').click();
    await page.fill("#cost","800");
    await page.click("#saveButton");
    assert.match(await page.innerText("#spent"),/1\s300/);
    await page.click("#past");
    assert.equal(await page.locator(".item").count(),3);
    await page.click("#editCar");
    await page.fill("#vehicleName","Авто 2");
    await page.click("#addVehicleButton");
    await page.click("#theme");
    await page.getByText(/Автокопия на ПК/).waitFor();
    await page.waitForFunction(()=>document.querySelector("#vehicleSelect").value==="Авто 2");
    const latest=path.resolve("output","test-backups","car-reminders-backup-latest.json");
    const {normalize}=require("../model.js");
    for(let attempt=0;attempt<30;attempt++){
      if(JSON.parse(fs.readFileSync(latest)).settings.vehicleName==="Авто 2")break;
      await delay(100);
    }
    const restored=normalize(JSON.parse(fs.readFileSync(latest)));
    assert.equal(restored.settings.vehicleName,"Авто 2");
    assert.equal(restored.history.length,1);
    assert.equal(restored.reminders.length,4);
    await page.screenshot({path:"output/pwa-dark.png",fullPage:true});
    await context.close();
    const stopped = once(server,"exit");
    server.kill();
    await stopped;
    context = await launch();
    page = context.pages()[0];
    await context.setOffline(true);
    const response = await page.goto(url);
    assert.ok(response.fromServiceWorker());
    assert.equal(await page.locator(".item").count(),2);
    await page.locator(".item").getByText(/6000 км/).waitFor({timeout:5000});
    assert.equal(await page.inputValue("#vehicleSelect"),"Авто 2");
    assert.ok(await page.locator("html.dark").count());
    await page.click("#editCar");
    page.on("dialog",dialog=>dialog.accept());
    await page.click("#removeCar");
    assert.equal(await page.inputValue("#vehicleSelect"),"Тест");
    assert.equal(await page.locator(".item").count(),2);
    assert.equal(await page.locator(".item").filter({hasText:"Проверка"}).count(),2);
    await page.click("#settings");
    await page.click("#undo");
    assert.equal(await page.inputValue("#vehicleSelect"),"Авто 2");
    assert.equal(await page.locator(".item").count(),2);
    const {dayKey}=require("../model.js");
    const future=new Date();
    future.setDate(future.getDate()+1);
    const tomorrow=dayKey(future);
    await page.click("#newService");
    await page.fill("#datePicker","2026-05-20");
    await page.locator("#datePicker").blur();
    assert.equal(await page.inputValue("#nextDate"),"2027-05-20");
    await page.fill("#nextDate",tomorrow);
    await page.click("#saveButton");
    await page.click("#newFixed");
    await page.fill("#customTitle","Проверка срока");
    await page.fill("#datePicker",tomorrow);
    await page.click("#saveButton");
    await page.reload();
    assert.equal(await page.locator(".item").count(),4);
    assert.equal(await page.locator(".item").filter({hasText:tomorrow.split("-").reverse().join(".")}).count(),2);
    await page.click("#newCar");
    await page.fill("#vehicleName","Интервалы");
    await page.fill("#currentMileage","206000");
    assert.equal(await page.inputValue("#avgDailyMileage"),"14");
    await page.click("#addVehicleButton");
    for(const [kind,reading,interval,target] of [
      ["engine_oil",206000,6000,212000],
      ["gearbox_oil",190000,50000,240000],
      ["spark_plugs",200000,20000,220000]
    ]){
      await page.click("#newService");
      await page.selectOption("#kind","engine_oil");
      await page.click("#useCurrent");
      if(kind!=="engine_oil"){
        await page.selectOption("#kind",kind);
        assert.equal(await page.inputValue("#lastMileage"),"");
        await page.fill("#lastMileage",String(reading));
      }
      assert.equal(await page.inputValue("#intervalKm"),String(interval));
      assert.ok((await page.innerText("#nextMileage")).replace(/\s/g,"").includes(target+"км"));
      await page.click("#saveButton");
    }
    await page.reload();
    const saved=(await page.innerText("#list")).replace(/\s/g,"");
    for(const expected of [212000,240000,220000,6000,34000,14000])assert.ok(saved.includes(expected+"км"));
    const yesterday=new Date();
    yesterday.setDate(yesterday.getDate()-1);
    await page.click("#newCar");
    await page.fill("#vehicleName","Прогноз");
    await page.fill("#currentMileage","206000");
    await page.fill("#readingDate",dayKey(yesterday));
    await page.click("#addVehicleButton");
    await page.reload();
    assert.equal((await page.innerText("#estimated")).replace(/\s/g,""),"206014км");
    assert.equal((await page.innerText("#odo")).replace(/\s/g,""),"206000км");
    await page.click("#editCar");
    await page.fill("#avgDailyMileage","20");
    await page.click("#addVehicleButton");
    assert.equal((await page.innerText("#estimated")).replace(/\s/g,""),"206020км");
    console.log("PASS: restricted local server, install resources, layouts, offline restart with saved mileage");
  } finally {
    if (!server.killed) server.kill();
    await context?.close();
  }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
