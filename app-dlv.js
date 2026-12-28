/* صابر أونلاين ERP — فرع شركة التوصيل
   مساحة شغل ثالثة جنب المتجر والوكالة: طرود، تجار، مناديب، بوالص، كشوفات، تصدير Excel لشركات ثانية.
   التاجر والمندوب إلهم دخول خاص (إيميل + كلمة سر) وبيشوفوا بس شغلهم. الحماية كلها بقاعدة البيانات (supabase/delivery.sql). */
(() => {
'use strict';
const K = window.App._;
const {$, $$, esc, N, fmt, pill, kpi, head, table, toast, openForm, openInfo, closeM, copyText, can, isAdmin, V, A, ST, ui,
  ACT_SEC, SEC_NAME, NAVS, WS, SECTIONS, TEMPLATES, TPL_DESC, ALIAS, today, addDays, monthOf, monthEnd, fmtDT, dayName, cleanPhone, PHONE_RE} = K;
const db = new Proxy({}, {get: (_, k) => { const d = K.db; const v = d[k]; return typeof v === 'function' ? v.bind(d) : v; }});
const jd = n => fmt(n) + ' د.أ';

/* ================= التسجيل بالنظام ================= */
WS.dlv = {name: 'شركة التوصيل', mark: 'ت', sub: 'الطرود والتجار والمناديب والبوالص والكشوفات'};
const NAV_STAFF = [['اليومي', ['dlvdash', 'dlvparcels', 'dlvclosed']], ['المالية', ['dlvstmt']],
  ['الإعداد', ['dlvmerch', 'dlvdrivers', 'dlvzones', 'dlvexport', 'dlvpartners', 'dlvset', ...(K.dlvOnly ? ['users'] : [])]]];
const NAV_MER = [['حسابي', ['dlvmdash', 'dlvmparcels', 'dlvmclosed', 'dlvmstmt']]];
const NAV_DRV = [['شغلي', ['dlvdrv', 'dlvdstmt']]];
NAVS.dlv = NAV_STAFF;
Object.assign(SEC_NAME, {dlv: 'شركة التوصيل (الفرع)', dlvdash: 'ملخص التوصيل', dlvparcels: 'الطرود', dlvstmt: 'الكشوفات المالية', dlvmerch: 'التجار والأسعار',
  dlvdrivers: 'المناديب والعمولات', dlvzones: 'المناطق', dlvexport: 'تصدير لشركات ثانية', dlvpartners: 'شركات التوصيل التانية', dlvset: 'إعدادات التوصيل',
  dlvclosed: 'الطلبات المكتملة', dlvmclosed: 'طرودي المكتملة', dlvmdash: 'ملخصي', dlvmparcels: 'طرودي', dlvmstmt: 'كشوفاتي', dlvdrv: 'مهامي', dlvdstmt: 'كشوفاتي'});
if (!SECTIONS.some(s => s[0] === 'dlv')) SECTIONS.push(['dlv', 'شركة التوصيل (الفرع)']);
['dlvdash', 'dlvparcels', 'dlvclosed', 'dlvstmt', 'dlvmerch', 'dlvdrivers', 'dlvzones', 'dlvexport'].forEach(k => ALIAS[k] = 'dlv');
['dlvpartners', 'dlvset'].forEach(k => ALIAS[k] = 'dlvadm');
['dlvmdash', 'dlvmparcels', 'dlvmclosed', 'dlvmstmt'].forEach(k => ALIAS[k] = 'dlvmer');
['dlvdrv', 'dlvdstmt'].forEach(k => ALIAS[k] = 'dlvdrv');
TEMPLATES['موظف توصيل'] = {dlv: 'edit'}; TPL_DESC['موظف توصيل'] = 'فرع التوصيل كامل: الطرود والطباعة والمناديب والكشوفات (بدون حذف أو إعدادات)';
TEMPLATES['محاسب توصيل'] = {dlv: 'view'}; TPL_DESC['محاسب توصيل'] = 'فرع التوصيل عرض فقط: الطرود والكشوفات والتقارير';
const EDIT_ACTS = ['dlBulkSt', 'dlBulkDrv', 'dlScan', 'dlMerch', 'dlPrices', 'dlDrv', 'dlZone', 'dlZones', 'dlTpl', 'dlTplDel', 'dlMkSt', 'dlStatus', 'dlPartnerSend', 'dlAssignPartner', 'dlHold', 'dlMkSt2'];
EDIT_ACTS.forEach(a => ACT_SEC[a] = 'dlv');
['dlLogin', 'dlPartner', 'dlPartnerTest', 'dlSaveSet', 'dlDelSt'].forEach(a => ACT_SEC[a] = 'dlvadm');
K.liveIgnore.add('dlv_parcels'); K.liveIgnore.add('dlv_statements');
['dlvdash', 'dlvparcels', 'dlvclosed', 'dlvmdash', 'dlvmparcels', 'dlvmclosed', 'dlvdrv', 'dlvstmt'].forEach(v => K.liveViews[v] = ['dlv_parcels', 'dlv_statements']);

K.dlvOn = () => can('dlv') || !!ST.dlvAcc;
const R = () => can('dlv', 'edit') ? 'staff' : can('dlv') ? 'viewer' : ST.dlvAcc?.kind || null;
const isStaff = () => ['staff', 'viewer'].includes(R());

K.onEnterAwait.push(async () => {
  ST.dlvAcc = null; ST.dlv = null; NAVS.dlv = NAV_STAFF;
  const me = K.me; if (!me) return;
  try { ST.dlvAcc = (await db.q('dlv_accounts', {eq: {user_id: me.id}}))[0] || null; } catch (e) { ST.dlvAcc = null; }
  if (ST.dlvAcc && !can('dlv')) {
    me.perms = {...(me.perms || {}), [ST.dlvAcc.kind === 'merchant' ? 'dlvmer' : 'dlvdrv']: 'edit'};
    NAVS.dlv = ST.dlvAcc.kind === 'merchant' ? NAV_MER : NAV_DRV;
  }
  if (K.dlvOn()) await loadRefs().catch(() => {});
});
async function loadRefs() {
  // كل الطلبات مع بعض بدل ورا بعض (أسرع بالفتح)
  const [set, zones, merchants, drivers, partners, tpls] = await Promise.all([
    db.q('dlv_settings', {eq: {id: 1}}), db.q('dlv_zones', {order: ['city', true], order2: ['area', true]}),
    db.q('dlv_merchants', {order: ['name', true]}), db.q('dlv_drivers', {order: ['name', true]}),
    isAdmin() ? db.q('dlv_partners', {order: ['id', true]}).catch(() => []) : can('dlv', 'edit') ? db.rpc('dlv_partner_list', {}).catch(() => []) : [],
    isStaff() ? db.q('dlv_export_tpls', {order: ['id', true]}).catch(() => []) : []]);
  ST.dlv = {set: set[0] || {}, zones, merchants, drivers, partners: partners || [], tpls: tpls || []};
}
// جروبات الواتساب (من جسر الواتساب بجهاز المكتب) لاختيار جروب كل شركة/مندوب
async function waGroups() { const g = await db.rpc('dlv_wa_groups_list', {}).catch(() => []); return Array.isArray(g) ? g : []; }
const waJid = ph => { const d = String(ph || '').replace(/\D/g, '').replace(/^00/, '').replace(/^07/, '9627'); return /^9627[789]\d{7}$/.test(d) ? d + '@s.whatsapp.net' : null; };
const D = () => ST.dlv || {set: {}, zones: [], merchants: [], drivers: [], partners: [], tpls: []};

/* ================= ثوابت ومساعدات ================= */
const STS = {review: ['قيد المراجعة', 'info'], printed: ['تم الطباعة', 'brand'], edited: ['تم التعديل', 'warn'], ready: ['جاهز', 'good'], out: ['قيد التوصيل', 'warn'], delivered: ['تم التوصيل', 'good'],
  postponed: ['مؤجل', 'warn'], rejected: ['رفض الاستلام', 'bad'], cancelled: ['ملغي', '']};
const SK = Object.keys(STS);
const sl = k => D().set.status_labels?.[k] || STS[k]?.[0] || k;
const sp = k => pill(sl(k), STS[k]?.[1]);
const isRet = p => ['rejected', 'cancelled'].includes(p.status);
// الحالة كاملة: مكتمل / مكتمل راجع / تم تسليم المرتجع للتاجر / أو الحالة العادية
const spP = p => p.closed_at ? (isRet(p) ? pill('✔ مكتمل راجع', '') : pill('✔ مكتمل', 'good'))
  : p.return_hold ? sp(p.status) + ' ' + pill('⛔ مرفوض استلامه', 'bad')
  : p.recv_statement_id && isRet(p) ? pill('📥 رجع للمستودع', 'good')
  : isRet(p) && p.returned_at && p.partner_id ? pill('↩ جاري الإرجاع لإلنا', 'warn')   // الشركة رجّعته (عندهم «مستلمة غير مؤكدة»)
  : isRet(p) && (p.returned_at || p.return_statement_id) ? pill('↩ تم تسليم المرتجع للتاجر', 'info')
  : p.status === 'edited' && /^❌/.test(p.last_note || '') ? pill('❌ ملغي — اسحبه من المطبوع', 'bad') : sp(p.status);   // الشركة خلّت الزبون يعاين بدون موافقتنا   // الزبون لغى بعد الطباعة
const SERV = {normal: 'عادي', express: 'مستعجل', exchange: 'تبديل'};
const SRC = {admin: 'الإدارة', merchant: 'التاجر', api: 'API', import: 'استيراد'};
const INSP = {view: 'يسمح بالمعاينة', open: 'يسمح بالفتح والتجربة', forbidden: 'ممنوع المعاينة'};
const FLAGS = {fragile: 'قابل للكسر', perishable: 'قابل للتلف', liquid: 'سوائل'};
// شارات التعامل مع الطرد (للقائمة والتفاصيل والمندوب)
const handling = (p, all) => [p.inspection === 'forbidden' ? pill('⛔ ممنوع المعاينة', 'bad') : p.inspection === 'open' ? pill('📦 يسمح بالفتح والتجربة', 'info') : all ? pill('👁 يسمح بالمعاينة', '') : '',
  ...(p.flags || []).map(f => pill(f === 'fragile' ? '🍷 قابل للكسر' : f === 'perishable' ? '⏳ قابل للتلف' : '💧 سوائل', 'warn'))].filter(Boolean).join(' ');
const REASONS = {postponed: ['الزبون طلب تأجيل', 'ما رد على التلفون', 'مغلق / خارج التغطية', 'مش بالبيت', 'العنوان مش واضح'],
  rejected: ['رفض الاستلام', 'السعر مش متفق عليه', 'البضاعة مش مطابقة', 'الزبون ما طلب', 'بدو يفتح الطرد قبل الدفع'],
  cancelled: ['إلغاء من التاجر', 'إلغاء من الزبون', 'طلب مكرر', 'رقم غلط']};
const byId = (arr, id) => arr.find(x => String(x.id) === String(id));
const mName = id => byId(D().merchants, id)?.name || '—';
const dName = id => id ? (byId(D().drivers, id)?.name || '—') : '—';
const zObj = id => byId(D().zones, id);
const isGov = z => z && z.area === z.city;
const OTHER = 'مناطق أخرى';
const needsAddr = z => z && (isGov(z) || z.area === OTHER);
const nzA = v => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ّ/g, '');
// يدوّر على اسم منطقة جوا نص (العنوان مثلاً). أول منطقة بتظهر بالنص بتربح، ولو بالتساوي الأطول
function zoneInText(text, city) {
  const t = nzA(text), c = city ? nzA(city) : '';
  const hits = D().zones.filter(z => z.active && !isGov(z) && z.area !== OTHER && (!c || nzA(z.city) === c)).map(z => ({z, k: nzA(z.area)}))
    .filter(x => x.k.length > 2 && t.includes(x.k)).map(x => ({...x, i: t.indexOf(x.k)})).sort((a, b) => a.i - b.i || b.k.length - a.k.length);
  return hits[0]?.z || null;
}
const zName = id => { const z = zObj(id); return !z ? '—' : isGov(z) ? z.city : `${z.city} - ${z.area}`; };
const due = p => p.status === 'delivered' ? N(p.collected_amount ?? p.cod_amount) - N(p.delivery_fee) : p.status === 'rejected' ? -N(p.return_fee) : 0;
const waLink = ph => 'https://wa.me/' + String(ph || '').replace(/\D/g, '').replace(/^0/, '962');
const cityList = () => [...new Set(D().zones.map(z => z.city))];
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
function loadScript(src) {
  return new Promise((res, rej) => { if ([...document.scripts].some(s => s.src.endsWith(src))) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('ما قدرت أحمّل ' + src)); document.head.appendChild(s); });
}
async function parcelsByIds(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 300) out.push(...await db.q('dlv_parcels', {in: {id: ids.slice(i, i + 300)}}));
  return out.sort((a, b) => a.number - b.number);
}
// شجرة المناطق لقائمة الاختيار (كل المناطق تنزل، مع بحث)
function zoneOptions(sel, filter = '') {
  const t = filter.trim(), ok = z => (z.active || String(z.id) === String(sel)) && (!t || (z.city + ' ' + z.area).includes(t));
  const opt = (z, l) => `<option value="${z.id}" ${String(z.id) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`;
  const areas = cityList().map(c => { const zs = D().zones.filter(z => z.city === c && !isGov(z) && ok(z)); return zs.length ? `<optgroup label="${esc(c)}">${zs.map(z => opt(z, z.area)).join('')}</optgroup>` : ''; }).join('');
  const govs = D().zones.filter(z => isGov(z) && ok(z));
  return areas + (govs.length ? `<optgroup label="المحافظات">${govs.map(z => opt(z, z.city)).join('')}</optgroup>` : '');
}

/* ================= الفلترة ================= */
const emptyF = () => ({q: '', status: [], merchant: [], driver: [], city: [], zone: [], df: 'created_at', preset: 'all', from: '', to: '',
  cod_min: '', cod_max: '', service: '', source: '', inspection: '', flag: '', partner: '', assigned: '', driver_settled: '', merchant_paid: '', returned: '', exported: '', stuck: ''});
const PRESETS = {all: 'كل الأوقات', today: 'اليوم', yesterday: 'أمس', d7: 'آخر 7 أيام', month: 'هذا الشهر', last_month: 'الشهر الماضي', custom: 'من - إلى'};
const DFS = {created_at: 'تاريخ الإنشاء', delivered_at: 'تاريخ التوصيل', out_at: 'تاريخ الخروج للتوصيل', updated_at: 'آخر تحديث'};
const GROUPS = {'': 'بدون تجميع', created_day: 'تاريخ الإنشاء (يومي)', created_month: 'تاريخ الإنشاء (شهري)', delivered_day: 'تاريخ التوصيل (يومي)',
  delivered_month: 'تاريخ التوصيل (شهري)', status: 'الحالة', merchant: 'التاجر', driver: 'المندوب', city: 'المدينة', zone: 'المنطقة'};
const SORTS = {number_desc: 'الأحدث أولاً', number_asc: 'الأقدم أولاً', updated_desc: 'آخر تحديث', cod_desc: 'المبلغ الأعلى', cod_asc: 'المبلغ الأقل', name_asc: 'اسم المستلم'};
const newList = () => ({f: emptyF(), page: 0, size: 50, sort: 'number_desc', group: '', adv: false});
// mode: open = الطرود النشطة، closed = الطلبات المكتملة (كل وحدة إلها فلترها)
const LS = {list: newList(), cl: newList(), mode: 'open', sel: new Set(), allSel: false};
const dl = () => LS.mode === 'closed' ? LS.cl : LS.list;
function serverF(f) {
  const o = {...f}; const t = today();
  const r = {today: [t, t], yesterday: [addDays(t, -1), addDays(t, -1)], d7: [addDays(t, -6), t], month: [monthOf(t) + '-01', t]};
  if (f.preset === 'last_month') { const lm = monthOf(addDays(monthOf(t) + '-01', -1)); r.last_month = [lm + '-01', monthEnd(lm)]; }
  if (r[f.preset]) [o.from, o.to] = r[f.preset]; else if (f.preset !== 'custom') { o.from = ''; o.to = ''; }
  const nums = String(f.q || '').trim().split(/[\s,،]+/).filter(Boolean);
  if (nums.length > 1 && nums.every(x => /^\d+$/.test(x))) { o.numbers = nums; o.q = ''; } else o.q = String(f.q || '').trim();
  if (R() === 'merchant') o.merchant = [];
  o.closed = LS.mode === 'closed' ? 'yes' : 'no';
  delete o.preset; return o;
}
const activeCount = f => ['merchant', 'driver', 'city', 'zone'].filter(k => f[k].length).length +
  ['cod_min', 'cod_max', 'service', 'source', 'inspection', 'flag', 'partner', 'assigned', 'driver_settled', 'merchant_paid', 'returned', 'exported', 'stuck'].filter(k => f[k]).length;

function multiDD(label, key, items, sel) {
  return `<details class="dlms" data-ms="${key}"><summary><span>${label}</span><b>${sel.length ? sel.length + ' محدد' : 'الكل'}</b></summary><div>
    ${items.length > 8 ? '<input class="inl dlms-q" placeholder="بحث…">' : ''}${items.map(([v, l]) => `<label><input type="checkbox" value="${esc(v)}" ${sel.includes(String(v)) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div></details>`;
}
function sel1(label, key, map, val) {
  return `<label class="fld"><span>${label}</span><select data-fs="${key}"><option value="">الكل</option>${Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${String(val) === String(k) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
}
function readAdv() {
  const f = dl().f;
  $$('[data-ms]').forEach(d => { f[d.dataset.ms] = [...d.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value); });
  $$('[data-fs]').forEach(x => { f[x.dataset.fs] = x.value; });
}

/* ================= لوحة التحكم ================= */
let dashF = {merchant: '', preset: 'month'};
V.dlvdash = V.dlvmdash = async () => {
  const role = R(), mer = role === 'merchant';
  const f = {...serverF({...emptyF(), preset: dashF.preset, merchant: dashF.merchant && !mer ? [dashF.merchant] : []}), closed: ''};
  const d = await db.rpc('dlv_dash', {f});
  const bs = k => d.by_status?.[k] || {n: 0, cod: 0};
  const closed = bs('delivered').n + bs('rejected').n + bs('cancelled').n + N(d.closed);
  const goF = (o) => `data-act="dlGoF" data-id='${esc(JSON.stringify(o))}'`;
  return head(mer ? 'أهلين ' + esc(mName(ST.dlvAcc?.merchant_id)) : 'ملخص التوصيل', `${PRESETS[dashF.preset]} · ${d.total} طرد`,
      `${!mer ? `<select class="inl" data-dchg="dashM"><option value="">كل التجار</option>${D().merchants.map(m => `<option value="${m.id}" ${String(m.id) === dashF.merchant ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>` : ''}
       <select class="inl" data-dchg="dashP">${Object.entries(PRESETS).filter(([k]) => k !== 'custom').map(([k, v]) => `<option value="${k}" ${k === dashF.preset ? 'selected' : ''}>${v}</option>`).join('')}</select>
       ${role !== 'viewer' ? '<button class="btn pri" data-act="dlNew">+ طرد جديد</button>' : ''}`) +
    (N(d.stuck) && !mer ? `<div class="dl-alert" ${goF({stuck: '1'})}><b>⚠ ${d.stuck} طرد عالق</b> — قيد التوصيل من زمان، أو مؤجل وموعده اليوم. اضغط لتشوفهم</div>` : '') +
    `<div class="kpis">
      <a class="kpi hl dl-k" ${goF({status: ['out', 'postponed']})}><span>طرود قيد التسليم</span><b>${jd(d.in_delivery)}</b><small>${bs('out').n + bs('postponed').n} طرد</small></a>
      <a class="kpi dl-k" ${goF({status: ['delivered'], driver_settled: 'no'})}><span>${mer ? 'محصّل وبانتظار التسوية' : 'كاش مع المناديب'}</span><b>${jd(d.with_drivers)}</b></a>
      <a class="kpi dl-k" ${goF({merchant_paid: 'no', driver_settled: 'yes'})}><span>${mer ? 'رصيدك الجاهز للصرف' : 'جاهز للدفع للتجار'}</span><b>${jd(d.ready_merchants)}</b></a>
      <a class="kpi dl-k" ${goF({merchant_paid: 'yes'})}><span>${mer ? 'انصرفلك' : 'انصرف للتجار'}</span><b>${jd(d.paid_merchants)}</b></a>
      ${!mer ? kpi('ربح التوصيل (صافي)', jd(d.profit), 'أجور التوصيل والرواجع ناقص العمولات') : ''}
      ${kpi('مستوى الخدمة', closed ? Math.round((bs('delivered').n + N(d.closed_del)) / closed * 100) + '%' : '—', 'نسبة التسليم من الطرود المسكّرة')}
    </div>
    <div class="dl-stats">${SK.map(k => `<a class="dl-stat st-${k}" ${goF({status: [k]})}><small>${jd(bs(k).cod)}</small><b>${bs(k).n}</b><span>${sl(k)}</span></a>`).join('')}
      <a class="dl-stat st-rejected" ${goF({flag: 'returning'})} title="الشركة رجّعتهم لإلنا (عندهم «مستلمة غير مؤكدة») — امسحهم «📥 رجع للمستودع» لما يوصلوا"><small>${jd(bs('returning').cod)}</small><b>${bs('returning').n}</b><span>↩ جاري الإرجاع لإلنا</span></a>
      <a class="dl-stat st-delivered" ${goF({flag: 'in_wh'})}><small>${jd(bs('in_wh').cod)}</small><b>${bs('in_wh').n}</b><span>📥 رجع للمستودع</span></a>
      ${N(d.ret_hold) ? `<a class="dl-stat st-cancelled" ${goF({flag: 'return_hold'})}><small>معلّق</small><b>${d.ret_hold}</b><span>⛔ مرفوض استلامه</span></a>` : ''}
      <a class="dl-stat st-ret" ${goF({returned: 'no'})}><small>بالمستودع</small><b>${d.returns_wh}</b><span>رواجع لازم ترجع</span></a></div>
    ${N(d.closed) ? `<p class="note"><a href="#" data-act="dlGoClosed">✔ ${d.closed} طلب مكتمل بهالفترة (${N(d.closed_del)} مسلّم، ${N(d.closed_ret)} راجع) ← صفحة الطلبات المكتملة</a></p>` : ''}` +
    (!mer && d.drivers?.length ? `<div class="card"><h2>المناديب</h2>${table([{h: 'المندوب', f: x => `<b>${esc(x.name)}</b>`}, {h: 'قيد التوصيل', f: x => x.out_n}, {h: 'سلّم', f: x => x.del_n},
      {h: 'رفض', f: x => x.rej_n}, {h: 'مؤجل', f: x => x.post_n}, {h: 'كاش معه', f: x => `<b>${jd(x.cash)}</b>`}], d.drivers)}</div>` : '');
};

/* ================= الطرود ================= */
V.dlvclosed = V.dlvmclosed = async () => { if (LS.mode !== 'closed') { LS.mode = 'closed'; LS.sel.clear(); LS.allSel = false; } return parcelsView(); };
V.dlvparcels = V.dlvmparcels = async () => { if (LS.mode !== 'open') { LS.mode = 'open'; LS.sel.clear(); LS.allSel = false; } return parcelsView(); };
async function parcelsView() {
  const closedMode = LS.mode === 'closed';
  const role = R(), staff = isStaff(), edit = role === 'staff', mer = role === 'merchant', st = dl(), f = st.f;
  const sf = serverF(f);
  const res = await db.rpc('dlv_search', {f: sf, lim: st.size, off: st.page * st.size, sort: st.sort});
  const groups = st.group ? await db.rpc('dlv_group', {f: sf, by: st.group}) : null;
  const rows = res.rows || [], total = N(res.total), pages = Math.max(1, Math.ceil(total / st.size));
  LS.lastTotal = total;
  const counts = res.counts || {}, allCount = Object.values(counts).reduce((a, b) => a + N(b), 0);
  const saved = lsGet('dlv-saved-filters') || {};
  const ac = activeCount(f);
  const cols = [
    {h: '<input type="checkbox" data-dchg="selPage" aria-label="تحديد الصفحة">', f: p => `<input type="checkbox" data-dsel="${p.id}" ${LS.sel.has(p.id) ? 'checked' : ''}>`},
    {h: 'رقم الطرد', f: p => `<button class="btn sm" data-act="dlInfo" data-id="${p.id}">${p.number}</button>${p.service_type !== 'normal' ? ' ' + pill(SERV[p.service_type], 'brand') : ''}${p.exported_at ? ' ' + pill('مُصدّر', 'info') : ''}${p.inspection === 'forbidden' || (p.flags || []).length ? '<br>' + handling(p) : ''}`},
    ...(staff ? [{h: 'التاجر', f: p => esc(mName(p.merchant_id))}] : []),
    {h: 'المستلم', f: p => `${esc(p.receiver_name)}<br><small class="m" dir="ltr">${esc(p.receiver_phone)}</small>`},
    {h: 'المنطقة', f: p => esc(zName(p.zone_id))},
    {h: 'المنتج', f: p => p.items ? `<span class="itm" title="${esc(p.items)}">${esc(p.items)}</span>${N(p.qty) > 1 ? `<br><small class="m">العدد ${p.qty}</small>` : ''}` : '<small class="m">—</small>'},
    {h: 'التحصيل', f: p => `<b>${jd(p.cod_amount)}</b><br><small class="m">توصيل ${fmt(p.delivery_fee)}</small>`},
    {h: 'الحالة', f: p => spP(p) + (p.status === 'postponed' && p.postponed_to ? `<br><small class="m">لـ ${p.postponed_to}</small>` : '') + (p.return_statement_id ? `<br><small class="m">كشف رواجع #${p.return_statement_id}</small>` : '') + (staff && p.partner_id ? `<br><small class="m">🚚 مع ${esc(D().partners.find(x => x.id === p.partner_id)?.name || 'شركة شريكة')}${p.partner_ref ? ' #' + esc(p.partner_ref) : ''}</small>` : '')},
    ...(staff ? [{h: 'المندوب', f: p => p.driver_id ? esc(dName(p.driver_id)) : '<small class="m">—</small>'}] : []),
    {h: 'التاريخ', f: p => `<small>${fmtDT(p.created_at)}</small>`},
    {h: '', f: p => `<button class="btn sm" data-act="dlPrint" data-id="${p.id}" title="طباعة">🖨</button>${(edit || (mer && p.status === 'review')) ? ` <button class="btn sm" data-act="dlEdit" data-id="${p.id}">تعديل</button>` : ''}${edit && staff && p.partner_id && p.partner_ref ? ` <button class="btn sm" data-act="dlSync" data-id="${p.id}" title="ابعت آخر تعديل لشركة التوصيل">📤 للشركة</button>` : ''}`}];
  return head(closedMode ? (mer ? 'طرودي المكتملة' : 'الطلبات المكتملة') : mer ? 'طرودي' : 'الطرود',
      closedMode ? `${total} طلب مكتمل ومسكّر بالفلتر الحالي — ما بتظهر بالطرود النشطة ولا بعدّادات الملخص` : `${total} طرد بالفلتر الحالي`,
      `${edit ? '<button class="btn" data-act="dlScan">▦ قراءة بالباركود</button>' : ''}${edit || mer ? '<button class="btn" data-act="dlImport">⇪ استيراد</button>' : ''}${role !== 'viewer' ? '<button class="btn pri" data-act="dlNew">+ طرد جديد</button>' : ''}`) +
  `<div class="card dlf">
    <form class="row" id="dlq"><input id="dlqIn" class="inl srch" type="search" placeholder="رقم الطرد، الاسم، الموبايل، العنوان… (أكثر من رقم طرد مفصولين بمسافة)" value="${esc(f.q)}"><button class="btn sm" type="submit">بحث</button></form>
    <div class="row">
      <select class="inl" data-dchg="df">${Object.entries(DFS).map(([k, v]) => `<option value="${k}" ${k === f.df ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select class="inl" data-dchg="preset">${Object.entries(PRESETS).map(([k, v]) => `<option value="${k}" ${k === f.preset ? 'selected' : ''}>${v}</option>`).join('')}</select>
      ${f.preset === 'custom' ? `<input class="inl" type="date" data-dchg="from" value="${f.from}"><input class="inl" type="date" data-dchg="to" value="${f.to}">` : ''}
      <label class="dl-inl">تجميع حسب <select class="inl" data-dchg="group">${Object.entries(GROUPS).filter(([k]) => !(mer && ['merchant', 'driver'].includes(k))).map(([k, v]) => `<option value="${k}" ${k === st.group ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="dl-inl">ترتيب <select class="inl" data-dchg="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === st.sort ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <button class="btn sm ${st.adv ? 'pri' : ''}" data-act="dlAdv">⚙ فلترة متقدمة${ac ? ` (${ac})` : ''}</button>
      ${Object.keys(saved).length ? `<select class="inl" data-dchg="saved"><option value="">الفلاتر المحفوظة</option>${Object.keys(saved).map(n => `<option>${esc(n)}</option>`).join('')}</select>` : ''}
      <button class="btn sm ghost" data-act="dlClear">مسح الفلاتر</button>
    </div>
    <div class="chips"><button class="chip ${!f.status.length ? 'on' : ''}" data-act="dlSt" data-id="">الكل ${allCount}</button>${SK.map(k => `<button class="chip dl-c st-${k} ${f.status.includes(k) ? 'on' : ''}" data-act="dlSt" data-id="${k}">${sl(k)} <b>${N(counts[k])}</b></button>`).join('')}</div>
    ${st.adv ? `<div class="dladv">
      ${staff ? multiDD('التاجر', 'merchant', D().merchants.map(m => [m.id, m.name]), f.merchant) : ''}
      ${staff ? multiDD('المندوب', 'driver', [['none', '— بدون مندوب —'], ...D().drivers.map(d => [d.id, d.name])], f.driver) : ''}
      ${multiDD('المدينة', 'city', cityList().map(c => [c, c]), f.city)}
      ${multiDD('المنطقة', 'zone', D().zones.filter(z => !f.city.length || f.city.includes(z.city)).map(z => [z.id, z.city + ' - ' + z.area]), f.zone)}
      <label class="fld"><span>التحصيل من</span><input type="number" data-fs="cod_min" value="${esc(f.cod_min)}"></label>
      <label class="fld"><span>التحصيل إلى</span><input type="number" data-fs="cod_max" value="${esc(f.cod_max)}"></label>
      ${sel1('نوع الخدمة', 'service', SERV, f.service)}${sel1('مصدر الطرد', 'source', SRC, f.source)}
      ${sel1('المعاينة', 'inspection', INSP, f.inspection)}${sel1('التعامل مع الطرد', 'flag', {...FLAGS, return_hold: '⛔ مرفوض استلامه (معلّق)', rej_co: '✖ رفض — لسا مع الشركة', returning: '↩ جاري الإرجاع لإلنا (مستلمة غير مؤكدة عندهم)', in_wh: '📥 رجع للمستودع', to_wh: '↩ راجع لسا ما وصل المستودع'}, f.flag)}
      ${staff ? sel1('التعيين', 'assigned', {yes: 'معيّن لمندوب', no: 'بدون مندوب'}, f.assigned) : ''}
      ${sel1('تسوية المندوب', 'driver_settled', {yes: 'مسوّى', no: 'غير مسوّى'}, f.driver_settled)}
      ${sel1('الدفع للتاجر', 'merchant_paid', {yes: 'مدفوع', no: 'غير مدفوع'}, f.merchant_paid)}
      ${sel1('الرواجع', 'returned', {yes: 'رجعت للتاجر', no: 'لسا بالمستودع'}, f.returned)}
      ${staff ? sel1('التصدير لشركة', 'exported', {yes: 'انصدّر', no: 'ما انصدّر'}, f.exported) : ''}
      ${staff && D().partners.length ? sel1('شركة شريكة', 'partner', {none: 'بدون', ...Object.fromEntries(D().partners.map(p => [p.id, p.name]))}, f.partner) : ''}
      ${staff ? sel1('العالق', 'stuck', {1: 'الطرود العالقة بس'}, f.stuck) : ''}
      <div class="row dladv-act"><button class="btn pri" data-act="dlApply">تطبيق الفلتر</button><button class="btn" data-act="dlSaveF">💾 حفظ الفلتر</button>${Object.keys(saved).length ? '<button class="btn ghost" data-act="dlDelF">حذف فلتر محفوظ</button>' : ''}</div>
    </div>` : ''}
  </div>
  <div class="dl-sums"><span>التحصيل <b>${jd(res.sums?.cod)}</b></span><span>أجور التوصيل <b>${jd(res.sums?.fee)}</b></span>${staff ? `<span>عمولات المناديب <b>${jd(res.sums?.comm)}</b></span>` : ''}<span>${mer ? 'صافيك' : 'صافي التجار'} <b>${jd(res.sums?.due)}</b></span></div>
  <div class="dl-bulk" id="dlBulk" ${LS.sel.size || LS.allSel ? '' : 'hidden'}>
    <b id="dlSelN">${LS.allSel ? `كل النتائج (${total})` : LS.sel.size + ' محدد'}</b>
    ${!LS.allSel && total > rows.length ? `<button class="btn sm" data-act="dlSelAll">حدد كل النتائج (${total})</button>` : ''}
    ${edit ? `<select class="inl" data-dchg="bulkSt"><option value="">تغيير الحالة…</option>${closedMode ? '' : SK.map(k => `<option value="${k}">${sl(k)}</option>`).join('')}
        <optgroup label="الإغلاق">${closedMode ? '<option value="reopen">↺ إرجاع للطرود النشطة</option>' : '<option value="returned">↩ تم تسليم المرتجع للتاجر</option><option value="close">✔ مكتمل (إغلاق الطلب)</option>'}</optgroup></select>
      <select class="inl" data-dchg="bulkDrv"><option value="">تعيين مندوب…</option><option value="none">إلغاء التعيين</option>${D().drivers.filter(d => d.active).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select>` : ''}
    <button class="btn sm" data-act="dlPrintSel">🖨 طباعة البوالص</button>
    <button class="btn sm" data-act="dlExport">⇩ تصدير Excel</button>
    ${edit && D().partners.some(p => p.active && p.kind !== 'manual') ? '<button class="btn sm" data-act="dlPartnerSend">↗ إرسال لشركة (API)</button>' : ''}
    ${edit && D().partners.some(p => p.active && p.kind === 'manual') ? '<button class="btn sm" data-act="dlAssignPartner">↗ تحويل لشركة توصيل (يدوي)</button>' : ''}
    ${edit ? '<button class="btn sm" data-act="dlHold">⛔ مرفوض استلامه</button>' : ''}
    <button class="btn sm ghost" data-act="dlSelNone">إلغاء التحديد</button>
  </div>` +
  (groups ? groupTable(groups, st.group, staff, mer) : table(cols, rows, 'ما في طرود بهالفلتر') +
  `<div class="row dl-pager"><button class="btn sm" data-act="dlPage" data-id="${st.page - 1}" ${st.page ? '' : 'disabled'}>‹ السابق</button><span>صفحة ${st.page + 1} من ${pages}</span>
    <button class="btn sm" data-act="dlPage" data-id="${st.page + 1}" ${st.page < pages - 1 ? '' : 'disabled'}>التالي ›</button>
    <select class="inl" data-dchg="size">${[25, 50, 100, 200, 500].map(n => `<option ${n === st.size ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`);
};
function groupLabel(by, k) {
  if (k == null || k === '') return '<small class="m">بدون</small>';
  if (by === 'status') return sp(k);
  if (by === 'merchant') return esc(mName(k));
  if (by === 'driver') return k === 'none' ? 'بدون مندوب' : esc(dName(k));
  if (by === 'zone') return esc(zName(k));
  if (/_day$/.test(by)) return `${esc(k)} <small class="m">${esc(dayName(k))}</small>`;
  return esc(k);
}
function groupTable(groups, by, staff, mer) {
  const tot = k => groups.reduce((s, g) => s + N(g[k]), 0);
  const rows = groups.concat([{k: '__tot', n: tot('n'), delivered: tot('delivered'), rejected: tot('rejected'), open: tot('open'), cod: tot('cod'), fee: tot('fee'), comm: tot('comm'), due: tot('due')}]);
  return table([{h: GROUPS[by], f: g => g.k === '__tot' ? '<b>المجموع</b>' : `<button class="btn sm ghost dl-gk" data-act="dlDrill" data-id="${esc(g.k ?? '')}">${groupLabel(by, g.k)}</button>`},
    {h: 'عدد', f: g => `<b>${g.n}</b>`}, {h: 'سلّم', f: g => g.delivered}, {h: 'رفض', f: g => g.rejected}, {h: 'مفتوح', f: g => g.open},
    {h: 'نسبة التسليم', f: g => g.delivered + g.rejected ? Math.round(g.delivered / (g.delivered + g.rejected) * 100) + '%' : '—'},
    {h: 'التحصيل', f: g => jd(g.cod)}, {h: 'التوصيل', f: g => jd(g.fee)}, ...(staff ? [{h: 'العمولات', f: g => jd(g.comm)}] : []),
    {h: mer ? 'صافيك' : 'صافي التجار', f: g => `<b>${jd(g.due)}</b>`}], rows, 'ما في بيانات', g => g.k === '__tot' ? 'dl-tot' : '') +
    '<p class="note">اضغط على أي سطر لتشوف طروده.</p>';
}

/* ---------- أحداث القائمة ---------- */
const rer = () => K.render();
document.addEventListener('submit', e => { if (e.target.id === 'dlq') { e.preventDefault(); dl().f.q = $('#dlqIn').value; dl().page = 0; rer(); } });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.classList.contains('dlms-q')) { const v = t.value.trim(); t.parentElement.querySelectorAll('label').forEach(l => l.hidden = !l.textContent.includes(v)); }
  if (t.id === 'dlZq') { const s = $('#dlZsel'); const cur = s.value; s.innerHTML = '<option value="">اختر المنطقة…</option>' + zoneOptions(cur, t.value); const first = s.querySelector('option[value]:not([value=""])'); if (first && t.value.trim()) s.value = first.value; s.dispatchEvent(new Event('change', {bubbles: true})); }
});
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset.dchg;
  if (t.dataset.dsel) { const id = N(t.dataset.dsel); t.checked ? LS.sel.add(id) : LS.sel.delete(id); LS.allSel = false; updBulk(); return; }
  if (!k) return;
  const st = dl(), f = st.f;
  try {
    if (k === 'dashM') { dashF.merchant = t.value; return rer(); }
    if (k === 'dashP') { dashF.preset = t.value; return rer(); }
    if (k === 'selPage') { $$('[data-dsel]').forEach(c => { c.checked = t.checked; const id = N(c.dataset.dsel); t.checked ? LS.sel.add(id) : LS.sel.delete(id); }); LS.allSel = false; return updBulk(); }
    if (k === 'df') { f.df = t.value; st.page = 0; return rer(); }
    if (k === 'preset') { f.preset = t.value; st.page = 0; return rer(); }
    if (k === 'from' || k === 'to') { f[k] = t.value; st.page = 0; return rer(); }
    if (k === 'group') { st.group = t.value; return rer(); }
    if (k === 'sort') { st.sort = t.value; st.page = 0; return rer(); }
    if (k === 'size') { st.size = N(t.value); st.page = 0; return rer(); }
    if (k === 'saved') { const v = (lsGet('dlv-saved-filters') || {})[t.value]; if (v) { st.f = {...emptyF(), ...v}; st.page = 0; rer(); } return; }
    if (k === 'bulkSt') { const v = t.value; t.value = ''; if (v) await changeStatus(await selIds(), v); return; }
    if (k === 'bulkDrv') { const v = t.value; t.value = ''; if (!v) return; const ids = await selIds(); const n = await db.rpc('dlv_bulk', {ids, patch: {driver_id: v === 'none' ? '' : v, note: v === 'none' ? 'إلغاء تعيين المندوب' : 'تعيين المندوب ' + dName(v)}}); toast(`انعيّن ${n} طرد` + (ids.length > n ? ` — ${ids.length - n} مع شركة توصيل ما بينعيّنوا لمندوب` : ''), ids.length > n); return rer(); }
    if (k === 'zprice') { await db.upd('dlv_zones', {id: N(t.dataset.id)}, {default_price: N(t.value)}); const z = zObj(t.dataset.id); if (z) z.default_price = N(t.value); toast('انحفظ السعر'); return; }
    if (k === 'zact') { await db.upd('dlv_zones', {id: N(t.dataset.id)}, {active: t.checked}); const z = zObj(t.dataset.id); if (z) z.active = t.checked; return; }
    if (k === 'stParty') { SF.party = t.value; SF.picked = null; return rer(); }
    if (k === 'stInc') { SF.inc = t.checked; SF.picked = null; return rer(); }
    if (k === 'hParty' || k === 'hFrom' || k === 'hTo') { SF[k] = t.value; return rer(); }
    if (k === 'stPick') { const id = N(t.value); t.checked ? SF.picked.add(id) : SF.picked.delete(id); return rer(); }
    if (k === 'stAll') { (SF.list || []).forEach(p => t.checked ? SF.picked.add(p.id) : SF.picked.delete(p.id)); return rer(); }
  } catch (x) { toast(K.arabicErr(x), true); }
});
function updBulk() {
  const b = $('#dlBulk'); if (!b) return; b.hidden = !(LS.sel.size || LS.allSel);
  const n = $('#dlSelN'); if (n) n.textContent = LS.allSel ? `كل النتائج (${LS.lastTotal})` : LS.sel.size + ' محدد';
}
async function selIds() {
  if (!LS.allSel) { if (!LS.sel.size) throw new Error('حدد طرد واحد على الأقل'); return [...LS.sel]; }
  const ids = [], sf = serverF(dl().f);
  for (let off = 0; off < 20000; off += 1000) { const r = await db.rpc('dlv_search', {f: sf, lim: 1000, off, sort: 'number_asc'}); ids.push(...r.rows.map(p => p.id)); if (r.rows.length < 1000) break; }
  return ids;
}

/* ---------- تغيير الحالة (مع سبب) ---------- */
const CLOSE_ACT = {close: [{closed: '1'}, 'مكتمل (تم إغلاق الطلب)', 'انسكّر'], returned: [{returned: '1'}, 'تم تسليم المرتجع للتاجر', 'انسجّل تسليم مرتجع'],
  reopen: [{closed: '0'}, 'إعادة فتح الطلب', 'رجع للطرود النشطة']};
async function changeStatus(ids, status) {
  if (!ids.length) return;
  if (CLOSE_ACT[status]) {
    const [patch, note, msg] = CLOSE_ACT[status];
    const n = await db.rpc('dlv_bulk', {ids, patch: {...patch, note}});
    const skip = ids.length - n;
    toast(`${msg} ${n} طرد` + (skip ? ` — ${skip} ما انطبق عليهم (${status === 'returned' ? 'بس الراجع والملغي' : 'بس المسلّم والراجع والملغي بيتسكّر'})` : ''), !!skip);
    LS.sel.clear(); LS.allSel = false; return rer();
  }
  const run = async (patch) => {
    const n = await db.rpc('dlv_bulk', {ids, patch: {status, ...patch}}), skip = ids.length - n;
    LS.sel.clear(); LS.allSel = false;
    if (!skip) { toast(`انحدّث ${n} طرد إلى «${sl(status)}»`); return rer(); }
    // الباقي طرود مع شركة توصيل: حالتها بتتحدث منهم. التغيير بالقوة للمدير بس وبموافقة صريحة
    const locked = (await parcelsByIds(ids)).filter(p => p.partner_id && p.status !== status);
    toast(`انحدّث ${n} طرد — ${skip} طرد مع شركة توصيل ما تغيّروا`, true); rer();
    if (!locked.length || !isAdmin()) return;
    openForm(`⚠ تغيير حالة ${locked.length} طرد مع شركة توصيل`, [
      {k: 'i', l: '', t: 'info', html: `<p class="note">هدول الطرود مع شركة التوصيل، وحالتهم بتتحدث منهم تلقائياً: <b>${locked.slice(0, 20).map(p => p.number).join('، ')}${locked.length > 20 ? '…' : ''}</b><br>
        إذا غيّرتها لـ «${esc(sl(status))}» بإيدك، ممكن تتعارض مع حالتها عند الشركة وتنحسب غلط بالكشوفات. التغيير بينسجّل باسمك مع السبب.</p>`},
      {k: 'reason', l: 'سبب التغيير اليدوي *', wide: 1, req: 1},
      {k: 'ok', l: 'للتأكيد اكتب كلمة: أوافق', wide: 1, req: 1}], null, async v => {
        if (String(v.ok).trim() !== 'أوافق') return 'لازم تكتب «أوافق» بالزبط';
        const m = await db.rpc('dlv_force_status', {ids: locked.map(p => p.id), p_status: status, reason: v.reason});
        toast(`انغيّرت ${m} طرد بالقوة إلى «${sl(status)}»`, true); rer();
      }, 'غيّرها رغم هيك');
  };
  if (REASONS[status]) {
    return openForm(sl(status) + ` (${ids.length} طرد)`, [{k: 'reason', l: 'السبب', t: 'select', opts: REASONS[status], wide: 1}, {k: 'note', l: 'ملاحظة إضافية', wide: 1},
      ...(status === 'postponed' ? [{k: 'date', l: 'مؤجل لتاريخ', t: 'date', def: addDays(today(), 1)}] : [])], null,
      async v => run({note: [v.reason, v.note].filter(Boolean).join(' — '), ...(status === 'postponed' ? {postponed_to: v.date || ''} : {})}), 'تأكيد');
  }
  return run({note: sl(status)});
}

/* ================= إضافة / تعديل طرد ================= */
function parcelForm(p) {
  const role = R(), staff = role === 'staff', isNew = !p;
  p = p || {service_type: 'normal', qty: 1};
  const mid = staff ? (p.merchant_id || '') : ST.dlvAcc?.merchant_id;
  $('#mtitle').textContent = isNew ? 'إضافة طرد جديد' : 'تعديل الطرد ' + p.number;
  $('#mform').innerHTML = `
   ${isNew ? `<details class="dl-paste"><summary>⚡ لصق سريع من رسالة واتساب</summary><textarea id="dlPaste" rows="3" placeholder="الصق رسالة الطلب: الاسم، الرقم، المنطقة، المبلغ…"></textarea><div class="row"><button class="btn sm pri" type="button" data-act="dlParseAI">🤖 عبّي بالذكاء الاصطناعي</button><button class="btn sm" type="button" data-act="dlParse">⚡ عبّي بسرعة</button></div></details>` : ''}
   <div class="fgrid">
    ${staff ? `<label class="fld" for="pf_m"><span>التاجر *</span><select id="pf_m" required><option value="">اختر التاجر…</option>${D().merchants.filter(m => m.active || m.id === p.merchant_id).map(m => `<option value="${m.id}" ${String(m.id) === String(mid) ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : `<div class="fld"><span>المرسل</span><b>${esc(mName(mid))}</b></div>`}
    <label class="fld" for="pf_ref"><span>رقم الطلب عند التاجر</span><input id="pf_ref" value="${esc(p.ref_no)}"></label>
    <label class="fld" for="pf_name"><span>اسم المستلم *</span><input id="pf_name" required value="${esc(p.receiver_name)}"></label>
    <label class="fld" for="pf_ph"><span>رقم الموبايل *</span><input id="pf_ph" required dir="ltr" inputmode="tel" value="${esc(p.receiver_phone)}"></label>
    <label class="fld" for="pf_ph2"><span>موبايل ثاني</span><input id="pf_ph2" dir="ltr" inputmode="tel" value="${esc(p.receiver_phone2)}"></label>
    <div class="fld" id="dlPhWarn" hidden></div>
    <label class="fld wide" for="dlZsel"><span>المنطقة * (مناطق عمان، وباقي المحافظات بالاسم)</span>
      <div class="dl-zpick"><input id="dlZq" class="inl" placeholder="🔎 ابحث عن المنطقة أو المدينة…"><select id="dlZsel" required size="1"><option value="">اختر المنطقة…</option>${zoneOptions(p.zone_id)}</select></div></label>
    <label class="fld wide" for="pf_addr"><span id="pf_addrL">عنوان المستلم بالتفصيل</span><input id="pf_addr" value="${esc(p.address)}" placeholder="المنطقة، الشارع، أقرب معلم…"></label>
    <label class="fld wide" for="pf_loc"><span>رابط الموقع (اختياري)</span><input id="pf_loc" dir="ltr" value="${esc(p.location_url)}"></label>
    <label class="fld" for="pf_cod"><span>التحصيل شامل التوصيل *</span><input id="pf_cod" type="number" step="any" min="0" inputmode="decimal" required value="${esc(p.cod_amount ?? '')}"></label>
    ${staff ? `<label class="fld" for="pf_fee"><span>أجرة التوصيل (فاضي = تلقائي)</span><input id="pf_fee" type="number" step="any" min="0" value="${isNew ? '' : esc(p.delivery_fee ?? '')}"></label>` : ''}
    <label class="fld" for="pf_srv"><span>نوع الخدمة</span><select id="pf_srv">${Object.entries(SERV).map(([k, v]) => `<option value="${k}" ${k === p.service_type ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="fld" for="pf_items"><span>المحتوى</span><input id="pf_items" value="${esc(p.items)}" placeholder="ملابس، عطر…"></label>
    <label class="fld" for="pf_qty"><span>العدد</span><input id="pf_qty" type="number" min="1" value="${esc(p.qty || 1)}"></label>
    <label class="fld" for="pf_insp"><span>المعاينة عند الاستلام</span><select id="pf_insp">${Object.entries(INSP).map(([k, v]) => `<option value="${k}" ${k === (p.inspection || byId(D().merchants, mid)?.default_inspection || 'view') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <div class="fld wide"><span>ملاحظات التعامل مع الطرد</span><div class="checks">${Object.entries(FLAGS).map(([k, v]) => `<label class="ck"><input type="checkbox" name="pf_flag" value="${k}" ${(p.flags || []).includes(k) ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
    ${staff ? `<label class="fld" for="pf_drv"><span>المندوب</span><select id="pf_drv"><option value="">— بدون —</option>${D().drivers.filter(d => d.active || d.id === p.driver_id).map(d => `<option value="${d.id}" ${d.id === p.driver_id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>` : ''}
    <label class="fld wide" for="pf_note"><span>ملاحظات (بتنطبع على البوليصة)</span><textarea id="pf_note" rows="2" placeholder="مثلاً: اتصل قبل بساعة، التسليم بعد الساعة 4…">${esc(p.notes || '')}</textarea></label>
   </div>
   <p class="note" id="dlFee"></p>
   <p class="lerr" id="ferr"></p>
   <div class="fact"><button class="btn pri" type="submit" id="fsave">${isNew ? 'إنشاء الطرد' : 'حفظ التعديل'}</button>
    ${isNew ? '<label class="ck"><input type="checkbox" id="pf_print"><span>اطبع البوليصة بعد الحفظ</span></label><label class="ck"><input type="checkbox" id="pf_again"><span>حفظ وإضافة طرد ثاني</span></label>' : ''}
    <button class="btn" type="button" data-act="closeM">إلغاء</button></div>`;
  const feePrev = () => {
    if (!$('#pf_cod') || !$('#dlZsel')) return;
    const m = staff ? $('#pf_m').value : mid, z = $('#dlZsel').value, cod = N($('#pf_cod').value);
    const manual = staff && $('#pf_fee').value !== '' ? N($('#pf_fee').value) : null;
    const fee = manual ?? (z ? calcFee(m, z) : null);
    const gz = needsAddr(zObj(z)); $('#pf_addr').required = gz; $('#pf_addrL').textContent = gz ? `عنوان المستلم بالتفصيل * (داخل ${zObj(z).city})` : 'عنوان المستلم بالتفصيل';
    $('#dlFee').innerHTML = fee == null ? 'اختار المنطقة لتشوف أجرة التوصيل' : `أجرة التوصيل <b>${jd(fee)}</b> · صافي التاجر عند التسليم <b>${jd(cod - fee)}</b>`;
  };
  $('#mform').oninput = feePrev; $('#mform').onchange = e => { if (isNew && e?.target?.id === 'pf_m') { const m = byId(D().merchants, e.target.value); if (m?.default_inspection) $('#pf_insp').value = m.default_inspection; } feePrev(); }; feePrev();
  $('#pf_ph').addEventListener('blur', phoneCheck);
  $('#mform').onsubmit = async e => {
    e.preventDefault(); const btn = $('#fsave'), err = m => { $('#ferr').textContent = m; btn.disabled = false; }; btn.disabled = true;
    const ph = cleanPhone($('#pf_ph').value), ph2 = cleanPhone($('#pf_ph2').value);
    if (!PHONE_RE.test(ph)) return err('رقم الموبايل لازم يكون أردني مثل 0791234567');
    if (!$('#dlZsel').value) return err('اختار المنطقة');
    if (needsAddr(zObj($('#dlZsel').value)) && !$('#pf_addr').value.trim()) return err('اكتب عنوان المستلم بالتفصيل (المنطقة والشارع) لأنه خارج عمان');
    const row = {ref_no: $('#pf_ref').value.trim() || null, receiver_name: $('#pf_name').value.trim(), receiver_phone: ph.replace(/^\+?962/, '0'), receiver_phone2: ph2 || null,
      zone_id: N($('#dlZsel').value), address: $('#pf_addr').value.trim() || null, location_url: $('#pf_loc').value.trim() || null, cod_amount: N($('#pf_cod').value),
      service_type: $('#pf_srv').value, items: $('#pf_items').value.trim() || null, qty: Math.max(1, N($('#pf_qty').value)), notes: $('#pf_note').value.trim() || null,
      inspection: $('#pf_insp').value, flags: $$('input[name=pf_flag]:checked').map(x => x.value)};
    if (staff) { row.merchant_id = N($('#pf_m').value); if (!row.merchant_id) return err('اختار التاجر'); row.driver_id = $('#pf_drv').value ? N($('#pf_drv').value) : null;
      const fv = $('#pf_fee').value; row.delivery_fee = fv === '' ? (isNew ? null : calcFee(row.merchant_id, row.zone_id)) : N(fv); }
    else row.merchant_id = mid;
    try {
      if (isNew) {
        row.source = staff ? 'admin' : 'merchant';
        const [r] = await db.ins('dlv_parcels', row);
        toast('انضاف الطرد رقم ' + r.number);
        const again = $('#pf_again').checked, pr = $('#pf_print').checked;
        closeM(true);
        if (pr) await printParcels([r.id]);
        if (again) return parcelForm(null);
      } else {
        await db.upd('dlv_parcels', {id: p.id}, row); toast('انحفظ التعديل'); closeM(true);
        // الطرد مبعوت لشركة توصيل: منبعتلهم التعديل كمان (إذا لسا ما استلموه)
        const keys = ['receiver_name', 'receiver_phone', 'receiver_phone2', 'zone_id', 'address', 'cod_amount', 'service_type', 'items', 'qty', 'notes', 'inspection'];
        const changed = keys.some(k => String(row[k] ?? '') !== String(p[k] ?? '')) || JSON.stringify(row.flags || []) !== JSON.stringify(p.flags || []);
        if (staff && p.partner_id && p.partner_ref && changed) {
          toast('بيبعت التعديل لشركة التوصيل…');
          try {
            const r = await db.fn('partner-push', {partner_id: p.partner_id, parcel_ids: [p.id], action: 'sync', zone_changed: N(row.zone_id) !== N(p.zone_id)});
            if (r?.error) throw new Error(r.error);
            toast(r.mode === 'recreated' ? `انبعت للشركة طرد جديد برقم ${r.ref} بدل ${r.old}. اطبع البوليصة من جديد 🖨️` : 'التعديل وصل لشركة التوصيل ✅');
          } catch (x) { toast('⚠️ التعديل ما وصل لشركة التوصيل: ' + K.arabicErr(x), true); }
        }
      }
      rer();
    } catch (x) { err(K.arabicErr(x)); }
  };
  $('#modal').hidden = false; setTimeout(() => $(isNew ? (staff && !mid ? '#pf_m' : '#pf_name') : '#pf_name')?.focus(), 30);
}
function calcFee(mid, zid) {
  const mp = ST.dlv.prices?.[mid]?.[zid]; if (mp != null) return N(mp);
  const m = byId(D().merchants, mid); if (m && m.default_fee != null) return N(m.default_fee);
  const z = zObj(zid); return N(z?.default_price ?? D().set.default_fee ?? 0);
}
async function loadPrices() {
  const rows = await db.q('dlv_merchant_prices').catch(() => []);
  ST.dlv.prices = {}; rows.forEach(r => { (ST.dlv.prices[r.merchant_id] = ST.dlv.prices[r.merchant_id] || {})[r.zone_id] = r.price; });
}
async function phoneCheck() {
  const box = $('#dlPhWarn'); if (!box) return; const ph = cleanPhone($('#pf_ph').value);
  if (!PHONE_RE.test(ph)) { box.hidden = true; return; }
  try {
    const s = await db.rpc('dlv_phone_stats', {ph}); if (!N(s.n)) { box.hidden = true; return; }
    const closed = N(s.delivered) + N(s.rejected), bad = closed && N(s.rejected) / closed >= .4;
    box.hidden = false; box.className = 'fld dl-ph ' + (bad ? 'bad' : '');
    box.innerHTML = `<span>سجل هالزبون</span><b>${N(s.n)} طرد · استلم ${N(s.delivered)} · رفض ${N(s.rejected)}${bad ? ' ⚠ بيرفض كثير' : ''}</b>`;
    if (!$('#pf_name').value && s.name) $('#pf_name').value = s.name;
  } catch (e) { box.hidden = true; }
}
// قراءة رسالة طلب واتساب سطر بسطر: الاسم، الأرقام، المبلغ، العنوان والمنطقة، المحتوى والعدد
/* تمييز اسم الشخص عن اسم المنتج */
const nzN = v => String(v || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
const FIRST_NAMES = new Set(('محمد احمد محمود مصطفى علي عمر عمرو عثمان خالد خليل ابراهيم اسماعيل يوسف يونس يحيى زكريا موسى عيسى سليمان داود ادم نوح ' +
  'حسن حسين حسام حمزه حمدي حمدان حامد حازم حاتم حارث حكم حلمي سامي سامر سمير سليم سالم سعيد سعد سعود سيف سفيان شادي شريف صالح صابر صبري صلاح صهيب ' +
  'طارق طلال عادل عاطف عامر عبد عبدالله عبدالرحمن عبدالكريم عبدالرحيم عدنان عزام عزمي عصام علاء عماد عمار عوني غازي غسان فادي فارس فراس فرح فيصل فؤاد ' +
  'قاسم كريم كمال ليث لؤي ماجد مالك مازن ماهر مجدي محسن مراد مروان معاذ معتز مهند منذر منصور موفق ناصر نبيل نزار نصر نضال نعيم نور هاني هشام همام ' +
  'وائل وليد وسيم ياسر ياسين يزن يزيد رامي رائد راشد ربيع رضا رعد رياض زيد زياد زهير باسل باسم بشار بلال بكر تامر توفيق ثائر جمال جهاد جميل جواد ' +
  'اسامه انس اياد ايمن ايهاب امجد اكرم انور اشرف ابو ام بنت بن ' +
  'فاطمه عائشه مريم خديجه زينب سارة ساره نور هدى هبه رنا رانيا رهف رغد روان ريم ريما رزان رشا رولا سلمى سلوى سماح سميره سناء سها سوسن شيماء شهد ' +
  'صفاء صابرين عبير علا عليا غاده فرح فداء لانا لينا ليلى لمى ليان مها منى مي ميس ميساء ميرا نادين ناديه نجلاء نسرين نهى نوال هاله هيا هيفاء وفاء ولاء ' +
  'ياسمين اسماء امل اماني ايمان الاء اسيل اريج بشرى بيان تسنيم تهاني جنى حلا حنان حنين دانا دعاء ديما دينا رحاب رهام روند سجى سديل شذى عبله فطامه ' +
  'لبنى مرام منار هناء هند وعد يارا').split(/\s+/).map(nzN));
const PRODUCT_RX = /ماكين|مكينه|جهاز|شاحن|سماع|ساعه|عطر|كريم|سيروم|شامبو|بلسم|زيت|فرشا|مفرم|خلاط|قلايه|طنجر|مقلا|كاس|كوب|ترمس|حقيب|شنط|جزم|حذا|بوط|قميص|بنطلون|فستان|عبايه|جاكيت|بلوز|طقم|ساعات|نظار|سلسال|خاتم|اسوار|كفر|جراب|باور|بانك|كيبل|وصله|لمبه|ضو|مروح|دفاي|سخان|مكنس|ميزان|العاب|لعبه|دميه|كتاب|دفتر|موفر|مشد|حزام|جوارب|شراب|مخده|فرشه|بطانيه|سجاد|ستار|مصباح|كاميرا|سبيكر|تلفون|موبايل|ايفون|سامسونج|لابتوب|تابلت|قطعه|قطع|حبه|حبات|علبه|عبوه|كرتونه|عدد|خياط|منتج|طلبيه|اوردر/;
function nameScore(line) {
  const t = nzN(line).replace(/[^\p{L}\s]/gu, ' ').trim(), w = t.split(/\s+/).filter(Boolean);
  if (/\d/.test(line) || !w.length) return -9;
  let s = w.length >= 2 && w.length <= 4 ? 2 : w.length === 1 ? 0 : -3;
  if (FIRST_NAMES.has(w[0]) || /^عبد/.test(w[0])) s += 4;
  if (w.slice(1).some(x => FIRST_NAMES.has(x) || /الله$|^عبد|^ال/.test(x))) s += 1;
  if (PRODUCT_RX.test(t)) s -= 6;
  if (/توصيل|شامل|دينار|دنانير|مجاني/.test(t)) s -= 6;
  return s;
}
function parseOrder(txt, zones) {
  const ar = String(txt || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  const o = {}, rest = [];
  const nz = v => String(v).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const zs = zones.filter(z => z.active !== false).map(z => ({z, k: nz(z.area)})).sort((a, b) => b.k.length - a.k.length);
  const findZone = line => {
    const t = nz(line);
    const hits = zs.filter(x => x.z.area !== x.z.city && t.includes(x.k)).map(x => ({z: x.z, i: t.indexOf(x.k), l: x.k.length})).sort((a, b) => a.i - b.i || b.l - a.l);
    return hits[0]?.z || zs.find(x => t.includes(nz(x.z.city)))?.z;
  };
  const urlM = ar.match(/https?:\/\/\S+/); if (urlM) o.location_url = urlM[0];
  const phones = [];
  for (let line of ar.split(/\n+/).map(x => x.trim()).filter(Boolean)) {
    line = line.replace(/https?:\/\/\S+/, '').trim(); if (!line) continue;
    const ph = line.replace(/[\s\-().]/g, '').match(/(?:\+?962|00962|0)?7[789]\d{7}/g);
    if (ph) { ph.forEach(x => phones.push(x.replace(/^(\+|00)?962/, '0').replace(/^7/, '07'))); line = line.replace(/[+\d][\d\s\-().]{8,}\d/g, '').replace(/(رقم|الرقم|موبايل|الموبايل|هاتف|تلفون|جوال)\s*[:\-]?/g, '').trim(); if (!line) continue; }
    if (!/[\p{L}\d]/u.test(line)) continue;
    const lab = line.match(/^(الاسم|اسم الزبون|اسم المستلم|اسم|الإسم)\s*[:\-]?\s*(.+)$/);
    if (lab) { o.receiver_name = lab[2].trim(); continue; }
    const amt = line.match(/(\d+(?:\.\d+)?)\s*(?:دينار|دنانير|ليرة|jd|jod|د\.?\s?أ|د\.?\s?ا)/i) || line.match(/(?:المبلغ|السعر|التحصيل|الحساب|المجموع|الاجمالي|الإجمالي|مبلغ|سعر)\s*[:\-=]?\s*(\d+(?:\.\d+)?)/);
    if (amt && o.cod_amount == null) {
      o.cod_amount = Number(amt[1]);
      // «عطر 35 دينار»: الباقي من السطر غالباً المنتج
      const left = line.replace(amt[0], '').replace(/(شامل|مع|بدون|غير شامل)?\s*(ال)?توصيل|المبلغ|السعر|فقط|بس|[:\-=]/g, '').trim();
      if (/\p{L}{2,}/u.test(left)) rest.push(left);
      continue;
    }
    const adr = line.match(/^(?:عنواني|العنوان|عنوان|عنوانه|عنوانها|الموقع|ساكن|ساكنه|ساكنة)\s*(?:هو|في|ب|:|-)?\s*(.+)$/);
    if (adr) { o.address = adr[1].replace(/^[:\-\s]+/, '').trim(); o.zone = findZone(o.address) || o.zone; continue; }
    const z = findZone(line);
    if (z && !o.address && line.split(/\s+/).length <= 8 && !/عدد|حبه|حبة|قطعه|قطعة/.test(line)) { o.address = line; o.zone = z; continue; }
    if (/^(ممنوع|بدون|قابل|يسمح|مسموح)\s/.test(nz(line)) && line.split(/\s+/).length <= 5) continue;
    if (/^(اتصل|اتصال|كلم|التسليم|تسليم|الرجاء|يرجى|ملاحظه|ملاحظة|ملاحظات|قبل الساعه|بعد الساعه|الصبح|المسا)/.test(nz(line))) { o.notes = [o.notes, line.replace(/^(ملاحظه|ملاحظة|ملاحظات)\s*[:\-]?\s*/, '')].filter(Boolean).join(' - '); continue; }
    rest.push(line);
  }
  // الاسم: السطر اللي «شكله اسم شخص» أكثر، مش أول سطر (أحياناً المنتج بيجي أول)
  if (!o.receiver_name && rest.length) {
    const sc = rest.map((l, i) => ({i, s: nameScore(l)})).sort((a, b) => b.s - a.s || a.i - b.i);
    if (sc[0].s > 0) o.receiver_name = rest.splice(sc[0].i, 1)[0];
  }
  if (rest.length) {
    o.items = rest.join(' + ').replace(/\s+/g, ' ').trim();
    const q = rest.join(' ').match(/(?:عدد|العدد|كمية|الكمية)\s*[:\-]?\s*(\d+)|(\d+)\s*(?:حبات|حبه|حبة|قطع|قطعه|قطعة|علب|علبه|علبة)|[×x]\s*(\d+)/i);
    if (q) o.qty = Number(q[1] || q[2] || q[3]);
  }
  if (phones[0]) o.receiver_phone = phones[0]; if (phones[1]) o.receiver_phone2 = phones[1];
  const all = nz(ar);
  o.inspection = /ممنوع (ال)?(معاينه|فتح)|بدون (معاينه|فتح)|ما ?بيفتح/.test(all) ? 'forbidden' : /(قابل|يسمح|مسموح) (لل|بال|ب|ال)?(فتح|تجربه)|بيفتح ويجرب/.test(all) ? 'open' : null;
  o.flags = [/قابل للكسر|زجاج|ينكسر/.test(all) && 'fragile', /قابل للتلف|سريع التلف|يتلف/.test(all) && 'perishable', /سوائل|سائل/.test(all) && 'liquid'].filter(Boolean);
  if (o.items) o.items = o.items.split(' + ').filter(l => !/^(ممنوع|بدون|قابل|يسمح|مسموح)\s/.test(nz(l).trim())).join(' + ') || null;
  return o;
}
function quickParse(txt) {
  if (!String(txt || '').trim()) return;
  fillParsed(parseOrder(txt, D().zones), '');
}
function fillParsed(o, tag) {
  const set = (id, v) => { const el = $(id); if (el && v != null && v !== '') el.value = v; };
  set('#pf_name', o.receiver_name); set('#pf_ph', o.receiver_phone); set('#pf_ph2', o.receiver_phone2); set('#pf_cod', o.cod_amount);
  set('#pf_addr', o.address); set('#pf_items', o.items); set('#pf_qty', o.qty); set('#pf_loc', o.location_url);
  set('#pf_note', o.notes);
  if (o.inspection) $('#pf_insp').value = o.inspection; if (o.flags?.length) $$('input[name=pf_flag]').forEach(c => { if (o.flags.includes(c.value)) c.checked = true; });
  if (o.zone) { $('#dlZq').value = ''; $('#dlZsel').innerHTML = '<option value="">اختر المنطقة…</option>' + zoneOptions(o.zone.id); $('#dlZsel').value = o.zone.id; }
  $('#mform').dispatchEvent(new Event('input')); phoneCheck();
  const miss = [!o.receiver_name && 'الاسم', !o.receiver_phone && 'الرقم', o.cod_amount == null && 'المبلغ', !o.zone && 'المنطقة'].filter(Boolean);
  toast(tag + (miss.length ? 'تعبّت الحقول. ما لقيت: ' + miss.join('، ') + ' — كمّلها بإيدك' : 'تعبّت كل الحقول، راجعها قبل الحفظ'), !!miss.length);
}
K.dlvParseOrder = parseOrder;

/* ================= تفاصيل الطرد ================= */
async function parcelInfo(id) {
  const [[p], ev] = await Promise.all([db.q('dlv_parcels', {eq: {id}}), db.q('dlv_events', {eq: {parcel_id: id}, order: ['id', false]})]);
  if (!p) return toast('الطرد مش موجود', true);
  const role = R(), edit = role === 'staff', staff = isStaff();
  const kv = (l, v) => `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
  openInfo('طرد رقم ' + p.number, `<div class="row">${spP(p)} ${p.service_type !== 'normal' ? pill(SERV[p.service_type], 'brand') : ''} <small class="m">مصدر: ${SRC[p.source] || esc(p.source)}</small></div>
    <div class="dl-det">
      ${kv('التاجر', esc(mName(p.merchant_id)))}${kv('المستلم', esc(p.receiver_name))}
      ${kv('الموبايل', `<a dir="ltr" href="tel:${esc(p.receiver_phone)}">${esc(p.receiver_phone)}</a>${p.receiver_phone2 ? ' / ' + esc(p.receiver_phone2) : ''}`)}
      ${kv('المنطقة', esc(zName(p.zone_id)))}${kv('العنوان', esc(p.address || '—') + (p.location_url ? ` <a href="${esc(p.location_url)}" target="_blank" rel="noopener">📍 الموقع</a>` : ''))}
      ${kv('التحصيل', jd(p.cod_amount))}${kv('أجرة التوصيل', jd(p.delivery_fee))}${kv('المحصّل', p.collected_amount != null ? jd(p.collected_amount) : '—')}${kv('صافي التاجر', jd(due(p)))}
      ${staff ? kv('المندوب', esc(dName(p.driver_id))) + kv('عمولة المندوب', jd(p.driver_commission)) : ''}
      ${kv('المحتوى', esc(p.items || '—') + ' × ' + (p.qty || 1))}${kv('التعامل مع الطرد', handling(p, true))}${p.notes ? kv('ملاحظات الطرد', esc(p.notes)) : ''}${kv('رقم طلب التاجر', esc(p.ref_no || '—'))}
      ${p.postponed_to ? kv('مؤجل لـ', p.postponed_to) : ''}${kv('كشف المندوب / التاجر', (p.driver_settlement_id ? '#' + p.driver_settlement_id : '—') + ' / ' + (p.merchant_payment_id ? '#' + p.merchant_payment_id : '—'))}
    </div>
    ${edit ? `<div class="row dl-qs">${SK.filter(s => s !== p.status).map(s => `<button class="btn sm" type="button" data-act="dlStatus" data-id="${p.id}" data-st="${s}">${sl(s)}</button>`).join('')}</div>` : ''}
    <div class="row"><button class="btn sm" type="button" data-act="dlPrint" data-id="${p.id}">🖨 البوليصة</button>
      ${edit || (role === 'merchant' && p.status === 'review') ? `<button class="btn sm" type="button" data-act="dlEdit" data-id="${p.id}">تعديل</button>` : ''}
      ${(role === 'merchant' && p.status === 'review') || isAdmin() ? `<button class="btn sm dng" type="button" data-act="dlDel" data-id="${p.id}">حذف</button>` : ''}
      <a class="btn sm" href="${waLink(p.receiver_phone)}" target="_blank" rel="noopener">واتساب المستلم</a>
      <button class="btn sm" type="button" data-act="dlCopy" data-id="${p.id}">انسخ التفاصيل</button></div>
    <h3 style="margin:12px 0 6px">سجل الحالات</h3>
    <div class="feed">${ev.map(e => `<div class="al"><span class="ic">•</span><div><div>${sp(e.status)} ${esc(e.note || '')}</div><time>${fmtDT(e.created_at)} · ${esc(e.actor || '')}</time></div></div>`).join('') || '<p class="note">ما في سجل</p>'}</div>`);
  ST.dlvLast = p;
}

/* ================= الطباعة: بوالص 5×8 وغيرها + الكشوفات ================= */
const SIZES = {'r80': 'طابعة فواتير 8 سم (قص تلقائي)', '50x80': '5×8 سم', '100x150': '10×15 سم', '100x100': '10×10 سم', 'A4': 'A4 — 4 بالصفحة'};
function printArea(cls) {
  let a = $('#dlPrint'); if (!a) { a = document.createElement('div'); a.id = 'dlPrint'; document.body.appendChild(a); }
  let bar = $('#dlPrintBar'); if (!bar) { bar = document.createElement('div'); bar.id = 'dlPrintBar'; document.body.appendChild(bar); }
  a.className = cls; return [a, bar];
}
function pageCss(css) { let s = $('#dlPageCss'); if (!s) { s = document.createElement('style'); s.id = 'dlPageCss'; document.head.appendChild(s); } s.textContent = css; }
function showPrint(a, bar, title, size) {
  bar.innerHTML = `<b>${esc(title)}</b>${size ? `<select class="inl" id="dlSize">${Object.entries(SIZES).map(([k, v]) => `<option value="${k}" ${k === size ? 'selected' : ''}>${v}</option>`).join('')}</select>` : ''}<button class="btn pri" type="button" id="dlDoPrint">🖨 طباعة</button><button class="btn" type="button" id="dlClosePrint">إغلاق</button>`;
  a.classList.add('show'); bar.classList.add('show'); document.body.classList.add('dl-printing');
  $('#dlDoPrint').onclick = () => window.print();
  $('#dlClosePrint').onclick = () => { a.classList.remove('show'); bar.classList.remove('show'); a.innerHTML = ''; document.body.classList.remove('dl-printing'); };
  if ($('#dlSize')) $('#dlSize').onchange = e => { lsSet('dlv-label-size', e.target.value); renderLabels(LS.printing, e.target.value); };
}
async function printParcels(ids) {
  if (!ids.length) return;
  await loadScript('vendor/JsBarcode.all.min.js');
  const list = await parcelsByIds(ids);
  LS.printing = list;
  renderLabels(list, lsGet('dlv-label-size') || D().set.label_size || '50x80');
  const toMark = list.filter(p => ['review', 'edited'].includes(p.status)).map(p => p.id);
  if (toMark.length && R() === 'staff') { await db.rpc('dlv_bulk', {ids: toMark, patch: {status: 'printed', note: 'طباعة البوليصة'}}); }
}
function renderLabels(list, size) {
  const set = D().set, a4 = size === 'A4', roll = size === 'r80';
  // r80: رول حراري عرضه 8 سم، المساحة المطبوعة 72 مم، وكل بوليصة صفحة لحالها فالطابعة بتقصّ بعد كل وحدة
  const [w, h] = a4 ? [96, 138] : roll ? [70, 112] : size.split('x').map(Number);
  const small = !a4 && !roll && w * h <= 4000;
  pageCss(`@page{size:${a4 ? 'A4' : roll ? '80mm 116mm' : w + 'mm ' + h + 'mm'};margin:${a4 ? '6mm' : roll ? '2mm 0' : '0'}} #dlPrint .lb{width:${w}mm;height:${h}mm}`);
  const [a, bar] = printArea('labels ' + (a4 ? 'a4 ' : '') + (roll ? 'roll ' : '') + (small ? 'small' : ''));
  const foot = set.label_footer ?? 'تعتبر هذه الإرسالية وصل استلام وتسليم للطرد، والشركة لا تتحمل أي مسؤولية عن محتوى الطرد';
  a.innerHTML = list.map(p => {
    const m = byId(D().merchants, p.merchant_id) || {}, z = zObj(p.zone_id) || {};
    const addr = [z.city, isGov(z) ? 'محافظة ' + z.city : z.area, p.address].filter(Boolean).join('، ');
    const notes = [INSP[p.inspection] || '', p.status === 'postponed' && p.postponed_to ? 'مؤجل لـ ' + p.postponed_to.split('-').reverse().join('/') : '', (p.flags || []).map(f => FLAGS[f]).join('، '), p.notes || ''].filter(Boolean).join(' - ');
    return `<div class="lb">
      <div class="lb-top"><div class="lb-mer"><b>${esc(m.name || '')}</b>${p.ref_no ? `<span>طلب ${esc(p.ref_no)}</span>` : m.phone ? `<span dir="ltr">${esc(m.phone)}</span>` : ''}</div>
        <div class="lb-logo">${set.logo_url ? `<img src="${esc(set.logo_url)}" alt="">` : `<b>${esc(set.company_name || '')}</b>`}${p.service_type !== 'normal' ? `<i>${SERV[p.service_type]}</i>` : ''}</div></div>
      <div class="lb-mid"><div class="lb-rcv"><b>${esc(p.receiver_name)}</b><b class="lb-ph" dir="ltr">${esc(p.receiver_phone)}</b>${p.receiver_phone2 ? `<span dir="ltr">${esc(p.receiver_phone2)}</span>` : ''}</div>
        <div class="lb-amt"><b>${p.qty || 1}</b><small>العدد</small><b>${fmt(p.cod_amount)} JOD</b><small>تحصيل عند الاستلام</small></div></div>
      <div class="lb-addr">${esc(addr)}</div>
      ${notes ? `<div class="lb-notes"><b>الملاحظات:</b><br>${esc(notes)}</div>` : ''}
      ${p.items ? `<div class="lb-items"><b>المحتوى:</b> ${esc(p.items)} عدد ${p.qty || 1}</div>` : ''}
      <div class="lb-bcw"><svg class="lb-bc" data-v="${esc(p.partner_ref || p.number)}"></svg>${p.partner_ref ? `<small class="lb-our">رقمنا ${p.number}</small>` : ''}</div>
      ${foot ? `<div class="lb-foot">${esc(foot)}</div>` : ''}
    </div>`;
  }).join('');
  a.querySelectorAll('.lb-bc').forEach(s => { try { window.JsBarcode(s, s.dataset.v, {format: 'CODE128', height: small ? 42 : 60, width: small ? 2 : 2.6, fontSize: small ? 14 : 18, fontOptions: 'bold', margin: 0}); } catch (e) {} });
  showPrint(a, bar, `معاينة ${list.length} بوليصة`, size);
  setTimeout(() => { try { window.print(); } catch (e) {} }, 450);
}
async function printStatement(st) {
  if (K2.includes(st.kind)) return printStatement2(st);
  const list = await parcelsByIds(st.parcel_ids || []);
  const set = D().set;
  pageCss('@page{size:A4;margin:10mm}');
  const kind = {driver: 'كشف تحصيل مندوب', merchant: 'كشف دفع تاجر', returns: 'كشف رواجع'}[st.kind];
  const party = st.kind === 'driver' ? dName(st.party_id) : mName(st.party_id);
  const cols = st.kind === 'driver' ? [['رقم الطرد', p => p.number], ['التاجر', p => mName(p.merchant_id)], ['المستلم', p => p.receiver_name], ['المنطقة', p => zName(p.zone_id)], ['الحالة', p => sl(p.status)], ['المحصّل', p => p.status === 'delivered' ? fmt(p.collected_amount ?? p.cod_amount) : '0'], ['العمولة', p => fmt(p.driver_commission)]]
    : st.kind === 'merchant' ? [['رقم الطرد', p => p.number], ['المستلم', p => p.receiver_name], ['المنطقة', p => zName(p.zone_id)], ['الحالة', p => sl(p.status)], ['التحصيل', p => p.status === 'delivered' ? fmt(p.collected_amount ?? p.cod_amount) : '0'], ['الرسوم', p => fmt(p.status === 'delivered' ? p.delivery_fee : p.return_fee)], ['الصافي', p => fmt(due(p))]]
    : [['رقم الطرد', p => p.number], ['المستلم', p => p.receiver_name], ['الموبايل', p => p.receiver_phone], ['المنطقة', p => zName(p.zone_id)], ['الحالة', p => sl(p.status)], ['المبلغ', p => fmt(p.cod_amount)], ['السبب', p => p.last_note || '']];
  const sums = st.kind === 'driver' ? [['إجمالي المحصّل', st.total_cod], ['عمولة المندوب', st.total_commission], ['المطلوب تسليمه للشركة', st.net]]
    : st.kind === 'merchant' ? [['إجمالي التحصيل', st.total_cod], ['أجور التوصيل والرواجع', st.total_fees], ['الصافي المستحق للتاجر', st.net]] : [['قيمة الرواجع', st.total_cod]];
  const [a, bar] = printArea('stmt');
  a.innerHTML = `<div class="ps"><div class="ps-h"><div><h2>${esc(set.company_name || '')}</h2><small>${esc(set.company_phone || '')}</small></div>
    <div><h3>${kind} #${st.id}</h3><div>${st.kind === 'driver' ? 'المندوب' : 'التاجر'}: <b>${esc(party)}</b></div><div>${fmtDT(st.created_at)} · ${list.length} طرد</div></div></div>
    <table><thead><tr><th>#</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${list.map((p, i) => `<tr><td>${i + 1}</td>${cols.map(c => `<td>${esc(c[1](p))}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <div class="ps-s">${sums.map(([l, v]) => `<div><span>${l}</span><b>${jd(v)}</b></div>`).join('')}</div>${st.note ? `<p>ملاحظة: ${esc(st.note)}</p>` : ''}
    <div class="ps-sig"><span>توقيع المستلم ..................</span><span>توقيع الشركة ..................</span></div></div>`;
  showPrint(a, bar, `${kind} #${st.id}`);
}

// كشوفات الإرسال / الاستلام / حساب الشركة: مفصّلة (التحصيل، أجرتهم، الصافي، والمعلّق)
async function printStatement2(st) {
  const list = (await parcelsByIds(st.parcel_ids || [])).sort((a, b) => a.number - b.number), set = D().set, k = st.kind;
  pageCss('@page{size:A4;margin:10mm}');
  const title = {send: 'كشف إرسال طرود', recv: 'كشف استلام رواجع', pacc: 'كشف حساب مع شركة التوصيل'}[k];
  const who = st.party_type === 'driver' ? 'المندوب' : st.party_type === 'none' ? 'الجهة' : 'شركة التوصيل', party = st.party_type === 'driver' ? dName(st.party_id) : st.party_type === 'none' ? '—' : pName(st.party_id);
  const codOf = p => k === 'pacc' ? (p.status === 'delivered' ? N(p.collected_amount ?? p.cod_amount) : 0) : N(p.cod_amount);
  const feeOf = p => k === 'pacc' ? pfee(p) : k === 'send' ? sendFee(p) : 0;
  const cols = [['رقم الطرد', p => p.number + (p.partner_ref ? ' / ' + p.partner_ref : '')], ['المستلم', p => p.receiver_name], ['الموبايل', p => p.receiver_phone], ['المنطقة', p => zName(p.zone_id)],
    ['المحتوى', p => (p.items || '') + (N(p.qty) > 1 ? ' ×' + p.qty : '')], ...(k === 'send' ? [] : [['الحالة', p => sl(p.status)]]), ['التحصيل', p => fmt(codOf(p))],
    ...(k === 'recv' ? [['السبب', p => p.last_note || '']] : [['أجرتهم', p => fmt(feeOf(p))], ['الصافي', p => fmt(codOf(p) - feeOf(p))]])];
  const del = list.filter(p => p.status === 'delivered').length;
  const sums = k === 'send' ? [['عدد الطرود', list.length, 1], ['مجموع التحصيل', st.total_cod], ['أجرة التوصيل', st.total_fees], ['المتوقع يرجعلنا (إذا انسلّموا كلهم)', st.net]]
    : k === 'recv' ? [['عدد الرواجع المستلمة', list.length, 1], ['قيمتها', st.total_cod]]
    : [['المسلّم', del, 1], ['المرفوض', list.length - del, 1], ['مجموع التحصيل', st.total_cod], ['أجرة التوصيل', st.total_fees], ['المطلوب من ' + who + ' إلنا', st.net]];
  const hold = st.extra?.hold || [];
  const [a, bar] = printArea('stmt');
  a.innerHTML = `<div class="ps"><div class="ps-h"><div><h2>${esc(set.company_name || '')}</h2><small>${esc(set.company_phone || '')}</small></div>
    <div><h3>${title} #${st.id}</h3><div>${who}: <b>${esc(party)}</b></div><div>${fmtDT(st.created_at)} · ${list.length} طرد${st.created_by ? ' · ' + esc(st.created_by) : ''}</div></div></div>
    <table><thead><tr><th>#</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${list.map((p, i) => `<tr><td>${i + 1}</td>${cols.map(c => `<td>${esc(c[1](p))}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <div class="ps-s">${sums.map(([l, v, n]) => `<div><span>${l}</span><b>${n ? v : jd(v)}</b></div>`).join('')}</div>
    ${hold.length ? `<p><b>⛔ طرود مرفوض استلامها (الشركة خلّت الزبون يعاين بدون موافقتنا) — معلّقة ومش محسوبة بهالكشف:</b><br>${hold.map(h => `${h.number} (${jd(h.cod)})${h.note ? ' — ' + esc(h.note) : ''}`).join('<br>')}</p>` : ''}
    ${st.note ? `<p>ملاحظة: ${esc(st.note)}</p>` : ''}
    <div class="ps-sig"><span>${k === 'recv' ? 'المستلم (نحن)' : 'المستلم (' + who + ')'} ..................</span><span>${k === 'recv' ? 'المسلّم (' + who + ')' : 'المسلّم (نحن)'} ..................</span></div></div>`;
  showPrint(a, bar, `${title} #${st.id}`);
}

/* ================= 📤 إرسال الكشف عالواتساب اللي على الكمبيوتر ================= */
// بيعمل الكشف PDF، وبيفتح نافذة المشاركة (بتختار الواتساب وبعدين المحادثة).
// إذا الجهاز ما بيدعم المشاركة: بينزّل الملف وبيفتح الواتساب تختار المحادثة، وبتسحب الملف عليها.
function stSummary(st) {
  const n = (st.parcel_ids || []).length, k = st.kind;
  const t = {driver: 'كشف تحصيل مندوب', merchant: 'كشف دفع تاجر', returns: 'كشف رواجع', send: 'كشف إرسال طرود', recv: 'كشف استلام رواجع', pacc: 'كشف حساب مع شركة التوصيل'}[k] || 'كشف';
  const lines = [`📄 ${t} #${st.id}`, `${partyName(st).replace(/^[^\p{L}]+/u, '')}`, `${fmtDT(st.created_at)} · ${n} طرد`, `التحصيل: ${jd(st.total_cod)}`];
  if (k === 'driver') lines.push(`العمولة: ${jd(st.total_commission)}`, `المطلوب تسليمه: ${jd(st.net)}`);
  else if (k !== 'recv' && k !== 'returns') lines.push(`الرسوم: ${jd(st.total_fees)}`, `الصافي: ${jd(st.net)}`);
  if (st.note) lines.push(`ملاحظة: ${st.note}`);
  return [t, lines.join('\n')];
}
async function stShareWa(st) {
  const [title, text] = stSummary(st);
  toast('⏳ بجهّز الكشف…');
  await printStatement(st);
  const el = $('#dlPrint .ps'); if (!el) return toast('ما قدرت أجهّز الكشف', true);
  let blob = null;
  try {
    await loadScript('https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js');
    await loadScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js');
    const sh = el.style.boxShadow; el.style.boxShadow = 'none';
    const cv = await htmlToImage.toCanvas(el, {pixelRatio: 2, backgroundColor: '#ffffff'});
    el.style.boxShadow = sh;
    const pdf = new window.jspdf.jsPDF({unit: 'mm', format: 'a4'});
    const m = 8, w = 210 - 2 * m, pxmm = cv.width / w, pagePx = Math.floor((297 - 2 * m) * pxmm);
    for (let y = 0, i = 0; y < cv.height; y += pagePx, i++) {
      const c = document.createElement('canvas'); c.width = cv.width; c.height = Math.min(pagePx, cv.height - y);
      c.getContext('2d').drawImage(cv, 0, y, c.width, c.height, 0, 0, c.width, c.height);
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', m, m, w, c.height / pxmm);
    }
    blob = pdf.output('blob');
  } catch (e) { return toast('ما قدرت أعمل الملف: ' + (e.message || e), true); }
  const name = `${title} ${st.id}.pdf`, file = new File([blob], name, {type: 'application/pdf'});
  if (navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], title: name, text}); return toast('✅ انبعت'); }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  try { await navigator.clipboard.writeText(text); } catch {}
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  toast('📥 نزل الملف. اختار المحادثة بالواتساب واسحب الملف عليها (الملخص منسوخ كمان)');
}

/* ================= تصدير Excel لشركات ثانية ================= */
const FIELDS = {number: 'رقم الطرد', ref_no: 'رقم طلب التاجر', merchant_name: 'اسم التاجر', merchant_phone: 'هاتف التاجر', receiver_name: 'اسم المستلم',
  receiver_phone: 'موبايل المستلم', receiver_phone2: 'موبايل ثاني', city: 'المدينة', area: 'المنطقة', city_area: 'المدينة - المنطقة', address: 'العنوان',
  cod_amount: 'التحصيل شامل التوصيل', goods_value: 'قيمة البضاعة (بدون توصيل)', delivery_fee: 'أجرة التوصيل', items: 'المحتوى', qty: 'العدد', weight: 'الوزن',
  notes: 'ملاحظات الطرد', last_note: 'آخر ملاحظة حالة', service: 'نوع الخدمة', status: 'الحالة', created_date: 'تاريخ الإنشاء', location_url: 'رابط الموقع',
  inspection: 'المعاينة', flags: 'ملاحظات التعامل (كلها)', fragile: 'قابل للكسر (نعم/لا)', perishable: 'قابل للتلف (نعم/لا)', liquid: 'سوائل (نعم/لا)'};
// أعمدة نموذج الرفع (نفسها بالتصدير الكامل، فالملف المصدّر بينرفع مرة ثانية بدون تعديل)
const UP_COLS = [['receiver_name', 'اسم المستلم', ['الاسم', 'اسم الزبون', 'المستلم', 'اسم العميل']], ['receiver_phone', 'الموبايل', ['رقم الموبايل', 'الهاتف', 'رقم الهاتف', 'موبايل', 'الجوال', 'رقم المستلم']],
  ['receiver_phone2', 'موبايل ثاني', ['هاتف ثاني', 'رقم ثاني']], ['city', 'المحافظة', ['المدينة']], ['area', 'المنطقة', ['الحي']], ['address', 'العنوان بالتفصيل', ['العنوان', 'عنوان المستلم', 'وصف العنوان']],
  ['cod_amount', 'التحصيل شامل التوصيل', ['المبلغ', 'التحصيل', 'السعر', 'قيمة التحصيل', 'المطلوب']], ['items', 'المحتوى', ['الوصف', 'المنتج', 'المنتجات', 'وصف الطرد']], ['qty', 'العدد', ['الكمية']],
  ['inspection', 'المعاينة', []], ['fragile', 'قابل للكسر', []], ['perishable', 'قابل للتلف', []], ['liquid', 'سوائل', []],
  ['service', 'نوع الخدمة', []], ['notes', 'ملاحظات', ['ملاحظة', 'الملاحظات']], ['ref_no', 'رقم طلب التاجر', ['رقم الطلب', 'رقم الطلبية']], ['location_url', 'رابط الموقع', ['الموقع']]];
const DEFAULT_TPL = {name: 'تصدير كامل (نفس نموذج الرفع)', columns: [['number', 'رقم الطرد'], ['merchant_name', 'التاجر'], ...UP_COLS.map(c => [c[0], c[1]]),
  ['status', 'الحالة'], ['delivery_fee', 'أجرة التوصيل'], ['created_date', 'تاريخ الإنشاء']].map(([f, h]) => ({h, f})), area_map: {}, sheet_name: 'الطرود'};
function fieldVal(p, f, tpl) {
  const z = zObj(p.zone_id) || {}, m = byId(D().merchants, p.merchant_id) || {};
  const map = tpl.area_map || {}, ca = `${z.city || ''} - ${z.area || ''}`;
  switch (f) {
    case 'merchant_name': return m.name || ''; case 'merchant_phone': return m.phone || '';
    case 'city': return map[z.city] || z.city || ''; case 'area': return map[ca] || map[z.area] || z.area || ''; case 'city_area': return map[ca] || ca;
    case 'goods_value': return N(p.cod_amount) - N(p.delivery_fee); case 'service': return SERV[p.service_type] || '';
    case 'status': return sl(p.status); case 'created_date': return String(p.created_at || '').slice(0, 10);
    case 'inspection': return INSP[p.inspection] || ''; case 'flags': return (p.flags || []).map(x => FLAGS[x]).join('، ');
    case 'fragile': case 'perishable': case 'liquid': return (p.flags || []).includes(f) ? 'نعم' : 'لا';
    case 'cod_amount': case 'delivery_fee': case 'qty': case 'weight': case 'number': return p[f] == null ? '' : N(p[f]);
    default: return p[f] ?? '';
  }
}
async function exportParcels(ids, tpl, mark) {
  await loadScript('vendor/xlsx.full.min.js');
  const list = await parcelsByIds(ids);
  const cols = tpl.columns || [];
  const aoa = [cols.map(c => c.h), ...list.map(p => cols.map(c => c.f ? fieldVal(p, c.f, tpl) : (c.v ?? '')))];
  const ws = window.XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = cols.map(c => ({wch: Math.max(10, String(c.h).length + 4)}));
  const wb = window.XLSX.utils.book_new(); wb.Workbook = {Views: [{RTL: true}]}; window.XLSX.utils.book_append_sheet(wb, ws, (tpl.sheet_name || 'Sheet1').slice(0, 31));
  window.XLSX.writeFile(wb, `${(tpl.name || 'parcels').replace(/[\\/:*?"<>|]/g, '')}-${today()}.xlsx`);
  if (mark && R() === 'staff') await db.rpc('dlv_bulk', {ids, patch: {exported: '1', note: 'انصدّر Excel: ' + tpl.name}});
  toast(`انصدّر ${list.length} طرد`);
}
V.dlvexport = async () => {
  ST.dlv.tpls = await db.q('dlv_export_tpls', {order: ['id', true]});
  return head('تصدير لشركات ثانية', 'اعمل قالب لكل شركة بنفس أعمدة ملف الرفع عندهم. بعدها حدد الطرود من قائمة الطرود واضغط «تصدير Excel» واختار القالب، وارفع الملف على حسابك عندهم.',
      '<button class="btn pri" data-act="dlTpl">+ قالب شركة</button>') +
    table([{h: 'القالب', f: t => `<b>${esc(t.name)}</b>`}, {h: 'الأعمدة', f: t => (t.columns || []).map(c => esc(c.h)).join('، '), c: 'wrap'},
      {h: 'أسماء مناطق خاصة', f: t => Object.keys(t.area_map || {}).length}, {h: '', f: t => `<button class="btn sm" data-act="dlTpl" data-id="${t.id}">تعديل</button> <button class="btn sm ghost" data-act="dlTplDel" data-id="${t.id}">حذف</button>`}],
      ST.dlv.tpls, 'ما في قوالب لسا. القالب الكامل تبع نظامنا موجود دايماً بالتصدير.') +
    `<div class="note">كيف تعمل قالب: نزّل من حساب الشركة التانية «ملف رفع الشحنات» الفاضي، وشوف أسماء الأعمدة عندهم بالترتيب. أضف عمود لكل واحد واختار شو ينحط فيه من عنا، أو قيمة ثابتة (مثل اسم الخدمة عندهم). وإذا أسماء المناطق عندهم مختلفة، اكتبها بخانة «أسماء المناطق عندهم».</div>`;
};
function tplForm(t) {
  t = t || {name: '', columns: [{h: 'اسم المستلم', f: 'receiver_name'}, {h: 'رقم الهاتف', f: 'receiver_phone'}, {h: 'المدينة', f: 'city'}, {h: 'المنطقة', f: 'area'}, {h: 'العنوان', f: 'address'}, {h: 'المبلغ', f: 'cod_amount'}, {h: 'ملاحظات', f: 'notes'}], area_map: {}, sheet_name: 'Sheet1'};
  const rowH = c => `<div class="dl-tc"><input class="inl" data-tc="h" placeholder="اسم العمود عندهم" value="${esc(c.h)}"><select class="inl" data-tc="f"><option value="">قيمة ثابتة ←</option>${Object.entries(FIELDS).map(([k, v]) => `<option value="${k}" ${k === c.f ? 'selected' : ''}>${v}</option>`).join('')}</select><input class="inl" data-tc="v" placeholder="القيمة الثابتة" value="${esc(c.v ?? '')}"><button class="btn sm ghost" type="button" data-act="dlTcDel">✕</button></div>`;
  $('#mtitle').textContent = t.id ? 'تعديل قالب ' + t.name : 'قالب تصدير جديد';
  $('#mform').innerHTML = `<div class="fgrid"><label class="fld" for="tp_n"><span>اسم الشركة / القالب *</span><input id="tp_n" required value="${esc(t.name)}"></label>
    <label class="fld" for="tp_s"><span>اسم الشيت</span><input id="tp_s" dir="ltr" value="${esc(t.sheet_name || 'Sheet1')}"></label></div>
    <h3 style="margin:12px 0 6px">الأعمدة بالترتيب</h3><div id="dlTcs">${(t.columns || []).map(rowH).join('')}</div>
    <button class="btn sm" type="button" data-act="dlTcAdd">+ عمود</button>
    <label class="fld wide" for="tp_map" style="margin-top:12px"><span>أسماء المناطق عندهم (اختياري): كل سطر «اسمنا = اسمهم»</span><textarea id="tp_map" rows="4" placeholder="عمان - خلدا = Khalda&#10;الزرقاء = Zarqa">${esc(Object.entries(t.area_map || {}).map(([a, b]) => a + ' = ' + b).join('\n'))}</textarea></label>
    <p class="lerr" id="ferr"></p><div class="fact"><button class="btn pri" type="submit" id="fsave">حفظ</button><button class="btn" type="button" data-act="closeM">إلغاء</button></div>`;
  A.dlTcAdd = () => $('#dlTcs').insertAdjacentHTML('beforeend', rowH({h: '', f: ''}));
  A.dlTcDel = (_, b) => b.closest('.dl-tc').remove();
  $('#mform').oninput = null;
  $('#mform').onsubmit = async e => {
    e.preventDefault();
    const columns = $$('.dl-tc').map(r => { const h = r.querySelector('[data-tc=h]').value.trim(), f = r.querySelector('[data-tc=f]').value, v = r.querySelector('[data-tc=v]').value; return f ? {h, f} : {h, v}; }).filter(c => c.h);
    if (!columns.length) { $('#ferr').textContent = 'أضف عمود واحد على الأقل'; return; }
    const area_map = {}; $('#tp_map').value.split('\n').forEach(l => { const [a, b] = l.split('='); if (a?.trim() && b?.trim()) area_map[a.trim()] = b.trim(); });
    const row = {name: $('#tp_n').value.trim(), sheet_name: $('#tp_s').value.trim() || 'Sheet1', columns, area_map};
    try { if (t.id) await db.upd('dlv_export_tpls', {id: t.id}, row); else await db.ins('dlv_export_tpls', row); closeM(true); toast('انحفظ القالب'); rer(); }
    catch (x) { $('#ferr').textContent = K.arabicErr(x); }
  };
  $('#modal').hidden = false;
}

/* ================= الكشوفات ================= */
const SF = {tab: 'driver', party: '', inc: false, picked: null, list: null, hParty: '', hFrom: '', hTo: ''};
const KINDS = {driver: 'تحصيل المناديب', merchant: 'الدفع للتجار', returns: 'كشوفات الرواجع', send: '📤 إرسال لشركة/مندوب', recv: '📥 استلام رواجع', pacc: '🧾 حسابنا مع الشركة (كتاجر)'};
const K2 = ['send', 'recv', 'pacc'];
// الجهة بالأنواع الجديدة: شركة (p:ID) أو مندوب (d:ID)
const pName = id => byId(D().partners, id)?.name || '—';
const partyName = s => K2.includes(s.kind) ? (s.party_type === 'none' ? '🏠 بدون شركة/مندوب' : s.party_type === 'driver' ? '🛵 ' + dName(s.party_id) : '🚚 ' + pName(s.party_id)) : s.kind === 'driver' ? dName(s.party_id) : mName(s.party_id);
const pfee = p => p.partner_id ? (p.status === 'delivered' ? N(p.partner_fee ?? byId(D().partners, p.partner_id)?.fee) : p.status === 'rejected' ? N(byId(D().partners, p.partner_id)?.rejected_fee) : 0) : N(p.driver_commission);
const sendDay = p => new Date(p.out_at || p.printed_at || p.created_at).toLocaleDateString('en-CA', {timeZone: 'Asia/Amman'});
const sendFee = p => p.partner_id ? N(p.partner_fee ?? byId(D().partners, p.partner_id)?.fee) : N(p.driver_commission);
async function stmt2View(edit) {
  const k = SF.tab, ext = [...D().partners.filter(x => x.active).map(x => ['p:' + x.id, '🚚 ' + x.name]), ...(k === 'pacc' ? [] : D().drivers.filter(x => x.active).map(x => ['d:' + x.id, '🛵 ' + x.name]))];
  let pend = '';
  if (SF.party) {
    const [ty, id] = SF.party.split(':'), type = ty === 'd' ? 'driver' : 'partner';
    const list = SF.list = await db.rpc('dlv_pending2', {p_kind: k, p_type: type, p_party: N(id)});
    const hold = await db.q('dlv_parcels', {eq: {return_hold: true, [type === 'driver' ? 'driver_id' : 'partner_id']: N(id)}, limit: 200}).catch(() => []);
    if (!SF.picked) SF.picked = new Set(list.map(p => p.id));
    const ch = list.filter(p => SF.picked.has(p.id)), del = ch.filter(p => p.status === 'delivered');
    const cod = k === 'pacc' ? del.reduce((a, p) => a + N(p.collected_amount ?? p.cod_amount), 0) : ch.reduce((a, p) => a + N(p.cod_amount), 0);
    const fees = ch.reduce((a, p) => a + (k === 'pacc' ? pfee(p) : k === 'send' ? sendFee(p) : 0), 0);
    let byDay = '';
    if (k === 'send' && type === 'partner' && list.length) {
      const g = {};
      for (const p of list) { const d = sendDay(p); (g[d] ??= []).push(p); }
      const days = Object.keys(g).sort().reverse();
      byDay = `<div class="card" style="margin:8px 0"><div class="row"><h3 style="margin:0">📅 حسب اليوم</h3><span class="sp"></span>${edit && days.length > 1 ? `<button class="btn sm pri" data-act="dlMkStDays" data-id="${days.join(',')}">إنشاء كشف لكل يوم (${days.length})</button>` : ''}</div>
        <small class="m">كل يوم بكشف لحاله بالطرود اللي طلعت للشركة فيه. وكل ليلة الساعة 11:55 النظام بيعمل كشف اليوم لحاله.</small>
        ${table([{h: 'اليوم', f: d => `<b>${d.split('-').reverse().join('/')}</b>`}, {h: 'طرود', f: d => g[d].length}, {h: 'التحصيل', f: d => jd(g[d].reduce((a, p) => a + N(p.cod_amount), 0))},
          {h: 'أجرتهم', f: d => jd(g[d].reduce((a, p) => a + sendFee(p), 0))}, {h: 'الصافي', f: d => `<b>${jd(g[d].reduce((a, p) => a + N(p.cod_amount) - sendFee(p), 0))}</b>`},
          {h: '', f: d => edit ? `<button class="btn sm" data-act="dlMkStDays" data-id="${d}">إنشاء كشف هاليوم</button>` : ''}], days, '')}</div>`;
    }
    pend = byDay + `<p class="note">${k === 'send' ? 'الطرود اللي طلعت معهم ولسا ما انعملها كشف إرسال. اطبعه ووقّعه مع المندوب أو الشركة لما يستلموا.' : k === 'recv' ? 'المرفوض والملغي اللي رجع منهم. الطرود «⛔ مرفوض استلامه» مش هون: بتضل معلّقة لحد ما تتفقوا.' : 'المسلّم والمرفوض اللي لسا ما تحاسبنا عليه معهم: التحصيل ناقص أجرتهم = المطلوب منهم إلنا.'}</p>` +
      table([{h: `<input type="checkbox" data-dchg="stAll" ${ch.length === list.length && list.length ? 'checked' : ''} aria-label="الكل">`, f: p => `<input type="checkbox" data-dchg="stPick" value="${p.id}" ${SF.picked.has(p.id) ? 'checked' : ''}>`},
        {h: 'رقم الطرد', f: p => p.number + (p.partner_ref ? `<br><small class="m">${esc(p.partner_ref)}</small>` : '')}, {h: 'المستلم', f: p => esc(p.receiver_name)}, {h: 'المنطقة', f: p => esc(zName(p.zone_id))},
        {h: 'الحالة', f: p => sp(p.status)}, {h: 'التحصيل', f: p => jd(k === 'pacc' ? (p.status === 'delivered' ? (p.collected_amount ?? p.cod_amount) : 0) : p.cod_amount)},
        ...(k === 'recv' ? [{h: 'السبب', f: p => esc(p.last_note || '')}] : [{h: 'أجرتهم', f: p => jd(k === 'pacc' ? pfee(p) : sendFee(p))}, {h: 'الصافي', f: p => `<b>${jd(k === 'pacc' ? (p.status === 'delivered' ? N(p.collected_amount ?? p.cod_amount) : 0) - pfee(p) : N(p.cod_amount) - sendFee(p))}</b>`}])], list, 'ما في طرود معلّقة ✓') +
      (hold.length ? `<div class="card dl-hold"><b>⛔ طرود مرفوض استلامها معهم (${hold.length}) — معلّقة لحد ما تتفقوا، وما بتنحسب بالكشف:</b> ${hold.map(p => `<span class="chip">${p.number} · ${jd(p.cod_amount)}${p.return_hold_note ? ' — ' + esc(p.return_hold_note) : ''}</span>`).join(' ')}</div>` : '') +
      `<div class="dl-stbox">${k === 'send' ? `<span>عدد الطرود <b>${ch.length}</b></span><span>مجموع التحصيل <b>${jd(cod)}</b></span><span>أجرتهم <b>${jd(fees)}</b></span><span class="big">المتوقع يرجعلنا <b>${jd(cod - fees)}</b></span>`
        : k === 'recv' ? `<span>عدد الرواجع <b>${ch.length}</b></span><span class="big">قيمتها <b>${jd(cod)}</b></span>`
        : `<span>المسلّم <b>${del.length}</b> · المرفوض <b>${ch.length - del.length}</b></span><span>التحصيل <b>${jd(cod)}</b></span><span>أجرتهم <b>${jd(fees)}</b></span><span class="big">المطلوب منهم <b>${jd(cod - fees)}</b></span>`}
        <input class="inl" id="dlStNote" placeholder="ملاحظة على الكشف (اختياري)">${edit ? `<button class="btn pri" data-act="dlMkSt2" ${ch.length ? '' : 'disabled'}>إنشاء الكشف وطباعته (${ch.length})</button>` : ''}</div>`;
  }
  return `<div class="card"><div class="row"><label class="dl-inl">الشركة / المندوب <select class="inl" data-dchg="stParty"><option value="">اختر…</option>${ext.map(([v, n]) => `<option value="${v}" ${v === SF.party ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label></div>${pend}</div>`;
}
V.dlvstmt = V.dlvmstmt = V.dlvdstmt = async () => {
  const role = R(), edit = role === 'staff';
  if (!isStaff()) {
    const list = await db.q('dlv_statements', {order: ['id', false], limit: 200});
    return head('كشوفاتي', role === 'driver' ? 'كل كشف تحصيل انعملك: الطرود، المحصّل، وعمولتك' : 'كل كشف دفع ورواجع انعملك') + stTable(list);
  }
  const parties = SF.tab === 'driver' ? D().drivers : D().merchants;
  let pend = '';
  if (K2.includes(SF.tab)) pend = await stmt2View(edit);
  else if (SF.party) {
    const list = SF.list = await db.rpc('dlv_pending', {kind: SF.tab, party: N(SF.party), include_unsettled: SF.inc});
    if (!SF.picked) SF.picked = new Set(list.map(p => p.id));
    const ch = list.filter(p => SF.picked.has(p.id)), del = ch.filter(p => p.status === 'delivered');
    const cod = del.reduce((s, p) => s + N(p.collected_amount ?? p.cod_amount), 0), comm = ch.reduce((s, p) => s + N(p.driver_commission), 0);
    const fees = del.reduce((s, p) => s + N(p.delivery_fee), 0) + ch.filter(p => p.status === 'rejected').reduce((s, p) => s + N(p.return_fee), 0);
    pend = `<p class="note">${SF.tab === 'driver' ? 'الطرود المسلّمة والمرفوضة اللي لسا ما انعملها كشف مع المندوب.' : SF.tab === 'merchant' ? 'المسلّم (بعد تسويته مع المندوب) والمرفوض اللي رجع للتاجر، ولسا ما انصرف.' : 'المرفوض والملغي اللي بالمستودع ولازم يرجع للتاجر.'}</p>` +
      table([{h: `<input type="checkbox" data-dchg="stAll" ${ch.length === list.length && list.length ? 'checked' : ''} aria-label="الكل">`, f: p => `<input type="checkbox" data-dchg="stPick" value="${p.id}" ${SF.picked.has(p.id) ? 'checked' : ''}>`},
        {h: 'رقم الطرد', f: p => p.number}, {h: SF.tab === 'driver' ? 'التاجر' : 'المستلم', f: p => esc(SF.tab === 'driver' ? mName(p.merchant_id) : p.receiver_name)}, {h: 'المنطقة', f: p => esc(zName(p.zone_id))},
        {h: 'الحالة', f: p => sp(p.status)}, {h: 'المبلغ', f: p => jd(p.status === 'delivered' ? (p.collected_amount ?? p.cod_amount) : SF.tab === 'returns' ? p.cod_amount : 0)},
        {h: SF.tab === 'driver' ? 'العمولة' : SF.tab === 'merchant' ? 'الرسوم' : 'السبب', f: p => SF.tab === 'driver' ? jd(p.driver_commission) : SF.tab === 'merchant' ? jd(p.status === 'delivered' ? p.delivery_fee : p.return_fee) : esc(p.last_note || '')},
        ...(SF.tab === 'merchant' ? [{h: 'الصافي', f: p => `<b>${jd(due(p))}</b>`}] : [])], list, 'ما في طرود معلّقة ✓') +
      `<div class="dl-stbox">${SF.tab === 'driver' ? `<span>المحصّل <b>${jd(cod)}</b></span><span>العمولة <b>${jd(comm)}</b></span><span class="big">المطلوب من المندوب <b>${jd(cod - comm)}</b></span>`
        : SF.tab === 'merchant' ? `<span>التحصيل <b>${jd(cod)}</b></span><span>الرسوم <b>${jd(fees)}</b></span><span class="big">المستحق للتاجر <b>${jd(ch.reduce((s, p) => s + due(p), 0))}</b></span>`
        : `<span class="big">عدد الرواجع <b>${ch.length}</b></span>`}
        <input class="inl" id="dlStNote" placeholder="ملاحظة على الكشف (اختياري)">${edit ? `<button class="btn pri" data-act="dlMkSt" ${ch.length ? '' : 'disabled'}>إنشاء الكشف (${ch.length})</button>` : ''}</div>`;
  }
  let hist = await db.q('dlv_statements', {eq: {kind: SF.tab}, order: ['id', false], limit: 500});
  // فلتر الكشوفات المحفوظة: الجهة والتاريخ
  const hp = [...new Map(hist.map(x => [(x.party_type || '') + ':' + x.party_id, partyName(x)])).entries()];
  hist = hist.filter(x => (!SF.hParty || (x.party_type || '') + ':' + x.party_id === SF.hParty)
    && (!SF.hFrom || new Date(x.created_at).toLocaleDateString('en-CA', {timeZone: 'Asia/Amman'}) >= SF.hFrom)
    && (!SF.hTo || new Date(x.created_at).toLocaleDateString('en-CA', {timeZone: 'Asia/Amman'}) <= SF.hTo));
  const hf = `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px"><select class="inl" data-dchg="hParty"><option value="">كل الجهات</option>${hp.map(([v, n]) => `<option value="${esc(v)}" ${v === SF.hParty ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
    <label class="dl-inl">من <input class="inl" type="date" data-dchg="hFrom" value="${esc(SF.hFrom)}"></label><label class="dl-inl">لـ <input class="inl" type="date" data-dchg="hTo" value="${esc(SF.hTo)}"></label>
    <small class="m">${hist.length} كشف · تحصيل ${jd(hist.reduce((a, x) => a + N(x.total_cod), 0))} · صافي ${jd(hist.reduce((a, x) => a + N(x.net), 0))}</small></div>`;
  return head('الكشوفات المالية', 'آخر اليوم: كشف تحصيل لكل مندوب، وبعدها كشف دفع للتاجر، وكشف رواجع للمرفوض') +
    `<div class="chips">${Object.entries(KINDS).map(([k, v]) => `<button class="chip ${SF.tab === k ? 'on' : ''}" data-act="dlStTab" data-id="${k}">${v}</button>`).join('')}</div>
    ${K2.includes(SF.tab) ? pend : `<div class="card"><div class="row"><label class="dl-inl">${SF.tab === 'driver' ? 'المندوب' : 'التاجر'} <select class="inl" data-dchg="stParty"><option value="">اختر…</option>${parties.map(x => `<option value="${x.id}" ${String(x.id) === SF.party ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${SF.tab === 'merchant' ? `<label class="ck"><input type="checkbox" data-dchg="stInc" ${SF.inc ? 'checked' : ''}><span>تضمين طرود لسا ما تسوّت مع المندوب</span></label>` : ''}</div>${pend}</div>`}
    <div class="card"><h2>الكشوفات السابقة — ${KINDS[SF.tab]}</h2>${hf}${stTable(hist)}</div>`;
};
function stTable(list) {
  return table([{h: '#', f: s => s.id}, {h: 'النوع', f: s => KINDS[s.kind]}, {h: 'الجهة', f: s => esc(partyName(s))},
    {h: 'طرود', f: s => (s.parcel_ids || []).length}, {h: 'التحصيل', f: s => jd(s.total_cod)}, {h: 'رسوم / عمولة', f: s => jd(s.kind === 'driver' ? s.total_commission : s.total_fees)},
    {h: 'الصافي', f: s => `<b>${jd(s.net)}</b>`}, {h: 'التاريخ', f: s => fmtDT(s.created_at)},
    {h: '', f: s => `<button class="btn sm" data-act="dlStPrint" data-id="${s.id}">🖨 طباعة</button> <button class="btn sm" data-act="dlStWa" data-id="${s.id}" title="بيجهّز الكشف PDF وبيفتح الواتساب اللي على الكمبيوتر، وإنت بتختار لمين">📤 واتساب</button>${isAdmin() ? ` <button class="btn sm ghost" data-act="dlDelSt" data-id="${s.id}">حذف</button>` : ''}`}], list, 'ما في كشوفات لسا');
}

/* ================= شاشة المندوب (موبايل) ================= */
let drvTab = 'todo';
V.dlvdrv = async () => {
  const all = await db.q('dlv_parcels', {in: {status: ['printed', 'ready', 'out', 'postponed', 'delivered', 'rejected']}, order: ['number', false], limit: 1000});
  const todo = all.filter(p => ['printed', 'ready', 'out', 'postponed'].includes(p.status));
  const t = today(), done = all.filter(p => ['delivered', 'rejected'].includes(p.status) && p.updated_at && new Date(p.updated_at).toLocaleDateString('en-CA', {timeZone: 'Asia/Amman'}) === t);
  const uns = all.filter(p => ['delivered', 'rejected'].includes(p.status) && !p.driver_settlement_id);
  const cash = uns.filter(p => p.status === 'delivered').reduce((s, p) => s + N(p.collected_amount ?? p.cod_amount), 0), comm = uns.reduce((s, p) => s + N(p.driver_commission), 0);
  const list = (drvTab === 'todo' ? todo : drvTab === 'done' ? done : uns).slice().sort((a, b) => (a.status === 'postponed') - (b.status === 'postponed') || zName(a.zone_id).localeCompare(zName(b.zone_id), 'ar'));
  return `<div class="dl-drv-sum"><div><span>معك كاش</span><b>${jd(cash)}</b></div><div><span>عمولتك</span><b>${jd(comm)}</b></div><div><span>للتسليم</span><b>${todo.length}</b></div></div>
    <div class="chips"><button class="chip ${drvTab === 'todo' ? 'on' : ''}" data-act="dlDrvTab" data-id="todo">مهامي (${todo.length})</button><button class="chip ${drvTab === 'done' ? 'on' : ''}" data-act="dlDrvTab" data-id="done">اليوم (${done.length})</button><button class="chip ${drvTab === 'cash' ? 'on' : ''}" data-act="dlDrvTab" data-id="cash">غير مسوّى (${uns.length})</button><button class="chip ${drvTab === 'map' ? 'on' : ''}" data-act="dlDrvTab" data-id="map">🗺 الخريطة</button></div>
    ${drvTab === 'map' ? (setTimeout(() => drawDrvMap(todo).catch(e => toast(e.message, true)), 30), `<div id="dlMap" class="dl-map card"></div><p class="note" id="dlMapNote">بيحمّل الخريطة…</p>`) : `<div class="dl-drv">${list.map(p => `<div class="dl-dc st-${p.status}">
      <div class="row" style="justify-content:space-between"><b>#${p.number}</b>${sp(p.status)}</div>
      <div class="dl-dn">${esc(p.receiver_name)}</div><div class="row">${handling(p, true)}</div><div class="dl-dz">📍 ${esc(zName(p.zone_id))}</div>${p.address ? `<div class="m">${esc(p.address)}</div>` : ''}
      ${p.notes ? `<div class="dl-dnote">📝 ${esc(p.notes)}</div>` : ''}
      ${p.last_note && p.status === 'postponed' ? `<div class="dl-dnote">${esc(p.last_note)}${p.postponed_to ? ' — ' + p.postponed_to : ''}</div>` : ''}
      <div class="row" style="justify-content:space-between"><small class="m">${esc(mName(p.merchant_id))} · ${esc(p.items || '')}</small><b class="dl-dcod">${jd(p.cod_amount)}</b></div>
      <div class="dl-da"><a class="btn" href="tel:${esc(p.receiver_phone)}">📞 اتصال</a><a class="btn" href="${waLink(p.receiver_phone)}" target="_blank" rel="noopener">💬 واتساب</a>
        <a class="btn" href="${p.location_url ? esc(p.location_url) : 'https://www.google.com/maps/search/' + encodeURIComponent(zName(p.zone_id) + ' ' + (p.address || ''))}" target="_blank" rel="noopener">🗺 الخريطة</a></div>
      ${drvTab === 'todo' ? `<div class="dl-da big">${['printed', 'ready'].includes(p.status) ? `<button class="btn pri" data-act="dlDrvAct" data-id="${p.id}" data-st="out">🚚 استلمته، بلّش التوصيل</button>`
        : `<button class="btn pri" data-act="dlDrvAct" data-id="${p.id}" data-st="delivered">✅ تم التسليم</button><button class="btn" data-act="dlDrvAct" data-id="${p.id}" data-st="postponed">⏸ تأجيل</button><button class="btn dng" data-act="dlDrvAct" data-id="${p.id}" data-st="rejected">↩ رفض</button>`}</div>` : ''}
    </div>`).join('') || '<div class="empty card">ما في طرود هون 👌</div>'}</div>`}`;
};

/* ===== خريطة طرود المندوب (تقريبية) =====
   الموقع: من رابط الموقع إذا فيه إحداثيات، وإلا نص المنطقة (بنجيبها مرة وحدة من OpenStreetMap وبنحفظها) */
function coordsFromUrl(u) {
  const m = String(u || '').match(/(?:@|q=|ll=|query=|destination=|!3d)(-?\d{1,2}\.\d+)(?:,|!4d)\s*(-?\d{1,3}\.\d+)/) || String(u || '').match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
const geoWait = ms => new Promise(r => setTimeout(r, ms));
async function zoneCoords(z) {
  if (!z) return null;
  if (z.lat != null) return [z.lat, z.lng];
  const q = (z.area === z.city ? z.city : `${z.area}, ${z.city}`) + ', الأردن';
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=jo&accept-language=ar&q=' + encodeURIComponent(q)).then(r => r.json());
    if (!r[0]) return null;
    z.lat = Number(r[0].lat); z.lng = Number(r[0].lon);
    db.rpc('dlv_zone_geo', {zid: z.id, plat: z.lat, plng: z.lng}).catch(() => {});
    return [z.lat, z.lng];
  } catch { return null; }
}
async function drawDrvMap(list) {
  const box = $('#dlMap'), note = $('#dlMapNote'); if (!box) return;
  if (!window.L) {
    const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
    if (!$('#lfCss')) { const l = document.createElement('link'); l.id = 'lfCss'; l.rel = 'stylesheet'; l.href = CDN + 'leaflet.min.css'; document.head.appendChild(l); }
    await loadScript(CDN + 'leaflet.min.js').catch(() => { throw new Error('ما قدرت أحمّل الخريطة، تأكد من الإنترنت'); });
  }
  const map = L.map(box, {zoomControl: true}).setView([31.95, 35.91], 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '© OpenStreetMap'}).addTo(map);
  if (!list.length) { note.textContent = 'ما في طرود للتسليم 👌'; return; }
  const pts = [], perZone = {}; let approx = 0, miss = 0, asked = 0;
  for (const p of list) {
    let c = coordsFromUrl(p.location_url), exact = !!c;
    if (!c) {
      const z = zObj(p.zone_id);
      if (z && z.lat == null) { if (asked++) await geoWait(1100); }   // OpenStreetMap: طلب وحدة بالثانية
      c = await zoneCoords(z);
      if (c) { const k = perZone[p.zone_id] = (perZone[p.zone_id] || 0) + 1; const a = k * 2.4; c = [c[0] + Math.sin(a) * 0.0025 * Math.sqrt(k), c[1] + Math.cos(a) * 0.0025 * Math.sqrt(k)]; approx++; }
    }
    if (!c) { miss++; continue; }
    if (!$('#dlMap')) return;   // المستخدم طلع من الصفحة
    const nav = p.location_url && exact ? p.location_url : `https://www.google.com/maps/dir/?api=1&destination=${c[0]},${c[1]}`;
    L.circleMarker(c, {radius: 9, weight: 2, color: '#fff', fillColor: p.status === 'postponed' ? '#b7791f' : exact ? '#1a7f37' : '#8a3a14', fillOpacity: .95}).addTo(map)
      .bindPopup(`<div dir="rtl" style="font-family:inherit;min-width:170px"><b>#${p.number} — ${esc(p.receiver_name)}</b><br>📍 ${esc(zName(p.zone_id))}${p.address ? '<br><small>' + esc(p.address) + '</small>' : ''}<br><b>${jd(p.cod_amount)}</b> ${sl(p.status)}${exact ? '' : '<br><small>📌 موقع تقريبي حسب المنطقة</small>'}<br>
        <a href="tel:${esc(p.receiver_phone)}">📞 اتصال</a> · <a href="${esc(nav)}" target="_blank" rel="noopener">🧭 خذني لهون</a></div>`);
    pts.push(c);
  }
  if (pts.length) map.fitBounds(pts, {padding: [30, 30], maxZoom: 14});
  note.innerHTML = `${pts.length} طرد على الخريطة. <span style="color:#1a7f37">●</span> موقع دقيق (من رابط الموقع) · <span style="color:#8a3a14">●</span> تقريبي حسب المنطقة · <span style="color:#b7791f">●</span> مؤجل` + (miss ? ` — ${miss} ما لقيتلهم مكان` : '');
}

/* ================= التجار ================= */
V.dlvmerch = async () => {
  const [ms, prices, accs] = await Promise.all([db.q('dlv_merchants', {order: ['name', true]}), db.q('dlv_merchant_prices'), db.q('dlv_accounts', {eq: {kind: 'merchant'}}).catch(() => [])]);
  D().merchants = ms;
  return head('التجار والأسعار', 'لكل تاجر سعر توصيل افتراضي، وسعر خاص لأي منطقة، ورسوم راجع. وفيك تعمله دخول خاص يشوف فيه طروده بس.', '<button class="btn pri" data-act="dlMerch">+ تاجر جديد</button>') +
    table([{h: 'التاجر', f: m => `<b>${esc(m.name)}</b><br><small class="m">${esc(m.owner_name || '')} <span dir="ltr">${esc(m.phone || '')}</span></small>`},
      {h: 'سعر التوصيل', f: m => m.default_fee != null ? jd(m.default_fee) : '<small class="m">حسب المنطقة</small>'}, {h: 'رسوم الراجع', f: m => jd(m.return_fee)},
      {h: 'أسعار خاصة', f: m => prices.filter(p => p.merchant_id === m.id).length + ' منطقة'}, {h: 'دخول', f: m => accs.some(a => a.merchant_id === m.id) ? pill('عنده دخول', 'good') : '<small class="m">—</small>'},
      {h: 'الحالة', f: m => pill(m.active ? 'فعّال' : 'موقوف', m.active ? 'good' : 'bad')},
      {h: '', f: m => `<button class="btn sm" data-act="dlPrices" data-id="${m.id}">💲 الأسعار</button> <button class="btn sm" data-act="dlMerch" data-id="${m.id}">تعديل</button> <button class="btn sm" data-act="dlApi" data-id="${m.id}">API</button> <button class="btn sm" data-act="dlLogin" data-id="m${m.id}">👤 دخول</button>`}], ms, 'أضف أول تاجر');
};
V.dlvdrivers = async () => {
  const [ds, accs] = await Promise.all([db.q('dlv_drivers', {order: ['name', true]}), db.q('dlv_accounts', {eq: {kind: 'driver'}}).catch(() => [])]);
  D().drivers = ds;
  return head('المناديب والعمولات', 'العمولة بتنحسب تلقائياً لما الطرد يصير «تم التوصيل» أو «رفض الاستلام». المندوب ما بيقدر يغيّر أي سعر أو مبلغ.', '<button class="btn pri" data-act="dlDrv">+ مندوب جديد</button>') +
    table([{h: 'المندوب', f: d => `<b>${esc(d.name)}</b><br><small class="m" dir="ltr">${esc(d.phone || '')}</small>`}, {h: 'المركبة', f: d => esc(d.vehicle || '—')},
      {h: 'العمولة', f: d => d.commission_type === 'percent' ? N(d.commission_value) + '% من أجرة التوصيل' : jd(d.commission_value) + ' لكل طرد'}, {h: 'عمولة الراجع', f: d => jd(d.rejected_commission)},
      {h: 'دخول', f: d => accs.some(a => a.driver_id === d.id) ? pill('عنده دخول', 'good') : '<small class="m">—</small>'}, {h: 'الحالة', f: d => pill(d.active ? 'فعّال' : 'موقوف', d.active ? 'good' : 'bad')},
      {h: '', f: d => `<button class="btn sm" data-act="dlDrv" data-id="${d.id}">تعديل</button> <button class="btn sm" data-act="dlLogin" data-id="d${d.id}">👤 دخول</button>`}], ds, 'أضف أول مندوب');
};
V.dlvzones = async () => {
  const zs = D().zones = await db.q('dlv_zones', {order: ['city', true], order2: ['area', true]});
  return head('المناطق', `${zs.length} منطقة بكل الأردن. السعر هون هو السعر العام، وبتقدر تعمل سعر خاص لكل تاجر من «التجار والأسعار».`,
      '<button class="btn" data-act="dlZones">+ مناطق دفعة وحدة</button><button class="btn pri" data-act="dlZone">+ منطقة</button>') +
    cityList().map(c => `<details class="card dl-city"><summary><b>${esc(c)}</b> <small class="m">${zs.filter(z => z.city === c).length} منطقة</small></summary>
      ${table([{h: 'المنطقة', f: z => esc(z.area)}, {h: 'السعر العام', f: z => `<input class="inl" type="number" step="any" style="width:90px" data-dchg="zprice" data-id="${z.id}" value="${N(z.default_price)}">`},
        {h: 'فعّالة', f: z => `<input type="checkbox" data-dchg="zact" data-id="${z.id}" ${z.active ? 'checked' : ''}>`}], zs.filter(z => z.city === c))}</details>`).join('');
};
V.dlvpartners = async () => {
  const ps = D().partners = await db.q('dlv_partners', {order: ['id', true]});
  const base = (window.SABER_CONFIG?.url || '') + '/functions/v1/partner-webhook';
  return head('ربط API بشركات توصيل', 'لما يكون عندك طرود لمنطقة ما بتغطيها: حددها من قائمة الطرود واضغط «إرسال لشركة (API)». الشركة بترجع تحدّث الحالة على رابط الـ Webhook.', '<button class="btn pri" data-act="dlPartner">+ شركة</button>') +
    table([{h: 'الشركة', f: p => `<b>${esc(p.name)}</b>`}, {h: 'رابط الإرسال', f: p => `<small dir="ltr">${esc(p.push_url || (p.kind === 'logestechs' ? 'apisv5.logestechs.com' : '—'))}</small>`, c: 'wrap'},
      {h: 'رابط تحديث الحالات', f: p => p.kind === 'logestechs' ? '<small class="m">بينبعت لحاله مع كل طرد ✓</small>' : `<small dir="ltr" class="brk">${esc(`${base}?partner=${p.id}&secret=${p.webhook_secret}`)}</small>`, c: 'wrap'},
      {h: 'النوع', f: p => p.kind === 'logestechs' ? pill('Logestechs', 'brand') : p.kind === 'manual' ? pill('يدوي (بدون API)', 'info') : pill('عام')},
      {h: 'أجرتها علينا', f: p => `${jd(p.fee)}${N(p.rejected_fee) ? `<br><small class="m">المرفوض ${jd(p.rejected_fee)}</small>` : ''}`},
      {h: 'جروب المتابعة', f: p => p.wa_group_id ? `<small>${esc(p.wa_group_name || p.wa_group_id)}</small>` : '<small class="m">جروب التوصيل الأساسي</small>'}, {h: 'الحالة', f: p => pill(p.active ? 'فعّالة' : 'موقوفة', p.active ? 'good' : '')},
      {h: '', f: p => `<button class="btn sm" data-act="dlPartner" data-id="${p.id}">تعديل</button>${p.kind === 'logestechs' ? ` <button class="btn sm" data-act="dlPartnerTest" data-id="${p.id}">🔎 فحص الاتصال</button>` : ''}`}], ps, 'ما في شركات مربوطة') +
    '<p class="note">إذا الشركة ما عندها API: اعملها بنوع «يدوي»، وحوّلها الطرود من قائمة الطرود بزر «تحويل لشركة توصيل (يدوي)»، وغيّر حالاتها بإيدك. وكل شركة إلها جروب واتساب بيتابع الطرود اللي معها.</p>';
};
V.dlvset = async () => {
  const s = D().set = (await db.q('dlv_settings', {eq: {id: 1}}))[0] || {};
  return head('إعدادات التوصيل', 'اسم الشركة على البوالص، مقاس البوليصة، والأسعار الافتراضية') + `<div class="card"><div class="fgrid">
    <label class="fld" for="ds_n"><span>اسم شركة التوصيل</span><input id="ds_n" value="${esc(s.company_name)}"></label>
    <label class="fld" for="ds_p"><span>هاتف الشركة</span><input id="ds_p" dir="ltr" value="${esc(s.company_phone)}"></label>
    <label class="fld wide" for="ds_l"><span>رابط اللوجو</span><input id="ds_l" dir="ltr" value="${esc(s.logo_url)}"></label>
    <label class="fld" for="ds_sz"><span>مقاس البوليصة الافتراضي</span><select id="ds_sz">${Object.entries(SIZES).map(([k, v]) => `<option value="${k}" ${k === s.label_size ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="fld" for="ds_f"><span>أجرة التوصيل الافتراضية</span><input id="ds_f" type="number" step="any" value="${N(s.default_fee)}"></label>
    <label class="fld" for="ds_r"><span>رسوم الراجع الافتراضية</span><input id="ds_r" type="number" step="any" value="${N(s.default_return_fee)}"></label>
    <label class="fld wide" for="ds_ft"><span>النص أسفل البوليصة</span><input id="ds_ft" value="${esc(s.label_footer ?? '')}"></label>
    <label class="fld" for="ds_h"><span>الطرد عالق بعد (ساعة)</span><input id="ds_h" type="number" value="${N(s.stuck_hours || 48)}"></label>
    ${SK.map(k => `<label class="fld" for="ds_st_${k}"><span>اسم حالة «${STS[k][0]}»</span><input id="ds_st_${k}" value="${esc(s.status_labels?.[k] || '')}" placeholder="${STS[k][0]}"></label>`).join('')}
  </div><div class="fact"><button class="btn pri" data-act="dlSaveSet">حفظ الإعدادات</button></div></div>`;
};

/* ================= الأزرار ================= */
const goList = (patch) => {
  const f = {...emptyF(), preset: dashF.preset, ...(dashF.merchant ? {merchant: [dashF.merchant]} : {}), ...patch};
  LS.mode = 'open'; dl().f = f; dl().page = 0; dl().group = ''; LS.sel.clear(); LS.allSel = false; K.ui.view = R() === 'merchant' ? 'dlvmparcels' : 'dlvparcels'; rer();
};
Object.assign(A, {
  dlGoF: id => goList(JSON.parse(id)),
  dlGoClosed: () => { LS.mode = 'closed'; LS.cl.f = {...emptyF(), preset: dashF.preset, ...(dashF.merchant ? {merchant: [dashF.merchant]} : {})}; LS.cl.page = 0; LS.sel.clear(); LS.allSel = false; K.ui.view = R() === 'merchant' ? 'dlvmclosed' : 'dlvclosed'; rer(); },
  dlNew: async () => { if (!ST.dlv.prices) await loadPrices(); parcelForm(null); },
  dlSync: async (id, el) => {
    const [p] = await db.q('dlv_parcels', {eq: {id}});
    if (!p?.partner_id || !p?.partner_ref) return toast('الطرد مش مبعوت لشركة توصيل', true);
    if (!confirm(`نبعت معلومات الطرد ${p.number} الحالية لشركة التوصيل (رقمهم ${p.partner_ref})؟`)) return;
    if (el) el.disabled = true;
    try {
      let r = await db.fn('partner-push', {partner_id: p.partner_id, parcel_ids: [p.id], action: 'sync', zone_changed: false}).catch(e => ({error: e.message || String(e)}));
      if (r?.error && /استلمت الطرد|بالمعالجة/.test(r.error)
          && confirm(`الشركة رفضت التعديل (الطرد ${p.partner_ref} عندهم بالمعالجة أو ملغي).\n\nإذا إنت لغيته عندهم بإيدك وبدك يطلع من جديد، اضغط «موافق» ومنبعته كطرد جديد برقم جديد.\nإذا الطرد لسا ماشي عندهم، اضغط «إلغاء» واتصل فيهم.`))
        r = await db.fn('partner-push', {partner_id: p.partner_id, parcel_ids: [p.id], action: 'sync', force_new: true});
      if (r?.error) throw new Error(r.error);
      toast(r.mode === 'recreated' ? `انبعت للشركة طرد جديد برقم ${r.ref} بدل ${r.old}. اطبع البوليصة من جديد 🖨️` : 'التعديل وصل لشركة التوصيل ✅');
      rer();
    } catch (x) { toast('⚠️ ما وصل للشركة: ' + K.arabicErr(x), true); } finally { if (el) el.disabled = false; }
  },
  dlEdit: async id => { closeM(); if (!ST.dlv.prices) await loadPrices(); const [p] = await db.q('dlv_parcels', {eq: {id}}); parcelForm(p); },
  dlInfo: id => parcelInfo(id),
  dlParse: () => quickParse($('#dlPaste')?.value),
  dlParseAI: async () => {
    const txt = $('#dlPaste')?.value; if (!String(txt || '').trim()) return toast('الصق الرسالة أول', true);
    const b = $('[data-act=dlParseAI]'); if (b) { b.disabled = true; b.textContent = '🤖 بيقرأ الرسالة…'; }
    try {
      const r = await db.fn('dlv-ai-parse', {text: txt});
      const local = parseOrder(txt, D().zones);
      // اللي ما لقاه الذكاء الاصطناعي بنكمّله من القراءة العادية
      fillParsed({...local, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== '')), zone: zObj(r.zone_id) || local.zone,
        flags: r.flags?.length ? r.flags : local.flags, inspection: r.inspection || local.inspection}, '🤖 ');
    } catch (e) { quickParse(txt); toast('الذكاء الاصطناعي ما زبط (' + e.message + ') — عبّيتها بالقراءة العادية، راجعها', true); }
    finally { if (b) { b.disabled = false; b.textContent = '🤖 عبّي بالذكاء الاصطناعي'; } }
  },
  dlCopy: () => { const p = ST.dlvLast; if (p) copyText([`طرد #${p.number}`, `${p.receiver_name} - ${p.receiver_phone}`, zName(p.zone_id) + (p.address ? '، ' + p.address : ''), `المطلوب: ${fmt(p.cod_amount)} د.أ`, p.items || ''].filter(Boolean).join('\n')); },
  dlDel: async (id, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟ اضغط مرة ثانية'; return; } await db.del('dlv_parcels', {id}); closeM(); toast('انحذف الطرد'); rer(); },
  dlStatus: async (id, b) => { closeM(); await changeStatus([N(id)], b.dataset.st); },
  dlPrint: id => printParcels([N(id)]),
  dlPrintSel: async () => printParcels(await selIds()),
  dlSt: k => { const f = dl().f; f.status = !k ? [] : f.status.includes(k) ? f.status.filter(x => x !== k) : [...f.status, k]; dl().page = 0; rer(); },
  dlAdv: () => { dl().adv = !dl().adv; rer(); },
  dlApply: () => { readAdv(); dl().page = 0; rer(); },
  dlClear: () => { dl().f = emptyF(); dl().page = 0; dl().group = ''; LS.sel.clear(); LS.allSel = false; rer(); },
  dlSaveF: () => { readAdv(); openForm('حفظ الفلتر', [{k: 'n', l: 'اسم الفلتر (مثلاً: مرفوض هالشهر)', req: 1, wide: 1}], null, v => { const all = lsGet('dlv-saved-filters') || {}; all[v.n] = dl().f; lsSet('dlv-saved-filters', all); toast('انحفظ الفلتر'); rer(); }); },
  dlDelF: () => { const all = lsGet('dlv-saved-filters') || {}; openForm('حذف فلتر محفوظ', [{k: 'n', l: 'الفلتر', t: 'select', opts: Object.keys(all), wide: 1}], null, v => { delete all[v.n]; lsSet('dlv-saved-filters', all); rer(); }, 'حذف'); },
  dlPage: p => { dl().page = Math.max(0, N(p)); rer(); window.scrollTo?.(0, 0); },
  dlSelAll: () => { LS.allSel = true; rer(); },
  dlSelNone: () => { LS.sel.clear(); LS.allSel = false; rer(); },
  dlDrill: k => {
    const st = dl(), f = st.f, by = st.group;
    if (/^(created|delivered)_(day|month)$/.test(by)) { f.df = by.startsWith('created') ? 'created_at' : 'delivered_at'; f.preset = 'custom';
      if (by.endsWith('day')) { f.from = f.to = k; } else { f.from = k + '-01'; f.to = monthEnd(k); } }
    else if (by === 'status') f.status = [k]; else if (by === 'city') f.city = [k]; else if (['merchant', 'driver', 'zone'].includes(by)) f[by] = [k || 'none'];
    st.group = ''; st.page = 0; rer();
  },
  dlExport: async () => {
    const ids = await selIds(); const tpls = [DEFAULT_TPL, ...(D().tpls || [])];
    openForm(`تصدير ${ids.length} طرد لملف Excel`, [{k: 't', l: 'القالب (شكل الملف)', t: 'select', opts: tpls.map((t, i) => [i, t.name]), wide: 1},
      ...(R() === 'staff' ? [{k: 'mark', l: 'علّم الطرود إنها انصدّرت', t: 'select', opts: [['1', 'نعم'], ['', 'لا']]}] : [])], null,
      async v => { await exportParcels(ids, tpls[N(v.t)], !!v.mark); LS.sel.clear(); LS.allSel = false; rer(); }, 'تصدير');
  },
  dlTpl: id => tplForm(id ? D().tpls.find(t => String(t.id) === String(id)) : null),
  dlTplDel: async (id, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟'; return; } await db.del('dlv_export_tpls', {id}); toast('انحذف القالب'); rer(); },
  dlScan: () => scanStation(),
  dlImport: () => importForm(),
  dlStTab: k => { SF.tab = k; SF.party = ''; SF.picked = null; SF.hParty = ''; rer(); },
  dlMkSt: async () => {
    const ids = [...(SF.picked || [])]; if (!ids.length) return;
    const st = await db.rpc('dlv_make_statement', {p_kind: SF.tab, p_party: N(SF.party), p_ids: ids, p_note: $('#dlStNote')?.value || null});
    toast('انعمل الكشف #' + st.id); SF.picked = null; await rer(); printStatement(st);
  },
  dlMkStDays: async days => {
    const [ty, id] = (SF.party || '').split(':'); if (ty !== 'p') return;
    const list = String(days).split(',').filter(Boolean);
    if (list.length > 1 && !confirm(`ينعمل ${list.length} كشف، كل يوم لحاله؟`)) return;
    const r = await db.rpc('dlv_send_by_day', {p_partner: N(id), p_days: list});
    const ids = r?.ids || []; toast(ids.length ? `انعمل ${ids.length} كشف ✅` : 'ما في طرود لهالأيام'); SF.picked = null; await rer();
    if (ids.length === 1) { const [st] = await db.q('dlv_statements', {eq: {id: ids[0]}}); if (st) printStatement(st); }
  },
  dlMkSt2: async () => {
    const ids = [...(SF.picked || [])]; if (!ids.length || !SF.party) return;
    const [ty, id] = SF.party.split(':');
    const st = await db.rpc('dlv_make_statement2', {p_kind: SF.tab, p_type: ty === 'd' ? 'driver' : 'partner', p_party: N(id), p_ids: ids, p_note: $('#dlStNote')?.value || null});
    toast('انعمل الكشف #' + st.id); SF.picked = null; await rer(); printStatement(st);
  },
  dlAssignPartner: async () => {
    const ids = await selIds(), ps = D().partners.filter(p => p.active && p.kind === 'manual');
    if (!ids.length) return;
    openForm(`تحويل ${ids.length} طرد لشركة توصيل`, [{k: 'p', l: 'الشركة', t: 'select', opts: ps.map(p => [p.id, `${p.name} (أجرتها ${N(p.fee)} د.أ)`]), wide: 1},
      {k: 'i', l: '', t: 'info', html: '<p class="note">الطرود بتصير «قيد التوصيل» معهم، وحالاتها بتغيّرها إنت (تم التسليم / راجع). بعدها من «الكشوفات المالية» ← «📤 إرسال» اطبع كشف الإرسال ووقّعه معهم.</p>'}], null, async v => {
      const n = await db.rpc('dlv_assign_partner', {ids, pid: N(v.p)});
      toast(`انحوّل ${n} طرد${ids.length - n ? ` — ${ids.length - n} ما انحوّلوا (طالعين أو مع شركة تانية)` : ''}`, ids.length - n > 0); LS.sel.clear(); LS.allSel = false; rer();
    }, 'تحويل');
  },
  dlHold: async () => {
    const ids = await selIds(); if (!ids.length) return;
    openForm(`⛔ مرفوض استلامه (${ids.length} طرد)`, [{k: 'on', l: 'شو بدك؟', t: 'select', wide: 1, opts: [['1', '⛔ علّمه «مرفوض استلامه» — الشركة خلّت الزبون يعاين بدون موافقتنا'], ['0', '✅ شيل العلامة (اتفقنا مع الشركة)']]},
      {k: 'note', l: 'ملاحظة (شو صار / شو اتفقتوا)', wide: 1}], {on: '1'}, async v => {
      const n = await db.rpc('dlv_return_hold', {ids, on_: v.on === '1', note: v.note || null});
      toast(`انحدّث ${n} طرد`); LS.sel.clear(); LS.allSel = false; rer();
    }, 'حفظ');
  },
  dlStPrint: async id => { const [st] = await db.q('dlv_statements', {eq: {id}}); if (st) printStatement(st); },
  dlStWa: async id => { const [st] = await db.q('dlv_statements', {eq: {id}}); if (st) await stShareWa(st); },
  dlDelSt: async (id, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟ الطرود بترجع معلّقة'; return; } await db.rpc('dlv_delete_statement', {p_id: N(id)}); toast('انحذف الكشف'); rer(); },
  dlDrvTab: k => { drvTab = k; rer(); },
  dlDrvAct: async (id, b) => {
    const s = b.dataset.st, [p] = await db.q('dlv_parcels', {eq: {id}});
    if (s === 'out') { await db.rpc('dlv_bulk', {ids: [N(id)], patch: {status: 'out', note: 'استلم المندوب الطرد'}}); toast('بالتوفيق 🚚'); return rer(); }
    if (s === 'delivered') return openForm(`تسليم #${p.number}`, [{k: 'i', l: 'تأكيد', t: 'info', html: `استلمت من الزبون <b>${jd(p.cod_amount)}</b> كاملين؟ إذا في أي فرق بالمبلغ لا تسلّم، واتصل بالإدارة.`}, {k: 'note', l: 'ملاحظة (اختياري)', wide: 1}], null,
      async v => { await db.rpc('dlv_bulk', {ids: [N(id)], patch: {status: 'delivered', note: v.note || 'تم التسليم'}}); toast('تم ✓'); rer(); }, 'تم التسليم');
    return openForm(`${sl(s)} — #${p.number}`, [{k: 'reason', l: 'السبب', t: 'select', opts: REASONS[s], wide: 1}, {k: 'note', l: 'ملاحظة', wide: 1}, ...(s === 'postponed' ? [{k: 'date', l: 'لأي يوم؟', t: 'date', def: addDays(today(), 1)}] : [])], null,
      async v => { await db.rpc('dlv_bulk', {ids: [N(id)], patch: {status: s, note: [v.reason, v.note].filter(Boolean).join(' — '), ...(s === 'postponed' ? {postponed_to: v.date || ''} : {})}}); toast('انحفظ'); rer(); }, 'تأكيد');
  },
  dlMerch: id => {
    const m = id ? byId(D().merchants, id) : null;
    openForm(m ? 'تعديل ' + m.name : 'تاجر جديد', [{k: 'name', l: 'اسم المتجر', req: 1}, {k: 'owner_name', l: 'اسم المسؤول'}, {k: 'phone', l: 'الموبايل'}, {k: 'address', l: 'العنوان', wide: 1},
      {k: 'default_fee', l: 'سعر التوصيل الافتراضي (فاضي = حسب المنطقة)', t: 'number'}, {k: 'return_fee', l: 'رسوم الراجع', t: 'number', def: N(D().set.default_return_fee)},
      {k: 'default_inspection', l: 'المعاينة الافتراضية لطروده', t: 'select', opts: Object.entries(INSP)},
      {k: 'active', l: 'الحالة', t: 'select', opts: [['true', 'فعّال'], ['false', 'موقوف']]}, {k: 'notes', l: 'ملاحظات', t: 'textarea'}],
      m ? {...m, active: String(m.active)} : {active: 'true', default_inspection: 'view'}, async v => {
        const row = {name: v.name, owner_name: v.owner_name || null, phone: v.phone || null, address: v.address || null, default_fee: v.default_fee, return_fee: N(v.return_fee), active: v.active === 'true', notes: v.notes || null, default_inspection: v.default_inspection || 'view'};
        if (m) await db.upd('dlv_merchants', {id: m.id}, row); else await db.ins('dlv_merchants', row);
        await loadRefs(); toast('انحفظ'); rer();
      });
  },
  dlApi: async id => {
    const [m] = await db.q('dlv_merchants', {eq: {id}}); const url = (window.SABER_CONFIG?.url || '') + '/functions/v1/api-parcels';
    openInfo('ربط متجر ' + m.name + ' (API)', `<p class="note">التاجر (أو موقعه أو شوبيفاي) بيبعت الطلبات تلقائياً وبتدخل «قيد المراجعة».</p>
      <div class="kv"><span>الرابط</span><b dir="ltr" class="brk">${esc(url)}</b></div><div class="kv"><span>المفتاح (x-api-key)</span><b dir="ltr" class="brk">${esc(m.api_key || '')}</b></div>
      <pre class="pre" dir="ltr">POST ${esc(url)}\nx-api-key: ${esc(m.api_key || '')}\n\n{"receiver_name":"أحمد","receiver_phone":"0791234567","city":"عمان","area":"خلدا","address":"...","cod_amount":25,"items":"ملابس","ref_no":"ORDER-55"}</pre>
      <div class="row"><button class="btn sm" type="button" data-act="dlCopyTxt" data-id="${esc(m.api_key || '')}">انسخ المفتاح</button></div>`);
  },
  dlCopyTxt: t => copyText(t),
  dlPrices: async id => {
    const m = byId(D().merchants, id); const rows = await db.q('dlv_merchant_prices', {eq: {merchant_id: m.id}});
    const mp = Object.fromEntries(rows.map(r => [r.zone_id, r.price]));
    $('#mtitle').textContent = 'أسعار التوصيل — ' + m.name;
    $('#mform').innerHTML = `<p class="note">فاضي = بيستخدم ${m.default_fee != null ? 'سعر التاجر الافتراضي (' + jd(m.default_fee) + ')' : 'السعر العام للمنطقة'}.</p>
      <div class="row" style="margin:8px 0"><select class="inl" id="pr_c"><option value="">عبّي مدينة كاملة…</option>${cityList().map(c => `<option>${esc(c)}</option>`).join('')}</select><input class="inl" id="pr_v" type="number" step="any" placeholder="السعر" style="width:90px"><button class="btn sm" type="button" data-act="dlPrFill">تطبيق</button></div>
      <div class="tw" style="max-height:52vh;overflow:auto"><table><thead><tr><th>المدينة</th><th>المنطقة</th><th>السعر العام</th><th>سعر ${esc(m.name)}</th></tr></thead><tbody>${D().zones.filter(z => z.active).map(z => `<tr><td>${esc(z.city)}</td><td>${esc(z.area)}</td><td><small class="m">${fmt(z.default_price)}</small></td><td><input class="inl" type="number" step="any" style="width:90px" data-pz="${z.id}" data-city="${esc(z.city)}" value="${mp[z.id] ?? ''}"></td></tr>`).join('')}</tbody></table></div>
      <p class="lerr" id="ferr"></p><div class="fact"><button class="btn pri" type="submit" id="fsave">حفظ الأسعار</button><button class="btn" type="button" data-act="closeM">إلغاء</button></div>`;
    $('#mform').oninput = null;
    $('#mform').onsubmit = async e => {
      e.preventDefault(); $('#fsave').disabled = true;
      try {
        const up = [], delIds = [];
        $$('[data-pz]').forEach(i => { const z = N(i.dataset.pz), v = i.value.trim(), old = mp[z]; if (v === '' && old != null) delIds.push(z); else if (v !== '' && String(old ?? '') !== v) up.push({merchant_id: m.id, zone_id: z, price: N(v)}); });
        for (const z of delIds) await db.del('dlv_merchant_prices', {merchant_id: m.id, zone_id: z}, true);
        for (let i = 0; i < up.length; i += 200) { const chunk = up.slice(i, i + 200); for (const r of chunk) { if (mp[r.zone_id] != null) await db.upd('dlv_merchant_prices', {merchant_id: m.id, zone_id: r.zone_id}, {price: r.price}); else await db.ins('dlv_merchant_prices', r); } }
        ST.dlv.prices = null; closeM(true); toast(`انحفظت الأسعار (${up.length} تعديل، ${delIds.length} حذف)`); rer();
      } catch (x) { $('#ferr').textContent = K.arabicErr(x); $('#fsave').disabled = false; }
    };
    $('#modal').hidden = false;
  },
  dlPrFill: () => { const c = $('#pr_c').value, v = $('#pr_v').value; if (!c) return; $$('[data-pz]').forEach(i => { if (i.dataset.city === c) i.value = v; }); },
  dlDrv: async id => {
    const d = id ? byId(D().drivers, id) : null;
    const gs = await waGroups();
    openForm(d ? 'تعديل ' + d.name : 'مندوب جديد', [{k: 'name', l: 'الاسم', req: 1}, {k: 'phone', l: 'الموبايل'}, {k: 'vehicle', l: 'المركبة'},
      {k: 'commission_type', l: 'نوع العمولة', t: 'select', opts: [['fixed', 'مبلغ ثابت لكل طرد مسلّم'], ['percent', 'نسبة % من أجرة التوصيل']]},
      {k: 'commission_value', l: 'قيمة العمولة', t: 'number', def: 1}, {k: 'rejected_commission', l: 'عمولة الطرد المرفوض', t: 'number', def: 0},
      {k: 'active', l: 'الحالة', t: 'select', opts: [['true', 'فعّال'], ['false', 'موقوف']]},
      {k: 'wa', l: 'متابعة الطرود اللي معه على واتساب', t: 'select', wide: 1, opts: [['', '— جروب التوصيل الأساسي —'], ['phone', '📱 رقم المندوب نفسه (محادثة خاصة)'], ...gs.map(g => [g.id, g.name])]}],
      d ? {...d, active: String(d.active), wa: d.wa_group_id ? (d.wa_group_id.endsWith('@g.us') ? d.wa_group_id : 'phone') : ''} : {active: 'true', commission_type: 'fixed'}, async v => {
        const pj = waJid(v.phone);
        if (v.wa === 'phone' && !pj) return 'رقم المندوب لازم يكون أردني صحيح (07…) عشان البوت يبعتله';
        const g = gs.find(x => x.id === v.wa);
        const row = {name: v.name, phone: v.phone || null, vehicle: v.vehicle || null, commission_type: v.commission_type, commission_value: N(v.commission_value), rejected_commission: N(v.rejected_commission), active: v.active === 'true',
          wa_group_id: v.wa === 'phone' ? pj : (v.wa || null), wa_group_name: v.wa === 'phone' ? 'رقم ' + v.name : (g?.name || null)};
        if (d) await db.upd('dlv_drivers', {id: d.id}, row); else await db.ins('dlv_drivers', row);
        await loadRefs(); toast('انحفظ'); rer();
      });
  },
  dlLogin: id => {
    const kind = id[0] === 'm' ? 'merchant' : 'driver', ref = N(id.slice(1)), x = kind === 'merchant' ? byId(D().merchants, ref) : byId(D().drivers, ref);
    openForm(`دخول خاص ${kind === 'merchant' ? 'للتاجر' : 'للمندوب'} ${x?.name || ''}`, [{k: 'name', l: 'الاسم', def: x?.owner_name || x?.name, req: 1}, {k: 'email', l: 'الإيميل (اسم الدخول)', t: 'email', req: 1},
      {k: 'pw', l: 'كلمة السر (6 أحرف على الأقل)', req: 1}, {k: 'i', l: '', t: 'info', html: kind === 'merchant' ? 'التاجر بيشوف طروده وكشوفاته بس، وبيضيف طرود جديدة. ما بيقدر يشوف أي تاجر ثاني.' : 'المندوب بيشوف الطرود المعيّنة إله بس، وبيغيّر حالتها من موبايله. ما بيقدر يغيّر أي سعر.'}], null,
      async v => {
        if (v.pw.length < 6) return 'كلمة السر لازم 6 أحرف على الأقل';
        let linked = false;
        try {
          const uid = await db.createUser(v.email.toLowerCase(), v.pw, v.name);
          await db.rpc('dlv_link_account', {uid, p_kind: kind, ref, p_name: v.name});
        } catch (e) {
          // الإيميل مسجّل قبل (مثلاً انعمل من صفحة المستخدمين): بنربطه هو بدل ما نعمل حساب جديد
          if (!/registered|exists|already|مسجل|موجود|مستخدم/i.test(e.message || '')) throw e;
          await db.rpc('dlv_link_by_email', {p_email: v.email, p_kind: kind, ref, p_name: v.name}); linked = true;
        }
        if (linked) { toast('الإيميل كان مسجّل قبل، فربطته بهالحساب. كلمة السر ضلت القديمة'); return rer(); }
        copyText(`رابط الدخول: ${location.href.split(/[?#]/)[0]}\nالإيميل: ${v.email}\nكلمة السر: ${v.pw}`);
        toast('انعمل الحساب وانسخت بيانات الدخول. ابعتها إله'); rer();
      }, 'إنشاء الحساب');
  },
  dlZone: () => openForm('منطقة جديدة', [{k: 'city', l: 'المدينة', req: 1}, {k: 'area', l: 'المنطقة', req: 1}, {k: 'price', l: 'السعر العام', t: 'number', def: N(D().set.default_fee) || 3}], null,
    async v => { await db.ins('dlv_zones', {city: v.city, area: v.area, default_price: N(v.price)}); await loadRefs(); toast('انضافت المنطقة'); rer(); }),
  dlZones: () => openForm('إضافة مناطق دفعة وحدة', [{k: 't', l: 'كل سطر: المدينة، المنطقة، السعر', t: 'textarea', rows: 10, ph: 'عمان، شفا بدران، 2.5\nالزرقاء، حي معصوم، 3'}], null, async v => {
    let n = 0; for (const line of String(v.t || '').split('\n')) { const [c, a, p] = line.split(/[،,\t]/).map(s => s?.trim()); if (!c || !a || D().zones.some(z => z.city === c && z.area === a)) continue; await db.ins('dlv_zones', {city: c, area: a, default_price: N(p || D().set.default_fee || 3)}); n++; }
    await loadRefs(); toast(`انضاف ${n} منطقة`); rer(); }),
  dlPartner: async id => {
    const p = id ? D().partners.find(x => String(x.id) === String(id)) : null;
    const gs = await waGroups();
    const tpl = {reference: '{{number}}', customer_name: '{{receiver_name}}', customer_phone: '{{receiver_phone}}', city: '{{city}}', area: '{{area}}', address: '{{address}}', cod: '{{cod_amount}}', notes: '{{notes}}'};
    openForm(p ? 'تعديل ' + p.name : 'شركة توصيل شريكة', [{k: 'name', l: 'اسم الشركة', req: 1},
      {k: 'kind', l: 'نوع الربط', t: 'select', opts: [['logestechs', 'Logestechs / Trax (ربط جاهز)'], ['generic', 'شركة ثانية (قالب حقول)'], ['manual', 'يدوي — بدون API (منحوّلها الطرود ومنغيّر حالاتها بإيدنا)']]},
      {k: 'fee', l: 'أجرتها علينا لكل طرد مسلّم (كتاجر)', t: 'number', def: 2}, {k: 'rejected_fee', l: 'أجرتها على الطرد المرفوض', t: 'number', def: 0},
      {k: 'wa', l: 'جروب واتساب المتابعة (البوت بيبعتلهم وبيقرأ ردودهم عن طرودهم)', t: 'select', wide: 1, opts: [['', '— جروب التوصيل الأساسي —'], ...gs.map(g => [g.id, g.name])]},
      {k: 'active', l: 'الحالة', t: 'select', opts: [['true', 'فعّالة'], ['false', 'موقوفة']]},
      {k: 'api_key', l: 'مفتاح الـ API تبعهم (X-API-Key)', wide: 1, hint: 'بتنسخه من حسابك عندهم وبتلصقه هون. ما بيشوفه غير المدير.'},
      {k: 'push_url', l: 'الرابط (فاضي = الافتراضي)', wide: 1, hint: 'Logestechs: فاضي = https://apisv5.logestechs.com/api'},
      {k: 'addr_map', l: 'أسماء المدن والمناطق عندهم (اختياري) — كل سطر «اسمنا = اسمهم»', t: 'textarea', rows: 4, ph: 'البلقاء = السلط\nعمان - الجيزة = الجيزة'},
      {k: 'auth_header', l: 'اسم هيدر المفتاح (للشركات الثانية)', def: 'Authorization'},
      {k: 'body', l: 'قالب الحقول JSON (للشركات الثانية)', t: 'textarea', rows: 5},
      {k: 'map', l: 'تحويل حالاتهم لحالاتنا JSON (اختياري)', t: 'textarea', rows: 3,
        hint: 'Logestechs: الحالات بتتحوّل لحالها (تم التسليم، مؤجل، راجع، ملغي…). حالاتنا: ' + SK.map(k => k + ' = ' + sl(k)).join(' · ')}],
      {...(p || {}), kind: p?.kind || 'logestechs', active: String(p ? p.active : true), fee: p?.fee ?? 2, rejected_fee: p?.rejected_fee ?? 0, wa: p?.wa_group_id || '', body: JSON.stringify(p?.body_template || tpl, null, 2), map: JSON.stringify(p?.status_map || {}, null, 2),
        addr_map: Object.entries(p?.addr_map || {}).map(([a, b]) => a + ' = ' + b).join('\n')},
      async v => {
        let body, map; try { body = JSON.parse(v.body || '{}'); map = JSON.parse(v.map || '{}'); } catch (e) { return 'صيغة JSON غير صحيحة'; }
        const addr = {}; String(v.addr_map || '').split('\n').forEach(l => { const [a, b] = l.split('='); if (a?.trim() && b?.trim()) addr[a.trim()] = b.trim(); });
        if (v.kind === 'logestechs' && !v.api_key) return 'حط مفتاح الـ API';
        const g = gs.find(x => x.id === v.wa);
        const row = {name: v.name, kind: v.kind, active: v.active === 'true', fee: N(v.fee), rejected_fee: N(v.rejected_fee), wa_group_id: v.wa || null, wa_group_name: g?.name || null, push_url: v.push_url || null, auth_header: v.auth_header || 'Authorization', api_key: v.api_key || null, body_template: body, status_map: map, addr_map: addr};
        if (p) await db.upd('dlv_partners', {id: p.id}, row); else await db.ins('dlv_partners', row);
        await loadRefs(); toast(v.kind === 'manual' ? 'انحفظت الشركة' : 'انحفظ. اضغط «فحص الاتصال» لتتأكد إن المفتاح شغال'); rer();
      });
  },
  dlPartnerTest: async id => {
    const r = await db.fn('partner-push', {partner_id: N(id), action: 'cities'});
    const theirs = r.cities || [], names = new Set(theirs.flatMap(c => [c.ar, c.name, c.en].filter(Boolean).map(nzA)));
    const p = D().partners.find(x => String(x.id) === String(id)), map = p?.addr_map || {};
    const ours = cityList().map(c => ({c, to: map[c] || c})).map(x => ({...x, ok: names.has(nzA(x.to))}));
    openInfo('✅ الاتصال شغال — المدن عندهم', `<p class="note">لقيت <b>${theirs.length}</b> مدينة معرّفة بحسابك عندهم. المحافظات اللي ما إلها اسم مطابق، اكتب اسمها عندهم بخانة «أسماء المدن والمناطق عندهم» بتعديل الشركة.</p>
      ${table([{h: 'عنا', f: x => esc(x.c)}, {h: 'بينبعت لهم', f: x => esc(x.to)}, {h: '', f: x => x.ok ? pill('مطابق ✓', 'good') : pill('مش موجود عندهم', 'bad')}], ours)}
      <h3 style="margin:12px 0 6px">أسماء المدن عندهم</h3><p class="note">${theirs.map(c => esc(c.ar || c.name) + (c.region ? ` <small class="m">(${esc(c.region)})</small>` : '')).join('، ') || '—'}</p>`);
  },
  dlPartnerSend: async () => {
    const ids = await selIds(), ps = D().partners.filter(p => p.active);
    openForm(`إرسال ${ids.length} طرد لشركة`, [{k: 'p', l: 'الشركة', t: 'select', opts: ps.map(p => [p.id, p.name]), wide: 1}], null, async v => {
      const r = await db.fn('partner-push', {partner_id: N(v.p), parcel_ids: ids});
      toast(`انبعت ${r.ok} وصارت «قيد التوصيل» — فشل ${r.failed?.length || 0}`, !!r.failed?.length); rer();
      if (r.failed?.length) openInfo('طرود ما انبعتت', `<p class="note">${r.failed.map(f => `<b>${esc(f.number)}</b>: ${esc(f.error)}`).join('<br>')}</p>`);
    }, 'إرسال');
  },
  dlSaveSet: async () => {
    const labels = {}; SK.forEach(k => { const v = $('#ds_st_' + k).value.trim(); if (v) labels[k] = v; });
    await db.upd('dlv_settings', {id: 1}, {company_name: $('#ds_n').value.trim() || 'صابر للتوصيل', company_phone: $('#ds_p').value.trim() || null, logo_url: $('#ds_l').value.trim() || null,
      label_size: $('#ds_sz').value, default_fee: N($('#ds_f').value), default_return_fee: N($('#ds_r').value), stuck_hours: N($('#ds_h').value) || 48,
      status_labels: labels, label_footer: $('#ds_ft').value.trim() || null});
    await loadRefs(); toast('انحفظت الإعدادات'); rer();
  }
});
// أزرار عامة لازم تشتغل للتاجر والمندوب كمان (الحماية من قاعدة البيانات)
['dlNew', 'dlEdit', 'dlInfo', 'dlPrint', 'dlPrintSel', 'dlExport', 'dlDrvAct', 'dlDrvTab', 'dlStPrint', 'dlStWa'].forEach(a => delete ACT_SEC[a]);

/* ================= محطة الباركود ================= */
function scanStation() {
  const got = [];
  $('#mtitle').textContent = 'قراءة بالباركود — تغيير جماعي';
  $('#mform').innerHTML = `<div class="fgrid"><label class="fld" for="sc_st"><span>الإجراء</span><select id="sc_st">${SK.map(k => `<option value="${k}" ${k === 'ready' ? 'selected' : ''}>${sl(k)}</option>`).join('')}<option value="">تعيين مندوب بس</option><option value="wh">📥 رجع للمستودع (استلام راجع + كشف)</option></select></label>
    <label class="fld" for="sc_d"><span>المندوب</span><select id="sc_d"><option value="">— بدون تغيير —</option>${D().drivers.filter(d => d.active).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label></div>
    <input id="sc_in" class="dl-scan" placeholder="امسح الباركود أو اكتب رقم الطرد (رقمنا أو رقم الشركة) واضغط Enter" autocomplete="off">
    <div id="sc_list" class="dl-scl"></div><p class="lerr" id="ferr"></p>
    <div class="fact"><button class="btn pri" type="submit" id="fsave">تطبيق على الكل</button><button class="btn" type="button" data-act="closeM">إغلاق</button></div>`;
  const draw = () => { $('#sc_list').innerHTML = got.map((p, i) => `<div>${p.number} · ${esc(p.receiver_name)} · ${esc(zName(p.zone_id))} ${sp(p.status)}</div>`).reverse().join(''); $('#fsave').textContent = `تطبيق على ${got.length}`; };
  $('#sc_in').addEventListener('keydown', async e => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const code = e.target.value.trim().replace(/\s+/g, ''); e.target.value = ''; if (!code) return;
    if (got.some(p => String(p.number) === code || p.partner_ref === code)) { beep(0); return toast('ممسوح قبل: ' + code, true); }
    // بيقبل رقمنا أو رقم الشركة الشريكة (المطبوع على البوليصة)
    let [p] = /^\d{1,9}$/.test(code) ? await db.q('dlv_parcels', {eq: {number: code}}).catch(() => []) : [];
    if (!p) [p] = await db.q('dlv_parcels', {eq: {partner_ref: code}}).catch(() => []);
    if (!p) { beep(0); return toast('ما لقيت طرد ' + code, true); }
    // «جاهز» بس للطرود المطبوعة: أي حالة ثانية غلط (ملغي، تعدّل وبده طباعة، لسا ما انطبع…)
    const act = $('#sc_st').value;
    if (act === 'ready' && p.status !== 'printed') { beep(0); return toast(`⛔ الطرد ${p.number} حالته «${sl(p.status)}»${p.status === 'edited' && /^❌/.test(p.last_note || '') ? ' — ❌ ملغي، اسحبه وما تبعته' : p.status === 'edited' ? ' — تعدّل، اطبعه من جديد' : p.status === 'cancelled' ? ' — ملغي، شيله' : p.status === 'ready' ? ' — جاهز أصلاً' : ''}`, true); }
    if (act === 'wh') {   // استلام راجع: «مرفوض استلامه» ممنوع، والمسلّم أو المستلم قبل غلط
      if (p.return_hold) { beep(0); return toast(`⛔ الطرد ${p.number} «مرفوض استلامه» — لا تستلمه، رجّعه للشركة`, true); }
      if (p.recv_statement_id) { beep(0); return toast(`⛔ الطرد ${p.number} مستلم بالمستودع قبل (كشف #${p.recv_statement_id})`, true); }
      if (!['out', 'postponed', 'rejected', 'cancelled'].includes(p.status)) { beep(0); return toast(`⛔ الطرد ${p.number} حالته «${sl(p.status)}» — مش راجع`, true); }
      got.push(p); beep(1); return draw();
    }
    if (p.status === 'cancelled' && act !== 'cancelled') { beep(0); return toast(`⛔ الطرد ${p.number} ملغي`, true); }
    got.push(p); beep(1); draw();
  });
  $('#mform').oninput = null;
  $('#mform').onsubmit = async e => {
    e.preventDefault(); if (!got.length) return;
    const st = $('#sc_st').value, d = $('#sc_d').value, ids = got.map(p => p.id);
    if (st === 'wh') {
      try {
        const r = await db.rpc('dlv_wh_receive', {ids, p_note: null}); closeM(true);
        const sk = r.skipped || [];
        toast(`📥 انستلم ${got.length - sk.length} راجع بالمستودع — ${(r.statements || []).length} كشف${sk.length ? ` — ما انستلم ${sk.length}` : ''}`, !!sk.length);
        rer();
        for (const id of r.statements || []) { const [x] = await db.q('dlv_statements', {eq: {id}}); if (x) { await printStatement(x); break; } }
        if ((r.statements || []).length > 1) toast('في أكثر من كشف (لكل شركة/مندوب كشف): الباقي بتلاقيه بالكشوفات المالية ← 📥 استلام رواجع');
      } catch (x) { $('#ferr').textContent = K.arabicErr(x); }
      return;
    }
    if (st === 'out' && !d && got.some(p => !p.driver_id)) { $('#ferr').textContent = 'في طرود بدون مندوب. اختار المندوب'; return; }
    try {
      const patch = {}; if (st) patch.status = st; if (d) patch.driver_id = d; patch.note = st ? sl(st) + ' (باركود)' : 'تعيين ' + dName(d);
      const n = await db.rpc('dlv_bulk', {ids, patch}); closeM(true);
      let left = '';
      if (st === 'ready') { const rest = await db.q('dlv_parcels', {eq: {status: 'printed'}, select: 'id', limit: 1000}).catch(() => []); if (rest.length) left = ` — ضايل ${rest.length} طرد «${sl('printed')}» ما انمسح (فلتر الحالة بيوريك ياهم)`; }
      toast(`انحدّث ${n} طرد${left}`); rer();
    } catch (x) { $('#ferr').textContent = K.arabicErr(x); }
  };
  $('#modal').hidden = false; setTimeout(() => $('#sc_in').focus(), 40);
}
// صوت المسح: نجاح = «بيب» عالي وواضح، غلط = نغمة إيرور ثلاث مرات
let AC = null;
function beep(ok) {
  try {
    AC = AC || new AudioContext(); if (AC.state === 'suspended') AC.resume();
    const t0 = AC.currentTime, tone = (f, a, b, type) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0 + a); g.gain.exponentialRampToValueAtTime(1, t0 + a + .01); g.gain.setValueAtTime(1, t0 + b - .02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + b); o.connect(g).connect(AC.destination); o.start(t0 + a); o.stop(t0 + b + .02); };
    if (ok) { tone(1568, 0, .09, 'square'); tone(2093, .1, .22, 'square'); }
    else { [0, .22, .44].forEach(a => tone(180, a, a + .18, 'sawtooth')); try { navigator.vibrate?.([200, 80, 200, 80, 200]); } catch (e) {} }
  } catch (e) {}
}

/* ================= استيراد من Excel + نموذج الرفع ================= */
const nk = v => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\(.*?\)/g, '').replace(/[\s_\-*:]+/g, '').trim();
const yes = v => /^(نعم|اه|ايوه|yes|y|1|true|✓|✔|x)$/i.test(String(v ?? '').trim());
const inspOf = v => { const t = nk(v); return !t ? null : /ممنوع|بدون|لا/.test(t) ? 'forbidden' : /فتح|تجربه|تجريب/.test(t) ? 'open' : 'view'; };
const servOf = v => { const t = nk(v); return /مستعجل|سريع/.test(t) ? 'express' : /تبديل|استبدال/.test(t) ? 'exchange' : 'normal'; };
async function downloadTemplate() {
  await loadScript('vendor/xlsx.full.min.js');
  const X = window.XLSX, wb = X.utils.book_new(); wb.Workbook = {Views: [{RTL: true}]};
  const amman = D().zones.find(z => z.city === 'عمان' && z.area === 'البيادر') || D().zones.find(z => z.city === 'عمان' && z.active && !isGov(z));
  const ex = [['محمد حمدان', '0781628700', '', 'عمان', amman?.area || 'البيادر', 'إشارة الصناعة، عمارة 5', 21, 'فرشاة ون ستيب', 3, 'يسمح بالمعاينة', 'لا', 'لا', 'لا', 'عادي', '', 'ORD-1001', ''],
    ['سارة أحمد', '0791234567', '0771112233', 'إربد', 'إربد', 'الحي الشرقي، قرب مسجد...', 35, 'عطر', 1, 'ممنوع المعاينة', 'نعم', 'لا', 'نعم', 'مستعجل', 'اتصل قبل بساعة', 'ORD-1002', '']];
  const ws = X.utils.aoa_to_sheet([UP_COLS.map(c => c[1]), ...ex]); ws['!cols'] = UP_COLS.map(c => ({wch: Math.max(12, c[1].length + 4)}));
  X.utils.book_append_sheet(wb, ws, 'الطرود');
  const zs = X.utils.aoa_to_sheet([['المحافظة', 'المنطقة'], ...D().zones.filter(z => z.active).map(z => [z.city, z.area])]); zs['!cols'] = [{wch: 14}, {wch: 26}];
  X.utils.book_append_sheet(wb, zs, 'المناطق المعتمدة');
  const help = [['طريقة تعبئة نموذج الطرود'], [''], ['• امسح السطرين المثال واكتب طرودك، كل طرد بسطر.'], ['• الحقول الإجبارية: اسم المستلم، الموبايل، المحافظة، التحصيل.'],
    ['• عمان: اكتب المنطقة بنفس الاسم الموجود بشيت «المناطق المعتمدة».'], ['• باقي المحافظات: اكتب اسم المحافظة بخانة المحافظة والمنطقة، وانتبه تكتب العنوان بالتفصيل.'],
    ['• التحصيل: المبلغ الكامل اللي بيدفعه الزبون شامل التوصيل.'], ['• المعاينة: يسمح بالمعاينة / ممنوع المعاينة / يسمح بالفتح والتجربة (فاضي = يسمح بالمعاينة).'],
    ['• قابل للكسر / قابل للتلف / سوائل: نعم أو لا.'], ['• نوع الخدمة: عادي / مستعجل / تبديل.'], ['• ترتيب الأعمدة مش مهم، المهم اسم العمود يضل زي ما هو.']];
  const hs = X.utils.aoa_to_sheet(help); hs['!cols'] = [{wch: 95}]; X.utils.book_append_sheet(wb, hs, 'تعليمات');
  X.writeFile(wb, 'نموذج-رفع-الطرود.xlsx');
}
function rowFromSheet(r, map) {
  const g = k => map[k] != null ? String(r[map[k]] ?? '').trim() : '';
  if (!g('receiver_name') && !g('receiver_phone')) return null;           // سطر مجموع أو فاضي: بيتجاهله بهدوء
  const city = g('city'), area = g('area'), addrIn = g('address');
  const cityZ = D().zones.find(z => isGov(z) && nk(z.city) === nk(city));
  let warn = '';
  let z = (area && nk(area) !== nk(city) ? D().zones.find(z => nk(z.area) === nk(area) && (!city || nk(z.city) === nk(city))) || D().zones.find(z => !isGov(z) && nk(z.area) === nk(area)) : null)
    || (nk(city) === nk('عمان') || !city ? zoneInText(area + ' ' + addrIn, 'عمان') : null)   // المنطقة مكتوبة جوا العنوان
    || cityZ;
  if (!z && nk(city || area) === nk('عمان')) { z = D().zones.find(z => z.city === 'عمان' && z.area === OTHER); if (z) warn = `ما لقيت المنطقة بعمان، انحط «${OTHER}» — عدّلها إذا بدك`; }
  const phone = cleanPhone(g('receiver_phone')).replace(/^(\+|00)?962/, '0').replace(/^7/, '07'), ph2 = cleanPhone(g('receiver_phone2')).replace(/^(\+|00)?962/, '0').replace(/^7/, '07');
  const addr = [z && isGov(z) && area && nk(area) !== nk(z.city) ? area : '', addrIn].filter(Boolean).join('، ');
  const flags = ['fragile', 'perishable', 'liquid'].filter(f => yes(g(f)));
  const row = {receiver_name: g('receiver_name'), receiver_phone: phone, receiver_phone2: ph2 && PHONE_RE.test(ph2) ? ph2 : null, zone_id: z?.id, address: addr || null,
    cod_amount: N(String(g('cod_amount')).replace(/[^\d.]/g, '')), items: g('items') || null, qty: Math.max(1, N(g('qty')) || 1), notes: g('notes') || null, ref_no: g('ref_no') || null,
    location_url: g('location_url') || null, inspection: inspOf(g('inspection')) || undefined, flags, service_type: servOf(g('service'))};
  const digits = phone.replace(/\D/g, '');
  const why = !row.receiver_name ? 'الاسم ناقص' : !PHONE_RE.test(phone) ? `رقم غلط «${g('receiver_phone')}»` + (digits.length && digits.length !== 10 ? ` (${digits.length} أرقام بدل 10)` : '')
    : !z ? `منطقة مش معروفة «${[city, area].filter(Boolean).join(' - ')}»` : needsAddr(z) && !addr ? 'العنوان ناقص' : '';
  return {row, why, warn};
}
function importForm() {
  const staff = R() === 'staff';
  $('#mtitle').textContent = 'رفع طرود من ملف Excel';
  $('#mform').innerHTML = `<p class="note">نزّل النموذج، عبّيه، وارفعه هون. ترتيب الأعمدة مش مهم، النظام بيقرأها من أسمائها. وكمان أي ملف طلع من «تصدير كامل» بينرفع مباشرة.</p>
    <div class="row" style="margin:8px 0"><button class="btn" type="button" data-act="dlTplDown">⬇ تنزيل نموذج Excel</button></div>
    ${staff ? `<label class="fld" for="im_m"><span>التاجر</span><select id="im_m">${D().merchants.filter(m => m.active).map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label>` : ''}
    <label class="fld" for="im_f"><span>الملف (xlsx أو csv)</span><input type="file" id="im_f" accept=".xlsx,.xls,.csv"></label><div id="im_p"></div><p class="lerr" id="ferr"></p>
    <div class="fact"><button class="btn pri" type="submit" id="fsave" disabled>رفع الطرود</button><button class="btn" type="button" data-act="closeM">إلغاء</button></div>`;
  let rows = [];
  $('#im_f').onchange = async e => {
    $('#ferr').textContent = ''; $('#im_p').innerHTML = '<p class="note">عم يقرأ الملف…</p>';
    try {
      await loadScript('vendor/xlsx.full.min.js');
      const wb = window.XLSX.read(await e.target.files[0].arrayBuffer());
      const sheet = wb.Sheets[wb.SheetNames.find(n => nk(n) === nk('الطرود')) || wb.SheetNames[0]];
      const data = window.XLSX.utils.sheet_to_json(sheet, {header: 1, raw: false, defval: ''});
      const hdr = (data[0] || []).map(nk), map = {};
      UP_COLS.forEach(([k, h, al]) => { const i = hdr.findIndex(x => x && [h, ...al].some(a => nk(a) === x)); if (i >= 0) map[k] = i; });
      if (map.receiver_name == null || map.receiver_phone == null) {   // ملف قديم بدون عناوين معروفة: الترتيب الثابت
        ['receiver_name', 'receiver_phone', 'city', 'area', 'address', 'cod_amount', 'items', 'notes', 'ref_no'].forEach((k, i) => map[k] = i);
      }
      rows = data.slice(1).filter(r => r.some(c => String(c).trim())).map(r => rowFromSheet(r, map)).map((x, i) => x && {...x, line: i + 2}).filter(Boolean);
      const bad = rows.filter(r => r.why), warns = rows.filter(r => !r.why && r.warn);
      $('#im_p').innerHTML = `<p class="note">${rows.length} طرد بالملف — <b class="${bad.length ? 'neg' : 'pos'}">${bad.length ? bad.length + ' فيها مشكلة ورح تنتجاهل' : 'كلهم سليمين ✓'}</b></p>` +
        (bad.length || warns.length ? `<div class="tw" style="max-height:220px;overflow:auto"><table><thead><tr><th>السطر</th><th>المستلم</th><th>الملاحظة</th></tr></thead><tbody>${[...bad, ...warns].map(r => `<tr><td>${r.line}</td><td>${esc(r.row.receiver_name)}</td><td class="${r.why ? 'neg' : ''}">${esc(r.why || '⚠ ' + r.warn)}</td></tr>`).join('')}</tbody></table></div>` : '');
      $('#fsave').disabled = !rows.some(r => !r.why); $('#fsave').textContent = `رفع ${rows.filter(r => !r.why).length} طرد`;
    } catch (x) { $('#im_p').innerHTML = ''; $('#ferr').textContent = 'ما قدرت أقرأ الملف: ' + K.arabicErr(x); }
  };
  $('#mform').oninput = null; $('#mform').onchange = null;
  $('#mform').onsubmit = async e => {
    e.preventDefault(); $('#fsave').disabled = true;
    const mid = staff ? N($('#im_m').value) : ST.dlvAcc?.merchant_id, md = byId(D().merchants, mid);
    const ok = rows.filter(r => !r.why).map(({row}) => ({...row, inspection: row.inspection || md?.default_inspection || 'view', merchant_id: mid, source: staff ? 'import' : 'merchant'}));
    try { for (let i = 0; i < ok.length; i += 200) await db.ins('dlv_parcels', ok.slice(i, i + 200)); closeM(true); toast(`انضاف ${ok.length} طرد`); rer(); }
    catch (x) { $('#ferr').textContent = K.arabicErr(x); $('#fsave').disabled = false; }
  };
  $('#modal').hidden = false;
}
A.dlTplDown = () => downloadTemplate();
})();
