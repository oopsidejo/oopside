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

async function logestechs(p: any, partner: any, webhookUrl: string) {
  const map = partner.addr_map || {};
  const city = p.zone?.city || '', area = p.zone?.area || '', isGov = area === city || area === 'مناطق أخرى';
  const notes = [INSP[p.inspection] || '', (p.flags || []).map((f: string) => FLAGS[f] || f).join('، '), p.notes || ''].filter(Boolean).join(' - ');
  const addressLine1 = [isGov ? '' : area, p.address].filter(Boolean).join('، ') || area || city;
  const dest: Record<string, unknown> = { addressLine1, city: map[city] || city };
  const village = map[`${city} - ${area}`] || map[area] || (isGov ? '' : area);
  if (village) dest.village = village;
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
  if (res.status === 400 && dest.village) { delete dest.village; ({ res, txt } = await send(body)); }
  if (!res.ok) throw new Error(`${res.status}: ${txt.slice(0, 300)}`);
  let j: any = {}; try { j = JSON.parse(txt); } catch { /* */ }
  return String(j.barcode ?? j.package?.barcode ?? j.id ?? j.packageId ?? '');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { sb, prof } = await requireStaff(req, true);
    const { partner_id, parcel_ids, action } = await req.json();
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

    if (!partner.active) return json({ error: 'الشركة موقوفة' }, 400);
    if (partner.kind !== 'logestechs' && !partner.push_url) return json({ error: 'ما في رابط إرسال للشركة' }, 400);
    const base = Deno.env.get('SUPABASE_URL') + '/functions/v1/partner-webhook';
    const { data: parcels } = await sb.from('dlv_parcels').select('*, zone:dlv_zones(city,area), merchant:dlv_merchants(name,phone)').in('id', parcel_ids);
    let ok = 0; const failed: unknown[] = [];
    for (const p of parcels || []) {
      try {
        let ref = '';
        if (partner.kind === 'logestechs') {
          ref = await logestechs(p, partner, `${base}?partner=${partner.id}&secret=${partner.webhook_secret}`);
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
        await sb.from('dlv_parcels').update({ partner_id, partner_ref: String(ref || ''), last_note: `أُرسل إلى ${partner.name}${ref ? ' — رقمهم ' + ref : ''} (${prof.full_name || ''})` }).eq('id', p.id);
        ok++;
      } catch (e) { failed.push({ number: p.number, error: String((e as Error).message || e) }); }
    }
    return json({ ok, failed });
  } catch (e) { return json({ error: String((e as Error).message || e) }, 401); }
});
