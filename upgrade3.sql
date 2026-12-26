-- Run once, after upgrade2.sql
create extension if not exists pg_net;
alter table profiles add column upi_id text;
grant update (upi_id) on profiles to authenticated;
alter table jobs add column amount int check (amount between 1 and 500000),
  add column paid boolean not null default false;

create table push_tokens (user_id uuid primary key default auth.uid() references auth.users, token text not null);
alter table push_tokens enable row level security;
create policy own_token on push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create function notify_job() returns trigger language plpgsql security definer set search_path = public as $$
declare target uuid; msg text;
begin
  if tg_op = 'INSERT' then target := new.mechanic_id; msg := 'New job: ' || new.problem;
  elsif new.status = old.status then return new;
  elsif new.status = 'accepted' then target := new.driver_id; msg := 'Mechanic is on the way';
  elsif new.status = 'done' then target := new.driver_id; msg := 'Repair done. Please pay.';
  else target := new.mechanic_id; msg := 'Job cancelled';
  end if;
  perform net.http_post(url := 'https://exp.host/--/api/v2/push/send',
    body := jsonb_build_object('to', token, 'title', 'Truck Help', 'body', msg, 'sound', 'default', 'channelId', 'default'))
    from push_tokens where user_id = target;
  return new;
end $$;
create trigger jobs_notify after insert or update on jobs for each row execute function notify_job();

create function finish(job bigint, bill int) returns void language sql security definer set search_path = public as
$$ update jobs set status = 'done', amount = bill where id = job and mechanic_id = auth.uid() and status = 'accepted' $$;
create function confirm_paid(job bigint) returns void language sql security definer set search_path = public as
$$ update jobs set paid = true where id = job and mechanic_id = auth.uid() and status = 'done' $$;
