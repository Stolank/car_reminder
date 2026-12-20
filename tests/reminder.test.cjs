const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const elements = new Map();
function element() {
  return {
    value: '', dataset: {}, children: [], style: {}, handlers: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(name, fn) { this.handlers[name] = fn; },
    appendChild(child) { this.children.push(child); },
    querySelector() { return element(); },
    reset() {}, scrollIntoView() {}, focus() {},
  };
}
const storage = new Map();
const context = vm.createContext({
  console, Date, Math, JSON, Number, String, Object, Array, Set,
  window: {}, alert() {}, confirm: () => true,
  document: {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element, querySelectorAll: () => [],
  },
  localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  },
});
const html = fs.readFileSync(path.join(__dirname, '..', 'reminder_easy.html'), 'utf8');
vm.runInContext(html.match(/<script>\s*(const STORAGE_KEY[\s\S]*?)<\/script>/)[1], context);
const run = (source) => vm.runInContext(source, context);

async function main() {
  assert.equal(run('getNumber({value: ""})'), null);
  assert.equal(run('getNumber({value: "0"})'), 0);
  storage.set('car-reminders-v2', '[]');
  storage.set('car-reminders-v1', '[{"date":123}]');
  assert.equal(run('loadReminders().length'), 0);

  storage.set('car-reminder-settings-v1', JSON.stringify({
    vehicles: ['A', 'B'], vehicleName: 'A', currentMileage: '200616', avgDailyMileage: '14', warningKm: '0',
  }));
  run('loadSettings()');
  assert.equal(run('vehicleSettings.A.currentMileage'), '200616');
  assert.equal(run('vehicleSettings.B'), undefined);
  assert.equal(run('String(warningKmInput.value)'), '0');
  run(`reminders = [
    {id:'a',kind:'engine_oil',vehicleName:'A',lastDate:new Date(2025,4,3).getTime(),lastMileage:164957,intervalKm:6000},
    {id:'b',kind:'engine_oil',vehicleName:'B',lastDate:new Date(2025,4,3).getTime(),lastMileage:1000,intervalKm:6000}
  ]; vehicleSettings.B = {currentMileage:'1400',avgDailyMileage:'14',warningKm:'1000'};`);
  assert.equal(run('statusFor(reminders[0]).type'), 'overdue');
  assert.equal(run('statusFor(reminders[1]).type'), 'ok');
  assert.equal(run('daysUntil(estimateDate(reminders[1],getDetails(reminders[1])))'), 400);
  assert.equal(run('estimateDate(reminders[0],getDetails(reminders[0]))'), null);
  assert.equal(run('getDetails(reminders[0]).dueMileage'), 170957);
  assert.equal(run('findReminder("gearbox_oil")'), undefined);
  run('selectedVehicle = "C"');
  assert.equal(run('findReminder("engine_oil")'), undefined);
  run('selectedVehicle = "B"; loadVehicleInputs(); saveSettings(); clearForm(false)');
  assert.equal(run('vehicleSettings.A.currentMileage'), '200616');
  assert.equal(run('vehicleSettings.B.currentMileage'), '1400');
  assert.equal(run('String(warningKmInput.value)'), '1000');
  run('loadSettings()');
  assert.equal(run('selectedVehicle'), 'B');
  assert.equal(run('formatDate(getDetails({kind:"inspection",lastDate:new Date(2026,1,25).getTime(),lastMileage:""}).dueDate)'), '25.02.2027');

  run('downloadFile = (filename, content) => { globalThis.backup = JSON.parse(content); }');
  elements.get('exportButton').handlers.click();
  assert.equal(run('backup.settings.vehicleSettings.A.currentMileage'), '200616');
  const backup = run('JSON.stringify(backup)');
  run('reminders = []; vehicleSettings = Object.create(null)');
  elements.get('importInput').files = [{ text: async () => backup }];
  await elements.get('importInput').handlers.change();
  assert.equal(run('reminders.length'), 2);
  assert.equal(run('vehicleSettings.B.currentMileage'), '1400');
  elements.get('importInput').files = [{ text: async () => '[{"kind":"unknown","lastDate":123}]' }];
  await elements.get('importInput').handlers.change();
  assert.equal(run('reminders.length'), 2);
  elements.get('importInput').files = [{ text: async () => '[]' }];
  await elements.get('importInput').handlers.change();
  assert.equal(run('reminders.length'), 0);
  assert.equal(run('vehicleSettings.B.currentMileage'), '1400');
  console.log('PASS: mileage isolation, migration, date forecasts, service selection, persistence, full/legacy backup and invalid import');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
