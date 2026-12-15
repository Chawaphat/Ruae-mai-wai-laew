-- public.rls_auto_enable() is the function behind the `ensure_rls` event trigger.
-- Event triggers do not check EXECUTE privileges when they fire, so API roles
-- never need to call it. Remove it from the PostgREST RPC surface.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
