// Servidor do WhatsApp da JM Imóveis: mantém o aparelho conectado e conversa só com a função "whatsapp" do Supabase.
// Não guarda nada em disco: a sessão fica no banco (whats_sessao). Única chave: TOKEN (a mesma de segredos_internos 'whats').
import http from "node:http";
import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import P from "pino";
import QR from "qrcode";
import * as B from "baileys";

const { TOKEN = "", FUNCAO_URL = "", PORT = 10000 } = process.env;
const URL_PUBLICA = process.env.RENDER_EXTERNAL_URL || process.env.URL_PUBLICA || "";
const log = P({ level: process.env.LOG || "info", base: undefined }), mudo = P({ level: process.env.LOG_WA || "error", base: undefined });
if (TOKEN.length < 32 || !/^https?:\/\//.test(FUNCAO_URL)) { log.fatal("Faltam TOKEN ou FUNCAO_URL"); process.exit(1); }
const EU = randomUUID(), espera = ms => new Promise(r => setTimeout(r, ms));

async function funcao(corpo, ms = 60000) {
  const r = await fetch(FUNCAO_URL, { method: "POST", headers: { "Content-Type": "application/json", "x-jm-token": TOKEN }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(ms) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.erro || "função respondeu " + r.status); e.status = r.status; throw e; }
  return j;
}

// ---------- fila de eventos: em ordem, com novas tentativas ----------
const fila = []; let andando = false;
function manda(event, data, extra = {}) { fila.push({ event, data, ...extra }); anda(); }
async function anda() {
  if (andando) return; andando = true;
  while (fila.length) {
    for (let n = 0; ; n++) {
      try { await funcao(fila[0]); break; }
      catch (e) { log.warn({ evento: fila[0].event, erro: e.message, tentativa: n + 1 }, "evento não entregue"); if (n >= 7) break; await espera(Math.min(60000, 1000 * 2 ** n)); }
    }
    fila.shift();
  }
  andando = false;
}

// ---------- sessão no banco ----------
let mem = new Map(), sujo = new Map(), gravando = null, tGrava = null, dono = true;
const txt = v => JSON.stringify(v, B.BufferJSON.replacer), obj = s => JSON.parse(s, B.BufferJSON.reviver);
async function carrega() {
  mem = new Map();
  for (let de = ""; ;) { const { l } = await funcao({ acao: "sessao_ler", de }); for (const x of l) mem.set(x.chave, x.valor); if (l.length < 500) break; de = l.at(-1).chave; }
}
function poe(k, v) { if (v === null) { if (!mem.delete(k)) return; } else { if (mem.get(k) === v) return; mem.set(k, v); } sujo.set(k, v); tGrava ??= setTimeout(grava, 700); }
async function grava() {
  clearTimeout(tGrava); tGrava = null;
  if (gravando) { await gravando; if (!sujo.size) return; }
  gravando = (async () => {
    while (sujo.size && dono) {
      const l = [...sujo].slice(0, 400); 
      try {
        await funcao({ acao: "sessao_gravar", id: EU, itens: l.map(([chave, valor]) => ({ chave, valor })) });
        for (const [k, v] of l) if (sujo.get(k) === v) sujo.delete(k);
      } catch (e) {
        if (e.status === 409) { perdeu(); return; }
        log.warn({ erro: e.message }, "sessão não gravada; tento de novo"); tGrava ??= setTimeout(grava, 3000); return;
      }
    }
  })();
  try { await gravando; } finally { gravando = null; }
}
// outra cópia do servidor assumiu (troca de versão no Render): esta se cala
function perdeu() { if (!dono) return; dono = false; log.info("outra cópia assumiu"); sujo.clear(); try { sock?.end(undefined); } catch {} sock = null; }
function autenticacao() {
  const c = mem.get("creds"), creds = c ? obj(c) : B.initAuthCreds();
  return { creds, keys: {
    get: async (tipo, ids) => { const o = {}; for (const id of ids) { const s = mem.get(tipo + ":" + id); if (s !== undefined) { let v = obj(s); if (tipo === "app-state-sync-key") v = B.proto.Message.AppStateSyncKeyData.fromObject(v); o[id] = v; } } return o; },
    set: async d => { for (const t in d) if (t !== "message-secret") for (const id in d[t]) poe(t + ":" + id, d[t][id] == null ? null : txt(d[t][id])); },
    clear: async () => { for (const k of [...mem.keys()]) if (k !== "creds") poe(k, null); },
  } };
}

// ---------- conexão ----------
let sock = null, estado = "desconectado", qr = null, tentativas = 0, tQueda = null, tVolta = null, motivo = null; const enviadas = new Map(), jids = new Map();
const pessoa = j => /@(s\.whatsapp\.net|lid)$/.test(j || ""), num = j => String(j || "").split("@")[0].split(":")[0];
async function liga() {
  clearTimeout(tVolta); if (sock || !dono) return;
  try { await funcao({ acao: "sessao_gravar", id: EU, itens: [] }); } catch (e) { if (e.status === 409) return perdeu(); } // ainda sou a cópia ativa?
  const auth = autenticacao(); let version; try { ({ version } = await Promise.race([B.fetchLatestBaileysVersion(), espera(6000).then(() => ({}))])); } catch {}
  if (sock || !dono) return;
  estado = "conectando"; motivo = null;
  const s = sock = B.default({ ...(version ? { version } : {}), logger: mudo, auth: { creds: auth.creds, keys: B.makeCacheableSignalKeyStore(auth.keys, mudo) }, browser: B.Browsers.macOS("Desktop"), syncFullHistory: true, shouldSyncHistoryMessage: () => true,
    markOnlineOnConnect: false, emitOwnEvents: false, shouldIgnoreJid: j => !!j && !pessoa(j), getMessage: async k => enviadas.get(k.id) });
  s.ev.on("creds.update", c => { if (sock !== s) return; Object.assign(auth.creds, c); poe("creds", txt(auth.creds)); });
  s.ev.on("connection.update", async u => {
    if (sock !== s) return;
    if (u.qr) { qr = await QR.toDataURL(u.qr, { margin: 1, width: 320 }); estado = "qr"; }
    if (u.connection === "open") { clearTimeout(tQueda); tQueda = null; tentativas = 0; qr = null; estado = "open"; log.info("conectado"); await grava(); manda("connection.update", { state: "open" }); }
    if (u.connection === "close") {
      const c = u.lastDisconnect?.error?.output?.statusCode, eraQr = estado === "qr" || !auth.creds.me; sock = null; qr = null;
      log.warn({ codigo: c, erro: u.lastDisconnect?.error?.message }, "conexão fechada");
      if (c === B.DisconnectReason.loggedOut) { motivo = "O aparelho foi desconectado no celular. Gere outro QR code."; await limpa(); return caiu(); }
      if (c === B.DisconnectReason.forbidden || c === B.DisconnectReason.multideviceMismatch) { motivo = c === 403 ? "O WhatsApp recusou este número (possível bloqueio). Confira no celular." : "O número precisa estar com o WhatsApp atualizado."; return caiu(); }
      if (c !== B.DisconnectReason.restartRequired && eraQr) { motivo = "O QR code venceu. Gere outro."; estado = "desconectado"; return; }
      estado = "reconectando"; if (!tQueda) tQueda = setTimeout(() => { tQueda = null; if (estado !== "open") manda("connection.update", { state: "close" }); }, 180000);
      tVolta = setTimeout(() => liga().catch(falhou), c === B.DisconnectReason.restartRequired ? 300 : c === B.DisconnectReason.connectionReplaced ? 60000 : Math.min(60000, 2000 * 2 ** tentativas++));
    }
  });
  s.ev.on("messaging-history.set", async d => {
    try {
      const mapa = new Map(), nomes = new Map();
      for (const c of [...(d.contacts || []), ...(d.chats || [])]) { const pn = c.phoneNumber || c.pnJid; if (pn && String(c.id).endsWith("@lid")) mapa.set(c.id, pn); const n = c.name || c.displayName || c.notify; if (n) nomes.set(c.id, n); }
      const tel = async j => { if (!String(j).endsWith("@lid")) return j; if (!mapa.has(j)) mapa.set(j, B.jidNormalizedUser((await s.signalRepository.lidMapping.getPNForLID(j).catch(() => null)) || "") || j); return mapa.get(j); };
      const chats = []; for (const j of new Set([...(d.chats || []), ...(d.contacts || [])].map(c => c.id))) if (pessoa(j)) { const t = await tel(j); if (t.endsWith("@s.whatsapp.net")) chats.push({ remoteJid: t, remoteLid: j.endsWith("@lid") ? j : "", name: nomes.get(j) || null }); }
      for (let i = 0; i < chats.length; i += 500) manda("chats.set", chats.slice(i, i + 500));
      const l = []; for (const m of d.messages || []) { const j = m.key?.remoteJid; if (!pessoa(j)) continue; const e = enxuta(m); if (e) { e.key.remoteJid = await tel(j); e.pushName ||= nomes.get(j) || null; l.push(e); } }
      const pct = d.progress ?? undefined; log.info({ conversas: chats.length, mensagens: l.length, progresso: pct }, "histórico recebido");
      for (let i = 0; i < Math.max(l.length, pct ? 1 : 0); i += 500) manda("messages.set", l.slice(i, i + 500), i + 500 >= l.length ? { progress: pct } : {});
    } catch (e) { log.error({ erro: e.message }, "histórico"); }
  });
  s.ev.on("messages.upsert", async ({ messages }) => {
    for (const m of messages) try {
      if (!pessoa(m.key?.remoteJid)) continue; const e = enxuta(m); if (!e) continue;
      if (m.key.remoteJid.endsWith("@lid") && !m.key.remoteJidAlt) { const pn = await s.signalRepository.lidMapping.getPNForLID(m.key.remoteJid).catch(() => null); if (pn) e.key.remoteJidAlt = B.jidNormalizedUser(pn); }
      const a = B.normalizeMessageContent(m.message)?.audioMessage;
      if (a && !m.key.fromMe && Number(a.seconds || 0) <= 180 && Number(a.fileLength || 0) < 3e6 && Date.now() / 1000 - e.messageTimestamp < 900) try { const b = await B.downloadMediaMessage(m, "buffer", {}, { logger: mudo, reuploadRequest: s.updateMediaMessage }); e.audio = { tipo: String(a.mimetype || "audio/ogg").split(";")[0], dados: b.toString("base64") }; } catch (x) { log.warn({ erro: x.message }, "áudio não baixado"); }
      manda("messages.upsert", e);
    } catch (x) { log.error({ erro: x.message }, "mensagem"); }
  });
}
// só o que o sistema usa: texto ou o tipo do anexo
function enxuta(m) {
  const c = B.normalizeMessageContent(m.message); if (!c || !m.key?.id) return null;
  const t = c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || c.documentMessage?.caption || c.buttonsResponseMessage?.selectedDisplayText || c.listResponseMessage?.title || c.templateButtonReplyMessage?.selectedDisplayText || (c.audioMessage ? "[áudio]" : c.imageMessage ? "[imagem]" : c.videoMessage || c.ptvMessage ? "[vídeo]" : c.documentMessage ? "[documento]" : c.locationMessage || c.liveLocationMessage ? "[localização]" : c.contactMessage || c.contactsArrayMessage ? "[contato]" : c.stickerMessage ? "[figurinha]" : "");
  const s = Number(B.toNumber(m.messageTimestamp)); if (!t || !s) return null;
  return { key: { remoteJid: m.key.remoteJid, remoteJidAlt: m.key.remoteJidAlt, fromMe: !!m.key.fromMe, id: m.key.id }, pushName: m.key.fromMe ? null : m.pushName || null, messageTimestamp: s, message: { conversation: String(t).slice(0, 4000) } };
}
const falhou = e => { log.error({ erro: e.message }, "falha ao conectar"); sock = null; estado = "desconectado"; };
function caiu() { estado = "desconectado"; clearTimeout(tQueda); tQueda = null; manda("connection.update", { state: "close" }); }
async function limpa() { for (const k of [...mem.keys()]) poe(k, null); await grava(); }

async function envia(number, text) {
  if (estado !== "open") throw erro(503, "O WhatsApp não está conectado");
  let jid = jids.get(number);
  if (!jid) { const r = (await sock.onWhatsApp(number))?.[0]; if (!r) throw erro(503, "O WhatsApp não respondeu"); if (!r.exists) throw erro(422, "Este número não tem WhatsApp"); jid = B.jidNormalizedUser(r.jid); if (jids.size > 5000) jids.clear(); jids.set(number, jid); }
  try { await sock.sendPresenceUpdate("composing", jid); await espera(Math.min(4000, 800 + text.length * 15)); await sock.sendPresenceUpdate("paused", jid); } catch {}
  const m = await sock.sendMessage(jid, { text }); if (!m?.key?.id) throw erro(502, "O WhatsApp não confirmou o envio");
  enviadas.set(m.key.id, m.message); if (enviadas.size > 500) enviadas.delete(enviadas.keys().next().value);
  return { id: m.key.id, tel: jid.endsWith("@s.whatsapp.net") ? num(jid) : number };
}
const erro = (s, m) => Object.assign(new Error(m), { http: s });

// ---------- HTTP ----------
const h = x => createHash("sha256").update(String(x || "")).digest(), confere = t => timingSafeEqual(h(t), h(TOKEN));
const srv = http.createServer(async (q, r) => {
  const sai = (s, b) => { r.writeHead(s, { "Content-Type": "application/json" }); r.end(JSON.stringify(b)); };
  try {
    if (q.url === "/saude" || q.url === "/") return sai(200, { ok: true });
    if (!confere(q.headers["x-jm-token"])) return sai(401, { erro: "não autorizado" });
    let t = ""; for await (const p of q) { t += p; if (t.length > 1e5) return sai(413, { erro: "grande demais" }); }
    const b = t ? JSON.parse(t) : {}, rota = q.method + " " + q.url;
    if (rota === "GET /estado") return sai(200, { estado, qr, motivo, fila: fila.length });
    if (rota === "POST /conectar") { if (!sock) { tentativas = 0; await liga(); } for (let i = 0; i < 40 && !qr && estado === "conectando"; i++) await espera(500); return sai(200, { estado, qr, motivo }); }
    if (rota === "POST /sair") { const s = sock; if (s && estado === "open") await Promise.race([s.logout().catch(() => {}), espera(8000)]); if (sock === s) sock = null; try { s?.end(undefined); } catch {} clearTimeout(tVolta); clearTimeout(tQueda); tQueda = null; qr = null; await limpa(); estado = "desconectado"; return sai(200, { ok: true }); }
    if (rota === "POST /enviar") { const n = String(b.number || "").replace(/\D/g, ""), x = String(b.text || "").trim(); if (!/^\d{10,15}$/.test(n) || !x || x.length > 4000) throw erro(400, "Mensagem ou número inválido"); return sai(200, await envia(n, x)); }
    sai(404, { erro: "não existe" });
  } catch (e) { log.warn({ rota: q.url, erro: e.message }, "pedido recusado"); sai(e.http || 500, { erro: e.message }); }
});
srv.listen(PORT, "0.0.0.0", async () => {
  log.info({ porta: PORT }, "no ar");
  for (let n = 0; ; n++) try {
    await funcao({ acao: "servidor", id: EU, url: URL_PUBLICA }); await carrega(); const c = mem.get("creds"); log.info({ itens: mem.size }, "sessão carregada");
    if (c && obj(c).me) await liga(); return;
  } catch (e) { sock = null; log.error({ erro: e.message }, "não consegui iniciar; tento de novo"); await espera(Math.min(60000, 3000 * 2 ** n)); }
});
async function fim() { log.info("encerrando"); const s = sock; sock = null; try { s?.end(undefined); } catch {} srv.close(); await Promise.race([grava().then(async () => { while (fila.length && andando) await espera(200); }), espera(20000)]); process.exit(0); }
process.on("SIGTERM", fim); process.on("SIGINT", fim);
process.on("unhandledRejection", e => log.error({ erro: String(e?.message || e) }, "erro solto"));
