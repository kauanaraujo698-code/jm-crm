// Recebe o aviso de pagamento do Asaas e dá baixa na cobrança, no aluguel ou na promissória.
// Exige o cabeçalho asaas-access-token igual ao segredo ASAAS_WEBHOOK_TOKEN.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

Deno.serve(async (req) => {
  const tok = Deno.env.get("ASAAS_WEBHOOK_TOKEN");
  if (!tok || req.headers.get("asaas-access-token") !== tok) return new Response("nao autorizado", { status: 401 });
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ev = await req.json().catch(() => ({}));
  const p = ev?.payment;
  if (!p?.id) return new Response("ok");
  const { data: c } = await adm.from("cobrancas").select("*").eq("gateway_id", p.id).maybeSingle();
  if (!c) return new Response("ok");

  if (ev.event === "PAYMENT_RECEIVED" || ev.event === "PAYMENT_CONFIRMED") {
    const dia = (p.paymentDate || p.clientPaymentDate || new Date().toISOString()).slice(0, 10);
    await adm.from("cobrancas").update({ status: "Paga", pago_em: dia }).eq("id", c.id);
    if (c.aluguel_id) await adm.from("alugueis").update({ status: "Pago", pago_em: dia, valor_pago: p.value, forma: c.forma }).eq("id", c.aluguel_id).eq("status", "Aberto");
    if (c.promissoria_id) await adm.from("promissorias").update({ status: "Paga", pago_em: dia }).eq("id", c.promissoria_id).eq("status", "Aberta");
  } else if (ev.event === "PAYMENT_DELETED" || ev.event === "PAYMENT_REFUNDED") {
    await adm.from("cobrancas").update({ status: "Cancelada" }).eq("id", c.id);
  }
  return new Response("ok");
});
