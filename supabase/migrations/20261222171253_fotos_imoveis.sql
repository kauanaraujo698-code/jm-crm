-- Fotos dos imóveis: arquivos no Storage, caminhos no cadastro
alter table public.imoveis add column fotos text[] not null default '{}';
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('imoveis','imoveis',true,2097152,array['image/jpeg']);
create policy im_foto_sel on storage.objects for select to authenticated using (bucket_id='imoveis' and public.pode('imoveis'));
create policy im_foto_ins on storage.objects for insert to authenticated with check (bucket_id='imoveis' and public.pode('imoveis'));
create policy im_foto_del on storage.objects for delete to authenticated using (bucket_id='imoveis' and public.pode('imoveis') and (public.ve_tudo() or owner_id=(select auth.uid())::text));
