-- Run once, after upgrade.sql
alter table jobs add column mech_lat double precision, add column mech_lng double precision,
  add column rating int check (rating between 1 and 5);

create function track(job bigint, my_lat double precision, my_lng double precision) returns void
language sql security definer set search_path = public as
$$ update jobs set mech_lat = my_lat, mech_lng = my_lng where id = job and mechanic_id = auth.uid() and status = 'accepted' $$;

create function rate(job bigint, stars int) returns void language sql security definer set search_path = public as
$$ update jobs set rating = stars where id = job and driver_id = auth.uid() and status = 'done' and rating is null $$;

drop function nearby_mechanics(double precision, double precision);
create function nearby_mechanics(my_lat double precision, my_lng double precision)
returns table (id uuid, name text, visit_charge int, km numeric, stars numeric)
language sql security definer set search_path = public stable as $$
  select p.id, p.name, p.visit_charge,
    round((6371 * 2 * asin(sqrt(power(sin(radians(p.lat - my_lat) / 2), 2) +
      cos(radians(my_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - my_lng) / 2), 2))))::numeric, 1) as km,
    (select round(avg(j.rating), 1) from jobs j where j.mechanic_id = p.id)
  from profiles p where p.role = 'mechanic' and p.verified and p.lat is not null and auth.uid() is not null
  order by km limit 10
$$;
