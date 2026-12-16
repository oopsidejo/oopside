// API للتجار: إنشاء طرود من متجرهم/موقعهم + الاستعلام عن الحالة
// POST  /functions/v1/api-parcels   header: x-api-key: <مفتاح التاجر>
//   body: { receiver_name, receiver_phone, city, area, address, cod_amount, items, qty, notes, ref_no, location_url }
//   أو مصفوفة طرود [ {...}, {...} ]
// GET   /functions/v1/api-parcels?number=100123   (أو ?ref_no=...)
import { admin, cors, json } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = admin();
  const key = req.headers.get('x-api-key');
  if (!key) return json({ error: 'x-api-key مطلوب' }, 401);
  const { data: m } = await sb.from('dlv_merchants').select('*').eq('api_key', key).eq('active', true).maybeSingle();
  if (!m) return json({ error: 'مفتاح غير صحيح' }, 401);

  if (req.method === 'GET') {
    const u = new URL(req.url);
    let q = sb.from('dlv_parcels').select('number,ref_no,status,cod_amount,delivery_fee,collected_amount,last_note,postponed_to,updated_at').eq('merchant_id', m.id);
    if (u.searchParams.get('number')) q = q.eq('number', u.searchParams.get('number'));
    else if (u.searchParams.get('ref_no')) q = q.eq('ref_no', u.searchParams.get('ref_no'));
    else q = q.order('id', { ascending: false }).limit(100);
    const { data, error } = await q;
    return error ? json({ error: error.message }, 400) : json({ parcels: data });
  }

  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'JSON غير صحيح' }, 400); }
  const items = Array.isArray(body) ? body : [body];
  if (items.length > 200) return json({ error: 'الحد الأقصى 200 طرد بالطلب' }, 400);
  const { data: zones } = await sb.from('dlv_zones').select('id,city,area').eq('active', true);
  const results = [];
  for (const it of items) {
    const phone = String(it.receiver_phone || '').replace(/\D/g, '').replace(/^962/, '0');
    const zone = it.zone_id ? { id: it.zone_id, city: '', area: '' } :
      zones!.find(z => z.area === it.area && (!it.city || z.city === it.city)) || zones!.find(z => z.area === it.area)
      || zones!.find(z => z.city === (it.city || it.area) && z.area === z.city);   // المحافظات: سطر واحد للمحافظة
    if (!it.receiver_name || phone.length < 9 || !zone) { results.push({ ref_no: it.ref_no, error: 'الاسم/الموبايل/المنطقة غير صحيحة' }); continue; }
    const { data, error } = await sb.from('dlv_parcels').insert({
      merchant_id: m.id, receiver_name: it.receiver_name, receiver_phone: phone, receiver_phone2: it.receiver_phone2 || null,
      zone_id: zone.id, address: [zone.area === zone.city && it.area && it.area !== zone.city ? it.area : '', it.address].filter(Boolean).join('، ') || null, location_url: it.location_url || null, cod_amount: Number(it.cod_amount) || 0,
      items: it.items || null, qty: Number(it.qty) || 1, last_note: it.notes || null, ref_no: it.ref_no || null,
      service_type: ['normal', 'express', 'exchange'].includes(it.service_type) ? it.service_type : 'normal',
      status: 'review', source: 'api',
      inspection: ['view', 'open', 'forbidden'].includes(it.inspection) ? it.inspection : (m.default_inspection || 'view'),
      flags: (Array.isArray(it.flags) ? it.flags : []).filter((f: string) => ['fragile', 'perishable', 'liquid'].includes(f)),
    }).select('number,delivery_fee,status').single();
    results.push(error ? { ref_no: it.ref_no, error: error.message } : { ref_no: it.ref_no, ...data });
  }
  return json({ results });
});
