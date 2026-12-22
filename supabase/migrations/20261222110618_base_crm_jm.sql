create extension if not exists pgcrypto;

-- ===== Usuários =====
create table public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default '',
  email text,
  perfil text not null default 'corretor' check (perfil in ('admin','corretor','financeiro')),
  permissoes text[] not null default '{}',
  so_proprios boolean not null default false,
  ativo boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.eu() returns public.profiles language sql stable security definer set search_path=public as
$$ select * from public.profiles where id=auth.uid() and ativo $$;
create or replace function public.pode(area text) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from public.profiles where id=auth.uid() and ativo and (perfil='admin' or area=any(permissoes))) $$;
create or replace function public.e_admin() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from public.profiles where id=auth.uid() and ativo and perfil='admin') $$;
create or replace function public.ve_tudo() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from public.profiles where id=auth.uid() and ativo and not so_proprios) $$;

create or replace function public.novo_usuario() returns trigger language plpgsql security definer set search_path=public as $$
declare m jsonb := coalesce(new.raw_app_meta_data,'{}'); primeiro boolean;
begin
  select not exists(select 1 from public.profiles where perfil='admin' and ativo) into primeiro;
  insert into public.profiles(id,nome,email,perfil,permissoes,so_proprios,ativo) values(
    new.id,
    coalesce(m->>'nome', new.raw_user_meta_data->>'nome', split_part(new.email,'@',1)),
    new.email,
    case when primeiro then 'admin' else coalesce(m->>'perfil','corretor') end,
    case when primeiro then '{}'::text[] else coalesce(array(select jsonb_array_elements_text(m->'permissoes')),'{}') end,
    case when primeiro then false else coalesce((m->>'so_proprios')::boolean,false) end,
    primeiro or (m ? 'perfil')
  );
  return new;
end $$;
create trigger ao_criar_usuario after insert on auth.users for each row execute function public.novo_usuario();

create or replace function public.precisa_admin() returns boolean language sql stable security definer set search_path=public as
$$ select not exists(select 1 from public.profiles where perfil='admin' and ativo) $$;
grant execute on function public.precisa_admin() to anon, authenticated;

-- ===== Configurações =====
create table public.config(
  id int primary key default 1 check (id=1),
  nome text not null default 'JM Imóveis', creci text default 'J 30.243', cnpj text, endereco text, telefone text, whatsapp text default '(19) 99392-9512', email text,
  banco text, agencia text, conta text, beneficiario text, chave_pix text,
  com_venda_imob numeric not null default 6, com_venda_corretor numeric not null default 2,
  com_aluguel_imob numeric not null default 10, com_aluguel_corretor numeric not null default 6,
  multa_pct numeric not null default 10, juros_mes_pct numeric not null default 1,
  renda_mult numeric not null default 3, renda_inclui_encargos boolean not null default true,
  renda_conjunta boolean not null default true, renda_fiador_mult numeric not null default 3,
  fin_comprometimento_pct numeric not null default 30, fin_entrada_min_pct numeric not null default 20,
  fin_juros_ano numeric not null default 12, fin_prazo_anos int not null default 30,
  tolerancia_pct numeric not null default 10,
  updated_at timestamptz default now()
);
insert into public.config(id) values(1);

-- ===== Clientes =====
create table public.clientes(
  id uuid primary key default gen_random_uuid(),
  tipo_pessoa text not null default 'PF' check (tipo_pessoa in ('PF','PJ')),
  nome text not null, cpf_cnpj text, rg text, nascimento date, estado_civil text, profissao text, empresa text,
  renda_mensal numeric default 0, outras_rendas numeric default 0, renda_comprovada boolean default false,
  conjuge_nome text, conjuge_cpf text, conjuge_renda numeric default 0,
  telefone text, whatsapp text, email text, aceita_whatsapp boolean default false,
  cep text, endereco text, numero text, complemento text, bairro text, cidade text default 'Campinas', uf text default 'SP',
  papeis text[] not null default '{}',
  repasse_banco text, repasse_agencia text, repasse_conta text, repasse_pix text,
  observacoes text,
  corretor_id uuid references public.profiles(id) on delete set null,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz default now()
);
create unique index clientes_doc_uq on public.clientes(cpf_cnpj) where cpf_cnpj is not null and cpf_cnpj<>'';
create index on public.clientes(nome);

-- ===== Imóveis =====
create sequence public.imovel_cod start 101;
create table public.imoveis(
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('JM-'||nextval('public.imovel_cod')),
  proprietario_id uuid references public.clientes(id) on delete set null,
  corretor_id uuid references public.profiles(id) on delete set null,
  tipo text not null default 'Casa', finalidade text not null default 'Locação' check (finalidade in ('Venda','Locação')),
  status text not null default 'Disponível' check (status in ('Disponível','Reservado','Alugado','Vendido','Inativo')),
  endereco text not null default '', numero text, complemento text, bairro text, cidade text default 'Campinas', uf text default 'SP', cep text,
  area numeric, area_construida numeric, quartos int, suites int, banheiros int, vagas int,
  valor numeric not null default 0, condominio numeric default 0, iptu_anual numeric default 0,
  titulo text, descricao text,
  created_at timestamptz not null default now(), updated_at timestamptz default now()
);

-- ===== Contratos =====
create table public.contratos(
  id uuid primary key default gen_random_uuid(),
  tipo text not null default 'Locação' check (tipo in ('Locação','Venda','Administração')),
  imovel_id uuid not null references public.imoveis(id) on delete restrict,
  locatario_id uuid references public.clientes(id) on delete restrict,
  proprietario_id uuid references public.clientes(id) on delete restrict,
  fiador_id uuid references public.clientes(id) on delete set null,
  valor numeric not null, inicio date not null, prazo_meses int not null default 30,
  dia_vencimento int not null default 10 check (dia_vencimento between 1 and 28),
  indice text not null default 'IGP-M', taxa_adm_pct numeric not null default 10,
  garantia text, status text not null default 'Ativo' check (status in ('Rascunho','Ativo','Encerrado')),
  ultimo_reajuste date, observacoes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);

create table public.reajustes(
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos(id) on delete cascade,
  data date not null default current_date, indice text, percentual numeric not null,
  valor_anterior numeric not null, valor_novo numeric not null,
  created_by uuid default auth.uid(), created_at timestamptz default now()
);

-- ===== Aluguéis do mês =====
create table public.alugueis(
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos(id) on delete cascade,
  competencia date not null, vencimento date not null, valor numeric not null,
  status text not null default 'Aberto' check (status in ('Aberto','Pago','Cancelado')),
  pago_em date, valor_pago numeric, forma text, repassado_em date, valor_repasse numeric, observacoes text,
  created_at timestamptz default now(),
  unique(contrato_id, competencia)
);

-- ===== Notas promissórias =====
create table public.promissorias(
  id uuid primary key default gen_random_uuid(),
  vencimento date, devedor text not null, devedor_id uuid references public.clientes(id) on delete set null,
  numero int, total int, credor text, credor_id uuid references public.clientes(id) on delete set null,
  valor numeric not null, status text not null default 'Aberta' check (status in ('Aberta','Paga','Cancelada')),
  pago_em date, observacoes text, created_at timestamptz default now()
);

-- ===== Cobranças (boleto/Pix) =====
create table public.cobrancas(
  id uuid primary key default gen_random_uuid(),
  forma text not null default 'Boleto' check (forma in ('Boleto','Pix','Boleto e Pix')),
  cliente_id uuid not null references public.clientes(id) on delete restrict,
  aluguel_id uuid references public.alugueis(id) on delete set null,
  promissoria_id uuid references public.promissorias(id) on delete set null,
  descricao text not null, valor numeric not null, vencimento date not null,
  status text not null default 'Pendente' check (status in ('Pendente','Registrada','Paga','Cancelada','Erro')),
  gateway_id text, url text, linha_digitavel text, pix_copia_cola text, erro text, pago_em date,
  created_by uuid default auth.uid(), created_at timestamptz default now()
);

-- ===== Análises de renda =====
create table public.analises_renda(
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  imovel_id uuid references public.imoveis(id) on delete set null,
  fiador_id uuid references public.clientes(id) on delete set null,
  resultado text not null, detalhes jsonb, created_by uuid default auth.uid(), created_at timestamptz default now()
);

-- ===== Segurança (RLS) =====
alter table public.profiles enable row level security;
alter table public.config enable row level security;
alter table public.clientes enable row level security;
alter table public.imoveis enable row level security;
alter table public.contratos enable row level security;
alter table public.reajustes enable row level security;
alter table public.alugueis enable row level security;
alter table public.promissorias enable row level security;
alter table public.cobrancas enable row level security;
alter table public.analises_renda enable row level security;

create policy p_sel on public.profiles for select to authenticated using (id=auth.uid() or public.pode('usuarios') or (select ativo from public.profiles where id=auth.uid()));
create policy p_adm on public.profiles for update to authenticated using (public.pode('usuarios')) with check (public.pode('usuarios'));

create policy c_sel on public.config for select to authenticated using ((public.eu()).id is not null);
create policy c_upd on public.config for update to authenticated using (public.pode('config')) with check (public.pode('config'));

create policy cli_sel on public.clientes for select to authenticated using (public.pode('clientes') and (public.ve_tudo() or corretor_id=auth.uid() or created_by=auth.uid()));
create policy cli_ins on public.clientes for insert to authenticated with check (public.pode('clientes'));
create policy cli_upd on public.clientes for update to authenticated using (public.pode('clientes') and (public.ve_tudo() or corretor_id=auth.uid() or created_by=auth.uid())) with check (public.pode('clientes'));
create policy cli_del on public.clientes for delete to authenticated using (public.e_admin());

create policy im_sel on public.imoveis for select to authenticated using (public.pode('imoveis'));
create policy im_ins on public.imoveis for insert to authenticated with check (public.pode('imoveis'));
create policy im_upd on public.imoveis for update to authenticated using (public.pode('imoveis') and (public.ve_tudo() or corretor_id=auth.uid())) with check (public.pode('imoveis'));
create policy im_del on public.imoveis for delete to authenticated using (public.e_admin());

create policy ct_sel on public.contratos for select to authenticated using (public.pode('contratos'));
create policy ct_all on public.contratos for all to authenticated using (public.pode('contratos') and public.ve_tudo()) with check (public.pode('contratos') and public.ve_tudo());
create policy rj_sel on public.reajustes for select to authenticated using (public.pode('contratos'));
create policy rj_ins on public.reajustes for insert to authenticated with check (public.pode('contratos') and public.ve_tudo());

create policy al_all on public.alugueis for all to authenticated using (public.pode('financeiro')) with check (public.pode('financeiro'));
create policy pr_all on public.promissorias for all to authenticated using (public.pode('financeiro')) with check (public.pode('financeiro'));
create policy cb_all on public.cobrancas for all to authenticated using (public.pode('financeiro')) with check (public.pode('financeiro'));

create policy an_sel on public.analises_renda for select to authenticated using (public.pode('clientes'));
create policy an_ins on public.analises_renda for insert to authenticated with check (public.pode('clientes'));

-- ===== Funções de negócio =====
create or replace function public.gerar_alugueis(p_comp date) returns int language plpgsql security definer set search_path=public as $$
declare n int; c date := date_trunc('month',p_comp)::date;
begin
  if not public.pode('financeiro') then raise exception 'Sem permissão'; end if;
  insert into public.alugueis(contrato_id,competencia,vencimento,valor)
  select k.id, c, (c + (least(k.dia_vencimento, extract(day from (c+interval '1 month - 1 day'))::int)-1))::date, k.valor
  from public.contratos k
  where k.tipo='Locação' and k.status='Ativo' and k.inicio <= (c+interval '1 month - 1 day')::date
    and (k.inicio + make_interval(months=>k.prazo_meses)) > c
  on conflict (contrato_id,competencia) do nothing;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.aplicar_reajuste(p_contrato uuid, p_pct numeric, p_data date default current_date) returns numeric language plpgsql security definer set search_path=public as $$
declare k public.contratos; novo numeric;
begin
  if not (public.pode('contratos') and public.ve_tudo()) then raise exception 'Sem permissão'; end if;
  if p_pct < -50 or p_pct > 100 then raise exception 'Percentual fora do esperado'; end if;
  select * into k from public.contratos where id=p_contrato for update;
  if k.id is null then raise exception 'Contrato não encontrado'; end if;
  novo := round(k.valor*(1+p_pct/100),2);
  insert into public.reajustes(contrato_id,data,indice,percentual,valor_anterior,valor_novo) values(k.id,p_data,k.indice,p_pct,k.valor,novo);
  update public.contratos set valor=novo, ultimo_reajuste=p_data where id=k.id;
  update public.alugueis set valor=novo where contrato_id=k.id and status='Aberto' and vencimento>=p_data;
  return novo;
end $$;

create or replace function public.tocar_updated() returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end $$;
create trigger t1 before update on public.clientes for each row execute function public.tocar_updated();
create trigger t2 before update on public.imoveis for each row execute function public.tocar_updated();
create trigger t3 before update on public.config for each row execute function public.tocar_updated();

-- impede que alguém sem permissão de usuários mude o próprio perfil
create or replace function public.protege_perfil() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.pode('usuarios') then raise exception 'Sem permissão'; end if;
  if old.id=auth.uid() and (new.perfil<>old.perfil or new.ativo<>old.ativo) then raise exception 'Você não pode mudar o próprio perfil'; end if;
  return new;
end $$;
create trigger t4 before update on public.profiles for each row execute function public.protege_perfil();

revoke execute on function public.gerar_alugueis(date) from anon;
revoke execute on function public.aplicar_reajuste(uuid,numeric,date) from anon;
