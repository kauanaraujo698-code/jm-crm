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

## Publicar
Sirva a pasta `docs/` em qualquer hospedagem estática (GitHub Pages, Netlify, Vercel).
