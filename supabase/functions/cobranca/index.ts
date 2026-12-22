// Registra boleto e Pix no Asaas. Fica inativa até os segredos ASAAS_API_KEY e ASAAS_AMBIENTE serem cadastrados.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let id = "";
  try {
    const tk = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: u } = await adm.auth.getUser(tk);
    if (!u?.user) return json({ erro: "Sessão inválida" }, 401);
    const { data: eu } = await adm.from("profiles").select("*").eq("id", u.user.id).single();
    if (!eu?.ativo || !(eu.perfil === "admin" || eu.permissoes.includes("financeiro"))) return json({ erro: "Sem permissão" }, 403);

    const b = await req.json();
    id = b.id;
    const key = Deno.env.get("ASAAS_API_KEY");
    if (!key) return json({ erro: "Integração bancária ainda não configurada. Cadastre a chave do Asaas no Supabase." }, 400);
    const base = Deno.env.get("ASAAS_AMBIENTE") === "producao" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const api = async (path: string, init: RequestInit = {}) => {
      const r = await fetch(base + path, { ...init, headers: { access_token: key, "Content-Type": "application/json", "User-Agent": "jm-imoveis-crm", ...(init.headers || {}) } });
      const t = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(t?.errors?.[0]?.description || `Asaas respondeu ${r.status}`);
      return t;
    };

    const { data: c } = await adm.from("cobrancas").select("*, cliente:clientes(*)").eq("id", id).single();
    if (!c) return json({ erro: "Cobrança não encontrada" }, 404);

    if (b.acao === "cancelar") {
      if (c.gateway_id) await api(`/payments/${c.gateway_id}`, { method: "DELETE" });
      await adm.from("cobrancas").update({ status: "Cancelada" }).eq("id", id);
      return json({ ok: true });
    }
    if (c.status !== "Pendente" && c.status !== "Erro") return json({ erro: "Esta cobrança já foi registrada" }, 400);

    const cl = c.cliente;
    const doc = String(cl.cpf_cnpj || "").replace(/\D/g, "");
    if (doc.length !== 11 && doc.length !== 14) throw new Error("O cliente precisa de CPF ou CNPJ válido no cadastro");
    const achado = await api(`/customers?cpfCnpj=${doc}`);
    const cust = achado.data?.[0] || await api("/customers", {
      method: "POST",
      body: JSON.stringify({
        name: cl.nome, cpfCnpj: doc, email: cl.email || undefined,
        mobilePhone: String(cl.whatsapp || cl.telefone || "").replace(/\D/g, "") || undefined,
        postalCode: String(cl.cep || "").replace(/\D/g, "") || undefined, address: cl.endereco || undefined,
        addressNumber: cl.numero || undefined, province: cl.bairro || undefined, externalReference: cl.id,
        notificationDisabled: true,
      }),
    });
    const { data: cfg } = await adm.from("config").select("multa_pct, juros_mes_pct").single();
    const pg = await api("/payments", {
      method: "POST",
      body: JSON.stringify({
        customer: cust.id, billingType: c.forma === "Pix" ? "PIX" : c.forma === "Boleto" ? "BOLETO" : "UNDEFINED",
        value: Number(c.valor), dueDate: c.vencimento, description: c.descricao, externalReference: c.id,
        fine: { value: Number(cfg?.multa_pct ?? 10) }, interest: { value: Number(cfg?.juros_mes_pct ?? 1) },
      }),
    });
    const upd: Record<string, unknown> = { status: "Registrada", gateway_id: pg.id, url: pg.invoiceUrl || pg.bankSlipUrl, erro: null };
    if (c.forma !== "Pix") { try { upd.linha_digitavel = (await api(`/payments/${pg.id}/identificationField`)).identificationField; } catch { /* boleto ainda processando */ } }
    if (c.forma !== "Boleto") { try { upd.pix_copia_cola = (await api(`/payments/${pg.id}/pixQrCode`)).payload; } catch { /* Pix indisponível */ } }
    await adm.from("cobrancas").update(upd).eq("id", id);
    return json({ ok: true });
  } catch (e) {
    const m = String((e as Error).message || e);
    if (id) await adm.from("cobrancas").update({ status: "Erro", erro: m }).eq("id", id);
    return json({ erro: m }, 400);
  }
});
