-- Correções da auditoria de 22/12/2026
create or replace function public.hoje_br() returns date language sql stable set search_path=public as
$$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- ===== CPF/CNPJ (aceita o CNPJ alfanumérico) =====
create or replace function public.doc_norm(d text) returns text language sql immutable set search_path=public as
$$ select upper(regexp_replace(coalesce(d,''),'[^0-9A-Za-z]','','g')) $$;
create or replace function public.doc_valido(d text) returns boolean language plpgsql immutable set search_path=public as $$
declare x text := public.doc_norm(d); s int; r int; i int; p int; n int;
begin
  if x='' then return true; end if;
  if x ~ '^[0-9]{11}$' then
    if x = repeat(left(x,1),11) then return false; end if;
    for n in 9..10 loop
      s:=0; for i in 1..n loop s:=s+substr(x,i,1)::int*(n+2-i); end loop;
      r:=(s*10)%11; if r=10 then r:=0; end if;
      if r<>substr(x,n+1,1)::int then return false; end if;
    end loop;
    return true;
  elsif x ~ '^[0-9A-Z]{12}[0-9]{2}$' then
    if x = repeat(left(x,1),14) then return false; end if;
    for n in 12..13 loop
      s:=0; p:=2; for i in reverse n..1 loop s:=s+(ascii(substr(x,i,1))-48)*p; p:=case when p=9 then 2 else p+1 end; end loop;
      r:=s%11; r:=case when r<2 then 0 else 11-r end;
      if r<>substr(x,n+1,1)::int then return false; end if;
    end loop;
    return true;
  end if;
  return false;
end $$;
drop index public.clientes_doc_uq;
create unique index clientes_doc_uq on public.clientes(public.doc_norm(cpf_cnpj)) where public.doc_norm(cpf_cnpj)<>'';
alter table public.clientes add constraint clientes_doc_valido check (public.doc_valido(cpf_cnpj));

-- ===== Contratos =====
alter table public.contratos drop constraint contratos_dia_vencimento_check;
alter table public.contratos add constraint contratos_dia_vencimento_check check (dia_vencimento between 1 and 31);
alter table public.contratos add column taxa_adm_valor numeric check (taxa_adm_valor>=0);
create unique index contratos_locacao_ativa_uq on public.contratos(imovel_id) where tipo='Locação' and status='Ativo';
alter table public.config add column encargos_destino text not null default 'dividir' check (encargos_destino in ('dividir','proprietario','imobiliaria'));
alter table public.promissorias add column grupo uuid;

-- ===== Cobranças: uma ativa por aluguel ou promissória =====
alter table public.cobrancas drop constraint cobrancas_status_check;
alter table public.cobrancas add constraint cobrancas_status_check check (status in ('Pendente','Registrando','Registrada','Paga','Cancelada','Erro'));
alter table public.cobrancas add column tentativa_em timestamptz;
create unique index cobrancas_aluguel_ativa_uq on public.cobrancas(aluguel_id) where aluguel_id is not null and status in ('Pendente','Registrando','Registrada','Erro');
create unique index cobrancas_prom_ativa_uq on public.cobrancas(promissoria_id) where promissoria_id is not null and status in ('Pendente','Registrando','Registrada','Erro');
create unique index cobrancas_gateway_uq on public.cobrancas(gateway_id) where gateway_id is not null;

-- impede baixa ou mudança de valor com cobrança ativa (evita pagamento em dobro)
create or replace function public.trava_boleto() returns trigger language plpgsql security definer set search_path=public as $$
declare tem boolean;
begin
  if new.status is not distinct from old.status and new.valor=old.valor and new.vencimento is not distinct from old.vencimento then return new; end if;
  if tg_table_name='alugueis' then select exists(select 1 from public.cobrancas where aluguel_id=old.id and status in ('Pendente','Registrando','Registrada','Erro')) into tem;
  else select exists(select 1 from public.cobrancas where promissoria_id=old.id and status in ('Pendente','Registrando','Registrada','Erro')) into tem; end if;
  if tem then raise exception 'Há uma cobrança ativa. Cancele em Boletos e Pix antes de alterar ou dar baixa.'; end if;
  return new;
end $$;
create trigger trava_al before update on public.alugueis for each row execute function public.trava_boleto();
create trigger trava_pr before update on public.promissorias for each row execute function public.trava_boleto();

-- ===== Reajustes agendados =====
alter table public.reajustes add column aplicado boolean not null default true;
create unique index reajustes_pendente_uq on public.reajustes(contrato_id) where not aplicado;

create or replace function public.valor_em(k_id uuid, d date) returns numeric language sql stable set search_path=public as $$
  select coalesce(
    (select valor_novo from public.reajustes where contrato_id=k_id and not aplicado and data<=d limit 1),
    (select valor_anterior from public.reajustes where contrato_id=k_id and aplicado and data>d order by data, created_at limit 1),
    (select valor from public.contratos where id=k_id)) $$;

create or replace function public.efetivar_reajustes() returns int language plpgsql security definer set search_path=public as $$
declare x record; n int:=0;
begin
  if not (public.pode('contratos') or public.pode('financeiro')) then raise exception 'Sem permissão'; end if;
  for x in select * from public.reajustes where not aplicado and data<=public.hoje_br() for update loop
    update public.contratos set valor=x.valor_novo, ultimo_reajuste=x.data where id=x.contrato_id;
    update public.reajustes set aplicado=true where id=x.id; n:=n+1;
  end loop;
  return n;
end $$;

create or replace function public.aplicar_reajuste(p_contrato uuid, p_pct numeric, p_data date default null) returns numeric language plpgsql security definer set search_path=public as $$
declare k public.contratos; novo numeric; d date := coalesce(p_data, public.hoje_br()); ja boolean;
begin
  if not (public.pode('contratos') and public.ve_tudo()) then raise exception 'Sem permissão'; end if;
  if p_pct is null or p_pct < -50 or p_pct > 100 then raise exception 'Percentual fora do esperado'; end if;
  select * into k from public.contratos where id=p_contrato for update;
  if k.id is null then raise exception 'Contrato não encontrado'; end if;
  if exists(select 1 from public.reajustes where contrato_id=k.id and not aplicado) then raise exception 'Já existe um reajuste agendado para este contrato'; end if;
  if k.ultimo_reajuste is not null and d <= k.ultimo_reajuste then raise exception 'Já houve um reajuste nessa data ou depois dela'; end if;
  novo := round(k.valor*(1+p_pct/100),2); ja := d<=public.hoje_br();
  insert into public.reajustes(contrato_id,data,indice,percentual,valor_anterior,valor_novo,aplicado) values(k.id,d,k.indice,p_pct,k.valor,novo,ja);
  if ja then update public.contratos set valor=novo, ultimo_reajuste=d where id=k.id; end if;
  update public.alugueis a set valor=novo where a.contrato_id=k.id and a.status='Aberto' and a.vencimento>=d
    and not exists(select 1 from public.cobrancas c where c.aluguel_id=a.id and c.status in ('Pendente','Registrando','Registrada','Erro'));
  return novo;
end $$;

create or replace function public.cancelar_reajuste(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare x public.reajustes;
begin
  if not (public.pode('contratos') and public.ve_tudo()) then raise exception 'Sem permissão'; end if;
  select * into x from public.reajustes where id=p_id and not aplicado for update;
  if x.id is null then raise exception 'Este reajuste já foi aplicado'; end if;
  update public.alugueis a set valor=x.valor_anterior where a.contrato_id=x.contrato_id and a.status='Aberto' and a.vencimento>=x.data and a.valor=x.valor_novo
    and not exists(select 1 from public.cobrancas c where c.aluguel_id=a.id and c.status in ('Pendente','Registrando','Registrada','Erro'));
  delete from public.reajustes where id=x.id;
end $$;

-- gera enquanto o contrato estiver ativo, mesmo com prazo vencido; nunca antes do início
create or replace function public.gerar_alugueis(p_comp date) returns int language plpgsql security definer set search_path=public as $$
declare n int; c date := date_trunc('month',p_comp)::date;
begin
  if not public.pode('financeiro') then raise exception 'Sem permissão'; end if;
  perform public.efetivar_reajustes();
  insert into public.alugueis(contrato_id,competencia,vencimento,valor)
  select z.id, c, z.v, public.valor_em(z.id, z.v) from (
    select k.id, k.inicio, (c + (least(k.dia_vencimento, extract(day from (c+interval '1 month - 1 day'))::int)-1))::date v
    from public.contratos k where k.tipo='Locação' and k.status='Ativo') z
  where z.v > z.inicio
  on conflict (contrato_id,competencia) do nothing;
  get diagnostics n = row_count; return n;
end $$;

revoke execute on function public.trava_boleto(), public.efetivar_reajustes(), public.cancelar_reajuste(uuid), public.valor_em(uuid,date) from public, anon, authenticated;
grant execute on function public.efetivar_reajustes(), public.cancelar_reajuste(uuid) to authenticated;

-- ===== Permissões =====
-- perfis de usuário só mudam pela função de servidor "usuarios"
drop policy p_adm on public.profiles;
revoke insert, update, delete on public.profiles from authenticated, anon;

drop policy ct_sel on public.contratos; drop policy ct_all on public.contratos;
create policy ct_sel on public.contratos for select to authenticated using (public.pode('contratos') and (public.ve_tudo()
  or created_by=(select auth.uid())
  or exists(select 1 from public.imoveis i where i.id=imovel_id and i.corretor_id=(select auth.uid()))
  or exists(select 1 from public.clientes c where c.id in (locatario_id,proprietario_id,fiador_id))));
create policy ct_ins on public.contratos for insert to authenticated with check (public.pode('contratos') and public.ve_tudo());
create policy ct_upd on public.contratos for update to authenticated using (public.pode('contratos') and public.ve_tudo()) with check (public.pode('contratos') and public.ve_tudo());
create policy ct_del on public.contratos for delete to authenticated using (public.e_admin());

drop policy rj_sel on public.reajustes; drop policy rj_ins on public.reajustes;
create policy rj_sel on public.reajustes for select to authenticated using (public.pode('contratos') and exists(select 1 from public.contratos k where k.id=contrato_id));

drop policy an_sel on public.analises_renda; drop policy an_ins on public.analises_renda;
create policy an_sel on public.analises_renda for select to authenticated using (public.pode('clientes') and exists(select 1 from public.clientes c where c.id=cliente_id));
create policy an_ins on public.analises_renda for insert to authenticated with check (public.pode('clientes') and exists(select 1 from public.clientes c where c.id=cliente_id));

drop policy al_all on public.alugueis; drop policy pr_all on public.promissorias; drop policy cb_all on public.cobrancas;
create policy al_all on public.alugueis for all to authenticated using (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.contratos k where k.id=contrato_id))) with check (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.contratos k where k.id=contrato_id)));
create policy pr_all on public.promissorias for all to authenticated using (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.clientes c where c.id in (devedor_id,credor_id)))) with check (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.clientes c where c.id in (devedor_id,credor_id))));
create policy cb_all on public.cobrancas for all to authenticated using (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.clientes c where c.id=cliente_id))) with check (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.clientes c where c.id=cliente_id)));

-- ===== Índices =====
create index on public.contratos(locatario_id); create index on public.contratos(proprietario_id); create index on public.contratos(imovel_id);
create index on public.clientes(corretor_id); create index on public.imoveis(proprietario_id); create index on public.cobrancas(cliente_id);
create index on public.reajustes(contrato_id); create index on public.analises_renda(cliente_id); create index on public.promissorias(vencimento); create index on public.alugueis(vencimento);
