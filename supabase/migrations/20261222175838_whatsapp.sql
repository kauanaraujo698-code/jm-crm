-- WhatsApp: conversas, agente e travas de segurança
create table public.whats_config(
  id int primary key default 1 check (id=1),
  ligado boolean not null default false, agente_ligado boolean not null default false, avisos_ligado boolean not null default false,
  pausado boolean not null default false, motivo_pausa text, estado text not null default 'desconectado', conectado_em timestamptz,
  limite_dia int not null default 40 check (limite_dia between 1 and 80), limite_hora int not null default 10 check (limite_hora between 1 and 20),
  hora_inicio int not null default 9 check (hora_inicio between 7 and 20), hora_fim int not null default 18 check (hora_fim between 8 and 21), sabado boolean not null default false,
  instrucoes text, falhas int not null default 0, updated_at timestamptz default now(), check (hora_fim>hora_inicio)
);
insert into public.whats_config(id) values(1);
create table public.conversas(
  id uuid primary key default gen_random_uuid(), telefone text not null unique, nome text,
  cliente_id uuid references public.clientes(id) on delete set null, lead_id uuid references public.leads(id) on delete set null,
  bloqueado boolean not null default false, pausada_ate timestamptz, precisa_humano boolean not null default false,
  nao_lidas int not null default 0, ultima_em timestamptz not null default now(), ultima_texto text, created_at timestamptz not null default now()
);
create index on public.conversas(ultima_em desc); create index on public.conversas(lead_id); create index on public.conversas(cliente_id);
create table public.mensagens(
  id bigint generated always as identity primary key, conversa_id uuid not null references public.conversas(id) on delete cascade,
  autor text not null check (autor in ('cliente','agente','equipe','aviso')), texto text not null, gateway_id text unique, created_at timestamptz not null default now()
);
create index on public.mensagens(conversa_id,id);
create table public.whats_envios(
  id bigint generated always as identity primary key, telefone text not null, classe text not null check (classe in ('resposta','aviso','manual')),
  texto text, status text not null default 'reservado', erro text, created_at timestamptz not null default now()
);
create index on public.whats_envios(classe,created_at); create index on public.whats_envios(telefone,created_at);
create table public.segredos_internos(nome text primary key, valor text not null);
insert into public.segredos_internos values('whats', replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''));

alter table public.whats_config enable row level security; alter table public.conversas enable row level security;
alter table public.mensagens enable row level security; alter table public.whats_envios enable row level security; alter table public.segredos_internos enable row level security;
revoke all on public.segredos_internos, public.whats_envios from anon, authenticated;
revoke insert, update, delete on public.whats_config, public.conversas, public.mensagens from anon, authenticated;
grant update(ligado,agente_ligado,avisos_ligado,pausado,limite_dia,limite_hora,hora_inicio,hora_fim,sabado,instrucoes) on public.whats_config to authenticated;
grant update(bloqueado,pausada_ate,precisa_humano,nao_lidas) on public.conversas to authenticated;
create policy wc_sel on public.whats_config for select to authenticated using ((public.eu()).id is not null);
create policy wc_upd on public.whats_config for update to authenticated using (public.pode('config')) with check (public.pode('config'));
create policy cv_sel on public.conversas for select to authenticated using (public.pode('clientes') and (public.ve_tudo() or exists(select 1 from public.leads l where l.id=lead_id) or exists(select 1 from public.clientes c where c.id=cliente_id)));
create policy cv_upd on public.conversas for update to authenticated using (public.pode('clientes') and (public.ve_tudo() or exists(select 1 from public.leads l where l.id=lead_id) or exists(select 1 from public.clientes c where c.id=cliente_id))) with check (public.pode('clientes'));
create policy ms_sel on public.mensagens for select to authenticated using (exists(select 1 from public.conversas v where v.id=conversa_id));

-- religar limpa a contagem de falhas e o motivo da pausa
create or replace function public.whats_religa() returns trigger language plpgsql set search_path=public as $$
begin new.updated_at=now(); if old.pausado and not new.pausado then new.falhas=0; new.motivo_pausa=null; end if; return new; end $$;
create trigger wc_t before update on public.whats_config for each row execute function public.whats_religa();

-- A TRAVA: todo envio passa por aqui. Devolve o número da reserva ou o motivo de não enviar.
create or replace function public.whats_reserva(p_tel text, p_classe text, p_texto text) returns json language plpgsql security definer set search_path=public as $$
declare c public.whats_config; v public.conversas; agora timestamp := now() at time zone 'America/Sao_Paulo'; teto int; novo bigint;
begin
  select * into c from public.whats_config where id=1 for update;
  if not c.ligado then return json_build_object('motivo','O WhatsApp está desligado no sistema'); end if;
  if c.pausado then return json_build_object('motivo','Envios pausados: '||coalesce(c.motivo_pausa,'pausa manual')); end if;
  if c.estado<>'open' then return json_build_object('motivo','O WhatsApp não está conectado'); end if;
  select * into v from public.conversas where telefone=p_tel;
  if p_classe='manual' then
    if (select count(*) from public.whats_envios where classe='manual' and created_at>now()-interval '1 hour')>=60 then return json_build_object('motivo','Limite de 60 mensagens manuais por hora'); end if;
  else
    if v.bloqueado then return json_build_object('motivo','A pessoa pediu para não receber mensagens automáticas'); end if;
    if p_classe='resposta' then
      if not c.agente_ligado then return json_build_object('motivo','Agente desligado'); end if;
      if v.id is null or v.pausada_ate>now() or not exists(select 1 from public.mensagens m where m.conversa_id=v.id and m.autor='cliente' and m.created_at>now()-interval '24 hours') then return json_build_object('motivo','O agente só responde a quem escreveu'); end if;
      if (select count(*) from public.whats_envios where telefone=p_tel and classe='resposta' and created_at>now()-interval '1 hour')>=15 then return json_build_object('motivo','Muitas respostas nesta conversa'); end if;
      if (select count(*) from public.whats_envios where classe='resposta' and created_at>now()-interval '1 hour')>=120 then return json_build_object('motivo','Limite de respostas por hora'); end if;
    elsif p_classe='aviso' then
      if not c.avisos_ligado then return json_build_object('motivo','Avisos desligados'); end if;
      if extract(hour from agora)<c.hora_inicio or extract(hour from agora)>=c.hora_fim or extract(isodow from agora)=7 or (extract(isodow from agora)=6 and not c.sabado) then return json_build_object('motivo','Fora do horário'); end if;
      teto := least(c.limite_dia, 10 + 5*greatest(0, extract(day from now()-coalesce(c.conectado_em,now()))::int)); -- começa em 10 por dia e sobe 5 a cada dia
      if (select count(*) from public.whats_envios where classe='aviso' and created_at >= (agora::date)::timestamp at time zone 'America/Sao_Paulo')>=teto then return json_build_object('motivo','Limite do dia ('||teto||')'); end if;
      if (select count(*) from public.whats_envios where classe='aviso' and created_at>now()-interval '1 hour')>=c.limite_hora then return json_build_object('motivo','Limite da hora'); end if;
      if exists(select 1 from public.whats_envios where classe='aviso' and created_at>now()-interval '60 seconds') then return json_build_object('motivo','Intervalo entre avisos'); end if;
      if exists(select 1 from public.whats_envios where classe='aviso' and right(telefone,8)=right(p_tel,8) and created_at>now()-interval '24 hours') then return json_build_object('motivo','Já recebeu um aviso nas últimas 24 horas'); end if;
    else raise exception 'Classe inválida'; end if;
  end if;
  insert into public.whats_envios(telefone,classe,texto) values(p_tel,p_classe,p_texto) returning id into novo;
  return json_build_object('id',novo);
end $$;
create or replace function public.whats_resultado(p_id bigint, p_ok boolean, p_erro text default null) returns void language plpgsql security definer set search_path=public as $$
begin
  update public.whats_envios set status=case when p_ok then 'enviado' else 'falhou' end, erro=left(p_erro,300) where id=p_id;
  if p_ok then update public.whats_config set falhas=0 where id=1 and falhas>0;
  else update public.whats_config set falhas=falhas+1, pausado=pausado or falhas+1>=3, motivo_pausa=case when falhas+1>=3 and not pausado then '3 falhas seguidas no envio' else motivo_pausa end where id=1; end if;
end $$;

-- avisos de aluguel que devem sair agora (só quem autorizou e não pediu para sair)
create or replace function public.avisos_devidos() returns table(aluguel_id uuid, regra text, telefone text, nome text, vencimento date, total numeric, dias int) language sql stable security definer set search_path=public as $$
  select x.id, x.regra, x.tel, x.nome, x.vencimento, x.total, x.d from (
    select a.id, c.nome, a.vencimento, regexp_replace(coalesce(nullif(c.whatsapp,''),c.telefone,''),'\D','','g') tel, public.hoje_br()-a.vencimento d,
      case when public.hoje_br()>a.vencimento then 'depois-'||(select max(t) from unnest(g.avisos_depois) t where t<=public.hoje_br()-a.vencimento and public.hoje_br()-a.vencimento-t<=2)
           else 'antes-'||(select min(t) from unnest(g.avisos_antes) t where t>=a.vencimento-public.hoje_br() and t-(a.vencimento-public.hoje_br())<=1) end regra,
      round(a.valor + case when public.hoje_br()>a.vencimento then a.valor*g.multa_pct/100 + a.valor*g.juros_mes_pct/100/30*(public.hoje_br()-a.vencimento) else 0 end,2) total
    from public.alugueis a join public.contratos k on k.id=a.contrato_id join public.clientes c on c.id=k.locatario_id cross join public.config g
    where a.status='Aberto' and c.aceita_whatsapp) x
  where x.regra is not null and length(x.tel)>=10 and not exists(select 1 from public.avisos v where v.aluguel_id=x.id and v.regra=x.regra)
    and not exists(select 1 from public.conversas q where q.bloqueado and right(q.telefone,8)=right(x.tel,8))
  order by x.d desc $$;
revoke execute on function public.whats_religa(), public.whats_reserva(text,text,text), public.whats_resultado(bigint,boolean,text), public.avisos_devidos() from public, anon, authenticated;
grant execute on function public.whats_reserva(text,text,text), public.whats_resultado(bigint,boolean,text), public.avisos_devidos() to service_role;
