// قراءة رسالة الطلب بالذكاء الاصطناعي (Claude) وتعبئة حقول الطرد
// بيستخدم نفس المفتاح السري ANTHROPIC_API_KEY المحفوظ بـ Supabase ← Edge Functions ← Secrets
// POST { text }  →  { receiver_name, receiver_phone, receiver_phone2, zone_id, address, cod_amount, items, qty, inspection, flags, notes, location_url }
// أدوات مشتركة لدوال فرع التوصيل
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// عميل بصلاحيات كاملة (داخل السيرفر فقط)
const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// يتأكد إن اللي طالب الدالة مدير عام أو عنده صلاحية تعديل على فرع التوصيل
async function requireStaff(req: Request, adminOnly = false) {
  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const sb = admin();
  const { data: { user } } = await sb.auth.getUser(token);
  if (!user) throw new Error('غير مسجل دخول');
  const { data: prof } = await sb.from('profiles').select('id,name,role,perms,active').eq('id', user.id).maybeSingle();
  const isAdmin = prof?.active && prof.role === 'مدير عام';
  const canEdit = isAdmin || (prof?.active && prof?.perms?.dlv === 'edit');
  if (adminOnly ? !isAdmin : !canEdit) throw new Error('لا تملك صلاحية');
  return { sb, user, prof: { ...prof, full_name: prof?.name } };
}


const MODEL = Deno.env.get('DLV_AI_MODEL') || 'claude-haiku-5-5';

const TOOL = {
  name: 'parcel',
  description: 'بيانات الطرد المستخرجة من رسالة الطلب',
  input_schema: {
    type: 'object',
    properties: {
      receiver_name: { type: ['string', 'null'], description: 'اسم الشخص المستلم (اسم إنسان، مش اسم منتج)' },
      receiver_phone: { type: ['string', 'null'], description: 'رقم موبايل أردني بصيغة 07XXXXXXXX' },
      receiver_phone2: { type: ['string', 'null'], description: 'رقم ثاني إذا موجود' },
      zone_id: { type: ['integer', 'null'], description: 'رقم المنطقة من القائمة. منطقة داخل عمان إذا مذكورة، أو المحافظة إذا خارج عمان' },
      address: { type: ['string', 'null'], description: 'العنوان التفصيلي زي ما كتبه الزبون (الحي، الشارع، معلم قريب)' },
      cod_amount: { type: ['number', 'null'], description: 'المبلغ الكلي المطلوب تحصيله من المستلم بالدينار. إذا قال شامل التوصيل فهو نفس الرقم. إذا قال المبلغ + توصيل اجمعهم' },
      items: { type: ['string', 'null'], description: 'محتوى الطرد (المنتجات) باختصار' },
      qty: { type: ['integer', 'null'], description: 'عدد القطع، 1 إذا مش واضح' },
      inspection: { type: ['string', 'null'], enum: ['view', 'open', 'forbidden', null], description: 'view يسمح بالمعاينة، open يسمح بالفتح والتجربة، forbidden ممنوع المعاينة. null إذا مش مذكور' },
      flags: { type: 'array', items: { type: 'string', enum: ['fragile', 'perishable', 'liquid'] }, description: 'قابل للكسر / قابل للتلف / سوائل، بس إذا مذكور أو واضح من المنتج' },
      notes: { type: ['string', 'null'], description: 'ملاحظة للمندوب إذا في (وقت التسليم، اتصل قبل…). مش المنتج ولا العنوان' },
      location_url: { type: ['string', 'null'], description: 'رابط موقع خرائط إذا موجود' },
    },
    required: ['receiver_name', 'receiver_phone', 'zone_id', 'cod_amount', 'items'],
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const key = Deno.env.get('ANTHROPIC_API_KEY');
    if (!key) return json({ error: 'ما في مفتاح ANTHROPIC_API_KEY بـ Supabase ← Edge Functions ← Secrets' }, 400);
    const sb = admin();
    // لازم يكون مسجل دخول: موظف توصيل أو تاجر
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json({ error: 'غير مسجل دخول' }, 401);
    const [{ data: prof }, { data: acc }] = await Promise.all([
      sb.from('profiles').select('role,perms,active').eq('id', user.id).maybeSingle(),
      sb.from('dlv_accounts').select('kind').eq('user_id', user.id).maybeSingle()]);
    const ok = prof?.active && (prof.role === 'مدير عام' || prof?.perms?.dlv || acc?.kind === 'merchant');
    if (!ok) return json({ error: 'لا تملك صلاحية' }, 403);

    const { text } = await req.json();
    const msg = String(text || '').trim().slice(0, 3000);
    if (!msg) return json({ error: 'الرسالة فاضية' }, 400);

    const { data: zones } = await sb.from('dlv_zones').select('id,city,area').eq('active', true);
    const zl = (zones || []).map((z: any) => z.area === z.city ? `${z.id}: محافظة ${z.city}` : `${z.id}: ${z.city} - ${z.area}`).join('\n');

    const system = `إنت بتقرأ رسائل طلبات توصيل طرود بالأردن (غالباً من واتساب، باللهجة الأردنية، وأحياناً بدون ترتيب) وبتستخرج بياناتها بدقة.
- الاسم: اسم الشخص المستلم. انتبه: أسماء المنتجات (ماكينة خياطة، باور بانك، عطر…) مش أسماء.
- الموبايل: حوّل الأرقام العربية لإنجليزية، وخليه 07XXXXXXXX.
- المنطقة: اختار zone_id من القائمة بس. إذا المنطقة داخل عمان (زي خلدا، طبربور، سحاب) اختار سطرها. إذا خارج عمان اختار المحافظة اللي هي فيها (مثلاً بني كنانة ← إربد، الرمثا ← إربد، الشونة ← البلقاء). إذا مش متأكد اختار الأقرب ووضّح العنوان.
- المبلغ: الرقم اللي المندوب بيحصّله من المستلم.
- ما تخترع إشي مش موجود بالرسالة. اللي مش موجود خليه null.
قائمة المناطق (رقم: المنطقة):
${zl}`;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 600, system,
        tools: [TOOL], tool_choice: { type: 'tool', name: 'parcel' },
        messages: [{ role: 'user', content: `رسالة الطلب:\n${msg}` }],
      }),
    });
    const j = await res.json();
    if (!res.ok) return json({ error: `الذكاء الاصطناعي رجّع خطأ (${res.status}): ${j?.error?.message || ''}`.slice(0, 300) }, 400);
    const out = (j.content || []).find((c: any) => c.type === 'tool_use')?.input || {};
    if (out.zone_id && !(zones || []).some((z: any) => z.id === out.zone_id)) out.zone_id = null;
    return json({ ...out, usage: j.usage });
  } catch (e) { return json({ error: String((e as Error).message || e) }, 400); }
});
