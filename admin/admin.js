'use strict';
/* لوحة إدارة تراحيب: تقرأ الطلبات من Supabase (للمدراء فقط) */
const SB_URL = 'https://dezaenegytphnhmkrrhx.supabase.co';
const SB_KEY = 'sb_publishable_Y2KCarUFqgMTb7YQ3Vll_w_DtLdSHL1';
const sb = supabase.createClient(SB_URL, SB_KEY);

const OTN = { local: 'محلي', take: 'سفري', car: 'سيارة', dlv: 'توصيل' };
const PMN = { cash: 'كاش', card: 'شبكة', split: 'كاش + شبكة', post: 'آجل', staff: 'وجبة موظف' };
const CHICKEN_W = { 'حبة كاملة': 1, 'نص حبة': .5, 'ربع حبة': .25, 'حبة سادة': 1, 'نص سادة': .5, 'ربع سادة': .25 };

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const m2 = n => (Math.round((n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const lineName = l => l.name + (l.v ? ' – ' + l.v : '');
const hm = ts => { const d = new Date(ts); let h = d.getHours(); const ap = h >= 12 ? 'م' : 'ص'; h = h % 12 || 12; return h + ':' + pad(d.getMinutes()) + ' ' + ap; };

let dayStart = 5;          // بداية يوم العمل (تنقرأ من إعدادات الكاشير)
let rawOrders = [];        // كل طلبات الفترة
let orders = [];           // طلبات الفترة بعد فلتر الفرع
// الفرع ينحفظ مع الطلب (o.site) من إصدار 18-12 وطالع؛ الطلبات الأقدم "بدون فرع"
function applySite() {
  const s = $('dSite').value;
  orders = !s ? rawOrders : rawOrders.filter(o => (o.site || '') === (s === '-' ? '' : s));
}
let autoTimer = null;

/* ---------- يوم العمل ---------- */
const bizDay = (d = new Date()) => ymd(new Date(d.getTime() - dayStart * 3600e3));
function rangeFor(key) {
  const today = new Date(bizDay() + 'T12:00:00');
  const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  if (key === 'yest') { const y = ymd(add(today, -1)); return [y, y]; }
  if (key === 'week') return [ymd(add(today, -6)), ymd(today)];
  if (key === 'month') return [ymd(new Date(today.getFullYear(), today.getMonth(), 1)), ymd(today)];
  return [ymd(today), ymd(today)];
}

/* ---------- الدخول ---------- */
async function showState() {
  const { data: { session } } = await sb.auth.getSession();
  $('login').hidden = !!session;
  $('dash').hidden = !session;
  $('bOut').hidden = !session;
  $('who').textContent = session ? session.user.email : '';
  if (session) start();
}
$('bLogin').onclick = async () => {
  $('lErr').textContent = '';
  const { error } = await sb.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lPass').value });
  if (error) { $('lErr').textContent = 'الإيميل أو كلمة المرور غلط'; return; }
  showState();
};
$('lPass').onkeydown = e => { if (e.key === 'Enter') $('bLogin').click(); };
$('bOut').onclick = async () => { await sb.auth.signOut(); clearInterval(autoTimer); location.reload(); };

/* ---------- تحميل البيانات ---------- */
async function loadConfig() {
  const { data } = await sb.from('config').select('settings').eq('id', 1).maybeSingle();
  if (data && data.settings && data.settings.dayStart != null) dayStart = +data.settings.dayStart;
}
async function fetchOrders(from, to) {
  const all = [];
  const page = 1000;
  for (let i = 0; ; i += page) {
    const { data, error } = await sb.from('orders').select('device,data').gte('day', from).lte('day', to)
      .order('ts', { ascending: true }).range(i, i + page - 1);
    if (error) throw error;
    // رقم الفاتورة يتكرر بين الأجهزة، فالمفتاح = الجهاز + رقم الفاتورة
    all.push(...data.map(r => Object.assign({}, r.data, { _k: r.device + '|' + r.data.id })));
    if (data.length < page) break;
  }
  return all;
}
async function load() {
  const from = $('dFrom').value, to = $('dTo').value;
  if (!from || !to) return;
  $('status').textContent = 'جاري التحميل…';
  try {
    rawOrders = await fetchOrders(from, to);
    applySite();
    render();
    $('status').textContent = 'آخر تحديث ' + hm(Date.now());
    if (!orders.length && from === to) $('status').textContent += ' · ما فيه طلبات';
  } catch (e) {
    $('status').textContent = e.code === '42501' || e.code === 'PGRST301'
      ? 'هذا الحساب ما عنده صلاحية مدير'
      : 'تعذّر التحميل، تأكد من النت';
  }
}

/* ---------- الحسابات (نفس منطق تقرير الكاشير) ---------- */
function calc(list) {
  const R = { n: 0, gross: 0, ret: 0, cash: 0, card: 0, postOpen: 0, disc: 0, pdisc: 0, vat: 0,
    byType: {}, byHour: {}, byCashier: {}, byDay: {}, byDriver: {}, items: {}, chicken: {}, chickenStaff: 0, drinks: {}, staff: {}, retList: [] };
  const bump = (obj, k, s) => { const b = obj[k] = obj[k] || { n: 0, s: 0 }; b.n++; b.s += s; };
  for (const o of list) {
    const p = o.pay || {};
    if (p.method === 'staff') {
      R.staff[p.employee] = (R.staff[p.employee] || 0) + 1;
      for (const l of o.lines) R.chickenStaff += .25 * l.q;  // وجبة الموظف = ربع حبة
      continue;
    }
    R.n++; R.gross += o.total; R.vat += o.vat || 0; R.disc += o.disc || 0; R.pdisc += o.pdisc || 0;
    bump(R.byType, o.type, o.total);
    bump(R.byHour, new Date(o.ts).getHours(), o.total);
    bump(R.byCashier, o.cashier || '—', o.total);
    bump(R.byDay, o.day, o.total);
    if (o.type === 'dlv' && o.driver) {
      const d = R.byDriver[o.driver] = R.byDriver[o.driver] || { n: 0, s: 0, open: 0 };
      d.n++; d.s += o.total; if (p.method === 'post' && !o.settled) d.open += o.total;
    }
    if (p.method === 'cash' || p.method === 'split') R.cash += p.cash || 0;
    if (p.method === 'card' || p.method === 'split') R.card += p.card || 0;
    if (p.method === 'post') {
      if (o.settled) { if (o.settled.method === 'cash') R.cash += o.total; else R.card += o.total; }
      else R.postOpen += o.total;
    }
    for (const l of o.lines) {
      const k = lineName(l);
      const it = R.items[k] = R.items[k] || { q: 0, s: 0, cat: l.cat };
      it.q += l.q; it.s += l.price * l.q;
      if (l.cat === 'الدجاج' && CHICKEN_W[l.v]) {
        // كل أحجام الصنف (حبة، نص، ربع، سادة) تنجمع تحت اسم الصنف
        const c = R.chicken[l.name] = R.chicken[l.name] || { p: 0, s: 0 };
        c.p += CHICKEN_W[l.v] * l.q; c.s += l.price * l.q;
      }
      if (l.cat === 'المشروبات') {
        const d = R.drinks[l.name] = R.drinks[l.name] || { q: 0, s: 0 };
        d.q += l.q; d.s += l.price * l.q;
      }
    }
    if (o.ret) {
      R.ret += o.ret.amount; R.retList.push(o);
      if (o.ret.how === 'cash') R.cash -= o.ret.amount;
      else if (o.ret.how === 'card') R.card -= o.ret.amount;
      else R.postOpen -= o.ret.amount;
    }
  }
  R.net = R.gross - R.ret;
  return R;
}

/* ---------- العرض ---------- */
const num = x => String(Math.round(x * 100) / 100);  // 2.5 حبة، 3 حبات
const kpi = (label, val, cls = '') => `<div class="kpi ${cls}"><span>${label}</span><b>${val}</b></div>`;
function table(head, rows, empty = 'لا يوجد') {
  if (!rows.length) return `<div class="empty">${empty}</div>`;
  return `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
function barRow(label, n, s, max) {
  const w = max ? Math.round(s / max * 100) : 0;
  return `<tr><td>${esc(label)}</td><td>${n}</td><td class="barc"><i style="width:${w}%"></i><span>${m2(s)}</span></td></tr>`;
}
function grouped(obj, labelFn = k => k, sortKey = 's') {
  const ents = Object.entries(obj).sort((a, b) => sortKey === 'k' ? (a[0] > b[0] ? 1 : -1) : b[1].s - a[1].s);
  const max = Math.max(0, ...ents.map(e => e[1].s));
  return table(['', 'عدد', 'المبلغ'], ents.map(([k, v]) => barRow(labelFn(k), v.n, v.s, max)));
}

function render() {
  const R = calc(orders);
  $('kpis').innerHTML =
    kpi('صافي المبيعات', m2(R.net), 'main') +
    kpi('عدد الطلبات', R.n) +
    kpi('الدجاج المباع (حبة)', num(Object.values(R.chicken).reduce((t, c) => t + c.p, 0))) +
    kpi('متوسط الطلب', m2(R.n ? R.gross / R.n : 0)) +
    kpi('كاش', m2(R.cash)) +
    kpi('شبكة', m2(R.card)) +
    kpi('آجل غير مسدد', m2(R.postOpen), R.postOpen > 0 ? 'warn' : '') +
    kpi('الضريبة', m2(R.net - R.net / 1.15)) +
    kpi('خصومات', m2(R.disc + R.pdisc)) +
    kpi('مرتجعات', m2(R.ret), R.ret > 0 ? 'warn' : '');

  const multi = $('dFrom').value !== $('dTo').value;
  $('cDays').hidden = !multi;
  if (multi) $('cDays').querySelector('.body').innerHTML = grouped(R.byDay, k => k, 'k');

  const hours = {};
  Object.keys(R.byHour).sort((a, b) => ((+a - dayStart + 24) % 24) - ((+b - dayStart + 24) % 24))
    .forEach(h => hours[h] = R.byHour[h]);
  const hmax = Math.max(0, ...Object.values(hours).map(v => v.s));
  $('tHours').innerHTML = table(['الساعة', 'عدد', 'المبلغ'],
    Object.entries(hours).map(([h, v]) => barRow(hm(new Date(2000, 0, 1, +h).getTime()).replace(':00', ''), v.n, v.s, hmax)));

  $('tTypes').innerHTML = grouped(R.byType, k => OTN[k] || k);
  $('tCashiers').innerHTML = grouped(R.byCashier);

  const ch = Object.entries(R.chicken).sort((a, b) => b[1].p - a[1].p);
  const chP = ch.reduce((t, e) => t + e[1].p, 0), chS = ch.reduce((t, e) => t + e[1].s, 0);
  $('tChicken').innerHTML = table(['الصنف', 'حبات', 'المبلغ'],
    ch.length ? [...ch.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${num(v.p)}</td><td>${m2(v.s)}</td></tr>`),
      `<tr class="tot"><td>مجموع المبيعات</td><td>${num(chP)}</td><td>${m2(chS)}</td></tr>`,
      ...(R.chickenStaff ? [`<tr><td>وجبات الموظفين</td><td>${num(R.chickenStaff)}</td><td>—</td></tr>`,
        `<tr class="tot"><td>المجموع مع الموظفين</td><td>${num(chP + R.chickenStaff)}</td><td></td></tr>`] : [])] : []);

  const dr = Object.entries(R.drinks).sort((a, b) => b[1].q - a[1].q);
  $('tDrinks').innerHTML = table(['المشروب', 'الكمية', 'المبلغ'],
    dr.length ? [...dr.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.q}</td><td>${m2(v.s)}</td></tr>`),
      `<tr class="tot"><td>المجموع</td><td>${dr.reduce((t, e) => t + e[1].q, 0)}</td><td>${m2(dr.reduce((t, e) => t + e[1].s, 0))}</td></tr>`] : []);

  $('tDrivers').innerHTML = table(['الموصّل', 'طلبات', 'المبلغ', 'آجل مفتوح'],
    Object.entries(R.byDriver).sort((a, b) => b[1].s - a[1].s)
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${m2(v.s)}</td><td>${v.open ? `<span class="tag bad">${m2(v.open)}</span>` : '—'}</td></tr>`));

  const items = Object.entries(R.items).sort((a, b) => b[1].s - a[1].s);
  const imax = Math.max(0, ...items.map(e => e[1].s));
  $('tItems').innerHTML = `<div class="scroll">${table(['الصنف', 'الكمية', 'المبلغ'],
    items.map(([k, v]) => barRow(k, v.q, v.s, imax)))}</div>`;

  $('tStaff').innerHTML = table(['الموظف', 'وجبات'],
    Object.entries(R.staff).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`));

  $('tRet').innerHTML = table(['الطلب', 'المبلغ', 'السبب'],
    R.retList.map(o => `<tr class="click" data-id="${esc(o._k)}"><td>${o.on}</td><td>${m2(o.ret.amount)}</td><td>${esc(o.ret.reason || '')}</td></tr>`));

  renderOrders();
}

function renderOrders() {
  const q = $('qSearch').value.trim();
  const list = orders.slice().reverse().filter(o => !q ||
    String(o.on).includes(q) || o.id.includes(q) || (o.cashier || '').includes(q) || (o.driver || '').includes(q) ||
    o.lines.some(l => lineName(l).includes(q)));
  const shown = list.slice(0, 300);
  $('tOrders').innerHTML = `<div class="scroll">${table(['رقم', 'اليوم', 'الوقت', 'النوع', 'الدفع', 'الكاشير', 'المبلغ'],
    shown.map(o => `<tr class="click" data-id="${esc(o._k)}"><td>${o.on}</td><td>${o.day}</td><td>${hm(o.ts)}</td><td>${OTN[o.type] || o.type}${o.driver ? ' · ' + esc(o.driver) : ''}</td>` +
      `<td>${PMN[o.pay.method] || o.pay.method}${o.pay.method === 'post' && !o.settled ? ' <span class="tag bad">مفتوح</span>' : ''}${o.ret ? ' <span class="tag bad">مرتجع</span>' : ''}</td>` +
      `<td>${esc(o.cashier)}</td><td>${m2(o.total)}</td></tr>`), 'ما فيه طلبات')}</div>` +
    (list.length > shown.length ? `<p class="meta">يعرض أحدث ${shown.length} من ${list.length}. استخدم البحث للباقي.</p>` : '');
}

/* ---------- تفاصيل الطلب ---------- */
function showOrder(id) {
  const o = orders.find(x => x._k === id); if (!o) return;
  const p = o.pay;
  $('dlg').innerHTML = `<h3>طلب ${o.on} <span class="meta">${esc(o.id)}</span></h3>
    <p>${o.day} · ${hm(o.ts)} · ${OTN[o.type] || o.type}${o.driver ? ' · ' + esc(o.driver) : ''} · الكاشير: ${esc(o.cashier)}</p>
    ${table(['الصنف', 'الكمية', 'المبلغ'], o.lines.map(l => `<tr><td>${esc(lineName(l))}${l.note ? `<br><small class="meta">📝 ${esc(l.note)}</small>` : ''}${l.promo ? `<br><small class="tag">${esc(l.promo)}</small>` : ''}</td><td>${l.q}</td><td>${m2(l.price * l.q)}</td></tr>`))}
    ${o.note ? `<p>📝 ${esc(o.note)}</p>` : ''}
    <p>${o.disc ? 'خصم: ' + m2(o.disc) + ' · ' : ''}${o.pdisc ? 'عروض: ' + m2(o.pdisc) + ' · ' : ''}الضريبة: ${m2(o.vat)} · <b>الإجمالي: ${m2(o.total)}</b></p>
    <p>الدفع: ${PMN[p.method] || p.method}${p.method === 'split' ? ` (كاش ${m2(p.cash)} + شبكة ${m2(p.card)})` : ''}${p.employee ? ' · ' + esc(p.employee) : ''}
      ${p.method === 'post' ? (o.settled ? ` · تم السداد ${PMN[o.settled.method] || ''}` : ' · <span class="tag bad">غير مسدد</span>') : ''}</p>
    ${o.ret ? `<p class="err">مرتجع ${m2(o.ret.amount)} · ${esc(o.ret.reason || '')} · بواسطة ${esc(o.ret.by || '')}</p>` : ''}
    <div class="acts"><button id="mClose">إغلاق</button></div>`;
  $('modal').classList.add('on');
  $('mClose').onclick = () => $('modal').classList.remove('on');
}
$('modal').onclick = e => { if (e.target.id === 'modal') $('modal').classList.remove('on'); };
document.addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) showOrder(tr.dataset.id);
});

/* ---------- الفترات ---------- */
function setRange(key) {
  const [f, t] = rangeFor(key);
  $('dFrom').value = f; $('dTo').value = t;
  document.querySelectorAll('.quick button').forEach(b => b.classList.toggle('on', b.dataset.r === key));
  load();
}
document.querySelector('.quick').onclick = e => { const b = e.target.closest('[data-r]'); if (b) setRange(b.dataset.r); };
$('bLoad').onclick = () => { document.querySelectorAll('.quick button').forEach(b => b.classList.remove('on')); load(); };
$('qSearch').oninput = renderOrders;
$('dSite').onchange = () => { applySite(); render(); };

let started = false;
async function start() {
  if (started) return; started = true;
  const { data: isAdmin } = await sb.rpc('is_admin');
  if (!isAdmin) { $('status').textContent = 'هذا الحساب ما عنده صلاحية مدير'; $('kpis').innerHTML = ''; return; }
  await loadConfig();
  setRange('today');
  // تحديث تلقائي كل دقيقة إذا الفترة فيها اليوم
  autoTimer = setInterval(() => { if ($('dTo').value >= bizDay() && !document.hidden) load(); }, 60000);
}

showState();
