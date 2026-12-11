(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
const th = iso => iso ? iso.split('-').reverse().join('/') : '–';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('carlog.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('carlog.' + k, JSON.stringify(v)); } catch {} }
};
const VERSION = '17';
const THEMES = [['light', 'สว่าง'], ['dark', 'มืด'], ['auto', 'ตามเครื่อง']];
const theme = () => store.get('theme') || 'light';
document.documentElement.dataset.theme = theme();
const FUELS = {
  'เบนซิน': ['Gasohol95', 'Gasohol91', 'E20', 'E85', 'เบนซิน95', 'Gasohol95 พรีเมียม'],
  'ดีเซล': ['Diesel B7', 'Diesel B20', 'Diesel พรีเมียม']
};
const OTHER = 'อื่นๆ';
// ตารางรอบเริ่มต้นตอนเพิ่มรถ [รายการ, กม., เดือน] — เป็นค่าเสนอ ควรเทียบกับคู่มือรถ
const TEMPLATE = {
  'เบนซิน': [['น้ำมันเครื่อง', 10000, 12], ['กรองอากาศ', 20000], ['กรองแอร์', 10000], ['กรองเชื้อเพลิง', 80000], ['หัวเทียน', 40000], ['น้ำมันเกียร์', 40000], ['น้ำมันเบรก', 40000, 24], ['น้ำยาหล่อเย็น', 100000], ['สายพาน', 60000, 48], ['ผ้าเบรก', 40000], ['สลับยาง', 10000], ['เปลี่ยนยาง', 0, 60], ['แบตเตอรี่', 0, 24], ['ใบปัดน้ำฝน', 0, 12]],
  'ดีเซล': [['น้ำมันเครื่อง', 10000, 12], ['กรองอากาศ', 20000, 24], ['กรองเชื้อเพลิง', 20000, 24], ['น้ำมันเกียร์', 40000, 24], ['น้ำมันเฟืองท้าย', 40000, 24], ['น้ำมันพวงมาลัย', 40000, 24], ['น้ำมันเบรก', 0, 24], ['น้ำมันคลัตช์', 0, 24], ['น้ำยาหล่อเย็น', 40000, 24], ['อัดจารบี', 10000, 12], ['สายพาน', 60000, 48], ['ผ้าเบรก', 40000], ['สลับยาง', 10000], ['เปลี่ยนยาง', 0, 60], ['แบตเตอรี่', 0, 24], ['ใบปัดน้ำฝน', 0, 12]]
};
const template = e => TEMPLATE[e].map(([cat, km, months]) => ({ cat, km: km || 0, months: months || 0 }));
const STATUS = { over: 'เลยกำหนด', soon: 'ใกล้ครบ', ok: 'ปกติ', none: 'ยังไม่มีข้อมูล', off: 'ไม่ติดตาม' };
const uniq = a => [...new Set(a.filter(Boolean))];
const options = (list, sel) => list.map(c => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('');
const every = x => [x.km ? nf(x.km) + ' กม.' : '', x.months ? x.months + ' เดือน' : ''].filter(Boolean).join(' / ');
const phones = s => esc(s).replace(/0\d{1,2}-?\d{6,7}/g, m => `<a href="tel:${m.replace(/-/g, '')}">${m}</a>`);
const S = { cfg: store.get('cfg'), data: store.get('data'), car: store.get('car'), mode: store.get('mode') || 'price', tab: 'fuel', busy: false, edit: false, period: '', sumY: 0, manage: false, editing: null, shown: 5, segs: 10 };

async function api(action, body = {}) {
  const res = await fetch(S.cfg.url, { method: 'POST', body: JSON.stringify({ key: S.cfg.key, action, ...body }) });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error);
  if (out.data) { S.data = out.data; store.set('data', out.data); }
  return out;
}
const car = () => S.data.vehicles.find(v => v.key === S.car) || S.data.vehicles[0];

function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button id="undo">ยกเลิก</button>' : '<button id="close">ปิด</button>');
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, undo ? 12000 : 6000);
  $('#close')?.addEventListener('click', () => { t.hidden = true; });
  $('#undo')?.addEventListener('click', async () => {
    t.hidden = true;
    try { await api('undo', { target: undo, id: crypto.randomUUID() }); render(); toast('ยกเลิกแล้ว'); } catch (e) { toast(e.message); }
  });
}

// ส่งข้อมูลจากฟอร์ม (ใช้ id เดิมเมื่อกดซ้ำหลังเน็ตหลุด กันบันทึกซ้อน)
async function submit(form, action, body, done) {
  if (S.busy) return;
  const btn = form.querySelector('.primary'), label = btn.textContent;
  S.busy = true; btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
  const sig = JSON.stringify([action, body]);
  if (form.sig !== sig) { form.sig = sig; form.rid = crypto.randomUUID(); }
  try { const out = await api(action, { ...body, id: form.rid }); done(out.result); }
  catch (e) { toast('บันทึกไม่สำเร็จ: ' + e.message); btn.disabled = false; btn.textContent = label; }
  S.busy = false;
}

// แก้/ลบรายการย้อนหลัง
function viewEdit() {
  const v = car(), { type, old } = S.editing, fuel = type === 'fuel';
  const types = uniq([old.type, v.fuelType, ...(FUELS[v.engine] || []), ...v.fuel.map(r => r.type)]);
  const input = (id, label, value, mode) => `<div><label for="${id}">${label}</label><input id="${id}" ${mode ? `inputmode="${mode}"` : ''} value="${esc(value)}"></div>`;
  $('#view').innerHTML = `<form class="card" id="f" novalidate><h2>แก้ไข${fuel ? 'การเติมน้ำมัน' : 'รายการซ่อม'} · ${esc(v.name)}</h2>
  <label for="date">วันที่</label><input type="date" id="date" value="${old.d}" max="${today()}">
  ${fuel ? `${input('odo', 'เลขไมล์', old.odo, 'numeric')}
    <div class="row">${input('liters', 'ลิตร', old.l, 'decimal')}${input('thb', 'ยอดเงิน (บาท)', old.thb, 'decimal')}</div>
    <label for="type">ชนิดน้ำมัน</label><select id="type">${options(types, old.type)}</select>
    <label class="check"><input type="checkbox" id="full" ${old.full === false ? '' : 'checked'}> เติมเต็มถัง</label>
    <label class="check"><input type="checkbox" id="missed" ${old.missed ? 'checked' : ''}> ลืมจดการเติมครั้งก่อน</label>
    <label for="note">หมายเหตุ</label><input id="note" value="${esc(old.note || '')}">`
  : `<label for="item">รายการ</label><input id="item" value="${esc(old.item)}">
    <label for="cats">หมวด (คั่นด้วย , )</label><input id="cats" value="${esc(old.cats)}">
    <div class="row">${input('odo', 'เลขไมล์', old.odo || '', 'numeric')}${input('cost', 'ค่าใช้จ่าย (บาท)', old.cost || '', 'decimal')}</div>
    <label for="shop">ร้าน</label><input id="shop" value="${esc(old.shop || '')}">
    <label for="note">รายละเอียด</label><textarea id="note" rows="3">${esc(old.note || '')}</textarea>`}
  <button class="primary">บันทึกการแก้ไข</button>
  <div class="row" style="margin-top:10px"><button type="button" id="cancel">ยกเลิก</button><button type="button" id="remove">🗑 ลบรายการนี้</button></div></form>`;
  const close = msg => { S.editing = null; render(); scrollTo(0, 0); if (msg) toast(msg); };
  const send = async (action, body, msg) => {
    if (S.busy) return;
    S.busy = true;
    try { await api(action, { car: v.key, old, ...body, id: crypto.randomUUID() }); close(msg); }
    catch (e) { toast(e.message === 'ไม่รู้จักคำสั่ง' ? 'ต้องอัปเดต Apps Script เป็นเวอร์ชันใหม่ก่อน' : 'บันทึกไม่สำเร็จ: ' + e.message); }
    S.busy = false;
  };
  const num = id => $('#' + id).value.replace(/,/g, '').trim();
  $('#cancel').onclick = () => close();
  $('#remove').onclick = e => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'ยืนยันลบ (กู้คืนในแอปไม่ได้)'; e.target.style.color = 'var(--bad)'; return; }
    send(fuel ? 'deleteFuel' : 'deleteMaint', {}, 'ลบรายการแล้ว');
  };
  $('#f').onsubmit = e => {
    e.preventDefault();
    const date = $('#date').value;
    if (!date) return toast('ใส่วันที่');
    if (fuel) {
      if (!(num('odo') > 0 && num('liters') > 0 && num('thb') > 0)) return toast('ใส่เลขไมล์ ลิตร และยอดเงินให้ครบ');
      send('updateFuel', { date, odo: num('odo'), liters: num('liters'), thb: num('thb'), fuelType: $('#type').value, full: $('#full').checked, missed: $('#missed').checked, note: $('#note').value }, 'แก้ไขแล้ว');
    } else {
      if (!$('#item').value.trim()) return toast('พิมพ์รายการ');
      send('updateMaint', { date, odo: num('odo'), item: $('#item').value.trim(), cats: $('#cats').value.split(',').map(c => c.trim()).filter(Boolean).join(', '), cost: num('cost'), shop: $('#shop').value, note: $('#note').value }, 'แก้ไขแล้ว');
    }
  };
}

function render() {
  const ready = S.cfg && S.data;
  $('#cars').innerHTML = !ready ? '' : S.data.vehicles.map(v => `<button class="chip" data-car="${esc(v.key)}" aria-pressed="${v.key === car().key && S.tab !== 'settings'}">${esc(v.name)}</button>`).join('') + '<button class="chip" data-tab="settings" aria-label="เพิ่มรถและตั้งค่า">＋ ⚙</button>';
  $('#nav').innerHTML = !ready ? '' : [['fuel', '⛽ น้ำมัน'], ['maint', '🔧 บันทึกซ่อม'], ['table', '📋 ตารางบำรุง'], ['sum', '📊 สรุป']].map(([k, n]) => `<button data-tab="${k}" aria-pressed="${S.tab === k}">${n}</button>`).join('');
  if (!S.cfg) return setup();
  if (!S.data) { $('#view').innerHTML = '<div class="card">กำลังโหลดข้อมูล…</div>'; return; }
  if (S.editing) return viewEdit();
  ({ fuel: viewFuel, maint: viewMaint, table: viewTable, sum: viewSum, settings: viewSettings })[S.tab]();
}

function setup() {
  $('#view').innerHTML = `<form class="card" id="f"><h2>ตั้งค่าครั้งแรก</h2>
  <label for="url">ลิงก์ Web app จาก Apps Script</label><input id="url" name="username" type="text" inputmode="url" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required placeholder="https://script.google.com/macros/s/…/exec">
  <label for="key">รหัส (APP_KEY)</label><input id="key" name="password" type="password" autocomplete="current-password" required>
  <button class="primary">เชื่อมต่อ</button><div class="hint">เก็บไว้ในเครื่องนี้ ถ้ามือถือถามให้บันทึกรหัสผ่าน กดบันทึกได้ เครื่องใหม่จะเติมให้</div></form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const url = $('#url').value.trim();
    if (!/^https:\/\/script\.google\.com\//.test(url)) return toast('ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/');
    S.cfg = { url, key: $('#key').value };
    try { await api('load'); store.set('cfg', S.cfg); render(); }
    catch (err) { S.cfg = null; toast('เชื่อมต่อไม่ได้: ' + err.message); }
  };
}

function alerts(v) {
  const t = today();
  const items = Calc.due(v, t, S.data.warnKm, S.data.warnDays).filter(x => x.status === 'over' || x.status === 'soon')
    .map(x => ({ status: x.status, name: x.cat, text: x.remKm !== null && (x.status === 'over' ? x.remKm <= 0 : x.remKm <= S.data.warnKm) ? (x.remKm <= 0 ? `เลย ${nf(-x.remKm)} กม.` : `อีก ${nf(x.remKm)} กม.`) : `ครบ ${th(x.dueDate)}` }));
  S.data.policies.filter(p => p.car === v.key && p.end).forEach(p => {
    const left = Calc.days(t, p.end);
    if (left <= S.data.warnDays) items.push({ status: left <= 0 ? 'over' : 'soon', name: p.cover, text: left <= 0 ? `หมดอายุ ${th(p.end)}` : `อีก ${left} วัน` });
  });
  return items.sort((a, b) => (a.status === 'over' ? 0 : 1) - (b.status === 'over' ? 0 : 1));
}
const list = items => `<ul>${items.map(x => `<li><span>${esc(x.name)}</span><span class="tag ${x.status}">${esc(x.text)}</span></li>`).join('')}</ul>`;

function viewFuel() {
  const v = car(), last = v.fuel[v.fuel.length - 1], al = alerts(v), byPrice = S.mode === 'price';
  const base = FUELS[v.engine] || FUELS['เบนซิน'];
  const lastPrice = [...v.fuel].reverse().find(r => r.l > 0), defType = last && last.type || v.fuelType;
  const types = uniq([defType, v.fuelType, ...base, ...v.fuel.map(r => r.type).filter(t => t !== 'เบนซิน' && t !== 'ดีเซล')]);
  $('#view').innerHTML = `<form class="card" id="f" novalidate>
  <label for="odo">เลขไมล์</label><input class="big" id="odo" inputmode="numeric" placeholder="${last ? 'ครั้งก่อน ' + nf(last.odo) : ''}">
  <div class="seg" id="mode"><button type="button" data-mode="price" aria-pressed="${byPrice}">กรอกราคา/ลิตร</button><button type="button" data-mode="litres" aria-pressed="${!byPrice}">กรอกจำนวนลิตร</button></div>
  <div class="row"><div><label for="x">${byPrice ? 'ราคาต่อลิตร' : 'จำนวนลิตร'}</label><input class="big" id="x" inputmode="decimal"${byPrice && lastPrice ? ` value="${(lastPrice.thb / lastPrice.l).toFixed(2)}"` : ''}></div><div><label for="thb">ยอดเงิน (บาท)</label><input class="big" id="thb" inputmode="decimal"></div></div>
  <div class="result"><span>${byPrice ? 'จำนวนลิตร (คำนวณ)' : 'ราคาต่อลิตร (คำนวณ)'}</span><b id="calc">–</b></div>
  <div class="hint" id="hint"></div>
  <label for="type">ชนิดน้ำมัน</label><select id="type">${options([...types, OTHER], defType)}</select>
  <input id="typeOther" hidden placeholder="พิมพ์ชนิดน้ำมัน" maxlength="40" style="margin-top:6px">
  <label class="check"><input type="checkbox" id="full" checked> เติมเต็มถัง</label>
  <details><summary>วันที่ / ลืมจด / หมายเหตุ</summary>
    <label for="date">วันที่</label><input type="date" id="date" value="${today()}" max="${today()}">
    <label class="check"><input type="checkbox" id="missed"> ลืมจดการเติมครั้งก่อน</label>
    <label for="note">หมายเหตุ</label><input id="note"></details>
  <div class="alert over" id="warn" role="alert" hidden></div>
  <button class="primary">บันทึก</button><button type="button" id="fix" hidden style="width:100%;margin-top:8px">แก้ไข</button></form>
  ${al.length ? `<div class="card"><h2>ใกล้ครบ / เลยกำหนด</h2>${list(al)}</div>` : ''}
  ${last ? `<div class="card"><h2>ล่าสุด</h2><div class="hint">แตะรายการเพื่อแก้ไขหรือลบ</div><ul id="fuelList">${v.fuel.slice(-S.shown).reverse().map((r, i) => `<li class="tap" tabindex="0" role="button" data-i="${v.fuel.length - 1 - i}"><span>${th(r.d)}<br><small>${nf(r.odo)} กม. · ${esc(r.type)}</small></span><span>${nf(r.thb)} บาท<br><small>${nf(r.l, 2)} ลิตร · ${nf(r.thb / r.l, 2)}/ลิตร${r.full === false ? ' · ไม่เต็มถัง' : ''}</small></span></li>`).join('')}</ul>${v.fuel.length > S.shown ? '<button type="button" class="link" id="more">ดูรายการเก่ากว่านี้</button>' : ''}</div>` : ''}`;
  const open = e => { const li = e.target.closest('li.tap'); if (!li) return; S.editing = { type: 'fuel', old: v.fuel[li.dataset.i] }; render(); scrollTo(0, 0); };
  if (last) { $('#fuelList').onclick = open; $('#fuelList').onkeydown = e => { if (e.key === 'Enter') open(e); }; }
  if ($('#more')) $('#more').onclick = () => { const y = scrollY; S.shown += 30; viewFuel(); scrollTo(0, y); };
  const val = id => parseFloat($('#' + id).value.replace(/,/g, ''));
  const type = () => $('#type').value === OTHER ? $('#typeOther').value.trim() : $('#type').value;
  const litres = () => byPrice ? Math.round(val('thb') / val('x') * 1000) / 1000 : val('x');
  const price = () => byPrice ? val('x') : val('thb') / val('x');
  let armed = '';
  const update = () => {
    $('#typeOther').hidden = $('#type').value !== OTHER;
    const odo = val('odo'), l = litres(), ok = val('x') > 0 && val('thb') > 0, parts = [];
    $('#calc').textContent = ok ? (byPrice ? nf(l, 2) + ' ลิตร' : nf(price(), 2) + ' บาท') : '–';
    if (last && odo > last.odo) {
      parts.push(`วิ่ง ${nf(odo - last.odo)} กม.`);
      if (ok && $('#full').checked && !$('#missed').checked && last.full !== false) parts.push(`${nf((odo - last.odo) / l, 2)} กม./ลิตร`);
    }
    $('#hint').textContent = parts.join(' · ');
    armed = ''; $('#warn').hidden = true; $('#fix').hidden = true; $('#f .primary').textContent = 'บันทึก';
  };
  update();
  $('#f').oninput = update;
  $('#type').onchange = update;
  $('#fix').onclick = () => { const id = $('#fix').dataset.go || 'x'; update(); $('#' + id).focus(); $('#' + id).select(); };
  $('#mode').onclick = e => {
    const m = e.target.dataset.mode; if (!m || m === S.mode) return;
    const keep = ['odo', 'thb', 'note', 'date'].map(id => [id, $('#' + id).value]);
    S.mode = m; store.set('mode', m); viewFuel();
    keep.forEach(([id, x]) => { $('#' + id).value = x; });
    $('#f').dispatchEvent(new Event('input'));
  };
  $('#f').onsubmit = e => {
    e.preventDefault();
    const odo = val('odo'), l = litres(), thb = val('thb'), date = $('#date').value;
    if (!(odo > 0 && val('x') > 0 && thb > 0 && date)) return toast(`ใส่เลขไมล์ ${byPrice ? 'ราคาต่อลิตร' : 'จำนวนลิตร'} และยอดเงินให้ครบ`);
    if (!type()) return toast('พิมพ์ชนิดน้ำมัน');
    const w = [];
    if (last && date >= last.d && odo <= last.odo) w.push(`เลขไมล์ ${nf(odo)} น้อยกว่าหรือเท่ากับครั้งก่อน (${nf(last.odo)})`);
    const lim = Calc.odoLimit(v);
    if (last && odo - last.odo > lim) w.push(`ระยะ ${nf(odo - last.odo)} กม. มากกว่า ${nf(lim)} กม. (ไกลสุดที่เคยวิ่งต่อถัง) ลืมจดครั้งก่อนหรือไม่`);
    if (price() < 15 || price() > 80) w.push(`ราคา ${nf(price(), 2)} บาท/ลิตร ผิดปกติ`);
    else {
      // เทียบกับราคาครั้งก่อนของชนิดเดียวกัน ต่างเกิน 5% ให้ยืนยัน (ไม่เคยเติมชนิดนี้ = ไม่เทียบ)
      const same = [...v.fuel].reverse().find(r => r.type === type() && r.l > 0);
      if (same) {
        const ref = same.thb / same.l, diff = (price() - ref) / ref;
        if (Math.abs(diff) > 0.05) w.push(`ราคา ${nf(price(), 2)} ต่างจากครั้งก่อนของ ${type()} (${nf(ref, 2)}) ${diff > 0 ? 'เพิ่ม' : 'ลด'} ${nf(Math.abs(diff) * 100, 1)}%`);
      }
    }
    const sig = [odo, l, thb, date].join();
    if (w.length && armed !== sig) { armed = sig; $('#warn').textContent = w.join(' · '); $('#warn').hidden = false; $('#fix').hidden = false; $('#fix').dataset.go = /^(เลขไมล์|ระยะ)/.test(w[0]) ? 'odo' : 'x'; $('#f .primary').textContent = 'ถูกต้องแล้ว บันทึกเลย'; return; }
    submit($('#f'), 'addFuel', { car: v.key, date, odo, liters: l, thb, fuelType: type(), full: $('#full').checked, missed: $('#missed').checked, note: $('#note').value }, res => {
      render();
      const seg = Calc.segments(car()).pop();
      toast(seg && seg.d === date ? `บันทึกแล้ว · ${nf(seg.kml, 2)} กม./ลิตร` : 'บันทึกแล้ว', res);
    });
  };
}

function viewCats() {
  const v = car(), planned = Object.fromEntries(v.due.map(x => [x.cat, x]));
  const used = c => v.maint.filter(x => Calc.tags(x).includes(c)).length;
  const cats = uniq([...v.due.map(x => x.cat), ...v.maint.flatMap(Calc.tags)]);
  $('#view').innerHTML = `<div class="card"><h2>จัดการหมวดของ ${esc(v.name)}</h2>
  <div class="row"><input id="newName" placeholder="ชื่อหมวดใหม่" maxlength="40"><button type="button" id="add" style="flex:0 0 auto">＋ เพิ่ม</button></div>
  <div class="hint">ลบหรือเปลี่ยนชื่อหมวด รายการซ่อมเดิมยังอยู่ครบ · เปลี่ยนเป็นชื่อที่มีอยู่แล้ว = รวมหมวด</div>
  <ul id="catList">${cats.map((c, i) => `<li data-i="${i}"><span>${esc(c)}<br><small>ประวัติ ${used(c)} รายการ · ${planned[c] && every(planned[c]) ? 'ทุก ' + every(planned[c]) : 'ไม่เตือนรอบ'}</small></span><span class="acts"><button type="button" class="ren" aria-label="เปลี่ยนชื่อ ${esc(c)}">✏️</button><button type="button" class="del" aria-label="ลบ ${esc(c)}">✕</button></span></li>`).join('')}</ul>
  <button type="button" class="link" id="done">← กลับไปบันทึกซ่อม</button></div>`;
  const send = async (from, to, msg) => {
    if (S.busy) return;
    S.busy = true;
    try { await api('editCategory', { car: v.key, from, to, id: crypto.randomUUID() }); const y = scrollY; render(); scrollTo(0, y); toast(msg); }
    catch (e) { toast(e.message === 'ไม่รู้จักคำสั่ง' ? 'ต้องอัปเดต Apps Script เป็นเวอร์ชันใหม่ก่อน' : 'บันทึกไม่สำเร็จ: ' + e.message); }
    S.busy = false;
  };
  const clean = s => s.replace(/[,"]/g, ' ').trim();
  $('#done').onclick = () => { S.manage = false; render(); scrollTo(0, 0); };
  $('#add').onclick = () => {
    const c = clean($('#newName').value);
    if (!c) return toast('พิมพ์ชื่อหมวด');
    if (cats.includes(c)) return toast('มีหมวดนี้แล้ว');
    send('', c, 'เพิ่มหมวดแล้ว');
  };
  $('#catList').onclick = e => {
    const li = e.target.closest('li'), b = e.target.closest('button'); if (!li || !b) return;
    const c = cats[li.dataset.i];
    if (b.classList.contains('ren')) {
      li.innerHTML = `<input value="${esc(c)}" maxlength="40" aria-label="ชื่อหมวด"><span class="acts"><button type="button" class="ok">บันทึก</button><button type="button" class="no">ยกเลิก</button></span>`;
      li.querySelector('input').focus();
    } else if (b.classList.contains('ok')) {
      const to = clean(li.querySelector('input').value);
      if (!to) return toast('พิมพ์ชื่อหมวด');
      if (to === c) return viewCats();
      send(c, to, cats.includes(to) ? 'รวมหมวดแล้ว' : 'เปลี่ยนชื่อแล้ว');
    } else if (b.classList.contains('no')) viewCats();
    else if (b.classList.contains('del')) {
      if (b.dataset.sure) return send(c, '', 'ลบหมวดแล้ว');
      b.dataset.sure = '1'; b.textContent = 'ยืนยันลบ'; b.classList.add('danger');
    }
  };
}

function viewMaint() {
  if (S.manage) return viewCats();
  const v = car(), latest = Math.max(0, ...v.fuel.map(r => r.odo), ...v.maint.map(x => x.odo)), picked = new Set();
  const covers = uniq([...S.data.policies.filter(p => p.car === v.key).map(p => p.cover), 'พ.ร.บ.', 'ภาษีรถ', 'ประกันภัย']);
  const cats = uniq([...v.due.map(x => x.cat), ...v.maint.flatMap(Calc.tags)]);
  const status = Object.fromEntries(Calc.due(v, today(), S.data.warnKm, S.data.warnDays).map(x => [x.cat, x.status]));
  const chip = (c, on) => `<button type="button" class="chip ${on ? '' : status[c] === 'over' || status[c] === 'soon' ? status[c] : ''}" aria-pressed="${!!on}">${esc(c)}</button>`;
  $('#view').innerHTML = `<form class="card" id="f" novalidate><h2>บันทึกซ่อมบำรุง</h2>
  <div class="chips" id="cats">${cats.map(c => chip(c)).join('')}</div>
  <div class="row" style="margin-top:8px"><input id="newcat" placeholder="หมวดอื่นๆ (พิมพ์เอง)" maxlength="40"><button type="button" id="addcat" style="flex:0 0 auto">＋ เพิ่ม</button></div>
  <button type="button" class="link" id="manage">⚙ จัดการหมวด (เพิ่ม / เปลี่ยนชื่อ / ลบ)</button>
  <label for="item">รายการ (เว้นว่างได้ถ้าเลือกปุ่มแล้ว)</label><input id="item">
  <div class="row"><div><label for="odo">เลขไมล์</label><input id="odo" inputmode="numeric" placeholder="ล่าสุด ${nf(latest)}"></div><div><label for="cost">ค่าใช้จ่าย (บาท)</label><input id="cost" inputmode="decimal"></div></div>
  <div class="row"><div><label for="date">วันที่</label><input type="date" id="date" value="${today()}" max="${today()}"></div><div><label for="shop">ร้าน</label><input id="shop" list="shops"></div></div>
  <datalist id="shops">${uniq(v.maint.map(x => x.shop)).map(s => `<option value="${esc(s)}">`).join('')}</datalist>
  <label for="note">รายละเอียด (ยี่ห้อ เบอร์ ราคาย่อย เบอร์โทรร้าน)</label><textarea id="note" rows="3"></textarea>
  <button class="primary">บันทึก</button></form>
  <form class="card" id="r" novalidate><h2>ต่อประกัน / พ.ร.บ. / ภาษี</h2>
  <label for="cover">ประเภท</label><select id="cover">${options([...covers, OTHER])}</select>
  <input id="coverOther" hidden placeholder="พิมพ์ประเภท" maxlength="60" style="margin-top:6px">
  <div class="row"><div><label for="pthb">ยอดเงิน (บาท)</label><input id="pthb" inputmode="decimal"></div><div><label for="company">บริษัท</label><input id="company"></div></div>
  <div class="row"><div><label for="start">เริ่ม</label><input type="date" id="start"></div><div><label for="end">สิ้นสุด</label><input type="date" id="end"></div></div>
  <button class="primary">บันทึกการต่ออายุ</button></form>
  <div class="card"><button type="button" data-tab="table" style="width:100%">📋 ดูประวัติและรอบทั้งหมด</button></div>`;
  $('#manage').onclick = () => { S.manage = true; render(); scrollTo(0, 0); };
  $('#cats').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on); picked[on ? 'add' : 'delete'](b.textContent);
  };
  $('#addcat').onclick = () => {
    const c = $('#newcat').value.replace(/[,"]/g, ' ').trim(); if (!c) return;
    const found = [...$('#cats').children].find(b => b.textContent === c);
    if (found) found.setAttribute('aria-pressed', true); else $('#cats').insertAdjacentHTML('beforeend', chip(c, true));
    picked.add(c); $('#newcat').value = '';
  };
  const cover = () => $('#cover').value === OTHER ? $('#coverOther').value.trim() : $('#cover').value;
  const fill = () => {
    $('#coverOther').hidden = $('#cover').value !== OTHER;
    const p = S.data.policies.find(x => x.car === v.key && x.cover === cover());
    $('#company').value = p?.company || '';
    $('#pthb').value = p?.thb || '';
    $('#start').value = p?.end || today();
    $('#end').value = Calc.addMonths($('#start').value, 12);
  };
  fill(); $('#cover').onchange = fill;
  $('#start').onchange = () => { if ($('#start').value) $('#end').value = Calc.addMonths($('#start').value, 12); };
  $('#f').onsubmit = e => {
    e.preventDefault();
    const cats = [...picked].join(', '), item = $('#item').value.trim() || [...picked].join(' ');
    if (!item) return toast('เลือกหมวดงาน หรือพิมพ์รายการ');
    const num = id => $('#' + id).value.replace(/,/g, '').trim();
    submit($('#f'), 'addMaint', { car: v.key, date: $('#date').value, odo: num('odo'), item, cats, cost: num('cost'), shop: $('#shop').value, note: $('#note').value }, res => { render(); toast('บันทึกแล้ว', res); });
  };
  $('#r').onsubmit = e => {
    e.preventDefault();
    const thb = $('#pthb').value.replace(/,/g, '').trim();
    if (!cover()) return toast('พิมพ์ประเภท');
    if (!thb || !$('#start').value || !$('#end').value) return toast('ใส่ยอดเงินและวันที่ให้ครบ');
    submit($('#r'), 'renew', { car: v.key, cover: cover(), company: $('#company').value, thb, start: $('#start').value, end: $('#end').value }, () => { render(); toast('บันทึกการต่ออายุแล้ว'); });
  };
}

// ตารางแก้รอบ ใช้ทั้งตอนเพิ่มรถและแก้ทีหลัง
const itemRow = x => `<div class="item"><input class="c" value="${esc(x.cat)}" placeholder="รายการ" maxlength="40" aria-label="รายการ"><input class="k" value="${x.km || ''}" inputmode="numeric" aria-label="ทุกกี่ กม."><input class="m" value="${x.months || ''}" inputmode="numeric" aria-label="ทุกกี่เดือน"><button type="button" class="del" aria-label="ลบรายการ">✕</button></div>`;
function editor(box, items) {
  box.innerHTML = `<div class="item itemhead"><span>รายการ</span><span>ทุก กม.</span><span>เดือน</span><span></span></div><div class="rows">${items.map(itemRow).join('')}</div><button type="button" class="link add">＋ เพิ่มรายการอื่นๆ</button>`;
  box.onclick = e => {
    if (e.target.closest('.del')) e.target.closest('.item').remove();
    if (e.target.closest('.add')) box.querySelector('.rows').insertAdjacentHTML('beforeend', itemRow({ cat: '' }));
  };
}
const readItems = box => [...box.querySelectorAll('.rows .item')].map(r => {
  const n = c => Number(r.querySelector(c).value.replace(/,/g, '')) || 0;
  return { cat: r.querySelector('.c').value.trim(), km: n('.k'), months: n('.m') };
}).filter(x => x.cat);

function policyCard(v) {
  const t = today(), pol = S.data.policies.filter(p => p.car === v.key).sort((a, b) => (a.end || '9').localeCompare(b.end || '9'));
  if (!pol.length) return '';
  return `<div class="card"><h2>ภาษีและประกัน</h2><table><tr><th>รายการ</th><th>ครบกำหนด</th><th>เหลือ</th></tr>
  ${pol.map(p => {
    const left = p.end ? Calc.days(t, p.end) : null;
    const st = left === null ? '' : left <= 0 ? 'over' : left <= S.data.warnDays ? 'soon' : 'ok';
    return `<tr class="${st}"><td class="wrap">${esc(p.cover)}<br><small>${esc(p.company)}${p.thb ? ' · ' + nf(p.thb) + ' บาท' : ''}</small></td><td>${p.end ? th(p.end) : '–'}</td><td class="${st === 'ok' ? 'good' : ''}">${left === null ? '–' : left <= 0 ? `เลย ${nf(-left)} วัน` : `${nf(left)} วัน`}</td></tr>`;
  }).join('')}</table><div class="hint">ต่ออายุแล้ว บันทึกวันใหม่ได้ที่หน้า 🔧 บันทึกซ่อม</div></div>`;
}

function viewTable() {
  const v = car();
  if (S.edit) {
    $('#view').innerHTML = `<form class="card" id="f" novalidate><h2>รอบบำรุงของ ${esc(v.name)}</h2><div class="hint">เว้นว่างทั้ง กม. และเดือน = ไม่ต้องเตือน</div><div id="ed"></div><button class="primary">บันทึกตารางรอบ</button><button type="button" class="link" id="cancel">ยกเลิก</button></form>`;
    editor($('#ed'), v.due);
    $('#cancel').onclick = () => { S.edit = false; render(); };
    $('#f').onsubmit = e => {
      e.preventDefault();
      const items = readItems($('#ed'));
      if (!items.length) return toast('ต้องมีอย่างน้อย 1 รายการ');
      submit($('#f'), 'saveSchedule', { car: v.key, items }, () => { S.edit = false; render(); toast('บันทึกตารางรอบแล้ว'); });
    };
    return;
  }
  const order = { over: 0, soon: 1, ok: 2, none: 3, off: 4 };
  const due = Calc.due(v, today(), S.data.warnKm, S.data.warnDays).sort((a, b) => order[a.status] - order[b.status]);
  const left = x => {
    if (x.status === 'none' || x.status === 'off') return `<small>${STATUS[x.status]}</small>`;
    const km = x.remKm === null ? '' : x.remKm <= 0 ? `เลย ${nf(-x.remKm)} กม.` : `${nf(x.remKm)} กม.`;
    const day = x.remDays === null ? '' : x.remDays <= 0 ? `เลย ${nf(-x.remDays)} วัน` : `${nf(x.remDays)} วัน`;
    return [km, day].filter(Boolean).join('<br>') || '–';
  };
  const count = k => due.filter(x => x.status === k).length;
  const hist = [...v.maint].reverse();
  $('#view').innerHTML = `${policyCard(v)}<div class="card"><h2>รอบบำรุงรักษา · เลขไมล์ล่าสุด ${nf(Math.max(0, ...v.fuel.map(r => r.odo), ...v.maint.map(x => x.odo || 0)))}</h2>
  <div class="badges">${['over', 'soon', 'ok', 'none'].map(k => `<span class="tag ${k}">${STATUS[k]} ${count(k)}</span>`).join('')}</div>
  <table><tr><th>รายการ / รอบ</th><th>ทำล่าสุด</th><th>เหลือ</th></tr>
  ${due.map(x => `<tr class="${x.status}"><td class="wrap">${esc(x.cat)}<br><small>${every(x.every) ? 'ทุก ' + every(x.every) : '–'}</small></td><td>${x.lastDate ? th(x.lastDate) : '–'}<br><small>${x.lastKm ? nf(x.lastKm) : ''}</small></td><td>${left(x)}</td></tr>`).join('')}</table>
  <button type="button" id="edit" style="width:100%;margin-top:10px">✏️ แก้รอบ / เพิ่มรายการอื่นๆ</button></div>
  <div class="card" id="history"><h2>ประวัติซ่อมบำรุง${S.period ? ' ' + periodName(S.period) : ''}</h2>${S.period ? '<div class="row"><button type="button" id="back">← กลับหน้าสรุป</button><button type="button" id="showAll">ดูทั้งหมด</button></div>' : ''}<input id="q" type="search" placeholder="ค้นหา เช่น แบตเตอรี่ ยาง ชื่อร้าน"><div class="hint" id="total"></div><div id="logs"></div></div>`;
  $('#edit').onclick = () => { S.edit = true; render(); scrollTo(0, 0); };
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const rows = hist.filter(x => !S.period || (x.d || '').startsWith(S.period)).filter(x => !q || [x.item, x.cats, x.shop, x.note, th(x.d)].join(' ').toLowerCase().includes(q));
    $('#total').textContent = `${rows.length} รายการ · รวม ${nf(rows.reduce((a, x) => a + x.cost, 0))} บาท · แตะเพื่อดูรายละเอียด`;
    $('#logs').innerHTML = rows.map(x => `<details class="log"${S.period ? ' open' : ''}><summary><span>${esc(x.item)}<br><small>${th(x.d)}${x.odo ? ' · ' + nf(x.odo) + ' กม.' : ''}</small></span><span>${x.cost ? nf(x.cost, x.cost % 1 ? 2 : 0) : '–'}</span></summary><div class="more">${[x.shop && 'ร้าน: ' + x.shop, x.cats && 'หมวด: ' + x.cats, x.note].filter(Boolean).map(phones).join('\n') || 'ไม่มีรายละเอียดเพิ่มเติม'}</div><button type="button" class="link fix" data-i="${v.maint.indexOf(x)}">✏️ แก้ไข / ลบ</button></details>`).join('') || '<div class="hint">ไม่พบรายการ</div>';
  };
  draw(); $('#q').oninput = draw;
  $('#logs').onclick = e => { const b = e.target.closest('.fix'); if (!b) return; S.editing = { type: 'maint', old: v.maint[b.dataset.i] }; render(); scrollTo(0, 0); };
  if (S.period) {
    $('#back').onclick = () => { S.tab = 'sum'; S.period = ''; render(); scrollTo(0, S.sumY); };
    $('#showAll').onclick = () => { S.period = ''; render(); $('#history').scrollIntoView(); };
  }
}

// ยอดซ่อมในหน้าสรุป กดเพื่อเปิดรายการของเดือน/ปีนั้น
const repairs = (baht, period) => baht ? `<button type="button" class="amount" data-period="${period}">${nf(baht)} ›</button>` : nf(baht);
const periodName = p => p.split('-').reverse().join('/');
const periodCard = (title, head, rows, foot) => `<div class="card"><h2>${title}</h2><div class="scroll"><table class="tight"><tr><th>${head}</th><th>กม.</th><th>กม./ลิตร</th><th>น้ำมัน</th><th>ซ่อม</th><th>บาท/กม.</th></tr>
  ${rows.map(r => `<tr><td>${r.label}</td><td>${nf(r.km)}</td><td>${nf(r.kml, 2)}${r.odd ? ' ⚠' : ''}</td><td>${nf(r.thb)}</td><td>${repairs(r.maint, r.key)}</td><td>${nf(r.perKm, 2)}</td></tr>`).join('')}</table></div>
  ${rows.some(r => r.odd) ? '<div class="hint">⚠ ค่าผิดปกติ ข้อมูลช่วงนั้นน่าจะไม่ครบ</div>' : ''}${foot ? `<div class="hint">${foot}</div>` : ''}</div>`;

function viewSum() {
  const v = car(), s = Calc.summary(v, S.data.policies, today());
  if (!s) { $('#view').innerHTML = '<div class="card">ยังไม่มีข้อมูลเติมน้ำมันของรถคันนี้</div>'; return; }
  const al = alerts(v);
  const cost = [['น้ำมัน', 'fuel'], ['ซ่อมบำรุง', 'maint'], ['ประกันและภาษี', 'fixed'], ['รวม', 'total']];
  const years = s.years;
  const spend12 = s.months.reduce((a, m) => a + m.thb + m.maint, 0);
  const grade = k => !k || !s.last12.kml ? '' : k < s.last12.kml * 0.9 ? 'bad' : k < s.last12.kml * 0.97 ? 'low' : 'good';
  const gradeCost = c => !c || !s.last12.fuel ? '' : c > s.last12.fuel * 1.1 ? 'bad' : c > s.last12.fuel * 1.03 ? 'low' : 'good';
  const allSegs = Calc.segments(v), segs = allSegs.slice(-S.segs).reverse(), types = Calc.byType(v);
  $('#view').innerHTML = `<div class="card"><h2>อัตราสิ้นเปลือง (กม./ลิตร)</h2>
  <div class="stats"><div><b>${nf(s.last?.kml, 2)}</b><small>ครั้งล่าสุด</small></div><div><b>${nf(s.roll5, 2)}</b><small>เฉลี่ย 5 ครั้ง</small></div><div><b>${nf(s.last12.kml, 2)}</b><small>12 เดือน</small></div></div>
  ${s.warn ? '<div class="alert over">กินน้ำมันมากกว่าปกติเกิน 10% ควรตรวจลมยาง ไส้กรอง และหัวเทียน</div>' : ''}
  <div class="scroll"><table style="margin-top:10px"><tr><th>วันที่</th><th>กม.</th><th>ลิตร</th><th>บาท/กม.</th><th>กม./ลิตร</th></tr>
  ${segs.map(x => `<tr><td>${th(x.d)}<br><small>${esc(x.type || '-')}</small></td><td>${nf(x.km)}</td><td>${nf(x.l, 2)}</td><td class="${x.odd ? '' : gradeCost(x.thb / x.km)}">${nf(x.thb / x.km, 2)}</td><td class="${x.odd ? '' : grade(x.kml)}">${nf(x.kml, 2)}${x.odd ? ' ⚠' : ''}</td></tr>`).join('')}</table></div>
  ${allSegs.length > S.segs ? '<button type="button" class="link" id="moreSeg">ดูเก่ากว่านี้</button>' : ''}
  <div class="hint"><b style="color:var(--good)">เขียว = ปกติ</b> · <b style="color:var(--warn)">เหลือง = แย่กว่าเฉลี่ย 12 เดือนเกิน 3%</b> · <b style="color:var(--bad)">แดง = เกิน 10%</b><br>ใช้เกณฑ์เดียวกันทั้งสองคอลัมน์: กม./ลิตร แย่ = ต่ำกว่าเฉลี่ย, บาท/กม. แย่ = สูงกว่าเฉลี่ย<br>ชนิดน้ำมัน = ที่เติมตอนต้นช่วง คือน้ำมันที่ใช้วิ่งระยะนั้น</div></div>
  ${types.length > 1 ? `<div class="card"><h2>แยกตามชนิดน้ำมัน</h2><table><tr><th>ชนิด</th><th>ครั้ง</th><th>กม./ลิตร</th><th>บาท/กม.</th></tr>${types.map(t => `<tr><td class="wrap">${esc(t.type)}</td><td>${t.n}</td><td>${nf(t.kml, 2)}</td><td>${nf(t.perKm, 2)}</td></tr>`).join('')}</table><div class="hint">คนละช่วงเวลาและราคา ใช้เทียบคร่าวๆ เท่านั้น</div></div>` : ''}
  <div class="card"><h2>ค่าใช้รถต่อ กม. (บาท)</h2><table><tr><th></th><th>12 เดือน</th><th>ตั้งแต่ ${s.all.start.slice(0, 4)}</th></tr>
  ${cost.map(([n, k]) => `<tr><td>${k === 'total' ? '<b>รวม</b>' : n}</td><td>${nf(s.last12[k], 2)}</td><td>${nf(s.all[k], 2)}</td></tr>`).join('')}</table></div>
  ${periodCard('รายเดือน', 'เดือน', s.months.map(m => ({ ...m, key: m.key, label: periodName(m.key) })), `จ่าย 12 เดือน ${nf(spend12)} บาท (ไม่รวมประกันและภาษี ${nf(s.annual)} บาท/ปี)`)}
  ${periodCard('รายปี', 'ปี', years.map(y => ({ ...y, key: y.y, label: y.y })), `บาท/กม. คิดเฉพาะน้ำมันและค่าซ่อม (ไม่รวมประกันและภาษี ${nf(s.annual)} บาท/ปี)`)}
  <div class="card"><h2>กำหนดที่ต้องดูแล</h2>${al.length ? list(al) : '<div class="alert ok">ยังไม่มีรายการใกล้ครบ</div>'}</div>
  ${policyCard(v)}`;
  if ($('#moreSeg')) $('#moreSeg').onclick = () => { const y = scrollY; S.segs += 10; viewSum(); scrollTo(0, y); };
}

function viewSettings() {
  $('#view').innerHTML = `<form class="card" id="f" novalidate><h2>เพิ่มรถ</h2>
  <label for="name">ชื่อรถ</label><input id="name" maxlength="40" placeholder="เช่น Honda Wave">
  <div class="row"><div><label for="short">ชื่อย่อ</label><input id="short" maxlength="15"></div><div><label for="engine">เครื่องยนต์</label><select id="engine">${options(Object.keys(FUELS))}</select></div></div>
  <label for="ftype">น้ำมันที่ใช้ประจำ</label><select id="ftype"></select>
  <input id="ftypeOther" hidden placeholder="พิมพ์ชนิดน้ำมัน" maxlength="40" style="margin-top:6px">
  <details><summary>ตารางรอบบำรุง (แก้ตอนนี้หรือทีหลังก็ได้)</summary><div class="hint">ค่าเริ่มต้นเป็นค่าเสนอ ควรเทียบกับคู่มือรถ</div><div id="ed"></div></details>
  <button class="primary">เพิ่มรถ</button></form>
  <div class="card"><h2>ธีมสี</h2><div class="seg" id="theme">${THEMES.map(([k, n]) => `<button type="button" data-theme-pick="${k}" aria-pressed="${theme() === k}">${n}</button>`).join('')}</div></div>
  ${S.data.vehicles.length > 1 ? `<div class="card"><h2>ลบรถ</h2><label for="dcar">รถที่จะลบ</label><select id="dcar">${S.data.vehicles.map(v => `<option value="${esc(v.key)}">${esc(v.name)}</option>`).join('')}</select>
  <label for="dconfirm" id="dlabel"></label><input id="dconfirm" autocomplete="off">
  <button type="button" id="dgo" style="width:100%;margin-top:10px;color:var(--bad)" disabled>ลบรถคันนี้</button><div class="hint">รถจะหายจากแอป แต่ข้อมูลยังเก็บเป็นแท็บซ่อนไว้ใน Sheet</div></div>` : ''}
  <div class="card"><h2>การเชื่อมต่อ</h2><button id="reload">โหลดข้อมูลใหม่</button> <button id="out">ออกจากเครื่องนี้</button></div>`;
  const engineChanged = () => { $('#ftype').innerHTML = options([...FUELS[$('#engine').value], OTHER]); $('#ftypeOther').hidden = true; editor($('#ed'), template($('#engine').value)); };
  engineChanged();
  $('#engine').onchange = engineChanged;
  $('#ftype').onchange = () => { $('#ftypeOther').hidden = $('#ftype').value !== OTHER; };
  $('#f').onsubmit = e => {
    e.preventDefault();
    const name = $('#name').value.trim(), shortName = $('#short').value.trim();
    const fuelType = $('#ftype').value === OTHER ? $('#ftypeOther').value.trim() : $('#ftype').value;
    if (!name || !shortName || !fuelType) return toast('ใส่ชื่อรถ ชื่อย่อ และชนิดน้ำมัน');
    submit($('#f'), 'addVehicle', { name, shortName, engine: $('#engine').value, fuelType, schedule: readItems($('#ed')) }, res => { S.car = res.added; store.set('car', S.car); S.tab = 'fuel'; render(); toast('เพิ่มรถแล้ว'); });
  };
  $('#theme').onclick = e => {
    const k = e.target.dataset.themePick; if (!k) return;
    store.set('theme', k); document.documentElement.dataset.theme = k;
    [...$('#theme').children].forEach(b => b.setAttribute('aria-pressed', b.dataset.themePick === k));
  };
  if ($('#dcar')) {
    const check = () => { $('#dlabel').textContent = `พิมพ์ ${$('#dcar').value} เพื่อยืนยัน`; $('#dgo').disabled = $('#dconfirm').value.trim() !== $('#dcar').value; };
    check();
    $('#dcar').onchange = () => { $('#dconfirm').value = ''; check(); };
    $('#dconfirm').oninput = check;
    $('#dgo').onclick = async () => {
      if (S.busy) return;
      S.busy = true; $('#dgo').disabled = true;
      try { await api('deleteVehicle', { car: $('#dcar').value, id: crypto.randomUUID() }); S.car = S.data.vehicles[0].key; store.set('car', S.car); render(); toast('ลบรถแล้ว'); }
      catch (e) { toast(e.message === 'ไม่รู้จักคำสั่ง' ? 'ต้องอัปเดต Apps Script เป็นเวอร์ชันใหม่ก่อน' : 'ลบไม่สำเร็จ: ' + e.message); check(); }
      S.busy = false;
    };
  }
  $('#reload').onclick = () => refresh(true);
  $('#out').onclick = () => { try { ['cfg', 'data', 'car'].forEach(k => localStorage.removeItem('carlog.' + k)); } catch {} S.cfg = S.data = null; S.tab = 'fuel'; render(); };
}

document.addEventListener('click', e => {
  const link = e.target.closest('[data-period]');
  if (link) { S.sumY = scrollY; S.period = link.dataset.period; S.tab = 'table'; S.edit = false; render(); $('#history').scrollIntoView(); return; }
  const b = e.target.closest('[data-car],[data-tab]'); if (!b) return;
  S.period = '';
  if (b.dataset.car) { S.car = b.dataset.car; store.set('car', S.car); if (S.tab === 'settings') S.tab = 'fuel'; }
  else S.tab = b.dataset.tab;
  S.edit = false; S.manage = false; S.editing = null; S.shown = 5; S.segs = 10;
  render(); scrollTo(0, 0);
});

async function refresh(loud) {
  if (!S.cfg) return;
  try {
    const before = JSON.stringify(S.data);
    await api('load');
    // ไม่วาดหน้าใหม่ทับข้อมูลที่กำลังพิมพ์
    const typing = [...document.querySelectorAll('#view input:not([type=date]):not([type=checkbox]), #view textarea')].some(i => i.value);
    if (before !== JSON.stringify(S.data) && ((!typing && !S.edit && !S.editing && S.tab !== 'settings') || before === 'null')) render();
    if (loud) toast('โหลดข้อมูลแล้ว');
  } catch (e) { toast('โหลดข้อมูลไม่ได้: ' + e.message); }
}
async function update() {
  try {
    const page = await (await fetch('index.html?t=' + Date.now(), { cache: 'no-store' })).text();
    const next = (page.match(/app\.js\?v=(\w+)/) || [])[1];
    const typing = [...document.querySelectorAll('#view input:not([type=date]):not([type=checkbox]), #view textarea')].some(i => i.value);
    if (!next || next === VERSION || typing || S.editing || sessionStorage.getItem('carlog.updated') === next) return;
    sessionStorage.setItem('carlog.updated', next);
    await Promise.all(['./', 'index.html', 'app.js?v=' + next, 'calc.js?v=' + next].map(u => fetch(u, { cache: 'reload' })));
    location.reload();
  } catch {}
}
render();
refresh();
update();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); update(); } });
})();
