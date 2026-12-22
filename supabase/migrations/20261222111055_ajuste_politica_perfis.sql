drop policy p_sel on public.profiles;
create policy p_sel on public.profiles for select to authenticated using (id=auth.uid() or (public.eu()).id is not null);
