// Notificações no celular (Web Push). As chaves são criadas sozinhas no primeiro uso e ficam só no banco.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import webpush from "npm:web-push@3.6.7";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ok = async (p: any) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const seg = async (nome: string) => (await ok(adm.from("segredos_internos").select("valor").eq("nome", nome).maybeSingle()))?.valor;

async function chaves() {
  let v = await seg("vapid");
  if (!v) { await adm.from("segredos_internos").insert({ nome: "vapid", valor: JSON.stringify(webpush.generateVAPIDKeys()) }); v = await seg("vapid"); }
  return JSON.parse(v);
}
// só endereços dos serviços de notificação dos navegadores
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
async function manda(user: string, titulo: string, texto: string, pagina = "painel", tag = "jm") {
  const k = await chaves(); let n = 0;
  for (const a of await ok(adm.from("push_aparelhos").select("*").eq("user_id", user))) {
    if (!HOSTS.some((h) => h.test(new URL(a.endpoint).hostname))) continue;
    try { await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify({ titulo, texto, pagina, tag }), { vapidDetails: { subject: "https://criararaujo.com.br", publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 43200, timeout: 10000 }); n++; }
    catch (e: any) { if ([404, 410].includes(e?.statusCode)) await adm.from("push_aparelhos").delete().eq("id", a.id); else console.error("push", e?.statusCode, e?.message); }
  }
  return n;
}
const lista = (l: string[], m = 6) => l.slice(0, m).map((x) => "• " + x).join("\n") + (l.length > m ? `\n• e mais ${l.length - m}` : "");
async function dia(user: string, p: any) {
  const r = await ok(adm.rpc("resumo_usuario", { p_user: user })); if (!r) return 0; let n = 0;
  if (p.agenda) n += await manda(user, r.visitas.length ? `Agenda de hoje: ${r.visitas.length} visita(s)` : "Agenda de hoje", r.visitas.length ? lista(r.visitas) : "Nenhuma visita marcada para hoje.", "visitas", "agenda");
  if (p.atraso && r.atrasos.length) n += await manda(user, `Aluguéis atrasados: ${r.atrasos.length}`, lista(r.atrasos), "inadimplentes", "atraso");
  if (p.afazeres) { const f = [r.esperando.length && `Responder: ${r.esperando.slice(0, 4).join(", ")}${r.esperando.length > 4 ? "…" : ""}`, r.contatos.length && `Ligar ou escrever para: ${r.contatos.slice(0, 4).join(", ")}${r.contatos.length > 4 ? "…" : ""}`, r.novos && `${r.novos} interessado(s) novo(s)`, r.vencem && `${r.vencem} aluguel(is) vencem hoje`, r.repasses && `${r.repasses} repasse(s) para fazer`, r.contas && `${r.contas} conta(s) de imóvel para pagar`].filter(Boolean) as string[]; if (f.length) n += await manda(user, "Afazeres de hoje", lista(f, 8), "painel", "afazeres"); }
  return n;
}
async function ciclo() {
  let n = 0;
  const [hoje, hh] = new Date().toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" }).split(" "), hora = Number(hh.slice(0, 2));
  const prefs = await ok(adm.from("notif_prefs").select("*")), us = await ok(adm.from("profiles").select("*").eq("ativo", true));
  for (const f of await ok(adm.from("notif_fila").select("*").is("enviado_em", null).order("id").limit(30))) {
    await ok(adm.from("notif_fila").update({ enviado_em: new Date().toISOString() }).eq("id", f.id)); // marca antes: melhor perder um aviso do que repetir
    if (Date.now() - +new Date(f.created_at) > 216e5) continue;
    for (const p of prefs) { const u = us.find((u: any) => u.id === p.user_id); if (!u || !p[f.tipo] || !(u.perfil === "admin" || u.permissoes.includes("clientes")) || (u.so_proprios && f.corretor_id !== u.id)) continue; n += await manda(u.id, f.titulo, f.texto, f.pagina, f.tipo + f.id); }
  }
  for (const p of prefs) if (p.enviado !== hoje && hora >= p.hora && hora < p.hora + 3 && us.some((u: any) => u.id === p.user_id)) { await ok(adm.from("notif_prefs").update({ enviado: hoje }).eq("user_id", p.user_id)); n += await dia(p.user_id, p); }
  return n;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const tk = req.headers.get("x-jm-token");
    if (tk) { if (tk !== await seg("whats")) return json({ erro: "não autorizado" }, 401); return json({ enviados: await ciclo() }); }
    const { data: u } = await adm.auth.getUser((req.headers.get("Authorization") || "").replace("Bearer ", "")); if (!u?.user) return json({ erro: "Sessão inválida" }, 401);
    const { data: eu } = await adm.from("profiles").select("ativo").eq("id", u.user.id).single(); if (!eu?.ativo) return json({ erro: "Sem permissão" }, 403);
    const b = await req.json();
    if (b.acao === "chave") return json({ chave: (await chaves()).publicKey });
    if (b.acao === "teste") { let n = await manda(u.user.id, "Notificações ligadas", "Os avisos da imobiliária vão chegar por aqui.", "notificacoes", "teste"); if (n) n += await dia(u.user.id, { agenda: true, atraso: true, afazeres: true }); return json({ enviados: n }); }
    return json({ erro: "Ação desconhecida" }, 400);
  } catch (e) { console.error(e); return json({ erro: String((e as Error).message || e) }, 500); }
});
