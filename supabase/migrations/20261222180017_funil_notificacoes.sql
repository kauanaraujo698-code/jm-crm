-- Funil que anda sozinho e notificações no celular
alter table public.visitas add column resultado text check (resultado in ('Fez proposta','Fechou negócio','Não vai fechar'));

-- separa quem quer comprar de quem quer alugar: pelo imóvel de interesse ou pelo que está escrito
create or replace function public.lead_separa() returns trigger language plpgsql security definer set search_path=public as $$
declare t text := lower(coalesce(new.observacoes,'')); a boolean; v boolean;
begin
  if new.finalidade is null and new.imovel_id is not null then select finalidade into new.finalidade from public.imoveis where id=new.imovel_id; end if;
  if new.finalidade is null and t<>'' then
    a := t ~ '(alug|loca[cç][aã]o|locar|cau[cç][aã]o|fiador)'; v := t ~ '(comprar|compra |financ|fgts|entrada de|quero um terreno|venda)';
    if a and not v then new.finalidade='Locação'; elsif v and not a then new.finalidade='Venda'; end if;
  end if;
  return new;
end $$;
create trigger ld_sep before insert or update of observacoes, imovel_id, finalidade on public.leads for each row execute function public.lead_separa();

-- a agenda move o cartão
create or replace function public.visita_move() returns trigger language plpgsql security definer set search_path=public as $$
declare e text; n text;
begin
  select etapa into e from public.leads where id=new.lead_id for update;
  if new.resultado is not null and (tg_op='INSERT' or old.resultado is distinct from new.resultado) then
    n := case new.resultado when 'Fez proposta' then 'Proposta' when 'Fechou negócio' then 'Fechado' else 'Perdido' end;
  elsif new.status='Marcada' and (tg_op='INSERT' or old.status<>'Marcada') and e in ('Novo','Em atendimento','Visita realizada') then n:='Visita agendada';
  elsif new.status='Realizada' and (tg_op='INSERT' or old.status<>'Realizada') and e in ('Novo','Em atendimento','Visita agendada') then n:='Visita realizada';
  elsif new.status in ('Cancelada','Não compareceu') and tg_op='UPDATE' and old.status='Marcada' and e='Visita agendada' and not exists(select 1 from public.visitas where lead_id=new.lead_id and id<>new.id and status='Marcada') then n:='Em atendimento';
  end if;
  if n is not null and n<>e then update public.leads set etapa=n, motivo_perda=case when n='Perdido' then coalesce(motivo_perda,nullif(new.retorno,'')) else motivo_perda end where id=new.lead_id; end if;
  return new;
end $$;
create trigger vi_mv after insert or update on public.visitas for each row execute function public.visita_move();
-- contrato ativo fecha o cartão do cliente
create or replace function public.contrato_fecha_lead() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status='Ativo' and new.locatario_id is not null and new.tipo in ('Venda','Locação') and (tg_op='INSERT' or old.status<>'Ativo') then
    update public.leads set etapa='Fechado' where cliente_id=new.locatario_id and etapa not in ('Fechado','Perdido') and (finalidade is null or finalidade=new.tipo or (new.tipo='Venda' and finalidade='Venda'));
  end if; return new;
end $$;
create trigger ct_fl after insert or update on public.contratos for each row execute function public.contrato_fecha_lead();

-- ===== Notificações =====
create table public.notif_prefs(
  user_id uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  visita boolean not null default true, resposta boolean not null default true, novo boolean not null default true, agenda boolean not null default true, atraso boolean not null default true, afazeres boolean not null default true,
  hora int not null default 8 check (hora between 5 and 21), enviado date
);
create table public.push_aparelhos(
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'), p256dh text not null, auth text not null, nome text, created_at timestamptz not null default now()
);
create table public.notif_fila(id bigint generated always as identity primary key, tipo text not null, titulo text not null, texto text not null, pagina text, corretor_id uuid, created_at timestamptz not null default now(), enviado_em timestamptz);
create index on public.notif_fila(enviado_em, id);
alter table public.notif_prefs enable row level security; alter table public.push_aparelhos enable row level security; alter table public.notif_fila enable row level security;
revoke all on public.notif_fila from anon, authenticated; revoke all on public.push_aparelhos, public.notif_prefs from anon;
revoke update on public.push_aparelhos from authenticated; revoke insert, update on public.notif_prefs from authenticated;
grant insert(user_id,visita,resposta,novo,agenda,atraso,afazeres,hora), update(visita,resposta,novo,agenda,atraso,afazeres,hora) on public.notif_prefs to authenticated;
create policy np on public.notif_prefs for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()) and (public.eu()).id is not null);
create policy pa on public.push_aparelhos for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()) and (public.eu()).id is not null);

create or replace function public.notifica_visita() returns trigger language plpgsql security definer set search_path=public as $$
declare n text; c text;
begin
  if new.status='Marcada' and new.quando>now() and (tg_op='INSERT' or old.quando is distinct from new.quando or old.status<>'Marcada') then
    select nome into n from public.leads where id=new.lead_id; select codigo||coalesce(' · '||bairro,'') into c from public.imoveis where id=new.imovel_id;
    insert into public.notif_fila(tipo,titulo,texto,pagina,corretor_id) values('visita',case when tg_op='INSERT' then 'Visita agendada' else 'Visita remarcada' end, to_char(new.quando at time zone 'America/Sao_Paulo','DD/MM "às" HH24:MI')||' · '||coalesce(n,'')||' · '||coalesce(c,''),'visitas',new.corretor_id);
  end if; return new;
end $$;
create trigger vi_nt after insert or update on public.visitas for each row execute function public.notifica_visita();
create or replace function public.notifica_conversa() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.precisa_humano and not old.precisa_humano then insert into public.notif_fila(tipo,titulo,texto,pagina,corretor_id) values('resposta','Cliente esperando resposta',coalesce(new.nome,new.telefone)||': '||left(coalesce(new.ultima_texto,''),90),'whatsapp',(select corretor_id from public.leads where id=new.lead_id)); end if; return new;
end $$;
create trigger cv_nt after update of precisa_humano on public.conversas for each row execute function public.notifica_conversa();
create or replace function public.notifica_lead() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.created_by is null then insert into public.notif_fila(tipo,titulo,texto,pagina,corretor_id) values('novo','Novo interessado',new.nome||' · '||new.origem||coalesce(' · '||case new.finalidade when 'Venda' then 'quer comprar' when 'Locação' then 'quer alugar' end,''),'interessados',new.corretor_id); end if; return new;
end $$;
create trigger ld_nt after insert on public.leads for each row execute function public.notifica_lead();

-- agenda, atrasos e afazeres do dia, já filtrados pelo que cada pessoa pode ver
create or replace function public.resumo_usuario(p_user uuid) returns json language plpgsql stable security definer set search_path=public as $$
declare p public.profiles; h date := public.hoje_br(); r json; cl boolean; fi boolean;
begin
  select * into p from public.profiles where id=p_user and ativo; if p.id is null then return null; end if;
  cl := p.perfil='admin' or 'clientes'=any(p.permissoes); fi := (p.perfil='admin' or 'financeiro'=any(p.permissoes)) and not p.so_proprios;
  select json_build_object(
    'visitas',(select coalesce(json_agg(to_char(v.quando at time zone 'America/Sao_Paulo','HH24:MI')||' '||l.nome||' · '||i.codigo order by v.quando),'[]') from public.visitas v join public.leads l on l.id=v.lead_id join public.imoveis i on i.id=v.imovel_id where cl and v.status='Marcada' and (v.quando at time zone 'America/Sao_Paulo')::date=h and (not p.so_proprios or v.corretor_id=p.id)),
    'atrasos',(select coalesce(json_agg(c.nome||' · '||(h-a.vencimento)||' dia(s) · R$ '||replace(to_char(a.valor,'FM999999990.00'),'.',',') order by a.vencimento),'[]') from public.alugueis a join public.contratos k on k.id=a.contrato_id join public.clientes c on c.id=k.locatario_id where fi and a.status='Aberto' and a.vencimento<h),
    'esperando',(select coalesce(json_agg(coalesce(c.nome,c.telefone) order by c.ultima_em),'[]') from public.conversas c left join public.leads l on l.id=c.lead_id where cl and c.precisa_humano and (not p.so_proprios or l.corretor_id=p.id)),
    'contatos',(select coalesce(json_agg(l.nome order by l.proximo_contato),'[]') from public.leads l where cl and l.proximo_contato<=h and l.etapa not in ('Fechado','Perdido') and (not p.so_proprios or l.corretor_id=p.id)),
    'novos',(select count(*) from public.leads l where cl and l.etapa='Novo' and (not p.so_proprios or l.corretor_id=p.id)),
    'vencem',(select count(*) from public.alugueis a where fi and a.status='Aberto' and a.vencimento=h), 'repasses',(select count(*) from public.alugueis a where fi and a.status='Pago' and a.repassado_em is null), 'contas',(select count(*) from public.despesas d where fi and d.status='Aberta' and d.vencimento<=h)) into r;
  return r;
end $$;
revoke execute on function public.lead_separa(), public.visita_move(), public.contrato_fecha_lead(), public.notifica_visita(), public.notifica_conversa(), public.notifica_lead(), public.resumo_usuario(uuid) from public, anon, authenticated;
grant execute on function public.resumo_usuario(uuid) to service_role;
