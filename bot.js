/* بوت المبيعات — صفحة منفصلة وبسيطة
   الطلبات، المحادثات، المنتجات، التعلّم، الصفحات، الإعدادات */
(() => {
'use strict';
const CFG = window.SABER_CONFIG || {};
const sb = window.supabase.createClient(CFG.url, CFG.key);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const N = v => Number(v) || 0;
const jd = v => (Math.round(N(v) * 100) / 100) + ' د.أ';
const pill = (t, c = '') => `<span class="pill ${c}">${t}</span>`;
const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'هلأ' : m < 60 ? `قبل ${m} د` : m < 1440 ? `قبل ${Math.round(m / 60)} س` : new Date(t).toLocaleDateString('ar-JO', {day: 'numeric', month: 'short'}); };
const tm = t => t ? new Date(t).toLocaleString('ar-JO', {hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short'}) : '';
// نص الرسالة مع صور الزبون ([صورة] رابط) كصور مصغّرة
const msgHtml = t => esc(String(t ?? '').replace(/\[صورة\] https?:\/\/\S+/g, '\u0001$&\u0001')).replace(/\u0001\[صورة\] (https?:\/\/[^\u0001]+)\u0001/g, (_, u) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="صورة" style="display:block;max-width:180px;border-radius:8px;margin:4px 0"></a>`);
const plain = t => String(t ?? '').replace(/\[صورة\] https?:\/\/\S+/g, '📷 صورة');
const waLink = p => 'https://wa.me/962' + String(p || '').replace(/\D/g, '').replace(/^0/, '');

let toastT;
function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, bad ? 5000 : 2800); }
const errMsg = e => String(e?.message || e || 'صار خطأ');

async function rpc(fn, args = {}) { const {data, error} = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; }
async function fn(body) {
  const {data, error} = await sb.functions.invoke('bot-agent', {body});
  if (error) {
    let m = error.message;
    try { const j = await error.context.json(); m = j.error || m; } catch { /* */ }
    if (/Failed to send|not found|404/i.test(m)) m = 'دالة bot-agent مش منشورة على Supabase لسا';
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

/* ================= الحالة ================= */
const S = {me: null, tab: 'orders', set: {}, pages: [], products: [], ordF: 'review', ordQ: '', convQ: '', convPg: '', convSt: '', stats: {}, chat: [], wa: {}};
const can = () => S.me?.perm === 'edit';

/* ================= نوافذ ================= */
function modal(title, html, onSubmit, okText = 'حفظ') {
  $('#mtitle').textContent = title;
  $('#mbody').innerHTML = `<form id="mform">${html}${onSubmit ? `<div class="row" style="margin-top:10px"><button class="btn pri" id="msave">${okText}</button><button type="button" class="btn" data-act="mclose">إلغاء</button></div>` : ''}</form>`;
  $('#modal').hidden = false;
  const f = $('#mform');
  f.onsubmit = async e => {
    e.preventDefault(); if (!onSubmit) return;
    const b = $('#msave'); b.disabled = true;
    try { const r = await onSubmit(f); if (r !== false) closeModal(); } catch (er) { toast(errMsg(er), true); } finally { b.disabled = false; }
  };
  setTimeout(() => f.querySelector('input,textarea,select')?.focus(), 30);
}
const closeModal = () => { $('#modal').hidden = true; $('#mbody').innerHTML = ''; };
const val = (f, n) => f.elements[n]?.type === 'checkbox' ? f.elements[n].checked : (f.elements[n]?.value ?? '').trim();

/* ================= الدخول ================= */
async function boot() {
  const {data: {session}} = await sb.auth.getSession();
  $('#boot').hidden = true;
  if (!session) { $('#login').hidden = false; return; }
  try { S.me = await rpc('bot_me'); } catch (e) { S.me = null; }
  if (!S.me?.perm) {
    $('#login').hidden = false;
    $('#lerr').textContent = 'حسابك ما إله صلاحية على البوت. المدير بيعطيك صلاحية «bot» من صفحة المستخدمين.'; $('#lerr').hidden = false;
    return;
  }
  $('#login').hidden = true; $('#app').hidden = false; $('#meName').textContent = S.me.name || '';
  if (!can() && S.tab !== 'convs') S.tab = 'orders';
  await loadBase(); render();
  sb.channel('bot-orders').on('postgres_changes', {event: 'INSERT', schema: 'public', table: 'bot_orders'}, p => {
    beep(); toast(`🛒 طلب جديد #${p.new.no} — ${p.new.customer || ''}`);
    if (S.tab === 'orders') render(); else loadStats().then(drawTop);
  }).subscribe();
  setInterval(() => { if (document.visibilityState === 'visible') loadStats().then(() => { drawTop(); if (S.tab === 'orders' && $('#modal').hidden && $('#drawer').hidden) render(true); }); }, 30000);
}
$('#lform').onsubmit = async e => {
  e.preventDefault(); $('#lerr').hidden = true; $('#lbtn').disabled = true;
  const {error} = await sb.auth.signInWithPassword({email: $('#lemail').value.trim().toLowerCase(), password: $('#lpass').value});
  $('#lbtn').disabled = false;
  if (error) { $('#lerr').textContent = /Invalid/i.test(error.message) ? 'الإيميل أو كلمة السر غلط' : error.message; $('#lerr').hidden = false; return; }
  boot();
};
function beep() { try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = .15; o.start(); o.stop(a.currentTime + .25); } catch { /* */ } }

async function loadBase() {
  const [set, pages, prods] = await Promise.all([
    sb.from('bot_settings').select('*').eq('id', 1).maybeSingle().then(r => r.data || {}),
    sb.from('bot_pages').select('*').order('name').then(r => r.data || []),
    sb.from('bot_products').select('*').order('sort').order('name').then(r => r.data || [])]);
  Object.assign(S, {set, pages, products: prods});
  await loadStats();
}
async function loadStats() { try { S.stats = await rpc('bot_stats'); } catch { S.stats = {}; } await loadModelNow(); }
// أي موديل شغال هلأ: من ردود آخر 15 دقيقة
async function loadModelNow() {
  try {
    const {data} = await sb.from('bot_runs').select('model,action').gte('at', new Date(Date.now() - 15 * 60e3).toISOString()).in('action', ['reply', 'order', 'ask', 'modify', 'redo', 'error', 'handoff']).order('at', {ascending: false}).limit(30);
    const rows = data || [], last = rows.find(r => r.action !== 'error');
    const errs = rows.slice(0, 5).filter(r => r.action === 'error').length;
    S.modelNow = !rows.length ? null : errs >= 3 && (!last || rows.indexOf(last) > 2) ? 'down'
      : /→/.test(last?.model || '') ? 'backup' : /qwen|deepseek/i.test(last?.model || '') ? 'qwen' : /claude/i.test(last?.model || '') ? 'claude' : null;
  } catch { S.modelNow = null; }
}

/* ================= الهيكل ================= */
const has = r => can() || (S.me?.roles || []).includes(r);
const TABS = () => [has('orders') && ['orders', 'الطلبات', N(S.stats.review)], has('chats') && ['convs', 'المحادثات'], has('ads') && ['ads', '📊 الإعلانات'], has('stock') && ['stock', '📦 المخزون'], has('delivery') && ['dlv', '🚚 التوصيل'],
  has('products') && ['products', 'المنتجات'], has('learn') && ['learn', 'التعلّم والتجربة', N(S.stats.lessons_pending)], has('pages') && ['pages', 'الصفحات'], has('settings') && ['settings', 'الإعدادات'], S.me?.admin && ['ext', '🏢 العملاء']].filter(Boolean);
function drawTop() {
  const on = S.set.enabled, wa = S.stats.wa?.status;
  $('#topStatus').innerHTML = (can() ? `<button class="pill ${on ? 'on' : 'off'}" data-act="toggleBot" title="اضغط للتغيير">${on ? '● البوت شغّال' : '● البوت موقف'}</button>` : `<span class="pill ${on ? 'on' : 'off'}">${on ? '● البوت شغّال' : '● البوت موقف'}</span>`) +
    `<span class="pill ${wa === 'online' ? 'on' : ''}">واتساب: ${wa === 'online' ? 'متصل' : wa === 'qr' ? 'بستنى المسح' : 'مش متصل'}</span>` +
    ({qwen: '<span class="pill on" title="آخر ردود البوت من Qwen">🟢 الموديل: Qwen</span>',
      backup: '<span class="pill" style="background:#fff4d6;color:#8a5a00" title="Qwen واقف، والبوت شغال على الاحتياط Haiku. أول ما Qwen يرجع، الاحتياط بيوقف لحاله">🟡 الموديل: احتياط Haiku (Qwen واقف)</span>',
      claude: '<span class="pill on">🟢 الموديل: Claude</span>',
      down: '<span class="pill off" title="آخر الردود فشلت: لا Qwen ولا الاحتياط">🔴 الموديل واقف</span>'}[S.modelNow] || '');
  $('#tabs').innerHTML = TABS().map(([k, t, b]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-id="${k}">${t}${b ? `<span class="badge">${b}</span>` : ''}</button>`).join('');
}
async function render(quiet) {
  drawTop();
  const v = $('#view');
  if (!quiet) v.innerHTML = '<div class="empty"><div class="spin"></div></div>';
  if (!TABS().some(t => t[0] === S.tab)) S.tab = TABS()[0]?.[0] || 'orders';
  try { v.innerHTML = await ({orders: vOrders, convs: vConvs, ads: vAds, stock: vStock, dlv: vDlv, products: vProducts, learn: vLearn, pages: vPages, settings: vSettings, ext: vExt}[S.tab] || vOrders)(); }
  catch (e) { v.innerHTML = `<div class="card err">${esc(errMsg(e))}</div>`; }
  afterRender();
}
let afterFns = [];
function afterRender() { const f = afterFns; afterFns = []; f.forEach(x => x()); }

/* ================= الطلبات ================= */
const OST = {review: ['بانتظار المراجعة', 'warn'], confirmed: ['مؤكد', 'good'], rejected: ['مرفوض', 'bad']};
const WST = {pending: ['📤 بيستنى الواتساب', 'info'], sent: ['✅ انبعت للجروب', 'good'], failed: ['⚠ فشل الإرسال للجروب', 'bad']};
async function vOrders() {
  let q = sb.from('bot_orders').select('*').order('id', {ascending: false}).limit(150);
  if (S.ordF !== 'all') q = q.eq('status', S.ordF);
  if (S.ordQ) q = q.or(`customer.ilike.%${S.ordQ}%,phone.ilike.%${S.ordQ}%,no.eq.${N(S.ordQ) || 0}`);
  // فلتر التاريخ (أيام عمّان)
  if (S.ordFrom) q = q.gte('created_at', new Date(S.ordFrom + 'T00:00:00+03:00').toISOString());
  if (S.ordTo) q = q.lt('created_at', new Date(new Date(S.ordTo + 'T00:00:00+03:00').getTime() + 864e5).toISOString());
  if (S.ordFrom || S.ordTo) q = q.limit(1000);
  const {data: list, error} = await q; if (error) throw error;
  // مشاكل مفتوحة مع شركة التوصيل (للتنبيه ولعلامة على الطلب)
  const {data: iss} = await sb.from('bot_dlv_cases').select('id,conv_id,issue,kind').eq('status', 'issue').gte('created_at', new Date(Date.now() - 7 * 864e5).toISOString()).limit(200);
  S.dlvIss = {}; (iss || []).forEach(x => { if (x.conv_id) (S.dlvIss[x.conv_id] ||= []).push(x.issue); });
  const day = (n = 0) => new Date(Date.now() + 3 * 36e5 - n * 864e5).toISOString().slice(0, 10);
  const dq = [['اليوم', day(), day()], ['مبارح', day(1), day(1)], ['آخر 7 أيام', day(6), day()], ['هالشهر', day().slice(0, 8) + '01', day()], ['كل التواريخ', '', '']];
  const act = (list || []).filter(o => o.status !== 'rejected');
  const st = S.stats;
  const {data: bs} = await sb.from('bot_settings').select('dlv_postpone_day,dlv_postpone_why,dlv_run_closed_at,dlv_auto_push').eq('id', 1).maybeSingle();
  const pd = bs?.dlv_postpone_day && bs.dlv_postpone_day >= day() ? bs.dlv_postpone_day : '';
  const batch = iso => { const d = new Date(iso + 'T12:00:00Z'); if (d.getUTCDay() === 4) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };   // الخميس والجمعة جولة وحدة
  const ca = bs?.dlv_run_closed_at && batch(new Date(Date.parse(bs.dlv_run_closed_at) + 3 * 36e5).toISOString().slice(0, 10)) === batch(day()) ? bs.dlv_run_closed_at : '';
  const runBar = can() ? `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;${ca ? 'background:#e8f3ec;border-color:#9fd3b0' : ''}">
      ${ca ? `✅ <b>جولة اليوم طلعت</b> الساعة ${new Date(ca).toLocaleTimeString('ar-JO', {hour: '2-digit', minute: '2-digit'})}: الطلبات الجديدة من هلأ البوت بيحكيلها موعدها <b>بعد بكرة</b> (باسم اليوم)، والطلبات اللي قبل بتضل بكرة. بيرجع طبيعي لحاله مع الجولة الجاية (الخميس والجمعة جولة وحدة، بترجع الجمعة 12 بالليل).<span class="sp"></span><button class="btn sm" data-act="runOpen">تراجع</button>`
        : `🚚 الجولة لشركة التوصيل بتطلع الساعة 12 بالليل (الخميس والجمعة جولة وحدة بتطلع الجمعة بالليل). إذا طلّعتها بدري، اكبس هون لحتى البوت يحكي للطلبات الجديدة إنها بتوصل بعد بكرة.<span class="sp"></span><button class="btn sm" data-act="runClose" style="color:#b45309;border-color:#f5c36b">🚚 تسكير جولة اليوم</button>`}</div>
    <div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">📦 <b>إدخال طلبات البوت على برنامج التوصيل</b> ${bs?.dlv_auto_push ? pill('شغّال', 'good') : pill('طافي', '')}<small class="m">كل طلب بيتثبت بيدخل «قيد المراجعة» مع 👍 بالجروب، والتعديل والإلغاء بيتحدثوا هناك طالما الطرد ما طلع.</small><span class="sp"></span><button class="btn sm" data-act="dlvAuto" data-id="${bs?.dlv_auto_push ? '0' : '1'}">${bs?.dlv_auto_push ? 'إطفاء' : 'تشغيل'}</button></div>
    ${pd ? `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#fff7e6;border-color:#f5c36b">⏸ <b>تأجيل توصيل</b>: الطلبات اللي ما طلعت مع المندوب وموعدها لحد ${pd === day() ? 'اليوم' : esc(pd)} بتتأجل لأول يوم توصيل بعده (السبب للزبون: ${esc(bs.dlv_postpone_why || 'ضغط الطلبات')}).<span class="sp"></span><button class="btn sm" data-act="postponeOff">إلغاء التأجيل</button></div>` : ''}` : '';
  return `${runBar}<div class="kpis">
      <div class="kpi"><small>بانتظار المراجعة</small><b>${N(st.review)}</b></div>
      <div class="kpi"><small>طلبات اليوم</small><b>${N(st.today_orders)}</b></div>
      <div class="kpi"><small>مبيعات اليوم</small><b>${jd(st.today_total)}</b></div>
      <div class="kpi"><small>ردود البوت اليوم</small><b>${N(st.today_replies)}</b></div>
      <div class="kpi"><small>حوّل لموظفة اليوم</small><b>${N(st.today_handoffs)}</b></div>
      ${can() ? `<div class="kpi"><small>تكلفة اليوم</small><b>$${N(st.today_cost).toFixed(2)}</b></div>` : ''}</div>
    ${(iss || []).length ? `<div class="card" style="margin-bottom:10px;border-color:#f3c6c1;display:flex;align-items:center;gap:10px">⚠️ في <b>${iss.length}</b> مشكلة مفتوحة مع شركة التوصيل (تأخير بالرد، معاينة بدون موافقة، شكوى زبون…)<span class="sp"></span><button class="btn sm" data-act="dlvIssues">شوفها</button></div>` : ''}
    ${N(st.wa_failed) ? `<div class="card" style="margin-bottom:10px;border-color:#f3c6c1">⚠ في ${st.wa_failed} طلب ما انبعت لجروب الواتساب. افتح «مؤكدة» واضغط «إعادة إرسال».</div>` : ''}
    <div class="head"><div class="chips" style="margin:0">${[['review', 'بانتظار المراجعة'], ['confirmed', 'مؤكدة'], ['rejected', 'مرفوضة'], ['all', 'الكل']].map(([k, t]) => `<button class="chip ${S.ordF === k ? 'on' : ''}" data-act="ordF" data-id="${k}">${t}</button>`).join('')}</div>
      <span class="sp"></span><input id="ordQ" placeholder="بحث بالاسم أو الرقم" value="${esc(S.ordQ)}" style="width:200px"><button class="btn sm" data-act="newOrder">+ طلب يدوي</button></div>
    <div class="head" style="flex-wrap:wrap;gap:6px">${dq.map(([l, f, t]) => `<button class="btn sm ${(S.ordFrom || '') === f && (S.ordTo || '') === t ? 'pri' : ''}" data-act="ordDate" data-f="${f}" data-t="${t}">${l}</button>`).join('')}
      <input type="date" id="ordFrom" value="${S.ordFrom || ''}" style="width:auto;margin:0"> <span class="m">لـ</span> <input type="date" id="ordTo" value="${S.ordTo || ''}" style="width:auto;margin:0">
      ${S.ordFrom || S.ordTo ? `<span class="m">${(list || []).length} طلب · المجموع ${jd(act.reduce((a, o) => a + N(o.total), 0))}${act.length !== (list || []).length ? ` (بدون الملغي)` : ''}</span>` : ''}</div>
    <div class="orders">${(list || []).map(orderCard).join('') || '<div class="empty card">ما في طلبات هون 👌</div>'}</div>`;
}
function orderCard(o) {
  const [stt, stc] = OST[o.status] || [o.status, ''];
  const w = WST[o.wa_status];
  return `<div class="ord ${o.status}">
    <div class="t"><span class="no">#${o.no}</span>${pill(stt, stc)}${w ? pill(w[0], w[1]) : ''}${o.by_bot ? pill('🤖 البوت') : pill('✍ يدوي')}${o.edited ? pill('✏ معدّل') : ''}${o.conv_id && S.dlvIss?.[o.conv_id] ? `<span title="${esc(S.dlvIss[o.conv_id].join(' | '))}">${pill('⚠️ مشكلة توصيل', 'bad')}</span>` : ''}
      <small class="m">${esc(o.page_id ? pageName(o.page_id) : '')} · ${tm(o.created_at)}</small><span class="total">${jd(o.total)}</span></div>
    <div class="t"><span class="who">${esc(o.customer || '—')}</span><a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone || '')}</a>${o.phone ? `<a href="${waLink(o.phone)}" target="_blank" rel="noopener" class="m">واتساب</a>` : ''}${o.phone2 ? `<span dir="ltr" class="m">${esc(o.phone2)}</span>` : ''}</div>
    <div>📍 ${esc([o.city, o.address].filter(Boolean).join('، ') || '—')}</div>
    <ul>${(o.items || []).map(i => `<li>${esc(i.product)} × ${N(i.qty)} = <b>${jd(i.price)}</b></li>`).join('')}<li class="m">التوصيل: ${jd(o.delivery_fee)}</li></ul>
    ${o.notes ? `<div>📝 ${esc(o.notes)}</div>` : ''}
    ${o.reject_reason ? `<div class="err">سبب الرفض: ${esc(o.reject_reason)}</div>` : ''}${o.wa_error ? `<div class="err"><small>${esc(o.wa_error)}</small></div>` : ''}
    <div class="acts">
      ${o.status === 'review' ? `<button class="btn sm ok" data-act="ordOk" data-id="${o.id}">✅ تأكيد</button><button class="btn sm" data-act="ordEdit" data-id="${o.id}">✏ تعديل</button><button class="btn sm dng" data-act="ordNo" data-id="${o.id}">✕ رفض</button>` : ''}
      ${o.status === 'confirmed' && o.wa_status !== 'pending' ? `<button class="btn sm" data-act="ordWa" data-id="${o.id}">📤 ${o.wa_status === 'sent' ? 'إعادة إرسال' : 'إرسال'} للجروب</button>` : ''}
      ${o.status === 'confirmed' ? `<button class="btn sm dng" data-act="ordCancel" data-id="${o.id}">✕ إلغاء الطلب</button>` : ''}
      <button class="btn sm" data-act="ordCopy" data-id="${o.id}">📋 نسخ</button>
      ${o.conv_id ? `<button class="btn sm" data-act="openConv" data-id="${o.conv_id}">💬 المحادثة</button>` : ''}
    </div></div>`;
}
const pageName = id => S.pages.find(p => p.page_id === id)?.name || '';
const orderText = o => [`🛒 طلب #${o.no}`, `👤 ${o.customer || ''}`, `📞 ${o.phone || ''}${o.phone2 ? ' / ' + o.phone2 : ''}`, `📍 ${[o.city, o.address].filter(Boolean).join('، ')}`,
  ...(o.items || []).map(i => `📦 ${i.product} × ${i.qty} = ${i.price} د.أ`), `🚚 التوصيل: ${o.delivery_fee} د.أ`, `💰 المجموع: ${o.total} د.أ`, o.notes ? `📝 ${o.notes}` : ''].filter(Boolean).join('\n');
const getOrder = async id => { const {data, error} = await sb.from('bot_orders').select('*').eq('id', id).single(); if (error) throw error; return data; };

const cities = () => Object.keys(S.set.delivery_fees || {});
function orderForm(o, title, save) {
  o = o || {items: [{product: '', qty: 1, price: 0}], delivery_fee: 0};
  const prodOpts = sel => `<option value="">اختر…</option>` + S.products.map(p => `<option value="${esc(p.name)}" data-price="${N(p.price)}" ${p.name === sel ? 'selected' : ''}>${esc(p.name)} (${jd(p.price)})</option>`).join('') + (sel && !S.products.some(p => p.name === sel) ? `<option selected>${esc(sel)}</option>` : '');
  const row = i => `<div class="ir"><select name="ip">${prodOpts(i.product)}</select><input name="iq" type="number" min="1" value="${N(i.qty) || 1}" aria-label="الكمية"><input name="ipr" type="number" step="0.01" value="${N(i.price)}" aria-label="السعر"><button type="button" class="btn sm dng" data-act="irDel">✕</button></div>`;
  modal(title, `<div class="grid2">
      <label>الاسم<input name="customer" value="${esc(o.customer)}" required></label>
      <label>الموبايل<input name="phone" value="${esc(o.phone)}" required dir="ltr" inputmode="tel"></label>
      <label>موبايل ثاني<input name="phone2" value="${esc(o.phone2)}" dir="ltr" inputmode="tel"></label>
      <label>المدينة<input name="city" value="${esc(o.city)}" list="cityList" required></label></div>
    <datalist id="cityList">${cities().map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <label>العنوان<input name="address" value="${esc(o.address)}"></label>
    <div style="font-weight:600;font-size:13.5px;margin-bottom:4px">المنتجات <small class="m">(المنتج · الكمية · سعر البند)</small></div>
    <div class="itemsEd" id="irs">${(o.items || []).map(row).join('')}</div>
    <button type="button" class="btn sm" data-act="irAdd" style="margin-bottom:10px">+ منتج</button>
    <div class="grid2"><label>التوصيل<input name="delivery_fee" type="number" step="0.01" value="${N(o.delivery_fee)}"></label>
      <label>المجموع<input id="oTot" readonly value="${N(o.total)}"></label></div>
    <label>ملاحظات<input name="notes" value="${esc(o.notes)}"></label>`, async f => {
      const items = $$('#irs .ir').map(r => ({product: r.querySelector('[name=ip]').value, qty: N(r.querySelector('[name=iq]').value) || 1, price: N(r.querySelector('[name=ipr]').value)})).filter(i => i.product);
      if (!items.length) { toast('ضيف منتج واحد على الأقل', true); return false; }
      await save({customer: val(f, 'customer'), phone: val(f, 'phone'), phone2: val(f, 'phone2'), city: val(f, 'city'), address: val(f, 'address'), notes: val(f, 'notes'), delivery_fee: N(val(f, 'delivery_fee')), items});
    });
  const recalc = () => { const g = $$('#irs .ir').reduce((s, r) => s + N(r.querySelector('[name=ipr]').value), 0); $('#oTot').value = g + N($('[name=delivery_fee]').value); };
  $('#mform').addEventListener('input', e => {
    const r = e.target.closest('.ir');
    if (r && (e.target.name === 'ip' || e.target.name === 'iq')) { const p = S.products.find(x => x.name === r.querySelector('[name=ip]').value); if (p) r.querySelector('[name=ipr]').value = N(p.price) * (N(r.querySelector('[name=iq]').value) || 1); }
    if (e.target.name === 'city') { const fee = (S.set.delivery_fees || {})[e.target.value]; if (fee != null) $('[name=delivery_fee]').value = fee; }
    recalc();
  });
  $('#mform').addEventListener('change', () => $('#mform').dispatchEvent(new Event('input')));
  window._rowTpl = row;
  recalc();
}

/* ================= المحادثات ================= */
async function vConvs() {
  const list = await rpc('bot_convs', {q: S.convQ, lim: 120, pg: S.convPg || null, st: S.convSt || null});
  const waiting = c => c.bot_handoff && c.last_dir === 'in';
  const st = c => c.bot_handoff ? pill(waiting(c) ? '⏰ محوّلة ومستني رد ' + ago(c.last_at).replace('قبل ', '') : '🙋 محوّلة لموظفة', 'warn') : c.bot_paused_until && Date.parse(c.bot_paused_until) > Date.now()
    ? pill(Date.parse(c.bot_paused_until) - Date.now() > 864e5 * 30 ? '⛔ موقف نهائي' : '⏸ موقف لحد ' + new Date(c.bot_paused_until).toLocaleTimeString('ar-JO', {hour: '2-digit', minute: '2-digit'}), 'info') : pill('🤖 البوت شغّال', 'good');
  const pages = (S.pages || []).filter(p => p.enabled);
  const sel = (id, cur, opts) => `<select id="${id}" style="width:auto;margin:0">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const nWait = list.filter(waiting).length;
  return `<div class="head"><h1>المحادثات</h1><span class="m">آخر 7 أيام</span><span class="sp"></span>
      ${sel('convPg', S.convPg, [['', 'كل الصفحات'], ...pages.map(p => [p.page_id, p.name || p.page_id])])}
      ${sel('convSt', S.convSt, [['', 'كل الحالات'], ['handoff', '🙋 محوّلة لموظفة'], ['bot', '🤖 البوت شغّال'], ['paused', '⏸ موقفة'], ['order', '🛒 فيها طلب']])}
      <input id="convQ" placeholder="بحث" value="${esc(S.convQ)}" style="width:160px"></div>
    ${nWait ? `<div class="card" style="background:#fff7e6;border-color:#f5c36b;margin-bottom:10px">⏰ <b>${nWait}</b> زبون محوّل لموظفة وآخر رسالة منه، يعني لسا ما حدا رد عليه.</div>` : ''}
    <div class="convs">${list.map(c => `<div class="conv" data-act="openConv" data-id="${c.id}">
      <div class="c1"><div><b>${esc(c.customer || 'زبون')}</b> <small class="m">${esc(c.channel || '')} · ${esc(c.page_name || '')}</small></div><div class="m">${esc(plain(c.last_text))}</div></div>
      <div style="text-align:left">${st(c)}${c.order_no ? '<br>' + pill('🛒 #' + c.order_no, 'info') : ''}<br><small class="m">${ago(c.last_at)}</small></div></div>`).join('') || '<div class="empty card">ما في محادثات لسا. تأكد إنه البوت شغّال على صفحة من «الصفحات».</div>'}</div>`;
}
async function openConv(id) {
  const d = $('#drawer'), b = $('#dbody');
  d.hidden = false; b.innerHTML = '<div class="empty"><div class="spin"></div></div>';
  const [msgs, convs] = await Promise.all([rpc('bot_conv_msgs', {cid: id}), rpc('bot_convs', {q: '', lim: 1, cid: id})]);
  const c = convs.find(x => x.id === id) || {};
  const paused = c.bot_handoff || (c.bot_paused_until && Date.parse(c.bot_paused_until) > Date.now());
  b.innerHTML = `<div class="dtop"><div class="row"><b>${esc(c.customer || 'زبون')}</b><small class="m">${esc(c.page_name || '')}</small><span style="flex:1"></span><button class="btn sm" data-act="dclose">✕</button></div>
      <div class="row">${paused ? `<button class="btn sm ok" data-act="cvPause" data-id="${id}" data-m="0">▶ رجّع البوت</button>` : `<button class="btn sm" data-act="cvPause" data-id="${id}" data-m="60">⏸ وقف ساعة</button><button class="btn sm" data-act="cvPause" data-id="${id}" data-m="-1" style="color:#b42318">⛔ وقف نهائي</button>`}
        <button class="btn sm" data-act="cvOrder" data-id="${id}">🛒 طلب يدوي</button></div>
      ${c.bot_handoff ? '<small class="m">البوت حوّلها لموظفة ووقف. ردّوا عليه من صندوق الرسائل، وبعدين رجّعوا البوت إذا بدكم.</small>' : ''}</div>
    <div class="msgs" id="cmsgs">${msgs.map(m => {
      const cls = m.dir === 'in' ? 'in' : m.dir === 'note' ? 'note' : m.by === 'البوت' ? 'bot' : 'hum';
      return `<div class="bub ${cls}">${cls === 'bot' ? `<button class="teach" title="علّم البوت الرد الصح" data-act="teach" data-id="${m.id}">🎓</button>` : ''}${msgHtml(m.text)}<small>${cls === 'bot' ? '🤖 البوت · ' : cls === 'hum' ? esc(m.by || 'موظفة') + ' · ' : ''}${tm(m.at)}</small></div>`;
    }).join('') || '<div class="empty">ما في رسائل</div>'}</div>
    <div class="reply"><textarea id="cvReply" rows="2" placeholder="اكتب ردك للزبون…"></textarea><button class="btn pri" data-act="cvSend" data-id="${id}">إرسال</button></div>`;
  b._msgs = msgs; b._conv = c;
  const box = $('#cmsgs'); box.scrollTop = box.scrollHeight;
}
function teach(msgId) {
  const msgs = $('#dbody')._msgs || [], i = msgs.findIndex(m => String(m.id) === String(msgId)), m = msgs[i];
  const q = [...msgs.slice(0, i)].reverse().find(x => x.dir === 'in');
  modal('🎓 علّم البوت', `<p class="m" style="margin-top:0">اكتب شو كان لازم يرد. هاد الدرس بيستخدمه البوت بكل المحادثات الجاية${can() ? '' : ' (بعد موافقة المدير)'}.</p>
    <label>الزبون حكى<textarea name="q" rows="2">${esc(plain(q?.text))}</textarea></label>
    <label>البوت ردّ<textarea rows="2" disabled>${esc(m?.text || '')}</textarea></label>
    <label>الرد الصح<textarea name="a" rows="3" required></textarea></label>`, async f => {
    await rpc('bot_lesson_suggest', {txt: `لما الزبون يحكي مثل: «${val(f, 'q')}» — الرد الصح: «${val(f, 'a')}»`, pid: $('#dbody')._conv?.page_id || null});
    toast(can() ? 'انحفظ الدرس، والبوت رح يستخدمه' : 'انبعت للمدير يوافق عليه'); loadStats().then(drawTop);
  });
}

/* ================= المنتجات ================= */
async function vProducts() {
  S.products = (await sb.from('bot_products').select('*').order('sort').order('name')).data || [];
  return `<div class="head"><h1>المنتجات</h1><span class="m">البوت ما بيحكي غير اللي مكتوب هون. أي سعر أو معلومة مش هون، بيحوّل لموظفة.</span><span class="sp"></span><button class="btn pri" data-act="prod">+ منتج</button></div>
    <div class="list">${S.products.map(p => `<div class="item">${p.images?.[0] ? `<img src="${esc(p.images[0])}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:10px">` : ''}<div class="c1"><b>${esc(p.name)}</b> ${p.available ? '' : pill('خلص', 'bad')}
      <div><b>${jd(p.price)}</b>${p.old_price ? ` <s class="m">${jd(p.old_price)}</s>` : ''}${p.cost != null ? ` · <small class="m">الكلفة ${jd(p.cost)}</small>` : ` · <small class="err">ناقص: الكلفة</small>`}${p.offers ? ` · <span class="m">عروض: ${esc(p.offers)}</span>` : ''}</div>
      <small class="m">${esc((p.info || '').slice(0, 140))}${(p.info || '').length > 140 ? '…' : ''}</small>
      ${p.info && (p.faq || String(p.info).length > 300) ? '' : `<br><small class="err">${!p.info ? 'ناقص: المعلومات. ' : ''}${!p.faq && String(p.info || '').length <= 300 ? 'ناقص: الأسئلة المتكررة.' : ''}</small>`}</div>
      <button class="btn sm" data-act="prod" data-id="${p.id}">تعديل</button></div>`).join('') || '<div class="empty card">ضيف منتجاتك (الـ20 صنف). كل ما كتبت معلومات وأسئلة أكثر، البوت بيرد أحسن.</div>'}</div>`;
}
function prodForm(id) {
  const p = S.products.find(x => x.id === id) || {available: true, sort: S.products.length};
  modal(p.id ? 'تعديل ' + p.name : 'منتج جديد', `<div class="grid2">
      <label>اسم المنتج<input name="name" value="${esc(p.name)}" required></label>
      <label>أسماء ثانية بيحكيها الزباين<input name="aliases" value="${esc(p.aliases)}" placeholder="مفصولة بفاصلة"></label>
      <label>السعر (د.أ)<input name="price" type="number" step="0.01" value="${p.price ?? ''}" required></label>
      <label>السعر قبل الخصم<input name="old_price" type="number" step="0.01" value="${p.old_price ?? ''}"></label>
      <label>كلفة الحبة عليك (د.أ)<input name="cost" type="number" step="0.01" value="${p.cost ?? ''}" placeholder="للربح بتقرير الإعلانات"></label></div>
    <label>العروض<input name="offers" value="${esc(p.offers)}" placeholder="مثال: حبتين بـ 25، ثلاث حبات بـ 35"><span class="hint">اكتب العرض مع رقم السعر الكلي بالزبط، البوت ما بيقبل أي سعر مش مكتوب.</span></label>
    <label>معلومات المنتج<textarea name="info" rows="5" placeholder="المزايا، المقاسات، الألوان، طريقة الاستخدام، لمين مناسب…">${esc(p.info)}</textarea></label>
    <label>أسئلة متكررة وجوابها<textarea name="faq" rows="5" placeholder="س: كم بيدوم الشحن؟&#10;ج: …">${esc(p.faq)}</textarea></label>
    <div style="font-weight:600;font-size:13.5px;margin-bottom:4px">الصور <small class="m">(لحد 4، البوت بيبعتها لما الزبون يطلب يشوف المنتج)</small></div>
    <div class="imgs" id="pImgs">${(p.images || []).map(imgThumb).join('')}<label class="imgAdd">+ صورة<input type="file" accept="image/*" multiple id="pImgIn" hidden></label></div>
    <div class="row"><label class="switch"><input type="checkbox" name="available" ${p.available ? 'checked' : ''}> متوفر</label>
      <label class="switch" title="منتج استعمال شخصي: البوت ما بيوعد بالمعاينة، وبيوضّح إنها ممنوعة بقرار غرفة الصناعة والتجارة والمواصفات"><input type="checkbox" name="no_inspect" ${p.no_inspect ? 'checked' : ''}> 🚫 ممنوع المعاينة</label>
      <label style="width:110px">الترتيب<input name="sort" type="number" value="${N(p.sort)}"></label></div>
    ${p.id ? `<button type="button" class="btn sm dng" data-act="prodDel" data-id="${p.id}">حذف المنتج</button>` : ''}`, async f => {
    const row = {name: val(f, 'name'), aliases: val(f, 'aliases'), price: N(val(f, 'price')), old_price: val(f, 'old_price') ? N(val(f, 'old_price')) : null,
      offers: val(f, 'offers'), info: val(f, 'info'), faq: val(f, 'faq'), available: val(f, 'available'), no_inspect: val(f, 'no_inspect'), sort: N(val(f, 'sort')), cost: val(f, 'cost') === '' ? null : N(val(f, 'cost')),
      images: $$('#pImgs [data-url]').map(x => x.dataset.url), updated_at: new Date().toISOString()};
    const r = p.id ? await sb.from('bot_products').update(row).eq('id', p.id) : await sb.from('bot_products').insert(row);
    if (r.error) throw r.error; toast('انحفظ'); render();
  });
}

const imgThumb = u => `<div class="imgT" data-url="${esc(u)}"><img src="${esc(u)}" alt=""><button type="button" data-act="imgDel" aria-label="حذف">✕</button></div>`;
// تصغير الصورة قبل الرفع (أسرع للزبون وأوفر بالتخزين)
async function shrink(file, max = 1280) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
}
async function uploadImgs(files) {
  const box = $('#pImgs'); if (!box) return;
  for (const f of files) {
    if ($$('#pImgs [data-url]').length >= 4) { toast('بالكثير 4 صور للمنتج', true); break; }
    try {
      const blob = await shrink(f), path = `p/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const {error} = await sb.storage.from('bot-products').upload(path, blob, {contentType: 'image/jpeg', upsert: false});
      if (error) throw error;
      const url = sb.storage.from('bot-products').getPublicUrl(path).data.publicUrl;
      box.querySelector('.imgAdd').insertAdjacentHTML('beforebegin', imgThumb(url));
    } catch (e) { toast('ما انرفعت الصورة: ' + errMsg(e), true); }
  }
}

/* ================= التعلّم والتجربة ================= */
async function vLearn() {
  const {data: ls} = await sb.from('bot_lessons').select('*').order('active').order('id', {ascending: false});
  const pend = (ls || []).filter(l => !l.active), act = (ls || []).filter(l => l.active);
  const lrow = l => `<div class="item"><div class="c1">${esc(l.text)}<br><small class="m">${{manual: 'يدوي', correction: 'تصحيح', auto: 'من المحادثات'}[l.source] || ''}${l.created_by ? ' · ' + esc(l.created_by) : ''}${l.page_id ? ' · ' + esc(pageName(l.page_id)) : ''}</small></div>
    ${l.active ? '' : `<button class="btn sm ok" data-act="lesOk" data-id="${l.id}">✓ اعتمد</button>`}<button class="btn sm" data-act="lesEdit" data-id="${l.id}">تعديل</button><button class="btn sm dng" data-act="lesDel" data-id="${l.id}">✕</button></div>`;
  return `<div class="cols" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px">
    <div>
      <div class="head"><h1>الدروس</h1><span class="sp"></span><button class="btn sm" data-act="lesNew">+ درس</button><button class="btn sm" data-act="learnAuto">🎓 دروس من آخر أسبوع</button><button class="btn sm" data-act="learnSales">📈 تعلّم من المبيعات</button></div>
      <div class="card" style="margin-bottom:12px"><b>📚 التعلّم الكبير</b><p class="m" style="margin:4px 0 8px">بيقرأ آخر المحادثات اللي ردّت فيها البنات، وبيطلّع الأسئلة المتكررة لكل منتج مع أحسن جواب، ودروس بالأسلوب. إنت بتراجع وبتعتمد.</p>
        <div class="row"><select id="lfPage" style="width:auto"><option value="">كل الصفحات</option>${S.pages.map(p => `<option value="${esc(p.page_id)}">${esc(p.name || p.page_id)}</option>`).join('')}</select>
        <select id="lfN" style="width:auto"><option value="100">آخر 100 محادثة</option><option value="300" selected>آخر 300 محادثة</option><option value="500">آخر 500 محادثة</option></select>
        <button class="btn sm pri" data-act="learnFaq">ابدأ</button></div><div id="lfProg" class="m" style="margin-top:6px"></div></div>
      <p class="m" style="margin-top:0">البوت بيلتزم بهالدروس بكل رد. التصحيحات من المراجعة ومن زر 🎓 بالمحادثات بتوصل هون وبتستنى موافقتك.</p>
      ${pend.length ? `<div class="sec"><h2>بتستنى موافقتك (${pend.length})</h2><div class="list">${pend.map(lrow).join('')}</div></div>` : ''}
      <div class="sec"><h2>شغّالة (${act.length})</h2><div class="list">${act.map(lrow).join('') || '<div class="empty card">ما في دروس لسا</div>'}</div></div>
    </div>
    <div>
      <div class="head"><h1>جرّب البوت</h1><span class="sp"></span><select id="tPage" style="width:auto">${S.pages.map(p => `<option value="${esc(p.page_id)}">${esc(p.name || p.page_id)}</option>`).join('') || '<option value="">بدون صفحة</option>'}</select><button class="btn sm" data-act="chatReset">من جديد</button></div>
      <p class="m" style="margin-top:0">احكي معه كأنك زبون. ما بينبعت إشي لحدا وما بينسجّل طلب.</p>
      <div class="chat"><div class="msgs" id="tmsgs">${chatHtml()}</div>
        <form id="tform"><input id="tin" placeholder="اكتب كزبون…" autocomplete="off"><button class="btn pri">إرسال</button></form></div>
    </div></div>`;
}
function chatHtml() {
  return S.chat.map(m => m.from === 'customer' ? `<div class="bub in">${esc(m.text)}</div>`
    : `<div class="bub bot">${esc(m.text)}${(m.imgs || []).map(u => `<img src="${esc(u)}" alt="" style="display:block;max-width:160px;border-radius:8px;margin-top:6px">`).join('')}${m.dbg ? `<div class="dbg">${m.dbg}</div>` : ''}</div>`).join('') || '<div class="empty">ابدأ المحادثة… مثلاً: «كم سعر …؟»</div>';
}

/* ================= الصفحات ================= */
let pagesCache = null;
async function vPages() {
  if (!S.wa?.groups) S.wa = (await sb.from('bot_wa').select('*').eq('id', 1).maybeSingle()).data || {};
  const groups = S.wa.groups || [];
  const saved = new Map(S.pages.map(p => [p.page_id, p]));
  const meta = pagesCache;
  const rows = (meta?.pages || S.pages.map(p => ({id: p.page_id, name: p.name, linked: true, assigned: true, bot: p}))).map(p => ({...p, bot: saved.get(p.id) || p.bot}));
  return `<div class="head"><h1>الصفحات</h1><span class="sp"></span><button class="btn" data-act="health">🩺 فحص الربط</button><button class="btn pri" data-act="syncPages">🔄 مزامنة كل الصفحات</button></div>
    <p class="m" style="margin-top:0">شغّل البوت على الصفحات اللي بدك. «تأكيد تلقائي» = الطلب بيتأكد وبيروح عالجروب بدون مراجعة.</p>
    ${meta?.errors?.length ? `<div class="card err" style="margin-bottom:10px"><small>${meta.errors.map(esc).join('<br>')}</small></div>` : ''}
    ${!meta ? '<div class="card m" style="margin-bottom:10px">اضغط «مزامنة» عشان تجيب كل صفحات البزنس، حتى اللي مش ظاهرة.</div>' : ''}
    <div class="list">${rows.map(p => {
      const b = p.bot;
      const state = !p.assigned ? pill('مش معطاة لمستخدم النظام', 'bad') : !p.linked ? pill('مش مربوطة', 'warn') : pill('مربوطة', 'good');
      return `<div class="item"><div class="c1"><b>${esc(p.name)}</b> ${state} ${p.ig ? pill('IG @' + esc(p.ig), 'info') : ''}<br><small class="m">${esc(p.business || '')} ${p.id}</small>
        ${!p.assigned ? '<br><small class="m">من إعدادات البزنس ← مستخدمو النظام ← تعيين أصول ← هالصفحة ← تحكم كامل. وبعدين مزامنة.</small>' : ''}
        ${p.linked ? `<div class="row" style="margin-top:6px"><label class="switch" style="margin:0"><input type="checkbox" data-pg="${p.id}" data-k="enabled" ${b?.enabled ? 'checked' : ''}> البوت شغّال</label>
          <label class="switch" style="margin:0"><input type="checkbox" data-pg="${p.id}" data-k="auto_confirm" ${b?.auto_confirm ? 'checked' : ''}> تأكيد تلقائي</label>
          <label style="margin:0;display:flex;gap:6px;align-items:center;font-weight:400">جروب الطلبات<select data-pgroup="${p.id}" style="width:auto;margin:0"><option value="">الجروب العام${S.set?.wa_group_name ? ' (' + esc(S.set.wa_group_name) + ')' : ''}</option>${groups.map(g => `<option value="${esc(g.id)}" ${g.id === b?.wa_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
          <button class="btn sm" data-act="pageCfg" data-id="${p.id}" data-name="${esc(p.name)}">تعليمات ومنتجات الصفحة</button>
          <button class="btn sm" data-act="linkIg" data-id="${p.id}">📷 ربط إنستا مباشر</button></div>` : ''}</div>
        ${p.assigned && !p.linked ? `<button class="btn sm pri" data-act="linkPage" data-id="${p.id}">ربط</button>` : ''}</div>`;
    }).join('') || '<div class="empty card">ما في صفحات</div>'}</div>`;
}
async function savePage(id, patch, name) {
  const cur = S.pages.find(p => p.page_id === id);
  const row = {page_id: id, name: name || cur?.name || pagesCache?.pages?.find(p => p.id === id)?.name || id, ...patch, updated_at: new Date().toISOString()};
  const {error} = await sb.from('bot_pages').upsert(row, {onConflict: 'page_id'});
  if (error) throw error;
  S.pages = (await sb.from('bot_pages').select('*').order('name')).data || [];
}

/* ================= الإعدادات ================= */
const MODELS = {anthropic: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'], deepseek: ['deepseek-chat', 'deepseek-reasoner'], openai: []};
async function vSettings() {
  const s = S.set = (await sb.from('bot_settings').select('*').eq('id', 1).maybeSingle()).data || {};
  const {data: wa} = await sb.from('bot_wa').select('*').eq('id', 1).maybeSingle();
  S.wa = wa || {};
  const keySet = await rpc('bot_key_set').catch(() => false);
  const online = wa?.seen_at && Date.now() - Date.parse(wa.seen_at) < 120000;
  const fees = Object.entries(s.delivery_fees || {}).map(([c, f]) => `${c} = ${f}`).join('\n');
  if (online && wa.status === 'qr' && wa.qr) afterFns.push(() => drawQr().catch(() => {}));
  if (can()) afterFns.push(() => drawStaff().catch(() => {}));
  afterFns.push(() => drawAiUse().catch(er => { const b = $('#aiUse'); if (b) b.innerHTML = `<p class="err">${esc(errMsg(er))}</p>`; }));
  return `<form id="sform">
    <div class="sec card"><h2>البوت</h2>
      <label class="switch"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''}> البوت شغّال</label>
      <div class="grid2"><label>اسم المتجر<input name="store_name" value="${esc(s.store_name)}"></label>
        <label>بيستنى قبل الرد (ثواني)<input name="delay_sec" type="number" value="${N(s.delay_sec)}"><span class="hint">عشان إذا الزبون بعت كذا رسالة يرد عليهم مرة وحدة</span></label></div>
      <label>تعليماتك للبوت (الأسلوب، شو يحكي، شو لأ)<textarea name="persona" rows="6" placeholder="مثال: احكي بصيغة المؤنث. اعرضي العرض دايماً. إذا سأل عن الضمان: 6 شهور…">${esc(s.persona)}</textarea></label>
      <div class="grid2"><label>أوقات الرد<select name="hours_mode">${[['always', 'دايماً'], ['hours', 'بس بهالساعات'], ['off_hours', 'بس برا هالساعات (لما البنات مش موجودين)']].map(([k, t]) => `<option value="${k}" ${s.hours_mode === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="row"><label style="flex:1">من<input name="hours_from" type="time" value="${String(s.hours_from || '09:00').slice(0, 5)}"></label><label style="flex:1">لـ<input name="hours_to" type="time" value="${String(s.hours_to || '23:00').slice(0, 5)}"></label></div></div>
      <label>حد يومي للردود<input name="daily_cap" type="number" value="${N(s.daily_cap)}"></label></div>

    <div class="sec card"><h2>إيقاف البوت من المحادثة</h2>
      <div class="grid2"><label>كلمات الإيقاف<input name="pause_words" value="${esc((s.pause_words || []).join('، '))}"><span class="hint">لما موظفة تبعت رسالة فيها وحدة منهم، البوت بيسكت عن هالزبون. مفصولة بفاصلة</span></label>
        <label>مدة الإيقاف (دقائق)<input name="pause_minutes" type="number" value="${N(s.pause_minutes)}"></label>
        <label>كلمات الرجوع<input name="resume_words" value="${esc((s.resume_words || []).join('، '))}"><span class="hint">ترجّع البوت يرد على هالزبون</span></label>
        <label>أي رد من موظفة بيوقفه (دقائق)<input name="human_pause_min" type="number" value="${N(s.human_pause_min)}"><span class="hint">0 = لأ، بس بالكلمات</span></label></div></div>

    <div class="sec card"><h2>مستوى الذكاء</h2>
      <p class="hint">بتحدد مين بيرد على الزباين. الفرق بالسعر كبير، فاختار حسب الأهم عندك: الدقة ولا التوفير.</p>
      <div class="aiopts">${AI_MODES.map(m => `<label class="aiopt ${(s.ai_mode || 'smart') === m.k ? 'on' : ''}"><input type="radio" name="ai_mode" value="${m.k}" ${(s.ai_mode || 'smart') === m.k ? 'checked' : ''}>
        <b>${m.t}</b><span>${m.d}</span><small>${m.c}</small></label>`).join('')}</div>
      <p class="hint">بيشتغل بس إذا الخدمة (بالإعدادات المتقدمة) Claude (Anthropic). التغيير بيمشي من الرد الجاي.</p>
      <div class="grid2" style="margin-top:6px">
        <label>رابط Qwen (Alibaba)<input name="qwen_url" dir="ltr" value="${esc(s.qwen_url || '')}" placeholder="https://ws-….ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1"><span class="hint">مفتاح Qwen بخانة «مفتاح الـ API» بالإعدادات المتقدمة</span></label>
        <label>موديل Qwen<input name="qwen_model" dir="ltr" value="${esc(s.qwen_model || 'qwen4-max')}"></label></div>
      <label class="switch"><input type="checkbox" name="qwen_think" ${s.qwen_think !== false ? 'checked' : ''}> 🧠 Qwen بيفكّر أكثر وقت تجميع وتثبيت الطلب (أدق بالعناوين والأرقام، أغلى شوي)</label>
      <label class="switch"><input type="checkbox" name="claude_off" ${s.claude_off ? 'checked' : ''}> 🚫 بدون Claude نهائياً (كل إشي على Qwen، حتى المهام الخلفية، وبدون رجوع لـ Sonnet إذا Qwen علّق)</label>
      <label class="switch"><input type="checkbox" name="voice_on" ${s.voice_on !== false ? 'checked' : ''}> 🎙️ البوت بيسمع الرسائل الصوتية (بيحوّلها لنص، بكل المستويات)</label>
      <label>💰 سقف الصرف اليومي ($)<input name="daily_budget" type="number" step="1" min="0" value="${N(s.daily_budget ?? 10)}"><span class="hint">لما صرف اليوم (بتوقيت عمّان) يوصل هالرقم، البوت بيكمّل باقي اليوم على Haiku (أرخص 20 مرة) بدل ما يوقف، وبيوصلك تنبيه. فاضي = 10. اكتب 0 بس إذا بدك بدون سقف.</span></label>
      <div id="aiUse"><div class="spin"></div></div></div>

    <details class="sec card"><summary><b>إعدادات متقدمة للنموذج</b> <span class="hint">(ما بدها تغيير عادةً)</span></summary>
      <div class="grid2"><label>الخدمة<select name="provider">${[['anthropic', 'Claude (Anthropic)'], ['qwen', 'Qwen (Alibaba)'], ['deepseek', 'DeepSeek'], ['openai', 'خدمة ثانية متوافقة مع OpenAI']].map(([k, t]) => `<option value="${k}" ${s.provider === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>النموذج<input name="model" value="${esc(s.model)}" list="mlist"><datalist id="mlist">${[...MODELS.anthropic, ...MODELS.deepseek].map(m => `<option value="${m}">`).join('')}</datalist><span class="hint">مقترح: claude-sonnet-5-5. أرخص: deepseek-chat</span></label>
        <label>رابط الخدمة (للخدمات الثانية)<input name="base_url" value="${esc(s.base_url)}" dir="ltr" placeholder="https://api.deepseek.com"></label>
        <label>مفتاح الـ API ${keySet ? pill('محفوظ ✓', 'good') : ''}<input name="api_key" type="password" dir="ltr" placeholder="${keySet ? 'اتركه فاضي إذا ما بدك تغيّره' : 'لـ DeepSeek وغيره. Claude بيستخدم سر Supabase'}"></label>
        <label>سعر الإدخال $/مليون توكن<input name="price_in" type="number" step="0.01" value="${N(s.price_in)}"></label>
        <label>سعر الإخراج $/مليون توكن<input name="price_out" type="number" step="0.01" value="${N(s.price_out)}"><span class="hint">بس للخدمات الثانية. أسعار Claude محسوبة لحالها بالنظام</span></label></div></details>

    <div class="sec card"><h2>الطلبات</h2>
      <label>متى الطلب بيعتبر مؤكد<select name="order_flow"><option value="direct" ${s.order_flow !== 'ask' ? 'selected' : ''}>أول ما يبعت المنتج والرقم والعنوان (بدون سؤال)</option><option value="ask" ${s.order_flow === 'ask' ? 'selected' : ''}>بعد ما البوت يبعت ملخص والزبون يحكي «تمام»</option></select></label>
      <label>رسالة تأكيد الطلب للزبون<textarea name="order_reply" rows="5">${esc(s.order_reply)}</textarea><span class="hint">{items} المنتجات والأسعار، {phone} الرقم، {address} العنوان، {name} الاسم، {fee} التوصيل، {total} المجموع، {no} رقم الطلب. كل هدول بيعبّيهم النظام، مش البوت.</span></label></div>
    <div class="sec card"><h2>التحويل لموظفة</h2>
      <p class="m" style="margin-top:0">لما البوت يحوّل زبون، بيبعت تنبيه على جروب الموظفات (بتختاره تحت بقسم الواتساب).</p>
      <label class="switch"><input type="checkbox" name="handoff_resume" ${s.handoff_resume !== false ? 'checked' : ''}> إذا ما حدا ردّ، البوت بيرجع يكمّل لحاله</label>
      <label>بعد قديش (دقائق)<input name="handoff_wait_min" type="number" min="1" max="2" value="${N(s.handoff_wait_min) || 1}"><span class="hint">دقيقة أو دقيقتين. بيكمّل باللي تعلّمه، وإذا السؤال مش مكتوب جوابه بيحكي للزبون إنه رح نتأكدله</span></label></div>
    <div class="sec card"><h2>التذكير لما الزبون ما يرد</h2>
      <label class="switch"><input type="checkbox" name="followup_on" ${s.followup_on ? 'checked' : ''}> شغّال</label>
      <div class="grid2"><label>بعد قديش من آخر رد للبوت (دقائق)<input name="followup_after_min" type="number" min="10" value="${N(s.followup_after_min) || 60}"></label>
        <label>كم مرة بالكثير لنفس الزبون<input name="followup_max" type="number" min="1" max="5" value="${N(s.followup_max) || 2}"></label></div>
      <label>رسالة التذكير<textarea name="followup_msg" rows="3">${esc(s.followup_msg)}</textarea><span class="hint">بتنبعت بس خلال 24 ساعة من آخر رسالة للزبون (شرط ميتا)، وبتوقف أول ما يرد أو يطلب</span></label></div>
    <div class="sec card"><h2>التوصيل والتأكيد</h2>
      <label>أسعار التوصيل (كل سطر: المدينة = السعر)<textarea name="fees" rows="6" dir="rtl">${esc(fees)}</textarea></label>
      <label class="switch"><input type="checkbox" name="confirm_notify" ${s.confirm_notify ? 'checked' : ''}> ابعت رسالة للزبون لما الطلب يتأكد من المراجعة</label>
      <label>رسالة التأكيد<input name="confirm_msg" value="${esc(s.confirm_msg)}"><span class="hint">{no} رقم الطلب، {total} المجموع، {name} الاسم</span></label></div>
    <div class="row" style="margin-bottom:16px"><button class="btn pri">حفظ الإعدادات</button></div></form>

    <div class="sec card"><h2>جروب الواتساب</h2>
      <p class="m" style="margin-top:0">الطلبات المؤكدة بتنبعت لجروب عن طريق برنامج صغير على كمبيوتر المكتب (واتساب ويب). اربطه برقم ثاني مش رقم الشركة.</p>
      <div class="row">${pill(online ? (wa.status === 'online' ? '● متصل' + (wa.me ? ' ' + esc(wa.me) : '') : '● بستنى مسح الكود') : '● البرنامج مش شغّال', online && wa.status === 'online' ? 'good' : 'bad')}
        ${wa?.seen_at ? `<small class="m">آخر اتصال ${ago(wa.seen_at)}</small>` : ''}</div>
      ${online && wa.status === 'qr' && wa.qr ? `<p>امسح الكود من واتساب ← الأجهزة المرتبطة ← ربط جهاز:</p><div class="qr" id="qrBox"></div>` : ''}
      ${(wa?.groups || []).length ? `<label style="margin-top:10px">الجروب اللي بتنبعت عليه الطلبات<select id="waGroup"><option value="">اختر…</option>${wa.groups.map(g => `<option value="${esc(g.id)}" ${g.id === s.wa_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <label>جروب الموظفات (تنبيه لما البوت يحوّل زبون)<select id="waGroup2"><option value="">بدون</option>${wa.groups.map(g => `<option value="${esc(g.id)}" ${g.id === s.wa_handoff_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <label>جروب شركة التوصيل (البوت بيقرأ رسائلهم وبيرد عليهم، وبيبلّغهم «زبون بستنى طلبه» بس إذا الطرد مع المندوب)<select id="waGroup4"><option value="">نفس جروب الموظفات</option>${wa.groups.map(g => `<option value="${esc(g.id)}" ${g.id === s.wa_delivery_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <label class="switch"><input type="checkbox" id="dlvOn" ${s.dlv_bot_on !== false ? 'checked' : ''}> البوت يرد على شركة التوصيل بالجروب (زبون ما بيرد، لاغي، تأجيل، عنوان، معاينة)</label>
        <label>رد البوت إذا الشركة سألت عن المعاينة<input id="dlvInspect" value="${esc(s.dlv_inspect_text ?? 'المعاينة ممنوعة إلا بعد التواصل مع محمد البني 0781082571')}"><span class="hint">هاد بيروح لشركة التوصيل بس، مش للزباين.</span></label>
        <label>أجرة التوصيل إذا الزبون ما استلم (د)<input id="retFee" type="number" step="0.5" value="${N(s.return_fee ?? 2)}"><span class="hint">البوت بيحكيها للزبون إذا بدو يرفض أو سأل عن الإرجاع.</span></label>
        <label>أرقام فريقنا بجروب التوصيل (البوت ما بيرد عليهم)<input id="dlvTeam" placeholder="0791234567, 0781234567" value="${esc(s.dlv_team_numbers ?? '')}"></label>
        <label>أرقام موظفين شركة التوصيل (اختياري: إذا عبّيتها البوت بيرد بس عليهم)<input id="dlvCo" placeholder="فاضي = أي حدا مش من فريقنا" value="${esc(s.dlv_company_numbers ?? '')}"></label>
        <label>إذا الشركة ما ردت على رسالتنا خلال (دقيقة) = مشكلة<input id="dlvLate" type="number" min="15" step="15" value="${N(s.dlv_late_min ?? 120)}"><span class="hint">بتطلع على الداشبورد (بساعات الدوام 9 الصبح لـ 9 بالليل).</span></label>
        <label>جروب الأسئلة (البوت بيسأل والبنات بيردّوا Reply)<select id="waGroup3"><option value="">نفس جروب الموظفات</option>${wa.groups.map(g => `<option value="${esc(g.id)}" ${g.id === s.wa_questions_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <label>إذا ما حدا جاوب السؤال، حوّل لموظفة بعد (دقائق)<input type="number" id="askWait" min="2" max="120" value="${s.ask_wait_min ?? 10}"></label>
        <label>ذكّر البنات إذا زبون محوّل ما انرد عليه بعد (دقائق، 0 = بدون)<input type="number" id="handoffAlert" min="0" max="240" value="${s.handoff_alert_min ?? 20}"></label>
        <label>الأرقام المسموح إلها تعلّم البوت وتنزّل منتجات من الجروب<input id="waAdmins" dir="ltr" placeholder="0790000000, 0780000000" value="${esc(s.wa_admins || '')}"><span class="hint">فاضي = أي حدا بجروب الأسئلة</span></label>
        <label>المنتجات والتعليمات الجديدة من الجروب بتنزل على صفحة<select id="waProdPage"><option value="">كل الصفحات</option>${(S.pages || []).filter(p => p.enabled).map(p => `<option value="${esc(p.page_id)}" ${p.page_id === s.wa_products_page ? 'selected' : ''}>${esc(p.name || p.page_id)}</option>`).join('')}</select></label>
        <label class="switch" style="margin-top:6px"><input type="checkbox" id="reviewOn" ${s.review_on !== false ? 'checked' : ''}> البوت يراجع أخطائه كل يوم (11 بالليل) ويبعت ملاحظات قليلة على جروب الأسئلة</label>
        <label>أكثر عدد ملاحظات باليوم<input type="number" id="reviewMax" min="1" max="5" value="${s.review_max ?? 3}"></label>
        <div class="row"><button class="btn sm pri" data-act="saveGroup">حفظ الجروبات</button><button class="btn sm" data-act="reviewNow">🔍 راجع أخطاء البوت هلأ</button></div>` : `<p class="m">${s.wa_group_name ? 'الجروب: ' + esc(s.wa_group_name) : 'بعد ما البرنامج يتصل، الجروبات بتطلع هون.'}</p>`}
      ${S.me.admin ? `<div style="margin-top:12px"><button class="btn sm" data-act="bridgeTok">🔑 رمز البرنامج</button> <a class="btn sm" href="wa-bridge.zip" download>⬇ تنزيل البرنامج</a></div>` : ''}
    </div>
    ${can() ? `<div class="sec card"><h2>📊 الإعلانات</h2>
      <div class="grid2"><label>حد كلفة الطلب<select id="cpaMode"><option value="fixed" ${s.cpa_mode !== 'pct' ? 'selected' : ''}>مبلغ ثابت للطلب</option><option value="pct" ${s.cpa_mode === 'pct' ? 'selected' : ''}>نسبة من قيمة الطلب</option></select></label>
        <label>المبلغ (د.أ)<input id="cpaMax" type="number" step="0.1" value="${s.cpa_max ?? 2}"></label>
        <label>أو النسبة (%)<input id="cpaPct" type="number" step="1" value="${s.cpa_pct ?? 20}"></label>
        <label>أجرة التوصيل على الطلب (د.أ)<input id="shipCost" type="number" step="0.1" min="0" value="${s.ship_cost ?? 2}"><span class="hint">بتنحسب على الطلبات اللي بتنسلم بس (المرفوض ما عليه إشي).</span></label>
        <label>نسبة التسليم (%)<input id="deliverPct" type="number" step="1" min="1" max="100" value="${s.deliver_pct ?? 85}"><span class="hint">كم طلب من كل 100 مؤكد بينسلم فعلاً. الربح بيتحسب عليها.</span></label>
        <label>رقم واتساب للتقارير<input id="repPhone" inputmode="tel" placeholder="07XXXXXXXX" value="${esc(s.wa_report_phone ?? '')}"><span class="hint">تقرير الإعلانات، وتقارير المخزون، وملخص البوت اليومي، وتنبيهات فحص الربط بيوصلوا على هالرقم بدل الجروب. فاضي = على الجروب.</span></label>
        <label>جروب تقرير الإعلانات (إذا ما في رقم)<select id="waGroup5"><option value="">نفس جروب الموظفات</option>${(wa?.groups || []).map(g => `<option value="${esc(g.id)}" ${g.id === s.wa_ads_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label></div>
      <label class="switch"><input type="checkbox" id="adsRep" ${s.ads_report_on !== false ? 'checked' : ''}> تقرير الإعلانات كل يوم 9:30 الصبح (عن مبارح)</label>
      <label class="switch"><input type="checkbox" id="stockRep" ${s.stock_report_on !== false ? 'checked' : ''}> تقارير المخزون: 3 العصر «كم بضاعة تشتري لآخر اليوم»، و12 بالليل ملخص اليوم</label>
      <div class="row"><button type="button" class="btn sm pri" data-act="saveAdsSet">حفظ</button><button type="button" class="btn sm" data-act="adsTest">ابعت تقرير مبارح هلأ</button></div></div>
    <div class="sec card"><h2>👥 صلاحيات الموظفين على البوت</h2><div id="staffBox"><div class="spin"></div></div>
      <p class="hint">الموظفين بينضافوا من النظام الرئيسي (المستخدمين). هون بتحدد شو كل واحد بيشوف ويعمل بشاشة البوت.</p></div>` : ''}`;
}
// مستويات الذكاء: الكلفة تقديرية من أرقام ردودنا الحقيقية (مع الكاش)
const AI_MODES = [
  {k: 'smart', t: '🧠 ذكي', per: 0.015, d: 'Claude Sonnet بيرد على كل الرسائل. أدق إشي باللهجة والقواعد والطلبات الصعبة (تعديل، إلغاء، إقناع).', c: 'تقريباً 1.5 سنت للرد'},
  {k: 'mid', t: '⚖️ متوسط (مقترح)', per: 0.008, d: 'Claude Haiku بيرد على الأسئلة قبل الطلب (أهلا، السعر، العرض، أسئلة جوابها مكتوب). أول ما الزبون يبلّش يطلب (رقم، عنوان، «بدي أطلب») أو أي إشي حساس (تعديل، إلغاء، شكوى، سؤال مش مكتوب، زبون إله طلب) بيتحوّل لحاله لـ Sonnet.', c: 'تقريباً 0.6 لـ 1 سنت للرد'},
  {k: 'qwen_mix', t: '🤝 Qwen + Sonnet للطلبات', per: 0.007, d: 'Qwen بيرد على الأسئلة والكلام العادي (بيشوف الصور وبيفهم الصوت). أول ما الزبون يبعت رقم أو عنوان أو يبلّش يطلب، أو أي تعديل أو إلغاء أو شكوى، Sonnet بيمسك المحادثة. إذا Qwen علّق، Sonnet بيرد لحاله.', c: 'تقريباً 0.7 سنت للرد'},
  {k: 'qwen', t: '⚡ Qwen لحاله', per: 0.004, d: 'Qwen4-Max بيرد على كل إشي بقواعد صارمة: أسئلة، صور، صوت، وطلبات. وقت الطلب بيفكّر أكثر إذا «التفكير وقت الطلب» مفعّل. إذا علّق، Sonnet بيرد لحاله.', c: 'تقريباً 0.3 لـ 0.5 سنت للرد'},
  {k: 'eco', t: '💰 اقتصادي', per: 0.0015, d: 'Claude Haiku بيرد على كل إشي. أرخص بكثير، بس ممكن يغلط أكثر بالطلبات الصعبة واللهجة. مناسب لصفحات تجربة أو ضغط عالي.', c: 'تقريباً 0.1 لـ 0.2 سنت للرد'},
];
async function drawAiUse() {
  const box = $('#aiUse'); if (!box) return;
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  let rows = [], off = 0;
  for (;;) {
    const {data, error} = await sb.from('bot_runs').select('at,action,model,cost,reason').gte('at', since).order('at').range(off, off + 999);
    if (error) throw error; rows = rows.concat(data || []); if (!data || data.length < 1000) break; off += 1000;
  }
  const dayOf = t => new Date(Date.parse(t) + 3 * 36e5).toISOString().slice(0, 10);
  const days = {}, today = dayOf(new Date().toISOString()), models = {};
  for (const r of rows) {
    const d = days[dayOf(r.at)] ||= {n: 0, c: 0, o: 0, uo: 0, ua: 0};
    if (r.action === 'order') d.o++;
    const up = /upsell:(offered|accepted|declined)/.exec(r.reason || ''); if (up) { if (up[1] === 'accepted') d.ua++; else if (up[1] === 'offered') d.uo++; }
    d.c += N(r.cost); if (!['followup', 'learn', 'test', 'error'].includes(r.action)) d.n++;
    if (dayOf(r.at) === today && N(r.cost) > 0) { const m = /→/.test(r.model) ? 'Haiku ثم Sonnet' : /haiku/.test(r.model) ? 'Haiku' : /sonnet/.test(r.model) ? 'Sonnet' : (r.model || 'ثاني'); (models[m] ||= {n: 0, c: 0}).n++; models[m].c += N(r.cost); }
  }
  const list = Object.entries(days).sort((a, b) => b[0].localeCompare(a[0]));
  const full = list.filter(([d]) => d !== today), avgN = full.length ? full.reduce((a, [, v]) => a + v.n, 0) / full.length : (days[today]?.n || 0);
  const t = days[today] || {n: 0, c: 0, o: 0, uo: 0, ua: 0};
  box.innerHTML = `<h3 style="margin:12px 0 6px">الاستهلاك</h3>
    <div class="kpis"><div class="kpi"><small>اليوم</small><b>$${t.c.toFixed(2)}</b><small>${t.n} رد · ${t.n ? (t.c / t.n * 100).toFixed(2) : 0} سنت للرد</small></div>
      <div class="kpi"><small>معدل الردود باليوم (آخر 7 أيام)</small><b>${Math.round(avgN)}</b></div>
      <div class="kpi"><small>⬆️ اب سيل اليوم</small><b>${t.ua} / ${Math.max(t.uo, t.ua)}</b><small>انقبل من اللي انعرض${t.uo ? ` · ${Math.round(t.ua / Math.max(t.uo, t.ua) * 100)}%` : ''}</small></div>
      ${AI_MODES.map(m => `<div class="kpi"><small>${m.t} لو اشتغل يوم كامل</small><b>~$${(avgN * m.per).toFixed(1)}</b><small>تقديري</small></div>`).join('')}</div>
    ${Object.keys(models).length ? `<p class="hint">اليوم حسب الموديل: ${Object.entries(models).map(([k, v]) => `${k} ${v.n} رد بـ $${v.c.toFixed(2)}`).join(' · ')}</p>` : ''}
    <table class="tbl"><tr><th>اليوم</th><th>الردود</th><th>الطلبات</th><th>⬆️ اب سيل (انقبل/انعرض)</th><th>الكلفة</th><th>للرد</th><th>للطلب</th></tr>${list.map(([d, v]) => `<tr><td>${d}</td><td>${v.n}</td><td>${v.o}</td><td>${v.uo + v.ua ? `${v.ua} / ${Math.max(v.uo, v.ua)}` : '—'}</td><td>$${v.c.toFixed(2)}</td><td>${v.n ? (v.c / v.n * 100).toFixed(2) : 0} سنت</td><td>${v.o ? (v.c / v.o * 100).toFixed(0) + ' سنت' : '—'}</td></tr>`).join('')}</table>
    <p class="hint">الكلفة هون حسب حساب النظام، وممكن تفرق شوي عن فاتورة Anthropic. الأيام قبل تحديث الأسعار محسوبة بالأسعار القديمة المكتوبة بالإعدادات.</p>`;
}
async function drawStaff() {
  const box = $('#staffBox'); if (!box) return;
  const list = await rpc('bot_staff_list').catch(e => { box.innerHTML = `<small class="err">${esc(errMsg(e))}</small>`; return null; });
  if (!list) return;
  const R = [['admin', 'مدير (كل إشي)'], ['orders', 'الطلبات'], ['chats', 'المحادثات'], ['ads', 'الإعلانات'], ['stock', 'المخزون'], ['delivery', 'التوصيل'], ['products', 'المنتجات'], ['learn', 'التعلّم'], ['pages', 'الصفحات'], ['settings', 'الإعدادات']];
  box.innerHTML = `<div style="overflow:auto"><table class="tbl" style="width:100%"><tr><th>الموظف</th>${R.map(r => `<th><small>${r[1]}</small></th>`).join('')}<th></th></tr>
    ${list.map(u => `<tr><td><b>${esc(u.name || '—')}</b><br><small class="m">${esc(u.role || '')}</small></td>
      ${R.map(([k]) => `<td style="text-align:center"><input type="checkbox" data-staff="${u.id}" value="${k}" ${(u.roles || []).includes(k) ? 'checked' : ''} ${u.role === 'مدير عام' ? 'disabled' : ''}></td>`).join('')}
      <td>${u.role === 'مدير عام' ? '<small class="m">مدير عام</small>' : `<button type="button" class="btn sm" data-act="staffSave" data-id="${u.id}">حفظ</button>`}</td></tr>`).join('')}</table></div>`;
}
async function drawQr() {
  const box = $('#qrBox'); if (!box || !S.wa.qr) return;
  try {
    if (!window.QRCode) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js'; s.onload = res; s.onerror = () => rej(new Error('qr')); document.head.appendChild(s); });
    box.innerHTML = ''; new window.QRCode(box, {text: S.wa.qr, width: 240, height: 240});
  } catch { box.innerHTML = '<small class="m">ما قدرت أعرض الكود هون. امسحه من شاشة البرنامج على الكمبيوتر.</small>'; }
}
const listOf = v => String(v || '').split(/[،,]/).map(x => x.trim()).filter(Boolean);


/* ================= الإعلانات والمبيعات ================= */
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const dayAdd = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const usd = v => '$' + (Math.round(N(v) * 100) / 100);
const n2 = v => v == null ? '—' : (Math.round(N(v) * 100) / 100);
/* ================= 🚚 حالات شركة التوصيل ================= */
const DK = {no_answer: '📵 ما بيرد', refuse: '✋ رافض/لاغي', postpone: '📅 تأجيل', address: '📍 العنوان', wrong_number: '☎ رقم غلط', inspect: '🔍 معاينة', courier_phone: '🛵 رقم المندوب', other: '❔ إشي ثاني', problem: '⚠️ غلط من الشركة', late: '⏰ الشركة ما ردت', complaint: '😠 الزبون اشتكى'};
const DS = {waiting: ['بنستنى الزبون', 'info'], answered: ['رجّعنا للشركة', 'good'], closed: ['مسكّرة', ''], unmatched: ['بدها موظفة', 'bad'], info: ['انرد عليها', ''], issue: ['⚠️ مشكلة', 'bad']};
const DLV_DEF = [
  ['no_answer', '📵 الزبون ما بيرد', 'مرحبا{الاسم} 🌹 مندوب التوصيل عم يحاول يتصل فيك بخصوص طلبك ومش قادر يوصلك. إيمتى بناسبك يتصل؟'],
  ['refuse', '✋ رافض أو لاغي', 'مرحبا{الاسم} 🌹 المندوب بلّغنا إنك ما بدك تستلم الطلب. صار إشي؟ احكيلي لنساعدك.'],
  ['postpone', '📅 بدو يأجل', 'مرحبا{الاسم} 🌹 المندوب بلّغنا إنك بدك تأجّل التوصيل. أي يوم ووقت بناسبك؟'],
  ['address', '📍 العنوان مش واضح', 'مرحبا{الاسم} 🌹 المندوب مش لاقي العنوان. ممكن تبعتلي العنوان بالتفصيل أو لوكيشن؟'],
  ['wrong_number', '☎ الرقم غلط', 'مرحبا{الاسم} 🌹 المندوب حاول يتصل على رقمك وما زبط. ابعتلي رقم بنقدر نوصلك عليه.'],
  ['courier_phone', '🛵 رقم المندوب', 'رقم المندوب: {رقم_المندوب} 🌹 بتقدر تتواصل معه مباشرة.'],
];
async function vDlv() {
  if (!S.set || S.set.dlv_texts === undefined) S.set = {...(S.set || {}), ...((await sb.from('bot_settings').select('dlv_texts,dlv_inspect_text').eq('id', 1).single()).data || {})};
  let q = sb.from('bot_dlv_cases').select('*').order('id', {ascending: false}).limit(200).gte('created_at', new Date(Date.now() - 3 * 864e5).toISOString());
  if (S.dlvSt) q = q.eq('status', S.dlvSt);
  const {data: list, error} = await q; if (error) throw error;
  const cnt = k => (list || []).filter(x => x.status === k).length;
  return `<div class="head"><h1>🚚 شركة التوصيل</h1><span class="sp"></span>
      ${[['', 'الكل'], ['issue', '⚠️ مشاكل الشركة'], ['unmatched', 'بدها موظفة'], ['waiting', 'بنستنى الزبون'], ['answered', 'رجّعنا للشركة'], ['closed', 'مسكّرة']].map(([k, l]) => `<button class="btn sm ${(S.dlvSt || '') === k ? 'pri' : ''}" data-act="dlvSt" data-id="${k}">${l}${k && !S.dlvSt ? ` <small>(${cnt(k)})</small>` : ''}</button>`).join('')}</div>
    <p class="hint">كل رسالة من الشركة بالجروب عن زبون بتطلع هون (آخر 3 أيام). البوت بيبعت للزبون، ولما يرد بيرجّع جوابه للشركة على نفس رسالتهم. <b>«بدها موظفة»</b> = البوت ما لقى الزبون أو ما قدر يبعتله: كمّلوا إنتوا.<br>علامات البوت على رسائل الشركة بالجروب: <b>✅</b> لقينا الزبون وبعتناله · <b>❓</b> ما لقينا الزبون (بدها موظفة) · <b>👀</b> لقيناه بس الموضوع بدو موظفة · <b>رد مكتوب</b> = المعاينة.</p>
    <details class="card" style="margin-bottom:10px"><summary><b>✏️ النصوص اللي بتنبعت للزبون</b> <small class="m">(بتقدر تعدّلها)</small></summary>
      <p class="hint">اكتب <b>{الاسم}</b> مكان اسم الزبون، و<b>{رقم_المندوب}</b> برسالة رقم المندوب. إذا فضّيت الخانة بيرجع للنص الافتراضي.</p>
      ${DLV_DEF.map(([k, l, d]) => `<label>${l}<textarea id="dt_${k}" rows="2" placeholder="${esc(d)}">${esc((S.set.dlv_texts || {})[k] || d)}</textarea></label>`).join('')}
      <label>🔍 رد البوت بالجروب إذا الشركة سألت عن المعاينة (للشركة بس)<input id="dt_inspect" value="${esc(S.set.dlv_inspect_text || '')}"></label>
      <button class="btn pri" data-act="dlvTexts">حفظ النصوص</button></details>
    <div class="card"><div style="overflow:auto"><table class="tbl"><tr><th>الوقت</th><th>شو</th><th>رسالة الشركة</th><th>الزبون</th><th>بعتنا للزبون</th><th>رجّعنا للشركة</th><th>الحالة</th><th></th></tr>
    ${(list || []).map(c => `<tr><td><small>${tm(c.created_at)}</small></td><td>${DK[c.kind] || esc(c.kind)}</td>
      <td>${c.issue ? `<b style="color:#c0392b">${esc(c.issue)}</b><br>` : ''}<small>${esc((c.summary || c.company_text || '').slice(0, 140))}</small>${c.barcode ? `<br><small class="m">🔖 ${esc(c.barcode)}</small>` : ''}</td>
      <td>${esc(c.customer || '')}${c.phone ? `<br><small dir="ltr" class="m">${esc(c.phone)}</small>` : ''}</td>
      <td><small>${esc(c.sent_text || '—')}</small></td><td><small>${esc(c.customer_reply || '—')}</small></td>
      <td>${pill(...(DS[c.status] || [c.status, '']))}</td>
      <td style="white-space:nowrap">${c.conv_id ? `<button class="btn sm" data-act="openConv" data-id="${c.conv_id}">💬</button>` : ''}${c.status !== 'closed' ? `<button class="btn sm" data-act="dlvClose" data-id="${c.id}">تسكير</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="m">ما في رسائل من الشركة بآخر 3 أيام 👌</td></tr>'}</table></div></div>`;
}

/* ================= 📦 المخزون ================= */
async function vStock() {
  const [st, mv, pr] = await Promise.all([rpc('bot_stock'), sb.from('bot_stock_moves').select('id,kind,qty,unit_cost,note,at,by_name,bot_products(name)').order('at', {ascending: false}).limit(40), sb.from('bot_products').select('id,price,cost')]);
  const PC = Object.fromEntries((pr.data || []).map(p => [p.id, p]));
  const rows = st || [], moves = mv.data || [];
  const n1 = v => v == null ? '<span class="m" title="ما في جرد لهالمنتج">؟</span>' : (Math.round(N(v) * 10) / 10);
  const K = {purchase: '🛒 شراء', count: '📋 جرد', adjust: '✏️ تعديل'};
  const open = r => r.stock == null ? null : N(r.stock) - N(r.bought_today) + N(r.sold_today);   // كان عندك أول اليوم
  const tot = rows.reduce((a, r) => ({open: a.open + N(open(r)), sold: a.sold + N(r.sold_today), left: a.left + Math.max(0, N(r.stock)), buy: a.buy + N(r.to_buy), bought: a.bought + N(r.bought_today)}), {open: 0, sold: 0, left: 0, buy: 0, bought: 0});
  const card = (t, v, c = '') => `<div class="card" style="flex:1;min-width:120px"><small class="m">${t}</small><div style="font-size:20px;font-weight:700${c}">${Math.round(v * 10) / 10} حبة</div></div>`;
  const opts = rows.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  const dt = t => t ? new Date(t).toLocaleString('ar-JO', {day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'}) : 'ما في جرد';
  const sorted = rows.slice().sort((x, y) => N(y.sold_today) - N(x.sold_today) || N(y.stock) - N(x.stock));
  return `<div class="head"><h1>📦 المخزون</h1><span class="sp"></span><button class="btn sm" data-act="tab" data-id="stock">تحديث</button></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:10px">
      ${card('بالمخزن أول اليوم', tot.open)}${card('اشترينا اليوم', tot.bought)}${card('انباع اليوم', tot.sold)}${card('متبقي هلأ', tot.left)}</div>
    ${(() => {   // 💰 الحسابات: قيمة البضاعة بالمستودع، ومشتريات ومبيعات اليوم
      let vCost = 0, vSale = 0, bCost = 0, sSale = 0, sCost = 0; const noCost = [];
      for (const r of rows) { const p = PC[r.id] || {}; const c = N(p.cost), pr = N(p.price), left = Math.max(0, N(r.stock));
        if (!c && (left || N(r.sold_today) || N(r.bought_today))) noCost.push(r.name);
        vCost += left * c; vSale += left * pr; bCost += N(r.bought_today) * c; sSale += N(r.sold_today) * pr; sCost += N(r.sold_today) * c; }
      const row = (l, v, b = false) => `<tr><td>${l}</td><td>${b ? '<b>' : ''}${n2(v)} د${b ? '</b>' : ''}</td></tr>`;
      return `<div class="card" style="margin-bottom:10px"><h2>💰 الحسابات</h2><div class="grid2"><table class="tbl"><tr><th colspan="2">البضاعة الموجودة بالمستودع هلأ</th></tr>
        ${row('قيمتها بسعر الشراء (رأس المال)', vCost, true)}${row('قيمتها بسعر البيع', vSale)}${row('الربح المتوقع إذا انباعت كلها', vSale - vCost)}</table>
        <table class="tbl"><tr><th colspan="2">اليوم</th></tr>${row('قيمة اللي اشتريناه (شراء)', bCost)}${row('قيمة اللي انباع (بيع)', sSale, true)}${row('كلفة اللي انباع (شراء)', sCost)}${row('الربح الخام من البضاعة', sSale - sCost)}</table></div>
        <p class="hint">سعر البيع = سعر الحبة الوحدة (العروض متل «حبتين بـ…» بتنزّله شوي). الربح الخام قبل التوصيل والإعلانات.${noCost.length ? `<br>⚠️ منتجات ما إلها كلفة شراء (حطها بالمنتجات عشان الحساب يطلع صح): ${noCost.map(esc).join('، ')}` : ''}</p></div>`;
    })()}
    <div class="card"><h2>المنتجات</h2><div style="overflow:auto"><table class="tbl"><tr><th>المنتج</th><th>بالمخزن أول اليوم</th><th>اشترينا اليوم</th><th>انباع اليوم</th><th>متبقي هلأ</th><th>متوقع ينباع لآخر اليوم</th></tr>
      ${sorted.map(r => `<tr><td><b>${esc(r.name)}</b>${r.available === false ? ' <small class="m">(مخفي)</small>' : ''}<br><small class="m" title="معدل البيع اليومي آخر 7 أيام">آخر جرد: ${dt(r.last_count_at)} · معدل يومي ${n1(r.avg_day)}</small></td>
        <td>${n1(open(r))}</td><td>${N(r.bought_today) ? '+' + n1(r.bought_today) : '—'}</td><td>${N(r.sold_today) ? '−' + n1(r.sold_today) : '—'}</td>
        <td>${r.stock != null && N(r.stock) < 0 ? `<b style="color:#c0392b" title="المباع أكثر من الموجود: في شراء ما انسجّل أو الجرد قديم">${n1(r.stock)}</b>` : `<b>${n1(r.stock)}</b>`}</td>
        <td title="من بيع آخر 7 أيام بنفس الساعات">${n1(r.expect_rest)}${N(r.expect_rest) > Math.max(0, N(r.stock)) ? ' <small style="color:#c0392b">⚠️ مش مكفي</small>' : ''}</td></tr>`).join('')}</table></div>
      <p class="hint"><b>متبقي هلأ</b> = بالمخزن أول اليوم + اشترينا − انباع. <b>انباع</b> = كل طلب تأكد (حتى لو لسا على الرف بستنى المندوب). <b>«؟»</b> يعني لسا ما عملت جرد للمنتج.</p></div>
    <div class="card"><h2>تسجيل حركة</h2>
      <div class="grid2"><label>المنتج<select id="stP">${opts}</select></label>
        <label>النوع<select id="stK"><option value="purchase">🛒 شراء (اشتريت بضاعة)</option><option value="count">📋 جرد (عدّ كل إشي بالمستودع، حتى الكراتين المجهزة)</option><option value="adjust">✏️ تعديل (تالف، مرتجع، هدية… بالسالب أو الموجب)</option></select></label>
        <label>الكمية (حبة)<input id="stQ" type="number" step="1" inputmode="numeric"></label>
        <label>سعر الحبة (اختياري)<input id="stC" type="number" step="0.01"></label>
        <label>ملاحظة<input id="stN" placeholder="مثلاً: من المورد أبو أحمد"></label></div>
      <button class="btn pri" data-act="stockAdd">حفظ</button>
      <p class="hint"><b>الجرد:</b> عدّ كل البضاعة بالمستودع زي ما هي (حتى الكراتين المجهزة اللي لسا ما أخذتها الشركة)، والنظام بيطرح لحاله الطلبات اللي لسا ما طلعت. <b>اليوم</b> بالمخزون بيخلص الساعة 2 بالليل (بعد الجولة).<br>أول مرة: اعمل <b>جرد</b> لكل منتج (كم حبة عندك هلأ). بعدها سجّل كل <b>شراء</b>، والنظام بينقص المباع لحاله من الطلبات.</p></div>
    <div class="card"><h2>آخر الحركات</h2><div style="overflow:auto"><table class="tbl"><tr><th>الوقت</th><th>المنتج</th><th>النوع</th><th>الكمية</th><th>سعر الحبة</th><th>ملاحظة</th><th>مين</th><th></th></tr>
      ${moves.map(m => `<tr><td><small>${new Date(m.at).toLocaleString('ar-JO', {day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'})}</small></td><td>${esc(m.bot_products?.name || '')}</td><td>${K[m.kind] || m.kind}</td><td>${m.qty}</td><td>${m.unit_cost ?? '—'}</td><td>${esc(m.note || '')}</td><td><small class="m">${esc(m.by_name || '')}</small></td>
        <td><button class="btn sm" data-act="stockDel" data-id="${m.id}">حذف</button></td></tr>`).join('') || '<tr><td colspan="8" class="m">لسا ما في حركات. ابدأ بجرد.</td></tr>'}</table></div></div>`;
}

async function vAds() {
  S.adsFrom ||= today(); S.adsTo ||= S.adsFrom;
  const key = S.adsFrom + '|' + S.adsTo;
  const R = S.adsR = (S.adsUseCache && S.adsR && S.adsKey === key) ? S.adsR : await fn({action: 'ads_report', from: S.adsFrom, to: S.adsTo});
  S.adsKey = key; S.adsUseCache = false;
  const t = R.total, set = R.settings || {};
  const RS = {ship_cost: N(set.ship_cost ?? 2), deliver_pct: N(set.deliver_pct ?? 85)}, RP = RS.deliver_pct / 100;
  const tgt = set.cpa_mode === 'pct' ? `${n2(set.cpa_pct)}% من قيمة الطلب` : `${n2(set.cpa_max)} د للطلب`;
  const quick = [['اليوم', today(), today()], ['مبارح', dayAdd(today(), -1), dayAdd(today(), -1)], ['آخر 7 أيام', dayAdd(today(), -6), today()], ['آخر 30 يوم', dayAdd(today(), -29), today()]];
  const live = (R.live || []).map(a => a.error ? `<div class="card err">⚠️ ${esc(a.name)}: ${esc(a.error)}</div>` :
    `<div class="card" style="flex:1;min-width:220px"><div class="row"><b>💳 ${esc(a.name)}</b><span class="sp"></span>${a.status === 1 ? pill('شغّال', 'good') : pill('⚠️ الحساب مش شغّال', 'bad')}</div>
      <div style="font-size:26px;font-weight:700;margin:6px 0">${usd(a.today)} <small class="m" style="font-size:13px">صرف اليوم لحد هلأ</small></div>
      <small class="m">المستحق: ${usd(a.balance)} · المصروف الكلي: ${usd(a.spent_total)}${a.spend_cap ? ' · سقف الصرف: ' + usd(a.spend_cap) : ''}</small></div>`).join('');
  // إذا ميتا ما رجّعت حالة الإعلانات: منعرض الكل بدل «الشغّالة» (عشان ما تطلع فاضية)، ومنحكي السبب
  const CS = R.campaigns || [];
  const noSt = R.ads.length && !R.ads.some(a => a.status), defF = noSt ? 'all' : 'on';
  const adsStF = a => ({on: a.status === 'ACTIVE', off: a.status && a.status !== 'ACTIVE', unknown: !a.product_id, guess: !a.mapped && !!a.product_id, unmapped: !a.product_id, all: true})[S.adsF || defF];
  const stErr = noSt ? `<div class="card" style="margin-bottom:10px;border-color:#f3c6c1">⚠ ما قدرنا نجيب حالة الإعلانات (شغّال أو موقف) من ميتا${(R.live || []).map(l => l.ads_error ? ': ' + esc(l.ads_error) : '').join('')}. الأرقام صح، بس فلتر الشغّالة والموقفة مش شغّال.</div>` : '';
  const kpi = (l, v, sub = '') => `<div class="card" style="flex:1;min-width:130px"><small class="m">${l}</small><div style="font-size:20px;font-weight:700">${v}</div>${sub ? `<small class="m">${sub}</small>` : ''}</div>`;
  const dec = x => `<span title="${esc(x.why)}">${x.d}</span> <small class="m">${esc(x.why)}</small>`;
  const prodOpts = (sel) => `<option value="">— مش معروف</option>${(S.products.length ? S.products : []).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`;
  if (!S.products.length) S.products = (await sb.from('bot_products').select('id,name').order('name')).data || [];
  // 📈 مقارنة بالفترة اللي قبلها + نمو آخر 14 يوم
  const nDays = Math.max(1, Math.round((Date.parse(S.adsTo) - Date.parse(S.adsFrom)) / 864e5) + 1);
  const pFrom = dayAdd(S.adsFrom, -nDays), pTo = dayAdd(S.adsFrom, -1), t14 = dayAdd(today(), -13);
  const dFrom = [pFrom, t14].sort()[0], dTo = [S.adsTo, today()].sort().reverse()[0];
  const dKey = dFrom + '|' + dTo;
  if (S.adsDailyKey !== dKey || !S.adsDaily) { S.adsDaily = await fn({action: 'ads_daily', from: dFrom, to: dTo}).catch(e => ({error: e.message})); S.adsDailyKey = dKey; }
  const DD = S.adsDaily || {};
  const sumR = (f, to) => { const L = (DD.days || []).filter(d => d.day >= f && d.day <= to); const x = L.reduce((a, d) => ({spend: a.spend + d.spend, jd: a.jd + d.spend_jd, msgs: a.msgs + d.msgs, orders: a.orders + d.orders, goods: a.goods + d.goods}), {spend: 0, jd: 0, msgs: 0, orders: 0, goods: 0}); x.cpa = x.orders ? x.jd / x.orders : null; x.conv = x.msgs ? x.orders / x.msgs * 100 : null; return x; };
  const cur = sumR(S.adsFrom, S.adsTo), prv = sumR(pFrom, pTo);
  const isToday = S.adsFrom === today() && S.adsTo === today();
  const delta = (a, b, lowerBetter = false) => { if (a == null || b == null || !b) return '<small class="m">—</small>'; const p = (a - b) / b * 100; const good = lowerBetter ? p < 0 : p > 0; const c = Math.abs(p) < 3 ? '#64748b' : good ? '#15803d' : '#b91c1c';
    return `<b style="color:${c}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${Math.abs(p).toFixed(0)}%</b>`; };
  const ST = DD.same_time;
  const cmpRow = (l, a, b, fmt, lowerBetter, note = '') => `<tr><td>${l}${note ? ` <small class="m">${note}</small>` : ''}</td><td><b>${a == null ? '—' : fmt(a)}</b></td><td>${b == null ? '—' : fmt(b)}</td><td>${delta(a, b, lowerBetter)}</td></tr>`;
  const pLbl = isToday ? `مبارح لنفس الساعة (${ST?.at || ''})` : nDays === 1 ? 'اليوم اللي قبله' : `الـ${nDays} أيام اللي قبلها`;
  const cmpHtml = DD.error ? `<div class="card err" style="margin-bottom:10px">⚠️ المقارنة ما اشتغلت: ${esc(DD.error)}</div>` : `<details class="card" style="margin-bottom:10px"><summary style="cursor:pointer;font-weight:700;font-size:16px">📈 مقارنة بـ${pLbl} والنمو (اضغط للفتح)</summary><table class="tbl">
      <tr><th></th><th>الفترة هاي</th><th>${pLbl}</th><th>الفرق</th></tr>
      ${isToday && ST ? cmpRow('الطلبات', ST.today.orders, ST.yesterday.orders, n => n) + cmpRow('المبيعات', ST.today.goods, ST.yesterday.goods, n => n2(n) + ' د') + cmpRow('محادثات من إعلانات', ST.today.convs, ST.yesterday.convs, n => n)
        + cmpRow('الصرف', cur.spend, sumR(dayAdd(today(), -1), dayAdd(today(), -1)).spend, usd, false, '(مقابل مبارح كامل)')
        : cmpRow('الصرف', cur.spend, prv.spend, usd) + cmpRow('رسائل ميتا', cur.msgs, prv.msgs, n => n) + cmpRow('الطلبات', cur.orders, prv.orders, n => n) + cmpRow('المبيعات', cur.goods, prv.goods, n => n2(n) + ' د')
        + cmpRow('كلفة الطلب', cur.cpa, prv.cpa, n => n2(n) + ' د', true) + cmpRow('من رسالة لطلب', cur.conv, prv.conv, n => n.toFixed(1) + '%')}
    </table>${(() => {
      const L = (DD.days || []).filter(d => d.day >= t14 && d.day <= today()); if (!L.length) return '';
      const mx = Math.max(1, ...L.map(d => d.orders));
      const w7 = sumR(dayAdd(today(), -6), today()), p7 = sumR(dayAdd(today(), -13), dayAdd(today(), -7));
      return `<h2 style="margin-top:14px">📊 النمو: آخر 7 أيام مقابل الـ7 اللي قبلها</h2><div class="row" style="gap:16px;flex-wrap:wrap;margin-bottom:8px">
        <span>الطلبات: <b>${w7.orders}</b> مقابل ${p7.orders} ${delta(w7.orders, p7.orders)}</span><span>المبيعات: <b>${n2(w7.goods)} د</b> مقابل ${n2(p7.goods)} ${delta(w7.goods, p7.goods)}</span>
        <span>الصرف: <b>${usd(w7.spend)}</b> مقابل ${usd(p7.spend)} ${delta(w7.spend, p7.spend)}</span><span>كلفة الطلب: <b>${w7.cpa == null ? '—' : n2(w7.cpa) + ' د'}</b> مقابل ${p7.cpa == null ? '—' : n2(p7.cpa)} ${delta(w7.cpa, p7.cpa, true)}</span></div>
        <table class="tbl"><tr><th>اليوم</th><th>الطلبات</th><th></th><th>المبيعات</th><th>الصرف</th><th>كلفة الطلب</th></tr>
        ${L.slice().reverse().map(d => `<tr><td>${d.day.slice(5)}${d.day === today() ? ' <small class="m">(لهلأ)</small>' : ''}</td><td><b>${d.orders}</b></td><td style="width:35%"><div style="height:8px;border-radius:4px;background:#16a34a;width:${Math.round(d.orders / mx * 100)}%"></div></td><td>${n2(d.goods)} د</td><td>${usd(d.spend)}</td><td>${d.cpa == null ? '—' : n2(d.cpa) + ' د'}</td></tr>`).join('')}</table>`;
    })()}</details>`;
  return `<div class="head"><h1>📊 الإعلانات والمبيعات</h1><span class="sp"></span>
      ${quick.map(([l, f, to]) => `<button class="btn sm ${S.adsFrom === f && S.adsTo === to ? 'pri' : ''}" data-act="adsRange" data-f="${f}" data-t="${to}">${l}</button>`).join('')}
      <input type="date" id="adsFrom" value="${S.adsFrom}" style="width:auto;margin:0"> <span class="m">لـ</span> <input type="date" id="adsTo" value="${S.adsTo}" style="width:auto;margin:0"></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:10px">${live}</div>
    ${stErr}
    <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:10px">
      ${kpi('الصرف', usd(t.spend), n2(t.spend_jd) + ' د')}${kpi('المحادثات من الإعلانات', t.convs)}${kpi('الطلبات', t.orders, [R.no_ad?.orders ? 'منها ' + R.no_ad.orders + ' بدون رابط إعلان' : '', t.cancelled ? t.cancelled + ' ملغي' : ''].filter(Boolean).join(' · '))}
      ${kpi('كلفة الطلب', t.cpa == null ? '—' : n2(t.cpa) + ' د', 'الحد: ' + tgt)}${kpi('🤖 كلفة البوت (توكنز)', usd(t.ai_usd || 0), n2(t.ai_jd || 0) + ' د' + (t.ai_replies ? ' · ' + t.ai_replies + ' رد' : ''))}
</div>
    ${cmpHtml}
    <div class="card" style="margin-bottom:10px"><h2>💰 المصاريف والأرباح (الربح الحقيقي)</h2><table class="tbl">
      <tr><td>المبيعات المؤكدة</td><td>${n2(t.goods)} د <small class="m">(${t.orders} طلب)</small></td></tr>
      <tr><td>اللي بينسلم منها (${n2(RS.deliver_pct)}%)</td><td><b>${n2(t.goods * RP)} د</b> <small class="m">(~${n2(t.orders * RP)} طلب)</small></td></tr>
      <tr><td>− كلفة بضاعة المسلّم</td><td>${n2(t.cost * RP)} د</td></tr>
      <tr><td>− التوصيل (${n2(RS.ship_cost)} د على المسلّم)</td><td>${n2(RS.ship_cost * t.orders * RP)} د</td></tr>
      <tr><td>− الإعلانات</td><td>${n2(t.spend_jd)} د <small class="m">(${usd(t.spend)})</small></td></tr>
      <tr><td>− البوت (توكنز)</td><td>${n2(t.ai_jd || 0)} د <small class="m">(${usd(t.ai_usd || 0)})</small></td></tr>
      <tr><td><b>= صافي الربح</b></td><td><b style="color:${N(t.net) >= 0 ? '#1e7b4a' : '#c0392b'}">${n2(t.net)} د</b>${t.orders ? ` <small class="m">(${n2(t.net / t.orders)} د للطلب)</small>` : ''}</td></tr></table>
      <p class="hint">الربح محسوب على الطلبات اللي بتنسلم (نسبة التسليم من إعدادات الإعلانات)، ومنها أجرة التوصيل. المرفوض بضاعته بترجع وما عليه توصيل. كلفة البضاعة من «الكلفة» بالمنتجات (إذا منتج ناقص كلفته ما بتنحسب)، وما بيشمل الرواتب. عمود «الربح» بالجداول تحت نفس الحساب.</p></div>
    <div class="card"><h2>المنتجات</h2><div style="overflow:auto"><table class="tbl" style="width:100%"><tr><th>المنتج</th><th>الصرف</th><th>محادثات</th><th>طلبات</th><th>التحويل</th><th>كلفة الطلب</th><th>الربح</th><th>القرار</th><th></th></tr>
      ${R.products.map((p, i) => { const pc = CS.map((c, ci) => [c, ci]).filter(([c]) => (c.product || '— مش معروف') === p.product), on = pc.filter(([c]) => c.status === 'ACTIVE').length;
        return `<tr><td><b>${esc(p.product)}</b> <small class="m">(${p.ads} إعلان)</small>
        ${pc.length ? `<div style="margin-top:3px">${on ? pill(`🟢 ${on} حملة شغّالة`, 'good') : pill('⏸ كل حملاته موقفة')}${pc.length > on ? ` <small class="m">${pc.length - on} موقفة</small>` : ''}</div>
        <details style="margin-top:2px"><summary class="m" style="cursor:pointer;font-size:12px">الحملات (${pc.length})</summary>
        ${pc.map(([c]) => `<div style="font-size:12px;padding:3px 0;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span>${c.status === 'ACTIVE' ? '🟢' : '⏸'}</span> ${esc(c.name)} <small class="m">· ${usd(c.spend)} · ${c.orders} طلب</small>
          ${(c.toggle_id ?? c.campaign_id) ? (c.ads.every(a => a.status === 'CAMPAIGN_PAUSED' || (c.split && a.status === 'ADSET_PAUSED')) ? `<button class="btn sm ok" data-act="adToggle" data-id="${esc(c.toggle_id || c.campaign_id)}" data-on="1" data-name="${esc(c.name)}" data-lvl="${c.toggle_lvl || 'الحملة'}">▶ شغّل</button>`
            : `<button class="btn sm dng" data-act="adToggle" data-id="${esc(c.toggle_id || c.campaign_id)}" data-on="0" data-name="${esc(c.name)}" data-lvl="${c.toggle_lvl || 'الحملة'}">⏸ وقّف</button>`) : ''}</div>`).join('')}</details>` : ''}</td><td>${usd(p.spend)}</td><td>${p.convs}</td><td>${p.orders}${p.units > p.orders ? ` <small class="m">(${p.units} حبة)</small>` : ''}${p.no_ad ? `<br><small class="m" title="طلبات ما إلها رابط إعلان: تعليق، إنستا، محادثة قديمة، أو طلب دخّلته موظفة">منها ${p.no_ad} بدون إعلان</small>` : ''}${p.cancelled ? `<br><small class="m">+${p.cancelled} ملغي</small>` : ''}</td>
        <td>${p.convs ? Math.round(100 * p.orders / p.convs) + '%' : '—'}</td><td>${p.cpa == null ? '—' : n2(p.cpa) + ' د'}</td><td>${n2(p.profit)} د</td><td>${dec(p)}</td>
        <td>${p.convs > p.orders ? `<button class="btn sm" data-act="adsWhy" data-id="${i}">ليش ما بيبيع؟</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="9" class="m">ما في صرف بهالفترة</td></tr>'}</table></div></div>
    <div class="card"><div class="row"><h2 style="margin:0">📣 الحملات</h2><span class="sp"></span>
      ${[['on', 'الشغّالة', CS.filter(c => c.status === 'ACTIVE').length], ['off', 'الموقفة', CS.filter(c => c.status && c.status !== 'ACTIVE').length], ['unknown', '❓ بدون منتج', CS.filter(c => !c.product_id).length], ['guess', '🤖 البوت خمّن', CS.filter(c => !c.mapped && c.product_id).length], ['all', 'الكل', CS.length]]
        .map(([k, l, c]) => `<button class="btn sm ${(S.adsF || defF) === k ? 'pri' : ''}" data-act="adsF" data-id="${k}">${l} <small>(${c})</small></button>`).join('')}</div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0"><small class="m">حسب القرار:</small>
      ${[['', 'الكل'], ['🔴', '🔴 فكّر تطفّيها'], ['🔧', '🔧 بدها تصليح'], ['🟡', '🟡 استنى'], ['🟢', '🟢 ارفع الميزانية'], ['⚪', '⚪ صرف قليل']]
        .map(([k, l]) => `<button class="btn sm ${(S.adsD || '') === k ? 'pri' : ''}" data-act="adsD" data-id="${k}">${l}${k ? ` <small>(${CS.filter(c => c.d === k && adsStF(c)).length})</small>` : ''}</button>`).join('')}</div>
      ${S.adsF === 'guess' && CS.some(c => !c.mapped && c.product_id) ? `<p class="hint" style="margin:8px 0">🤖 هدول البوت عرف منتجهم لحاله من نص الإعلانات. إذا كلهم صح اضغط <button class="btn sm ok" data-act="adsFixGuess">✅ ثبّت كل التخمينات</button>، وإذا في وحدة غلط غيّرها من القائمة.</p>` : ''}
      ${(R.live || []).some(a => a.ads_error) ? `<p class="err">⚠️ ما قدرنا نجيب حالة الإعلانات من ميتا: ${esc((R.live || []).find(a => a.ads_error).ads_error)}</p>` : ''}
      <div style="overflow:auto"><table class="tbl" style="width:100%"><tr><th>الحملة</th><th>المنتج</th><th>الحالة</th><th>الميزانية اليومية</th><th>الصرف</th><th>رسائل (ميتا)</th><th>محادثات</th><th>طلبات</th><th>كلفة الطلب</th><th>القرار</th></tr>
      ${CS.map((c, i) => [c, i]).filter(([c]) => adsStF(c) && (!S.adsD || c.d === S.adsD)).map(([c, i]) => `<tr${c.status && c.status !== 'ACTIVE' ? ' style="opacity:.6"' : ''}><td><b>${esc(c.name)}</b>${c.fresh ? ' <small class="pill good">جديد</small>' : ''}
          <details style="margin-top:2px"><summary class="m" style="cursor:pointer;font-size:12px">${c.n_ads} إعلان${c.mixed ? ' · ⚠️ فيها أكثر من منتج' : ''}</summary>
          ${c.ads.map(a => `<div style="font-size:12px;padding:3px 0;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span>${({ACTIVE: '🟢', PAUSED: '⏸', ADSET_PAUSED: '⏸', CAMPAIGN_PAUSED: '⏸'})[a.status] || '•'}</span> ${a.adset && !/مجموعة إعلانية جديدة/.test(a.adset) ? '<b>' + esc(a.adset) + '</b> · ' : ''}${esc(a.name || a.ad_id)} <small class="m">· ${usd(a.spend)} · ${a.orders} طلب${a.product ? ' · ' + esc(a.product) : ''}${a.status === 'CAMPAIGN_PAUSED' ? ' · الحملة موقفة' : a.status === 'ADSET_PAUSED' ? ' · المجموعة موقفة' : ''}</small>
            <button class="btn sm" data-act="adConvs" data-id="${esc(a.ad_id)}" data-name="${esc(a.name || a.ad_id)}" title="شو حكوا الزباين اللي إجوا من هالإعلان">💬</button>${a.status === 'ACTIVE' ? `<button class="btn sm" data-act="adToggle" data-id="${esc(a.ad_id)}" data-on="0" data-name="${esc(a.name || a.ad_id)}" data-lvl="الإعلان">⏸ وقّف</button>` : a.status === 'PAUSED' ? `<button class="btn sm" data-act="adToggle" data-id="${esc(a.ad_id)}" data-on="1" data-name="${esc(a.name || a.ad_id)}" data-lvl="الإعلان">▶ شغّل</button>` : ''}</div>`).join('')}</details></td>
        <td><select data-cmap="${i}" style="width:auto;margin:0;max-width:170px">${prodOpts(c.product_id)}</select>${c.mapped ? '' : ' <small class="m" title="البوت عرفه من نص الإعلانات">🤖</small>'}</td>
        <td><small>${({ACTIVE: '🟢 شغّالة', PAUSED: '⏸ إعلاناتها موقفة', ADSET_PAUSED: '⏸ المجموعة موقفة', CAMPAIGN_PAUSED: '⏸ موقفة', PENDING_REVIEW: '⏳ بالمراجعة', IN_PROCESS: '⏳ بالمعالجة', WITH_ISSUES: '⚠️ فيها مشكلة', DISAPPROVED: '⛔ مرفوضة', PREAPPROVED: '⏳ موافقة مبدئية'})[c.status] || esc(c.status || '—')}</small>
          ${(c.toggle_id ?? c.campaign_id) ? (c.ads.every(a => a.status === 'CAMPAIGN_PAUSED' || (c.split && a.status === 'ADSET_PAUSED')) ? `<br><button class="btn sm ok" style="margin-top:4px" data-act="adToggle" data-id="${esc(c.toggle_id || c.campaign_id)}" data-on="1" data-name="${esc(c.name)}" data-lvl="${c.toggle_lvl || 'الحملة'}">▶ شغّل ${c.toggle_lvl || 'الحملة'}</button>`
            : `<br><button class="btn sm dng" style="margin-top:4px" data-act="adToggle" data-id="${esc(c.toggle_id || c.campaign_id)}" data-on="0" data-name="${esc(c.name)}" data-lvl="${c.toggle_lvl || 'الحملة'}">⏸ وقّف ${c.toggle_lvl || 'الحملة'}</button>`) : ''}</td><td>${c.budget ? usd(c.budget) : '—'}</td><td>${usd(c.spend)}</td><td>${c.messages}</td><td>${c.convs}</td><td title="${c.shared ? `${c.direct} من إعلانات الحملة مباشرة + ${c.shared} من مبيعات المنتج الثانية موزّعة حسب الصرف` : 'طلبات محادثات إعلانات الحملة'}">${c.orders}${c.units > c.orders ? ` <small class="m">(${c.units} حبة)</small>` : ''}${c.shared ? `<br><small class="m">${c.direct} مباشر + ${c.shared}</small>` : ''}${c.cancelled ? ` <small class="m">+${c.cancelled}✕</small>` : ''}</td>
        <td>${c.cpa == null ? '—' : n2(c.cpa) + ' د'}</td><td>${dec(c)}</td></tr>`).join('') || '<tr><td colspan="10" class="m">ما في حملات صارفة بهالفترة</td></tr>'}</table></div>
      <p class="hint">طلبات <b>المنتجات</b> محسوبة من الطلبات نفسها (المنتج اللي انطلب فعلاً، وبتشمل الطلبات بدون رابط إعلان). طلبات <b>الحملات</b>: كل اللي انباع من المنتج بيتوزّع على إعلاناته، والحملة مجموع إعلاناتها. المنتج بيتحدد للحملة كلها، وأي إعلان جديد بتضيفه عليها بياخده لحاله. اللي إجا من إعلان معيّن بيروحله («مباشر»)، والباقي (بدون رابط، أو زبون فتح من إعلان منتج ثاني) بيتوزّع على إعلانات المنتج حسب الصرف. الطلبات اللي ما انسجّلت بالنظام (انبعتت عالواتساب بإيد) ما بتنحسب.<br>الصرف بالدولار (عملة الحساب)، وكلفة الطلب والربح بالدينار. 🤖 يعني البوت <b>خمّن</b> المنتج من نص الإعلان: فلتر «مش مربوطة» بيطلعلك هدول، اختار المنتج الصح من القائمة حتى يصير مربوط. الإعلان الموقف بيضل بالحساب إذا صرف بالفترة. الإعلان الجديد بيطلع «جديد» لحد ما يصرف (ميتا بتتأخر ربع ساعة لنص ساعة بالأرقام). البوت <b>بيقترح بس</b>، وما بيغيّر إشي بالإعلانات.</p></div>`;
}

/* ================= الأحداث ================= */
const A = {
  logout: async () => { await sb.auth.signOut(); location.reload(); },
  adsFixGuess: async (_, el) => {
    const cs = (S.adsR?.campaigns || []).filter(c => !c.mapped && c.product_id);
    const list = cs.flatMap(c => c.ads.map(a => ({ad_id: a.ad_id, product_id: c.product_id})));
    if (!list.length || !confirm(`تثبّت منتج ${cs.length} حملة زي ما البوت خمّنه؟`)) return;
    el.disabled = true;
    const {error} = await sb.from('bot_ad_map').upsert(list.map(a => ({ad_id: a.ad_id, product_id: a.product_id, updated_at: new Date().toISOString()})));
    if (error) { el.disabled = false; return toast(errMsg(error), true); }
    cs.forEach(c => c.mapped = true); toast(`انثبّتوا ${cs.length} حملة ✅`); S.adsUseCache = true; render();
  },
  adToggle: async (id, el) => {
    const on = el.dataset.on === '1', lvl = el.dataset.lvl, nm = el.dataset.name;
    if (!confirm(on ? `تشغّل ${lvl} «${nm}»؟\nرح ترجع تصرف من الميزانية فوراً.` : `توقّف ${lvl} «${nm}»؟`)) return;
    el.disabled = true; el.textContent = '⏳';
    try { const r = await fn({action: 'ads_toggle', id, on}); toast(r.msg || 'تم'); setTimeout(() => render(), 1500); }
    catch (e) { el.disabled = false; el.textContent = on ? '▶ شغّل' : '⏸ وقّف'; throw e; }
  },
  adsD: (k) => { S.adsD = k || ''; S.adsUseCache = true; const y = scrollY; render().then(() => scrollTo(0, y)); },
  adsF: (k) => { S.adsF = k; S.adsUseCache = true; const y = scrollY; render().then(() => scrollTo(0, y)); },
  adsRange: (_, el) => { S.adsFrom = el.dataset.f; S.adsTo = el.dataset.t; render(); },
  adsWhy: async (i, el) => {
    const p = S.adsR?.products?.[N(i)]; if (!p) return;
    el.disabled = true; el.textContent = '⏳ بيقرأ المحادثات…';
    try {
      const r = await fn({action: 'ads_why', ad_ids: p.ad_ids, from: S.adsFrom, to: S.adsTo, product: p.product});
      modal('ليش «' + p.product + '» ما بيبيع؟', r.text ? `<p>${esc(r.text)}</p>` : `<p class="m">من ${r.total} محادثة، ${r.lost} ما طلبوا:</p>
        ${(r.reasons || []).map(x => `<div class="row" style="margin:4px 0"><b style="min-width:48px">${Math.round(N(x.pct))}%</b><span>${esc(x.reason)}</span></div>`).join('')}
        ${r.advice ? `<div class="card" style="margin-top:10px">💡 ${esc(r.advice)}</div>` : ''}`, null);
    } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; el.textContent = 'ليش ما بيبيع؟'; }
  },
  saveAdsSet: async () => {
    const ph = ($('#repPhone')?.value || '').trim();
    if (ph && !/^(07[789]\d{7}|9627[789]\d{7}|009627[789]\d{7})$/.test(ph.replace(/\D/g, ''))) return toast('رقم التقارير لازم يكون أردني متل 0791234567', true);
    const {error} = await sb.from('bot_settings').update({wa_report_phone: ph || null,cpa_mode: $('#cpaMode').value, cpa_max: N($('#cpaMax').value) || 2, cpa_pct: N($('#cpaPct').value) || 20, ship_cost: $('#shipCost').value === '' ? 2 : Math.max(0, N($('#shipCost').value)), deliver_pct: Math.min(100, Math.max(1, N($('#deliverPct').value) || 85)),
      ads_report_on: $('#adsRep').checked, stock_report_on: $('#stockRep').checked, wa_ads_group_id: $('#waGroup5')?.value || null,
      wa_ads_group_name: (S.wa.groups || []).find(g => g.id === $('#waGroup5')?.value)?.name || null}).eq('id', 1);
    if (error) return toast(errMsg(error), true); toast('انحفظت إعدادات الإعلانات');
  },
  dlvSt: k => { S.dlvSt = k || ''; render(); },
  dlvIssues: () => { S.dlvSt = 'issue'; S.tab = 'dlv'; drawTop?.(); render(); },
  dlvTexts: async (_, el) => {
    const t = Object.fromEntries(DLV_DEF.map(([k]) => [k, ($('#dt_' + k)?.value || '').trim()]).filter(([, v]) => v));
    const ins = ($('#dt_inspect')?.value || '').trim();
    el.disabled = true;
    const {error} = await sb.from('bot_settings').update({dlv_texts: t, ...(ins ? {dlv_inspect_text: ins} : {})}).eq('id', 1);
    el.disabled = false;
    if (error) return toast(errMsg(error), true);
    S.set = {...S.set, dlv_texts: t, ...(ins ? {dlv_inspect_text: ins} : {})}; toast('انحفظت النصوص ✅');
  },
  dlvClose: async id => { try { await rpc('bot_dlv_close', {cid: Number(id)}); render(); } catch (e) { toast(errMsg(e), true); } },
  stockAdd: async (_, el) => {
    const q = Number($('#stQ').value), k = $('#stK').value;
    if (!$('#stQ').value || isNaN(q) || (k !== 'adjust' && q < 0)) return toast('اكتب الكمية', true);
    el.disabled = true;
    try { await rpc('bot_stock_add', {pid: $('#stP').value, k, q, cost: $('#stC').value ? Number($('#stC').value) : null, n: $('#stN').value || null}); toast('انحفظ'); render(); }
    catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; }
  },
  stockDel: async (_, el) => { if (!confirm('تحذف هالحركة؟')) return; try { await rpc('bot_stock_del', {mid: Number(el.dataset.id)}); render(); } catch (e) { toast(errMsg(e), true); } },
  adsTest: async (_, el) => { el.disabled = true; try { await fn({action: 'ads_daily_test'}); toast('انبعت تقرير مبارح على الواتساب'); } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; } },
  staffSave: async (uid, el) => {
    const roles = $$(`[data-staff="${uid}"]:checked`).map(x => x.value);
    el.disabled = true; try { await rpc('bot_staff_set', {uid, roles}); toast('انحفظت الصلاحيات'); } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; }
  },
  tab: id => { S.tab = id; $('#drawer').hidden = true; render(); },
  mclose: closeModal, dclose: () => { $('#drawer').hidden = true; },
  toggleBot: async () => {
    if (!S.set.enabled && !S.pages.some(p => p.enabled)) return toast('شغّل البوت على صفحة وحدة على الأقل من «الصفحات»', true);
    if (!S.set.enabled && !S.products.length) return toast('ضيف المنتجات أول', true);
    const {error} = await sb.from('bot_settings').update({enabled: !S.set.enabled, updated_at: new Date().toISOString()}).eq('id', 1);
    if (error) return toast(error.message, true);
    S.set.enabled = !S.set.enabled; toast(S.set.enabled ? 'البوت اشتغل 🤖' : 'البوت وقف'); render(true);
  },
  // الطلبات
  ordF: id => { S.ordF = id; render(); },
  ordDate: (_, el) => { S.ordFrom = el.dataset.f; S.ordTo = el.dataset.t; render(); },
  ordOk: async id => {
    const r = await rpc('bot_order_confirm', {oid: N(id)});
    toast(`تأكد الطلب #${r.no}` + (r.wa === 'pending' ? ' وبينبعت للجروب' : ''));
    if (S.set.confirm_notify && r.conv_id) fn({action: 'notify', order_id: N(id)}).catch(e => toast(errMsg(e), true));
    await loadStats(); render(true);
  },
  ordNo: id => modal('رفض الطلب', `<label>السبب<select name="why">${['الزبون لغى', 'رقم غلط / ما بيرد', 'طلب مكرر', 'طلب وهمي', 'خارج التغطية', 'سبب ثاني'].map(x => `<option>${x}</option>`).join('')}</select></label><label>ملاحظة<input name="note"></label>`,
    async f => { await rpc('bot_order_reject', {oid: N(id), why: [val(f, 'why'), val(f, 'note')].filter(Boolean).join(' — ')}); toast('انرفض'); await loadStats(); render(true); }, 'رفض'),
  ordCancel: id => modal('إلغاء طلب مؤكد', `<p class="m" style="margin-top:0">الطلب بينتقل لـ«مرفوضة». إذا كان انبعت عالجروب، بينبعت للجروب إنه انلغى.</p><label>السبب<select name="why">${['الزبون لغى', 'طلب تجريبي', 'رقم غلط / ما بيرد', 'طلب مكرر', 'طلب وهمي', 'خارج التغطية', 'سبب ثاني'].map(x => `<option>${x}</option>`).join('')}</select></label><label>ملاحظة<input name="note"></label>`,
    async f => { await rpc('bot_order_cancel', {oid: N(id), why: [val(f, 'why'), val(f, 'note')].filter(Boolean).join(' — ')}); toast('انلغى الطلب'); await loadStats(); render(true); }, 'إلغاء الطلب'),
  ordEdit: async id => { const o = await getOrder(id); orderForm(o, 'تعديل الطلب #' + o.no, async d => { await rpc('bot_order_edit', {oid: N(id), d}); toast('انحفظ التعديل'); render(true); }); },
  newOrder: () => orderForm(null, 'طلب يدوي', async d => { await rpc('bot_order_manual', {d}); toast('انضاف الطلب وتأكد' + (S.set.wa_group_id ? '، وبينبعت عالجروب' : '')); S.ordF = 'confirmed'; await loadStats(); render(); }),
  cvOrder: id => { const c = $('#dbody')._conv || {}; orderForm({customer: c.customer, phone: c.phone, items: [{product: '', qty: 1, price: 0}], delivery_fee: 0}, 'طلب يدوي', async d => { await rpc('bot_order_manual', {d: {...d, conv_id: id, page_id: c.page_id}}); toast('انضاف الطلب'); loadStats().then(drawTop); }); },
  irAdd: () => { $('#irs').insertAdjacentHTML('beforeend', window._rowTpl({product: '', qty: 1, price: 0})); },
  irDel: (id, el) => { el.closest('.ir').remove(); $('#mform').dispatchEvent(new Event('input')); },
  ordWa: async id => { await rpc('bot_order_resend', {oid: N(id)}); toast('بينبعت للجروب خلال ثواني'); render(true); },
  ordCopy: async id => { const o = await getOrder(id); await navigator.clipboard.writeText(orderText(o)); toast('انسخ'); },
  openConv: id => openConv(id).catch(e => toast(errMsg(e), true)),
  runClose: async (_, el) => {
    if (!confirm('تسكير جولة اليوم؟\n\nالطلبات اللي اجت لهلأ بتضل توصيلها بكرة.\nأي طلب جديد من هلأ لآخر اليوم، البوت بيحكيله موعده بعد بكرة (باسم اليوم).')) return;
    el.disabled = true;
    try { const r = await fn({action: 'run_close'}); toast(`تسكّرت الجولة: الطلبات الجديدة بتوصل يوم ${r.to || ''}`); render(true); }
    catch (e) { toast(errMsg(e), true); el.disabled = false; }
  },
  runOpen: async () => { if (!confirm('تراجع عن تسكير الجولة؟ الطلبات الجديدة بترجع توصيلها بكرة.')) return; await fn({action: 'run_open'}); toast('رجعت الجولة مفتوحة'); render(true); },
  dlvAuto: async on => { const v = on === '1'; if (!confirm(v ? 'تشغيل إدخال طلبات البوت على برنامج التوصيل؟ (الطلبات الجديدة بس)' : 'إطفاء الإدخال التلقائي؟')) return; await rpc('bot_dlv_auto', {on_: v}); toast(v ? 'صار البوت يدخّل الطلبات على برنامج التوصيل' : 'انطفى الإدخال التلقائي'); render(true); },
  postponeOff: async () => { if (!confirm('إلغاء التأجيل؟ البوت بيرجع يحكي المواعيد العادية.')) return; await fn({action: 'postpone_off'}); toast('انلغى التأجيل'); render(true); },
  cvSend: async (id, el) => {
    const ta = $('#cvReply'), text = ta?.value.trim(); if (!text) { toast('اكتب الرد أول', true); return; }
    const c = $('#dbody')._conv || {};
    el.disabled = true;
    try {
      if (c.channel === 'واتساب') await fn({action: 'wa_send', conv_id: id, text});
      else { const {data, error} = await sb.functions.invoke('meta-send', {body: {conv_id: id, text}}); if (error || data?.error) { let m = data?.error || error.message; try { m = (await error.context.json()).error || m; } catch { /* */ } throw new Error(m); } }
      toast('انبعت الرد'); openConv(id);
    } catch (e) { toast(errMsg(e), true); el.disabled = false; }
  },
  cvPause: async (id, el) => { const m = N(el.dataset.m);
    if (m < 0 && !confirm('البوت رح يوقف نهائياً عن هالزبون، وما بيرجع إلا إذا ضغطت «رجّع البوت». متأكد؟')) return;
    await rpc('bot_conv_pause', {cid: id, mins: m}); toast(m === 0 ? 'البوت رجع يرد على هالزبون' : m < 0 ? '⛔ البوت وقف نهائياً عن هالزبون' : 'البوت وقف ساعة عن هالزبون'); openConv(id); if (S.tab === 'convs') render(true); },
  teach: id => teach(id),
  // المنتجات
  prod: id => prodForm(id),
  prodDel: async id => { if (!confirm('أكيد بدك تحذف المنتج؟')) return; const {error} = await sb.from('bot_products').delete().eq('id', id); if (error) return toast(error.message, true); closeModal(); toast('انحذف'); render(); },
  // الدروس
  lesNew: () => modal('درس جديد', `<label>الدرس<textarea name="t" rows="4" required placeholder="مثال: إذا الزبون حكى غالي، احكيله عن عرض الحبتين قبل ما تحوّلي."></textarea></label>`,
    async f => { const {error} = await sb.from('bot_lessons').insert({text: val(f, 't'), source: 'manual', active: true, created_by: S.me.name}); if (error) throw error; toast('انضاف'); render(); }),
  lesEdit: async id => { const {data: l} = await sb.from('bot_lessons').select('*').eq('id', id).single();
    modal('تعديل الدرس', `<label>الدرس<textarea name="t" rows="4" required>${esc(l.text)}</textarea></label>`, async f => { const {error} = await sb.from('bot_lessons').update({text: val(f, 't')}).eq('id', id); if (error) throw error; render(); }); },
  lesOk: async id => { const {error} = await sb.from('bot_lessons').update({active: true}).eq('id', id); if (error) return toast(error.message, true); await loadStats(); render(); },
  lesDel: async id => { if (!confirm('حذف الدرس؟')) return; await sb.from('bot_lessons').delete().eq('id', id); await loadStats(); render(); },
  learnAuto: async (_, el) => {
    el.disabled = true; el.textContent = '🎓 بيقرأ المحادثات…';
    try {
      const r = await fn({action: 'learn', days: 7});
      if (!r.lessons?.length) { toast('ما طلع دروس جديدة'); return; }
      modal(`🎓 ${r.lessons.length} دروس مقترحة من ${r.n} محادثة`, `<p class="m" style="margin-top:0">علّم على اللي بدك تعتمده (التكلفة $${N(r.cost).toFixed(3)}):</p>` +
        r.lessons.map((t, i) => `<label class="switch" style="align-items:flex-start;font-weight:400"><input type="checkbox" name="l${i}" checked> <textarea name="t${i}" rows="2">${esc(t)}</textarea></label>`).join(''),
        async f => { const rows = r.lessons.map((_, i) => val(f, 'l' + i) ? {text: val(f, 't' + i), source: 'auto', active: true, created_by: S.me.name} : null).filter(Boolean);
          if (rows.length) { const {error} = await sb.from('bot_lessons').insert(rows); if (error) throw error; } toast(`انضاف ${rows.length} درس`); render(); }, 'اعتمد المحدد');
    } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; el.textContent = '🎓 تعلّم من محادثات البنات'; }
  },
  learnSales: async (_, el) => {
    el.disabled = true; el.textContent = '📈 بيقارن المحادثات…';
    try {
      const r = await fn({action: 'learn_sales', days: 7});
      toast(`📈 قارن ${r.won} محادثة باعت مع ${r.lost} وقفت ← ${r.pending} دروس بانتظار موافقتك ($${N(r.cost).toFixed(3)})`);
      await loadStats(); render();
    } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; el.textContent = '📈 تعلّم من المبيعات'; }
  },
  learnFaq: async (_, el) => {
    const pid = $('#lfPage').value, total = N($('#lfN').value), step = 50, prog = $('#lfProg');
    el.disabled = true; let faq = [], lessons = [], cost = 0, read = 0, cursor = '', src = '';
    try {
      for (let off = 0; off < total; off += step) {
        prog.textContent = `بيقرأ المحادثات ${off + 1}–${Math.min(off + step, total)} من ${total}${src === 'meta' ? ' (من ميتا مباشرة)' : ''}… (لا تسكّر الصفحة)`;
        const r = await fn({action: 'learn_faq', page_id: pid, offset: off, limit: step, cursor, src});
        faq.push(...(r.faq || [])); lessons.push(...(r.lessons || [])); cost += N(r.cost); read += N(r.n);
        cursor = r.cursor || ''; src = r.src || src;
        if (r.done) break;
      }
      if (!read) { prog.textContent = 'ما لقيت محادثات فيها ردود من البنات، لا بالنظام ولا على ميتا.'; return; }
      prog.textContent = `قرأ ${read} محادثة. بيدمج النتائج…`;
      const m = await fn({action: 'learn_merge', faq, lessons}); cost += N(m.cost);
      prog.textContent = `خلص: ${read} محادثة، التكلفة $${cost.toFixed(2)}. راجع واعتمد 👇`;
      const prods = (m.products || []).filter(x => S.products.some(p => p.name === x.product) && String(x.faq || '').trim());
      const others = (m.products || []).filter(x => !S.products.some(p => p.name === x.product) && String(x.faq || '').trim());
      modal(`📚 نتيجة التعلّم من ${read} محادثة`, `<p class="m" style="margin-top:0">كل منتج: النص الجديد للأسئلة المتكررة (بيستبدل القديم). عدّل أي إشي قبل ما تعتمد. التكلفة $${cost.toFixed(2)}.</p>
        ${prods.map((x, i) => `<div class="card" style="margin-bottom:8px"><label class="switch" style="margin:0 0 6px"><input type="checkbox" name="u${i}" checked> <b>${esc(x.product)}</b></label><textarea name="f${i}" rows="6">${esc(x.faq)}</textarea></div>`).join('') || '<p class="m">ما طلع أسئلة لمنتجات القائمة.</p>'}
        ${others.length ? `<div style="font-weight:600;margin:8px 0 4px">منتجات انحكى عنها بس مش بقائمة المنتجات</div><p class="m" style="margin:0 0 6px">الأحسن تضيفها من «المنتجات» بسعرها، وتلزق هالأسئلة بخانة الأسئلة المتكررة. أو علّمها هون لتنحفظ كدرس لهالصفحة.</p>` + others.map((x, i) => `<div class="card" style="margin-bottom:8px"><label class="switch" style="margin:0 0 6px"><input type="checkbox" name="o${i}"> <b>${esc(x.product)}</b></label><textarea name="of${i}" rows="5">${esc(x.faq)}</textarea></div>`).join('') : ''}
        ${m.general ? `<div class="card" style="margin-bottom:8px"><label class="switch" style="margin:0 0 6px"><input type="checkbox" name="ug" checked> <b>أسئلة عامة (بتنضاف كدرس)</b></label><textarea name="fg" rows="5">${esc(m.general)}</textarea></div>` : ''}
        ${(m.lessons || []).length ? `<div style="font-weight:600;margin:8px 0 4px">دروس بالأسلوب</div>` + m.lessons.map((t, i) => `<label class="switch" style="align-items:flex-start;font-weight:400"><input type="checkbox" name="l${i}" checked> <textarea name="t${i}" rows="2">${esc(t)}</textarea></label>`).join('') : ''}`,
        async f => {
          let n = 0;
          for (let i = 0; i < prods.length; i++) if (val(f, 'u' + i)) { const p = S.products.find(x => x.name === prods[i].product); const {error} = await sb.from('bot_products').update({faq: val(f, 'f' + i), updated_at: new Date().toISOString()}).eq('id', p.id); if (error) throw error; n++; }
          const rows = (m.lessons || []).map((_, i) => val(f, 'l' + i) ? {text: val(f, 't' + i), source: 'auto', active: true, created_by: S.me.name, page_id: pid || null} : null).filter(Boolean);
          others.forEach((x, i) => { if (val(f, 'o' + i)) rows.push({text: `أسئلة عن «${x.product}»:\n` + val(f, 'of' + i), source: 'auto', active: true, created_by: S.me.name, page_id: pid || null}); });
          if (m.general && val(f, 'ug')) rows.push({text: 'أسئلة عامة وأجوبتها:\n' + val(f, 'fg'), source: 'auto', active: true, created_by: S.me.name, page_id: pid || null});
          if (rows.length) { const {error} = await sb.from('bot_lessons').insert(rows); if (error) throw error; }
          toast(`انحفظت أسئلة ${n} منتج و${rows.length} درس`); render();
        }, 'اعتمد المحدد');
    } catch (e) { toast(errMsg(e), true); prog.textContent = 'وقف: ' + errMsg(e); } finally { el.disabled = false; }
  },
  chatReset: () => { S.chat = []; $('#tmsgs').innerHTML = chatHtml(); },
  imgDel: (_, el) => el.closest('.imgT').remove(),
  // الصفحات
  health: async (_, el) => {
    el.disabled = true; el.textContent = '🩺 بيفحص…';
    try {
      const r = await fn({action: 'health'});
      const when = t => t ? ago(t) : '—';
      modal('فحص ربط الصفحات', `<div class="m" style="margin-bottom:8px">${r.bad ? `⚠️ ${r.bad} صفحة فيها مشكلة` : '✅ كل الصفحات مربوطة وشغّالة'}</div>
        <table class="tbl" style="width:100%"><tr><th>الصفحة</th><th>ماسنجر</th><th>آخر رسالة</th><th>إنستا</th><th>آخر رسالة</th></tr>
        ${r.pages.map(p => `<tr><td><b>${esc(p.page)}</b></td><td>${esc(p.fb)}${/مش مشتركة/.test(p.fb) ? ` <button type="button" class="btn sm pri" data-act="subPage" data-id="${esc(p.page_id)}">اشترك</button>` : ''}</td><td>${when(p.last_fb)}</td><td>${esc(p.ig)}${p.ig_user ? ' @' + esc(p.ig_user) : ''}</td><td>${when(p.last_ig)}</td></tr>`).join('')}</table>
        <p class="hint" style="margin-top:8px">البوت بيعمل هالفحص لحاله كل يوم الساعة 10 الصبح، وإذا في صفحة فاصلة بيبعت رسالة على جروب الموظفات.</p>`, null);
    } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; el.textContent = '🩺 فحص الربط'; }
  },
  subPage: async (id, el) => { el.disabled = true; try { await fn({action: 'subscribe', page_id: id}); toast('✅ الصفحة صارت مشتركة بالرسائل'); el.textContent = '✅'; } catch (e) { toast(errMsg(e), true); el.disabled = false; } },
  syncPages: async (_, el) => { el.disabled = true; el.textContent = '🔄 بيجيب الصفحات…'; try { pagesCache = await fn({action: 'pages'}); toast(`لقى ${pagesCache.pages.length} صفحة`); render(true); } catch (e) { toast(errMsg(e), true); el.disabled = false; el.textContent = '🔄 مزامنة كل الصفحات'; } },
  linkIg: async (pid, el) => {
    const tok = prompt('الصق توكن الإنستا (بيبلّش بـ IG أو EAA) من: تطبيق Saber ← Instagram ← API setup ← إنشاء رمز');
    if (!tok) return;
    el.disabled = true;
    try { const r = await fn({action: 'link_ig', token: tok.trim(), page_id: pid || null}); toast(`انربط @${r.username}${r.page ? ' مع ' + r.page : ''}` + (r.subscribed ? ' ✅' : ' بس الاشتراك بالرسائل فشل: ' + (r.sub_error || '')), !r.subscribed); }
    catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; }
  },
  linkPage: async (id, el) => { el.disabled = true; try { const r = await fn({action: 'link_page', id}); toast(`انربطت ${r.name}` + (r.via === 'Oopside' ? ' (⚠️ بتطبيق Oopside: البوت ما رح يقدر يرد على الزباين، لازم تعطيها لمستخدم نظام Saber)' : r.via === 'Saber' ? ' ✅' : '') + (r.subscribed ? '' : ' بس الاشتراك بالرسائل فشل: ' + (r.sub_error || '')), !r.subscribed || r.via === 'Oopside'); pagesCache = await fn({action: 'pages'}); S.pages = (await sb.from('bot_pages').select('*').order('name')).data || []; render(true); } catch (e) { toast(errMsg(e), true); el.disabled = false; } },
  pageCfg: (id, el) => {
    const p = S.pages.find(x => x.page_id === id) || {products: [], notes: ''};
    modal('إعدادات ' + (el.dataset.name || ''), `<label>تعليمات خاصة بهالصفحة<textarea name="notes" rows="4" placeholder="مثال: هالصفحة للعطور بس. الزباين أغلبهم بنات.">${esc(p.notes)}</textarea></label>
      <div style="font-weight:600;font-size:13.5px">المنتجات اللي البوت بيبيعها هون <small class="m">(ولا وحدة = الكل)</small></div>
      <div style="columns:2;margin:6px 0 10px">${S.products.map(x => `<label class="switch" style="font-weight:400;margin-bottom:4px"><input type="checkbox" name="p_${x.id}" ${(p.products || []).includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>`,
      async f => { await savePage(id, {notes: val(f, 'notes'), products: S.products.filter(x => val(f, 'p_' + x.id)).map(x => x.id)}, el.dataset.name); toast('انحفظ'); });
  },
  // الإعدادات
  reviewNow: async (_, el) => { el.disabled = true; try { const r = await fn({action: 'review'}); toast(r.notes ? `انبعت ${r.notes} ملاحظات على جروب الأسئلة` : 'ما لقيت أخطاء من آخر مراجعة 👌'); } catch (e) { toast(errMsg(e), true); } finally { el.disabled = false; } },
  saveGroup: async () => { const g = $('#waGroup').value, g2 = $('#waGroup2')?.value || '', g3 = $('#waGroup3')?.value || '', g4 = $('#waGroup4')?.value || '', nm = id => S.wa.groups.find(x => x.id === id)?.name || null;
    const {error} = await sb.from('bot_settings').update({wa_group_id: g || null, wa_group_name: nm(g), wa_handoff_group_id: g2 || null, wa_handoff_group_name: nm(g2), wa_questions_group_id: g3 || null, wa_questions_group_name: nm(g3), wa_delivery_group_id: g4 || null, wa_delivery_group_name: nm(g4), dlv_bot_on: !!$('#dlvOn')?.checked, dlv_inspect_text: ($('#dlvInspect')?.value || '').trim() || 'المعاينة ممنوعة إلا بعد التواصل مع محمد البني 0781082571', return_fee: Math.max(0, +($('#retFee')?.value ?? 2)), dlv_team_numbers: ($('#dlvTeam')?.value || '').trim() || null, dlv_company_numbers: ($('#dlvCo')?.value || '').trim() || null, dlv_late_min: Math.max(15, +($('#dlvLate')?.value || 120)), ask_wait_min: Math.max(2, Math.min(120, +($('#askWait')?.value || 10))), wa_admins: ($('#waAdmins')?.value || '').trim(), wa_products_page: $('#waProdPage')?.value || null, review_on: !!$('#reviewOn')?.checked, handoff_alert_min: Math.max(0, Math.min(240, +($('#handoffAlert')?.value ?? 20))), review_max: Math.max(1, Math.min(5, +($('#reviewMax')?.value || 3)))}).eq('id', 1);
    if (error) return toast(error.message, true); toast('انحفظت الجروبات'); },
  bridgeTok: async () => { const t = await rpc('bot_bridge_token', {renew: false});
    modal('🔑 رمز برنامج الواتساب', `<p class="m" style="margin-top:0">حطه بملف <b>config.json</b> تبع البرنامج. لا تعطيه لحدا.</p><input readonly value="${esc(t)}" dir="ltr" onclick="this.select()"><div class="row" style="margin-top:10px"><button type="button" class="btn sm" data-act="copyTok">نسخ</button><button type="button" class="btn sm dng" data-act="renewTok">رمز جديد (القديم بيوقف)</button></div>`); },
  copyTok: async () => { await navigator.clipboard.writeText($('#mbody input').value); toast('انسخ'); },
  renewTok: async () => { if (!confirm('البرنامج الحالي رح يوقف لحد ما تحط الرمز الجديد. أكيد؟')) return; $('#mbody input').value = await rpc('bot_bridge_token', {renew: true}); toast('انعمل رمز جديد'); },
};

/* ================= 🏢 العملاء الخارجيين (منفصل تماماً عن نظامنا) ================= */
const EXT_ST = {new: ['جديد (ما انبعت)', 'warn'], pushed: ['✅ انبعت لشركة التوصيل', 'good'], failed: ['⚠ فشل الإرسال', 'bad'], cancelled: ['ملغي', '']};
const monthStart = () => { const d = new Date(Date.now() + 3 * 36e5); return d.toISOString().slice(0, 8) + '01'; };
const todayIso = () => new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
async function vExt() {
  if (!S.me?.admin) return '<div class="card err">هاي الشاشة للمدير العام بس</div>';
  const {data: cl, error} = await sb.from('ext_clients').select('*').order('id');
  if (error) return `<div class="card err">${esc(/ext_clients/.test(error.message) ? 'لازم تشغّل ملف ext.sql بـ SQL Editor أول' : error.message)}</div>`;
  S.extList = cl || [];
  if (!S.extC && S.extList.length) S.extC = S.extList[0].id;
  const c = S.extList.find(x => x.id === S.extC);
  const head = `<div class="head"><h1>🏢 العملاء الخارجيين</h1><span class="sp"></span><button class="btn pri" data-act="extNew">+ عميل جديد</button></div>
    <p class="m" style="margin-top:0">صفحات العملاء منفصلة عن نظامك تماماً: محادثاتهم وطلباتهم ومنتجاتهم ما بتطلع بطلباتك ولا مخزونك ولا إعلاناتك ولا تقاريرك.</p>
    <div class="chips">${S.extList.map(x => `<button class="chip ${x.id === S.extC ? 'on' : ''}" data-act="extPick" data-id="${x.id}">${esc(x.name)}${x.active ? '' : ' (موقف)'}</button>`).join('')}</div>`;
  if (!c) return head + '<div class="empty card">ما في عملاء لسا. اضغط «عميل جديد».</div>';
  const sub = S.extSub || 'orders';
  const subs = [['orders', 'الطلبات'], ['convs', 'المحادثات'], ['products', 'المنتجات'], ['bill', '💰 الفاتورة'], ['cfg', '⚙️ الإعدادات']];
  const [{data: pages}, hasKey] = await Promise.all([sb.from('ext_pages').select('page_id').eq('client_id', c.id), rpc('ext_has_key', {cid: c.id}).catch(() => false)]);
  const warn = [!(pages || []).length && 'ما في صفحة مربوطة بهالعميل', !hasKey && 'مفتاح شركة التوصيل مش محطوط (الطلبات ما رح تنبعت)', !c.wa_number && 'رقم واتساب العميل مش محطوط (التحويلات ما رح توصله)', !c.bot_on && 'البوت موقف على هالعميل'].filter(Boolean);
  let body = '';
  if (sub === 'orders') {
    const {data: o} = await sb.from('ext_orders').select('*').eq('client_id', c.id).order('created_at', {ascending: false}).limit(200);
    body = `<div class="list">${(o || []).map(x => `<div class="item"><div class="c1"><b>#E${x.id}</b> ${pill(...(EXT_ST[x.status] || [x.status]))} ${x.partner_ref ? pill('رقمهم ' + esc(x.partner_ref), 'info') : ''} ${x.no_inspect ? pill('ممنوع المعاينة', 'warn') : ''}<br>
      👤 ${esc(x.customer)} · 📞 <a href="${waLink(x.phone)}" target="_blank" rel="noopener">${esc(x.phone)}</a> · 📍 ${esc([x.city, x.area, x.address].filter(Boolean).join(' - '))}<br>
      ${(x.items || []).map(i => `• ${esc(i.product)} × ${i.qty}`).join('<br>')}<br><b>المجموع: ${jd(x.total)}</b> <small class="m">${tm(x.created_at)}</small>
      ${x.push_error ? `<br><small class="err">${esc(x.push_error)}</small>` : ''}</div>
      <div class="row">${x.status !== 'pushed' && x.status !== 'cancelled' ? `<button class="btn sm pri" data-act="extPush" data-id="${x.id}">📤 ابعت لشركة التوصيل</button>` : ''}${x.status !== 'cancelled' && x.status !== 'pushed' ? `<button class="btn sm dng" data-act="extCancel" data-id="${x.id}">إلغاء</button>` : ''}</div></div>`).join('') || '<div class="empty card">ما في طلبات لسا</div>'}</div>`;
  } else if (sub === 'convs') {
    const {data: v} = await sb.from('ext_convs').select('*').eq('client_id', c.id).order('last_in', {ascending: false, nullsFirst: false}).limit(200);
    body = `<div class="list">${(v || []).map(x => `<div class="item" data-act="extConv" data-id="${x.id}" style="cursor:pointer"><div class="c1"><b>${esc(x.customer || 'زبون')}</b> ${x.handoff ? pill('🙋 محوّل', 'warn') : ''} ${x.paused_until && Date.parse(x.paused_until) > Date.now() ? pill('موظف رد، البوت ساكت', 'info') : ''} ${x.bot_off ? pill('البوت موقف', 'bad') : ''}
      ${x.handoff_reason ? `<br><small class="m">${esc(x.handoff_reason)}</small>` : ''}</div><small class="m">${ago(x.last_in)}</small></div>`).join('') || '<div class="empty card">ما في محادثات لسا</div>'}</div>`;
  } else if (sub === 'products') {
    const {data: p} = await sb.from('ext_products').select('*').eq('client_id', c.id).order('sort').order('name');
    S.extProds = p || [];
    body = `<div class="row" style="margin-bottom:10px"><button class="btn pri" data-act="extProd">+ منتج</button></div><div class="list">${S.extProds.map(x => `<div class="item"><div class="c1"><b>${esc(x.name)}</b> ${x.available ? '' : pill('مش متوفر', 'bad')} ${x.no_inspect ? pill('ممنوع المعاينة', 'warn') : ''} ${x.stock == null ? '' : pill('📦 ' + x.stock + ' حبة', x.stock <= 0 ? 'bad' : x.stock <= 3 ? 'warn' : 'good')}<br>${jd(x.price)} ${x.offers ? '· ' + esc(x.offers) : ''}</div>
      <button class="btn sm" data-act="extProd" data-id="${x.id}">تعديل</button></div>`).join('') || '<div class="empty card">ما في منتجات لهالعميل لسا</div>'}</div>`;
  } else if (sub === 'bill') {
    const from = S.extFrom || monthStart(), to = S.extTo || todayIso();
    const b = await rpc('ext_bill', {cid: c.id, d_from: from, d_to: to});
    const rate = N(S.set?.usd_jd) || 0.709;
    body = `<div class="row" style="margin-bottom:10px">من <input type="date" id="extFrom" value="${from}" style="width:auto"> لـ <input type="date" id="extTo" value="${to}" style="width:auto"></div>
      <div class="card"><div class="grid2"><div><small class="m">عدد الردود</small><h2 style="margin:4px 0">${N(b.replies)}</h2></div><div><small class="m">سعر الرد (بتحاسبه)</small><h2 style="margin:4px 0">${N(b.price_per_reply)} د.أ</h2></div>
      <div><small class="m">💰 المطلوب من العميل</small><h2 style="margin:4px 0">${N(b.bill_jd).toFixed(3)} د.أ</h2></div><div><small class="m">الطلبات</small><h2 style="margin:4px 0">${N(b.orders)}</h2></div></div>
      <p class="m" style="margin-bottom:0">التكلفة الحقيقية عليك (إلك إنت بس): $${N(b.cost_usd).toFixed(3)} ≈ ${(N(b.cost_usd) * rate).toFixed(3)} د.أ · متوسط الرد ${N(b.replies) ? (N(b.cost_usd) / N(b.replies) * rate).toFixed(4) : 0} د.أ · ربحك ${(N(b.bill_jd) - N(b.cost_usd) * rate).toFixed(3)} د.أ</p></div>
      <div class="card" style="margin-top:10px;overflow:auto"><table class="tbl"><tr><th>اليوم</th><th>الردود</th><th>المطلوب</th><th>التكلفة الحقيقية</th></tr>${(b.days || []).map(d => `<tr><td>${d.day}</td><td>${d.replies}</td><td>${(d.replies * N(b.price_per_reply)).toFixed(3)} د.أ</td><td>$${N(d.cost_usd).toFixed(3)}</td></tr>`).join('') || '<tr><td colspan="4" class="m">ما في ردود بهالفترة</td></tr>'}</table></div>`;
  } else {
    body = `<div class="card"><p style="margin-top:0"><b>${esc(c.name)}</b> · المتجر: ${esc(c.store_name || '—')} · واتساب: ${esc(c.wa_number || '—')}${c.wa_group_name ? ' · جروب المتابعة: ' + esc(c.wa_group_name) : ''} · التوصيل: ${N(c.delivery_fee) ? jd(c.delivery_fee) : 'مجاني'} · سعر الرد: ${N(c.price_per_reply)} د.أ</p>
      <p class="m">الصفحات: ${(pages || []).map(p => esc(p.page_id)).join('، ') || '—'} · مفتاح شركة التوصيل: ${hasKey ? '✅ محطوط' : '❌ مش محطوط'}</p>
      <div class="row"><button class="btn pri" data-act="extEdit">تعديل الإعدادات</button><button class="btn" data-act="extKey">🔑 مفتاح شركة التوصيل</button>${hasKey ? '<button class="btn" data-act="extTest">🩺 فحص الاتصال</button>' : ''}${c.wa_number ? '<button class="btn" data-act="extWaTest">📲 تجربة واتساب</button>' : ''}</div></div>`;
  }
  return head + (warn.length ? `<div class="card err" style="margin-bottom:10px"><small>${warn.map(esc).join('<br>')}</small></div>` : '') +
    `<div class="chips">${subs.map(([k, t]) => `<button class="chip ${sub === k ? 'on' : ''}" data-act="extSub" data-id="${k}">${t}</button>`).join('')}</div>` + body;
}
const extForm = (c = {}) => `<div class="grid2"><label>اسم العميل<input name="name" required value="${esc(c.name || '')}"></label><label>اسم المتجر (البوت بيحكي باسمه)<input name="store_name" value="${esc(c.store_name || '')}"></label>
  <label>واتساب العميل (للتحويلات والطلبات)<input name="wa_number" dir="ltr" placeholder="07XXXXXXXX" value="${esc(c.wa_number || '')}"></label><label>أجرة التوصيل على الزبون (0 = مجاني)<input name="delivery_fee" type="number" step="0.01" value="${N(c.delivery_fee)}"></label>
  <label>سعر الرد اللي بتحاسبه عليه (دينار)<input name="price_per_reply" type="number" step="0.0001" value="${N(c.price_per_reply)}"></label><label>صفحات العميل (أرقام الصفحات، بفاصلة)<input name="pages" dir="ltr" value="${esc(c._pages || '')}"></label>
  <label>اسم المرسل عند شركة التوصيل<input name="sender_name" value="${esc(c.sender_name || '')}"></label><label>رقم المرسل<input name="sender_phone" dir="ltr" value="${esc(c.sender_phone || '')}"></label></div>
  <label>جروب المتابعة على الواتساب (الطلبات الجديدة ومشاكل الإرسال بتروح عليه بدل رقم العميل)<select name="wa_group_id"><option value="">بدون جروب (على رقم العميل)</option>${(S.wa?.groups || []).map(g => `<option value="${esc(g.id)}" ${g.id === c.wa_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
  <label>تعليمات البوت لهالعميل (الدفع، المعاينة، الأسلوب، أي قانون خاص)<textarea name="persona" rows="7">${esc(c.persona || '')}</textarea></label>
  <label class="switch"><input type="checkbox" name="bot_on" ${c.bot_on !== false ? 'checked' : ''}> البوت شغّال على صفحاته</label>
  <label class="switch"><input type="checkbox" name="auto_push" ${c.auto_push !== false ? 'checked' : ''}> الطلب بينبعت لشركة التوصيل أول ما يتثبّت</label>
  <label class="switch"><input type="checkbox" name="mix_offers" ${c.mix_offers ? 'checked' : ''}> العروض بتمشي مخلوطة (منتجات بنفس السعر والعرض بتنحسب مع بعض)</label>
  <label class="switch"><input type="checkbox" name="active" ${c.active !== false ? 'checked' : ''}> العميل فعّال</label>`;
async function extSave(f, id) {
  const row = {name: val(f, 'name'), store_name: val(f, 'store_name'), wa_number: val(f, 'wa_number') || null, delivery_fee: N(val(f, 'delivery_fee')), price_per_reply: N(val(f, 'price_per_reply')),
    sender_name: val(f, 'sender_name') || null, sender_phone: val(f, 'sender_phone') || null, persona: val(f, 'persona'), bot_on: val(f, 'bot_on'), auto_push: val(f, 'auto_push'), active: val(f, 'active'), ...(f.elements.mix_offers ? {mix_offers: val(f, 'mix_offers')} : {}), ...(f.elements.wa_group_id ? {wa_group_id: val(f, 'wa_group_id') || null, wa_group_name: (S.wa?.groups || []).find(g => g.id === val(f, 'wa_group_id'))?.name || null} : {})};
  const pages = val(f, 'pages').split(/[,،\s]+/).map(x => x.replace(/\D/g, '')).filter(x => x.length >= 5);
  let cid = id;
  if (id) { const {error} = await sb.from('ext_clients').update(row).eq('id', id); if (error) throw error; }
  else { const {data, error} = await sb.from('ext_clients').insert(row).select('id').single(); if (error) throw error; cid = data.id; }
  // صفحات العميل: نفس الصفحة ما بتكون لعميلين، وصفحة عليها البوت تبعك بتنطفي عندك
  const {data: taken} = await sb.from('ext_pages').select('page_id,client_id').in('page_id', pages.length ? pages : ['-']);
  const clash = (taken || []).filter(t => t.client_id !== cid);
  if (clash.length) throw new Error('الصفحة ' + clash.map(t => t.page_id).join('، ') + ' مربوطة بعميل ثاني');
  await sb.from('ext_pages').delete().eq('client_id', cid).not('page_id', 'in', `(${pages.map(p => `"${p}"`).join(',') || '"-"'})`);
  if (pages.length) { const {error} = await sb.from('ext_pages').upsert(pages.map(p => ({page_id: p, client_id: cid})), {onConflict: 'page_id'}); if (error) throw error; }
  const mine = S.pages.filter(p => pages.includes(p.page_id) && p.enabled);
  for (const p of mine) await sb.from('bot_pages').update({enabled: false}).eq('page_id', p.page_id);
  if (mine.length) S.pages = (await sb.from('bot_pages').select('*').order('name')).data || [];
  S.extC = cid; toast('انحفظ'); render(true);
}
Object.assign(A, {
  adConvs: async (id, el) => {
    const {data, error} = await sb.from('v_conversations').select('id,customer,channel,page_name,last_in,last_text,order_id,status').eq('ad_id', id).order('last_in', {ascending: false, nullsFirst: false}).limit(60);
    if (error) throw error;
    const n = (data || []).length, o = (data || []).filter(x => x.order_id).length;
    modal('💬 محادثات إعلان «' + (el?.dataset?.name || id) + '»', `<p class="m" style="margin-top:0">${n} محادثة · ${o} منها صار فيها طلب (${n ? Math.round(o / n * 100) : 0}%)</p>
      <div class="list">${(data || []).map(x => `<div class="item" data-act="openConv" data-id="${x.id}" style="cursor:pointer"><div class="c1"><b>${esc(x.customer || 'زبون')}</b> <small class="m">${esc(x.channel || '')} · ${esc(x.page_name || '')}</small> ${x.order_id ? pill('🛒 طلب', 'good') : ''}<br><small>${esc(String(x.last_text || '').slice(0, 120))}</small></div><small class="m">${ago(x.last_in)}</small></div>`).join('') || '<div class="empty">ما في محادثات من هالإعلان</div>'}</div>`, null);
  },
  extPick: id => { S.extC = N(id); S.extSub = 'orders'; render(); },
  extSub: id => { S.extSub = id; render(); },
  extNew: async () => { if (!S.wa?.groups) S.wa = (await sb.from('bot_wa').select('*').eq('id', 1).maybeSingle()).data || {}; modal('عميل خارجي جديد', extForm(), f => extSave(f, null)); },
  extEdit: async () => {
    if (!S.wa?.groups) S.wa = (await sb.from('bot_wa').select('*').eq('id', 1).maybeSingle()).data || {};
    const c = S.extList.find(x => x.id === S.extC); const {data: pg} = await sb.from('ext_pages').select('page_id').eq('client_id', c.id);
    modal('إعدادات ' + c.name, extForm({...c, _pages: (pg || []).map(p => p.page_id).join(', ')}), f => extSave(f, c.id));
  },
  extKey: () => modal('🔑 مفتاح شركة التوصيل (Logestechs)', `<p class="m" style="margin-top:0">مفتاح الـ API تبع حساب العميل عند شركة التوصيل. بينحفظ بالسيرفر بس، وما حدا بيقدر يشوفه بعد الحفظ (ولا إنت).</p><input name="k" type="password" dir="ltr" required autocomplete="off">`,
    async f => { await rpc('ext_set_key', {cid: S.extC, k: val(f, 'k')}); toast('انحفظ المفتاح'); render(true); }),
  extWaTest: async () => { await fn({action: 'ext_wa_test', client_id: S.extC}); toast('📲 انحطت الرسالة بالدور، بتوصل خلال ثواني إذا برنامج الواتساب شغّال'); },
  extTest: async () => { const r = await fn({action: 'ext_test', client_id: S.extC}); toast(`✅ الاتصال شغّال: ${r.cities} مدينة عندهم`); },
  extPush: async id => { const r = await fn({action: 'ext_push', order_id: N(id)}); r.ok ? toast('✅ انبعت' + (r.ref ? ' — رقمهم ' + r.ref : '')) : toast(r.error, true); render(true); },
  extCancel: async id => { if (!confirm('إلغاء الطلب؟ (ما بينبعت لشركة التوصيل)')) return; const {error} = await sb.from('ext_orders').update({status: 'cancelled'}).eq('id', N(id)); if (error) throw error; render(true); },
  extProd: id => {
    const p = (S.extProds || []).find(x => x.id === id) || {};
    modal(p.id ? 'تعديل منتج' : 'منتج جديد', `<div class="grid2"><label>الاسم<input name="name" required value="${esc(p.name || '')}"></label><label>أسماء ثانية (بفاصلة)<input name="aliases" value="${esc(p.aliases || '')}"></label>
      <label>السعر (دينار)<input name="price" type="number" step="0.01" required value="${p.price ?? ''}"></label><label>العروض (مثلاً: حبتين بـ 10)<input name="offers" value="${esc(p.offers || '')}"></label>
      <label>📦 المخزون (عدد الحبات — فاضي = بدون عدّ)<input name="stock" type="number" step="1" min="0" value="${p.stock ?? ''}"></label></div>
      <label>المعلومات<textarea name="info" rows="5">${esc(p.info || '')}</textarea></label><label>أسئلة متكررة (س: / ج:)<textarea name="faq" rows="4">${esc(p.faq || '')}</textarea></label>
      <label>روابط الصور (رابط بكل سطر)<textarea name="images" rows="2" dir="ltr">${esc((p.images || []).join('\n'))}</textarea></label>
      <label class="switch"><input type="checkbox" name="available" ${p.available !== false ? 'checked' : ''}> متوفر</label><label class="switch"><input type="checkbox" name="no_inspect" ${p.no_inspect ? 'checked' : ''}> ممنوع المعاينة (استعمال شخصي)</label>
      ${p.id ? `<button type="button" class="btn sm dng" data-act="extProdDel" data-id="${p.id}">حذف المنتج</button>` : ''}`,
      async f => {
        const row = {client_id: S.extC, name: val(f, 'name'), aliases: val(f, 'aliases'), price: N(val(f, 'price')), offers: val(f, 'offers'), info: val(f, 'info'), faq: val(f, 'faq'),
          images: val(f, 'images').split('\n').map(x => x.trim()).filter(x => /^https?:\/\//.test(x)), available: val(f, 'available'), no_inspect: val(f, 'no_inspect'), stock: val(f, 'stock') === '' ? null : Math.max(0, Math.round(N(val(f, 'stock')))), updated_at: new Date().toISOString()};
        const {error} = p.id ? await sb.from('ext_products').update(row).eq('id', p.id) : await sb.from('ext_products').insert(row);
        if (error) throw error; toast('انحفظ المنتج'); render(true);
      });
  },
  extProdDel: async id => { if (!confirm('حذف المنتج؟')) return; const {error} = await sb.from('ext_products').delete().eq('id', id); if (error) throw error; closeModal(); render(true); },
  extConv: async id => {
    const [{data: cv}, {data: m}] = await Promise.all([sb.from('ext_convs').select('*').eq('id', id).single(), sb.from('ext_msgs').select('*').eq('conv_id', id).order('id').limit(300)]);
    S.extConvId = id;
    modal(cv.customer || 'زبون', `<div class="chat"><div class="msgs" style="max-height:55vh">${(m || []).map(x => `<div class="bub ${x.dir === 'in' ? 'in' : x.by_bot ? 'bot' : 'hum'}">${msgHtml(x.text)}${x.failed ? ' ⚠ ما وصل' : ''}<small>${tm(x.at)}</small></div>`).join('')}</div></div>
      <label style="margin-top:8px">ابعت رسالة للزبون من الصفحة<textarea name="t" rows="2"></textarea></label>
      <div class="row">${cv.handoff || (cv.paused_until && Date.parse(cv.paused_until) > Date.now()) ? '<button type="button" class="btn" data-act="extResume">🤖 رجّع البوت يرد</button>' : ''}<button type="button" class="btn ${cv.bot_off ? '' : 'dng'}" data-act="extBotOff">${cv.bot_off ? 'شغّل البوت على هالزبون' : 'وقّف البوت على هالزبون'}</button></div>`,
      async f => { const t = val(f, 't'); if (!t) return false; await fn({action: 'ext_send', conv_id: id, text: t}); toast('انبعت'); A.extConv(id); return false; }, 'إرسال');
  },
  extResume: async () => { await sb.from('ext_convs').update({handoff: false, handoff_reason: null, paused_until: null}).eq('id', S.extConvId); toast('البوت رجع يرد على هالزبون'); closeModal(); render(true); },
  extBotOff: async () => { const {data: cv} = await sb.from('ext_convs').select('bot_off').eq('id', S.extConvId).single(); await sb.from('ext_convs').update({bot_off: !cv.bot_off}).eq('id', S.extConvId); closeModal(); render(true); },
});
document.addEventListener('change', e => { if (e.target.id === 'extFrom' || e.target.id === 'extTo') { S[e.target.id] = e.target.value; render(true); } });

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) { if (e.target.id === 'drawer') $('#drawer').hidden = true; if (e.target.id === 'modal') closeModal(); return; }
  const f = A[el.dataset.act]; if (!f) return;
  if (el.tagName === 'A') return;
  e.preventDefault();
  try { await f(el.dataset.id, el); } catch (er) { toast(errMsg(er), true); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'adsFrom' || e.target.id === 'adsTo') { S[e.target.id] = e.target.value; if (S.adsTo < S.adsFrom) S.adsTo = S.adsFrom; render(); return; }
  if (e.target.id === 'ordFrom' || e.target.id === 'ordTo') { S[e.target.id] = e.target.value; if (S.ordFrom && S.ordTo && S.ordTo < S.ordFrom) S.ordTo = S.ordFrom; render(); return; }
  if (e.target.dataset?.cmap != null) {
    const c = S.adsR?.campaigns?.[N(e.target.dataset.cmap)]; if (!c) return;
    const pid = e.target.value || null, now = new Date().toISOString();
    const {error} = await sb.from('bot_ad_map').upsert(c.ads.map(a => ({ad_id: a.ad_id, product_id: pid, updated_at: now})));
    if (error) return toast(errMsg(error), true); toast(`انحفظ المنتج للحملة (${c.ads.length} إعلان)`); render(true); return;
  }
  if (e.target.dataset?.admap) {
    const {error} = await sb.from('bot_ad_map').upsert({ad_id: e.target.dataset.admap, product_id: e.target.value || null, updated_at: new Date().toISOString()});
    if (error) return toast(errMsg(error), true); toast('انحفظ المنتج لهالإعلان'); render(true); return;
  }
  const t = e.target;
  if (t.id === 'pImgIn') { await uploadImgs([...t.files]); t.value = ''; return; }
  if (t.dataset.pgroup) {
    try {
      const id = t.dataset.pgroup, name = pagesCache?.pages?.find(p => p.id === id)?.name;
      await savePage(id, {wa_group_id: t.value || null, wa_group_name: (S.wa.groups || []).find(g => g.id === t.value)?.name || null}, name);
      toast(t.value ? 'طلبات هالصفحة رح تروح على هالجروب' : 'طلبات هالصفحة رح تروح على الجروب العام');
    } catch (er) { toast(errMsg(er), true); }
    return;
  }
  if (t.dataset.pg) {
    try {
      const name = pagesCache?.pages?.find(p => p.id === t.dataset.pg)?.name;
      await savePage(t.dataset.pg, {[t.dataset.k]: t.checked}, name);
      toast(t.dataset.k === 'enabled' ? (t.checked ? 'البوت اشتغل على هالصفحة' : 'البوت وقف على هالصفحة') : (t.checked ? 'الطلبات رح تتأكد تلقائياً' : 'الطلبات رح تستنى المراجعة'));
    } catch (er) { toast(errMsg(er), true); t.checked = !t.checked; }
  }
});
let qT;
document.addEventListener('input', e => {
  if (e.target.id === 'convPg' || e.target.id === 'convSt') { S[e.target.id] = e.target.value; render(true); return; }
  if (e.target.id === 'ordQ' || e.target.id === 'convQ') { clearTimeout(qT); qT = setTimeout(() => { S[e.target.id] = e.target.value.trim(); render(true).then(() => { const i = $('#' + e.target.id); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 450); }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'tform') {
    e.preventDefault();
    const t = $('#tin').value.trim(); if (!t) return;
    S.chat.push({from: 'customer', text: t}); $('#tin').value = ''; $('#tmsgs').innerHTML = chatHtml() + '<div class="bub bot m">…</div>'; $('#tmsgs').scrollTop = 1e6;
    try {
      const r = await fn({action: 'test', page_id: $('#tPage')?.value || '', messages: S.chat.map(m => ({from: m.from, text: m.text}))});
      const dbg = [r.stage && 'المرحلة: ' + ({chat: 'سؤال', collecting: 'بيجمع بيانات', summary: 'ملخص', confirmed: '✅ الزبون أكّد', handoff: '🙋 تحويل'}[r.stage] || r.stage),
        r.items?.length && 'الطلب: ' + r.items.map(i => `${i.product}×${i.qty}=${i.line_total}`).join('، ') + ` + توصيل ${r.fee}`,
        r.handoff_reason && 'سبب التحويل: ' + r.handoff_reason, r.problems?.length && '⛔ ما كان رح ينبعت: ' + r.problems.join(' | '), `$${N(r.cost).toFixed(4)} · ${r.model}`].filter(Boolean).map(esc).join('<br>');
      S.chat.push({from: 'bot', text: r.reply || '(بدون رد)', dbg, imgs: r.images || []});
    } catch (er) { S.chat.push({from: 'bot', text: '⚠ ' + errMsg(er)}); }
    $('#tmsgs').innerHTML = chatHtml(); $('#tmsgs').scrollTop = 1e6;
    return;
  }
  if (e.target.id === 'sform') {
    e.preventDefault();
    const f = e.target, fees = {};
    String(val(f, 'fees')).split('\n').forEach(l => { const [c, v] = l.split(/[=:،,]/).map(x => x?.trim()); if (c && v !== undefined && v !== '') fees[c] = N(v); });
    const row = {enabled: val(f, 'enabled'), store_name: val(f, 'store_name'), delay_sec: N(val(f, 'delay_sec')), persona: val(f, 'persona'), hours_mode: val(f, 'hours_mode'),
      hours_from: val(f, 'hours_from') || '09:00', hours_to: val(f, 'hours_to') || '23:00', daily_cap: N(val(f, 'daily_cap')) || 800,
      pause_words: listOf(val(f, 'pause_words')), resume_words: listOf(val(f, 'resume_words')), pause_minutes: N(val(f, 'pause_minutes')) || 60, human_pause_min: N(val(f, 'human_pause_min')),
      ai_mode: val(f, 'ai_mode') || 'smart', daily_budget: val(f, 'daily_budget') === '' ? 10 : Math.max(0, N(val(f, 'daily_budget'))), provider: val(f, 'provider'), model: val(f, 'model'), base_url: val(f, 'base_url'), qwen_url: val(f, 'qwen_url') || null, qwen_model: val(f, 'qwen_model') || 'qwen4-max', qwen_think: val(f, 'qwen_think'), voice_on: val(f, 'voice_on'), claude_off: val(f, 'claude_off'), price_in: N(val(f, 'price_in')), price_out: N(val(f, 'price_out')),
      order_flow: val(f, 'order_flow'), order_reply: val(f, 'order_reply'),
      handoff_resume: val(f, 'handoff_resume'), handoff_wait_min: Math.min(2, Math.max(1, N(val(f, 'handoff_wait_min')) || 1)),
      followup_on: val(f, 'followup_on'), followup_after_min: Math.max(10, N(val(f, 'followup_after_min')) || 60), followup_max: Math.min(5, Math.max(1, N(val(f, 'followup_max')) || 2)), followup_msg: val(f, 'followup_msg'),
      delivery_fees: fees, confirm_notify: val(f, 'confirm_notify'), confirm_msg: val(f, 'confirm_msg'),
      fn_url: String(CFG.url || '').replace(/\/$/, '') + '/functions/v1/bot-agent', updated_at: new Date().toISOString()};
    try {
      const {error} = await sb.from('bot_settings').update(row).eq('id', 1); if (error) throw error;
      if (val(f, 'api_key')) await rpc('bot_set_key', {k: val(f, 'api_key')});
      Object.assign(S.set, row); toast('انحفظت الإعدادات'); render(true);
    } catch (er) { toast(errMsg(er), true); }
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); $('#drawer').hidden = true; } });

boot().catch(e => { $('#boot').innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; });
})();
