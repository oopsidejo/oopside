-- =====================================================================
--  فرع شركة التوصيل — داخل نظام صابر أونلاين (نفس مشروع Supabase)
--  شغّل الملف مرة وحدة من Supabase ← SQL Editor.
--  آمن إنك تعيد تشغيله: ما بيمسح بيانات.
--  كل الجداول بتبدأ بـ dlv_ وما بتلمس جداول المتجر أو الوكالة.
-- =====================================================================

-- ---------- ربط حسابات الدخول: تاجر / مندوب ----------
-- الموظفين بيدخلوا بصلاحية "dlv" من شاشة المستخدمين (عرض / تعديل).
-- التاجر والمندوب إلهم حساب دخول خاص (إيميل + كلمة سر) ومربوطين هون.
create table if not exists dlv_accounts (
  user_id     uuid primary key references auth.users on delete cascade,
  kind        text not null check (kind in ('merchant','driver')),
  merchant_id bigint,
  driver_id   bigint,
  created_at  timestamptz default now()
);

create or replace function dlv_perm() returns text
language sql stable security definer set search_path = public as $$
  select case when p.role = 'مدير عام' then 'edit' else coalesce(p.perms->>'dlv', 'none') end
  from profiles p where p.id = auth.uid() and p.active
$$;
create or replace function dlv_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'مدير عام')
$$;
create or replace function dlv_is_staff() returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(dlv_perm() in ('view','edit'), false) $$;
create or replace function dlv_can_edit() returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(dlv_perm() = 'edit', false) $$;
create or replace function dlv_my_merchant() returns bigint
language sql stable security definer set search_path = public as $$
  select a.merchant_id from dlv_accounts a join profiles p on p.id = a.user_id and p.active
  where a.user_id = auth.uid() and a.kind = 'merchant'
$$;
create or replace function dlv_my_driver() returns bigint
language sql stable security definer set search_path = public as $$
  select a.driver_id from dlv_accounts a join profiles p on p.id = a.user_id and p.active
  where a.user_id = auth.uid() and a.kind = 'driver'
$$;
-- staff / viewer / merchant / driver / null
create or replace function dlv_role() returns text
language sql stable security definer set search_path = public as $$
  select case when dlv_can_edit() then 'staff' when dlv_is_staff() then 'viewer'
              when dlv_my_driver() is not null then 'driver' when dlv_my_merchant() is not null then 'merchant' end
$$;
create or replace function dlv_my_name() returns text
language sql stable security definer set search_path = public as $$ select name from profiles where id = auth.uid() $$;

-- ---------- الإعدادات ----------
create table if not exists dlv_settings (
  id                 int primary key default 1 check (id = 1),
  company_name       text default 'صابر للتوصيل',
  company_phone      text,
  logo_url           text,
  default_fee        numeric default 3,
  default_return_fee numeric default 0,
  label_size         text default '50x80',
  tracking_base_url  text,
  status_labels      jsonb default '{}'::jsonb,
  stuck_hours        int default 48
);
insert into dlv_settings (id) values (1) on conflict do nothing;

-- ---------- المناطق ----------
create table if not exists dlv_zones (
  id            bigint generated always as identity primary key,
  city          text not null,
  area          text not null,
  default_price numeric default 3,
  active        boolean default true,
  unique (city, area)
);

-- ---------- التجار ----------
create table if not exists dlv_merchants (
  id          bigint generated always as identity primary key,
  name        text not null,
  owner_name  text,
  phone       text,
  address     text,
  zone_id     bigint references dlv_zones,
  default_fee numeric,
  return_fee  numeric default 0,
  api_key     text unique default replace(gen_random_uuid()::text,'-',''),
  active      boolean default true,
  notes       text,
  created_at  timestamptz default now()
);
create table if not exists dlv_merchant_prices (
  id          bigint generated always as identity primary key,
  merchant_id bigint not null references dlv_merchants on delete cascade,
  zone_id     bigint not null references dlv_zones on delete cascade,
  price       numeric not null,
  unique (merchant_id, zone_id)
);

-- ---------- المناديب ----------
create table if not exists dlv_drivers (
  id                  bigint generated always as identity primary key,
  name                text not null,
  phone               text,
  vehicle             text,
  commission_type     text default 'fixed' check (commission_type in ('fixed','percent')),
  commission_value    numeric default 1,
  rejected_commission numeric default 0,
  active              boolean default true,
  created_at          timestamptz default now()
);

-- ---------- شركات التوصيل الأخرى ----------
create table if not exists dlv_partners (
  id             bigint generated always as identity primary key,
  name           text not null,
  push_url       text,
  auth_header    text default 'Authorization',
  api_key        text,
  body_template  jsonb,
  status_map     jsonb default '{}'::jsonb,
  webhook_secret text default replace(gen_random_uuid()::text,'-',''),
  active         boolean default true
);

alter table dlv_partners add column if not exists kind text not null default 'generic';      -- generic | logestechs
alter table dlv_partners add column if not exists addr_map jsonb not null default '{}'::jsonb;  -- «اسمنا» = «اسمهم» للمدن والمناطق

-- ---------- قوالب تصدير Excel لشركات ثانية ----------
-- columns: [{"h":"اسم المستلم","f":"receiver_name"}, {"h":"ثابت","v":"قيمة ثابتة"} ...]
-- area_map: {"عمان - خلدا": "Khalda"}  (اختياري: أسماء المناطق عندهم)
create table if not exists dlv_export_tpls (
  id         bigint generated always as identity primary key,
  name       text not null,
  columns    jsonb not null default '[]'::jsonb,
  area_map   jsonb default '{}'::jsonb,
  sheet_name text default 'Sheet1',
  created_at timestamptz default now()
);

-- ---------- الطرود ----------
create sequence if not exists dlv_parcel_seq start 100001;
create table if not exists dlv_parcels (
  id               bigint generated always as identity primary key,
  number           bigint unique not null default nextval('dlv_parcel_seq'),
  merchant_id      bigint not null references dlv_merchants,
  ref_no           text,
  receiver_name    text not null,
  receiver_phone   text not null,
  receiver_phone2  text,
  zone_id          bigint references dlv_zones,
  address          text,
  location_url     text,
  items            text,
  qty              int default 1,
  weight           numeric,
  service_type     text default 'normal' check (service_type in ('normal','express','exchange')),
  cod_amount       numeric not null default 0,
  delivery_fee     numeric,
  return_fee       numeric,
  collected_amount numeric,
  status           text not null default 'review'
                   check (status in ('review','printed','out','delivered','postponed','cancelled','rejected')),
  last_note        text,
  postponed_to     date,
  driver_id        bigint references dlv_drivers,
  driver_commission numeric default 0,
  partner_id       bigint references dlv_partners,
  partner_ref      text,
  source           text default 'admin',
  exported_at      timestamptz,
  driver_settlement_id bigint,
  merchant_payment_id  bigint,
  return_statement_id  bigint,
  returned_at      timestamptz,
  printed_at       timestamptz,
  out_at           timestamptz,
  delivered_at     timestamptz,
  created_by       uuid default auth.uid(),
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);
-- تفاصيل التعامل مع الطرد: المعاينة + قابل للكسر / للتلف / سوائل
alter table dlv_parcels add column if not exists inspection text not null default 'view';
alter table dlv_parcels add column if not exists flags text[] not null default '{}';
alter table dlv_parcels add column if not exists notes text;   -- ملاحظات الطرد (بتنطبع على البوليصة)
alter table dlv_settings add column if not exists label_footer text default 'تعتبر هذه الإرسالية وصل استلام وتسليم للطرد، والشركة لا تتحمل أي مسؤولية عن محتوى الطرد';
alter table dlv_merchants add column if not exists default_inspection text not null default 'view';
do $$ begin
  alter table dlv_parcels add constraint dlv_parcels_inspection_chk check (inspection in ('view','open','forbidden'));
exception when duplicate_object then null; end $$;
create index if not exists dlv_p_status_idx   on dlv_parcels(status);
create index if not exists dlv_p_merchant_idx on dlv_parcels(merchant_id, created_at desc);
create index if not exists dlv_p_driver_idx   on dlv_parcels(driver_id, status);
create index if not exists dlv_p_created_idx  on dlv_parcels(created_at desc);
create index if not exists dlv_p_delivered_idx on dlv_parcels(delivered_at desc);
create index if not exists dlv_p_phone_idx    on dlv_parcels(receiver_phone);
create index if not exists dlv_p_zone_idx     on dlv_parcels(zone_id);

create table if not exists dlv_events (
  id         bigint generated always as identity primary key,
  parcel_id  bigint not null references dlv_parcels on delete cascade,
  status     text,
  note       text,
  actor      text,
  created_at timestamptz default now()
);
create index if not exists dlv_events_parcel_idx on dlv_events(parcel_id);

create table if not exists dlv_statements (
  id               bigint generated always as identity primary key,
  kind             text not null check (kind in ('driver','merchant','returns')),
  party_id         bigint not null,
  parcel_ids       bigint[] not null default '{}',
  total_cod        numeric default 0,
  total_fees       numeric default 0,
  total_commission numeric default 0,
  net              numeric default 0,
  note             text,
  created_by       text,
  created_at       timestamptz default now()
);

-- ---------- حساب الأجرة والعمولة + حماية الحقول ----------
create or replace function dlv_parcel_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare m dlv_merchants; d dlv_drivers; z dlv_zones; s dlv_settings; r text;
begin
  r := dlv_role();
  select * into s from dlv_settings where id = 1;

  if tg_op = 'INSERT' then
    if r = 'merchant' then
      new.merchant_id := dlv_my_merchant(); new.status := 'review';
      new.delivery_fee := null; new.return_fee := null; new.driver_id := null; new.partner_id := null;
      new.source := 'merchant';
    end if;
    select * into m from dlv_merchants where id = new.merchant_id;
    if new.delivery_fee is null then
      select price into new.delivery_fee from dlv_merchant_prices where merchant_id = new.merchant_id and zone_id = new.zone_id;
    end if;
    if new.delivery_fee is null then new.delivery_fee := m.default_fee; end if;
    if new.delivery_fee is null then
      select * into z from dlv_zones where id = new.zone_id;
      new.delivery_fee := coalesce(z.default_price, s.default_fee, 0);
    end if;
    if new.return_fee is null then new.return_fee := coalesce(m.return_fee, s.default_return_fee, 0); end if;
  end if;

  if tg_op = 'UPDATE' then
    if r = 'driver' then
      -- المندوب: الحالة والملاحظة وتاريخ التأجيل فقط. ما بيقدر يغيّر أي سعر أو مبلغ
      if new.status not in ('out','delivered','rejected','postponed') then raise exception 'المندوب لا يملك صلاحية هذه الحالة'; end if;
      if old.driver_settlement_id is not null then raise exception 'الطرد مسوّى بكشف ولا يمكن تعديله'; end if;
      new.merchant_id := old.merchant_id; new.cod_amount := old.cod_amount; new.delivery_fee := old.delivery_fee;
      new.return_fee := old.return_fee; new.driver_id := old.driver_id; new.receiver_name := old.receiver_name;
      new.receiver_phone := old.receiver_phone; new.zone_id := old.zone_id; new.partner_id := old.partner_id;
      new.driver_settlement_id := old.driver_settlement_id; new.merchant_payment_id := old.merchant_payment_id;
      new.return_statement_id := old.return_statement_id; new.driver_commission := old.driver_commission;
      new.inspection := old.inspection; new.flags := old.flags; new.notes := old.notes; new.items := old.items; new.address := old.address;
      new.collected_amount := case when new.status = 'delivered' then old.cod_amount else null end;
    elsif r = 'merchant' then
      if old.status <> 'review' then raise exception 'لا يمكن تعديل الطرد بعد المراجعة'; end if;
      new.merchant_id := old.merchant_id; new.status := old.status; new.delivery_fee := old.delivery_fee;
      new.return_fee := old.return_fee; new.driver_id := old.driver_id; new.collected_amount := old.collected_amount;
    end if;
    new.updated_at := now();
  end if;

  if tg_op = 'INSERT' or new.status is distinct from old.status or new.driver_id is distinct from old.driver_id then
    if new.status = 'printed' and new.printed_at is null then new.printed_at := now(); end if;
    if new.status = 'out' and (tg_op = 'INSERT' or old.status <> 'out') then new.out_at := now(); end if;
    if new.status = 'delivered' then
      if tg_op = 'INSERT' or old.status <> 'delivered' then new.delivered_at := now(); end if;
      if new.collected_amount is null then new.collected_amount := new.cod_amount; end if;
    else
      new.delivered_at := null;
      if r is distinct from 'staff' then new.collected_amount := null; end if;
    end if;
    if new.driver_id is not null and new.status in ('delivered','rejected') then
      select * into d from dlv_drivers where id = new.driver_id;
      new.driver_commission := case
        when new.status = 'rejected' then coalesce(d.rejected_commission, 0)
        when d.commission_type = 'percent' then round(coalesce(new.delivery_fee,0) * coalesce(d.commission_value,0) / 100, 3)
        else coalesce(d.commission_value, 0) end;
    else
      new.driver_commission := 0;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists dlv_parcel_before_trg on dlv_parcels;
create trigger dlv_parcel_before_trg before insert or update on dlv_parcels for each row execute function dlv_parcel_before();

create or replace function dlv_parcel_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce(dlv_my_name(), 'النظام');
begin
  if tg_op = 'INSERT' then
    insert into dlv_events(parcel_id, status, note, actor) values (new.id, new.status, 'إنشاء الطرد', who);
  elsif new.status is distinct from old.status or new.driver_id is distinct from old.driver_id
     or (new.last_note is distinct from old.last_note and coalesce(new.last_note,'') <> '') then
    insert into dlv_events(parcel_id, status, note, actor) values (new.id, new.status, new.last_note, who);
  end if;
  return null;
end $$;
drop trigger if exists dlv_parcel_after_trg on dlv_parcels;
create trigger dlv_parcel_after_trg after insert or update on dlv_parcels for each row execute function dlv_parcel_after();

-- ---------- الفلترة والتجميع على السيرفر (سريعة حتى مع آلاف الطرود) ----------
create or replace function dlv_arr(f jsonb, k text) returns text[]
language sql immutable as $$ select coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(f->k) = 'array' then f->k else '[]' end)), '{}') $$;

create or replace function dlv_due(p dlv_parcels) returns numeric
language sql immutable as $$
  select case p.status when 'delivered' then coalesce(p.collected_amount, p.cod_amount) - coalesce(p.delivery_fee,0)
                       when 'rejected'  then -coalesce(p.return_fee,0) else 0 end
$$;

create or replace function dlv_dt(p dlv_parcels, df text) returns timestamptz
language sql immutable as $$
  select case df when 'delivered_at' then p.delivered_at when 'updated_at' then p.updated_at when 'out_at' then p.out_at else p.created_at end
$$;

-- f: {q, numbers[], status[], merchant[], driver[], city[], zone[], df, from, to, cod_min, cod_max,
--     service, source, partner, assigned, driver_settled, merchant_paid, returned, exported, stuck}
create or replace function dlv_match(p dlv_parcels, f jsonb) returns boolean
language sql stable as $$
  select
    (coalesce(f->>'q','') = '' or p.number::text = f->>'q' or p.receiver_phone like '%' || (f->>'q') || '%'
       or p.receiver_phone2 like '%' || (f->>'q') || '%' or p.receiver_name ilike '%' || (f->>'q') || '%'
       or p.ref_no ilike '%' || (f->>'q') || '%' or p.address ilike '%' || (f->>'q') || '%' or p.notes ilike '%' || (f->>'q') || '%' or p.partner_ref = f->>'q')
    and (cardinality(dlv_arr(f,'numbers')) = 0 or p.number::text = any(dlv_arr(f,'numbers')))
    and (cardinality(dlv_arr(f,'status')) = 0 or p.status = any(dlv_arr(f,'status')))
    and (cardinality(dlv_arr(f,'merchant')) = 0 or p.merchant_id::text = any(dlv_arr(f,'merchant')))
    and (cardinality(dlv_arr(f,'driver')) = 0 or coalesce(p.driver_id::text,'none') = any(dlv_arr(f,'driver')))
    and (cardinality(dlv_arr(f,'zone')) = 0 or p.zone_id::text = any(dlv_arr(f,'zone')))
    and (cardinality(dlv_arr(f,'city')) = 0 or exists (select 1 from dlv_zones z where z.id = p.zone_id and z.city = any(dlv_arr(f,'city'))))
    and (coalesce(f->>'from','') = '' or coalesce((dlv_dt(p, f->>'df') at time zone 'Asia/Amman')::date >= (f->>'from')::date, false))
    and (coalesce(f->>'to','') = ''   or coalesce((dlv_dt(p, f->>'df') at time zone 'Asia/Amman')::date <= (f->>'to')::date, false))
    and (coalesce(f->>'cod_min','') = '' or p.cod_amount >= (f->>'cod_min')::numeric)
    and (coalesce(f->>'cod_max','') = '' or p.cod_amount <= (f->>'cod_max')::numeric)
    and (coalesce(f->>'service','') = '' or p.service_type = f->>'service')
    and (coalesce(f->>'inspection','') = '' or p.inspection = f->>'inspection')
    and (coalesce(f->>'flag','') = '' or (f->>'flag') = any(p.flags))
    and (coalesce(f->>'source','') = '' or p.source = f->>'source')
    and (coalesce(f->>'partner','') = '' or (f->>'partner' = 'none' and p.partner_id is null) or p.partner_id::text = f->>'partner')
    and (coalesce(f->>'assigned','') = '' or (f->>'assigned' = 'yes') = (p.driver_id is not null))
    and (coalesce(f->>'driver_settled','') = '' or (f->>'driver_settled' = 'yes') = (p.driver_settlement_id is not null))
    and (coalesce(f->>'merchant_paid','') = '' or (f->>'merchant_paid' = 'yes') = (p.merchant_payment_id is not null))
    and (coalesce(f->>'exported','') = '' or (f->>'exported' = 'yes') = (p.exported_at is not null))
    and (coalesce(f->>'returned','') = '' or (f->>'returned' = 'yes' and p.return_statement_id is not null)
         or (f->>'returned' = 'no' and p.return_statement_id is null and p.status in ('rejected','cancelled')))
    and (coalesce(f->>'stuck','') = '' or (p.status = 'out' and p.out_at < now() - make_interval(hours => coalesce((select stuck_hours from dlv_settings where id = 1), 48)))
         or (p.status = 'postponed' and p.postponed_to <= (now() at time zone 'Asia/Amman')::date))
$$;

-- قائمة الطرود: صفحة + العدد الكلي + المجاميع + عدّاد كل حالة
create or replace function dlv_search(f jsonb, lim int default 50, off int default 0, sort text default 'number_desc')
returns jsonb language sql stable as $$
  with base as (select p.* from dlv_parcels p where dlv_match(p, f - 'status')),
       m as (select * from base b where cardinality(dlv_arr(f,'status')) = 0 or b.status = any(dlv_arr(f,'status')))
  select jsonb_build_object(
    'total', (select count(*) from m),
    'sums', (select jsonb_build_object('cod', coalesce(sum(cod_amount),0), 'fee', coalesce(sum(delivery_fee),0),
              'comm', coalesce(sum(driver_commission),0), 'due', coalesce(sum(case status when 'delivered' then coalesce(collected_amount,cod_amount)-coalesce(delivery_fee,0) when 'rejected' then -coalesce(return_fee,0) else 0 end),0)) from m),
    'counts', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from base group by status) c),
    'rows', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from (
      select * from m order by
        case when sort = 'number_asc' then number end asc,
        case when sort = 'cod_desc' then cod_amount end desc,
        case when sort = 'cod_asc' then cod_amount end asc,
        case when sort = 'name_asc' then receiver_name end asc,
        case when sort = 'updated_desc' then updated_at end desc,
        number desc
      limit least(lim, 1000) offset off) r));
$$;

-- التجميع: حسب تاريخ الإنشاء / التوصيل (يوم أو شهر) / الحالة / التاجر / المندوب / المدينة / المنطقة
create or replace function dlv_group(f jsonb, by text) returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(to_jsonb(g) order by g.k desc nulls last), '[]') from (
    select case by
        when 'created_day'     then to_char(p.created_at at time zone 'Asia/Amman', 'YYYY-MM-DD')
        when 'created_month'   then to_char(p.created_at at time zone 'Asia/Amman', 'YYYY-MM')
        when 'delivered_day'   then to_char(p.delivered_at at time zone 'Asia/Amman', 'YYYY-MM-DD')
        when 'delivered_month' then to_char(p.delivered_at at time zone 'Asia/Amman', 'YYYY-MM')
        when 'status'   then p.status
        when 'merchant' then p.merchant_id::text
        when 'driver'   then coalesce(p.driver_id::text, 'none')
        when 'city'     then z.city
        when 'zone'     then p.zone_id::text end as k,
      count(*) as n,
      coalesce(sum(p.cod_amount),0) as cod, coalesce(sum(p.delivery_fee),0) as fee,
      coalesce(sum(p.driver_commission),0) as comm, coalesce(sum(dlv_due(p)),0) as due,
      count(*) filter (where p.status = 'delivered') as delivered,
      count(*) filter (where p.status = 'rejected')  as rejected,
      count(*) filter (where p.status in ('review','printed','out','postponed')) as open
    from dlv_parcels p left join dlv_zones z on z.id = p.zone_id
    where dlv_match(p, f)
    group by 1) g
$$;

-- لوحة التحكم
create or replace function dlv_dash(f jsonb) returns jsonb
language sql stable as $$
  with m as (select p.* from dlv_parcels p where dlv_match(p, f))
  select jsonb_build_object(
    'total', (select count(*) from m),
    'by_status', (select coalesce(jsonb_object_agg(status, jsonb_build_object('n', n, 'cod', cod)), '{}')
                  from (select status, count(*) n, sum(cod_amount) cod from m group by status) s),
    'in_delivery', (select coalesce(sum(cod_amount),0) from m where status in ('out','postponed')),
    'with_drivers', (select coalesce(sum(coalesce(collected_amount,cod_amount)),0) from m where status = 'delivered' and driver_settlement_id is null),
    'ready_merchants', (select coalesce(sum(case status when 'delivered' then coalesce(collected_amount,cod_amount)-coalesce(delivery_fee,0) when 'rejected' then -coalesce(return_fee,0) else 0 end),0) from m where merchant_payment_id is null and
                        ((status = 'delivered' and driver_settlement_id is not null) or (status = 'rejected' and return_statement_id is not null))),
    'paid_merchants', (select coalesce(sum(case status when 'delivered' then coalesce(collected_amount,cod_amount)-coalesce(delivery_fee,0) when 'rejected' then -coalesce(return_fee,0) else 0 end),0) from m where merchant_payment_id is not null),
    'profit', (select coalesce(sum(case when status = 'delivered' then delivery_fee when status = 'rejected' then return_fee else 0 end - driver_commission),0) from m),
    'returns_wh', (select count(*) from m where status in ('rejected','cancelled') and return_statement_id is null and (printed_at is not null or driver_id is not null)),
    'stuck', (select count(*) from m where (status = 'out' and out_at < now() - make_interval(hours => (select coalesce(stuck_hours,48) from dlv_settings where id = 1)))
                                       or (status = 'postponed' and postponed_to <= (now() at time zone 'Asia/Amman')::date)),
    'drivers', (select coalesce(jsonb_agg(x), '[]') from (
        select d.id, d.name,
          count(*) filter (where p.status = 'out') as out_n,
          count(*) filter (where p.status = 'delivered') as del_n,
          count(*) filter (where p.status = 'rejected') as rej_n,
          count(*) filter (where p.status = 'postponed') as post_n,
          coalesce(sum(coalesce(p.collected_amount,p.cod_amount)) filter (where p.status = 'delivered' and p.driver_settlement_id is null),0) as cash
        from dlv_drivers d join m p on p.driver_id = d.id group by d.id, d.name order by d.name) x)
  )
$$;

-- سجل الزبون (للتحذير من الزباين اللي بيرفضوا)
create or replace function dlv_phone_stats(ph text) returns jsonb
language sql stable as $$
  select jsonb_build_object('n', count(*), 'delivered', count(*) filter (where status = 'delivered'),
    'rejected', count(*) filter (where status = 'rejected'), 'name', max(receiver_name))
  from dlv_parcels where receiver_phone = ph or receiver_phone2 = ph
$$;

-- تغيير جماعي (طلب واحد للسيرفر بدل طلب لكل طرد)
create or replace function dlv_bulk(ids bigint[], patch jsonb) returns int
language plpgsql as $$
declare n int;
begin
  update dlv_parcels p set
    status       = coalesce(patch->>'status', p.status),
    driver_id    = case when patch ? 'driver_id' then nullif(patch->>'driver_id','')::bigint else p.driver_id end,
    postponed_to = case when patch ? 'postponed_to' then nullif(patch->>'postponed_to','')::date else p.postponed_to end,
    exported_at  = case when patch ? 'exported' then now() else p.exported_at end,
    last_note    = coalesce(patch->>'note', p.last_note)
  where p.id = any(ids);
  get diagnostics n = row_count;
  return n;
end $$;

-- الطرود المعلّقة لكشف
create or replace function dlv_pending(kind text, party bigint, include_unsettled boolean default false)
returns setof dlv_parcels language sql stable as $$
  select * from dlv_parcels p where
    (kind = 'driver' and p.driver_id = party and p.status in ('delivered','rejected') and p.driver_settlement_id is null)
    or (kind = 'merchant' and p.merchant_id = party and p.merchant_payment_id is null and
        ((p.status = 'delivered' and (p.driver_settlement_id is not null or include_unsettled)) or (p.status = 'rejected' and p.return_statement_id is not null)))
    or (kind = 'returns' and p.merchant_id = party and p.status in ('rejected','cancelled') and p.return_statement_id is null
        and (p.printed_at is not null or p.driver_id is not null))
  order by p.number
$$;

-- إنشاء كشف (المجاميع بتنحسب على السيرفر)
create or replace function dlv_make_statement(p_kind text, p_party bigint, p_ids bigint[], p_note text)
returns dlv_statements language plpgsql security definer set search_path = public as $$
declare st dlv_statements; ok_ids bigint[];
begin
  if not dlv_can_edit() then raise exception 'ما عندك صلاحية لهالعملية'; end if;
  select array_agg(id) into ok_ids from dlv_pending(p_kind, p_party, true) where id = any(p_ids);
  if ok_ids is null then raise exception 'ما في طرود صالحة للكشف'; end if;
  insert into dlv_statements(kind, party_id, parcel_ids, total_cod, total_fees, total_commission, net, note, created_by)
  select p_kind, p_party, ok_ids,
    case when p_kind = 'returns' then coalesce(sum(cod_amount),0) else coalesce(sum(coalesce(collected_amount,cod_amount)) filter (where status = 'delivered'),0) end,
    case when p_kind = 'merchant' then coalesce(sum(case when status = 'delivered' then delivery_fee else return_fee end),0) else 0 end,
    case when p_kind = 'driver' then coalesce(sum(driver_commission),0) else 0 end,
    case p_kind when 'driver' then coalesce(sum(coalesce(collected_amount,cod_amount)) filter (where status = 'delivered'),0) - coalesce(sum(driver_commission),0)
                when 'merchant' then coalesce(sum(dlv_due(p)),0) else 0 end,
    p_note, dlv_my_name()
  from dlv_parcels p where id = any(ok_ids)
  returning * into st;
  if p_kind = 'driver' then update dlv_parcels set driver_settlement_id = st.id, last_note = 'كشف مندوب #' || st.id where id = any(ok_ids);
  elsif p_kind = 'merchant' then update dlv_parcels set merchant_payment_id = st.id, last_note = 'كشف تاجر #' || st.id where id = any(ok_ids);
  else update dlv_parcels set return_statement_id = st.id, returned_at = now(), last_note = 'كشف رواجع #' || st.id where id = any(ok_ids);
  end if;
  return st;
end $$;

create or replace function dlv_delete_statement(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare st dlv_statements;
begin
  if not dlv_is_admin() then raise exception 'حذف الكشوفات للمدير العام فقط'; end if;
  select * into st from dlv_statements where id = p_id;
  if st.kind = 'driver' then update dlv_parcels set driver_settlement_id = null where driver_settlement_id = p_id;
  elsif st.kind = 'merchant' then update dlv_parcels set merchant_payment_id = null where merchant_payment_id = p_id;
  else update dlv_parcels set return_statement_id = null, returned_at = null where return_statement_id = p_id; end if;
  delete from dlv_statements where id = p_id;
end $$;

-- ربط حساب دخول بتاجر أو مندوب (المدير بس)
create or replace function dlv_link_account(uid uuid, p_kind text, ref bigint, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare rl text := case p_kind when 'merchant' then 'تاجر توصيل' else 'مندوب توصيل' end;
begin
  if not dlv_is_admin() then raise exception 'إنشاء الحسابات للمدير العام فقط'; end if;
  if not exists (select 1 from profiles where id = uid) then
    insert into profiles (id, email, name, role, perms, active)
    select uid, email, p_name, rl, '{}'::jsonb, true from auth.users where id = uid;
  end if;
  begin
    update profiles set name = coalesce(p_name, name), role = rl, perms = '{}'::jsonb, active = true where id = uid;
  exception when others then
    update profiles set name = coalesce(p_name, name), role = 'مخصص', perms = '{}'::jsonb, active = true where id = uid;
  end;
  insert into dlv_accounts(user_id, kind, merchant_id, driver_id)
  values (uid, p_kind, case when p_kind = 'merchant' then ref end, case when p_kind = 'driver' then ref end)
  on conflict (user_id) do update set kind = excluded.kind, merchant_id = excluded.merchant_id, driver_id = excluded.driver_id;
end $$;

-- تتبع عام للزبون (رقم الطرد + آخر 4 أرقام من موبايله)
create or replace function dlv_track(p_number bigint, p_phone_last4 text)
returns table(number bigint, status text, city text, area text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.number, p.status, z.city, z.area, p.updated_at
  from dlv_parcels p left join dlv_zones z on z.id = p.zone_id
  where p.number = p_number and right(p.receiver_phone, 4) = p_phone_last4
$$;
grant execute on function dlv_track(bigint, text) to anon, authenticated;

-- ---------- الحماية (RLS) ----------
alter table dlv_accounts        enable row level security;
alter table dlv_settings        enable row level security;
alter table dlv_zones           enable row level security;
alter table dlv_merchants       enable row level security;
alter table dlv_merchant_prices enable row level security;
alter table dlv_drivers         enable row level security;
alter table dlv_partners        enable row level security;
alter table dlv_export_tpls     enable row level security;
alter table dlv_parcels         enable row level security;
alter table dlv_events          enable row level security;
alter table dlv_statements      enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename like 'dlv\_%' loop
    execute format('drop policy %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

create policy acc_read  on dlv_accounts for select using (user_id = auth.uid() or dlv_is_staff());
create policy acc_admin on dlv_accounts for all using (dlv_is_admin()) with check (dlv_is_admin());

create policy set_read  on dlv_settings for select using (auth.uid() is not null);
create policy set_write on dlv_settings for update using (dlv_is_admin());

create policy zone_read  on dlv_zones for select using (auth.uid() is not null);
create policy zone_write on dlv_zones for all using (dlv_can_edit()) with check (dlv_can_edit());

create policy mer_read  on dlv_merchants for select using (dlv_is_staff() or id = dlv_my_merchant()
  or (dlv_my_driver() is not null and exists (select 1 from dlv_parcels p where p.merchant_id = dlv_merchants.id and p.driver_id = dlv_my_driver())));
create policy mer_write on dlv_merchants for all using (dlv_can_edit()) with check (dlv_can_edit());

create policy mp_read  on dlv_merchant_prices for select using (dlv_is_staff() or merchant_id = dlv_my_merchant());
create policy mp_write on dlv_merchant_prices for all using (dlv_can_edit()) with check (dlv_can_edit());

create policy drv_read  on dlv_drivers for select using (dlv_is_staff() or id = dlv_my_driver());
create policy drv_write on dlv_drivers for all using (dlv_can_edit()) with check (dlv_can_edit());

create policy prt_all on dlv_partners for all using (dlv_is_admin()) with check (dlv_is_admin());

create policy tpl_read  on dlv_export_tpls for select using (dlv_is_staff());
create policy tpl_write on dlv_export_tpls for all using (dlv_can_edit()) with check (dlv_can_edit());

create policy par_read on dlv_parcels for select using (dlv_is_staff() or merchant_id = dlv_my_merchant() or driver_id = dlv_my_driver());
create policy par_ins  on dlv_parcels for insert with check (dlv_can_edit() or dlv_my_merchant() is not null);
create policy par_upd  on dlv_parcels for update using (
  dlv_can_edit()
  or (merchant_id = dlv_my_merchant() and status = 'review')
  or (driver_id = dlv_my_driver()));
create policy par_del  on dlv_parcels for delete using (dlv_is_admin() or (merchant_id = dlv_my_merchant() and status = 'review'));

create policy ev_read on dlv_events for select using (exists (select 1 from dlv_parcels p where p.id = parcel_id));

create policy st_read on dlv_statements for select using (
  dlv_is_staff() or (kind in ('merchant','returns') and party_id = dlv_my_merchant()) or (kind = 'driver' and party_id = dlv_my_driver()));

-- تحديث مباشر للشاشات (Realtime)
do $$ begin
  begin alter publication supabase_realtime add table dlv_parcels; exception when others then null; end;
  begin alter publication supabase_realtime add table dlv_statements; exception when others then null; end;
end $$;

-- ---------- المناطق: عمان بالتفصيل + باقي المحافظات (المحافظة بس، والعنوان بيتكتب بالطرد) ----------
-- تنظيف نسخة قديمة من الملف (مناطق فرعية للمحافظات أو أسماء مكررة) إذا ما عليها طرود
delete from dlv_zones z where (
    (z.city <> 'عمان' and z.area <> z.city)
    or (z.city = 'عمان' and z.area in ('أبو السوس', 'أبو علندا', 'أبو نصير', 'أم أذينة', 'أم السماق', 'أم قصير', 'الأشرفية', 'الجامعة الأردنية', 'المحطة', 'اليادودة', 'جبل النزهة', 'رأس العين', 'ضاحية الأمير حسن', 'ضاحية الأمير راشد', 'عراق الأمير')))
  and not exists (select 1 from dlv_parcels p where p.zone_id = z.id)
  and not exists (select 1 from dlv_merchants m where m.zone_id = z.id);

insert into dlv_zones (city, area, default_price)
select 'عمان', a, 2.5 from (values
  ('الدوار الأول'),
  ('الدوار الثاني'),
  ('الدوار الثالث'),
  ('الدوار الرابع'),
  ('الدوار الخامس'),
  ('جبل عمان'),
  ('عبدون'),
  ('المستشفى الإسلامي'),
  ('دوار المشاغل'),
  ('المدينة الرياضية'),
  ('ضاحية الروضة'),
  ('الشميساني'),
  ('وادي صقرة'),
  ('اللويبدة'),
  ('العبدلي'),
  ('جبل الحسين'),
  ('مستشفى الاردن'),
  ('المستشفى التخصصي'),
  ('جبل القلعة'),
  ('وادي الحدادة'),
  ('المستندة'),
  ('جبل الزهور'),
  ('ماركا الجنوبية'),
  ('خريبة السوق'),
  ('الوحدات'),
  ('ضاحية الاستقلال'),
  ('مستشفى الخالدي'),
  ('ضاحية الحاج حسن'),
  ('جبل التاج'),
  ('جبل الجوفة'),
  ('وسط البلد'),
  ('حي نزال'),
  ('المصدار'),
  ('السفارة الصينية'),
  ('المرقب'),
  ('شارع عرار'),
  ('السفارة الامريكية'),
  ('مستشفى فرح'),
  ('جامعة العلوم الاسلامية'),
  ('مستشفى الرويال'),
  ('ام الحيران'),
  ('دوار الحمايدة'),
  ('جبل النصر'),
  ('صالحية العابد'),
  ('طبربور'),
  ('استقلال مول'),
  ('محكمة جنوب عمان'),
  ('اسكان الصيادلة'),
  ('ضاحية الفاروق'),
  ('السوق المركزي'),
  ('مستشفى الامل'),
  ('مستشفى الملكة علياء'),
  ('جبل المريخ'),
  ('مستشفى الحياة'),
  ('عرجان'),
  ('ماركا الشمالية'),
  ('ابو علندا'),
  ('القويسمة'),
  ('ام نوارة'),
  ('الهاشمي الشمالي'),
  ('الهاشمي الجنوبي'),
  ('جبل النزهه'),
  ('جبل القصور'),
  ('جبل المناره'),
  ('مخيم الحسين'),
  ('جبل النظيف'),
  ('حي عدن'),
  ('مجمع المحطة'),
  ('الجبل الاخضر'),
  ('شارع الاستقلال'),
  ('مستشفى البشير'),
  ('ضاحية الامير حسن'),
  ('راس العين'),
  ('المهاجرين'),
  ('كلية حطين'),
  ('دوار الجمرك'),
  ('دوار الشرق الاوسط'),
  ('ضاحية الياسمين'),
  ('ربوة عبدون'),
  ('الاشرفية'),
  ('الحرشة'),
  ('شارع الامير محمد'),
  ('ام قصير'),
  ('شارع الحزام'),
  ('دوار الداخلية'),
  ('نادي السباق'),
  ('مستشفى ماركا التخصصي'),
  ('مستشفى ماركا العسكري'),
  ('حي الارمن'),
  ('حي الطفايلة'),
  ('مستشفى الامير حمزة'),
  ('المقابلين'),
  ('الفحيص'),
  ('شارع مكة'),
  ('الدوار السادس'),
  ('الدوار السابع'),
  ('الدوار الثامن'),
  ('مستشفى العيون التخصصي'),
  ('عين الباشا'),
  ('دير غبار'),
  ('الديار'),
  ('الصويفية'),
  ('السهل'),
  ('الرونق'),
  ('البيادر'),
  ('عراق الامير'),
  ('وادي السير'),
  ('الروابي'),
  ('ام اذينة'),
  ('الصالحين'),
  ('خلدا'),
  ('تلاع العلي'),
  ('حي البركة'),
  ('تلاع العلي الشمالي'),
  ('الرابية'),
  ('الجاردنز'),
  ('شارع عبدالله غوشة'),
  ('مجمع جبر'),
  ('شارع وصفي التل'),
  ('ام السماق'),
  ('المدينة الطبية'),
  ('شارع المدينة الطبية'),
  ('الرباحية'),
  ('الجندويل'),
  ('الكرسي'),
  ('اشارة الدوريات'),
  ('دابوق'),
  ('صويلح'),
  ('شارع الجامعة الاردنية'),
  ('الجامعة الاردنية'),
  ('ضاحية الرشيد'),
  ('حي الجامعة'),
  ('الجبيهة'),
  ('ابن عوف'),
  ('ابو نصير'),
  ('شفا بدران'),
  ('شارع الاردن (يحسب حسب المسافة فقط)'),
  ('حي الزيتونة'),
  ('حي الديوان'),
  ('الكمالية'),
  ('جامعة العلوم التطبيقية'),
  ('طريق المطار'),
  ('الكوم'),
  ('مرج الفرس'),
  ('حي المنصور'),
  ('حي الخالدلين'),
  ('اليادوده'),
  ('البنيات'),
  ('شارع الحرية'),
  ('وادي الرمم'),
  ('شارع الاذاعة'),
  ('مكة مول'),
  ('دائرة الافتاء'),
  ('مدارس الحصاد التربوي'),
  ('المختار مول'),
  ('قرية النخيل'),
  ('مجمع الاعمال'),
  ('ابو السوس'),
  ('مدارس الاتحاد'),
  ('ضاحية الامير راشد'),
  ('مستشفى عبدالهادي'),
  ('طلوع نيفين'),
  ('دوار الواحة'),
  ('دوار الكيلو'),
  ('دوار المدينة الطبية'),
  ('دوار الشعب'),
  ('دوار خلدا'),
  ('مشفى الحرمين'),
  ('كلية المجتمع العربي'),
  ('شارع المدينة المنورة'),
  ('ستي مول'),
  ('عمان مول'),
  ('ياسر مول'),
  ('نفق الصحافة'),
  ('جامعة عمان المفتوحة'),
  ('صافوط'),
  ('البقعة'),
  ('جاوا'),
  ('مرج الحمام'),
  ('حي الصحابة'),
  ('جبل الحديد'),
  ('ضاحية النخيل'),
  ('كلية لومينوس'),
  ('ضاحية الامير علي'),
  ('جامعة البترا'),
  ('وزارة الثقافة'),
  ('الظهير'),
  ('حي الرونق'),
  ('مجدي مول'),
  ('ضاحية الحسين'),
  ('ضاحية الأقصى'),
  ('بدر الجديدة'),
  ('الجويدة'),
  ('الذراع الغربي'),
  ('ناعور'),
  ('الطنيب'),
  ('سحاب'),
  ('الموقر'),
  ('الجيزة')
) v(a)
on conflict (city, area) do nothing;

-- عمان: «مناطق أخرى» لأي منطقة مش بالقائمة (العنوان بيصير إجباري)
insert into dlv_zones (city, area, default_price) values ('عمان', 'مناطق أخرى', 2.5) on conflict (city, area) do nothing;

-- المحافظات: سطر واحد لكل محافظة (المدينة = المنطقة)
insert into dlv_zones (city, area, default_price)
select g, g, p from (values ('الزرقاء', 3), ('البلقاء', 3), ('مادبا', 3), ('إربد', 3.5), ('جرش', 3.5), ('عجلون', 3.5), ('المفرق', 3.5), ('الكرك', 4), ('الطفيلة', 4), ('معان', 4), ('العقبة', 4)) v(g, p)
on conflict (city, area) do nothing;
