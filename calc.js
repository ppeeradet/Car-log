// สูตรคำนวณ (ตรงกับแท็บ "วิเคราะห์" ใน Sheet)
const Calc = (() => {
  const pad = n => String(n).padStart(2, '0');
  const addMonths = (iso, n) => {
    const [y, m, d] = iso.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
  };
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const sum = (a, f) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
  const rows = v => v.fuel.map((r, i) => ({ ...r, dist: i ? r.odo - v.fuel[i - 1].odo : null }));

  // ช่วง "เต็มถังถึงเต็มถัง" (type = น้ำมันที่เติมตอนต้นช่วง คือที่ถูกใช้วิ่งจริง)
  function segments(v) {
    const out = []; let km = 0, l = 0, thb = 0, ok = true, type = v.fuel[0] && v.fuel[0].type;
    rows(v).forEach((r, i) => {
      if (i === 0) return;
      if (r.missed) ok = false;
      km += r.dist; l += r.l; thb += r.thb;
      if (r.full !== false) {
        if (ok && km > 0 && l > 0) out.push({ d: r.d, km, l, thb, kml: km / l, type: type || '' });
        km = 0; l = 0; thb = 0; ok = true; type = r.type;
      }
    });
    const med = median(out.map(s => s.kml));
    out.forEach(s => { s.odd = s.kml > med * 1.35 || s.kml < med * 0.65; });
    return out;
  }
  // เกณฑ์เตือนเลขไมล์ห่างจากครั้งก่อนเกิน: ไกลสุดที่เคยวิ่งต่อครั้งของรถคันนั้น +10% ปัดขึ้นเป็นหลัก 50 ขั้นต่ำ 700
  // (ไม่นับช่วงที่ติ๊กลืมจด และช่วงเกิน 1,500 กม. ที่น่าจะข้อมูลผิด; มีข้อมูลน้อยกว่า 5 ช่วงใช้ 700)
  function odoLimit(v) {
    const d = rows(v).filter(r => !r.missed && r.dist > 0 && r.dist <= 1500).map(r => r.dist);
    if (d.length < 5) return 700;
    return Math.max(700, Math.ceil(Math.max(...d) * 1.1 / 50) * 50);
  }
  function byType(v) {
    const g = {};
    segments(v).filter(s => !s.odd && s.type).forEach(s => (g[s.type] = g[s.type] || []).push(s));
    return Object.entries(g).map(([type, a]) => ({ type, n: a.length, kml: sum(a, x => x.km) / sum(a, x => x.l), perKm: sum(a, x => x.thb) / sum(a, x => x.km) })).sort((a, b) => b.n - a.n);
  }
  const tags = x => String(x.cats || '').split(',').map(t => t.trim());
  const avg = s => s.length ? sum(s, x => x.km) / sum(s, x => x.l) : null;
  const annual = (policies, key) => sum(policies.filter(p => p.car === key), p => p.thb);

  function summary(v, policies, today) {
    const f = rows(v), m = v.maint;
    if (!f.length) return null;
    const lastDate = f.reduce((a, r) => r.d > a ? r.d : a, '');
    const yr = annual(policies, v.key);
    const good = segments(v).filter(s => !s.odd);

    // กม./ลิตร และค่าน้ำมันต่อ กม. คิดจากช่วงเต็มถังถึงเต็มถังเท่านั้น (ช่วงลืมจดหรือยังไม่เติมเต็มไม่นับ)
    const segs = segments(v);
    const tank = test => {
      const a = segs.filter(x => test(x.d)), km = sum(a, x => x.km), l = sum(a, x => x.l);
      return { kml: l ? km / l : null, perKm: km ? sum(a, x => x.thb) / km : null };
    };
    const cut = addMonths(lastDate, -12), f12 = f.filter(r => r.d > cut && r.dist !== null);
    const km12 = sum(f12, r => r.dist), t12 = tank(d => d > cut);
    const maint12 = sum(m.filter(x => x.d && x.d > addMonths(today, -12)), x => x.cost);
    const last12 = { km: km12, kml: t12.kml, fuel: t12.perKm, maint: maint12 / km12, fixed: yr / km12 };
    last12.total = last12.fuel + last12.maint + last12.fixed;

    // เริ่มเทียบจากวันแรกที่มีบันทึกของรถคันนั้น
    const start = [...f.map(r => r.d), ...m.filter(x => x.d).map(x => x.d)].sort()[0];
    const since = f.filter(r => r.d >= start);
    const odos = [...since.map(r => r.odo), ...m.filter(x => x.d >= start && x.odo).map(x => x.odo)];
    const dist = Math.max(...f.map(r => r.odo), ...m.map(x => x.odo || 0)) - Math.min(...odos);
    const withDist = since.filter(r => r.dist !== null);
    const price = sum(withDist, r => r.thb) / sum(withDist, r => r.l);
    let ref = withDist;
    if (v.refStart && v.refEnd) ref = f.filter(r => r.d > v.refStart && r.d <= v.refEnd && r.dist !== null);
    const kmlAll = sum(ref, r => r.dist) / sum(ref, r => r.l);
    const maintAll = sum(m.filter(x => !x.d || x.d >= start), x => x.cost);
    const all = { start, km: dist, kml: kmlAll, fuel: price / kmlAll, maint: maintAll / dist, fixed: yr * days(start, lastDate) / 365.25 / dist };
    all.total = all.fuel + all.maint + all.fixed;

    const med = median(segs.map(s => s.kml));
    const period = key => {
      const a = f.filter(r => r.d.startsWith(key) && r.dist !== null), all = f.filter(r => r.d.startsWith(key));
      const km = sum(a, r => r.dist), thb = sum(all, r => r.thb), t = tank(d => d.startsWith(key));
      const mt = sum(m.filter(x => x.d && x.d.startsWith(key)), x => x.cost);
      return { km, kml: t.kml, thb, maint: mt, perKm: t.perKm !== null && km ? t.perKm + mt / km : null,
        odd: t.kml !== null && (t.kml > med * 1.3 || t.kml < med * 0.65) };
    };
    // ปีเรียงต่อกันไม่ข้าม ปีที่ไม่ได้จดน้ำมันแสดงเป็นช่องว่าง
    const used = [...f.map(r => r.d), ...m.filter(x => x.d).map(x => x.d)].map(d => +d.slice(0, 4));
    const years = [];
    for (let n = Math.max(...used); n >= Math.min(...used); n--) {
      const y = String(n), p = period(y);
      years.push(f.some(r => r.d.startsWith(y)) ? { y, ...p } : { y, ...p, km: null, thb: null, maint: p.maint || null });
    }

    const months = [];
    for (let i = 0; i < 12; i++) {
      const key = addMonths(today.slice(0, 7) + '-01', -i).slice(0, 7);
      months.push({ key, ...period(key) });
    }

    const lastSeg = good.length ? good[good.length - 1] : null;
    const roll5 = avg(good.slice(-5));
    return { last: lastSeg, roll5, last12, all, years, months, trend: good.slice(-30), annual: yr,
      warn: roll5 !== null && last12.kml > 0 && roll5 < last12.kml * 0.9 };
  }

  function due(v, today, warnKm, warnDays) {
    const latest = Math.max(0, ...v.fuel.map(r => r.odo), ...v.maint.map(x => x.odo || 0));
    return v.due.map(it => {
      const done = v.maint.filter(x => tags(x).includes(it.cat));
      const km = done.length ? Math.max(...done.map(x => x.odo || 0)) : 0;
      const d = done.map(x => x.d || '').sort().pop() || '';
      const base = { cat: it.cat, every: { km: it.km, months: it.months }, lastKm: km, lastDate: d, remKm: null, dueDate: null, remDays: null };
      if (!it.km && !it.months) return { ...base, status: 'off' };
      if (!done.length) return { ...base, status: 'none' };
      const remKm = it.km && km ? km + it.km - latest : null;
      const dueDate = it.months && d ? addMonths(d, it.months) : null;
      const remDays = dueDate ? days(today, dueDate) : null;
      let status = 'ok';
      if ((remKm !== null && remKm <= 0) || (remDays !== null && remDays <= 0)) status = 'over';
      else if ((remKm !== null && remKm <= warnKm) || (remDays !== null && remDays <= warnDays)) status = 'soon';
      return { ...base, status, remKm, dueDate, remDays };
    });
  }
  return { summary, due, segments, byType, odoLimit, tags, addMonths, days };
})();
if (typeof module !== 'undefined') module.exports = Calc;
