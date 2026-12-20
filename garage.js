"use strict";
const $ = id=>document.getElementById(id);
const val = id=>$(id).value;
const today = ()=>dayKey(new Date());
const dateText = date=>date?.split("-").reverse().join(".") || "—";
const fmt = x=>Number(x).toLocaleString("ru-RU",{maximumFractionDigits:2});
const esc = s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const key="autosroki-2";
const read = (name, fallback)=>JSON.parse(localStorage.getItem(name) ?? JSON.stringify(fallback));
function load() {
  if (localStorage.getItem(key)) return normalize(read(key));
  const old=read("car-reminders-v2",null) ?? read("car-reminders-v1",[]).map(i=>({...i,kind:"insurance",lastDate:i.date,date:undefined}));
  return normalize({reminders:old,settings:read("car-reminder-settings-v1",{})});
}
let state;
try { state=load(); }
catch {
  $("message").hidden=false;
  $("message").textContent="Не удалось прочитать записи. Данные сохранены без изменений. Проверьте копию.";
  throw Error("Invalid local data");
}
let revision=localStorage.getItem(key);
let vehicle=state.settings.vehicleName;
let filter="all", historyView=false;
const car=()=>state.settings.vehicleSettings[vehicle];
const own=arr=>arr.filter(i=>i.vehicleName===vehicle);
const visible=()=>historyView?[...own(state.history),...own(state.reminders)]:own(state.reminders);
const title=i=>i.title || services[i.kind][0];
const labels={all:"Все",late:"Уже пора",soon:"Скоро",ok:"В норме",unknown:"Уточнить"};
const local=location.hostname==="127.0.0.1";
let queue=Promise.resolve();
function sync() {
  if (!local || (!revision && !vehicle)) return;
  const content=JSON.stringify(state);
  const count=state.reminders.length;
  $("sync").textContent="Сохраняю копию на ПК…";
  queue=queue.then(async()=>{
    if(content!==JSON.stringify(state))return;
    try {
      const response=await fetch("./backup",{method:"POST",headers:{"Content-Type":"application/json"},body:content,keepalive:content.length<15000,signal:AbortSignal.timeout(4000)});
      if(content!==JSON.stringify(state))return;
      if(response.status===409){
        $("sync").textContent="Копия на ПК новее или отличается. Обновите страницу и проверьте записи.";
        return;
      }
      check(response.ok);
      $("sync").textContent="Автокопия на ПК · "+count+" напоминаний по всем машинам · "+(state.notify?"Напоминания включены":"Напоминания отключены");
    } catch {
      $("sync").textContent="Данные в браузере. Для автокопии и напоминаний запустите помощник Windows.";
    }
  });
}
function commit(change) {
  try {
    check(revision===localStorage.getItem(key),"В другом окне изменились записи. Обновите страницу.");
    const next=normalize(state);
    change(next);
    next.settings.vehicles=Object.keys(next.settings.vehicleSettings);
    const result=normalize(next);
    result.sequence=Math.max(Date.now(),state.sequence+1);
    const text=JSON.stringify(result);
    localStorage.setItem(key+"-previous",JSON.stringify(state));
    localStorage.setItem(key,text);
    revision=text;
    state=result;
    vehicle=state.settings.vehicleName;
    filter="all";
    document.querySelector("dialog[open]")?.close();
    render();
    sync();
  } catch(e) { alert(e.name==="QuotaExceededError"?"Нет места. Сохраните копию.":e.message); }
}
function render() {
  $("vehicleSelect").replaceChildren(...state.settings.vehicles.map(n=>new Option(n,n)));
  if (!vehicle) $("vehicleSelect").add(new Option("Добавьте автомобиль",""));
  $("vehicleSelect").value=vehicle;
  $("editCar").disabled=!vehicle;
  $("newFixed").disabled=!vehicle;
  const c=car() || {};
  $("odo").textContent=num(c.currentMileage)===null?"Указать":fmt(c.currentMileage)+" км";
  const last=c.readings?.at(-1);
  $("measured").textContent=last?"Замер "+dateText(last.date):"";
  $("estimated").textContent=last?fmt(mileageToday(c,today()))+" км":vehicle?"Укажите замер":"—";
  $("average").textContent=vehicle?fmt(average(c))+" км":"—";
  $("spent").textContent=fmt(own([...state.history,...state.reminders]).reduce((sum,i)=>sum+i.cost,0))+" ₸";
  $("plan").classList.toggle("active",!historyView);
  $("past").classList.toggle("active",historyView);
  const rows=visible().map(i=>({i,...details(i,c,today())}));
  $("filters").hidden=historyView;
  $("filters").innerHTML=Object.keys(labels).map(k=>{
    const n=k==="all"?rows.length:rows.filter(r=>r.type===k).length;
    return k==="unknown"&&!n?"":`<button data-filter="${k}" class="${k===filter?"active":""}">${labels[k]} · ${n}</button>`;
  }).join("");
  const rank={late:0,soon:1,unknown:2,ok:3};
  const shown=rows.filter(r=>historyView || filter==="all" || filter===r.type)
    .sort((a,b)=>historyView?b.i.date.localeCompare(a.i.date):rank[a.type]-rank[b.type] || (a.due||"9999").localeCompare(b.due||"9999"));
  const columns=historyView?["Обслуживание","Дата","Пробег","Расходы",""]:["Обслуживание","Последний раз","Следующий срок","Осталось",""];
  $("list").innerHTML=shown.length?`<div class="head">${columns.map(x=>"<span>"+x+"</span>").join("")}</div>`+shown.map(r=>{
    const i=r.i, fixed=i.kind==="fixed", km=byKm(i.kind);
    const action=(name,label)=>`<button data-id="${i.id}" data-action="${name}">${label}</button>`;
    return `<article class="item">
      <div><b>${esc(title(i))}</b>${i.note?`<small>Заметка: ${esc(i.note)}</small>`:""}
        ${i.note && !historyView && !fixed && !own(state.reminders).some(other=>other.kind==="fixed" && other.title===i.note.trim() && other.date===r.due)
          ?action("separate","Создать напоминание из заметки"):""}</div>
      <div><small class="mobile">${columns[1]}</small>${fixed&&!historyView?"—":dateText(i.date)}${km&&!historyView?"<small>"+fmt(i.lastMileage)+" км</small>":""}</div>
      <div><small class="mobile">${columns[2]}</small>${historyView?(km?fmt(i.lastMileage)+" км":"—"):km?fmt(r.target)+" км"+(r.due?"<small>Прогноз "+dateText(r.due)+"</small>":""):dateText(r.due)}</div>
      <div>${historyView?fmt(i.cost)+" ₸":`<span class="badge ${r.type}">${labels[r.type]}</span><small>${r.text}</small>`}</div>
      <div class="bar">${historyView?"":action("done","Выполнено")}${action("edit","Изменить")}</div></article>`;
  }).join(""):`<div class="empty">${!vehicle?"Добавьте первый автомобиль":filter!=="all"?"Нет подходящих сроков":"Пока нет записей"}</div>`;
  $("notify").checked=state.notify;
  $("undo").disabled=!localStorage.getItem(key+"-previous");
}
$("vehicleSelect").onchange=()=>commit(s=>s.settings.vehicleName=val("vehicleSelect"));
$("filters").onclick=e=>{if(e.target.dataset.filter){filter=e.target.dataset.filter;render()}};
function tab(history) { historyView=history;filter="all";render(); }
$("plan").onclick=()=>tab(false);
$("past").onclick=()=>tab(true);
let editingCar=false;
function carForm(edit) {
  editingCar=edit && !!vehicle;
  const c=editingCar?car():{};
  $("carHeading").textContent=editingCar?"Автомобиль и пробег":"Новый автомобиль";
  $("vehicleName").value=editingCar?vehicle:"";
  for(const id of ["currentMileage","avgDailyMileage","warningKm"]) $(id).value=c[id]??(id==="warningKm"?1000:"");
  $("avgDailyMileage").value=c.avgDailyMileage==null || c.avgDailyMileage===""?14:c.avgDailyMileage;
  $("readingDate").max=today();
  $("readingDate").value=c.readings?.at(-1)?.date||today();
  $("currentMileage").oninput=()=>{ $("readingDate").value=today(); };
  $("auto").checked=c.auto??false;
  const last=c.readings?.at(-1);
  $("calc").textContent=last?"Последнее показание "+dateText(last.date)+" · "+fmt(last.km)+" км":"Для расчёта нужны показания за два разных дня.";
  $("removeCar").hidden=!editingCar;
  $("car").showModal();
}
$("newCar").onclick=()=>carForm(false);
$("editCar").onclick=$("mileage").onclick=()=>carForm(true);
$("carForm").onsubmit=e=>{
  e.preventDefault();
  commit(s=>{
    const name=val("vehicleName").trim();
    const cars=s.settings.vehicleSettings;
    check(name,"Введите название автомобиля.");
    check(!Object.keys(cars).some(n=>(!editingCar || n!==vehicle) && n.toLowerCase()===name.toLowerCase()),
      "Этот автомобиль уже есть. Для нового напоминания закройте форму и нажмите «+ Точная дата» или «+ Обслуживание».");
    let c=editingCar?cars[vehicle]:{};
    const km=num(val("currentMileage"));
    const min=Math.max(0,...(editingCar?own([...s.history,...s.reminders]):[]).map(i=>Number(i.lastMileage)||0));
    check(km!==null || num(c.currentMileage)===null,"Введите текущий пробег.");
    if (km!==null) {
      check(km>=min,"Пробег меньше пробега при обслуживании ("+min+" км).");
      if (km<num(c.currentMileage) && !confirm("Уменьшить показание одометра?")) return check(false,"Изменение отменено.");
      c=record(c,val("readingDate"),km,today());
    }
    if(editingCar && name!==vehicle) {
      delete cars[vehicle];
      own([...s.history,...s.reminders]).forEach(i=>i.vehicleName=name);
    }
    cars[name]={...c,warningKm:+val("warningKm"),avgDailyMileage:num(val("avgDailyMileage")),auto:$("auto").checked};
    s.settings.vehicleName=name;
    historyView=false;
  });
};
$("removeCar").onclick=()=>{
  if(confirm("Удалить «"+vehicle+"» со всеми сроками и историей?")) commit(s=>{
    delete s.settings.vehicleSettings[vehicle];
    s.settings.vehicleName=Object.keys(s.settings.vehicleSettings)[0]||"";
    s.reminders=s.reminders.filter(i=>i.vehicleName!==vehicle);
    s.history=s.history.filter(i=>i.vehicleName!==vehicle);
  });
};
let selected, completing;
function updateDeadline() {
  if ($("nextField").hidden) return;
  const date=val("datePicker");
  $("nextDate").min=date;
  $("nextDate").value=validDay(date)?details({kind:val("kind"),date},{},today()).due:"";
}
$("datePicker").onchange=updateDeadline;
function previewMileage() {
  const kind=val("kind");
  $("mileagePreview").hidden=!byKm(kind);
  if(!byKm(kind))return;
  const current=num(car().currentMileage);
  $("useCurrent").hidden=current===null;
  $("useCurrent").textContent="Подставить текущий пробег · "+fmt(current)+" км";
  const output=$("nextMileage");
  output.textContent="";
  if(!$("lastMileage").validity.valid || !$("intervalKm").validity.valid)return;
  const lastMileage=+val("lastMileage"), intervalKm=+val("intervalKm");
  if(current!==null && lastMileage>current){
    output.textContent="Пробег при замене выше текущего. Обновите показание автомобиля.";
    return;
  }
  const d=details({kind,lastMileage,intervalKm},car(),today());
  const remaining=d.left>0 && !d.projected?"Осталось "+fmt(d.left)+" км":d.text;
  output.textContent="Следующая замена на "+fmt(d.target)+" км. "+remaining;
}
$("useCurrent").onclick=()=>{
  $("lastMileage").value=car().currentMileage;
  previewMileage();
};
$("lastMileage").oninput=$("intervalKm").oninput=previewMileage;
for(const [k,[label]] of Object.entries(services)) $("kind").add(new Option(label,k));
function fields() {
  const k=val("kind"), km=byKm(k);
  $("distance").hidden=!km;
  $("titleField").hidden=!["fixed","custom"].includes(k);
  $("customTitle").required=!$("titleField").hidden;
  for(const field of ["lastMileage","intervalKm"]) {
    $(field).required=km;
    $(field).disabled=!km;
  }
  $("intervalKm").value=services[k][1]||"";
  const annual=k==="inspection" || k==="insurance";
  $("nextField").hidden=!annual;
  $("nextDate").disabled=!annual;
  $("nextDate").required=annual;
  $("dateLabel").textContent=k==="fixed"?"Срок напоминания":annual?"Дата последнего оформления":"Дата замены";
  $("datePicker").max=k==="fixed"?"9999-12-31":today();
  updateDeadline();
}
$("kind").onchange=()=>{
  $("lastMileage").value="";
  fields();
  previewMileage();
};
function serviceForm(item,done=false,initialKind="inspection") {
  if(!vehicle) return carForm(false);
  selected=item;
  completing=done;
  if(done && item.kind==="fixed") {
    $("serviceForm").reset();
  }
  $("heading").textContent=done?"Новое обслуживание":item?"Изменить запись":initialKind==="fixed"?"Новое напоминание":"Добавить обслуживание";
  $("saveButton").textContent=item&&!done?"Сохранить изменения":"Добавить запись";
  $("kind").value=item?.kind||initialKind;
  $("kind").disabled=!!item;
  $("datePicker").value=done?today():item?.date||today();
  fields();
  if(!done && item?.nextDate) $("nextDate").value=item.nextDate;
  if(done && item.kind==="fixed"){
    $("dateLabel").textContent="Дата выполнения";
    $("datePicker").max=today();
  }
  $("lastMileage").value=done?car().currentMileage??"":item?.lastMileage??"";
  if(item) $("intervalKm").value=item.intervalKm||"";
  previewMileage();
  $("customTitle").value=item?.title||"";
  $("note").value=done && item.kind!=="fixed"?"":item?.note||"";
  $("cost").value=done && item.kind!=="fixed"?"":item?.cost||"";
  $("deleteButton").hidden=!item||done;
  $("service").showModal();
}
$("newService").onclick=()=>serviceForm();
$("newFixed").onclick=()=>serviceForm(null,false,"fixed");
$("list").onclick=e=>{
  const {id,action}=e.target.dataset;
  if(!id)return;
  const item=visible().find(i=>i.id===id);
  if(action==="separate"){
    serviceForm(null,false,"fixed");
    $("customTitle").value=item.note.trim().slice(0,120);
    $("datePicker").value=details(item,car(),today()).due||today();
    return;
  }
  serviceForm(item,action==="done");
};
$("deleteButton").onclick=()=>{
  if(confirm("Удалить запись «"+title(selected)+"»?")) commit(s=>{
    for(const k of ["reminders","history"]) s[k]=s[k].filter(i=>i.id!==selected.id);
  });
};
$("serviceForm").onsubmit=e=>{
  e.preventDefault();
  commit(s=>{
    const kind=val("kind"), km=byKm(kind), date=val("datePicker");
    const item={id:selected&&!completing?selected.id:crypto.randomUUID(),kind,date,vehicleName:vehicle,
      title:$("titleField").hidden?"":val("customTitle").trim(),
      lastMileage:km?+val("lastMileage"):"",intervalKm:km?+val("intervalKm"):0,
      note:val("note").trim(),cost:+val("cost")};
    if(!$("nextField").hidden) item.nextDate=val("nextDate");
    const c=car();
    check(!km || num(c.currentMileage)===null || item.lastMileage<=c.currentMileage,
      "Пробег при замене выше текущего. Сначала обновите показание автомобиля.");
    if(completing) {
      if(kind==="fixed"){
        s.history.push(item);
        s.reminders=s.reminders.filter(i=>i.id!==selected.id);
        return;
      }
      check(date>=selected.date && (!km || item.lastMileage>=selected.lastMileage),"Новые дата и пробег не могут быть раньше предыдущих.");
      s.history.push(selected);
    }
    if(selected) {
      const rows=s.history.some(i=>i.id===selected.id)&&!completing?s.history:s.reminders;
      const index=rows.findIndex(i=>i.id===selected.id);
      check(index>=0,"Запись изменилась. Обновите страницу.");
      rows[index]=item;
    } else {
      if(!["fixed","custom"].includes(kind))
        check(!own(s.reminders).some(i=>i.kind===kind),"Такой срок уже есть. Используйте «Выполнено» или «Изменить».");
      s.reminders.push(item);
      historyView=false;
    }
  });
};
for(const b of document.querySelectorAll("[data-close]")) b.onclick=()=>b.closest("dialog").close();
$("settings").onclick=()=>$("data").showModal();
$("helper").textContent=local?"При работающем помощнике Windows. Копии в %LOCALAPPDATA%\\CarReminder\\PWA.":"Автокопии на диск и фоновые проверки доступны через локальный помощник Windows.";
$("notify").disabled=!local;
$("notify").onchange=()=>commit(s=>s.notify=$("notify").checked);
$("notifyButton").onclick=()=>{
  const lines=state.reminders.map(i=>{
    const d=details(i,state.settings.vehicleSettings[i.vehicleName],today());
    return ["soon","late"].includes(d.type)?i.vehicleName+" · "+d.title+" · "+d.text:"";
  }).filter(Boolean);
  alert(lines.join("\n")||"Срочных сроков нет");
};
function download(filename,text,type) {
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([text],{type}));
  a.download=filename;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
$("exportButton").onclick=()=>download("car-reminders-backup-"+today()+".json",JSON.stringify(state,null,2),"application/json");
$("csvExportButton").onclick=()=>{
  const rows=[["Машина","Что","Дата","Пробег","Следующая дата","Следующий пробег","Статус","Сумма, ₸","Заметка"]];
  for(const i of [...state.reminders,...state.history]){
    const d=details(i,state.settings.vehicleSettings[i.vehicleName],today());
    const past=state.history.includes(i);
    rows.push([i.vehicleName,d.title,dateText(i.date),i.lastMileage,past?"":dateText(d.due),past?"":d.target,past?"История":d.text,i.cost,i.note]);
  }
  const quote=v=>'"'+String(v??"").replace(/^(?=\s*[=+@-])/,"'").replaceAll('"','""')+'"';
  download("car-reminders.csv","\ufeff"+rows.map(row=>row.map(quote).join(";")).join("\r\n"),"text/csv");
};
$("undo").onclick=()=>{
  if(confirm("Вернуть все данные до последнего изменения?")) commit(s=>Object.assign(s,normalize(read(key+"-previous"))));
};
$("importButton").onclick=()=>$("importInput").click();
$("importInput").onchange=async e=>{
  try {
    const file=e.target.files[0];
    if(!file)return;
    const data=JSON.parse(await file.text());
    const desktop=data.format==="car-reminder-desktop" || Array.isArray(data)&&data[0]?.due_date;
    if(desktop) {
      check(vehicle,"Сначала добавьте или выберите автомобиль.");
      if(!Array.isArray(data))check(data.version===1);
      const items=(Array.isArray(data)?data:data.reminders).map(i=>({
        kind:"fixed",title:i.kind,date:i.due_date.split(".").reverse().join("-"),note:i.note,vehicleName:vehicle
      }));
      if(confirm("Добавить сроки для «"+vehicle+"»?")) commit(s=>s.reminders.push(...items));
    } else {
      const restored=normalize(Array.isArray(data)?{reminders:data,settings:state.settings}:data);
      if(confirm("Заменить текущие данные копией?")) commit(s=>Object.assign(s,restored));
    }
    tab(false);
  }catch(e) {alert(e.message.includes("Сначала")?e.message:"Не удалось прочитать копию. Проверьте файл.");}
  finally {e.target.value="";}
};
function theme(dark){
  document.documentElement.classList.toggle("dark",dark);
  $("theme").textContent=dark?"Светлая тема":"Тёмная тема";
}
$("theme").onclick=()=>{
  const dark=!document.documentElement.classList.contains("dark");
  localStorage.setItem("car-theme",dark?"dark":"light");
  theme(dark);
};
theme(localStorage.getItem("car-theme")==="dark");
window.addEventListener("storage",e=>{
  if(e.key!==key)return;
  if(document.querySelector("dialog[open]")) {
    $("message").hidden=false;
    $("message").textContent="Данные изменились в другом окне. Обновите страницу.";
  } else location.reload();
});
render();
sync();
setInterval(()=>{render();if(revision===localStorage.getItem(key) && $("sync").textContent.includes("запустите"))sync()},60000);
