create extension if not exists pgcrypto;

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  categories text[] not null default '{}'::text[],
  quantity integer not null default 1,
  unit text,
  room text,
  location_detail text,
  note text,
  aliases text[] default '{}'::text[],
  raw_input text,
  input_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.inventory_items
add column if not exists category text;

alter table public.inventory_items
add column if not exists categories text[] not null default '{}'::text[];

alter table public.inventory_items
add column if not exists quantity integer not null default 1;

alter table public.inventory_items
add column if not exists unit text;

alter table public.inventory_items
add column if not exists room text;

alter table public.inventory_items
add column if not exists location_detail text;

alter table public.inventory_items
add column if not exists note text;

alter table public.inventory_items
add column if not exists aliases text[] default '{}'::text[];

alter table public.inventory_items
add column if not exists raw_input text;

alter table public.inventory_items
add column if not exists input_batch_id uuid;

alter table public.inventory_items
add column if not exists created_at timestamptz not null default now();

alter table public.inventory_items
add column if not exists updated_at timestamptz not null default now();

create table if not exists public.inventory_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  room_name text not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (room_name, name)
);

create table if not exists public.wardrobe_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  categories text[] not null default '{}'::text[],
  quantity integer not null default 1,
  unit text,
  room text,
  location_detail text,
  note text,
  aliases text[] default '{}'::text[],
  raw_input text,
  input_batch_id uuid,
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.wardrobe_items
add column if not exists category text;

alter table public.wardrobe_items
add column if not exists categories text[] not null default '{}'::text[];

alter table public.wardrobe_items
add column if not exists quantity integer not null default 1;

alter table public.wardrobe_items
add column if not exists unit text;

alter table public.wardrobe_items
add column if not exists room text;

alter table public.wardrobe_items
add column if not exists location_detail text;

alter table public.wardrobe_items
add column if not exists note text;

alter table public.wardrobe_items
add column if not exists aliases text[] default '{}'::text[];

alter table public.wardrobe_items
add column if not exists raw_input text;

alter table public.wardrobe_items
add column if not exists input_batch_id uuid;

alter table public.wardrobe_items
add column if not exists image_path text;

alter table public.wardrobe_items
add column if not exists created_at timestamptz not null default now();

alter table public.wardrobe_items
add column if not exists updated_at timestamptz not null default now();

update public.inventory_items
set categories = regexp_split_to_array(category, '\s*/\s*')
where category is not null
  and btrim(category) <> ''
  and categories = '{}'::text[];

create or replace function public.normalize_inventory_category(raw text)
returns text
language sql
immutable
as $$
  select case btrim(coalesce(raw, ''))
    when '' then null
    when '护肤品' then '护肤品'
    when '美妆护肤' then '化妆品'
    when '化妆品' then '化妆品'
    when '彩妆' then '化妆品'
    when '美妆工具' then '化妆品'
    when '个护用品' then '个护用品'
    when '洗护用品' then '个护用品'
    when '美发工具' then '美发工具'
    when '清洁用品' then '清洁用品'
    when '配饰' then '配饰'
    when '电子产品' then '电子产品'
    when '小家电' then '家电'
    when '文具' then '文具'
    when '图书' then '图书'
    when '证件' then '证件资料'
    when '证件资料' then '证件资料'
    when '生活用品' then '生活用品'
    when '日常用品' then '生活用品'
    when '衣物' then '衣物'
    when '床品' then '家居用品'
    when '餐具' then '餐具'
    when '厨具' then '厨具'
    when '运动用品' then '运动用品'
    else '生活用品'
  end;
$$;

with normalized as (
  select
    item.id,
    array_remove(
      array_agg(
        distinct public.normalize_inventory_category(raw_category)
        order by public.normalize_inventory_category(raw_category)
      ),
      null
    ) as normalized_categories
  from public.inventory_items as item
  cross join lateral unnest(
    case
      when coalesce(array_length(item.categories, 1), 0) > 0 then item.categories
      when item.category is not null and btrim(item.category) <> '' then regexp_split_to_array(item.category, '\s*/\s*')
      else '{}'::text[]
    end
  ) as raw_category
  group by item.id
)
update public.inventory_items as item
set
  categories = normalized.normalized_categories,
  category = case
    when coalesce(array_length(normalized.normalized_categories, 1), 0) > 0
      then array_to_string(normalized.normalized_categories, ' / ')
    else null
  end
from normalized
where item.id = normalized.id;

insert into public.inventory_categories (name)
select distinct category_name
from (
  select unnest(categories) as category_name
  from public.inventory_items
  where coalesce(array_length(categories, 1), 0) > 0
) as category_values
where category_name is not null
  and btrim(category_name) <> ''
on conflict (name) do nothing;

insert into public.inventory_rooms (name)
select distinct room
from public.inventory_items
where room is not null
  and btrim(room) <> ''
on conflict (name) do nothing;

insert into public.inventory_locations (room_name, name)
select distinct room, location_detail
from public.inventory_items
where room is not null
  and btrim(room) <> ''
  and location_detail is not null
  and btrim(location_detail) <> ''
on conflict (room_name, name) do nothing;

update public.wardrobe_items
set categories = regexp_split_to_array(category, '\s*/\s*')
where category is not null
  and btrim(category) <> ''
  and categories = '{}'::text[];

with normalized as (
  select
    item.id,
    array_remove(
      array_agg(
        distinct public.normalize_inventory_category(raw_category)
        order by public.normalize_inventory_category(raw_category)
      ),
      null
    ) as normalized_categories
  from public.wardrobe_items as item
  cross join lateral unnest(
    case
      when coalesce(array_length(item.categories, 1), 0) > 0 then item.categories
      when item.category is not null and btrim(item.category) <> '' then regexp_split_to_array(item.category, '\s*/\s*')
      else '{}'::text[]
    end
  ) as raw_category
  group by item.id
)
update public.wardrobe_items as item
set
  categories = normalized.normalized_categories,
  category = case
    when coalesce(array_length(normalized.normalized_categories, 1), 0) > 0
      then array_to_string(normalized.normalized_categories, ' / ')
    else null
  end
from normalized
where item.id = normalized.id;

insert into public.inventory_categories (name)
select distinct category_name
from (
  select unnest(categories) as category_name
  from public.wardrobe_items
  where coalesce(array_length(categories, 1), 0) > 0
) as category_values
where category_name is not null
  and btrim(category_name) <> ''
on conflict (name) do nothing;

insert into public.inventory_rooms (name)
select distinct room
from public.wardrobe_items
where room is not null
  and btrim(room) <> ''
on conflict (name) do nothing;

insert into public.inventory_locations (room_name, name)
select distinct room, location_detail
from public.wardrobe_items
where room is not null
  and btrim(room) <> ''
  and location_detail is not null
  and btrim(location_detail) <> ''
on conflict (room_name, name) do nothing;

create index if not exists idx_inventory_items_name on public.inventory_items (name);
create index if not exists idx_inventory_items_category on public.inventory_items (category);
create index if not exists idx_inventory_items_room on public.inventory_items (room);
create index if not exists idx_inventory_items_input_batch_id on public.inventory_items (input_batch_id);
create index if not exists idx_inventory_items_created_at on public.inventory_items (created_at desc);
create index if not exists idx_wardrobe_items_name on public.wardrobe_items (name);
create index if not exists idx_wardrobe_items_category on public.wardrobe_items (category);
create index if not exists idx_wardrobe_items_room on public.wardrobe_items (room);
create index if not exists idx_wardrobe_items_input_batch_id on public.wardrobe_items (input_batch_id);
create index if not exists idx_wardrobe_items_created_at on public.wardrobe_items (created_at desc);
create index if not exists idx_inventory_categories_name on public.inventory_categories (name);
create index if not exists idx_inventory_rooms_name on public.inventory_rooms (name);
create index if not exists idx_inventory_locations_room_name on public.inventory_locations (room_name);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_inventory_items_updated_at on public.inventory_items;

create trigger trg_inventory_items_updated_at
before update on public.inventory_items
for each row
execute function public.set_updated_at();

drop trigger if exists trg_wardrobe_items_updated_at on public.wardrobe_items;

create trigger trg_wardrobe_items_updated_at
before update on public.wardrobe_items
for each row
execute function public.set_updated_at();

insert into storage.buckets (id, name, public)
values ('wardrobe-images', 'wardrobe-images', true)
on conflict (id) do update
set public = excluded.public;
