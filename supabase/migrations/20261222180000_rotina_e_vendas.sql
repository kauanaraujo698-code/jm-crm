-- Documentos, contas dos imóveis, vistorias, interessados, visitas, avisos e site público

-- ===== Configurações =====
alter table public.config
  add column modelo_locacao text, add column modelo_administracao text,
  add column avisos_antes int[] not null default '{3,0}', add column avisos_depois int[] not null default '{1,3,7,15}',
  add column msg_antes text, add column msg_depois text;
alter table public.imoveis add column publicar boolean not null default true;

-- ===== Documentos (arquivos privados) =====
create table public.documentos(
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references public.clientes(id) on delete restrict,
  imovel_id uuid references public.imoveis(id) on delete restrict,
  contrato_id uuid references public.contratos(id) on delete restrict,
  categoria text not null default 'Outro', nome text not null, caminho text not null unique, tamanho int,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  check (num_nonnulls(cliente_id,imovel_id,contrato_id)=1)
);
create index on public.documentos(cliente_id); create index on public.documentos(imovel_id); create index on public.documentos(contrato_id);
alter table public.documentos enable row level security;
create policy dc_sel on public.documentos for select to authenticated using (
  exists(select 1 from public.clientes c where c.id=cliente_id) or exists(select 1 from public.contratos k where k.id=contrato_id)
  or exists(select 1 from public.imoveis i where i.id=imovel_id and (public.ve_tudo() or i.corretor_id=(select auth.uid()))));
create policy dc_ins on public.documentos for insert to authenticated with check (created_by=(select auth.uid()) and split_part(caminho,'/',1)=(select auth.uid())::text and (
  exists(select 1 from public.clientes c where c.id=cliente_id) or exists(select 1 from public.contratos k where k.id=contrato_id)
  or exists(select 1 from public.imoveis i where i.id=imovel_id and (public.ve_tudo() or i.corretor_id=(select auth.uid())))));
create policy dc_del on public.documentos for delete to authenticated using (created_by=(select auth.uid()) or public.e_admin());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('documentos','documentos',false,10485760,array['application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/msword']),
 ('vistorias','vistorias',false,2097152,array['image/jpeg']);
create policy dc_arq_sel on storage.objects for select to authenticated using (bucket_id='documentos' and exists(select 1 from public.documentos d where d.caminho=name));
create policy dc_arq_ins on storage.objects for insert to authenticated with check (bucket_id='documentos' and (public.eu()).id is not null and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy dc_arq_del on storage.objects for delete to authenticated using (bucket_id='documentos' and exists(select 1 from public.documentos d where d.caminho=name and (d.created_by=(select auth.uid()) or public.e_admin())));

-- ===== Vistorias =====
create table public.vistorias(
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos(id) on delete restrict,
  tipo text not null check (tipo in ('Entrada','Saída')), data date not null default public.hoje_br(),
  itens jsonb not null default '[]' check (jsonb_typeof(itens)='array'), leituras text, observacoes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), unique(contrato_id,tipo)
);
alter table public.vistorias enable row level security;
create policy vs_all on public.vistorias for all to authenticated using (public.pode('contratos') and exists(select 1 from public.contratos k where k.id=contrato_id)) with check (public.pode('contratos') and exists(select 1 from public.contratos k where k.id=contrato_id));
create policy vs_arq on storage.objects for select to authenticated using (bucket_id='vistorias' and exists(select 1 from public.vistorias v where v.id::text=(storage.foldername(name))[1]));
create policy vs_arq_ins on storage.objects for insert to authenticated with check (bucket_id='vistorias' and exists(select 1 from public.vistorias v where v.id::text=(storage.foldername(name))[1]));
create policy vs_arq_del on storage.objects for delete to authenticated using (bucket_id='vistorias' and exists(select 1 from public.vistorias v where v.id::text=(storage.foldername(name))[1]));

-- ===== Contas dos imóveis =====
create table public.despesas(
  id uuid primary key default gen_random_uuid(),
  imovel_id uuid not null references public.imoveis(id) on delete restrict,
  tipo text not null default 'Outros', descricao text, valor numeric not null check (valor>0), vencimento date not null,
  responsavel text not null default 'Proprietário' check (responsavel in ('Proprietário','Inquilino','Imobiliária')),
  status text not null default 'Aberta' check (status in ('Aberta','Paga','Cancelada')), pago_em date,
  descontar_repasse boolean not null default false, aluguel_id uuid references public.alugueis(id) on delete restrict,
  observacoes text, created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  check (not descontar_repasse or responsavel='Proprietário'), check (aluguel_id is null or (descontar_repasse and status<>'Cancelada'))
);
create index on public.despesas(imovel_id); create index on public.despesas(aluguel_id); create index on public.despesas(vencimento);
alter table public.despesas enable row level security;
create policy dp_all on public.despesas for all to authenticated
 using (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.contratos k where k.imovel_id=despesas.imovel_id)))
 with check (public.pode('financeiro') and (public.ve_tudo() or exists(select 1 from public.contratos k where k.imovel_id=despesas.imovel_id)));

-- conta já descontada em um repasse não muda (para corrigir, desfaça o repasse)
create or replace function public.trava_despesa() returns trigger language plpgsql set search_path=public as $$
begin
  if tg_op='DELETE' then if old.aluguel_id is not null then raise exception 'Esta conta já foi descontada em um repasse'; end if; return old; end if;
  if new.aluguel_id is distinct from old.aluguel_id and current_setting('jm.repasse',true) is distinct from '1' then raise exception 'Use o botão de repasse'; end if;
  if old.aluguel_id is not null and new.aluguel_id is not null and (new.valor<>old.valor or new.status='Cancelada' or new.imovel_id<>old.imovel_id or not new.descontar_repasse) then raise exception 'Esta conta já foi descontada em um repasse'; end if;
  return new;
end $$;
create trigger trava_dp before update or delete on public.despesas for each row execute function public.trava_despesa();
create or replace function public.despesa_nova() returns trigger language plpgsql set search_path=public as $$ begin new.aluguel_id=null; return new; end $$;
create trigger nova_dp before insert on public.despesas for each row execute function public.despesa_nova();

-- repasse com desconto das contas do proprietário, tudo de uma vez
create or replace function public.registrar_repasse(p_aluguel uuid, p_bruto numeric, p_despesas uuid[] default '{}', p_data date default null) returns numeric language plpgsql security definer set search_path=public as $$
declare a public.alugueis; im uuid; tot numeric; n int; ids uuid[] := array(select distinct unnest(coalesce(p_despesas,'{}')));
begin
  if not (public.pode('financeiro') and public.ve_tudo()) then raise exception 'Sem permissão'; end if;
  select * into a from public.alugueis where id=p_aluguel for update;
  if a.id is null or a.status<>'Pago' then raise exception 'O aluguel precisa estar pago'; end if;
  if a.repassado_em is not null then raise exception 'Este repasse já foi registrado'; end if;
  if p_bruto is null or p_bruto<0 or p_bruto>coalesce(a.valor_pago,a.valor) then raise exception 'Valor de repasse inválido'; end if;
  select imovel_id into im from public.contratos where id=a.contrato_id;
  perform 1 from public.despesas where id=any(ids) for update;
  select count(*), coalesce(sum(valor),0) into n, tot from public.despesas where id=any(ids) and imovel_id=im and descontar_repasse and aluguel_id is null and status<>'Cancelada';
  if n<>coalesce(cardinality(ids),0) then raise exception 'Uma das contas mudou. Atualize a tela e tente de novo'; end if;
  if tot>p_bruto then raise exception 'As contas passam do valor do repasse'; end if;
  perform set_config('jm.repasse','1',true);
  update public.despesas set aluguel_id=a.id where id=any(ids);
  perform set_config('jm.repasse','',true);
  update public.alugueis set repassado_em=coalesce(p_data,public.hoje_br()), valor_repasse=round(p_bruto-tot,2) where id=a.id;
  return round(p_bruto-tot,2);
end $$;
-- desfazer o repasse devolve as contas para o próximo
create or replace function public.solta_despesas() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.repassado_em is not null and new.repassado_em is null then
    perform set_config('jm.repasse','1',true); update public.despesas set aluguel_id=null where aluguel_id=new.id; perform set_config('jm.repasse','',true);
  end if; return new;
end $$;
create trigger solta_dp after update on public.alugueis for each row execute function public.solta_despesas();

-- ===== Interessados e visitas =====
create table public.leads(
  id uuid primary key default gen_random_uuid(), nome text not null, telefone text, email text,
  origem text not null default 'Outro', etapa text not null default 'Novo' check (etapa in ('Novo','Em atendimento','Visita agendada','Visita realizada','Proposta','Fechado','Perdido')),
  finalidade text check (finalidade in ('Venda','Locação')), tipo text, bairros text, valor_max numeric, quartos_min int, renda numeric,
  imovel_id uuid references public.imoveis(id) on delete set null, cliente_id uuid references public.clientes(id) on delete set null,
  corretor_id uuid references public.profiles(id) on delete set null, proximo_contato date, motivo_perda text, observacoes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz default now()
);
create index on public.leads(etapa); create index on public.leads(corretor_id); create index on public.leads(imovel_id); create index on public.leads(cliente_id);
create trigger t4 before update on public.leads for each row execute function public.tocar_updated();
alter table public.leads enable row level security;
create policy ld_sel on public.leads for select to authenticated using (public.pode('clientes') and (public.ve_tudo() or corretor_id=(select auth.uid()) or created_by=(select auth.uid())));
create policy ld_ins on public.leads for insert to authenticated with check (public.pode('clientes'));
create policy ld_upd on public.leads for update to authenticated using (public.pode('clientes') and (public.ve_tudo() or corretor_id=(select auth.uid()) or created_by=(select auth.uid()))) with check (public.pode('clientes'));
create policy ld_del on public.leads for delete to authenticated using (public.e_admin());

create table public.visitas(
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade, imovel_id uuid not null references public.imoveis(id) on delete restrict,
  corretor_id uuid references public.profiles(id) on delete set null, quando timestamptz not null,
  status text not null default 'Marcada' check (status in ('Marcada','Realizada','Não compareceu','Cancelada')), retorno text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index on public.visitas(lead_id); create index on public.visitas(imovel_id); create index on public.visitas(quando); create index on public.visitas(corretor_id);
alter table public.visitas enable row level security;
create policy vi_all on public.visitas for all to authenticated
 using (public.pode('clientes') and (corretor_id=(select auth.uid()) or exists(select 1 from public.leads l where l.id=lead_id)))
 with check (public.pode('clientes') and exists(select 1 from public.leads l where l.id=lead_id));

-- ===== Avisos de cobrança enviados =====
create table public.avisos(
  id uuid primary key default gen_random_uuid(), aluguel_id uuid not null references public.alugueis(id) on delete cascade,
  regra text not null, created_by uuid default auth.uid(), created_at timestamptz not null default now(), unique(aluguel_id,regra)
);
alter table public.avisos enable row level security;
create policy av_sel on public.avisos for select to authenticated using (public.pode('financeiro') and exists(select 1 from public.alugueis a where a.id=aluguel_id));
create policy av_ins on public.avisos for insert to authenticated with check (public.pode('financeiro') and exists(select 1 from public.alugueis a where a.id=aluguel_id));

-- ===== Site público: só o que pode aparecer (sem rua, número nem proprietário) =====
create or replace function public.site_info() returns json language sql stable security definer set search_path=public as
$$ select json_build_object('nome',nome,'creci',creci,'whatsapp',whatsapp,'telefone',telefone,'endereco',endereco,'email',email) from public.config where id=1 $$;
create or replace function public.site_imoveis() returns table(codigo text, tipo text, finalidade text, bairro text, cidade text, uf text, area numeric, area_construida numeric, quartos int, suites int, banheiros int, vagas int, valor numeric, condominio numeric, iptu_anual numeric, titulo text, descricao text, fotos text[], desde date)
language sql stable security definer set search_path=public as
$$ select codigo,tipo,finalidade,bairro,cidade,uf,area,area_construida,quartos,suites,banheiros,vagas,valor,condominio,iptu_anual,titulo,descricao,fotos,coalesce(anunciado_em,created_at::date)
   from public.imoveis where status='Disponível' and publicar order by 19 desc, codigo $$;
create or replace function public.site_contato(p_codigo text, p_nome text, p_telefone text, p_mensagem text default null) returns void language plpgsql volatile security definer set search_path=public as $$
declare tel text := regexp_replace(coalesce(p_telefone,''),'\D','','g'); i public.imoveis;
begin
  if length(trim(coalesce(p_nome,'')))<2 or length(p_nome)>80 then raise exception 'Informe seu nome'; end if;
  if length(tel) not between 10 and 13 then raise exception 'Informe o telefone com DDD'; end if;
  if length(coalesce(p_mensagem,''))>500 then raise exception 'Mensagem muito longa'; end if;
  if (select count(*) from public.leads where origem='Site' and created_at>now()-interval '1 hour')>=40 then raise exception 'Muitos contatos agora. Chame no WhatsApp'; end if;
  if (select count(*) from public.leads where origem='Site' and telefone=tel and created_at>now()-interval '1 day')>=3 then return; end if;
  select * into i from public.imoveis where codigo=p_codigo and status='Disponível' and publicar;
  insert into public.leads(nome,telefone,origem,finalidade,imovel_id,observacoes,created_by) values(trim(p_nome),tel,'Site',i.finalidade,i.id,nullif(trim(coalesce(p_mensagem,'')),''),null);
end $$;

revoke execute on function public.trava_despesa(), public.despesa_nova(), public.solta_despesas(), public.registrar_repasse(uuid,numeric,uuid[],date), public.site_info(), public.site_imoveis(), public.site_contato(text,text,text,text) from public, anon, authenticated;
grant execute on function public.registrar_repasse(uuid,numeric,uuid[],date) to authenticated;
grant execute on function public.site_info(), public.site_imoveis(), public.site_contato(text,text,text,text) to anon, authenticated;
