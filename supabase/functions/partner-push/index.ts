// إرسال طرود لشركة توصيل شريكة حسب قالب الحقول المحفوظ
import { cors, json, requireStaff } from '../_shared/common.ts';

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { sb, prof } = await requireStaff(req, true);
    const { partner_id, parcel_ids } = await req.json();
    const { data: partner } = await sb.from('dlv_partners').select('*').eq('id', partner_id).single();
    if (!partner?.active || !partner.push_url) return json({ error: 'الشركة غير فعّالة أو ما إلها رابط' }, 400);
    const { data: parcels } = await sb.from('dlv_parcels').select('*, zone:dlv_zones(city,area), merchant:dlv_merchants(name,phone)').in('id', parcel_ids);
    let ok = 0; const failed: unknown[] = [];
    for (const p of parcels || []) {
      const vars = { ...p, city: p.zone?.city, area: p.zone?.area, merchant_name: p.merchant?.name, merchant_phone: p.merchant?.phone };
      try {
        const res = await fetch(partner.push_url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(partner.api_key ? { [partner.auth_header || 'Authorization']: partner.api_key } : {}) },
          body: JSON.stringify(render(partner.body_template || {}, vars)),
        });
        const txt = await res.text();
        if (!res.ok) throw new Error(`${res.status}: ${txt.slice(0, 200)}`);
        let ref = '';
        try { const j = JSON.parse(txt); ref = j.id ?? j.reference ?? j.tracking_number ?? j.sequence ?? j.data?.id ?? j.result?.id ?? ''; } catch { /* نص عادي */ }
        await sb.from('dlv_parcels').update({ partner_id, partner_ref: String(ref || ''), last_note: `أُرسل إلى ${partner.name} بواسطة ${prof.full_name || ''}` }).eq('id', p.id);
        ok++;
      } catch (e) { failed.push({ number: p.number, error: String(e) }); }
    }
    return json({ ok, failed });
  } catch (e) { return json({ error: String((e as Error).message || e) }, 401); }
});
