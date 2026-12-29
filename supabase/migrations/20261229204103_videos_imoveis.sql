-- vídeos no cadastro do imóvel, mostrados também no site
alter table public.imoveis add column videos text[] not null default '{}';
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('videos','videos',true,52428800,array['video/mp4','video/quicktime','video/webm']);
create policy im_video_sel on storage.objects for select to authenticated using (bucket_id='videos' and public.pode('imoveis'));
create policy im_video_ins on storage.objects for insert to authenticated with check (bucket_id='videos' and public.pode('imoveis'));
create policy im_video_del on storage.objects for delete to authenticated using (bucket_id='videos' and public.pode('imoveis') and (public.ve_tudo() or owner_id=(select auth.uid())::text));
drop function public.site_imoveis();
create function public.site_imoveis() returns table(codigo text, tipo text, finalidade text, bairro text, cidade text, uf text, area numeric, area_construida numeric, quartos integer, suites integer, banheiros integer, vagas integer, valor numeric, condominio numeric, iptu_anual numeric, titulo text, descricao text, fotos text[], desde date, videos text[]) language sql stable security definer set search_path=public as $$
  select codigo,tipo,finalidade,bairro,cidade,uf,area,area_construida,quartos,suites,banheiros,vagas,valor,condominio,iptu_anual,titulo,descricao,fotos,coalesce(anunciado_em,created_at::date),videos
  from public.imoveis where status='Disponível' and publicar order by 19 desc, codigo $$;
revoke all on function public.site_imoveis() from public; grant execute on function public.site_imoveis() to anon, authenticated;
