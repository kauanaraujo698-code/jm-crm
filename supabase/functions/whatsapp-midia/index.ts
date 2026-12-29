// Fotos, áudios, vídeos e documentos das conversas. Os arquivos vão do servidor do WhatsApp direto para o armazenamento, por endereço de uso único.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) || "";
const adm = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const ok = async (p: any) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const interno = async (nome: string) => (await ok(adm.from("segredos_internos").select("valor").eq("nome", nome).maybeSingle()))?.valor;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "video/mp4": "mp4", "application/pdf": "pdf" };
async function destino(mime: string) {
  const arq = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${EXT[mime] || "bin"}`;
  return { arq, url: (await ok(adm.storage.from("whatsapp").createSignedUploadUrl(arq))).signedUrl };
}
const muda = (id: string, p: unknown) => ok(adm.rpc("whats_midia_muda", { p_id: id, p }));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const tk = req.headers.get("x-jm-token");
  try {
    const b = await req.json();
    if (tk) { // servidor do WhatsApp
      if (tk !== await interno("whats")) return json({ erro: "não autorizado" }, 401);
      if (b.event === "midias") await ok(adm.rpc("whats_midia_poe", { p: b.data || [] }));
      else if (b.acao === "destino") return json(await destino(String(b.mime || "")));
      else if (b.acao === "pronto") await muda(String(b.id), { arq: String(b.arq) });
      return json({ ok: true });
    }
    // usuário abrindo um arquivo: a leitura com a sessão dele garante que ele pode ver a mensagem
    const eu = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const m = await ok(eu.from("mensagens").select("gateway_id,midia").eq("id", Number(b.id) || 0).maybeSingle());
    if (!m?.midia) return json({ erro: "Arquivo não encontrado" }, 404);
    if (m.midia.arq) return json({ midia: m.midia });
    const w = await ok(adm.from("whats_midia").select("ref").eq("gateway_id", m.gateway_id).single()), d = await destino(m.midia.mime), url = await interno("servidor");
    if (!url) return json({ erro: "O WhatsApp ainda não foi conectado" }, 400);
    let r: Response, t: any;
    try { r = await fetch(url + "/midia", { method: "POST", headers: { "x-jm-token": await interno("whats"), "Content-Type": "application/json" }, body: JSON.stringify({ ref: w.ref, url: d.url, mime: m.midia.mime }), signal: AbortSignal.timeout(100000) }); t = await r.json().catch(() => null); }
    catch { return json({ erro: "O servidor do WhatsApp não respondeu. Tente em 1 minuto" }, 400); }
    if (r.status === 410 || r.status === 413) { const p = { falhou: r.status === 410 ? "sumiu" : "grande" }; await muda(m.gateway_id, p); return json({ midia: { ...m.midia, ...p } }); }
    if (!r.ok || !t?.ok) return json({ erro: t?.erro || "O servidor do WhatsApp está ligando. Tente em 1 minuto" }, 400);
    await muda(m.gateway_id, { arq: d.arq });
    return json({ midia: { ...m.midia, arq: d.arq } });
  } catch (e) { console.error(e); return json({ erro: tk ? String((e as Error).message) : "Não foi possível abrir o arquivo" }, tk ? 500 : 400); }
});
