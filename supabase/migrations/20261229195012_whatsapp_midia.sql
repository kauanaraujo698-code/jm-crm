-- Fotos, áudios, vídeos e documentos nas conversas. A descrição fica na mensagem; o arquivo só é guardado quando chega ao vivo ou quando alguém abre.
alter table public.mensagens add column midia jsonb;
create index on public.mensagens((midia->>'arq')) where midia ? 'arq';
-- ref: endereço e chave do arquivo no WhatsApp, só para o servidor
create table public.whats_midia(gateway_id text primary key, info jsonb not null, ref text not null, created_at timestamptz not null default now());
alter table public.whats_midia enable row level security; revoke all on public.whats_midia from anon, authenticated;
create or replace function public.mensagem_midia() returns trigger language plpgsql security definer set search_path=public as $$
begin select info into new.midia from whats_midia where gateway_id=new.gateway_id for share; return new; end $$;
create trigger ms_midia before insert on public.mensagens for each row when (new.gateway_id is not null and new.midia is null) execute function public.mensagem_midia();
-- itens: id, info, ref
create or replace function public.whats_midia_poe(p jsonb) returns void language plpgsql security definer set search_path=public as $$
begin
  insert into whats_midia(gateway_id,info,ref) select distinct on (e->>'id') e->>'id', e->'info', e->>'ref' from jsonb_array_elements(p) e on conflict do nothing;
  update mensagens m set midia=w.info from whats_midia w, jsonb_array_elements(p) e where w.gateway_id=e->>'id' and m.gateway_id=w.gateway_id and m.midia is null;
end $$;
create or replace function public.whats_midia_muda(p_id text, p jsonb) returns void language plpgsql security definer set search_path=public as $$
begin
  update whats_midia set info=(info-'falhou')||p where gateway_id=p_id;
  update mensagens m set midia=w.info from whats_midia w where w.gateway_id=p_id and m.gateway_id=p_id;
end $$;
revoke all on function public.mensagem_midia(), public.whats_midia_poe(jsonb), public.whats_midia_muda(text,jsonb) from public, anon, authenticated;
grant execute on function public.whats_midia_poe(jsonb), public.whats_midia_muda(text,jsonb) to service_role;
insert into storage.buckets(id,name,public,file_size_limit) values('whatsapp','whatsapp',false,26214400);
-- vê o arquivo quem vê a mensagem
create policy wm_arq_sel on storage.objects for select to authenticated using (bucket_id='whatsapp' and exists(select 1 from public.mensagens m where m.midia->>'arq'=objects.name));
