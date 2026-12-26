-- Run once, after database.sql
alter table profiles add column lat double precision, add column lng double precision,
  add column visit_charge int not null default 300 check (visit_charge between 0 and 10000);
alter table jobs add column visit_charge int;
grant update (lat, lng, visit_charge) on profiles to authenticated;
create policy edit_me on profiles for update using (id = auth.uid()) with check (id = auth.uid());
grant insert (mechanic_id) on jobs to authenticated;

drop policy see_jobs on jobs;
create policy see_jobs on jobs for select using (driver_id = auth.uid() or mechanic_id = auth.uid());

create function set_charge() returns trigger language plpgsql security definer set search_path = public as $$
begin
  select visit_charge into new.visit_charge from profiles
    where id = new.mechanic_id and role = 'mechanic' and verified;
  if not found then raise exception 'Choose a verified mechanic.'; end if;
  return new;
end $$;
create trigger jobs_charge before insert on jobs for each row execute function set_charge();

create function nearby_mechanics(my_lat double precision, my_lng double precision)
returns table (id uuid, name text, visit_charge int, km numeric)
language sql security definer set search_path = public stable as $$
  select p.id, p.name, p.visit_charge,
    round((6371 * 2 * asin(sqrt(power(sin(radians(p.lat - my_lat) / 2), 2) +
      cos(radians(my_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - my_lng) / 2), 2))))::numeric, 1) as km
  from profiles p where p.role = 'mechanic' and p.verified and p.lat is not null and auth.uid() is not null
  order by km limit 10
$$;

create or replace function move_job(job bigint, action text) returns void language plpgsql security definer set search_path = public as $$
begin
  if action = 'accept' and my_role() = 'mechanic' then
    update jobs set status = 'accepted' where id = job and mechanic_id = auth.uid() and status = 'waiting';
  elsif action = 'done' then
    update jobs set status = 'done' where id = job and mechanic_id = auth.uid() and status = 'accepted';
  elsif action = 'cancel' then
    update jobs set status = 'cancelled' where id = job and driver_id = auth.uid() and status in ('waiting','accepted');
  end if;
  if not found then raise exception 'Not possible. Refresh and try again.'; end if;
end $$;
