/** @OnlyCurrentDoc */
const ZONE = 'Asia/Qyzylorda';

function enableDaily() {
  const triggers = ScriptApp.getProjectTriggers();
  if (!triggers.some(t => t.getHandlerFunction() === 'checkReminders')) {
    ScriptApp.newTrigger('checkReminders').timeBased().atHour(9).everyDays(1).inTimezone(ZONE).create();
  }
}

function checkReminders() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheetByName('Сроки');
    const rows = sheet.getDataRange().getValues();
    const target = Utilities.formatDate(new Date(Date.now() + 7 * 86400000), ZONE, 'dd.MM.yyyy');
    const recipient = Session.getEffectiveUser().getEmail();
    if (!recipient) throw Error('Адрес получателя недоступен');
    const props = PropertiesService.getUserProperties();
    const asDate = v => v instanceof Date ? Utilities.formatDate(v, book.getSpreadsheetTimeZone(), 'dd.MM.yyyy') : String(v).trim();
    rows.slice(1).forEach(([title, date, sent, id], i) => {
      if (!String(title).trim() || id === 'demo-01' || asDate(date) !== target || asDate(sent) === target) return;
      if (!id) {
        id = Utilities.getUuid();
        sheet.getRange(i + 2, 4).setValue(id);
        SpreadsheetApp.flush();
      }
      const key = 'mail:' + id + ':' + target;
      if (props.getProperty(key)) return;
      props.setProperty(key, 'pending');
      MailApp.sendEmail(recipient, 'Через 7 дней — ' + title, title + '\nСрок — ' + target + '\nОсталось 7 дней.');
      props.setProperty(key, 'sent');
      sheet.getRange(i + 2, 3).setValue(target);
    });
  } finally {
    lock.releaseLock();
  }
}
