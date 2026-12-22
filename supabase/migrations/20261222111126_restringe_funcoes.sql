alter function public.tocar_updated() set search_path=public;
revoke execute on function public.eu(), public.pode(text), public.e_admin(), public.ve_tudo(), public.gerar_alugueis(date), public.aplicar_reajuste(uuid,numeric,date), public.novo_usuario(), public.protege_perfil(), public.tocar_updated(), public.precisa_admin() from public, anon;
revoke execute on function public.novo_usuario(), public.protege_perfil(), public.tocar_updated() from authenticated;
grant execute on function public.eu(), public.pode(text), public.e_admin(), public.ve_tudo(), public.gerar_alugueis(date), public.aplicar_reajuste(uuid,numeric,date), public.precisa_admin() to authenticated;
grant execute on function public.precisa_admin() to anon;
