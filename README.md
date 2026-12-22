# Sistema JM Imóveis

Feito pela Criar Araújo. O site fica em `docs/` e o banco de dados no Supabase (projeto `jm-imoveis-crm`, região São Paulo).

## Primeiro acesso
1. No painel do Supabase, abra **Authentication > Users > Add user**, informe o e-mail e a senha do administrador e marque **Auto Confirm User**.
2. Entre no sistema com esse e-mail. O primeiro usuário vira administrador automaticamente.
3. Em **Authentication > Sign In / Providers**, desligue **Allow new users to sign up**. Os demais usuários são criados dentro do sistema, em Usuários.

## Boleto e Pix (Asaas)
Em **Edge Functions > Secrets**, cadastre:
- `ASAAS_API_KEY`: chave da API do Asaas
- `ASAAS_AMBIENTE`: `sandbox` para testes ou `producao`
- `ASAAS_WEBHOOK_TOKEN`: um texto secreto qualquer

No Asaas, crie um webhook de cobranças apontando para
`https://ekidiclzuibjdmqgxxcx.supabase.co/functions/v1/asaas-webhook`, com o mesmo token.

## Banco de dados
Toda a estrutura está em `supabase/migrations/`, na ordem dos nomes. Para mudar de servidor, aplique as migrações em outro projeto Supabase e troque `SB_URL` e `SB_KEY` no início de `docs/app.js`.

## Publicar
Aplique primeiro as migrações, depois as funções e por último o site.

Sirva a pasta `docs/` em qualquer hospedagem estática (GitHub Pages, Netlify, Vercel).

## Notificações no celular
As chaves são criadas sozinhas pela função `notificar`. Cada pessoa liga em Configurações > Notificações no celular.

## WhatsApp por QR code
O servidor fica em `servidor-whatsapp/` e sobe no Render pelo `render.yaml` (New > Blueprint). Ele pede uma única chave, `TOKEN`: no SQL Editor do Supabase rode `select valor from segredos_internos where nome='whats'` e cole o resultado direto no Render. Ao ligar, ele se apresenta sozinho ao sistema; a sessão do aparelho fica na tabela `whats_sessao`.

Em Edge Functions > Secrets, cadastre `GEMINI_API_KEY` (e, se quiser, `GEMINI_MODELO`). Depois, gere o QR code em Configurações > Conexão do WhatsApp. As conversas antigas individuais entram ao ler o QR code, sem acionar automações. Não é a conexão oficial da Meta: há risco de bloqueio do número, mesmo com as travas.
