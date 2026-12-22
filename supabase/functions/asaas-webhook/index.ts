// Recebe os avisos do Asaas: dá baixa quando o cliente paga e desfaz a baixa quando há estorno.
// Exige o cabeçalho asaas-access-token igual ao segredo ASAAS_WEBHOOK_TOKEN.
// Se algo falhar, responde 500 para o Asaas tentar de novo.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const hojeBR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

Deno.serve(async (req) => {
  const tok = Deno.env.get("ASAAS_WEBHOOK_TOKEN");
  if (!tok || req.headers.get("asaas-access-token") !== tok) return new Response("nao autorizado", { status: 401 });
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ok = async (p: any) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
  try {
    const ev = await req.json().catch(() => ({}));
    const p = ev?.payment;
    if (!p?.id) return new Response("ok");
    let c = await ok(adm.from("cobrancas").select("*").eq("gateway_id", p.id).maybeSingle());
    if (!c && /^[0-9a-f-]{36}$/i.test(p.externalReference || "")) c = await ok(adm.from("cobrancas").select("*").eq("id", p.externalReference).is("gateway_id", null).maybeSingle());
    if (!c) return new Response("ok");
    const tabela = c.aluguel_id ? "alugueis" : c.promissoria_id ? "promissorias" : "", alvo = c.aluguel_id || c.promissoria_id;
    const aberto = c.aluguel_id ? "Aberto" : "Aberta", pago = c.aluguel_id ? "Pago" : "Paga";

    if (ev.event === "PAYMENT_RECEIVED" || ev.event === "PAYMENT_CONFIRMED") {
      const dia = String(p.paymentDate || p.clientPaymentDate || hojeBR()).slice(0, 10), nova = c.status !== "Paga";
      await ok(adm.from("cobrancas").update({ status: "Paga", pago_em: dia, gateway_id: p.id }).eq("id", c.id));
      if (tabela) {
        const r = await ok(adm.from(tabela).update({ status: pago, pago_em: dia, ...(c.aluguel_id ? { valor_pago: p.value, forma: c.forma === "Pix" || p.billingType === "PIX" ? "Pix" : "Boleto" } : {}) }).eq("id", alvo).eq("status", aberto).select("id"));
        if (!r.length && nova) await ok(adm.from("cobrancas").update({ erro: "Atenção: possível pagamento em dobro. O valor já estava baixado ou cancelado no sistema." }).eq("id", c.id));
      }
    } else if (ev.event === "PAYMENT_REFUNDED" || ev.event === "PAYMENT_CHARGEBACK_REQUESTED") {
      const eraPaga = c.status === "Paga" && !c.erro;
      await ok(adm.from("cobrancas").update({ status: "Cancelada", erro: "Pagamento devolvido ao cliente" }).eq("id", c.id));
      if (tabela && eraPaga) await ok(adm.from(tabela).update({ status: aberto, pago_em: null, ...(c.aluguel_id ? { valor_pago: null, forma: null, observacoes: "Pagamento devolvido no Asaas. Confira se o repasse já foi feito." } : {}) }).eq("id", alvo).eq("status", pago));
    } else if (ev.event === "PAYMENT_DELETED" && c.status !== "Paga") {
      await ok(adm.from("cobrancas").update({ status: "Cancelada" }).eq("id", c.id));
    }
    return new Response("ok");
  } catch (e) {
    console.error(e);
    return new Response("erro", { status: 500 });
  }
});
