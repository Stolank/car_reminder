"use strict";
const services = {
  inspection:["Техосмотр",0], insurance:["Страховка",0],
  engine_oil:["Масло в двигателе",6000], gearbox_oil:["Масло в АКПП",50000],
  spark_plugs:["Свечи",20000], air:["Воздушный фильтр",null],
  cabin:["Салонный фильтр",null], coolant:["Антифриз",null],
  brake:["Тормозная жидкость",null], custom:["Другое по пробегу",null],
  fixed:["Точная дата",0]
};
const byKm = kind => services[kind][1] !== 0;
const dayKey = date => [date.getFullYear(),date.getMonth()+1,date.getDate()].map(x=>String(x).padStart(2,"0")).join("-");
const localDate = key => new Date(key+"T00:00:00");
const days = (a,b) => Math.round((localDate(b)-localDate(a))/86400000);
function plus(key,n) {
  const d=localDate(key);
  d.setDate(d.getDate()+n);
  return dayKey(d);
}
const validDay = key => /^\d{4}-\d\d-\d\d$/.test(key) && dayKey(localDate(key))===key;
const num = x => x==null || x==="" ? null : Number(x);
const check = (condition,reason="Проверьте формат резервной копии.") => {
  if (!condition) throw Error(reason);
};
function average(car) {
  const rows=car.readings || [];
  if (car.auto && rows.length>1) {
    const first=rows[0], last=rows.at(-1);
    return (last.km-first.km)/days(first.date,last.date);
  }
  return num(car.avgDailyMileage) ?? 14;
}
function mileageToday(car,today) {
  const actual=num(car.currentMileage);
  const last=car.readings?.at(-1);
  if(actual===null || !last || last.km!==actual) return actual;
  return actual+Math.floor(Math.max(0,days(last.date,today))*average(car));
}
function record(car,date,km,today) {
  check(validDay(date) && date<=today,"Проверьте дату показания.");
  const rows=car.readings || [];
  const last=rows.at(-1);
  check(!last || date>=last.date,"Дата раньше последнего показания.");
  const previous=rows.filter(r=>r.date!==date);
  check(km >= (previous.at(-1)?.km ?? 0),"Пробег меньше показания за предыдущий день.");
  return {...car,currentMileage:km,readings:[...previous,{date,km}]};
}
function details(item,car,today) {
  const title=item.title || services[item.kind][0];
  const km=byKm(item.kind);
  let due, left, target, projected=false, limit=30;
  if (km) {
    target=Number(item.lastMileage)+Number(item.intervalKm);
    limit=num(car.warningKm) ?? 1000;
    const current=num(car.currentMileage);
    if (current===null || current<item.lastMileage)
      return {title,target,type:"unknown",text:"Уточните пробег"};
    const estimate=mileageToday(car,today);
    projected=estimate>current;
    left=target-estimate;
    const speed=average(car);
    if (speed>0 && left>0) {
      const n=Math.ceil((target-current)/speed);
      if (n<2900000) due=plus(car.readings?.at(-1)?.date || today,n);
    }
  } else {
    const d=localDate(item.date);
    if (item.kind!=="fixed") {
      const month=d.getMonth();
      d.setFullYear(d.getFullYear()+1);
      if (month!==d.getMonth()) d.setDate(0);
    }
    due=item.nextDate || dayKey(d);
    left=days(today,due);
  }
  const type=left<=0?"late":left<=limit?"soon":"ok";
  let text=left===0?"Уже пора":(left<0?"Сверх срока ":"")+Math.abs(left)+(km?" км":" дн.");
  if(projected)
    text="По расчёту "+(left>0?"осталось ":left<0?"превышение ":"")+(left===0?"пора менять":Math.abs(left)+" км");
  return {title,due,target,left,type,text,projected};
}
function normalize(source) {
  const input=Array.isArray(source)?{reminders:source}:source;
  check(input && Array.isArray(input.reminders));
  check(input.version==null || [2,3].includes(input.version));
  const settings=input.settings || {};
  const cars=Object.create(null);
  function add(name) {
    check(typeof name==="string" && name.trim());
    if (cars[name]) return;
    const car=Object.hasOwn(settings.vehicleSettings || {},name)?settings.vehicleSettings[name]:{};
    check(car && typeof car==="object" && !Array.isArray(car));
    for (const field of ["currentMileage","avgDailyMileage","warningKm"])
      check(num(car[field])===null || (Number.isFinite(num(car[field])) && num(car[field])>=0));
    const rows=car.readings ?? [];
    check(Array.isArray(rows) && rows.every((r,i)=>validDay(r.date) && Number.isSafeInteger(r.km) && r.km>=0 &&
      (!i || (rows[i-1].date<r.date && rows[i-1].km<=r.km))));
    cars[name]={...car,readings:rows};
  }
  check(Array.isArray(settings.vehicles ?? []));
  (settings.vehicles || []).forEach(add);
  if (settings.vehicleName) add(settings.vehicleName);
  const ids=new Set();
  function parse(item) {
    check(item && Object.hasOwn(services,item.kind));
    const vehicleName=item.vehicleName || "Без названия";
    add(vehicleName);
    const date=item.date || dayKey(new Date(item.lastDate));
    check(validDay(date) && (item.date || item.lastDate!=null));
    if(item.nextDate!=null) check(["inspection","insurance"].includes(item.kind) &&
      validDay(item.nextDate) && item.nextDate>=date,"Проверьте следующий срок.");
    if (byKm(item.kind)) check(Number.isSafeInteger(num(item.lastMileage)) && item.lastMileage>=0 &&
      Number.isSafeInteger(num(item.intervalKm)) && item.intervalKm>0);
    if (["custom","fixed"].includes(item.kind)) check(typeof item.title==="string" && item.title.trim());
    check(Number.isFinite(Number(item.cost ?? 0)) && Number(item.cost ?? 0)>=0);
    const id=typeof item.id==="string" && /^[a-zA-Z0-9-]+$/.test(item.id) && !ids.has(item.id)?item.id:crypto.randomUUID();
    ids.add(id);
    return {...item,id,vehicleName,date,cost:Number(item.cost ?? 0)};
  }
  const reminders=input.reminders.map(parse);
  const history=(input.history || []).map(parse);
  const vehicleName=settings.vehicleName || Object.keys(cars)[0] || "";
  if (!settings.vehicleSettings && vehicleName)
    Object.assign(cars[vehicleName],{currentMileage:settings.currentMileage,avgDailyMileage:settings.avgDailyMileage,warningKm:settings.warningKm});
  const sequence=Number.isSafeInteger(input.sequence) && input.sequence>=0 ? input.sequence : 0;
  return {version:3,sequence,settings:{vehicleName,vehicles:Object.keys(cars),vehicleSettings:cars},reminders,history,notify:input.notify!==false};
}
if (typeof module!=="undefined") module.exports={normalize,record,details,average,dayKey,validDay,mileageToday};
