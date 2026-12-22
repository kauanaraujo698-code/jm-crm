-- mantém o servidor acordado e religa se ele tiver caído
select cron.schedule('jm-servidor','*/10 * * * *',$$ select net.http_get(url:=valor||'/saude', timeout_milliseconds:=60000) from public.segredos_internos where nome='servidor' $$);
