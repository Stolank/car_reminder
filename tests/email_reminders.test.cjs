const vm = require('node:vm');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rows = [[], ['Тест', '19.12.2026', '', 'demo-01'], ['ТО', '19.12.2026'], ['Масло', '20.12.2026']];
const props = new Map(), sent = [], triggers = [];
const sheet = {getDataRange: () => ({getValues: () => rows}),
  getRange: (r,c) => ({setValue: value => {rows[r-1][c-1]=value;}})};
let now = Date.UTC(2026,11,11,20);
class Clock extends Date { static now(){return now;} }
const context = vm.createContext({
  Date: Clock,
  Utilities: {formatDate: (d,tz) => d.toLocaleDateString('ru-RU',{timeZone:tz}), getUuid: require('node:crypto').randomUUID},
  Session: {getEffectiveUser: () => ({getEmail: () => 'test@example.invalid'})},
  LockService: {getScriptLock: () => ({waitLock(){},releaseLock(){}})},
  SpreadsheetApp: {flush(){},getActiveSpreadsheet: () => ({getSheetByName: () => sheet,getSpreadsheetTimeZone: () => 'Asia/Qyzylorda'})},
  PropertiesService: {getUserProperties: () => ({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
  MailApp: {sendEmail(...args){sent.push(args);}},
  ScriptApp: {getProjectTriggers:()=>triggers,newTrigger: name=>({
    timeBased(){return this;},atHour(h){assert.equal(h,9);return this;},everyDays(n){assert.equal(n,1);return this;},
    inTimezone(z){assert.equal(z,'Asia/Qyzylorda');return this;},create(){triggers.push({getHandlerFunction:()=>name});}
  })}
});
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','email_reminders.gs'),'utf8'),context);
context.enableDaily();context.enableDaily();
assert.equal(triggers.length,1);
context.checkReminders();context.checkReminders();
assert.equal(sent.length,1);
assert.match(sent[0][1],/ТО/);
assert.equal(rows[2][2],'19.12.2026');
rows[2][2]='';
context.checkReminders();
assert.equal(sent.length,1);
rows[2][1]='20.12.2026';
now+=86400000;
context.checkReminders();
assert.equal(sent.length,3);
assert.equal(rows[2][2],'20.12.2026');
console.log('PASS: 7 days, timezone, duplicate protection, changed date, single trigger, demo skipped');
