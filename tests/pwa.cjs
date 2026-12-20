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
    await page.getByText("Готово к работе без интернета").waitFor({timeout:12000});
    await page.locator("#install").waitFor({timeout:10000});
    await page.fill("#vehicleName", "Тест");
    await page.click("#addVehicleButton");
    await page.click('[data-kind="engine_oil"]');
    for (const [key, value] of Object.entries({day:1, month:2, year:2026, currentMileage:12000, avgDailyMileage:20, lastMileage:11000, intervalKm:6000})) {
      await page.fill("#" + key, String(value));
    }
    await page.click("#saveButton");
    await page.locator(".item").getByText(/5000 км/).waitFor({timeout:5000});
    page.on("dialog", dialog => dialog.accept());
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
    await page.locator(".item").getByText(/5000 км/).waitFor({timeout:5000});
    console.log("PASS: restricted local server, install resources, layouts, offline restart with saved mileage");
  } finally {
    if (!server.killed) server.kill();
    await context?.close();
  }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
