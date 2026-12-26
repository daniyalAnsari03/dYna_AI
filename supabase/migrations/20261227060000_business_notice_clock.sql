-- dYna Business, notifications: the clock. Once a minute the database looks whether a time is over,
-- a night summary is due or old money has to be told, and asks the server to ring when something waits.
-- pg_cron and pg_net are part of Supabase and cost nothing more. The address takes nothing in and tells
-- nothing; it only sends what waits, so it needs no secret.
begin;
set local lock_timeout = '5s';

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('dyna-business-notices', '* * * * *', $job$
  select net.http_post(url := 'https://dyna-ai-api.vercel.app/business/notices/run', body := '{}'::jsonb, timeout_milliseconds := 20000)
  from public.biz_notice_tick(now()) as t(waiting) where t.waiting > 0
$job$);

commit;
