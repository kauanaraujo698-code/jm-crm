-- O número é o principal da imobiliária: por padrão o assistente só atende contatos novos; quem já falava com a equipe gera aviso
alter table public.whats_config add column agente_so_novos boolean not null default true;
alter table public.conversas add column conhecido boolean not null default false;
grant update(agente_so_novos) on public.whats_config to authenticated;
grant update(conhecido) on public.conversas to authenticated;
create or replace function public.marca_conhecido() returns trigger language plpgsql security definer set search_path=public as $$
begin update conversas set conhecido=true where not conhecido and id in (select conversa_id from novas where antiga and autor='equipe'); return null; end $$;
create trigger ms_conhecido after insert on public.mensagens referencing new table as novas for each statement execute function public.marca_conhecido();
revoke all on function public.marca_conhecido() from public, anon, authenticated;
create index on public.analises_renda(fiador_id); create index on public.analises_renda(imovel_id); create index on public.contratos(fiador_id); create index on public.imoveis(corretor_id);
create index on public.imovel_avisos(lead_id); create index on public.promissorias(credor_id); create index on public.promissorias(devedor_id); create index on public.push_aparelhos(user_id);
