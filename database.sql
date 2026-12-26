create table profiles (
  id uuid primary key references auth.users,
  role text not null check (role in ('driver','mechanic')),
  name text not null,
  phone text not null,
  verified boolean not null default false
);
create table jobs (
  id bigint generated always as identity primary key,
  driver_id uuid not null default auth.uid() references profiles,
  mechanic_id uuid references profiles,
  problem text not null,
  place text not null,
  lat double precision,
  lng double precision,
  status text not null default 'waiting' check (status in ('waiting','accepted','done','cancelled')),
  created_at timestamptz not null default now()
);
create function my_role() returns text language sql security definer set search_path = public stable as
$$ select case when role = 'driver' then 'driver' when verified then 'mechanic' end from profiles where id = auth.uid() $$;

alter table profiles enable row level security;
alter table jobs enable row level security;
revoke insert, update, delete on profiles, jobs from anon, authenticated;
grant insert (id, role, name, phone) on profiles to authenticated;
grant insert (problem, place, lat, lng) on jobs to authenticated;

create policy add_me on profiles for insert with check (id = auth.uid());
create policy see_profiles on profiles for select using (
  id = auth.uid() or exists (select 1 from jobs j where
    (j.driver_id = auth.uid() and j.mechanic_id = profiles.id) or
    (j.mechanic_id = auth.uid() and j.driver_id = profiles.id)));
create policy add_job on jobs for insert with check (driver_id = auth.uid() and my_role() = 'driver');
create policy see_jobs on jobs for select using (
  driver_id = auth.uid() or mechanic_id = auth.uid() or (status = 'waiting' and my_role() = 'mechanic'));

create function move_job(job bigint, action text) returns void language plpgsql security definer set search_path = public as $$
begin
  if action = 'accept' and my_role() = 'mechanic' then
    update jobs set status = 'accepted', mechanic_id = auth.uid() where id = job and status = 'waiting';
  elsif action = 'done' then
    update jobs set status = 'done' where id = job and mechanic_id = auth.uid() and status = 'accepted';
  elsif action = 'cancel' then
    update jobs set status = 'cancelled' where id = job and driver_id = auth.uid() and status in ('waiting','accepted');
  end if;
  if not found then raise exception 'Not possible. Refresh and try again.'; end if;
end $$;
