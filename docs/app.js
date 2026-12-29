// Sistema JM Imóveis — Criar Araújo
"use strict";
const SB_URL = "https://ekidiclzuibjdmqgxxcx.supabase.co";
const SB_KEY = "sb_publishable_DoVQYgBgNgpY30BVNyXvXg_kqzbuio5";
const sb = window.MOCK_SB || supabase.createClient(SB_URL, SB_KEY);

// ---------- utilidades ----------
const $ = s => document.querySelector(s);
const esc = x => String(x ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const hoje = () => iso(new Date());
const pd = s => new Date(s + "T12:00:00");
const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
const addM = (s, n) => { const d = pd(s), k = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(k, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
const dif = (a, b = hoje()) => Math.round((pd(b) - pd(a)) / 864e5);
const dt = s => s ? pd(s).toLocaleDateString("pt-BR") : "";
const R = v => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const N = v => Number(v || 0);
const pc = v => String(Math.round(N(v) * 100) / 100).replace(".", ",") + "%";
const mesNome = c => pd(c).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }).replace(" de ", " de ");
const mes1 = (s = hoje()) => s.slice(0, 8) + "01";
const nrm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const soDig = s => String(s || "").replace(/\D/g, "");
const docN = s => String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
function docOk(d) { // CPF, CNPJ e o novo CNPJ com letras
  const x = docN(d), cpf = /^\d{11}$/.test(x); if (!cpf && !/^[0-9A-Z]{12}\d{2}$/.test(x) || /^(.)\1+$/.test(x)) return false;
  for (const n of cpf ? [9, 10] : [12, 13]) { let t = 0; for (let i = 0; i < n; i++) t += (x.charCodeAt(i) - 48) * (cpf ? n + 1 - i : (n - 1 - i) % 8 + 2); const m = t % 11; if ((m < 2 ? 0 : 11 - m) !== +x[n]) return false; }
  return true;
}
const docF = d => { const x = docN(d); return x.length === 11 ? x.replace(/(...)(...)(...)(..)/, "$1.$2.$3-$4") : x.replace(/(..)(...)(...)(....)(..)/, "$1.$2.$3/$4-$5"); };
let tt; const toast = t => { $("#to").textContent = t; clearTimeout(tt); tt = setTimeout(() => $("#to").textContent = "", 3500); };
const tag = (t, c = "") => `<span class="tag ${c}">${esc(t)}</span>`;
const bt = (a, t, i = "", c = "") => `<button type="button" class="bt ${c}" data-a="${a}" data-i="${esc(i)}">${t}</button>`;
const opt = (a, s, vazio) => (vazio !== undefined ? `<option value="">${esc(vazio)}</option>` : "") + a.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(s ?? "") ? " selected" : ""}>${esc(t)}</option>`; }).join("");
const tbl = (h, rows, foot, max = Infinity) => `<div class="scroll"><table><thead><tr>${h.map(x => `<th class="${x.endsWith("$") ? "n" : ""}">${x.replace(/\$$/, "")}</th>`).join("")}</tr></thead><tbody>${rows.slice(0, max).map(r => `<tr>${r.map((c, k) => `<td class="${h[k].endsWith("$") ? "n" : ""}">${c ?? ""}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${h.length}" class="vazio">Nada por aqui ainda.</td></tr>`}${rows.length > max ? `<tr><td colspan="${h.length}" class="vazio">Mostrando ${max} de ${rows.length}. Use a busca para achar os demais.</td></tr>` : ""}</tbody>${foot ? `<tfoot><tr>${foot.map((c, k) => `<td class="${h[k].endsWith("$") ? "n" : ""}">${c ?? ""}</td>`).join("")}</tr></tfoot>` : ""}</table></div>`;
const ERROS = [[/clientes_doc_uq/, "Já existe um cliente com esse CPF ou CNPJ"], [/clientes_doc_valido/, "CPF ou CNPJ inválido"], [/contratos_locacao_ativa_uq/, "Este imóvel já tem um contrato de locação ativo"], [/cobrancas_\w+_ativa_uq/, "Já existe uma cobrança ativa. Veja em Boletos e Pix"], [/row-level security|permission denied/i, "Você não tem permissão para isso"], [/JSON object requested|PGRST116/, "Registro não encontrado ou sem permissão"], [/despesas_check|descontar/, "Só conta do proprietário pode ser descontada"], [/foreign key/, "Há outros registros ligados a este"], [/violates check|invalid input/, "Confira os valores preenchidos"], [/JWT|token is expired/i, "Sua sessão expirou. Entre de novo"], [/Failed to (fetch|send)|NetworkError|Load failed/i, "Sem conexão. Verifique a internet e tente de novo"]];
const err = e => { console.warn(e); const m = e?.message || String(e); toast(ERROS.find(x => x[0].test(m))?.[1] || m); };

// ---------- dados ----------
const T = ["config", "profiles", "clientes", "imoveis", "contratos", "reajustes", "alugueis", "promissorias", "cobrancas", "analises_renda", "documentos", "vistorias", "despesas", "leads", "visitas", "exigencias", "whats_config", "campanhas", "avisos"];
const D = Object.fromEntries([...T, "conversas"].map(t => [t, []]));
let EU = null, CFG = {};
async function carregar(t) {
  let out = [], de = 0;
  for (;;) {
    const { data, error } = await sb.from(t).select("*").order("id").range(de, de + 999);
    if (error) { if (/permission|policy|42501/i.test(error.message)) return D[t] = []; throw error; }
    out = out.concat(data); if (data.length < 1000) break; de += 1000;
  }
  D[t] = out; if (t === "config") CFG = out[0] || {};
  return out;
}
const pode = a => EU && (EU.perfil === "admin" || EU.permissoes.includes(a));
async function recarregar(...ts) { await Promise.all((ts.length ? ts : T).filter(t => t === "config" || t === "profiles" || AREA[t] === null || pode(AREA[t])).map(carregar)); }
const AREA = { clientes: "clientes", analises_renda: "clientes", imoveis: "imoveis", contratos: "contratos", reajustes: "contratos", alugueis: "financeiro", promissorias: "financeiro", cobrancas: "financeiro", documentos: null, vistorias: "contratos", despesas: "financeiro", leads: "clientes", visitas: "clientes", exigencias: "clientes", whats_config: null, campanhas: "config", avisos: "financeiro" };
const q = async p => { const { data, error } = await p; if (error) throw error; return data; };
const ins = (t, o) => q(sb.from(t).insert(o).select().single());
const upd = (t, id, o) => q(sb.from(t).update(o).eq("id", id).select().single());
const del = (t, id) => q(sb.from(t).delete().eq("id", id));
const cli = id => D.clientes.find(x => x.id === id), imv = id => D.imoveis.find(x => x.id === id), ctr = id => D.contratos.find(x => x.id === id), usr = id => D.profiles.find(x => x.id === id);
const veTudo = () => EU.perfil === "admin" || !EU.so_proprios;
const ATIVA = ["Pendente", "Registrando", "Registrada", "Erro"];
const cobAtiva = (campo, id) => D.cobrancas.find(c => c[campo] === id && ATIVA.includes(c.status));
// cancela no banco antes de mexer no aluguel ou na promissória; se falhar, nada muda
async function soltar(campo, id) { await carregar("cobrancas"); const c = cobAtiva(campo, id); if (c) { await fn("cobranca", { id: c.id, acao: "cancelar" }); await carregar("cobrancas"); } }
const avisoCob = (campo, id) => cobAtiva(campo, id) ? `<p class="w bad">Há um boleto ou Pix ativo. Ao salvar uma baixa, novo valor ou novo vencimento, ele será cancelado no banco.</p>` : "";
const agendado = id => D.reajustes.find(r => r.contrato_id === id && r.aplicado === false);
const nomeCli = id => cli(id)?.nome || "";
const endImv = i => i ? [[[i.endereco, i.numero].filter(Boolean).join(", "), i.complemento].filter(Boolean).join(" - "), i.bairro].filter(Boolean).join(", ") : "";
const faltaImv = i => [!i.endereco && "endereço", !i.proprietario_id && "proprietário", !N(i.valor) && "valor"].filter(Boolean);
const imvCurto = i => i ? `${i.codigo} · ${endImv(i)}` : "";

// ---------- regras financeiras ----------
const encargos = a => { if (a.status !== "Aberto") return { dias: 0, multa: 0, juros: 0, total: N(a.valor) }; const d = dif(a.vencimento); if (d <= 0) return { dias: 0, multa: 0, juros: 0, total: N(a.valor) }; const multa = N(a.valor) * N(CFG.multa_pct) / 100, juros = N(a.valor) * N(CFG.juros_mes_pct) / 100 / 30 * d; return { dias: d, multa, juros, total: Math.round((N(a.valor) + multa + juros) * 100) / 100 }; };
const cent = v => Math.round(v * 100) / 100;
// parte da imobiliária: comissão (fixa ou %) mais a parte dela na multa e nos juros recebidos
const taxaAdm = a => {
  const k = ctr(a.contrato_id), v = N(a.valor), pago = a.status === "Pago" ? N(a.valor_pago ?? v) : v;
  if (a.repassado_em && a.valor_repasse != null) return cent(pago - N(a.valor_repasse) - descontos(a));
  const base = Math.min(v, pago), extra = pago - base, fixa = k?.taxa_adm_valor != null, p = N(k?.taxa_adm_pct ?? CFG.com_aluguel_imob) / 100;
  const com = fixa ? Math.min(N(k.taxa_adm_valor), base) : base * p, d = CFG.encargos_destino || "dividir";
  return cent(com + (d === "imobiliaria" ? extra : d === "proprietario" ? 0 : extra * (fixa ? (v ? com / v : 0) : p)));
};
const repasse = a => cent(N(a.valor_pago ?? a.valor) - taxaAdm(a));
// contas do proprietário que saem deste repasse: entram na ordem do vencimento enquanto couberem
function contasDe(a) {
  if (a.repassado_em) return D.despesas.filter(d => d.aluguel_id === a.id);
  if (a.status !== "Pago") return [];
  const im = ctr(a.contrato_id)?.imovel_id, fila = D.alugueis.filter(x => x.status === "Pago" && !x.repassado_em && ctr(x.contrato_id)?.imovel_id === im).sort((x, y) => x.vencimento > y.vencimento ? 1 : -1);
  if (!im || fila[0]?.id !== a.id) return [];
  let resta = repasse(a); return D.despesas.filter(d => d.imovel_id === im && d.descontar_repasse && !d.aluguel_id && d.status !== "Cancelada" && d.vencimento <= addD(hoje(), 31)).sort((x, y) => x.vencimento > y.vencimento ? 1 : -1).filter(d => N(d.valor) <= resta && (resta = cent(resta - N(d.valor)), true));
}
const descontos = a => cent(contasDe(a).reduce((t, d) => t + N(d.valor), 0));
const liquido = a => a.repassado_em && a.valor_repasse != null ? N(a.valor_repasse) : cent(repasse(a) - descontos(a));
const fimCtr = k => addM(k.inicio, k.prazo_meses);
const proxReaj = k => { const base = k.ultimo_reajuste || k.inicio; let p = addM(k.inicio, 12); while (p <= base) p = addM(p, 12); return p; };
const inadimplentes = () => D.alugueis.filter(a => a.status === "Aberto" && a.vencimento < hoje());
const promAtrasadas = () => D.promissorias.filter(p => p.status === "Aberta" && p.vencimento && p.vencimento < hoje());
const rendaCli = c => c ? N(c.renda_mensal) + N(c.outras_rendas) + (CFG.renda_conjunta ? N(c.conjuge_renda) : 0) : 0;

function analisar(c, i, f, entrada) {
  const r = { itens: [], resultado: "Aprovado" };
  const piora = s => { const o = ["Aprovado", "Atenção", "Reprovado"]; if (o.indexOf(s) > o.indexOf(r.resultado)) r.resultado = s; };
  const nivel = (tem, prec) => { const x = prec ? tem / prec : 1; return x >= 1 ? "Aprovado" : x >= 1 - N(CFG.tolerancia_pct) / 100 ? "Atenção" : "Reprovado"; };
  const renda = rendaCli(c);
  if (!renda) { r.itens.push(["Renda", "Sem renda informada no cadastro", "Reprovado"]); r.resultado = "Reprovado"; }
  if (i.finalidade === "Locação") {
    const custo = N(i.valor) + (CFG.renda_inclui_encargos ? N(i.condominio) + N(i.iptu_anual) / 12 : 0), prec = custo * N(CFG.renda_mult);
    const s = nivel(renda, prec); piora(s);
    r.itens.push(["Renda do inquilino", `${R(renda)} de renda para ${R(prec)} exigidos (${String(CFG.renda_mult).replace(".", ",")}x ${CFG.renda_inclui_encargos ? "aluguel, condomínio e IPTU" : "o aluguel"} de ${R(custo)})`, s]);
    if (f) { const rf = rendaCli(f), pf = N(i.valor) * N(CFG.renda_fiador_mult), sf = nivel(rf, pf); piora(sf); r.itens.push(["Renda do fiador", `${R(rf)} de renda para ${R(pf)} exigidos (${String(CFG.renda_fiador_mult).replace(".", ",")}x o aluguel)`, sf]); }
    r.resumo = { renda, custo, exigido: prec };
  } else {
    const v = N(i.valor), e = entrada ?? v * N(CFG.fin_entrada_min_pct) / 100, f0 = Math.max(0, v - e), n = N(CFG.fin_prazo_anos) * 12, j = Math.pow(1 + N(CFG.fin_juros_ano) / 100, 1 / 12) - 1;
    const parcela = f0 ? f0 / n + f0 * j : 0, prec = parcela / (N(CFG.fin_comprometimento_pct) / 100);
    const se = e >= v * N(CFG.fin_entrada_min_pct) / 100 ? "Aprovado" : "Reprovado"; piora(se);
    r.itens.push(["Entrada", `${R(e)} (${pc(v ? e / v * 100 : 0)} do valor; mínimo ${pc(CFG.fin_entrada_min_pct)})`, se]);
    const s = nivel(renda, prec); piora(s);
    r.itens.push(["Parcela estimada", `1ª parcela de ${R(parcela)} em ${CFG.fin_prazo_anos} anos a ${pc(CFG.fin_juros_ano)} ao ano. Renda necessária: ${R(prec)} (parcela até ${pc(CFG.fin_comprometimento_pct)} da renda). Renda do cliente: ${R(renda)}`, s]);
    r.resumo = { renda, parcela, exigido: prec, entrada: e };
  }
  return r;
}
const corRes = s => s === "Aprovado" ? "ok" : s === "Atenção" ? "warn" : "bad";

// ---------- navegação ----------
const MENU = [
  ["Painel", "painel", [["painel", "Visão do dia", null], ["analise", "Análise", "clientes"], ["relatorios", "Relatórios", "relatorios"]]],
  ["Atendimento", "atend", [["interessados", "Interessados", "clientes"], ["whatsapp", "WhatsApp", "clientes"], ["oportunidades", "Oportunidades", "clientes"], ["visitas", "Agenda de visitas", "clientes"], ["simulador", "Simulador", "imoveis"], ["automacoes", "Automações", "clientes"], ["disparo", "Disparo", "config"]]],
  ["Cadastros", "clientes", [["clientes", "Clientes", "clientes"], ["imoveis", "Imóveis", "imoveis"], ["contratos", "Contratos", "contratos"], ["documentacao", "Documentação", "clientes"], ["renda", "Compatibilidade de renda", "clientes"]]],
  ["Financeiro", "financeiro", [["alugueis", "Aluguéis do mês", "financeiro"], ["inadimplentes", "Inadimplentes", "financeiro"], ["contas", "Contas dos imóveis", "financeiro"], ["extratos", "Extratos", "financeiro"], ["reajustes", "Reajustes", "contratos"], ["promissorias", "Notas promissórias", "financeiro"], ["cobrancas", "Boletos e Pix", "financeiro"]]],
  ["Configurações", "config", [["notificacoes", "Notificações no celular", null], ["config", "Dados e regras", "config"], ["site", "Site", "imoveis"], ["conexao", "Conexão do WhatsApp", "config"], ["modelos", "Modelos de contrato", "config"], ["importar", "Importar planilhas", "config"], ["usuarios", "Usuários", "usuarios"]]],
];
const ICO = { atend: "M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5zM8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01", busca: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.5 4.5", painel: "M4 11 12 4l8 7v9H4zM10 20v-6h4v6", clientes: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.5 2.6 3.5 5.5", financeiro: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9c-.5-1-1.5-1.5-3-1.5s-3 .7-3 2.2c0 3 6 1.5 6 4.5 0 1.5-1.5 2.3-3 2.3s-2.5-.5-3-1.5M12 6v12", config: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", seta: "M6 9l6 6 6-6" };
const ico = k => `<svg class="ico${k === "seta" ? " cv" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICO[k]}"/></svg>`;
let aberto = null;
const st0 = () => ({ busca: "", papel: "", comp: mes1(), relDe: mes1(), relAte: addD(addM(mes1(), 1), -1), rel: "" });
let pg = "painel", st = st0();
const pagOk = p => p === "folha" || MENU.some(g => g[2].some(x => x[0] === p && (!x[2] || pode(x[2]))));

// menu recolhido: no computador fica guardado; no celular começa recolhido a cada tela
const cel = () => matchMedia("(max-width:900px)").matches;
let menuMin = false, menuCel = true; try { menuMin = localStorage.getItem("jm-menu") === "1"; } catch {}
const recolhido = () => cel() ? menuCel : menuMin;
function poeMenu(v) { if (cel()) menuCel = v; else { menuMin = v; try { localStorage.setItem("jm-menu", v ? "1" : "0"); } catch {} } const a = $("#app"), b = a?.querySelector(".mn"); if (!a) return; a.classList.toggle("min", v); b.setAttribute("aria-expanded", !v); b.title = v ? "Abrir menu" : "Recolher menu"; b.setAttribute("aria-label", b.title); }
const nav = () => { const ni = inadimplentes().length; return MENU.map(g => { const it = g[2].filter(x => !x[2] || pode(x[2])); if (!it.length) return ""; const on = it.some(x => x[0] === pg), op = aberto === null ? on : aberto === g[0], bd = g[0] === "Financeiro" && ni && !op ? `<b>${ni}</b>` : ""; return `<button type="button" class="gp ${on ? "on" : ""}" data-a="grupo" data-i="${g[0]}" aria-expanded="${op}" title="${g[0]}">${ico(g[1])}<span>${g[0]}</span>${bd}${ico("seta")}</button>${op ? `<div class="sub">${it.map(x => `<a href="#${x[0]}" class="${x[0] === pg ? "on" : ""}"${x[0] === pg ? ' aria-current="page"' : ""}>${x[1]}${x[0] === "inadimplentes" && ni ? `<b>${ni}</b>` : ""}</a>`).join("")}</div>` : ""}`; }).join(""); };
function moldura() {
  $("#raiz").innerHTML = `<div id="app"><aside><button type="button" class="mn" data-a="menuMin"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><img src="logo-claro.png" alt="JM Imóveis"><button type="button" class="gp" data-a="buscaG" title="Buscar em tudo">${ico("busca")}<span>Buscar em tudo</span></button><nav>${nav()}</nav>
  <div class="eu"><b>${esc(EU.nome)}</b><br>${esc({ admin: "Administrador", corretor: "Corretor", financeiro: "Financeiro" }[EU.perfil])}<br><button data-a="senha">Trocar senha</button><button data-a="sair">Sair</button></div></aside><main id="v"></main></div>`; poeMenu(recolhido());
}
const moldura2 = () => { $("#app nav").innerHTML = nav(); };
function draw() {
  const h = location.hash.slice(1) || "painel"; pg = pagOk(h) ? h : "painel";
  moldura();
  try { $("#v").innerHTML = V[pg](); } catch (e) { err(e); }
  if (pg === "relatorios" && relOk()) $("#v").querySelector(".rel")?.scrollIntoView();
}
const topo = (t, b = "") => `<div class="top"><h1>${t}</h1><div class="row">${b}</div></div>`;

// ---------- telas ----------
const V = {};
V.painel = () => {
  const ini = inadimplentes(), m = mes1(), fm = addD(addM(m, 1), -1);
  const doMes = D.alugueis.filter(a => a.competencia === m), aberto = doMes.filter(a => a.status === "Aberto");
  const reaj = D.contratos.filter(k => k.tipo === "Locação" && k.status === "Ativo" && !agendado(k.id) && proxReaj(k) <= addD(hoje(), 60));
  const venc = [...D.alugueis.filter(a => a.status === "Aberto" && a.vencimento >= hoje() && a.vencimento <= addD(hoje(), 7)).map(a => [a.vencimento, "Aluguel", nomeCli(ctr(a.contrato_id)?.locatario_id), N(a.valor)]),
    ...D.promissorias.filter(p => p.status === "Aberta" && p.vencimento && p.vencimento >= hoje() && p.vencimento <= addD(hoje(), 7)).map(p => [p.vencimento, "Promissória", p.devedor, N(p.valor)])].sort((a, b) => a[0] > b[0] ? 1 : -1);
  const fin = pode("financeiro");
  return topo(`Olá, ${esc(EU.nome.split(" ")[0])}`, "") + (fin ? `<div class="kp">
    <div><strong>${R(aberto.reduce((s, a) => s + N(a.valor), 0))}</strong>A receber em ${esc(pd(m).toLocaleDateString("pt-BR", { month: "long" }))}</div>
    <div class="${ini.length ? "bad" : ""}"><strong>${R(ini.reduce((s, a) => s + encargos(a).total, 0))}</strong>Em atraso (${ini.length})</div>
    <div><strong>${R(D.promissorias.filter(p => p.status === "Aberta" && p.vencimento >= m && p.vencimento <= fm).reduce((s, p) => s + N(p.valor), 0))}</strong>Promissórias do mês</div>
    <div><strong>${reaj.length}</strong>Reajustes em até 60 dias</div></div>` : `<div class="kp"><div><strong>${D.clientes.length}</strong>Clientes</div><div><strong>${D.imoveis.filter(i => i.status === "Disponível").length}</strong>Imóveis disponíveis</div><div><strong>${D.contratos.filter(k => k.status === "Ativo").length}</strong>Contratos ativos</div><div><strong>${reaj.length}</strong>Reajustes em até 60 dias</div></div>`) +
  `<div class="two">${fin ? `<section class="pn"><h2>Vence nos próximos 7 dias ${bt("go", "Relatório", "rel-vencimentos", "s")}</h2>${tbl(["Data", "Tipo", "Pessoa", "Valor$"], venc.map(v => [dt(v[0]), v[1], esc(v[2]), R(v[3])]))}</section>
  <section class="pn"><h2>Inadimplentes ${bt("go", "Ver todos", "inadimplentes", "s")}</h2>${tbl(["Inquilino", "Dias", "Total$"], ini.sort((a, b) => a.vencimento > b.vencimento ? 1 : -1).slice(0, 8).map(a => [esc(nomeCli(ctr(a.contrato_id)?.locatario_id)), dif(a.vencimento), R(encargos(a).total)]))}</section>` : ""}
  <section class="pn"><h2>Reajustes próximos ${bt("go", "Ver", "reajustes", "s")}</h2>${tbl(["Inquilino", "Data", "Índice", "Aluguel$"], reaj.sort((a, b) => proxReaj(a) > proxReaj(b) ? 1 : -1).slice(0, 8).map(k => [esc(nomeCli(k.locatario_id)), dt(proxReaj(k)) + (proxReaj(k) < hoje() ? " " + tag("Atrasado", "bad") : ""), esc(k.indice), R(k.valor)]))}</section>
  <section class="pn"><h2>Contratos terminando em 60 dias</h2>${tbl(["Cliente", "Imóvel", "Fim"], D.contratos.filter(k => k.status === "Ativo" && k.tipo !== "Venda" && fimCtr(k) <= addD(hoje(), 60)).map(k => [esc(nomeCli(k.locatario_id || k.proprietario_id)), esc(imv(k.imovel_id)?.codigo), dt(fimCtr(k))]))}</section></div>`;
};

// clientes
const PAPEIS = ["Proprietário", "Inquilino", "Comprador", "Fiador", "Interessado"];
V.clientes = () => {
  const b = nrm(st.busca), L = D.clientes.filter(c => (!b || nrm([c.nome, c.cpf_cnpj, c.telefone, c.whatsapp, c.email].join(" ")).includes(b) || /\d/.test(b) && docN(c.cpf_cnpj).includes(docN(b))) && (!st.papel || c.papeis.includes(st.papel))).sort((a, b) => a.nome.localeCompare(b.nome));
  return topo("Clientes", bt("cliNovo", "Novo cliente", "", "p")) + `<div class="fil"><input class="w" id="busca" type="search" placeholder="Buscar por nome, CPF, telefone ou e-mail" value="${esc(st.busca)}"><select id="papel">${opt(PAPEIS, st.papel, "Todos os tipos")}</select></div>
  <section class="pn">${tbl(["Nome", "CPF/CNPJ", "Contato", "Tipo", "Renda$", ""], L.map(c => [`<b>${esc(c.nome)}</b>`, esc(c.cpf_cnpj), esc(c.whatsapp || c.telefone) + (c.email ? `<br><span class="mut">${esc(c.email)}</span>` : ""), c.papeis.map(p => tag(p)).join(" "), rendaCli(c) ? R(rendaCli(c)) : "—", `<div class="row">${bt("cliVer", "Abrir", c.id, "s")}${bt("cliEd", "Editar", c.id, "s")}</div>`]), null, 300)}</section><p class="mut">${L.length} cliente(s)</p>`;
};
const F = (l, n, v, x = "", c = "") => `<label class="${c}">${l}<input name="${n}" id="f-${n}" value="${esc(v ?? "")}" ${x}></label>`;
const FS = (l, n, o, c = "") => `<label class="${c}">${l}<select name="${n}" id="f-${n}">${o}</select></label>`;
const FC = (l, n, v) => `<label class="ck"><input type="checkbox" name="${n}" value="1" ${v ? "checked" : ""}>${l}</label>`;
// CTXIM: a próxima janela faz parte da ficha deste imóvel e mostra as abas dela no topo
let CTXIM = null;
const dlg = h => { const g = $("#dg"), x = CTXIM; CTXIM = null; g.dataset.im = x?.id || ""; g.innerHTML = `<button type="button" class="fx" data-a="fecha" aria-label="Fechar janela" title="Fechar">&times;</button>` + (x ? abasIm(x) : "") + h; if (!g.open) g.showModal(); g.scrollTop = 0; };
const fecha = () => $("#dg").open && $("#dg").close();
const form = (t, id, corpo, ok = "Salvar", extra = "") => dlg(`<form data-f="${id}"><div class="row sp" style="margin-bottom:14px"><h2 style="margin:0">${t}</h2>${extra}</div><div class="fm">${corpo}</div><div class="row" style="margin-top:18px"><button class="bt p">${ok}</button>${CTXIM ? bt("imVer", "Cancelar", CTXIM.id) : bt("fecha", "Cancelar")}</div></form>`);
const fCli = (c = {}) => form(c.id ? "Editar cliente" : "Novo cliente", "cli", `<input type="hidden" name="lead_id" value="${esc(c.lead_id || "")}"><input type="hidden" name="id" value="${esc(c.id || "")}">
  <h3 style="border:0;margin:0;padding:0">Dados pessoais</h3>
  ${FS("Pessoa", "tipo_pessoa", opt([["PF", "Física"], ["PJ", "Jurídica"]], c.tipo_pessoa))}${F("Nome completo", "nome", c.nome, "required maxlength=120", "w2")}${F("CPF ou CNPJ", "cpf_cnpj", c.cpf_cnpj, "maxlength=20")}
  ${F("RG", "rg", c.rg)}${F("Nascimento", "nascimento", c.nascimento, "type=date")}${FS("Estado civil", "estado_civil", opt(["Solteiro(a)", "Casado(a)", "União estável", "Divorciado(a)", "Viúvo(a)"], c.estado_civil, "—"))}${F("Profissão", "profissao", c.profissao)}
  <div class="w"><span class="mut">Tipo de cliente</span><div class="row" style="gap:16px;margin-top:4px">${PAPEIS.map(p => `<label class="ck"><input type="checkbox" name="papeis" value="${p}" ${(c.papeis || []).includes(p) ? "checked" : ""}>${p}</label>`).join("")}</div></div>
  <h3>Contato</h3>${F("WhatsApp", "whatsapp", c.whatsapp, "type=tel")}${F("Telefone", "telefone", c.telefone, "type=tel")}${F("E-mail", "email", c.email, "type=email", "w2")}<div class="w">${FC("Aceita receber mensagens no WhatsApp", "aceita_whatsapp", c.aceita_whatsapp)}</div>
  <h3>Endereço</h3>${F("CEP", "cep", c.cep)}${F("Rua", "endereco", c.endereco, "", "w2")}${F("Número", "numero", c.numero)}${F("Complemento", "complemento", c.complemento)}${F("Bairro", "bairro", c.bairro)}${F("Cidade", "cidade", c.cidade ?? "Campinas")}${F("UF", "uf", c.uf ?? "SP", "maxlength=2")}
  <h3>Renda</h3>${F("Empresa onde trabalha", "empresa", c.empresa, "", "w2")}${F("Renda mensal (R$)", "renda_mensal", c.renda_mensal, "type=number min=0 step=0.01")}${F("Outras rendas (R$)", "outras_rendas", c.outras_rendas, "type=number min=0 step=0.01")}<div class="w">${FC("Renda comprovada com documentos", "renda_comprovada", c.renda_comprovada)}</div>
  <h3>Cônjuge</h3>${F("Nome", "conjuge_nome", c.conjuge_nome, "", "w2")}${F("CPF", "conjuge_cpf", c.conjuge_cpf)}${F("Renda (R$)", "conjuge_renda", c.conjuge_renda, "type=number min=0 step=0.01")}
  <h3>Dados para repasse (proprietário)</h3>${F("Banco", "repasse_banco", c.repasse_banco)}${F("Agência", "repasse_agencia", c.repasse_agencia)}${F("Conta", "repasse_conta", c.repasse_conta)}${F("Chave Pix", "repasse_pix", c.repasse_pix)}
  <h3>Outros</h3>${FS("Corretor responsável", "corretor_id", opt(D.profiles.filter(u => u.ativo).map(u => [u.id, u.nome]), c.corretor_id ?? (EU.perfil === "corretor" ? EU.id : ""), "Nenhum"), "w2")}
  <label class="w">Observações<textarea name="observacoes">${esc(c.observacoes || "")}</textarea></label>`);
function verCli(id) {
  const c = cli(id), ks = D.contratos.filter(k => [k.locatario_id, k.proprietario_id, k.fiador_id].includes(id)), ims = D.imoveis.filter(i => i.proprietario_id === id), an = D.analises_renda.filter(a => a.cliente_id === id).sort((a, b) => a.created_at < b.created_at ? 1 : -1);
  dlg(`<div class="in"><div class="row sp"><div><h2 style="margin:0">${esc(c.nome)}</h2><span class="mut">${c.papeis.map(esc).join(", ") || "Sem tipo"}</span></div><div class="row">${bt("cliEd", "Editar", id, "p")}${bt("docs", "Documentos", "cliente_id|" + id)}${bt("rendaDe", "Analisar renda", id)}${pode("financeiro") && veTudo() && c.papeis.some(p => ["Proprietário", "Inquilino"].includes(p)) ? bt("portal", "Área do cliente", id) : ""}${bt("fecha", "Fechar")}</div></div>
  <div class="two" style="margin-top:16px"><dl class="dl">${[["CPF/CNPJ", c.cpf_cnpj], ["RG", c.rg], ["Nascimento", dt(c.nascimento)], ["Estado civil", c.estado_civil], ["Profissão", c.profissao], ["WhatsApp", c.whatsapp], ["Telefone", c.telefone], ["E-mail", c.email]].filter(x => x[1]).map(x => `<dt>${x[0]}</dt><dd>${esc(x[1])}</dd>`).join("")}</dl>
  <dl class="dl">${[["Endereço", [c.endereco, c.numero, c.complemento, c.bairro, c.cidade, c.uf].filter(Boolean).join(", ")], ["Renda total", rendaCli(c) ? R(rendaCli(c)) + (c.renda_comprovada ? " (comprovada)" : "") : ""], ["Cônjuge", c.conjuge_nome], ["Repasse", [c.repasse_banco, c.repasse_agencia, c.repasse_conta].filter(Boolean).join(" / ") + (c.repasse_pix ? " · Pix " + c.repasse_pix : "")]].filter(x => x[1]).map(x => `<dt>${x[0]}</dt><dd>${esc(x[1])}</dd>`).join("")}</dl></div>
  ${c.observacoes ? `<p style="margin-top:12px;white-space:pre-wrap">${esc(c.observacoes)}</p>` : ""}
  ${ims.length ? `<h3 style="margin-top:18px">Imóveis</h3>` + tbl(["Código", "Endereço", "Status"], ims.map(i => [esc(i.codigo), esc(endImv(i)), tag(i.status)])) : ""}
  ${ks.length ? `<h3 style="margin-top:18px">Contratos</h3>` + tbl(["Tipo", "Imóvel", "Valor$", "Status"], ks.map(k => [k.tipo + (k.fiador_id === id ? " (fiador)" : ""), esc(imv(k.imovel_id)?.codigo), R(k.valor), tag(k.status)])) : ""}
  ${an.length ? `<h3 style="margin-top:18px">Análises de renda</h3>` + tbl(["Data", "Imóvel", "Resultado"], an.map(a => [dt(a.created_at.slice(0, 10)), esc(imv(a.imovel_id)?.codigo), tag(a.resultado, corRes(a.resultado))])) : ""}</div>`);
}

// imóveis
const TIPOS = ["Casa", "Apartamento", "Sobrado", "Salão comercial", "Barracão", "Terreno", "Chácara", "Kitnet", "Sala comercial"];
const fotoUrl = f => `${SB_URL}/storage/v1/object/public/imoveis/${encodeURI(f)}`;
const videoUrl = f => `${SB_URL}/storage/v1/object/public/videos/${encodeURI(f)}`;
const mini = i => i.fotos?.[0] ? `<img src="${esc(fotoUrl(i.fotos[0]))}" alt="Foto do imóvel ${esc(i.codigo)}" loading="lazy" style="width:72px;height:54px;object-fit:cover;border-radius:6px;display:block">` : "";
const podeFoto = i => veTudo() || i.corretor_id === EU.id;
async function reduz(arq) { // reduz para no máximo 1280 px e grava em JPEG
  let bm; try { bm = await createImageBitmap(arq); } catch { throw new Error(`Não consegui abrir "${arq.name}". Use foto JPG ou PNG`); }
  const k = Math.min(1, 1280 / Math.max(bm.width, bm.height)), c = document.createElement("canvas"); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("Não consegui ler a foto")), "image/jpeg", .8));
}
async function subirFoto(id, blob) { const f = `${id}/${crypto.randomUUID()}.jpg`, { error } = await sb.storage.from("imoveis").upload(f, blob, { contentType: "image/jpeg", cacheControl: "31536000" }); if (error) throw error; return f; }
async function novasFotos(t) {
  const id = t.dataset.im, L = [...t.files], f = [...(imv(id).fotos || [])]; let n = 0, falha = null; t.disabled = true;
  for (const a of L) { toast(`Enviando foto ${n + 1} de ${L.length}…`); try { f.push(await subirFoto(id, await reduz(a))); n++; } catch (e) { falha = e; } }
  if (n) await upd("imoveis", id, { fotos: f });
  await carregar("imoveis"); draw(); if ($("#dg").open) A.imFotos(id);
  falha ? err(falha) : toast(`${n} foto(s) adicionada(s)`);
}
async function novoVideo(t) {
  const id = t.dataset.im, a = t.files[0], ext = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" }[a.type]; if (!ext) throw new Error("Escolha um vídeo MP4 ou MOV"); if (a.size > 52428800) throw new Error("O vídeo passa de 50 MB");
  t.disabled = true; toast("Enviando o vídeo…"); const f = `${id}/${crypto.randomUUID()}.${ext}`, { error } = await sb.storage.from("videos").upload(f, a, { contentType: a.type, cacheControl: "31536000" }); if (error) { t.disabled = false; throw error; }
  await upd("imoveis", id, { videos: [...(imv(id).videos || []), f] }); await carregar("imoveis"); draw(); if ($("#dg").open) A.imFotos(id); toast("Vídeo adicionado");
}
const STIM = ["Incompleto", "Disponível", "Reservado", "Alugado", "Vendido", "Inativo"];
V.imoveis = () => {
  const b = nrm(st.busca), porData = D.imoveis.some(i => i.anunciado_em) && st.ordem !== "codigo", inc = D.imoveis.filter(i => i.status === "Incompleto").length;
  const L = D.imoveis.filter(i => (!b || nrm([i.codigo, i.tipo, i.endereco, i.bairro, i.cidade, i.titulo, nomeCli(i.proprietario_id)].join(" ")).includes(b)) && (!st.papel || i.status === st.papel)).sort((a, b) => porData && (a.anunciado_em || "") !== (b.anunciado_em || "") ? ((a.anunciado_em || "") < (b.anunciado_em || "") ? 1 : -1) : a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
  const T1 = L => tbl([...(porData ? ["Anúncio"] : []), "Foto", "Código", "Imóvel", "Proprietário", "Finalidade", "Valor$", "Status", ""], L.map(i => [...(porData ? [dt(i.anunciado_em)] : []), mini(i), `<b style="white-space:nowrap">${esc(i.codigo)}</b>`, esc(i.tipo) + (i.quartos ? ` · ${i.quartos} dorm.` : "") + (i.area_construida || i.area ? ` · ${String(i.area_construida || i.area).replace(".", ",")} m²` : "") + (i.videos?.length ? " " + tag("Com vídeo", "ok") : "") + "<br>" + `<span class="mut">${esc(endImv(i))}${i.cidade && i.cidade !== "Campinas" ? " · " + esc(i.cidade) : ""}</span>`, esc(nomeCli(i.proprietario_id)), i.finalidade, N(i.valor) ? R(i.valor) : "—", tag(i.status, i.status === "Disponível" ? "ok" : i.status === "Incompleto" ? "warn" : "") + (i.status === "Incompleto" ? `<br><span class="mut">Falta: ${faltaImv(i).join(", ") || "confirmar"}</span>` : ""), `<div class="row">${bt("imEd", i.status === "Incompleto" ? "Completar" : "Editar", i.id, "s")}${bt("imFotos", `Fotos${i.fotos?.length ? ` (${i.fotos.length})` : ""}${i.videos?.length ? " e vídeo" : ""}`, i.id, "s")}${bt("imVer", "Abrir", i.id, "s")}</div>`]), null, 300);
  const G = {}; if (porData) L.forEach(i => (G[i.anunciado_em ? i.anunciado_em.slice(0, 7) : ""] ??= []).push(i));
  return topo("Imóveis", (EU.perfil === "admin" ? bt("imImp", "Importar lista") : "") + bt("imNovo", "Novo imóvel", "", "p")) + `<div class="fil"><input class="w" id="busca" type="search" placeholder="Buscar por código, rua, bairro ou proprietário" value="${esc(st.busca)}"><select id="papel">${opt(STIM, st.papel, "Todos os status")}</select>${D.imoveis.some(i => i.anunciado_em) ? `<select id="ordem" aria-label="Ordem">${opt([["", "Por data do anúncio"], ["codigo", "Por código"]], st.ordem)}</select>` : ""}</div>
  ${inc ? `<p class="mut" style="margin-bottom:12px">${inc} imóvel(is) incompleto(s). Confirme se ainda está disponível e preencha o que falta: ao salvar completo, ele passa a "Disponível".</p>` : ""}
  ${porData && L.length ? Object.entries(G).map(([m, X]) => `<section class="pn"><h2>${m ? "Anunciados em " + mesNome(m + "-01") : "Sem data de anúncio"} (${X.length})</h2>${T1(X)}</section>`).join("") : `<section class="pn">${T1(L)}</section>`}`;
};
const props = s => opt(D.clientes.filter(c => c.papeis.includes("Proprietário") || c.id === s).sort((a, b) => a.nome.localeCompare(b.nome)).map(c => [c.id, c.nome]), s, "Escolha o proprietário");
const fIm = (i = {}) => form(i.id ? "Editar " + esc(i.codigo) : "Novo imóvel", "im", `<input type="hidden" name="id" value="${esc(i.id || "")}">
  ${FS("Proprietário", "proprietario_id", props(i.proprietario_id), "w2")}${FS("Tipo", "tipo", opt(TIPOS, i.tipo))}${FS("Finalidade", "finalidade", opt(["Locação", "Venda"], i.finalidade))}
  ${i.origem_url || i.observacoes ? `<p class="w" style="white-space:pre-wrap">${i.anunciado_em ? `Anunciado em ${dt(i.anunciado_em)}. ` : ""}${/^https:\/\//.test(i.origem_url || "") ? `<a href="${esc(i.origem_url)}" target="_blank" rel="noopener">Ver o post original</a>` : ""}</p>` : ""}${F("Rua / Av.", "endereco", i.endereco, "", "w2")}${F("Número", "numero", i.numero)}${F("Complemento", "complemento", i.complemento, "placeholder='Ex.: fundos, parte de cima'")}
  ${F("Bairro", "bairro", i.bairro)}${F("Cidade", "cidade", i.cidade ?? "Campinas")}${F("CEP", "cep", i.cep)}${FS("Status", "status", opt(STIM, i.status || "Disponível"))}
  ${F("Valor (R$)", "valor", N(i.valor) ? i.valor : "", "type=number min=0 step=0.01")}${F("Condomínio (R$)", "condominio", i.condominio, "type=number min=0 step=0.01")}${F("IPTU por ano (R$)", "iptu_anual", i.iptu_anual, "type=number min=0 step=0.01")}${FS("Corretor", "corretor_id", opt(D.profiles.filter(u => u.ativo).map(u => [u.id, u.nome]), i.corretor_id ?? (EU.perfil === "corretor" ? EU.id : ""), "Nenhum"))}
  ${F("Área do terreno (m²)", "area", i.area, "type=number min=0 step=0.01")}${F("Área construída (m²)", "area_construida", i.area_construida, "type=number min=0 step=0.01")}${F("Quartos", "quartos", i.quartos, "type=number min=0")}${F("Suítes", "suites", i.suites, "type=number min=0")}${F("Banheiros", "banheiros", i.banheiros, "type=number min=0")}${F("Vagas", "vagas", i.vagas, "type=number min=0")}
  ${F("Título do anúncio", "titulo", i.titulo, "", "w")}<div class="w">${FC("Mostrar no site quando estiver disponível", "publicar", i.publicar ?? true)}</div><label class="w">Descrição<textarea name="descricao">${esc(i.descricao || "")}</textarea></label><label class="w">Observações internas<textarea name="observacoes">${esc(i.observacoes || "")}</textarea></label>`);

// contratos
V.contratos = () => {
  const b = nrm(st.busca), L = D.contratos.filter(k => (!b || nrm([nomeCli(k.locatario_id), nomeCli(k.proprietario_id), imv(k.imovel_id)?.codigo, endImv(imv(k.imovel_id))].join(" ")).includes(b)) && (!st.papel || k.status === st.papel));
  return topo("Contratos", veTudo() ? bt("ctNovo", "Novo contrato", "", "p") : "") + `<div class="fil"><input class="w" id="busca" type="search" placeholder="Buscar por cliente ou imóvel" value="${esc(st.busca)}"><select id="papel">${opt(["Ativo", "Rascunho", "Encerrado"], st.papel, "Todos")}</select></div>
  <section class="pn">${tbl(["Contrato", "Imóvel", "Valor$", "Vigência", "Próximo reajuste", "Status", ""], L.map(k => [`<b>${esc(nomeCli(k.locatario_id) || nomeCli(k.proprietario_id))}</b><br><span class="mut">${k.tipo}</span>`, esc(imvCurto(imv(k.imovel_id))), R(k.valor) + (k.tipo === "Locação" ? `<br><span class="mut">vence dia ${k.dia_vencimento}</span>` : ""), `${dt(k.inicio)} a ${dt(fimCtr(k))}`, k.tipo === "Locação" ? `${dt(proxReaj(k))}<br><span class="mut">${esc(k.indice)}</span>` : "—", tag(k.status, k.status === "Ativo" ? "ok" : "") + (k.status === "Ativo" && k.tipo !== "Venda" && fimCtr(k) < hoje() ? "<br>" + tag("Prazo vencido", "warn") : ""), `<div class="row">${veTudo() ? bt("ctEd", "Editar", k.id, "s") : ""}${veTudo() && k.tipo === "Locação" && k.status === "Ativo" && !agendado(k.id) ? bt("reaj", "Reajustar", k.id, "s") : ""}${bt("ctHist", "Abrir", k.id, "s")}</div>`]), null, 300)}</section>`;
};
const clis = (s, papel) => opt(D.clientes.filter(c => !papel || c.papeis.includes(papel) || c.id === s).sort((a, b) => a.nome.localeCompare(b.nome)).map(c => [c.id, c.nome]), s, "—");
const fCt = (k = {}) => form(k.id ? "Editar contrato" : "Novo contrato", "ct", `<input type="hidden" name="id" value="${esc(k.id || "")}">
  ${FS("Tipo", "tipo", opt(["Locação", "Administração", "Venda"], k.tipo))}${FS("Imóvel", "imovel_id", opt(D.imoveis.map(i => [i.id, imvCurto(i)]), k.imovel_id, "Escolha o imóvel"), "w2")}${FS("Status", "status", opt(["Ativo", "Rascunho", "Encerrado"], k.status))}
  ${FS("Inquilino ou comprador", "locatario_id", clis(k.locatario_id), "w2")}${FS("Proprietário", "proprietario_id", clis(k.proprietario_id, "Proprietário"), "w2")}
  ${FS("Fiador", "fiador_id", clis(k.fiador_id, "Fiador"), "w2")}${FS("Garantia", "garantia", opt(["Fiador", "Caução", "Seguro-fiança", "Título de capitalização", "Sem garantia"], k.garantia, "—"))}${F("Valor (R$)", "valor", k.valor, "type=number min=0 step=0.01 required")}
  ${F("Início", "inicio", k.inicio || hoje(), "type=date required")}${F("Prazo (meses)", "prazo_meses", k.prazo_meses ?? 30, "type=number min=1 required")}${F("Dia do vencimento", "dia_vencimento", k.dia_vencimento ?? 10, "type=number min=1 max=31 required")}${FS("Índice de reajuste", "indice", opt(["IGP-M", "IPCA", "INPC", "IVAR"], k.indice))}
  ${F("Taxa de administração (%)", "taxa_adm_pct", k.taxa_adm_pct ?? CFG.com_aluguel_imob, "type=number min=0 max=100 step=0.01")}${F("Ou comissão fixa (R$)", "taxa_adm_valor", k.taxa_adm_valor, "type=number min=0 step=0.01 placeholder='Vazio = usa a %'")}${FS("Corretor", "corretor_id", opt(D.profiles.filter(u => u.ativo || u.id === k.corretor_id).map(u => [u.id, u.nome]), k.corretor_id, "Nenhum"))}${F("Último reajuste", "ultimo_reajuste", k.ultimo_reajuste, "type=date")}
  <label class="w">Observações<textarea name="observacoes">${esc(k.observacoes || "")}</textarea></label>`);

// compatibilidade de renda
let rsel = { c: "", i: "", f: "", e: "" };
V.renda = () => {
  if (QB.aba !== "cadastrado") return buscaRapida();
  const c = cli(rsel.c), i = imv(rsel.i), f = cli(rsel.f), r = c && i ? analisar(c, i, f, rsel.e === "" ? undefined : N(rsel.e)) : null;
  return topo("Compatibilidade de renda") + abasRenda() + `<section class="pn"><div class="in"><div class="fm">
  ${FS("Cliente", "rc", clis(rsel.c), "w2")}${FS("Imóvel", "ri", opt(D.imoveis.filter(x => x.status !== "Vendido").map(x => [x.id, `${imvCurto(x)} · ${R(x.valor)}`]), rsel.i, "Escolha o imóvel"), "w2")}
  ${i?.finalidade === "Venda" ? F("Entrada (R$)", "re", rsel.e, `type=number min=0 step=0.01 placeholder="${R(N(i.valor) * N(CFG.fin_entrada_min_pct) / 100)}"`) : FS("Fiador (opcional)", "rf", clis(rsel.f), "w2")}</div>
  ${r ? `<div class="res ${corRes(r.resultado)}"><strong>${r.resultado}</strong>${r.itens.map(x => `<p style="margin-top:6px">${tag(x[2], corRes(x[2]))} <b>${x[0]}:</b> ${esc(x[1])}</p>`).join("")}</div><div class="row">${bt("rendaSalva", "Registrar análise", "", "p")}<span class="mut">Fica no cadastro do cliente, com data e responsável.</span></div>` : `<p class="mut" style="margin-top:12px">Escolha o cliente e o imóvel para ver o resultado.</p>`}
  </div></section><section class="pn"><h2>Regras em uso ${pode("config") ? bt("go", "Alterar", "config", "s") : ""}</h2><div class="in"><ul style="margin:0;padding-left:18px">
  <li>Locação: renda de pelo menos <b>${String(CFG.renda_mult).replace(".", ",")}x</b> ${CFG.renda_inclui_encargos ? "o aluguel somado ao condomínio e ao IPTU mensal" : "o valor do aluguel"}.</li>
  <li>Fiador: renda de pelo menos <b>${String(CFG.renda_fiador_mult).replace(".", ",")}x</b> o aluguel.</li>
  <li>Compra: entrada mínima de <b>${pc(CFG.fin_entrada_min_pct)}</b> e parcela de até <b>${pc(CFG.fin_comprometimento_pct)}</b> da renda (${CFG.fin_prazo_anos} anos, ${pc(CFG.fin_juros_ano)} ao ano).</li>
  <li>Renda considerada: renda mensal + outras rendas${CFG.renda_conjunta ? " + renda do cônjuge" : ""}. Até ${pc(CFG.tolerancia_pct)} abaixo do exigido fica como "Atenção".</li></ul></div></section>`;
};
function compativeis(id) {
  const i = imv(id), quer = i.finalidade === "Venda" ? ["Comprador", "Interessado"] : ["Inquilino", "Interessado"], L = D.clientes.filter(c => rendaCli(c) && (!c.papeis.length || c.papeis.some(p => quer.includes(p)))).map(c => ({ c, r: analisar(c, i) })).filter(x => x.r.resultado !== "Reprovado").sort((a, b) => b.r.resumo.renda - a.r.resumo.renda);
  const Q = D.leads.filter(l => leadAtivo(l) && temPerfil(l)).map(l => ({ l, r: pontos(l, i) })).filter(x => x.r && x.r.p >= 40).map(x => ({ ...x, k: chance(x.l, i, x.r) })).sort((a, b) => b.k.p - a.k.p).slice(0, 30);
  CTXIM = { id, aba: "rendaIm" }; dlg(`<div class="in"><h2>Quem combina com ${esc(i.codigo)}</h2><p class="mut" style="margin-bottom:10px">${esc(endImv(i))} · ${R(i.valor)}</p><h3>Interessados</h3>${tbl(["Nome", "Chance de fechar", "Por quê", ""], Q.map(({ l, r, k }) => [esc(l.nome), tag(`${k.p}% ${k.n}`, k.c), esc(r.por.join(", ")), `<div class="row">${bt("ldVer", "Abrir", l.id, "s")}${bt("ldOf", "Enviar", l.id + "|" + id, "s")}</div>`]))}<h3 style="margin-top:16px">Clientes com renda compatível</h3>${tbl(["Cliente", "Renda$", "Resultado", ""], L.map(x => [esc(x.c.nome), R(x.r.resumo.renda), tag(x.r.resultado, corRes(x.r.resultado)), bt("rendaPar", "Detalhar", x.c.id + "|" + id, "s")]))}<div class="row" style="margin-top:14px">${bt("fecha", "Fechar")}</div></div>`);
}

// aluguéis
const btCob = (campo, acao, id) => cobAtiva(campo, id) ? bt("go", "Ver cobrança", "cobrancas", "s") : bt(acao, "Boleto", id, "s");
V.alugueis = () => {
  const L = D.alugueis.filter(a => a.competencia === st.comp).map(a => ({ a, k: ctr(a.contrato_id) })).sort((x, y) => x.a.vencimento > y.a.vencimento ? 1 : -1), s = f => L.filter(x => f(x.a)).reduce((t, x) => t + N(x.a.valor_pago ?? x.a.valor), 0);
  return topo("Aluguéis do mês", `<input type="month" id="comp" value="${st.comp.slice(0, 7)}" style="width:auto">${bt("gerar", "Gerar aluguéis do mês", "", "p")}`) +
  `<div class="kp"><div><strong>${R(s(a => a.status === "Pago"))}</strong>Recebido</div><div><strong>${R(s(a => a.status === "Aberto" && a.vencimento >= hoje()))}</strong>A vencer</div><div class="bad"><strong>${R(s(a => a.status === "Aberto" && a.vencimento < hoje()))}</strong>Atrasado</div><div><strong>${R(L.filter(x => x.a.status === "Pago" && !x.a.repassado_em).reduce((t, x) => t + liquido(x.a), 0))}</strong>A repassar</div></div>
  <section class="pn">${tbl(["Vencimento", "Imóvel", "Inquilino", "Proprietário", "Valor$", "Situação", ""], L.map(({ a, k }) => { const e = encargos(a); return [dt(a.vencimento), esc(imvCurto(imv(k?.imovel_id))), esc(nomeCli(k?.locatario_id)), esc(nomeCli(k?.proprietario_id)), R(a.valor) + (e.dias ? `<br><span class="bad">${R(e.total)} com encargos</span>` : ""), a.status === "Pago" ? tag(a.forma === "Caução" ? "Caução" : "Pago " + dt(a.pago_em), "ok") + (a.repassado_em ? "<br>" + tag("Repassado", "ok") : "") : a.status === "Cancelado" ? tag("Cancelado") : e.dias ? tag(`Atrasado ${e.dias} dias`, "bad") : tag("A vencer", "warn"),
    `<div class="row">${a.status === "Aberto" ? bt("baixa", "Dar baixa", a.id, "s p") + btCob("aluguel_id", "cobAl", a.id) : ""}${a.status === "Pago" && !a.repassado_em ? bt("repasse", "Repasse", a.id, "s") : ""}${a.status === "Pago" ? bt("recibo", "Recibo", a.id, "s") : ""}${bt("alEd", "Editar", a.id, "s")}</div>`]; }))}</section>
  <p class="mut">"Gerar aluguéis do mês" cria o aluguel de cada contrato de locação ativo, mesmo com o prazo vencido. Não duplica o que já existe.</p>`;
};
const fBaixa = a => { const e = encargos(a); form("Dar baixa no aluguel", "baixa", `<input type="hidden" name="id" value="${a.id}"><p class="w">${esc(nomeCli(ctr(a.contrato_id)?.locatario_id))} · vencimento ${dt(a.vencimento)}${e.dias ? ` · ${e.dias} dias de atraso` : ""}</p>${avisoCob("aluguel_id", a.id)}${F("Data do pagamento", "pago_em", hoje(), "type=date required")}${F("Valor recebido (R$)", "valor_pago", e.total.toFixed(2), "type=number min=0 step=0.01 required")}${FS("Forma", "forma", opt(["Pix", "Boleto", "Transferência", "Dinheiro", "Cartão", "Caução"]), "w2")}<label class="w">Observações<textarea name="observacoes">${esc(a.observacoes || "")}</textarea></label>`, "Confirmar baixa"); };

V.inadimplentes = () => {
  const L = inadimplentes().map(a => ({ a, k: ctr(a.contrato_id), e: encargos(a) })).sort((x, y) => y.e.dias - x.e.dias), P = promAtrasadas();
  return topo("Inadimplentes", bt("go", "Relatório para imprimir", "rel-inadimplentes")) + `<div class="kp"><div class="bad"><strong>${R(L.reduce((t, x) => t + x.e.total, 0))}</strong>Aluguéis em atraso, com encargos</div><div><strong>${new Set(L.map(x => x.k?.locatario_id)).size}</strong>Inquilinos</div><div class="${P.length ? "bad" : ""}"><strong>${R(P.reduce((t, p) => t + N(p.valor), 0))}</strong>Promissórias vencidas</div><div><strong>${pc(CFG.multa_pct)} + ${pc(CFG.juros_mes_pct)}</strong>Multa e juros ao mês</div></div>
  <section class="pn"><h2>Aluguéis</h2>${tbl(["Inquilino", "Imóvel", "Vencimento", "Dias", "Aluguel$", "Multa$", "Juros$", "Total$", ""], L.map(({ a, k, e }) => [`<b>${esc(nomeCli(k?.locatario_id))}</b><br><span class="mut">${esc(cli(k?.locatario_id)?.whatsapp || cli(k?.locatario_id)?.telefone || "")}</span>`, esc(imvCurto(imv(k?.imovel_id))), dt(a.vencimento), e.dias, R(a.valor), R(e.multa), R(e.juros), `<b>${R(e.total)}</b>`, `<div class="row">${bt("baixa", "Dar baixa", a.id, "s p")}${btCob("aluguel_id", "cobAl", a.id)}${bt("zap", "WhatsApp", a.id, "s")}</div>`]))}</section>
  <section class="pn"><h2>Notas promissórias vencidas</h2>${tbl(["Devedor", "Nº", "Credor", "Vencimento", "Dias", "Valor$", ""], P.map(p => [esc(p.devedor), p.numero ? `${p.numero}/${p.total || ""}` : "", esc(p.credor), dt(p.vencimento), dif(p.vencimento), R(p.valor), bt("prPaga", "Dar baixa", p.id, "s")]))}</section>`;
};

V.reajustes = () => {
  const L = D.contratos.filter(k => k.tipo === "Locação" && k.status === "Ativo").map(k => ({ k, p: proxReaj(k) })).sort((a, b) => a.p > b.p ? 1 : -1), H = [...D.reajustes].sort((a, b) => a.created_at < b.created_at ? 1 : -1).slice(0, 30);
  return topo("Reajustes de aluguel", bt("go", "Relatório", "rel-reajustes")) + `<section class="pn"><h2>Próximos reajustes</h2>${tbl(["Inquilino", "Imóvel", "Data do reajuste", "Índice", "Aluguel atual$", ""], L.map(({ k, p }) => [esc(nomeCli(k.locatario_id)), esc(imvCurto(imv(k.imovel_id))), dt(p) + " " + (agendado(k.id) ? tag("Agendado", "ok") : p < hoje() ? tag("Atrasado", "bad") : p <= addD(hoje(), 30) ? tag("Em 30 dias", "warn") : ""), esc(k.indice), R(k.valor) + (agendado(k.id) ? `<br>${tag(`${R(agendado(k.id).valor_novo)} a partir de ${dt(agendado(k.id).data)}`, "ok")}` : ""), !veTudo() ? "" : agendado(k.id) ? bt("reajCan", "Cancelar agendamento", agendado(k.id).id, "s d") : bt("reaj", "Reajustar", k.id, "s p")]))}</section>
  <section class="pn"><h2>Histórico</h2>${tbl(["Data", "Inquilino", "Índice", "Percentual$", "De$", "Para$"], H.map(r => [dt(r.data) + (r.aplicado === false ? " " + tag("Agendado", "ok") : ""), esc(nomeCli(ctr(r.contrato_id)?.locatario_id)), esc(r.indice), pc(r.percentual), R(r.valor_anterior), R(r.valor_novo)]))}</section>
  <p class="mut">Informe o índice acumulado de 12 meses divulgado no mês do reajuste. O novo valor vale para os aluguéis que vencem a partir da data informada. Com data futura, o reajuste fica agendado e entra sozinho no dia. Aluguel com boleto ativo não muda: cancele o boleto antes.</p>`;
};
const fReaj = id => { const k = ctr(id); form(`Reajustar aluguel de ${esc(nomeCli(k.locatario_id))}`, "reaj", `<input type="hidden" name="id" value="${k.id}"><p class="w">Valor atual: <b>${R(k.valor)}</b> · índice do contrato: <b>${esc(k.indice)}</b></p>${F(`${esc(k.indice)} acumulado em 12 meses (%)`, "pct", "", "type=number step=0.01 min=-50 max=100 required", "w2")}${F("Vale a partir de", "data", proxReaj(k) < hoje() ? hoje() : proxReaj(k), "type=date required", "w2")}<p class="w mut" id="prev"></p>`, "Aplicar reajuste"); };

// promissórias
V.promissorias = () => {
  const m = st.comp, fm = addD(addM(m, 1), -1), b = nrm(st.busca), L = D.promissorias.filter(p => (st.papel === "todas" || st.papel === "vencidas" && p.status === "Aberta" && p.vencimento && p.vencimento < hoje() || st.papel !== "vencidas" && !p.vencimento || !st.papel && p.vencimento >= m && p.vencimento <= fm) && (!b || nrm(p.devedor + " " + p.credor).includes(b))).sort((x, y) => (x.vencimento || "9") > (y.vencimento || "9") ? 1 : -1);
  return topo("Notas promissórias", `<input type="month" id="comp" value="${m.slice(0, 7)}" style="width:auto">${bt("prNova", "Nova promissória", "", "p")}`) + `<div class="fil"><input class="w" id="busca" type="search" placeholder="Buscar devedor ou credor" value="${esc(st.busca)}"><select id="papel">${opt([["", "Só o mês escolhido"], ["vencidas", "Vencidas"], ["todas", "Todas"]], st.papel)}</select></div>
  <section class="pn">${tbl(["Vencimento", "Devedor", "Nº", "Credor", "Valor$", "Situação", ""], L.map(p => [p.vencimento ? dt(p.vencimento) : tag("Sem data", "warn"), esc(p.devedor), p.numero ? `${p.numero}/${p.total || ""}` : "", esc(p.credor), R(p.valor), p.status === "Paga" ? tag("Pago " + dt(p.pago_em), "ok") : p.status === "Cancelada" ? tag("Cancelada") : p.vencimento && p.vencimento < hoje() ? tag("Vencida", "bad") : tag("Em aberto", "warn"), `<div class="row">${p.status === "Aberta" ? bt("prPaga", "Dar baixa", p.id, "s p") + btCob("promissoria_id", "cobPr", p.id) : ""}${bt("prEd", "Editar", p.id, "s")}</div>`]), ["", "", "", "Total", R(L.reduce((t, p) => t + N(p.valor), 0)), "", ""], 300)}</section>`;
};
const fPr = (p = {}) => form(p.id ? "Editar promissória" : "Nova promissória", "pr", `<input type="hidden" name="id" value="${esc(p.id || "")}">${p.id ? avisoCob("promissoria_id", p.id) : ""}${F(p.id ? "Vencimento" : "1º vencimento", "vencimento", p.vencimento, "type=date")}${F("Devedor", "devedor", p.devedor, "required list=nomes", "w2")}${F(p.id ? "Valor (R$)" : "Valor da parcela (R$)", "valor", p.valor, "type=number min=0.01 step=0.01 required")}
  ${p.id ? "" : F("Quantas parcelas criar", "gerar", 1, "type=number min=1 max=360 required")}${F(p.id ? "Nº da parcela" : "Nº da 1ª parcela", "numero", p.numero, "type=number min=1")}${F("Total de parcelas", "total", p.total, "type=number min=1")}${F("Credor", "credor", p.credor, "list=nomes", "w2")}<datalist id="nomes">${opt(D.clientes.map(c => c.nome))}</datalist>
  ${FS("Situação", "status", opt(["Aberta", "Paga", "Cancelada"], p.status))}${F("Pago em", "pago_em", p.pago_em, "type=date")}<label class="w">Observações<textarea name="observacoes">${esc(p.observacoes || "")}</textarea></label>${p.id ? "" : `<p class="w mut">Com mais de uma parcela, o sistema cria uma por mês a partir do 1º vencimento.</p>`}`);
const fPrB = p => form("Dar baixa na promissória", "prb", `<input type="hidden" name="id" value="${p.id}"><p class="w">${esc(p.devedor)} · ${R(p.valor)}${p.vencimento ? " · vencimento " + dt(p.vencimento) : ""}</p>${avisoCob("promissoria_id", p.id)}${F("Data do pagamento", "pago_em", hoje(), "type=date required", "w2")}`, "Confirmar baixa");

// cobranças
V.cobrancas = () => {
  const L = [...D.cobrancas].sort((a, b) => a.created_at < b.created_at ? 1 : -1);
  return topo("Boletos e Pix", bt("cobNova", "Nova cobrança", "", "p")) + `<p class="mut" style="margin-bottom:12px">As cobranças são registradas no Asaas. Quando o cliente paga, o sistema dá baixa sozinho no aluguel ou na promissória.</p>
  <section class="pn">${tbl(["Cliente", "Descrição", "Forma", "Vencimento", "Valor$", "Situação", ""], L.map(c => [esc(nomeCli(c.cliente_id)), esc(c.descricao) + (c.erro ? `<br><span class="bad">${esc(c.erro)}</span>` : ""), c.forma, dt(c.vencimento), R(c.valor), tag(c.status, { Paga: "ok", Registrada: "warn", Erro: "bad" }[c.status] || ""), `<div class="row">${["Pendente", "Erro", "Registrando"].includes(c.status) ? bt("cobReg", "Registrar no banco", c.id, "s p") : ""}${c.url && /^https:\/\//.test(c.url) ? `<a class="bt s" href="${esc(c.url)}" target="_blank" rel="noopener">Ver boleto</a>` : ""}${c.linha_digitavel || c.pix_copia_cola ? bt("cobCod", "Copiar código", c.id, "s") : ""}${ATIVA.includes(c.status) ? bt("cobCan", "Cancelar", c.id, "s d") : ""}</div>`]))}</section>`;
};
const fCob = (o = {}) => form("Nova cobrança", "cob", `<input type="hidden" name="aluguel_id" value="${esc(o.aluguel_id || "")}"><input type="hidden" name="promissoria_id" value="${esc(o.promissoria_id || "")}">
  ${FS("Cliente", "cliente_id", clis(o.cliente_id), "w2")}${FS("Forma", "forma", opt(["Boleto", "Boleto e Pix", "Pix"], o.forma || "Boleto e Pix"))}${F("Vencimento", "vencimento", o.vencimento || addD(hoje(), 3), `type=date min="${hoje()}" required`)}
  ${F("Descrição", "descricao", o.descricao, "required maxlength=200", "w2")}${F("Valor (R$)", "valor", o.valor ? N(o.valor).toFixed(2) : "", "type=number min=5 step=0.01 required")}
  <p class="w mut">O cliente precisa ter CPF ou CNPJ no cadastro. ${o.promissoria_id ? "Promissória não tem multa nem juros automáticos." : o.enc ? "O valor já inclui multa. Depois do vencimento, só correm os juros." : `Multa de ${pc(CFG.multa_pct)} e juros de ${pc(CFG.juros_mes_pct)} ao mês após o vencimento.`}</p>`, "Criar e registrar");

// ---------- relatórios ----------
const RELS = [
  ["alugueis", "Relatório de aluguéis", "Mês de referência no formato da JM: imóvel, inquilino, recebimento, aluguel, comissão e proprietário.", "financeiro"],
  ["promissorias", "Relatório de notas promissórias", "Promissórias do mês, mais as vencidas e as sem data: devedor, número, credor, valor e situação.", "financeiro"],
  ["vencimentos", "Vencimentos do período", "Aluguéis e promissórias que vencem entre as datas escolhidas.", "financeiro"],
  ["inadimplentes", "Inadimplentes", "Aluguéis e promissórias em atraso, com multa e juros.", "financeiro"],
  ["repasses", "Repasses a proprietários", "Recebido, taxa de administração e valor a repassar por proprietário.", "financeiro"],
  ["reajustes", "Reajustes do período", "Contratos com aniversário entre as datas escolhidas.", "contratos"],
  ["contratos", "Contratos terminando", "Locações e administrações que terminam no período.", "contratos"],
  ["clientes", "Cadastro de clientes", "Lista completa de clientes com contato e renda.", "clientes"],
];
V.relatorios = () => topo("Relatórios") + `<div class="pn noprint"><div class="in"><div class="fil" style="margin:0"><label class="mut">Mês de referência<input type="month" id="comp" value="${st.comp.slice(0, 7)}"></label><label class="mut">De<input type="date" id="relDe" value="${st.relDe}"></label><label class="mut">Até<input type="date" id="relAte" value="${st.relAte}"></label></div></div></div>
  <div class="cards noprint">${RELS.filter(r => pode(r[3])).map(r => `<button data-a="rel" data-i="${r[0]}" class="${st.rel === r[0] ? "on" : ""}"><b>${r[1]}</b><span class="mut">${r[2]}</span></button>`).join("")}</div>${relOk() ? relatorio(st.rel) : ""}`;
let RELDATA = null;
const relOk = () => RELS.some(r => r[0] === st.rel && pode(r[3]));
function relatorio(k) {
  const G = CFG, m = st.comp, fm = addD(addM(m, 1), -1), de = st.relDe, ate = st.relAte, ref = `Mês referência: ${mesNome(m)}`, per = `Período: ${dt(de)} a ${dt(ate)}`;
  let titulo = "", sub = "", h = [], rows = [], foot = null;
  const nomeIm = i => i ? [i.endereco, i.numero].filter(Boolean).join(", ") + (i.complemento ? " - " + i.complemento : "") : "";
  if (k === "alugueis") {
    titulo = "Relatório de aluguéis"; sub = ref;
    const L = D.alugueis.filter(a => a.competencia === m && a.status !== "Cancelado").map(a => ({ a, k: ctr(a.contrato_id) })).sort((x, y) => x.a.vencimento > y.a.vencimento ? 1 : -1);
    h = ["Data", "Imóvel / Rua / Av", "Inquilino", "Data Rec", "Vr do Aluguel$", "Comissão$", "Proprietário"];
    rows = L.map(({ a, k }) => [dt(a.vencimento), nomeIm(imv(k?.imovel_id)), nomeCli(k?.locatario_id), a.status === "Pago" ? (a.forma === "Caução" ? "caução" : dt(a.pago_em)) : "", R(a.valor_pago ?? a.valor), R(taxaAdm(a)), nomeCli(k?.proprietario_id)]);
    foot = ["", "", "", "Total", R(L.reduce((t, x) => t + N(x.a.valor_pago ?? x.a.valor), 0)), R(L.reduce((t, x) => t + taxaAdm(x.a), 0)), ""];
  } else if (k === "promissorias") {
    titulo = `Relatório de notas promissórias`; sub = ref;
    const L = D.promissorias.filter(p => p.status !== "Cancelada" && p.vencimento >= m && p.vencimento <= fm || p.status === "Aberta" && (!p.vencimento || p.vencimento < m && p.vencimento < hoje())).sort((a, b) => (a.vencimento || "9") > (b.vencimento || "9") ? 1 : -1);
    h = ["Data", "Devedor", "Nº Promissória", "Credor", "Valor$", "Situação"];
    rows = L.map(p => [p.vencimento ? dt(p.vencimento) : "Sem data", p.devedor, p.numero ? `${p.numero}/${p.total || ""}` : "", p.credor || "", R(p.valor), p.status === "Paga" ? "Pago" : p.vencimento && p.vencimento < hoje() ? "Vencida" : ""]);
    foot = ["", "", "", "Total", R(L.reduce((t, p) => t + N(p.valor), 0)), ""];
  } else if (k === "vencimentos") {
    titulo = "Vencimentos"; sub = per;
    const L = [...D.alugueis.filter(a => a.status !== "Cancelado" && a.vencimento >= de && a.vencimento <= ate).map(a => { const c = ctr(a.contrato_id); return [a.vencimento, "Aluguel", nomeCli(c?.locatario_id), nomeIm(imv(c?.imovel_id)), N(a.valor), a.status === "Pago" ? "Pago" : a.vencimento < hoje() ? "Atrasado" : "Em aberto"]; }),
      ...D.promissorias.filter(p => p.status !== "Cancelada" && p.vencimento >= de && p.vencimento <= ate).map(p => [p.vencimento, "Promissória", p.devedor, p.numero ? `Parcela ${p.numero}/${p.total || ""}` : "", N(p.valor), p.status === "Paga" ? "Pago" : p.vencimento < hoje() ? "Atrasado" : "Em aberto"])].sort((a, b) => a[0] > b[0] ? 1 : -1);
    h = ["Vencimento", "Tipo", "Pessoa", "Referência", "Valor$", "Situação"]; rows = L.map(x => [dt(x[0]), x[1], x[2], x[3], R(x[4]), x[5]]); foot = ["", "", "", "Total", R(L.reduce((t, x) => t + x[4], 0)), ""];
  } else if (k === "inadimplentes") {
    titulo = "Inadimplentes"; sub = `Posição em ${dt(hoje())}`;
    const L = [...inadimplentes().map(a => { const c = ctr(a.contrato_id), e = encargos(a); return [nomeCli(c?.locatario_id), cli(c?.locatario_id)?.whatsapp || cli(c?.locatario_id)?.telefone || "", "Aluguel " + nomeIm(imv(c?.imovel_id)), a.vencimento, e.dias, N(a.valor), e.multa + e.juros, e.total]; }),
      ...promAtrasadas().map(p => [p.devedor, "", `Promissória ${p.numero || ""}/${p.total || ""}`, p.vencimento, dif(p.vencimento), N(p.valor), 0, N(p.valor)])].sort((a, b) => b[4] - a[4]);
    h = ["Devedor", "Contato", "Referência", "Vencimento", "Dias$", "Valor$", "Encargos$", "Total$"]; rows = L.map(x => [x[0], x[1], x[2], dt(x[3]), x[4], R(x[5]), R(x[6]), R(x[7])]); foot = ["", "", "", "", "Total", R(L.reduce((t, x) => t + x[5], 0)), R(L.reduce((t, x) => t + x[6], 0)), R(L.reduce((t, x) => t + x[7], 0))];
  } else if (k === "repasses") {
    titulo = "Repasses a proprietários"; sub = ref;
    const L = D.alugueis.filter(a => a.competencia === m && a.status === "Pago").map(a => { const c = ctr(a.contrato_id), p = cli(c?.proprietario_id); return [p?.nome || "", nomeIm(imv(c?.imovel_id)), N(a.valor_pago ?? a.valor), taxaAdm(a), liquido(a), a.repassado_em ? "Repassado " + dt(a.repassado_em) : "A repassar", [p?.repasse_pix && "Pix " + p.repasse_pix, [p?.repasse_banco, p?.repasse_agencia, p?.repasse_conta].filter(Boolean).join(" / ")].filter(Boolean).join(" · "), descontos(a)]; }).sort((a, b) => a[0].localeCompare(b[0]));
    h = ["Proprietário", "Imóvel", "Recebido$", "Taxa$", "Contas$", "Repasse$", "Situação", "Dados para repasse"]; rows = L.map(x => [x[0], x[1], R(x[2]), R(x[3]), R(x[7]), R(x[4]), x[5], x[6]]); foot = ["", "Total", R(L.reduce((t, x) => t + x[2], 0)), R(L.reduce((t, x) => t + x[3], 0)), R(L.reduce((t, x) => t + x[7], 0)), R(L.reduce((t, x) => t + x[4], 0)), "", ""];
  } else if (k === "reajustes") {
    titulo = "Reajustes de aluguel"; sub = per;
    const L = D.contratos.filter(c => c.tipo === "Locação" && c.status === "Ativo" && proxReaj(c) >= de && proxReaj(c) <= ate).sort((a, b) => proxReaj(a) > proxReaj(b) ? 1 : -1);
    h = ["Data", "Inquilino", "Imóvel", "Proprietário", "Índice", "Aluguel atual$", "Novo aluguel$"]; rows = L.map(c => [dt(proxReaj(c)), nomeCli(c.locatario_id), nomeIm(imv(c.imovel_id)), nomeCli(c.proprietario_id), c.indice, R(c.valor), agendado(c.id) ? R(agendado(c.id).valor_novo) : ""]);
  } else if (k === "contratos") {
    titulo = "Contratos terminando"; sub = per;
    const L = D.contratos.filter(c => c.status === "Ativo" && c.tipo !== "Venda" && fimCtr(c) >= de && fimCtr(c) <= ate).sort((a, b) => fimCtr(a) > fimCtr(b) ? 1 : -1);
    h = ["Término", "Tipo", "Cliente", "Imóvel", "Proprietário", "Valor$"]; rows = L.map(c => [dt(fimCtr(c)), c.tipo, nomeCli(c.locatario_id), nomeIm(imv(c.imovel_id)), nomeCli(c.proprietario_id), R(c.valor)]);
  } else if (k === "clientes") {
    titulo = "Cadastro de clientes"; sub = `Emitido em ${dt(hoje())}`;
    const L = [...D.clientes].sort((a, b) => a.nome.localeCompare(b.nome));
    h = ["Nome", "CPF/CNPJ", "WhatsApp", "E-mail", "Tipo", "Renda$"]; rows = L.map(c => [c.nome, c.cpf_cnpj || "", c.whatsapp || c.telefone || "", c.email || "", c.papeis.join(", "), rendaCli(c) ? R(rendaCli(c)) : ""]);
  }
  RELDATA = { titulo, sub, h: h.map(x => x.replace(/\$$/, "")), rows, foot };
  return `<div class="row noprint" style="margin:18px 0 10px">${bt("print", "Imprimir ou salvar PDF", "", "p")}${bt("csv", "Baixar planilha (CSV)")}</div>
  <div class="rel"><header><img src="logo.png" alt=""><div><b style="font-size:15px">${esc(G.nome || "")}</b><br>${esc(G.endereco || "")}<br>${esc([G.whatsapp || G.telefone, G.creci && "CRECI " + G.creci, G.cnpj && "CNPJ " + G.cnpj].filter(Boolean).join("  "))}</div></header>
  <h1>${esc(titulo)}<br>${esc(sub)}<br>${esc(G.nome || "")}${G.creci ? " CRECI " + esc(G.creci) : ""}</h1>
  <div class="scroll"><table><thead><tr>${h.map(x => `<th class="${x.endsWith("$") ? "n" : ""}">${esc(x.replace(/\$$/, ""))}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${h[i].endsWith("$") ? "n" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${h.length}" style="text-align:center">Nenhum registro no período.</td></tr>`}</tbody>${foot && rows.length ? `<tfoot><tr>${foot.map((c, i) => `<td class="${h[i].endsWith("$") ? "n" : ""}">${esc(c)}</td>`).join("")}</tr></tfoot>` : ""}</table></div>
  <p style="margin-top:8px;font-size:11px">Emitido em ${new Date().toLocaleString("pt-BR")} por ${esc(EU.nome)}. ${rows.length} registro(s).</p></div>`;
}
function csv() {
  if (!RELDATA) return;
  const c = v => `"${String(v ?? "").replace(/"/g, '""')}"`, linhas = [RELDATA.h, ...RELDATA.rows, ...(RELDATA.foot && RELDATA.rows.length ? [RELDATA.foot] : [])].map(r => r.map(c).join(";"));
  const b = new Blob(["\ufeff" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" }), a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = (RELDATA.titulo + " " + RELDATA.sub).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-") + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- configurações e usuários ----------
const FG = (l, n, x = "", c = "") => F(l, n, CFG[n], x, c);
V.config = () => topo("Configurações") + `<form data-f="cfg"><section class="pn"><h2>Dados da imobiliária</h2><div class="in fm">${FG("Nome", "nome", "required", "w2")}${FG("CRECI", "creci")}${FG("CNPJ", "cnpj")}${FG("Endereço", "endereco", "", "w2")}${FG("WhatsApp", "whatsapp")}${FG("Telefone", "telefone")}${FG("E-mail", "email", "type=email", "w2")}</div></section>
  <section class="pn"><h2>Banco e Pix</h2><div class="in fm">${FG("Banco", "banco")}${FG("Agência", "agencia")}${FG("Conta", "conta")}${FG("Beneficiário", "beneficiario")}${FG("Chave Pix", "chave_pix", "", "w2")}</div></section>
  <section class="pn"><h2>Atraso e comissões</h2><div class="in fm">${FG("Multa por atraso (%)", "multa_pct", "type=number min=0 max=20 step=0.01 required")}${FG("Juros ao mês (%)", "juros_mes_pct", "type=number min=0 max=10 step=0.01 required")}${FG("Taxa de administração padrão (%)", "com_aluguel_imob", "type=number min=0 max=100 step=0.01")}${FS("Multa e juros recebidos", "encargos_destino", opt([["dividir", "Dividir pela taxa de administração"], ["proprietario", "Tudo para o proprietário"], ["imobiliaria", "Tudo para a imobiliária"]], CFG.encargos_destino || "dividir"), "w2")}${FG("Comissão do corretor no aluguel (%)", "com_aluguel_corretor", "type=number min=0 max=100 step=0.01")}${FG("Comissão de venda da imobiliária (%)", "com_venda_imob", "type=number min=0 max=100 step=0.01")}${FG("Comissão de venda do corretor (%)", "com_venda_corretor", "type=number min=0 max=100 step=0.01")}</div></section>
  <section class="pn"><h2>Regras de compatibilidade de renda</h2><div class="in fm">${FG("Locação: renda mínima (vezes o custo)", "renda_mult", "type=number min=1 max=10 step=0.1 required", "w2")}${FG("Fiador: renda mínima (vezes o aluguel)", "renda_fiador_mult", "type=number min=1 max=10 step=0.1 required", "w2")}
  <div class="w2">${FC("Somar condomínio e IPTU ao aluguel", "renda_inclui_encargos", CFG.renda_inclui_encargos)}</div><div class="w2">${FC("Somar a renda do cônjuge", "renda_conjunta", CFG.renda_conjunta)}</div>
  ${FG("Compra: entrada mínima (%)", "fin_entrada_min_pct", "type=number min=0 max=100 step=0.1 required")}${FG("Compra: parcela máxima da renda (%)", "fin_comprometimento_pct", "type=number min=5 max=60 step=0.1 required")}${FG("Compra: juros ao ano (%)", "fin_juros_ano", "type=number min=0 max=40 step=0.01 required")}${FG("Compra: prazo (anos)", "fin_prazo_anos", "type=number min=1 max=35 required")}
  ${FG("Margem de atenção (%)", "tolerancia_pct", "type=number min=0 max=50 step=0.1 required")}<p class="w mut">Quem fica até essa margem abaixo do exigido aparece como "Atenção" em vez de "Reprovado".</p></div></section>
  <button class="bt p">Salvar configurações</button></form>`;
const AREAS = [["clientes", "Clientes e compatibilidade"], ["imoveis", "Imóveis"], ["contratos", "Contratos e reajustes"], ["financeiro", "Financeiro"], ["relatorios", "Relatórios"], ["config", "Configurações"], ["usuarios", "Usuários"]];
const PADRAO = { admin: AREAS.map(a => a[0]), corretor: ["clientes", "imoveis", "contratos"], financeiro: ["clientes", "imoveis", "contratos", "financeiro", "relatorios"] };
// presença: cada aparelho avisa a cada minuto enquanto o sistema está na tela
let PRES = {};
const presTxt = u => { const s = u.id === EU.id ? 0 : PRES?.[u.id]; return s == null ? `<span class="mut">Sem registro ainda</span>` : s < 150 ? tag("● Online", "ok") : `<span class="mut">Visto ${s < 3600 ? `há ${Math.round(s / 60)} min` : s < 86400 ? `há ${Math.round(s / 3600)} h` : hora(Date.now() - s * 1000)}</span>`; };
async function presenca() { if (!EU || document.hidden) return; const { data, error } = await sb.rpc("presenca"); if (error || !EU) return; PRES = data || {}; if (pg === "usuarios") document.querySelectorAll("[data-pres]").forEach(e => { const u = D.profiles.find(p => p.id === e.dataset.pres); if (u) e.innerHTML = presTxt(u); }); }
setInterval(() => presenca().catch(() => {}), 60000);
document.addEventListener("visibilitychange", () => presenca().catch(() => {}));
// página que ficou aberta: ao voltar para ela, busca imóveis mudados e avisa se o sistema foi atualizado
let tNova = Date.now(); const ocupado = () => $("#dg").open || document.activeElement?.matches("input,textarea,select");
async function renova() {
  if (document.hidden || !EU || Date.now() - tNova < 60000) return; tNova = Date.now();
  if (pg === "imoveis" && !ocupado()) { await carregar("imoveis"); if (pg === "imoveis" && !ocupado()) draw(); }
  const v = t => t.match(/app\.js\?v=(\w+)/)?.[1], nova = v(await (await fetch(location.pathname, { cache: "no-store" })).text()), atual = v($("script[src*='app.js']").src);
  if (nova && nova !== atual && !$("#nova")) document.body.insertAdjacentHTML("beforeend", `<div id="nova" role="status">O sistema foi atualizado. ${bt("recarrega", "Atualizar agora", "", "s p")}</div>`);
}
document.addEventListener("visibilitychange", () => renova().catch(() => {})); setInterval(() => renova().catch(() => {}), 300000);
V.usuarios = () => topo("Usuários", bt("usNovo", "Novo usuário", "", "p")) + `<section class="pn">${tbl(["Nome", "Agora", "E-mail", "Perfil", "Acessos", "Conta", ""], D.profiles.map(u => [`<b>${esc(u.nome)}</b>`, `<span data-pres="${u.id}">${presTxt(u)}</span>`, esc(u.email), { admin: "Administrador", corretor: "Corretor", financeiro: "Financeiro" }[u.perfil], u.perfil === "admin" ? "Tudo" : u.permissoes.map(p => AREAS.find(a => a[0] === p)?.[1]).filter(Boolean).join(", ") + (u.so_proprios ? "<br><span class='mut'>Só os próprios clientes</span>" : ""), tag(u.ativo ? "Liberada" : "Bloqueada", u.ativo ? "ok" : "bad"), u.id === EU.id ? "<span class='mut'>Você</span>" : `<div class="row">${bt("usEd", "Editar", u.id, "s")}${bt("usDel", "Excluir", u.id, "s d")}</div>`]))}</section><p class="mut">"Online" é quem está com o sistema aberto na tela. Atualiza sozinho a cada minuto. Contas criadas por cadastro próprio entram bloqueadas até um administrador liberar aqui.</p>`;
const fUs = (u = {}) => form(u.id ? "Editar usuário" : "Novo usuário", "us", `<input type="hidden" name="id" value="${esc(u.id || "")}">${F("Nome", "nome", u.nome, "required maxlength=80", "w2")}${u.id ? `<label class="w2">E-mail<input value="${esc(u.email)}" disabled></label>` : F("E-mail", "email", "", "type=email required", "w2")}
  ${FS("Perfil", "perfil", opt([["corretor", "Corretor"], ["financeiro", "Financeiro"], ...(EU.perfil === "admin" ? [["admin", "Administrador"]] : [])], u.perfil || "corretor"), "w2")}${F(u.id ? "Nova senha provisória (opcional)" : "Senha provisória", "senha", "", `type=text minlength=8 autocomplete=off ${u.id ? "" : "required"}`, "w2")}
  <div class="w"><span class="mut">Acessos</span><div class="row" style="gap:16px;margin-top:4px">${AREAS.filter(a => pode(a[0])).map(a => `<label class="ck"><input type="checkbox" name="permissoes" value="${a[0]}" ${(u.permissoes || PADRAO[u.perfil || "corretor"]).includes(a[0]) ? "checked" : ""}>${a[1]}</label>`).join("")}</div></div>
  <div class="w2">${FC("Ver só os próprios clientes", "so_proprios", u.so_proprios)}</div>${u.id ? `<div class="w2">${FC("Acesso ativo", "ativo", u.ativo)}</div>` : ""}<p class="w mut">Quem usa o Financeiro também precisa de Clientes, Imóveis e Contratos para ver nomes e endereços.</p><p class="w mut">Passe a senha provisória à pessoa. Ela pode trocar em "Trocar senha", no menu.</p>`);

// ---------- ações ----------
const fn = async (nome, body) => { const { data, error } = await sb.functions.invoke(nome, { body }); if (error) { let m = error.message; try { m = (await error.context.json()).erro || m; } catch {} throw new Error(m); } if (data?.erro) throw new Error(data.erro); return data; };
const A = {
  menuMin() { poeMenu(!recolhido()); }, grupo(k) { if (recolhido()) poeMenu(false); const g = MENU.find(x => x[0] === k), it = g[2].filter(x => !x[2] || pode(x[2])), on = it.some(x => x[0] === pg), op = aberto === null ? on : aberto === k; if (!on && !op) { aberto = k; if (cel()) return moldura2(); location.hash = it[0][0]; return; } aberto = op ? "" : k; moldura2(); },
  fecha, go(k) { if (k.startsWith("rel-")) { st.rel = k.slice(4); location.hash = "relatorios"; if (pg === "relatorios") draw(); } else location.hash = k; },
  async sair() { limpar(); telaLogin(); await sb.auth.signOut(); },
  senha() { form("Trocar senha", "senha", F("Nova senha", "s1", "", "type=password minlength=8 required autocomplete=new-password", "w2") + F("Repita a senha", "s2", "", "type=password minlength=8 required autocomplete=new-password", "w2")); },
  cliNovo() { fCli({ papeis: [] }); }, cliEd(id) { fCli(cli(id)); }, cliVer(id) { verCli(id); },
  imNovo() { fIm({}); },
  imFotos(id) { const i = imv(id), ed = podeFoto(i); CTXIM = { id, aba: "imFotos" }; dlg(`<div class="in"><div class="row sp"><h2 style="margin:0">Fotos de ${esc(i.codigo)}</h2>${bt("fecha", "Fechar")}</div><p class="mut" style="margin:6px 0 14px">${esc(i.titulo || endImv(i))}</p>${ed ? `<label class="mut" style="display:block;margin-bottom:16px">Adicionar fotos (pode escolher várias)<input type="file" id="fotosNovas" data-im="${id}" accept="image/*" multiple></label>` : ""}<div class="row" style="align-items:flex-start;gap:12px">${(i.fotos || []).map((f, k) => `<div><a href="${esc(fotoUrl(f))}" target="_blank" rel="noopener"><img src="${esc(fotoUrl(f))}" alt="Foto ${k + 1} de ${esc(i.codigo)}" style="width:170px;height:128px;object-fit:cover;border-radius:8px;display:block"></a><div class="row" style="margin-top:6px">${k ? (ed ? bt("fotoCapa", "Usar como capa", id + "|" + f, "s") : "") : tag("Capa", "ok")}${ed ? bt("fotoDel", "Remover", id + "|" + f, "s d") : ""}</div></div>`).join("") || `<p class="mut">Nenhuma foto ainda.</p>`}</div>
    <h3 style="margin-top:22px">Vídeos</h3>${ed ? `<label class="mut" style="display:block;margin-bottom:16px">Adicionar vídeo (MP4 ou MOV, até 50 MB)<input type="file" id="videoNovo" data-im="${id}" accept="video/mp4,video/quicktime,video/webm"></label>` : ""}<div class="row" style="align-items:flex-start;gap:12px">${(i.videos || []).map(f => `<div><video controls playsinline preload="metadata" src="${esc(videoUrl(f))}#t=0.5" class="vim"></video>${ed ? `<div class="row" style="margin-top:6px">${bt("videoDel", "Remover", id + "|" + f, "s d")}</div>` : ""}</div>`).join("") || `<p class="mut">Nenhum vídeo ainda.</p>`}</div></div>`); },
  async videoDel(k) { if (!confirm("Remover este vídeo do cadastro?")) return; const [id, x] = k.split("|"); await upd("imoveis", id, { videos: imv(id).videos.filter(f => f !== x) }); await sb.storage.from("videos").remove([x]); await carregar("imoveis"); draw(); A.imFotos(id); toast("Vídeo removido"); },
  async fotoCapa(k) { const [id, x] = k.split("|"); await upd("imoveis", id, { fotos: [x, ...imv(id).fotos.filter(f => f !== x)] }); await carregar("imoveis"); draw(); A.imFotos(id); },
  async fotoDel(k) { const [id, x] = k.split("|"); await upd("imoveis", id, { fotos: imv(id).fotos.filter(f => f !== x) }); await sb.storage.from("imoveis").remove([x]); await carregar("imoveis"); draw(); A.imFotos(id); toast("Foto removida"); },
  imImp() { form("Importar imóveis", "imimp", `<p class="w mut">Escolha o arquivo .json preparado pela Criar Araújo. Os imóveis entram como "Incompleto". Os que já foram importados não se repetem.</p><label class="w">Arquivo<input type="file" name="arq" id="f-arq" accept=".json" required></label>`, "Importar"); }, imEd(id) { CTXIM = { id, aba: "imEd" }; fIm(imv(id)); }, rendaIm(id) { compativeis(id); },
  ctNovo() { fCt({}); }, ctEd(id) { fCt(ctr(id)); }, reaj(id) { fReaj(id); },
  rendaDe(id) { rsel = { c: id, i: "", f: "", e: "" }; fecha(); location.hash = "renda"; if (pg === "renda") draw(); },
  rendaPar(k) { QB.aba = "cadastrado"; const [c, i] = k.split("|"); rsel = { c, i, f: "", e: "" }; fecha(); location.hash = "renda"; if (pg === "renda") draw(); },
  async rendaSalva() { const c = cli(rsel.c), i = imv(rsel.i), f = cli(rsel.f), r = analisar(c, i, f, rsel.e === "" ? undefined : N(rsel.e)); await ins("analises_renda", { cliente_id: c.id, imovel_id: i.id, fiador_id: f?.id || null, resultado: r.resultado, detalhes: { itens: r.itens, resumo: r.resumo, regras: { ...CFG } } }); await carregar("analises_renda"); toast("Análise registrada no cadastro do cliente"); },
  async gerar() { const n = await q(sb.rpc("gerar_alugueis", { p_comp: st.comp })); await carregar("alugueis"); draw(); toast(n ? `${n} aluguel(is) gerado(s)` : "Nenhum aluguel novo: o mês já estava gerado"); },
  baixa(id) { fBaixa(D.alugueis.find(a => a.id === id)); },
  alEd(id) { const a = D.alugueis.find(a => a.id === id); form("Editar aluguel", "al", `<input type="hidden" name="id" value="${a.id}">${avisoCob("aluguel_id", a.id)}${F("Vencimento", "vencimento", a.vencimento, "type=date required")}${F("Valor (R$)", "valor", a.valor, "type=number min=0 step=0.01 required")}${FS("Situação", "status", opt(["Aberto", "Pago", "Cancelado"], a.status))}${F("Pago em", "pago_em", a.pago_em, "type=date")}${F("Valor pago (R$)", "valor_pago", a.valor_pago, "type=number min=0 step=0.01")}${FS("Forma", "forma", opt(["Pix", "Boleto", "Transferência", "Dinheiro", "Cartão", "Caução"], a.forma, "—"))}${a.repassado_em ? FC(`Repassado em ${dt(a.repassado_em)} (desmarque para desfazer)`, "rep", true) : ""}<label class="w">Observações<textarea name="observacoes">${esc(a.observacoes || "")}</textarea></label>`); },
  zap(id) { const a = D.alugueis.find(a => a.id === id), k = ctr(a.contrato_id), c = cli(k?.locatario_id), e = encargos(a), n = soDig(c?.whatsapp || c?.telefone); if (!n) return toast("O inquilino não tem WhatsApp no cadastro"); const m = `Olá, ${c.nome.split(" ")[0]}! O aluguel com vencimento em ${dt(a.vencimento)} está em aberto. Valor atualizado: ${R(e.total)}. Se já pagou, pode desconsiderar. ${CFG.nome}`; window.open(`https://wa.me/55${n.replace(/^55/, "")}?text=${encodeURIComponent(m)}`, "_blank", "noopener"); },
  prNova() { fPr({ status: "Aberta" }); }, prEd(id) { fPr(D.promissorias.find(p => p.id === id)); },
  prPaga(id) { fPrB(D.promissorias.find(p => p.id === id)); },
  async reajCan(id) { await q(sb.rpc("cancelar_reajuste", { p_id: id })); await recarregar("reajustes", "alugueis"); draw(); toast("Agendamento cancelado"); },
  cobNova() { fCob({}); },
  cobAl(id) { const a = D.alugueis.find(a => a.id === id), k = ctr(a.contrato_id), e = encargos(a); if (cobAtiva("aluguel_id", id)) return A.go("cobrancas"); fCob({ enc: e.dias > 0, aluguel_id: id, cliente_id: k?.locatario_id, descricao: `Aluguel ${mesNome(a.competencia)} - ${imv(k?.imovel_id)?.codigo || ""}${e.dias ? " (com encargos)" : ""}`, valor: e.total, vencimento: a.vencimento >= hoje() ? a.vencimento : addD(hoje(), 2) }); },
  cobPr(id) { const p = D.promissorias.find(p => p.id === id), c = p.devedor_id || D.clientes.find(c => nrm(c.nome) === nrm(p.devedor))?.id; if (cobAtiva("promissoria_id", id)) return A.go("cobrancas"); fCob({ promissoria_id: id, cliente_id: c, descricao: `Nota promissória ${p.numero || ""}/${p.total || ""}`, valor: p.valor, vencimento: p.vencimento >= hoje() ? p.vencimento : addD(hoje(), 2) }); },
  async cobReg(id) { toast("Registrando no banco…"); try { await fn("cobranca", { id }); toast("Cobrança registrada"); } catch (e) { err(e); } await carregar("cobrancas"); if (pg === "cobrancas") draw(); },
  async cobCan(id) { try { await fn("cobranca", { id, acao: "cancelar" }); toast("Cobrança cancelada"); } catch (e) { err(e); } await carregar("cobrancas"); draw(); },
  async cobCod(id) { const c = D.cobrancas.find(c => c.id === id); try { await navigator.clipboard.writeText(c.linha_digitavel || c.pix_copia_cola); toast("Código copiado"); } catch { dlg(`<div class="in"><h2>Código</h2><p style="overflow-wrap:anywhere">${esc(c.linha_digitavel || c.pix_copia_cola)}</p>${bt("fecha", "Fechar")}</div>`); } },
  rel(k) { st.rel = k; draw(); }, print() { window.print(); }, csv,
  usNovo() { fUs({}); }, usEd(id) { fUs(usr(id)); },
  usDel(id) { const u = usr(id); dlg(`<div class="in"><h2>Excluir ${esc(u.nome)}?</h2><p>A pessoa perde o acesso na hora. Os cadastros que ela fez continuam no sistema.</p><div class="row" style="margin-top:16px">${bt("usDel2", "Excluir", id, "d")}${bt("fecha", "Cancelar")}</div></div>`); },
  async usDel2(id) { await fn("usuarios", { acao: "excluir", id }); fecha(); await carregar("profiles"); draw(); toast("Usuário excluído"); },
};
const nums = (o, ks) => { ks.forEach(k => { if (k in o) o[k] = o[k] === "" ? null : Number(o[k]); }); return o; };
const nulos = o => { for (const k in o) if (o[k] === "") o[k] = null; return o; };
const FM = {
  async cli(o, fd) { const doLead = o.lead_id; delete o.lead_id; o.papeis = fd.getAll("papeis"); o.aceita_whatsapp = !!o.aceita_whatsapp; o.renda_comprovada = !!o.renda_comprovada; nums(o, ["renda_mensal", "outras_rendas", "conjuge_renda"]); ["renda_mensal", "outras_rendas", "conjuge_renda"].forEach(k => o[k] ??= 0); const id = o.id; delete o.id; nulos(o);
    if (o.cpf_cnpj) { if (!docOk(o.cpf_cnpj)) throw new Error("CPF ou CNPJ inválido. Confira os números"); o.cpf_cnpj = docF(o.cpf_cnpj); }
    if (o.conjuge_cpf && !docOk(o.conjuge_cpf)) throw new Error("CPF do cônjuge inválido");
    if (o.cpf_cnpj && D.clientes.some(c => c.id !== id && docN(c.cpf_cnpj) === docN(o.cpf_cnpj))) throw new Error("Já existe um cliente com esse CPF ou CNPJ");
    const nc = id ? await upd("clientes", id, o) : await ins("clientes", o); if (doLead) { await upd("leads", doLead, { cliente_id: nc.id }); await carregar("leads"); } await carregar("clientes"); fecha(); draw(); toast("Cliente salvo"); },
  async im(o) { o.publicar = !!o.publicar; nums(o, ["valor", "condominio", "iptu_anual", "area", "area_construida", "quartos", "suites", "banheiros", "vagas"]); const id = o.id; delete o.id; nulos(o); o.valor ??= 0; o.endereco ??= ""; o.condominio ??= 0; o.iptu_anual ??= 0;
    if (o.status !== "Incompleto" && o.status !== "Inativo" && (!o.endereco || !o.valor)) throw new Error('Informe a rua e o valor, ou deixe o status como "Incompleto"');
    const pronto = o.status === "Incompleto" && !faltaImv(o).length; if (pronto) o.status = "Disponível"; id ? await upd("imoveis", id, o) : await ins("imoveis", o); await carregar("imoveis"); const ficha = $("#dg").dataset.im; fecha(); draw(); if (ficha) A.imVer(ficha); toast(pronto ? "Cadastro completo: imóvel disponível" : "Imóvel salvo"); },
  async imimp(o) {
    const COL = ["origem_url", "anunciado_em", "finalidade", "tipo", "endereco", "numero", "complemento", "bairro", "cidade", "cep", "area", "area_construida", "quartos", "suites", "banheiros", "vagas", "valor", "condominio", "iptu_anual", "titulo", "descricao", "observacoes"];
    let L; try { L = JSON.parse(await o.arq.text()); } catch { throw new Error("Não consegui ler o arquivo"); }
    if (!Array.isArray(L) || !L.length || L.length > 2000) throw new Error("O arquivo não tem uma lista de imóveis");
    await carregar("imoveis"); const ja = new Set(D.imoveis.map(i => i.origem_url).filter(Boolean));
    const N1 = L.filter(x => !x.origem_url || !ja.has(x.origem_url)).map(x => ({ ...Object.fromEntries(COL.map(c => [c, x[c] ?? null])), endereco: x.endereco || "", cidade: x.cidade || "Campinas", valor: x.valor || 0, condominio: x.condominio || 0, iptu_anual: x.iptu_anual || 0, status: "Incompleto" }));
    if (N1.length) await q(sb.from("imoveis").insert(N1));
    await carregar("imoveis"); fecha(); draw(); toast(`${N1.length} imóvel(is) importado(s)` + (L.length > N1.length ? `, ${L.length - N1.length} já existia(m)` : "")); },
  async ct(o) { nums(o, ["valor", "prazo_meses", "dia_vencimento", "taxa_adm_pct", "taxa_adm_valor"]); const id = o.id, antes = id ? ctr(id) : null; delete o.id; nulos(o);
    if (!o.imovel_id) throw new Error("Escolha o imóvel"); if (o.tipo !== "Administração" && !o.locatario_id) throw new Error("Escolha o inquilino ou comprador");
    const locado = im => D.contratos.some(k => k.id !== id && k.imovel_id === im && k.tipo === "Locação" && k.status === "Ativo");
    if (o.tipo === "Locação" && o.status === "Ativo" && locado(o.imovel_id)) throw new Error("Este imóvel já tem um contrato de locação ativo");
    if (id && agendado(id) && N(antes.valor) !== o.valor) throw new Error("Há um reajuste agendado. Cancele em Reajustes antes de mudar o valor");
    if (!o.proprietario_id) o.proprietario_id = imv(o.imovel_id)?.proprietario_id || null;
    id ? await upd("contratos", id, o) : await ins("contratos", o);
    let msg = "Contrato salvo";
    if (pode("imoveis")) {
      const st1 = async (im, de, para) => { const i = imv(im); if (i && i.status === de) await upd("imoveis", im, { status: para }); };
      if (o.status === "Ativo" && o.tipo !== "Administração") await st1(o.imovel_id, "Disponível", o.tipo === "Venda" ? "Vendido" : "Alugado");
      if (antes?.tipo === "Locação" && antes.status === "Ativo" && (o.status !== "Ativo" || o.tipo !== "Locação" || o.imovel_id !== antes.imovel_id) && !locado(antes.imovel_id)) { await st1(antes.imovel_id, "Alugado", "Disponível"); msg += ". Imóvel disponível de novo"; }
    }
    if (antes?.status === "Ativo" && o.status === "Encerrado") { const n = D.alugueis.filter(a => a.contrato_id === id && a.status === "Aberto").length; if (n) msg += `. Atenção: ${n} aluguel(is) ainda em aberto`; }
    await recarregar("contratos", "imoveis", "leads"); fecha(); draw(); toast(msg); },
  async reaj(o) { const v = await q(sb.rpc("aplicar_reajuste", { p_contrato: o.id, p_pct: Number(o.pct), p_data: o.data })); await recarregar("contratos", "reajustes", "alugueis"); fecha(); draw(); const n = D.alugueis.filter(a => a.contrato_id === o.id && a.status === "Aberto" && a.vencimento >= o.data && cobAtiva("aluguel_id", a.id)).length; toast((o.data > hoje() ? `Agendado: ${R(v)} a partir de ${dt(o.data)}` : "Novo aluguel: " + R(v)) + (n ? `. ${n} aluguel(is) com boleto ativo não mudou` : "")); },
  async baixa(o) { await soltar("aluguel_id", o.id); await upd("alugueis", o.id, { status: "Pago", pago_em: o.pago_em, valor_pago: Number(o.valor_pago), forma: o.forma, observacoes: o.observacoes || null }); await carregar("alugueis"); fecha(); draw(); toast("Baixa registrada"); },
  async al(o) { const id = o.id, a = D.alugueis.find(x => x.id === id); delete o.id; nums(o, ["valor", "valor_pago"]); nulos(o);
    if (o.status === "Pago") { o.pago_em ??= hoje(); o.valor_pago ??= o.valor; } else o.pago_em = o.valor_pago = o.forma = null;
    const manter = a.repassado_em && o.rep && o.status === "Pago"; delete o.rep;
    if (manter && o.valor_pago !== N(a.valor_pago ?? a.valor)) throw new Error("O repasse já foi feito com outro valor. Desmarque o repasse antes de mudar");
    if (!manter) o.repassado_em = o.valor_repasse = null;
    if (o.status !== a.status || o.valor !== N(a.valor) || o.vencimento !== a.vencimento) await soltar("aluguel_id", id);
    await upd("alugueis", id, o); await recarregar("alugueis", "despesas"); fecha(); draw(); toast("Aluguel salvo"); },
  async prb(o) { await soltar("promissoria_id", o.id); await upd("promissorias", o.id, { status: "Paga", pago_em: o.pago_em }); await carregar("promissorias"); fecha(); draw(); toast("Promissória paga"); },
  async pr(o) { nums(o, ["valor", "numero", "total", "gerar"]); const id = o.id, n = o.gerar || 1; delete o.id; delete o.gerar; nulos(o); o.devedor_id = D.clientes.find(c => nrm(c.nome) === nrm(o.devedor))?.id || null; o.credor_id = D.clientes.find(c => nrm(c.nome) === nrm(o.credor))?.id || null; if (o.status === "Paga") o.pago_em ??= hoje(); else o.pago_em = null;
    if (n > 1) {
      if (!o.vencimento) throw new Error("Informe o 1º vencimento"); if (o.status !== "Aberta") throw new Error("Para criar várias parcelas, deixe a situação como Aberta");
      o.numero ??= 1; o.total ??= o.numero + n - 1; if (o.numero + n - 1 > o.total) throw new Error("O total de parcelas é menor que a última parcela a criar");
      const grupo = crypto.randomUUID(); await q(sb.from("promissorias").insert(Array.from({ length: n }, (_, i) => ({ ...o, grupo, numero: o.numero + i, vencimento: addM(o.vencimento, i) }))));
    } else if (id) { const a = D.promissorias.find(p => p.id === id); if (o.status !== a.status || o.valor !== N(a.valor) || o.vencimento !== a.vencimento) await soltar("promissoria_id", id); await upd("promissorias", id, o); } else await ins("promissorias", o);
    await carregar("promissorias"); fecha(); draw(); toast(n > 1 ? `${n} parcelas criadas` : "Promissória salva"); },
  async cob(o) { if (!o.cliente_id) throw new Error("Escolha o cliente"); nums(o, ["valor"]); nulos(o); const c = await ins("cobrancas", o); fecha(); await carregar("cobrancas"); location.hash = "cobrancas"; if (pg === "cobrancas") draw(); await A.cobReg(c.id); },
  async cfg(o, fd) { ["renda_inclui_encargos", "renda_conjunta"].forEach(k => o[k] = !!o[k]); nums(o, ["multa_pct", "juros_mes_pct", "com_aluguel_imob", "com_aluguel_corretor", "com_venda_imob", "com_venda_corretor", "renda_mult", "renda_fiador_mult", "fin_entrada_min_pct", "fin_comprometimento_pct", "fin_juros_ano", "fin_prazo_anos", "tolerancia_pct"]); nulos(o); await upd("config", 1, o); await carregar("config"); draw(); toast("Configurações salvas"); },
  async us(o, fd) { const b = { nome: o.nome, perfil: o.perfil, permissoes: fd.getAll("permissoes"), so_proprios: !!o.so_proprios }; if (o.id) await fn("usuarios", { acao: "alterar", id: o.id, ...b, ativo: !!o.ativo, senha: o.senha || undefined }); else await fn("usuarios", { acao: "criar", email: o.email, senha: o.senha, ...b }); fecha(); await carregar("profiles"); draw(); toast("Usuário salvo"); },
  async senha(o) { if (o.s1 !== o.s2) throw new Error("As senhas não conferem"); const { error } = await sb.auth.updateUser({ password: o.s1 }); if (error) throw error; fecha(); toast("Senha alterada"); },
};

// ---------- eventos ----------
document.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (!b) return; const f = A[b.dataset.a]; if (f) Promise.resolve(f(b.dataset.i)).catch(err); });
document.addEventListener("submit", e => { const f = e.target.dataset.f; if (!f) return; e.preventDefault(); const fd = new FormData(e.target), bt0 = e.target.querySelector("button.p"); if (bt0) bt0.disabled = true; Promise.resolve(FM[f](Object.fromEntries(fd), fd)).catch(err).finally(() => { if (bt0) bt0.disabled = false; }); });
let tb;
document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "busca") { st.busca = t.value; clearTimeout(tb); tb = setTimeout(() => { const a = $("#busca"); if (!EU || !a) return; const p = a.selectionStart, foco = document.activeElement === a; draw(); if (foco) { const n = $("#busca"); n.focus(); n.setSelectionRange(p, p); } }, 200); }
  if (t.id === "f-pct") { const k = ctr($("#dg [name=id]").value); $("#prev").textContent = t.value !== "" ? `Novo aluguel: ${R(Math.round(k.valor * (1 + Number(t.value) / 100) * 100) / 100)}` : ""; }
  if (t.id === "f-re") { rsel.e = t.value; }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "fotosNovas" && t.files.length) novasFotos(t).catch(err);
  if (t.id === "videoNovo" && t.files.length) novoVideo(t).catch(err);
  if (t.id === "papel") { st.papel = t.value; draw(); }
  if (t.id === "ordem") { st.ordem = t.value; draw(); }
  if (t.id === "comp" && t.value) { st.comp = t.value + "-01"; st.relDe = st.comp; st.relAte = addD(addM(st.comp, 1), -1); draw(); }
  if (t.id === "relDe" || t.id === "relAte") { st[t.id] = t.value; draw(); }
  if (t.id === "f-rc") { rsel.c = t.value; draw(); } if (t.id === "f-ri") { rsel.i = t.value; rsel.e = ""; draw(); } if (t.id === "f-rf") { rsel.f = t.value; draw(); } if (t.id === "f-re") { draw(); }
  if (t.id === "f-perfil" && t.form?.dataset.f === "us") document.querySelectorAll("#dg [name=permissoes]").forEach(c => c.checked = PADRAO[t.value].includes(c.value));
  if (t.id === "f-imovel_id" && t.form?.dataset.f === "ct") { const i = imv(t.value), p = $("#f-proprietario_id"), v = $("#f-valor"); if (i && p && !p.value) p.value = i.proprietario_id || ""; if (i && v && !v.value) v.value = i.valor; }
});
addEventListener("hashchange", () => { menuCel = true; clearTimeout(tb); aberto = null; st.busca = ""; st.papel = ""; fecha(); if (EU) { draw(); scrollTo(0, 0); if (pg === "imoveis") carregar("imoveis").then(() => { if (pg === "imoveis" && !ocupado()) draw(); }).catch(() => {}); } });

// ---------- entrada ----------
function limpar() { // nada da sessão anterior fica na memória nem na tela
  EU = null; CFG = {}; [...T, "conversas"].forEach(t => D[t] = []); FOLHA = null; IMP = null; VST = null; CIT = []; MS = []; TS = []; PRES = {}; cvSel = ""; stW = null; prev = null; NP = null; APS = []; nCarr = false; sim = { im: "", v: "", e: "", a: "", j: "" }; st = st0(); rsel = { c: "", i: "", f: "", e: "" }; QB = qb0(); RELDATA = null; aberto = null; clearTimeout(tb); fecha(); $("#dg").innerHTML = ""; $("#to").textContent = ""; history.replaceState(null, "", location.pathname);
}
function telaLogin(msg = "") {
  $("#raiz").innerHTML = `<div class="lg"><img src="logo.png" alt="JM Imóveis"><form data-f="login"><h1 style="font-size:24px">Entrar no sistema</h1>${msg ? `<p class="bad">${esc(msg)}</p>` : ""}<label class="mut">E-mail<input name="email" type="email" required autocomplete="username"></label><label class="mut">Senha<input name="senha" type="password" required autocomplete="current-password"></label><button class="bt p">Entrar</button><button type="button" class="bt" data-a="esqueci">Esqueci a senha</button></form></div>`;
}
FM.login = async o => { const { error } = await sb.auth.signInWithPassword({ email: o.email, password: o.senha }); if (error) return telaLogin(/invalid/i.test(error.message) ? "E-mail ou senha incorretos." : error.message); inicio(); };
A.esqueci = async () => { const e = document.querySelector("[name=email]")?.value; if (!e) return toast("Digite seu e-mail primeiro"); await sb.auth.resetPasswordForEmail(e, { redirectTo: location.origin + location.pathname }); toast("Se o e-mail existir, enviamos um link para criar nova senha"); };
async function inicio() {
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return telaLogin();
    if (/type=recovery/.test(location.hash)) { location.hash = ""; }
    const { data: p } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
    if (!p || !p.ativo) { await sb.auth.signOut(); return telaLogin("Seu acesso ainda não foi liberado. Fale com o administrador."); }
    EU = p; $("#raiz").innerHTML = `<p class="vazio">Carregando dados…</p>`;
    if (pode("contratos") || pode("financeiro")) await sb.rpc("efetivar_reajustes");
    await Promise.all([recarregar(), carregarConv(), presenca().catch(() => {})]); if (EU) draw();
  } catch (e) { err(e); telaLogin("Não foi possível conectar. Tente de novo."); }
}
sb.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT" && EU) { limpar(); telaLogin("Sua sessão terminou. Entre de novo."); } if (ev === "PASSWORD_RECOVERY") setTimeout(() => A.senha(), 300); });
