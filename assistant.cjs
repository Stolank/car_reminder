const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { dayKey, normalize, details } = require("./model.js");
const test = process.argv.includes("--test");
const dir = test ? path.join(__dirname,"output","test-backups") :
  path.join(process.env.LOCALAPPDATA || require("node:os").homedir(),"CarReminder","PWA");
const latest = path.join(dir,"car-reminders-backup-latest.json");
const marker = path.join(dir,"shown.txt");

function write(file, text) {
  fs.writeFileSync(file+".tmp",text,"utf8");
  fs.renameSync(file+".tmp",file);
}
function save(input) {
  if (input.version!==3) throw Error("Invalid version");
  const data = normalize(input);
  fs.mkdirSync(dir,{recursive:true});
  const content=JSON.stringify(data);
  const date=dayKey(new Date());
  const daily=path.join(dir,"car-reminders-backup-"+date+".json");
  if (fs.existsSync(latest)) {
    const old=fs.readFileSync(latest,"utf8");
    const previous=normalize(JSON.parse(old));
    if (previous.sequence>data.sequence || (previous.sequence===data.sequence &&
        JSON.stringify(previous)!==content)) {
      throw Error("STALE_BACKUP");
    }
    if (!fs.existsSync(daily)) write(daily,old);
    if (old===content) return;
    write(path.join(dir,"car-reminders-backup-previous.json"),old);
  }
  write(latest,content);
  if (!fs.existsSync(daily)) write(daily,content);
}
function alerts(state,now) {
  if(!state.notify || now.getHours()<9) return [];
  const lines=[];
  for(const item of state.reminders){
    const d=details(item,state.settings.vehicleSettings[item.vehicleName],dayKey(now));
    if(["late","soon"].includes(d.type)){
      const action=d.target ? (d.type==="late"?"Пора менять":"Скоро замена")+" на "+d.target+" км · " : "";
      lines.push(item.vehicleName+" · "+d.title+" · "+action+d.text);
    }
  }
  return lines;
}
let pending=false;
function remind() {
  if(test || pending || !fs.existsSync(latest))return;
  try {
    const now=new Date(), today=dayKey(now);
    if(fs.existsSync(marker) && fs.readFileSync(marker,"utf8")===today)return;
    const lines=alerts(normalize(JSON.parse(fs.readFileSync(latest,"utf8"))),now);
    if(!lines.length)return;
    pending=true;
    // Only the message travels as data. No user value is part of the command.
    const command='Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show($env:CAR_NOTICE,"Автосроки 2.0","OK","Information")';
    const child=spawn("powershell.exe",["-NoProfile","-NonInteractive","-Command",command],{
      windowsHide:true,stdio:"ignore",env:{...process.env,CAR_NOTICE:lines.slice(0,10).join("\n").slice(0,1800)}
    });
    child.on("error",()=>pending=false);
    child.on("close",code=>{
      pending=false;
      if(code===0) {
        try { write(marker,today); } catch(error) { console.error(error.message); }
      }
    });
  }catch(error){console.error(error.message);}
}
module.exports={save,remind,alerts};
