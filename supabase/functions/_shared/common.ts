// أدوات مشتركة لدوال فرع التوصيل
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// عميل بصلاحيات كاملة (داخل السيرفر فقط)
export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// يتأكد إن اللي طالب الدالة مدير عام أو عنده صلاحية تعديل على فرع التوصيل
export async function requireStaff(req: Request, adminOnly = false) {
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
