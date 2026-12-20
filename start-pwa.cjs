const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const test = process.argv.includes("--test");
const helper = process.argv.includes("--helper");
const { save, remind } = require("./assistant.cjs");
const port = test ? 49278 : 49277;
const address = "127.0.0.1:" + port;
const url = "http://" + address + "/reminder_easy.html";
const files = new Map([
  ["/garage.js", "text/javascript"],
  ["/model.js", "text/javascript"],
  ["/garage.css", "text/css"],
  ["/reminder_easy.html", "text/html; charset=utf-8"],
  ["/app.webmanifest", "application/manifest+json"],
  ["/sw.js", "text/javascript"],
  ["/car-192.png", "image/png"],
  ["/car-512.png", "image/png"]
]);
const server = http.createServer((req, res) => {
  if (req.headers.host === address && req.method === "POST" && req.url === "/backup" &&
      req.headers.origin === "http://" + address && req.headers["content-type"] === "application/json" &&
      (helper || test) && Number(req.headers["content-length"]) <= 8000000) {
    let content = "";
    req.setEncoding("utf8");
    req.on("data", chunk => content += chunk);
    req.on("end", () => {
      try {
        save(JSON.parse(content));
        res.writeHead(204).end();
      } catch (error) { res.writeHead(error.message==="STALE_BACKUP"?409:400).end(); }
    });
    return;
  }
  if (req.headers.host !== address || req.method !== "GET" || !files.has(req.url)) {
    return res.writeHead(404).end();
  }
  fs.readFile(path.join(__dirname, req.url.slice(1)), (error, bytes) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {"Content-Type": files.get(req.url), "Cache-Control": "no-cache"});
    res.end(bytes);
  });
});
server.on("error", error => {
  if (error.code === "EADDRINUSE" && !test && !helper) return openApp();
  console.error(error.code === "EADDRINUSE" ? "Port busy. Close the previous installer and retry." : error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(url);
  if (helper) {
    remind();
    setInterval(remind, 60000);
    return;
  }
  setTimeout(() => server.close(), 300000);
  if (test) return;
  console.log("В Edge нажмите «Установить приложение». Окно установки закроется через 5 минут.");
  openApp();
});
function openApp() {
  const edge = path.join(process.env["ProgramFiles(x86)"] || process.env.ProgramFiles, "Microsoft", "Edge", "Application", "msedge.exe");
  const open = spawn(fs.existsSync(edge) ? edge : "explorer.exe", [url], {detached:true, stdio:"ignore"});
  open.on("error", () => console.error("Откройте в браузере " + url));
  open.unref();
}
