// إرسال طرود لشركة توصيل شريكة
// kind = "logestechs": ربط جاهز مع Logestechs (منصة Trax) حسب توثيقهم docs.logestechs.com
// kind = "generic": أي شركة ثانية حسب قالب الحقول المحفوظ
import { cors, json, requireStaff } from '../_shared/common.ts';

const INSP: Record<string, string> = { view: 'يسمح بالمعاينة', open: 'يسمح بالفتح والتجربة', forbidden: 'ممنوع المعاينة' };
const FLAGS: Record<string, string> = { fragile: 'قابل للكسر', perishable: 'قابل للتلف', liquid: 'سوائل' };

function render(tpl: any, vars: Record<string, unknown>): any {
  if (typeof tpl === 'string') {
    const only = tpl.match(/^\{\{(\w+)\}\}$/);
    if (only) return vars[only[1]] ?? '';
    return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));
  }
  if (Array.isArray(tpl)) return tpl.map(t => render(t, vars));
  if (tpl && typeof tpl === 'object') return Object.fromEntries(Object.entries(tpl).map(([k, v]) => [k, render(v, vars)]));
  return tpl;
}
const lgBase = (p: any) => String(p.push_url || 'https://apisv5.logestechs.com/api').replace(/\/+$/, '').replace(/\/secure\/integration\/packages$/, '');

// توحيد الكتابة: إربد = اربد، الطفيلة = الطفيله، ...
const norm = (v: unknown) => String(v ?? '').replace(/\(.*?\)/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').replace(/[\s\-_.]+/g, '').trim();

// نفس حقول الإرسال، عشان التعديل يبعت نفس الشكل
function lgFields(p: any, partner: any, theirs: Map<string, string>) {
  const map = partner.addr_map || {};
  const city = p.zone?.city || '', area = p.zone?.area || '', isGov = area === city || area === 'مناطق أخرى';
  const notes = [INSP[p.inspection] || '', (p.flags || []).map((f: string) => FLAGS[f] || f).join('، '), p.notes || ''].filter(Boolean).join(' - ');
  const addressLine1 = [isGov ? '' : area, p.address].filter(Boolean).join('، ') || area || city;
  return { notes, addressLine1, receiverName: p.receiver_name, receiverPhone: p.receiver_phone, receiverPhone2: p.receiver_phone2 || undefined,
    shipmentType: p.service_type === 'exchange' ? 'SWAP' : 'COD', cod: Number(p.cod_amount) || 0, description: p.items || '', quantity: p.qty || 1, invoiceNumber: String(p.number) };
}
// بندوّر على عنوان فيه أرقام المنطقة والمدينة بجواب التتبع (شكله مش موثّق بالزبط)
function findAddr(o: any, depth = 0): any {
  if (!o || typeof o !== 'object' || depth > 5) return null;
  if (o.destinationAddress && typeof o.destinationAddress === 'object') return o.destinationAddress;
  if ((o.cityId || o.city?.id) && (o.regionId || o.region?.id || o.villageId || o.village?.id)) return o;
  for (const v of Object.values(o)) { const r = findAddr(v, depth + 1); if (r) return r; }
  return null;
}
// تعديل طرد عند Logestechs قبل ما ينستلم: Modify (نفس الباركود)، وإذا ما زبط: إلغاء وإرسال من جديد
async function lgSync(p: any, partner: any, webhookUrl: string, theirs: Map<string, string>, zoneChanged: boolean) {
  const H = { 'Content-Type': 'application/json', 'X-API-Key': partner.api_key };
  const ref = encodeURIComponent(p.partner_ref);
  const f = lgFields(p, partner, theirs);
  let why = '';
  if (!zoneChanged) {
    const tr = await fetch(lgBase(partner) + `/secure/integration/packages/tracking?barcode=${ref}`, { headers: H });
    const tj: any = tr.ok ? await tr.json().catch(() => null) : null;
    const a = tj ? findAddr(tj) : null;
    const id = (x: any, k: string) => Number(x?.[k + 'Id'] ?? x?.[k]?.id) || undefined;
    if (a && id(a, 'city')) {
      const body = { shipmentType: f.shipmentType, receiverName: f.receiverName, receiverPhone: f.receiverPhone, cod: f.cod, weight: Number(tj?.weight ?? tj?.package?.weight ?? 0) || 0,
        invoiceNumber: f.invoiceNumber, description: f.description, notes: f.notes,
        destinationAddress: { regionId: id(a, 'region'), cityId: id(a, 'city'), villageId: id(a, 'village'), addressLine1: f.addressLine1 } };
      const r = await fetch(lgBase(partner) + `/secure/integration/packages/modify?barcode=${ref}`, { method: 'PUT', headers: H, body: JSON.stringify(body) });
      if (r.ok) return { mode: 'modified', ref: p.partner_ref };
      why = `${r.status}: ${(await r.text()).slice(0, 200)}`;
      if (r.status === 400 && /pick|pending|status|حال/i.test(why)) throw new Error('الشركة استلمت الطرد أو صار بحالة ما بتسمح بالتعديل. اتصل فيهم يعدّلوه: ' + why);
    } else why = 'ما قدرنا نقرأ عنوان الطرد عندهم';
  } else why = 'المنطقة تغيّرت';
  // إلغاء الطرد القديم وإرسال واحد جديد بالمعلومات المعدّلة
  const c = await fetch(lgBase(partner) + `/secure/integration/packages/cancel?barcode=${ref}`, { method: 'PUT', headers: H });
  if (!c.ok) throw new Error(`ما قدرنا نعدّل ولا نلغي عندهم (${why} / إلغاء ${c.status}: ${(await c.text()).slice(0, 150)}). غالباً الشركة استلمت الطرد، اتصل فيهم`);
  const newRef = await logestechs(p, partner, webhookUrl, theirs);
  return { mode: 'recreated', ref: newRef, old: p.partner_ref };
}

async function logestechs(p: any, partner: any, webhookUrl: string, theirs: Map<string, string>) {
  const map = partner.addr_map || {};
  const city = p.zone?.city || '', area = p.zone?.area || '', isGov = area === city || area === 'مناطق أخرى';
  const notes = [INSP[p.inspection] || '', (p.flags || []).map((f: string) => FLAGS[f] || f).join('، '), p.notes || ''].filter(Boolean).join(' - ');
  const addressLine1 = [isGov ? '' : area, p.address].filter(Boolean).join('، ') || area || city;
  // الاسم زي ما هو مكتوب عندهم بالزبط (من قائمة مدنهم)، أو من جدول «اسمنا = اسمهم»
  const theirName = (n: string) => map[n] || theirs.get(norm(n)) || '';
  const govName = theirName(city) || city;
  // إذا المنطقة نفسها معرّفة عندهم كمدينة (زي «خلدا» أو «سحاب») بنبعتها هي، أدق للفرز عندهم
  const areaHit = isGov ? '' : (map[`${city} - ${area}`] || theirName(area));
  const dest: Record<string, unknown> = { addressLine1, city: areaHit || govName };
  if (!isGov && !areaHit) dest.village = area;
  const body: Record<string, unknown> = {
    receiverName: p.receiver_name, receiverPhone: p.receiver_phone, ...(p.receiver_phone2 ? { receiverPhone2: p.receiver_phone2 } : {}),
    senderName: p.merchant?.name || undefined, ...(p.merchant?.phone ? { senderPhone: p.merchant.phone } : {}),
    shipmentType: p.service_type === 'exchange' ? 'SWAP' : 'COD', cod: Number(p.cod_amount) || 0, paymentType: 'CASH',
    description: p.items || '', quantity: p.qty || 1, notes, invoiceNumber: String(p.number), destinationAddress: dest, webhookUrl,
  };
  const send = async (b: unknown) => {
    const res = await fetch(lgBase(partner) + '/secure/integration/packages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': partner.api_key }, body: JSON.stringify(b) });
    const txt = await res.text(); return { res, txt };
  };
  let { res, txt } = await send(body);
  // إذا اسم المنطقة مش موجود عندهم: نبعت المدينة بس والمنطقة بتنكتب بالعنوان
  // إذا رفضوا: نرجع للمحافظة بس والمنطقة مكتوبة بالعنوان
  if (res.status === 400 && (dest.village || dest.city !== govName)) { delete dest.village; dest.city = govName; ({ res, txt } = await send(body)); }
  if (!res.ok) throw new Error(`${res.status}: ${txt.slice(0, 300)}`);
  let j: any = {}; try { j = JSON.parse(txt); } catch { /* */ }
  return String(j.barcode ?? j.package?.barcode ?? j.id ?? j.packageId ?? '');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body0 = await req.json();
    const { partner_id, parcel_ids, action } = body0;
    // الإرسال: أي موظف عنده تعديل على التوصيل. فحص الاتصال: المدير بس
    const { sb, prof } = await requireStaff(req, action === 'cities');
    const { data: partner } = await sb.from('dlv_partners').select('*').eq('id', partner_id).single();
    if (!partner) return json({ error: 'الشركة مش موجودة' }, 400);

    // فحص الاتصال: يجيب أسماء المدن المعرّفة عندهم
    if (action === 'cities') {
      if (partner.kind !== 'logestechs') return json({ error: 'الفحص متاح لربط Logestechs بس' }, 400);
      const res = await fetch(lgBase(partner) + '/secure/integration/address/cities', { headers: { 'X-API-Key': partner.api_key || '' } });
      const txt = await res.text();
      if (!res.ok) return json({ error: `الاتصال فشل (${res.status}): ${txt.slice(0, 200)}` }, 400);
      const list = JSON.parse(txt);
      return json({ ok: true, cities: (Array.isArray(list) ? list : []).map((c: any) => ({ id: c.id, name: c.name, ar: c.arabicName, en: c.englishName, region: c.arabicRegionName || c.regionName })) });
    }

    // تعديل طرد انبعت قبل (قبل ما الشركة تستلمه)
    if (action === 'sync') {
      if (partner.kind !== 'logestechs') return json({ error: 'تعديل الطرد تلقائياً متاح لـ Logestechs بس، بلّغ الشركة يدوياً' }, 400);
      const theirsS = new Map<string, string>();
      try {
        const r = await fetch(lgBase(partner) + '/secure/integration/address/cities', { headers: { 'X-API-Key': partner.api_key || '' } });
        if (r.ok) for (const c of (await r.json()) || []) for (const n of [c.arabicName, c.name, c.englishName]) if (n && !theirsS.has(norm(n))) theirsS.set(norm(n), String(c.name || n).trim());
      } catch { /* */ }
      const { data: ps } = await sb.from('dlv_parcels').select('*, zone:dlv_zones(city,area), merchant:dlv_merchants(name,phone)').in('id', parcel_ids);
      const p = ps?.[0];
      if (!p?.partner_ref || p.partner_id !== partner.id) return json({ error: 'الطرد مش مبعوت لهالشركة' }, 400);
      const base2 = Deno.env.get('SUPABASE_URL') + '/functions/v1/partner-webhook';
      const r = await lgSync(p, partner, `${base2}?partner=${partner.id}&secret=${partner.webhook_secret}`, theirsS, !!body0.zone_changed);
      const note = r.mode === 'modified' ? `انعدّل عند ${partner.name} (${prof.full_name || ''})` : `انلغى عند ${partner.name} وانبعت من جديد برقم ${r.ref} بدل ${r.old} (${prof.full_name || ''})`;
      await sb.from('dlv_parcels').update({ partner_ref: String(r.ref || p.partner_ref), last_note: note }).eq('id', p.id);
      return json({ ok: true, ...r });
    }

    if (!partner.active) return json({ error: 'الشركة موقوفة' }, 400);
    if (partner.kind !== 'logestechs' && !partner.push_url) return json({ error: 'ما في رابط إرسال للشركة' }, 400);
    const base = Deno.env.get('SUPABASE_URL') + '/functions/v1/partner-webhook';
    const { data: parcels } = await sb.from('dlv_parcels').select('*, zone:dlv_zones(city,area), merchant:dlv_merchants(name,phone)').in('id', parcel_ids);
    let ok = 0; const failed: unknown[] = [];
    const theirs = new Map<string, string>();
    if (partner.kind === 'logestechs') {
      try {
        const r = await fetch(lgBase(partner) + '/secure/integration/address/cities', { headers: { 'X-API-Key': partner.api_key || '' } });
        if (r.ok) for (const c of (await r.json()) || []) for (const n of [c.arabicName, c.name, c.englishName]) if (n && !theirs.has(norm(n))) theirs.set(norm(n), String(c.name || n).trim());
      } catch { /* بنكمل بأسماء المحافظات */ }
    }
    for (const p of parcels || []) {
      try {
        let ref = '';
        if (p.partner_id === partner.id && p.partner_ref) throw new Error(`انبعت قبل لنفس الشركة (رقمهم ${p.partner_ref})`);
        if (partner.kind === 'logestechs') {
          ref = await logestechs(p, partner, `${base}?partner=${partner.id}&secret=${partner.webhook_secret}`, theirs);
        } else {
          const vars = { ...p, city: p.zone?.city, area: p.zone?.area, merchant_name: p.merchant?.name, merchant_phone: p.merchant?.phone };
          const res = await fetch(partner.push_url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(partner.api_key ? { [partner.auth_header || 'Authorization']: partner.api_key } : {}) },
            body: JSON.stringify(render(partner.body_template || {}, vars)),
          });
          const txt = await res.text();
          if (!res.ok) throw new Error(`${res.status}: ${txt.slice(0, 200)}`);
          try { const j = JSON.parse(txt); ref = j.id ?? j.reference ?? j.tracking_number ?? j.barcode ?? j.data?.id ?? ''; } catch { /* */ }
        }
        // بعد ما ينبعت: الطرد صار مع شركة التوصيل، فبنحوّله «قيد التوصيل» (إلا إذا حالته متقدمة أصلاً)
        const st = ['review', 'printed'].includes(p.status) ? { status: 'out' } : {};
        await sb.from('dlv_parcels').update({ ...st, partner_id, partner_ref: String(ref || ''), last_note: `أُرسل إلى ${partner.name}${ref ? ' — رقمهم ' + ref : ''} (${prof.full_name || ''})` }).eq('id', p.id);
        ok++;
      } catch (e) { failed.push({ number: p.number, error: String((e as Error).message || e) }); }
    }
    return json({ ok, failed });
  } catch (e) { return json({ error: String((e as Error).message || e) }, 401); }
});
