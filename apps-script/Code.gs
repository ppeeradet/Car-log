/**
 * car-log backend — ผูกกับ Google Sheet (Extensions > Apps Script)
 * ตั้งรหัสที่ Project Settings > Script properties: APP_KEY (ยาวอย่างน้อย 12 ตัว)
 */
var DUE_TAB = 'ครบกำหนด', CARS_TAB = 'รถ', ANALYSIS_TAB = 'วิเคราะห์';

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('APP_KEY');
    if (!key || key.length < 12) throw new Error('ยังไม่ได้ตั้ง APP_KEY (อย่างน้อย 12 ตัว) ใน Script properties');
    if (req.key !== key) { Utilities.sleep(1500); throw new Error('รหัสไม่ถูกต้อง'); }
    var actions = { load: load_, addFuel: addFuel_, addMaint: addMaint_, addVehicle: addVehicle_, renew: renew_, undo: undo_, saveSchedule: saveSchedule_, editCategory: editCategory_,
      updateFuel: updateFuel_, deleteFuel: deleteFuel_, updateMaint: updateMaint_, deleteMaint: deleteMaint_, deleteVehicle: deleteVehicle_ };
    if (!actions[req.action]) throw new Error('ไม่รู้จักคำสั่ง');
    if (req.action === 'load') {
      out = { ok: true, data: load_() };
    } else {
      var lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        var cache = CacheService.getScriptCache(), prev = req.id && cache.get(req.id);
        var result = prev ? JSON.parse(prev) : actions[req.action](req);
        if (req.id) cache.put(req.id, JSON.stringify(result || {}), 21600);
        SpreadsheetApp.flush();
        out = { ok: true, result: result, data: load_() };
      } finally { lock.releaseLock(); }
    }
  } catch (err) {
    out = { ok: false, error: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function sheet_(name) { var s = ss_().getSheetByName(name); if (!s) throw new Error('ไม่พบแท็บ ' + name); return s; }
function iso_(v) { return v instanceof Date ? Utilities.formatDate(v, ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : ''; }
function date_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) throw new Error('วันที่ไม่ถูกต้อง');
  return Utilities.parseDate(s, ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}
function num_(v, name, min) { var n = Number(v); if (!isFinite(n) || n < min) throw new Error(name + 'ไม่ถูกต้อง'); return n; }
/** กันข้อความถูกตีความเป็นสูตร */
function text_(v, max) { var s = String(v == null ? '' : v).slice(0, max || 300); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function table_(name, cols) {
  var s = sheet_(name), n = s.getLastRow() - 1;
  return n > 0 ? s.getRange(2, 1, n, cols).getValues() : [];
}
function cars_() {
  return table_(CARS_TAB, 8).filter(function (r) { return r[0]; }).map(function (r) {
    var engine = String(r[7] || (/ดีเซล|diesel/i.test(r[4]) ? 'ดีเซล' : 'เบนซิน'));
    return { name: String(r[0]), key: String(r[1]), fuelTab: String(r[2]), maintTab: String(r[3]), fuelType: String(r[4]), refStart: iso_(r[5]), refEnd: iso_(r[6]), engine: engine };
  });
}
function car_(key) {
  var c = cars_().filter(function (x) { return x.key === key; })[0];
  if (!c) throw new Error('ไม่พบรถ ' + key);
  return c;
}

function policyBlock_() {
  var s = sheet_(DUE_TAB), v = s.getRange(1, 1, s.getLastRow(), 6).getValues();
  for (var i = 0; i < v.length; i++) {
    if (v[i][0] === 'รถ' && v[i][1] === 'ความคุ้มครอง') {
      var rows = [], j = i + 1;
      for (; j < v.length && v[j][0] !== ''; j++) rows.push({ row: j + 1, v: v[j] });
      return { sheet: s, header: i + 1, rows: rows };
    }
  }
  throw new Error('ไม่พบตารางประกันและภาษี');
}

/** ตารางรอบของรถแต่ละคัน: หัวตาราง 'หมวดงาน' โดยชื่อรถอยู่เหนือขึ้นไป 2 แถว */
function dueBlocks_() {
  var s = sheet_(DUE_TAB), v = s.getRange(1, 1, s.getLastRow(), 10).getValues(), out = {};
  for (var i = 2; i < v.length; i++) {
    if (v[i][0] !== 'หมวดงาน') continue;
    var items = [];
    for (var j = i + 1; j < v.length && v[j][0] !== ''; j++) items.push({ cat: String(v[j][0]), km: Number(v[j][1]) || 0, months: Number(v[j][2]) || 0, src: String(v[j][9] || '') });
    out[String(v[i - 2][0])] = { head: i + 1, items: items };
  }
  return out;
}

function load_() {
  var dues = dueBlocks_();
  var vehicles = cars_().map(function (c) {
    var fuel = table_(c.fuelTab, 12).filter(function (r) { return r[0] instanceof Date; }).map(function (r) {
      return { d: iso_(r[0]), type: String(r[2] || ''), odo: Number(r[3]), l: Number(r[4]), thb: Number(r[5]), note: String(r[9] || ''), full: r[10] !== 'ไม่', missed: r[11] === 'ใช่' };
    });
    var maint = table_(c.maintTab, 7).filter(function (r) { return r[2] !== ''; }).map(function (r) {
      return { d: iso_(r[0]), odo: Number(r[1]) || 0, item: String(r[2]), cats: String(r[3]), cost: Number(r[4]) || 0, shop: String(r[5] || ''), note: String(r[6] || '') };
    });
    return { name: c.name, key: c.key, engine: c.engine, fuelType: c.fuelType, refStart: c.refStart, refEnd: c.refEnd, fuel: fuel, maint: maint, due: dues[c.name] ? dues[c.name].items : [] };
  });
  var policies = policyBlock_().rows.map(function (p) {
    return { car: String(p.v[0]), cover: String(p.v[1]), company: String(p.v[2]), thb: Number(p.v[3]) || 0, start: iso_(p.v[4]), end: iso_(p.v[5]) };
  });
  var warn = sheet_(DUE_TAB).getRange('A3:D3').getValues()[0];
  return {
    vehicles: vehicles, policies: policies,
    warnKm: Number(warn[1]) || 2000, warnDays: Number(warn[3]) || 60,
    compareStart: iso_(sheet_(ANALYSIS_TAB).getRange('B3').getValue()) || '2000-01-01'
  };
}

/** แถวที่ควรแทรก (เรียงตามวันที่ แล้วเลขไมล์) */
function position_(values, date, odo, odoCol) {
  var last = 1;
  for (var i = 0; i < values.length; i++) {
    if (values[i][0] === '' && values[i][2] === '') continue;
    var d = values[i][0];
    if (d instanceof Date && (d > date || (+d === +date && odo && Number(values[i][odoCol]) > odo))) return { before: i + 2 };
    last = i + 2;
  }
  return { after: last };
}
function insertRow_(s, pos) {
  if (pos.before) {
    // แทรกเหนือแถวข้อมูลแรกจะทำให้ช่วงสูตร (D2:D) เลื่อน จึงไม่อนุญาต
    if (pos.before === 2) throw new Error('วันที่เก่ากว่ารายการแรก ให้แก้ใน Sheet โดยตรง');
    s.insertRowBefore(pos.before); return pos.before;
  }
  // ต่อท้าย: เขียนลงแถวว่างถัดไป ไม่แทรกแถว เพื่อไม่ให้ช่วงสูตรเลื่อน
  if (pos.after >= s.getMaxRows()) s.insertRowsAfter(pos.after, 20);
  return pos.after + 1;
}
function fuelFormulas_(s, row) {
  if (!(s.getRange(row, 1).getValue() instanceof Date)) return;
  s.getRange(row, 2).setFormula('=YEAR(A' + row + ')');
  s.getRange(row, 7).setFormula('=F' + row + '/E' + row);
  if (row > 2) s.getRange(row, 8).setFormula('=D' + row + '-D' + (row - 1));
  else s.getRange(row, 8).clearContent();
}
/** กม./ลิตร แบบเต็มถังถึงเต็มถัง สำหรับแถว row */
function kml_(s, row) {
  var v = s.getRange(2, 1, row - 1, 12).getValues(), i = v.length - 1;
  if (i < 1 || v[i][10] === 'ไม่' || v[i][11] === 'ใช่') return '';
  var litres = Number(v[i][4]), j = i - 1;
  while (j >= 0 && v[j][10] === 'ไม่') { if (v[j][11] === 'ใช่') return ''; litres += Number(v[j][4]); j--; }
  if (j < 0) return '';
  var km = Number(v[i][3]) - Number(v[j][3]);
  return km > 0 && litres > 0 ? Math.round(km / litres * 100) / 100 : '';
}

function addFuel_(req) {
  var c = car_(req.car), s = sheet_(c.fuelTab);
  var date = date_(req.date), odo = num_(req.odo, 'เลขไมล์', 1), l = num_(req.liters, 'ลิตร', 0.1), thb = num_(req.thb, 'ยอดเงิน', 1);
  var n = Math.max(s.getLastRow() - 1, 0);
  var values = n ? s.getRange(2, 1, n, 4).getValues() : [];
  var row = insertRow_(s, position_(values, date, odo, 3));
  s.getRange(row, 1, 1, 12).setValues([[date, '', text_(req.fuelType || c.fuelType, 40), odo, l, thb, '', '', '', text_(req.note), req.full === false ? 'ไม่' : 'ใช่', req.missed ? 'ใช่' : '']]);
  s.getRange(row, 1).setNumberFormat('dd/mm/yyyy');
  s.getRange(row, 5, 1, 3).setNumberFormat('#,##0.00');
  fuelFormulas_(s, row);
  fuelFormulas_(s, row + 1);
  s.getRange(row, 9).setValue(kml_(s, row));
  return { type: 'fuel', car: c.key, date: req.date, odo: odo, thb: thb };
}

function addMaint_(req) {
  var c = car_(req.car), s = sheet_(c.maintTab);
  var date = date_(req.date), odo = req.odo ? num_(req.odo, 'เลขไมล์', 0) : '';
  var item = text_(req.item);
  if (!item) throw new Error('ยังไม่ได้ใส่รายการ');
  var cost = req.cost === '' || req.cost == null ? '' : num_(req.cost, 'ค่าใช้จ่าย', 0);
  var n = Math.max(s.getLastRow() - 1, 0);
  var values = n ? s.getRange(2, 1, n, 3).getValues() : [];
  var row = insertRow_(s, position_(values, date, odo, 1));
  s.getRange(row, 1, 1, 7).setValues([[date, odo, item, text_(req.cats), cost, text_(req.shop), text_(req.note, 1000)]]);
  s.getRange(row, 1).setNumberFormat('dd/mm/yyyy');
  return { type: 'maint', car: c.key, date: req.date, item: String(req.item), cost: cost };
}

/** ลบรายการที่เพิ่งเพิ่มจากแอป */
function undo_(req) {
  var t = req.target || {}, c = car_(t.car), fuel = t.type === 'fuel';
  var s = sheet_(fuel ? c.fuelTab : c.maintTab), v = table_(fuel ? c.fuelTab : c.maintTab, 7);
  for (var i = v.length - 1; i >= 0; i--) {
    var r = v[i];
    var hit = iso_(r[0]) === t.date && (fuel
      ? Number(r[3]) === t.odo && Number(r[5]) === t.thb
      : String(r[2]) === t.item && String(r[4]) === String(t.cost));
    if (hit) {
      s.deleteRow(i + 2);
      if (fuel) fuelFormulas_(s, i + 2);
      return { undone: true };
    }
  }
  throw new Error('ไม่พบรายการที่จะยกเลิก');
}

function renew_(req) {
  var c = car_(req.car), b = policyBlock_(), s = b.sheet;
  var cover = text_(req.cover);
  if (!cover) throw new Error('ยังไม่ได้เลือกประเภท');
  var values = [c.key, cover, text_(req.company), num_(req.thb, 'ยอดเงิน', 0), date_(req.start), date_(req.end)];
  var hit = b.rows.filter(function (p) { return p.v[0] === c.key && p.v[1] === cover; })[0];
  // เก็บงวดเดิมลงประวัติก่อนเขียนทับ แล้วเก็บงวดใหม่
  var hs = historyTab_();
  if (hit && hit.v[4] !== '' && historyRow_(hs, hit.v) === 0) saveHistory_(hs, hit.v);
  saveHistory_(hs, values);
  var row;
  if (hit) row = hit.row;
  else {
    // แทรกก่อนแถวสุดท้ายของตาราง เพื่อให้ช่วงสูตรขยายตาม
    row = b.rows[b.rows.length - 1].row;
    s.insertRowBefore(row);
  }
  s.getRange(row, 1, 1, 6).setValues([values]);
  s.getRange(row, 4).setNumberFormat('#,##0');
  s.getRange(row, 5, 1, 2).setNumberFormat('dd/mm/yyyy');
  s.getRange(row, 7).setFormula('=IF(F' + row + '="","",F' + row + '-TODAY())');
  s.getRange(row, 8).setFormula('=IF(F' + row + '="","ยังไม่มีข้อมูล",IF(F' + row + '<=TODAY(),"เลยกำหนด",IF(F' + row + '<=TODAY()+$D$3,"ใกล้ครบ","ปกติ")))');
  s.getRange(row, 9).clearContent();
  return { renewed: true };
}

function addVehicle_(req) {
  var name = String(req.name || '').replace(/[\[\]\*\?\/\\:']/g, '').trim().slice(0, 40);
  var key = String(req.shortName || '').replace(/[\[\]\*\?\/\\:'"]/g, '').trim().slice(0, 15);
  if (!name || !key) throw new Error('ใส่ชื่อรถและชื่อย่อ');
  var cars = cars_();
  if (cars.some(function (c) { return c.name === name || c.key === key; })) throw new Error('มีรถชื่อนี้แล้ว');
  var ss = ss_(), maintName = key + ' บำรุงรักษา';
  if (ss.getSheetByName(name) || ss.getSheetByName(maintName)) throw new Error('มีแท็บชื่อนี้แล้ว');
  var engine = req.engine === 'ดีเซล' ? 'ดีเซล' : 'เบนซิน';
  var items = cleanItems_(req.schedule || [{ cat: 'น้ำมันเครื่อง', km: 10000, months: 12 }]);

  var f = ss.insertSheet(name);
  f.appendRow(['วันที่', 'ปี (ค.ศ.)', 'ชนิดน้ำมัน', 'เลขไมล์ (กม.)', 'ลิตร', 'ค่าน้ำมัน (บาท)', 'บาท/ลิตร', 'ระยะจากครั้งก่อน (กม.)', 'กม./ลิตร', 'หมายเหตุ', 'เต็มถัง', 'ลืมจดครั้งก่อน']);
  var m = ss.insertSheet(maintName);
  m.appendRow(['วันที่', 'เลขไมล์ (กม.)', 'รายการ', 'หมวดงาน', 'ค่าใช้จ่าย (บาท)', 'ร้าน', 'หมายเหตุ']);
  [f, m].forEach(function (s) { s.setFrozenRows(1); s.getRange('1:1').setFontWeight('bold'); });

  addDueBlock_(name, f.getName(), m.getName(), items);
  sheet_(CARS_TAB).appendRow([name, key, name, maintName, text_(req.fuelType || (engine === 'ดีเซล' ? 'Diesel B7' : 'Gasohol95'), 40), '', '', engine]);
  return { added: key };
}

/** ตรวจรายการรอบที่ส่งมาจากแอป (ชื่อห้ามมีจุลภาค เพราะใช้คั่นหมวดงาน) */
function cleanItems_(list) {
  var seen = {}, out = [];
  (list || []).forEach(function (it) {
    var cat = String(it.cat || '').replace(/[,"\n]/g, ' ').trim().slice(0, 40);
    if (!cat || seen[cat]) return;
    seen[cat] = true;
    var n = function (v) { var x = Number(v); return isFinite(x) && x > 0 ? Math.round(x) : ''; };
    out.push({ cat: text_(cat, 40), km: n(it.km), months: n(it.months) });
  });
  if (!out.length) throw new Error('ต้องมีอย่างน้อย 1 รายการ');
  if (out.length > 60) throw new Error('รายการมากเกินไป');
  return out;
}

function writeDue_(s, head, maintTab, items, sources, skip) {
  var m = "'" + maintTab + "'", latest = '$B$' + (head - 1);
  items.forEach(function (it, i) {
    if (i < (skip || 0)) return;
    var r = head + 1 + i;
    var tag = 'ISNUMBER(SEARCH(", "&$A' + r + '&",",", "&' + m + '!$D$2:$D&","))';
    s.getRange(r, 1, 1, 3).setValues([[it.cat, it.km, it.months]]);
    s.getRange(r, 4, 1, 6).setFormulas([[
      '=IFERROR(1/(1/MAX(FILTER(' + m + '!$B$2:$B,' + tag + '))),"")',
      '=IFERROR(1/(1/MAX(FILTER(' + m + '!$A$2:$A,' + tag + '))),"")',
      '=IF(OR(B' + r + '="",D' + r + '=""),"",D' + r + '+B' + r + ')',
      '=IF(OR(C' + r + '="",E' + r + '=""),"",EDATE(E' + r + ',C' + r + '))',
      '=IF(F' + r + '="","",F' + r + '-' + latest + ')',
      '=IF(AND(B' + r + '="",C' + r + '=""),"ไม่ติดตาม",IF(SUMPRODUCT(--' + tag + ')=0,"ยังไม่มีข้อมูล",IF(OR(AND(H' + r + '<>"",N(H' + r + ')<=0),AND(G' + r + '<>"",N(G' + r + ')<=TODAY())),"เลยกำหนด",IF(OR(AND(H' + r + '<>"",N(H' + r + ')<=$B$3),AND(G' + r + '<>"",N(G' + r + ')<=TODAY()+$D$3)),"ใกล้ครบ","ปกติ"))))'
    ]]);
    s.getRange(r, 10).setValue((sources && sources[it.cat + '|' + it.km + '|' + it.months]) || 'กำหนดเองในแอป');
    s.getRange(r, 5).setNumberFormat('dd/mm/yyyy');
    s.getRange(r, 7).setNumberFormat('dd/mm/yyyy');
  });
}

function addDueBlock_(name, fuelTab, maintTab, items) {
  var s = sheet_(DUE_TAB), top = s.getLastRow() + 2, head = top + 2;
  var q = function (t) { return "'" + t + "'"; };
  s.getRange(top, 1).setValue(name).setFontWeight('bold');
  s.getRange(top + 1, 1, 1, 2).setValues([['เลขไมล์ล่าสุด', '']]);
  s.getRange(top + 1, 2).setFormula('=MAX(' + q(fuelTab) + '!D2:D,' + q(maintTab) + '!B2:B)');
  s.getRange(head, 1, 1, 10).setValues([['หมวดงาน', 'รอบ (กม.)', 'รอบ (เดือน)', 'ทำล่าสุด (กม.)', 'ทำล่าสุด (วันที่)', 'ครบที่ (กม.)', 'ครบวันที่', 'เหลือ (กม.)', 'สถานะ', 'ที่มาของรอบ']]).setFontWeight('bold');
  writeDue_(s, head, maintTab, items);
}

/** บันทึกตารางรอบของรถหนึ่งคัน (เพิ่ม ลบ แก้) */
function saveSchedule_(req) {
  var c = car_(req.car), block = dueBlocks_()[c.name];
  if (!block) throw new Error('ไม่พบตารางรอบของ ' + c.name);
  var s = sheet_(DUE_TAB), items = cleanItems_(req.items), old = block.items.length, sources = {};
  block.items.forEach(function (it) { sources[it.cat + '|' + (it.km || '') + '|' + (it.months || '')] = it.src; });
  var last = block.head + old;
  if (items.length > old) s.insertRowsAfter(last, items.length - old);
  else if (items.length < old) s.deleteRows(block.head + items.length + 1, old - items.length);
  writeDue_(s, block.head, c.maintTab, items, sources);
  return { saved: items.length };
}

/** จัดการหมวดงานของรถหนึ่งคัน: from ว่าง = เพิ่ม, to ว่าง = ลบ, มีทั้งคู่ = เปลี่ยนชื่อ (ชื่อซ้ำ = รวมหมวด) */
function editCategory_(req) {
  var clean = function (v) { return String(v || '').replace(/[,"\n]/g, ' ').trim().slice(0, 40); };
  var from = String(req.from || '').trim(), to = clean(req.to);
  if (!from && !to) throw new Error('ใส่ชื่อหมวด');
  if (from === to) return { changed: 0 };
  var c = car_(req.car), block = dueBlocks_()[c.name];
  if (!block) throw new Error('ไม่พบตารางรอบของ ' + c.name);
  var s = sheet_(DUE_TAB), names = block.items.map(function (it) { return it.cat.trim(); });
  var i = from ? names.indexOf(from) : -1, j = to ? names.indexOf(to) : -1;

  if (!from) {
    if (j >= 0) throw new Error('มีหมวดนี้แล้ว');
    var items = block.items.concat([{ cat: text_(to, 40), km: '', months: '' }]);
    s.insertRowsAfter(block.head + names.length, 1);
    writeDue_(s, block.head, c.maintTab, items, null, names.length);
    return { changed: 1 };
  }
  if (i >= 0) {
    if (to && j < 0) s.getRange(block.head + 1 + i, 1).setValue(text_(to, 40));
    else {
      if (names.length < 2) throw new Error('ตารางรอบต้องมีอย่างน้อย 1 รายการ');
      s.deleteRows(block.head + 1 + i, 1);
    }
  }
  // แก้ป้ายหมวดในประวัติ (ตัวรายการซ่อมยังอยู่ครบ)
  var m = sheet_(c.maintTab), changed = 0;
  table_(c.maintTab, 4).forEach(function (r, k) {
    var tags = String(r[3] || '').split(',').map(function (t) { return t.trim(); }).filter(String);
    if (tags.indexOf(from) < 0) return;
    var next = [];
    tags.forEach(function (t) { var n = t === from ? to : t; if (n && next.indexOf(n) < 0) next.push(n); });
    m.getRange(k + 2, 4).setValue(text_(next.join(', ')));
    changed++;
  });
  return { changed: changed };
}

/** หาแถวของรายการเดิมจากค่าที่แอปเห็นตอนกดแก้ (กันแก้ผิดแถวถ้า Sheet เปลี่ยนไปแล้ว) */
function findRow_(s, cols, test) {
  var n = s.getLastRow() - 1, v = n > 0 ? s.getRange(2, 1, n, cols).getValues() : [];
  for (var i = v.length - 1; i >= 0; i--) if (test(v[i])) return i + 2;
  throw new Error('ไม่พบรายการเดิม (อาจถูกแก้ไปแล้ว) กดโหลดข้อมูลใหม่');
}
function fuelRow_(s, old) {
  old = old || {};
  return findRow_(s, 6, function (r) {
    return iso_(r[0]) === old.d && Number(r[3]) === Number(old.odo) && Number(r[5]) === Number(old.thb) && Math.abs(Number(r[4]) - Number(old.l)) < 0.001;
  });
}
function maintRow_(s, old) {
  old = old || {};
  return findRow_(s, 5, function (r) {
    return iso_(r[0]) === (old.d || '') && String(r[2]) === old.item && (Number(r[1]) || 0) === (Number(old.odo) || 0) && (Number(r[4]) || 0) === (Number(old.cost) || 0);
  });
}
/** คำนวณคอลัมน์ กม./ลิตร ใหม่ เฉพาะช่วงเต็มถังรอบแถวที่แก้ */
function recalcKml_(s, row) {
  var last = s.getLastRow();
  if (last < 2) return;
  var full = s.getRange(2, 11, last - 1, 1).getValues().map(function (r) { return r[0] !== 'ไม่'; });
  var start = Math.min(row, last);
  while (start > 2 && !full[start - 3]) start--;
  var seen = 0;
  for (var r = start; r <= last && seen < 2; r++) {
    s.getRange(r, 9).setValue(full[r - 2] ? kml_(s, r) : '');
    if (full[r - 2] && r >= row) seen++;
  }
}
function updateFuel_(req) {
  var c = car_(req.car), s = sheet_(c.fuelTab), row = fuelRow_(s, req.old);
  var date = date_(req.date), odo = num_(req.odo, 'เลขไมล์', 1), l = num_(req.liters, 'ลิตร', 0.1), thb = num_(req.thb, 'ยอดเงิน', 1);
  var out = function (r, before) {
    if (r < 2 || r > s.getLastRow()) return false;
    var v = s.getRange(r, 1, 1, 4).getValues()[0];
    if (!(v[0] instanceof Date)) return false;
    return before ? (v[0] > date || Number(v[3]) >= odo) : (v[0] < date || Number(v[3]) <= odo);
  };
  if (out(row - 1, true) || out(row + 1, false)) throw new Error('วันที่หรือเลขไมล์ข้ามรายการข้างเคียง ถ้าจะย้ายลำดับ ให้ลบแล้วบันทึกใหม่');
  s.getRange(row, 1).setValue(date);
  s.getRange(row, 3, 1, 4).setValues([[text_(req.fuelType || c.fuelType, 40), odo, l, thb]]);
  s.getRange(row, 10, 1, 3).setValues([[text_(req.note), req.full === false ? 'ไม่' : 'ใช่', req.missed ? 'ใช่' : '']]);
  fuelFormulas_(s, row);
  fuelFormulas_(s, row + 1);
  recalcKml_(s, row);
  return { updated: true };
}
function deleteFuel_(req) {
  var c = car_(req.car), s = sheet_(c.fuelTab), row = fuelRow_(s, req.old);
  s.deleteRow(row);
  fuelFormulas_(s, row);
  recalcKml_(s, row);
  return { deleted: true };
}
function updateMaint_(req) {
  var c = car_(req.car), s = sheet_(c.maintTab), row = maintRow_(s, req.old);
  var date = date_(req.date), odo = req.odo ? num_(req.odo, 'เลขไมล์', 0) : '';
  var item = text_(req.item);
  if (!item) throw new Error('ยังไม่ได้ใส่รายการ');
  var cost = req.cost === '' || req.cost == null ? '' : num_(req.cost, 'ค่าใช้จ่าย', 0);
  s.getRange(row, 1, 1, 7).setValues([[date, odo, item, text_(req.cats), cost, text_(req.shop), text_(req.note, 1000)]]);
  return { updated: true };
}
function deleteMaint_(req) {
  var c = car_(req.car), s = sheet_(c.maintTab);
  s.deleteRow(maintRow_(s, req.old));
  return { deleted: true };
}

/** ลบรถออกจากแอป โดยเก็บข้อมูลไว้เป็นแท็บซ่อน (กู้คืนได้จาก Sheet) */
function deleteVehicle_(req) {
  var cars = cars_(), c = car_(req.car);
  if (cars.length < 2) throw new Error('ต้องมีรถอย่างน้อย 1 คัน');
  var mark = ' (ลบ ' + Utilities.formatDate(new Date(), ss_().getSpreadsheetTimeZone(), 'yyMMdd-HHmm') + ')';
  var ds = sheet_(DUE_TAB), block = dueBlocks_()[c.name];
  if (block) ds.getRange(block.head - 2, 1).setValue(c.name + mark);
  policyBlock_().rows.forEach(function (p) { if (p.v[0] === c.key) ds.getRange(p.row, 1).setValue(c.key + mark); });
  var hs = ss_().getSheetByName(HISTORY_TAB);
  if (hs) for (var r = 2; r <= hs.getLastRow(); r++) if (hs.getRange(r, 1).getValue() === c.key) hs.getRange(r, 1).setValue(c.key + mark);
  var cs = sheet_(CARS_TAB);
  cs.deleteRow(findRow_(cs, 2, function (r) { return String(r[1]) === c.key; }));
  [c.fuelTab, c.maintTab].forEach(function (name) {
    var t = sheet_(name);
    t.setName(name + mark);
    t.hideSheet();
  });
  return { removed: c.key };
}

/** ประวัติประกัน พ.ร.บ. ภาษี: หนึ่งงวด (รถ + ความคุ้มครอง + วันเริ่ม + วันสิ้นสุด) ต่อหนึ่งแถว */
var HISTORY_TAB = 'ประวัติต่ออายุ';
function historyTab_() {
  var s = ss_().getSheetByName(HISTORY_TAB);
  if (s) return s;
  s = ss_().insertSheet(HISTORY_TAB);
  s.appendRow(['รถ', 'ความคุ้มครอง', 'บริษัท', 'บาท', 'เริ่ม', 'สิ้นสุด', 'หมายเหตุ']);
  s.setFrozenRows(1);
  policyBlock_().rows.forEach(function (p) { if (p.v[4] !== '') saveHistory_(s, p.v); });
  return s;
}
function historyRow_(s, v) {
  var n = s.getLastRow() - 1, rows = n > 0 ? s.getRange(2, 1, n, 6).getValues() : [];
  for (var i = 0; i < rows.length; i++) {
    if (rows[i][0] === v[0] && rows[i][1] === v[1] && iso_(rows[i][4]) === iso_(v[4]) && iso_(rows[i][5]) === iso_(v[5])) return i + 2;
  }
  return 0;
}
/** บันทึกงวดเดิมซ้ำ = แก้ยอดของงวดนั้น ไม่เพิ่มแถว */
function saveHistory_(s, v) {
  var row = historyRow_(s, v) || s.getLastRow() + 1;
  s.getRange(row, 1, 1, 6).setValues([[v[0], v[1], v[2], v[3], v[4], v[5]]]);
  s.getRange(row, 4).setNumberFormat('#,##0');
  s.getRange(row, 5, 1, 2).setNumberFormat('dd/mm/yyyy');
}
