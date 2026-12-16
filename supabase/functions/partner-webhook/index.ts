// الشركة الشريكة بتبعت تحديثات الحالة هون
// POST /functions/v1/partner-webhook?partner=1&secret=xxxx
// بيقبل شكل Logestechs: { barcode, invoiceNumber, newStatus, cod, notes, postponedDeliveryDate }
// أو الشكل العام: { reference, status, note }
import { admin, cors, json } from '../_shared/common.ts';

const OURS = ['review', 'printed', 'out', 'delivered', 'postponed', 'cancelled', 'rejected'];
// تحويل حالاتهم لحالاتنا بالكلمات (إذا مش موجودة بجدول التحويل)
function guess(s: string): string | null {
  const t = s.toUpperCase();
  if (/DELIVERED_TO_SENDER|RETURNED_TO_SENDER|RETURN|REJECT|FAIL|LOST|DAMAGED/.test(t)) return 'rejected';
  if (/CANCEL/.test(t)) return 'cancelled';
  if (/POSTPON/.test(t)) return 'postponed';
  if (/PARTIALLY_DELIVERED|DELIVERED|COMPLETED/.test(t)) return 'delivered';
  if (/OUT_FOR_DELIVERY|ASSIGNED|IN_CAR|PICKED|SCANNED|SORT|RECEIVED|TRANSFER|DISPATCH|SHELF|IN_TRANSIT/.test(t)) return 'out';
  return null;   // SUBMITTED / PENDING: ما بنغيّر إشي
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = new URL(req.url);
  const sb = admin();
  const { data: partner } = await sb.from('dlv_partners').select('*').eq('id', u.searchParams.get('partner')).maybeSingle();
  if (!partner || partner.webhook_secret !== u.searchParams.get('secret')) return json({ error: 'unauthorized' }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'JSON' }, 400); }
  const list = Array.isArray(body) ? body : [body];
  const out = [];
  for (const it of list) {
    const theirs = String(it.newStatus ?? it.status ?? it.state ?? '');
    const status = partner.status_map?.[theirs] ?? (OURS.includes(theirs) ? theirs : guess(theirs));
    const inv = String(it.invoiceNumber ?? it.number ?? '');
    const ref = String(it.barcode ?? it.reference ?? it.tracking_number ?? it.packageId ?? it.id ?? '');
    if (!status) { out.push({ ref: ref || inv, skipped: theirs }); continue; }
    let p: any = null;
    if (/^\d+$/.test(inv)) ({ data: p } = await sb.from('dlv_parcels').select('id,status').eq('partner_id', partner.id).eq('number', inv).maybeSingle());
    if (!p && ref) ({ data: p } = await sb.from('dlv_parcels').select('id,status').eq('partner_id', partner.id).eq('partner_ref', ref).maybeSingle());
    if (!p) { out.push({ ref: ref || inv, error: 'طرد غير موجود' }); continue; }
    const patch: Record<string, unknown> = { status, last_note: `${partner.name}: ${it.notes || it.note || theirs}${it.driverName ? ' — المندوب ' + it.driverName : ''}` };
    if (status === 'delivered' && it.cod != null) patch.collected_amount = Number(it.cod);
    if (status === 'postponed' && it.postponedDeliveryDate) patch.postponed_to = String(it.postponedDeliveryDate).slice(0, 10);
    if (ref && it.barcode) patch.partner_ref = String(it.barcode);
    const { error } = await sb.from('dlv_parcels').update(patch).eq('id', p.id);
    out.push(error ? { ref, error: error.message } : { ref, status });
  }
  return json({ results: out });
});
