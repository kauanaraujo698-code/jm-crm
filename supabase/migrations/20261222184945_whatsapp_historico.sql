-- Conversas antigas do WhatsApp: entram marcadas como "antiga" e nunca acionam assistente, retorno automático ou disparo
alter table public.mensagens add column antiga boolean not null default false;
create index on public.mensagens(conversa_id,created_at desc,id desc);
alter table public.whats_config add column hist_total int not null default 0, add column hist_pct int, add column hist_em timestamptz;
-- nome e código interno (lid) de cada contato; mensagens que chegaram antes de sabermos o telefone esperam em whats_pendentes
create table public.whats_contatos(telefone text primary key, lid text, nome text);
create index on public.whats_contatos(lid);
create table public.whats_pendentes(id text primary key, lid text not null, item jsonb not null, created_at timestamptz not null default now());
create index on public.whats_pendentes(lid);
alter table public.whats_contatos enable row level security; alter table public.whats_pendentes enable row level security;
revoke all on public.whats_contatos, public.whats_pendentes from anon, authenticated;

-- item: j número, l se é código interno, n nome, m enviada por nós, i id, x texto, t segundos
create or replace function public.whats_importa(p jsonb, p_pct int default null) returns int language plpgsql security definer set search_path=public as $$
declare r jsonb; tels text[]; n int := 0;
begin
  perform pg_advisory_xact_lock(77101);
  insert into whats_pendentes(id,lid,item) select distinct on (e->>'i') e->>'i', e->>'j', e from jsonb_array_elements(p) e
    where (e->>'l')::boolean and not exists(select 1 from whats_contatos c where c.lid=e->>'j') on conflict do nothing;
  select jsonb_agg(e||jsonb_build_object('tel',t.tel)), array_agg(distinct t.tel) into r, tels from jsonb_array_elements(p) e
    cross join lateral (select case when (e->>'l')::boolean then (select c.telefone from whats_contatos c where c.lid=e->>'j' limit 1) else e->>'j' end tel) t where t.tel ~ '^\d{10,15}$';
  if r is not null then
    insert into conversas(telefone,nome,cliente_id,lead_id,ultima_em)
      select g.tel, coalesce(c.nome,l.nome,k.nome,g.nome), c.id, l.id, g.ult from (
        select e->>'tel' tel, max(nullif(e->>'n','')) filter (where not (e->>'m')::boolean) nome, max(to_timestamp((e->>'t')::bigint)) ult from jsonb_array_elements(r) e group by 1) g
      left join whats_contatos k on k.telefone=g.tel
      left join lateral (select x.id,x.nome from clientes x where right(regexp_replace(coalesce(x.whatsapp,''),'\D','','g'),8)=right(g.tel,8) or right(regexp_replace(coalesce(x.telefone,''),'\D','','g'),8)=right(g.tel,8) limit 1) c on true
      left join lateral (select x.id,x.nome from leads x where right(regexp_replace(coalesce(x.telefone,''),'\D','','g'),8)=right(g.tel,8) order by x.created_at desc limit 1) l on true
      on conflict (telefone) do nothing;
    insert into mensagens(conversa_id,autor,texto,gateway_id,created_at,antiga)
      select v.id, case when (e->>'m')::boolean then 'equipe' else 'cliente' end, left(e->>'x',4000), e->>'i', least(to_timestamp((e->>'t')::bigint),now()), true
      from jsonb_array_elements(r) e join conversas v on v.telefone=e->>'tel' order by (e->>'t')::bigint on conflict (gateway_id) do nothing;
    get diagnostics n=row_count;
    update conversas v set ultima_em=u.created_at, ultima_texto=left(u.texto,120),
      pausada_ate=case when eq.em+interval '12 hours'>now() then greatest(v.pausada_ate,eq.em+interval '12 hours') else v.pausada_ate end,
      bloqueado=v.bloqueado or coalesce(lower(regexp_replace(cl.texto,'[^[:alpha:]]','','g')) in ('sair','descadastrar') and cl.antiga,false)
    from unnest(tels) t join conversas w on w.telefone=t
      cross join lateral (select m.created_at,m.texto from mensagens m where m.conversa_id=w.id order by m.created_at desc,m.id desc limit 1) u
      left join lateral (select max(m.created_at) em from mensagens m where m.conversa_id=w.id and m.autor='equipe') eq on true
      left join lateral (select m.texto,m.antiga from mensagens m where m.conversa_id=w.id and m.autor='cliente' order by m.created_at desc,m.id desc limit 1) cl on true
    where v.id=w.id;
  end if;
  if n>0 or p_pct is not null then update whats_config set hist_total=hist_total+n, hist_pct=coalesce(p_pct,hist_pct), hist_em=now() where id=1; end if;
  return n;
end $$;
-- item: l código interno, t telefone, n nome
create or replace function public.whats_mapa(p jsonb) returns int language plpgsql security definer set search_path=public as $$
declare r jsonb;
begin
  perform pg_advisory_xact_lock(77101);
  insert into whats_contatos(telefone,lid,nome) select distinct on (e->>'t') e->>'t', nullif(e->>'l',''), nullif(e->>'n','') from jsonb_array_elements(p) e where e->>'t' ~ '^\d{10,15}$' order by e->>'t', e->>'n' nulls last
    on conflict (telefone) do update set lid=coalesce(excluded.lid,whats_contatos.lid), nome=coalesce(excluded.nome,whats_contatos.nome);
  update conversas v set nome=k.nome from whats_contatos k, jsonb_array_elements(p) e where k.telefone=e->>'t' and v.telefone=k.telefone and v.nome is null and k.nome is not null;
  with d as (delete from whats_pendentes q using whats_contatos k where k.lid=q.lid and q.lid in (select e->>'l' from jsonb_array_elements(p) e) returning q.item||jsonb_build_object('l',false,'j',k.telefone) i) select jsonb_agg(i) into r from d;
  return case when r is null then 0 else public.whats_importa(r) end;
end $$;
revoke all on function public.whats_importa(jsonb,int), public.whats_mapa(jsonb) from public, anon, authenticated;
grant execute on function public.whats_importa(jsonb,int), public.whats_mapa(jsonb) to service_role;

-- conversa antiga não conta para retorno automático nem como autorização para disparo
create or replace function public.followups_devidos() returns table(conversa_id uuid, telefone text, nome text, etapa int) language sql stable security definer set search_path=public as $$
  select v.id, v.telefone, coalesce(l.nome,v.nome), v.followup_etapa+1 from public.conversas v cross join public.whats_config g left join public.leads l on l.id=v.lead_id
  cross join lateral (select max(created_at) filter (where autor='cliente') cli, (array_agg(autor order by created_at desc,id desc))[1] ult, count(*) filter (where autor='equipe' and created_at>now()-interval '12 hours') eq from public.mensagens m where m.conversa_id=v.id and not m.antiga) x
  where not v.bloqueado and not v.precisa_humano and v.cliente_id is null and x.cli is not null and x.ult<>'cliente' and x.eq=0
    and v.followup_etapa<cardinality(g.followup_dias) and coalesce(l.etapa,'Novo') in ('Novo','Em atendimento')
    and now()-x.cli >= make_interval(days=>g.followup_dias[v.followup_etapa+1]) and now()-x.cli < make_interval(days=>g.followup_dias[cardinality(g.followup_dias)]+5)
  order by x.cli $$;
create or replace function public.publico_disparo(p_grupo text, p_finalidade text default null, p_tipo text default null) returns table(telefone text, nome text) language sql stable security definer set search_path=public as $$
  select distinct on (right(t.tel,8)) t.tel, t.nome from (
    select public.tel_norm(coalesce(nullif(c.whatsapp,''),c.telefone)) tel, c.nome from public.clientes c
      where c.aceita_whatsapp and p_finalidade is null and p_tipo is null and p_grupo in ('Todos','Clientes','Proprietário','Inquilino','Comprador','Fiador') and (p_grupo in ('Todos','Clientes') or p_grupo=any(c.papeis))
    union all
    select public.tel_norm(l.telefone), l.nome from public.leads l where p_grupo in ('Todos','Interessados') and l.etapa<>'Fechado'
      and (l.aceita_whatsapp or exists(select 1 from public.conversas v join public.mensagens m on m.conversa_id=v.id and m.autor='cliente' and not m.antiga where right(v.telefone,8)=right(regexp_replace(coalesce(l.telefone,''),'\D','','g'),8)))
      and (p_finalidade is null or l.finalidade=p_finalidade) and (p_tipo is null or l.tipo is null or l.tipo=p_tipo)) t
  where t.tel is not null and public.pode('config') and public.ve_tudo()
    and not exists(select 1 from public.conversas q where q.bloqueado and right(q.telefone,8)=right(t.tel,8))
    and not exists(select 1 from public.campanha_itens i where right(i.telefone,8)=right(t.tel,8) and i.status='Enviado' and i.enviado_em>now()-interval '7 days')
  order by right(t.tel,8), t.nome $$;

-- Servidor próprio do WhatsApp (pasta servidor-whatsapp): a sessão do aparelho fica aqui, só para a função "whatsapp"
create table public.whats_sessao(chave text primary key, valor text not null, updated_at timestamptz not null default now());
alter table public.whats_sessao enable row level security; revoke all on public.whats_sessao from anon, authenticated;
create or replace function public.whats_sessao_tira(p jsonb) returns void language sql security definer set search_path=public as $$ delete from whats_sessao where chave in (select jsonb_array_elements_text(p)) $$;
revoke all on function public.whats_sessao_tira(jsonb) from public, anon, authenticated; grant execute on function public.whats_sessao_tira(jsonb) to service_role;
alter table public.conversas add column sem_whatsapp boolean not null default false;
-- número sem WhatsApp não conta como falha de conexão (p_ok nulo)
create or replace function public.whats_resultado(p_id bigint, p_ok boolean, p_erro text default null) returns void language plpgsql security definer set search_path=public as $$
begin
  update public.whats_envios set status=case when p_ok then 'enviado' else 'falhou' end, erro=left(p_erro,300) where id=p_id;
  if p_ok then update public.whats_config set falhas=0 where id=1 and falhas>0;
  elsif p_ok=false then update public.whats_config set falhas=falhas+1, pausado=pausado or falhas+1>=3, motivo_pausa=case when falhas+1>=3 and not pausado then '3 falhas seguidas no envio' else motivo_pausa end where id=1; end if;
end $$;
