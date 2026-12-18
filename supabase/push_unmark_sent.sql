-- Nimmt die „verschickt“-Markierung einer Erinnerung zurück, wenn kein Gerät sie erhalten hat.
-- Nur für die Edge Function „reminders“ (service_role) aufrufbar.
create or replace function public.push_unmark_sent(p_todo uuid) returns void
language sql security definer set search_path = '' as $$ delete from private.push_sent where todo_id = p_todo $$;
revoke execute on function public.push_unmark_sent(uuid) from public, anon, authenticated;
grant execute on function public.push_unmark_sent(uuid) to service_role;
