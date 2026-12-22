-- Follow-up, disparo e aniversário, todos com a mesma trava dos avisos
alter table public.whats_config add column followup_ligado boolean not null default false, add column followup_dias int[] not null default '{1,3,7,15}', add column msg_followup text,
  add column aniversario_ligado boolean not null default false, add column msg_aniversario text;
grant update(followup_ligado,followup_dias,msg_followup,aniversario_ligado,msg_aniversario) on public.whats_config to authenticated;
alter table public.conversas add column followup_etapa int not null default 0;
alter table public.leads add column aceita_whatsapp boolean not null default false;
create table public.aniversarios(cliente_id uuid references public.clientes(id) on delete cascade, ano int, created_at timestamptz default now(), primary key(cliente_id,ano));
create table public.campanhas(
  id uuid primary key default gen_random_uuid(), nome text not null check (length(nome) between 1 and 80), texto text not null check (length(texto) between 10 and 900),
  status text not null default 'Enviando' check (status in ('Enviando','Pausada','Concluída','Cancelada')), created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create table public.campanha_itens(
  id bigint generated always as identity primary key, campanha_id uuid not null references public.campanhas(id) on delete cascade,
  telefone text not null, nome text, status text not null default 'Na fila', erro text, enviado_em timestamptz, unique(campanha_id,telefone)
);
create index on public.campanha_itens(campanha_id,status);
alter table public.aniversarios enable row level security; alter table public.campanhas enable row level security; alter table public.campanha_itens enable row level security;
revoke insert, update, delete on public.campanhas, public.campanha_itens, public.aniversarios from anon, authenticated;
grant update(status) on public.campanhas to authenticated; grant insert on public.aniversarios to authenticated;
create policy an_v on public.aniversarios for select to authenticated using (public.pode('clientes'));
create policy an_i on public.aniversarios for insert to authenticated with check (public.pode('clientes') and exists(select 1 from public.clientes c where c.id=cliente_id));
create policy cp_sel on public.campanhas for select to authenticated using (public.pode('config') and public.ve_tudo());
create policy cp_upd on public.campanhas for update to authenticated using (public.pode('config') and public.ve_tudo()) with check (public.pode('config') and public.ve_tudo());
create policy ci_sel on public.campanha_itens for select to authenticated using (public.pode('config') and public.ve_tudo());

create or replace function public.tel_norm(t text) returns text language sql immutable set search_path=public as
$$ select case when length(d) in (10,11) then '55'||d when length(d) in (12,13) and d like '55%' then d end from (select regexp_replace(coalesce(t,''),'\D','','g') d) x $$;

-- quem pode receber um disparo: autorizou no cadastro ou já escreveu para a imobiliária; nunca quem pediu SAIR
create or replace function public.publico_disparo(p_grupo text, p_finalidade text default null, p_tipo text default null) returns table(telefone text, nome text) language sql stable security definer set search_path=public as $$
  select distinct on (right(t.tel,8)) t.tel, t.nome from (
    select public.tel_norm(coalesce(nullif(c.whatsapp,''),c.telefone)) tel, c.nome from public.clientes c
      where c.aceita_whatsapp and p_finalidade is null and p_tipo is null and p_grupo in ('Todos','Clientes','Proprietário','Inquilino','Comprador','Fiador') and (p_grupo in ('Todos','Clientes') or p_grupo=any(c.papeis))
    union all
    select public.tel_norm(l.telefone), l.nome from public.leads l where p_grupo in ('Todos','Interessados') and l.etapa<>'Fechado'
      and (l.aceita_whatsapp or exists(select 1 from public.conversas v join public.mensagens m on m.conversa_id=v.id and m.autor='cliente' where right(v.telefone,8)=right(regexp_replace(coalesce(l.telefone,''),'\D','','g'),8)))
      and (p_finalidade is null or l.finalidade=p_finalidade) and (p_tipo is null or l.tipo is null or l.tipo=p_tipo)) t
  where t.tel is not null and public.pode('config') and public.ve_tudo()
    and not exists(select 1 from public.conversas q where q.bloqueado and right(q.telefone,8)=right(t.tel,8))
    and not exists(select 1 from public.campanha_itens i where right(i.telefone,8)=right(t.tel,8) and i.status='Enviado' and i.enviado_em>now()-interval '7 days')
  order by right(t.tel,8), t.nome $$;
create or replace function public.criar_disparo(p_nome text, p_texto text, p_grupo text, p_finalidade text default null, p_tipo text default null) returns json language plpgsql security definer set search_path=public as $$
declare novo uuid; n int;
begin
  if not (public.pode('config') and public.ve_tudo()) then raise exception 'Sem permissão'; end if;
  if exists(select 1 from public.campanhas where status in ('Enviando','Pausada')) then raise exception 'Já existe um disparo em andamento'; end if;
  insert into public.campanhas(nome,texto) values(trim(p_nome),trim(p_texto)) returning id into novo;
  insert into public.campanha_itens(campanha_id,telefone,nome) select novo, telefone, nome from public.publico_disparo(p_grupo,p_finalidade,p_tipo) limit 200;
  get diagnostics n=row_count; if n=0 then raise exception 'Ninguém neste grupo pode receber'; end if;
  return json_build_object('id',novo,'total',n);
end $$;

create or replace function public.followups_devidos() returns table(conversa_id uuid, telefone text, nome text, etapa int) language sql stable security definer set search_path=public as $$
  select v.id, v.telefone, coalesce(l.nome,v.nome), v.followup_etapa+1 from public.conversas v cross join public.whats_config g left join public.leads l on l.id=v.lead_id
  cross join lateral (select max(created_at) filter (where autor='cliente') cli, (array_agg(autor order by id desc))[1] ult, count(*) filter (where autor='equipe' and created_at>now()-interval '12 hours') eq from public.mensagens m where m.conversa_id=v.id) x
  where not v.bloqueado and not v.precisa_humano and v.cliente_id is null and x.cli is not null and x.ult<>'cliente' and x.eq=0
    and v.followup_etapa<cardinality(g.followup_dias) and coalesce(l.etapa,'Novo') in ('Novo','Em atendimento')
    and now()-x.cli >= make_interval(days=>g.followup_dias[v.followup_etapa+1]) and now()-x.cli < make_interval(days=>g.followup_dias[cardinality(g.followup_dias)]+5)
  order by x.cli $$;
create or replace function public.aniversarios_devidos() returns table(cliente_id uuid, telefone text, nome text) language sql stable security definer set search_path=public as $$
  select c.id, public.tel_norm(coalesce(nullif(c.whatsapp,''),c.telefone)), c.nome from public.clientes c
  where c.aceita_whatsapp and c.tipo_pessoa='PF' and c.nascimento is not null and public.tel_norm(coalesce(nullif(c.whatsapp,''),c.telefone)) is not null
    and (to_char(c.nascimento,'MMDD')=to_char(public.hoje_br(),'MMDD') or (to_char(c.nascimento,'MMDD')='0229' and to_char(public.hoje_br(),'MMDD')='0228' and to_char(public.hoje_br()+1,'MMDD')='0301'))
    and not exists(select 1 from public.aniversarios a where a.cliente_id=c.id and a.ano=extract(year from public.hoje_br()))
    and not exists(select 1 from public.conversas q where q.bloqueado and right(q.telefone,8)=right(regexp_replace(coalesce(nullif(c.whatsapp,''),c.telefone),'\D','','g'),8)) $$;

-- próximo envio automático: um por vez, na ordem aniversário, aviso de aluguel, retorno, disparo
create or replace function public.whats_proximo() returns json language plpgsql security definer set search_path=public as $$
declare g public.whats_config; r record;
begin
  select * into g from public.whats_config where id=1;
  if g.aniversario_ligado then select * into r from public.aniversarios_devidos() limit 1; if found then return json_build_object('tipo','aniversario','cliente_id',r.cliente_id,'telefone',r.telefone,'nome',r.nome,'msg',g.msg_aniversario); end if; end if;
  if g.avisos_ligado then select a.*, c.msg_antes, c.msg_depois into r from public.avisos_devidos() a cross join public.config c
      where public.tel_norm(a.telefone) is not null and not exists(select 1 from public.whats_envios e where e.classe='aviso' and right(e.telefone,8)=right(a.telefone,8) and e.created_at>now()-interval '24 hours') limit 1;
    if found then return json_build_object('tipo','aviso','aluguel_id',r.aluguel_id,'regra',r.regra,'telefone',public.tel_norm(r.telefone),'nome',r.nome,'vencimento',r.vencimento,'total',r.total,'msg',case when r.dias>0 then r.msg_depois else r.msg_antes end); end if; end if;
  if g.opiniao_ligado then select o.* into r from public.opinioes_devidas() o limit 1; if found then return json_build_object('tipo','opiniao','visita_id',r.visita_id,'telefone',r.telefone,'nome',r.nome,'codigo',r.codigo,'msg',g.msg_opiniao); end if; end if;
  if g.imovel_novo_ligado then select o.* into r from public.imoveis_novos_devidos() o limit 1; if found then return json_build_object('tipo','imovel_novo','lead_id',r.lead_id,'imovel_id',r.imovel_id,'telefone',r.telefone,'nome',r.nome,'codigo',r.codigo,'imovel',r.titulo,'total',r.valor,'msg',g.msg_imovel_novo); end if; end if;
  if g.followup_ligado then select f.* into r from public.followups_devidos() f where not exists(select 1 from public.whats_envios e where e.classe='aviso' and e.telefone=f.telefone and e.created_at>now()-interval '24 hours') limit 1;
    if found then return json_build_object('tipo','followup','conversa_id',r.conversa_id,'telefone',r.telefone,'nome',r.nome,'etapa',r.etapa,'msg',g.msg_followup); end if; end if;
  update public.campanhas c set status='Concluída' where status='Enviando' and not exists(select 1 from public.campanha_itens i where i.campanha_id=c.id and i.status='Na fila');
  update public.campanha_itens i set status='Não enviado', erro='Pediu para sair' where i.status='Na fila' and exists(select 1 from public.conversas q where q.bloqueado and right(q.telefone,8)=right(i.telefone,8));
  select i.id, i.telefone, i.nome, c.texto into r from public.campanha_itens i join public.campanhas c on c.id=i.campanha_id where c.status='Enviando' and i.status='Na fila'
    and not exists(select 1 from public.whats_envios e where e.classe='aviso' and right(e.telefone,8)=right(i.telefone,8) and e.created_at>now()-interval '24 hours') order by i.id limit 1;
  if found then return json_build_object('tipo','disparo','item_id',r.id,'telefone',r.telefone,'nome',r.nome,'msg',r.texto); end if;
  return null;
end $$;

-- a chave de cada automação é checada em whats_proximo; aqui a trava comum não depende só da chave de avisos
do $$ declare s text; begin
  select pg_get_functiondef('public.whats_reserva(text,text,text)'::regprocedure) into s;
  s := replace(s, 'if not c.avisos_ligado then return json_build_object(''motivo'',''Avisos desligados''); end if;', '');
  if s ~ 'Avisos desligados' then raise exception 'ajuste não aplicado'; end if; execute s;
end $$;
-- o visitante do site autoriza o contato ao enviar o formulário
do $$ declare s text; begin
  select pg_get_functiondef('public.site_contato(text,text,text,text)'::regprocedure) into s;
  s := replace(s, 'imovel_id,observacoes,created_by) values', 'imovel_id,observacoes,created_by,aceita_whatsapp) values');
  s := replace(s, '''''),null);', '''''),null,true);');
  if s !~ 'null,true\)' then raise exception 'ajuste não aplicado'; end if; execute s;
end $$;
revoke execute on function public.tel_norm(text), public.publico_disparo(text,text,text), public.criar_disparo(text,text,text,text,text), public.followups_devidos(), public.aniversarios_devidos(), public.whats_proximo() from public, anon, authenticated;
grant execute on function public.publico_disparo(text,text,text), public.criar_disparo(text,text,text,text,text) to authenticated;
grant execute on function public.whats_proximo(), public.tel_norm(text) to service_role;
