// The desktop and login shortcuts run this file with a hidden console.
const {spawn,spawnSync}=require("node:child_process");
const path=require("node:path");
const net=require("node:net");
const fs=require("node:fs");
const url="http://127.0.0.1:49277/reminder_easy.html";
const login=process.argv.includes("--login");
const edge=path.join(process.env["ProgramFiles(x86)"],"Microsoft","Edge","Application","msedge.exe");
function start(exe,args) {
  const child=spawn(exe,args,{detached:true,windowsHide:exe!==edge,stdio:"ignore"});
  child.unref();
}
function running(){
  return new Promise(resolve=>{
    const socket=net.connect(49277,"127.0.0.1");
    socket.on("error",()=>resolve(false));
    socket.on("connect",()=>{socket.destroy();resolve(true)});
  });
}
async function main(){
  if(!await running()){
    start(process.execPath,[path.join(__dirname,"start-pwa.cjs"),"--helper"]);
    for(let i=0;i<25 && !await running();i++) await new Promise(r=>setTimeout(r,100));
  }
  if(login)return;
  // Avoid opening a second copy when the existing Edge window can be activated.
  const result=spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
    `Add-Type -AssemblyName UIAutomationClient
    $root=[Windows.Automation.AutomationElement]::RootElement
    $children=$root.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
    foreach($w in $children) {
      if ($w.Current.Name -like 'Автосроки 2.0*' -and (Get-Process -Id $w.Current.ProcessId).ProcessName -eq 'msedge') {
        $panel=$w.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
        if($panel.Current.WindowVisualState -eq 'Minimized'){$panel.SetWindowVisualState('Normal')}
        $w.SetFocus()
        exit 0
      }
    }
    exit 1`],
    {windowsHide:true,timeout:8000});
  if(result.status!==0 && fs.existsSync(edge))start(edge,["--app="+url]);
}
main();
