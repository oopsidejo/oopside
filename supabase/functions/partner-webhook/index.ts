// الشركة الشريكة تبعت تحديثات الحالة هون
// POST /functions/v1/partner-webhook?partner=1&secret=xxxx
// body: { "reference": "<رقم طردنا أو رقمهم>", "status": "<حالتهم>", "note": "..." }  (أو مصفوفة)
import { admin, cors, json } from '../_shared/common.ts';

const OURS = ['review', 'printed', 'out', 'delivered', 'postponed', 'cancelled', 'rejected'];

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
    const ref = String(it.reference ?? it.number ?? it.tracking_number ?? it.id ?? '');
    const theirs = String(it.status ?? it.state ?? '');
    const status = partner.status_map?.[theirs] ?? (OURS.includes(theirs) ? theirs : null);
    if (!ref || !status) { out.push({ ref, error: 'حالة غير معروفة: ' + theirs }); continue; }
    let q = sb.from('dlv_parcels').select('id').eq('partner_id', partner.id);
    q = /^\d+$/.test(ref) ? q.or(`number.eq.${ref},partner_ref.eq.${ref}`) : q.eq('partner_ref', ref);
    const { data: p } = await q.maybeSingle();
    if (!p) { out.push({ ref, error: 'طرد غير موجود' }); continue; }
    const patch: Record<string, unknown> = { status, last_note: `${partner.name}: ${it.note || theirs}` };
    if (it.collected_amount != null) patch.collected_amount = Number(it.collected_amount);
    const { error } = await sb.from('dlv_parcels').update(patch).eq('id', p.id);
    out.push(error ? { ref, error: error.message } : { ref, status });
  }
  return json({ results: out });
});
