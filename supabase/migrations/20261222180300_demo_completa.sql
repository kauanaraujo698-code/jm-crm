-- Automações de imóvel novo e pós-visita, resumo diário, checklist de documentos, comissões e área do cliente
alter table public.whats_config add column imovel_novo_ligado boolean not null default false, add column msg_imovel_novo text, add column opiniao_ligado boolean not null default false, add column msg_opiniao text,
  add column resumo_ligado boolean not null default false, add column resumo_tel text, add column resumo_hora int not null default 8 check (resumo_hora between 6 and 20), add column resumo_enviado date;
grant update(imovel_novo_ligado,msg_imovel_novo,opiniao_ligado,msg_opiniao,resumo_ligado,resumo_tel,resumo_hora) on public.whats_config to authenticated;
alter table public.config add column site_url text check (site_url is null or site_url ~ '^https://');
alter table public.contratos add column corretor_id uuid references public.profiles(id) on delete set null;
create index on public.contratos(corretor_id);
alter table public.visitas add column opiniao_pedida_em timestamptz, add column nota int check (nota between 1 and 3);

-- quando o imóvel ficou disponível (para avisar só o que é novo)
alter table public.imoveis add column disponivel_em timestamptz;
create or replace function public.marca_disponivel() returns trigger language plpgsql set search_path=public as $$
begin if new.status='Disponível' and (tg_op='INSERT' or old.status is distinct from 'Disponível') then new.disponivel_em=now(); end if; return new; end $$;
create trigger t5 before insert or update on public.imoveis for each row execute function public.marca_disponivel();
create table public.imovel_avisos(imovel_id uuid references public.imoveis(id) on delete cascade, lead_id uuid references public.leads(id) on delete cascade, created_at timestamptz default now(), primary key(imovel_id,lead_id));
alter table public.imovel_avisos enable row level security; revoke insert, update, delete on public.imovel_avisos from anon, authenticated;
create policy ia_sel on public.imovel_avisos for select to authenticated using (exists(select 1 from public.leads l where l.id=lead_id));

create or replace function public.pode_receber(t text) returns boolean language sql stable security definer set search_path=public as $$
  select public.tel_norm(t) is not null and not exists(select 1 from public.conversas q where q.bloqueado and right(q.telefone,8)=right(public.tel_norm(t),8))
    and not exists(select 1 from public.whats_envios e where e.classe='aviso' and right(e.telefone,8)=right(public.tel_norm(t),8) and e.created_at>now()-interval '24 hours') $$;
create or replace function public.imoveis_novos_devidos() returns table(imovel_id uuid, lead_id uuid, telefone text, nome text, codigo text, titulo text, valor numeric) language sql stable security definer set search_path=public as $$
  select i.id, l.id, public.tel_norm(l.telefone), l.nome, i.codigo, coalesce(nullif(i.titulo,''), i.tipo||' em '||coalesce(i.bairro,i.cidade)), i.valor from public.imoveis i join public.leads l on l.finalidade=i.finalidade
  where i.status='Disponível' and i.publicar and i.disponivel_em>now()-interval '7 days' and l.aceita_whatsapp and l.etapa in ('Novo','Em atendimento')
    and (l.valor_max is null or i.valor<=l.valor_max) and (coalesce(l.tipo,'')='' or l.tipo=i.tipo) and (l.quartos_min is null or coalesce(i.quartos,0)>=l.quartos_min)
    and (l.valor_max is not null or coalesce(l.tipo,'')<>'' or coalesce(l.bairros,'')<>'')
    and not exists(select 1 from public.imovel_avisos a where a.imovel_id=i.id and a.lead_id=l.id) and public.pode_receber(l.telefone)
  order by i.disponivel_em, l.created_at $$;
create or replace function public.opinioes_devidas() returns table(visita_id uuid, telefone text, nome text, codigo text) language sql stable security definer set search_path=public as $$
  select v.id, public.tel_norm(l.telefone), l.nome, i.codigo from public.visitas v join public.leads l on l.id=v.lead_id join public.imoveis i on i.id=v.imovel_id
  where v.status='Realizada' and v.opiniao_pedida_em is null and v.nota is null and v.quando between now()-interval '3 days' and now()-interval '2 hours'
    and (l.aceita_whatsapp or exists(select 1 from public.conversas c where right(c.telefone,8)=right(public.tel_norm(l.telefone),8))) and public.pode_receber(l.telefone) order by v.quando $$;

-- ===== Checklist de documentos por cliente =====
create table public.exigencias(
  id uuid primary key default gen_random_uuid(), cliente_id uuid not null references public.clientes(id) on delete cascade, item text not null check (length(item) between 2 and 80),
  status text not null default 'Pendente' check (status in ('Pendente','Recebido','Aprovado','Recusado')), prazo date, created_at timestamptz not null default now(), unique(cliente_id,item)
);
alter table public.exigencias enable row level security;
create policy ex_all on public.exigencias for all to authenticated using (public.pode('clientes') and exists(select 1 from public.clientes c where c.id=cliente_id)) with check (public.pode('clientes') and exists(select 1 from public.clientes c where c.id=cliente_id));

-- ===== Área do cliente: link pessoal + final do CPF/CNPJ =====
create table public.portal_acessos(
  cliente_id uuid primary key references public.clientes(id) on delete cascade, token text not null unique, expira timestamptz not null, erros int not null default 0, ultimo timestamptz, created_at timestamptz not null default now()
);
alter table public.portal_acessos enable row level security; revoke all on public.portal_acessos from anon, authenticated;
create or replace function public.portal_criar(p_cliente uuid) returns text language plpgsql security definer set search_path=public as $$
declare t text := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); c public.clientes;
begin
  if not (public.pode('clientes') and public.pode('financeiro') and public.ve_tudo()) then raise exception 'Sem permissão'; end if;
  select * into c from public.clientes where id=p_cliente; if c.id is null then raise exception 'Cliente não encontrado'; end if;
  if length(public.doc_norm(c.cpf_cnpj)) not in (11,14) then raise exception 'Preencha o CPF ou CNPJ do cliente antes de criar o acesso'; end if;
  insert into public.portal_acessos(cliente_id,token,expira) values(p_cliente,t,now()+interval '90 days') on conflict (cliente_id) do update set token=excluded.token, expira=excluded.expira, erros=0;
  return t;
end $$;
create or replace function public.portal_revogar(p_cliente uuid) returns void language plpgsql security definer set search_path=public as $$
begin if not (public.pode('clientes') and public.pode('financeiro') and public.ve_tudo()) then raise exception 'Sem permissão'; end if; delete from public.portal_acessos where cliente_id=p_cliente; end $$;
create or replace function public.portal_abrir(p_token text, p_final text) returns json language plpgsql volatile security definer set search_path=public as $$
declare a public.portal_acessos; c public.clientes; g public.config;
begin
  select * into a from public.portal_acessos where token=p_token for update;
  if a.cliente_id is null or a.expira<now() then return json_build_object('erro','Este link não vale mais. Peça um novo à imobiliária.'); end if;
  if a.erros>=5 then return json_build_object('erro','Muitas tentativas. Peça um novo link à imobiliária.'); end if;
  select * into c from public.clientes where id=a.cliente_id; select * into g from public.config where id=1;
  if right(public.doc_norm(c.cpf_cnpj),4)<>upper(regexp_replace(coalesce(p_final,''),'[^0-9A-Za-z]','','g')) then update public.portal_acessos set erros=erros+1 where cliente_id=c.id; return json_build_object('erro','Os números não conferem.'); end if;
  update public.portal_acessos set erros=0, ultimo=now() where cliente_id=c.id;
  return json_build_object('nome',c.nome,'imobiliaria',g.nome,'whatsapp',g.whatsapp,'multa',g.multa_pct,'juros',g.juros_mes_pct,'hoje',public.hoje_br(),
    'alugueis',(select coalesce(json_agg(x order by x.vencimento desc),'[]') from (select al.vencimento, al.valor, al.valor_pago, al.pago_em, al.status, i.tipo||', '||coalesce(i.bairro,'') imovel,
        (select case when cb.url ~ '^https://' then cb.url end from public.cobrancas cb where cb.aluguel_id=al.id and cb.status='Registrada' limit 1) boleto, (select cb.pix_copia_cola from public.cobrancas cb where cb.aluguel_id=al.id and cb.status='Registrada' limit 1) pix
        from public.alugueis al join public.contratos k on k.id=al.contrato_id join public.imoveis i on i.id=k.imovel_id where k.locatario_id=c.id and k.tipo='Locação' and al.status<>'Cancelado' order by al.vencimento desc limit 24) x),
    'repasses',(select coalesce(json_agg(x order by x.vencimento desc),'[]') from (select al.vencimento, al.status, al.valor, al.valor_pago, al.repassado_em, al.valor_repasse, i.codigo, i.tipo||', '||coalesce(i.bairro,'') imovel
        from public.alugueis al join public.contratos k on k.id=al.contrato_id join public.imoveis i on i.id=k.imovel_id where k.proprietario_id=c.id and k.tipo='Locação' and al.status<>'Cancelado' order by al.vencimento desc limit 60) x),
    'imoveis',(select coalesce(json_agg(json_build_object('codigo',i.codigo,'imovel',i.tipo||', '||coalesce(i.bairro,''),'status',i.status,'valor',i.valor,'finalidade',i.finalidade,'visitas',(select count(*) from public.visitas v where v.imovel_id=i.id and v.status='Realizada')) order by i.codigo),'[]') from public.imoveis i where i.proprietario_id=c.id),
    'contratos',(select coalesce(json_agg(json_build_object('tipo',k.tipo,'inicio',k.inicio,'meses',k.prazo_meses,'valor',k.valor,'status',k.status,'imovel',i.tipo||', '||coalesce(i.bairro,''))),'[]') from public.contratos k join public.imoveis i on i.id=k.imovel_id where c.id in (k.locatario_id,k.proprietario_id) and k.status='Ativo'),
    'documentos',(select coalesce(json_agg(json_build_object('item',e.item,'status',e.status) order by e.item),'[]') from public.exigencias e where e.cliente_id=c.id));
end $$;
revoke execute on function public.marca_disponivel(), public.pode_receber(text), public.imoveis_novos_devidos(), public.opinioes_devidas(), public.portal_criar(uuid), public.portal_revogar(uuid), public.portal_abrir(text,text) from public, anon, authenticated;
grant execute on function public.portal_criar(uuid), public.portal_revogar(uuid) to authenticated; grant execute on function public.portal_abrir(text,text) to anon, authenticated;
