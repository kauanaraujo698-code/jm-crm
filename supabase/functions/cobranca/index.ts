// Registra e cancela boleto e Pix no Asaas. Fica inativa até os segredos ASAAS_API_KEY e ASAAS_AMBIENTE serem cadastrados.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const PAGOS = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let id = "", reservada = false;
  const grava = async (o: Record<string, unknown>) => { const { error } = await adm.from("cobrancas").update(o).eq("id", id); if (error) throw new Error(error.message); };
  try {
    const tk = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: u } = await adm.auth.getUser(tk);
    if (!u?.user) return json({ erro: "Sessão inválida" }, 401);
    const { data: eu } = await adm.from("profiles").select("*").eq("id", u.user.id).single();
    if (!eu?.ativo || !(eu.perfil === "admin" || eu.permissoes.includes("financeiro"))) return json({ erro: "Sem permissão" }, 403);

    const b = await req.json();
    id = String(b.id || "");
    const { data: c } = await adm.from("cobrancas").select("*, cliente:clientes(*)").eq("id", id).single();
    if (!c) { id = ""; return json({ erro: "Cobrança não encontrada" }, 404); }
    const cl = c.cliente;
    if (eu.so_proprios && cl.corretor_id !== eu.id && cl.created_by !== eu.id) return json({ erro: "Sem permissão" }, 403);

    const key = Deno.env.get("ASAAS_API_KEY");
    const base = Deno.env.get("ASAAS_AMBIENTE") === "producao" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
    const api = async (path: string, init: RequestInit = {}) => {
      const r = await fetch(base + path, { ...init, headers: { access_token: key!, "Content-Type": "application/json", "User-Agent": "jm-imoveis-crm" } });
      const t = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(t?.errors?.[0]?.description || `Asaas respondeu ${r.status}`);
      return t;
    };
    // procura no Asaas uma cobrança já criada para este registro (evita duplicar depois de uma falha)
    const existente = async () => c.gateway_id
      ? await api(`/payments/${c.gateway_id}`)
      : ((await api(`/payments?externalReference=${c.id}`)).data || []).find((p: any) => !p.deleted);

    if (b.acao === "cancelar") {
      if (c.status === "Paga") return json({ erro: "Esta cobrança já foi paga" }, 400);
      if (c.status === "Cancelada") return json({ ok: true });
      if (!key) {
        if (c.gateway_id) return json({ erro: "A chave do Asaas não está configurada. O boleto continua ativo no banco." }, 400);
      } else {
        try {
          const p = await existente();
          if (p && PAGOS.includes(p.status)) return json({ erro: "O cliente já pagou esta cobrança. Aguarde a baixa automática." }, 400);
          if (p && !p.deleted) await api(`/payments/${p.id}`, { method: "DELETE" });
        } catch (e) {
          // o boleto pode continuar ativo: mantém a situação atual
          const m = "Não foi possível cancelar no banco: " + (e as Error).message;
          await grava({ erro: m });
          return json({ erro: m }, 400);
        }
      }
      await grava({ status: "Cancelada", erro: null });
      return json({ ok: true });
    }

    if (!key) return json({ erro: "Integração bancária ainda não configurada. Cadastre a chave do Asaas no Supabase." }, 400);
    if (c.aluguel_id) { const { data: a } = await adm.from("alugueis").select("status").eq("id", c.aluguel_id).single(); if (a?.status !== "Aberto") return json({ erro: "Este aluguel não está em aberto" }, 400); }
    if (c.promissoria_id) { const { data: a } = await adm.from("promissorias").select("status").eq("id", c.promissoria_id).single(); if (a?.status !== "Aberta") return json({ erro: "Esta promissória não está em aberto" }, 400); }

    // reserva: só uma chamada por vez registra; libera se a anterior travou há mais de 2 minutos
    const limite = new Date(Date.now() - 120000).toISOString();
    const { data: res, error: er } = await adm.from("cobrancas").update({ status: "Registrando", tentativa_em: new Date().toISOString(), erro: null })
      .eq("id", id).or(`status.in.(Pendente,Erro),and(status.eq.Registrando,tentativa_em.lt.${limite})`).select("id");
    if (er) throw new Error(er.message);
    if (!res?.length) return json({ erro: "Esta cobrança já foi registrada ou está sendo registrada" }, 400);
    reservada = true;

    let pg = await existente();
    if (!pg) {
      const doc = String(cl.cpf_cnpj || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
      if (doc.length !== 11 && doc.length !== 14) throw new Error("O cliente precisa de CPF ou CNPJ no cadastro");
      let cust = (await api(`/customers?cpfCnpj=${doc}`)).data?.[0];
      if (!cust) cust = await api("/customers", {
        method: "POST",
        body: JSON.stringify({
          name: cl.nome, cpfCnpj: doc, email: cl.email || undefined,
          mobilePhone: String(cl.whatsapp || cl.telefone || "").replace(/\D/g, "") || undefined,
          postalCode: String(cl.cep || "").replace(/\D/g, "") || undefined, address: cl.endereco || undefined,
          addressNumber: cl.numero || undefined, province: cl.bairro || undefined, externalReference: cl.id,
          notificationDisabled: true,
        }),
      });
      else if (!cust.notificationDisabled) await api(`/customers/${cust.id}`, { method: "PUT", body: JSON.stringify({ notificationDisabled: true }) });

      // multa e juros: nunca cobra multa sobre um valor que já tem encargos; promissória não tem encargos
      const { data: cfg } = await adm.from("config").select("multa_pct, juros_mes_pct").single();
      let multa = Number(cfg?.multa_pct ?? 0), juros = Number(cfg?.juros_mes_pct ?? 0);
      if (c.promissoria_id) multa = juros = 0;
      if (c.aluguel_id) {
        const { data: a } = await adm.from("alugueis").select("valor").eq("id", c.aluguel_id).single();
        if (Number(c.valor) > Number(a!.valor)) { multa = 0; juros = Math.round(juros * Number(a!.valor) / Number(c.valor) * 100) / 100; }
      }
      pg = await api("/payments", {
        method: "POST",
        body: JSON.stringify({
          customer: cust.id, billingType: c.forma === "Pix" ? "PIX" : c.forma === "Boleto" ? "BOLETO" : "UNDEFINED",
          value: Number(c.valor), dueDate: c.vencimento, description: c.descricao, externalReference: c.id,
          ...(multa ? { fine: { value: multa } } : {}), ...(juros ? { interest: { value: juros } } : {}),
        }),
      });
    }
    await grava({ status: "Registrada", gateway_id: pg.id, url: pg.invoiceUrl || pg.bankSlipUrl, erro: null });
    reservada = false;
    const upd: Record<string, unknown> = {};
    if (c.forma !== "Pix") { try { upd.linha_digitavel = (await api(`/payments/${pg.id}/identificationField`)).identificationField; } catch { /* boleto ainda processando */ } }
    if (c.forma !== "Boleto") { try { upd.pix_copia_cola = (await api(`/payments/${pg.id}/pixQrCode`)).payload; } catch { /* Pix indisponível */ } }
    if (Object.keys(upd).length) await grava(upd);
    return json({ ok: true });
  } catch (e) {
    const m = String((e as Error).message || e);
    if (id && reservada) await adm.from("cobrancas").update({ status: "Erro", erro: m }).eq("id", id);
    return json({ erro: m }, 400);
  }
});
