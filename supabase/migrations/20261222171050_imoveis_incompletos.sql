-- Imóveis trazidos de anúncios: situação "Incompleto", data e link do post
alter table public.imoveis drop constraint imoveis_status_check;
alter table public.imoveis add constraint imoveis_status_check check (status in ('Incompleto','Disponível','Reservado','Alugado','Vendido','Inativo'));
alter table public.imoveis add column anunciado_em date;
alter table public.imoveis add column origem_url text check (origem_url ~ '^https://');
alter table public.imoveis add column observacoes text;
create unique index imoveis_origem_uq on public.imoveis(origem_url) where origem_url is not null;
