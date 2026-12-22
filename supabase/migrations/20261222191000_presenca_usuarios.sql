-- Quem está usando o sistema: último sinal de cada usuário, visível só para quem gerencia usuários
create table public.acessos(user_id uuid primary key references public.profiles(id) on delete cascade, visto_em timestamptz not null default now());
alter table public.acessos enable row level security; revoke all on public.acessos from anon, authenticated;
create or replace function public.presenca() returns json language plpgsql security definer set search_path=public as $$
begin
  if (public.eu()).id is null then return null; end if;
  insert into acessos(user_id) values(auth.uid()) on conflict(user_id) do update set visto_em=now();
  if not public.pode('usuarios') then return null; end if;
  return (select json_object_agg(user_id, extract(epoch from now()-visto_em)::int) from acessos);
end $$;
revoke all on function public.presenca() from public, anon; grant execute on function public.presenca() to authenticated;
