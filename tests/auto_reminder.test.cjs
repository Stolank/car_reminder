const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'auto_reminder.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const storage = new Map([['car-reminders-v1', '[{"id":"old","date":123}]']]);
const context = vm.createContext({localStorage: {getItem: key => storage.get(key) ?? null}});
vm.runInContext(script.match(/const STORAGE_KEY = .*;/)[0] + script.match(/const OLD_STORAGE_KEY = .*;/)[0]
  + script.slice(script.indexOf('function loadReminders()'), script.indexOf('function loadSettings()')), context);
assert.equal(context.loadReminders()[0].id, 'old');
storage.set('car-reminders-v2', '[]');
assert.equal(context.loadReminders().length, 0);
storage.set('car-reminders-v2', '[{"id":"new"}]');
assert.equal(context.loadReminders()[0].id, 'new');
console.log('PASS: legacy migration and empty reminder list');
