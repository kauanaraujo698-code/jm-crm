// Cria, altera e remove usuários do sistema. Só quem tem permissão "usuarios" pode chamar.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const PERFIS = ["admin", "corretor", "financeiro"];
const AREAS = ["clientes", "imoveis", "contratos", "financeiro", "relatorios", "config", "usuarios"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const adm = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const tk = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: u } = await adm.auth.getUser(tk);
    if (!u?.user) return json({ erro: "Sessão inválida" }, 401);
    const { data: eu } = await adm.from("profiles").select("*").eq("id", u.user.id).single();
    if (!eu?.ativo || !(eu.perfil === "admin" || eu.permissoes.includes("usuarios"))) return json({ erro: "Sem permissão" }, 403);

    const b = await req.json();
    const limpa = (x: any) => ({
      nome: String(x.nome || "").trim().slice(0, 80),
      perfil: PERFIS.includes(x.perfil) ? x.perfil : "corretor",
      permissoes: (Array.isArray(x.permissoes) ? x.permissoes : []).filter((p: string) => AREAS.includes(p)),
      so_proprios: !!x.so_proprios,
    });

    // quem não é administrador só concede acessos que também tem
    const excede = (p: any) => eu.perfil !== "admin" && (p.permissoes.some((x: string) => !eu.permissoes.includes(x)) || (eu.so_proprios && !p.so_proprios));

    if (b.acao === "criar") {
      const p = limpa(b);
      const email = String(b.email || "").trim().toLowerCase();
      if (!p.nome || !/^\S+@\S+\.\S+$/.test(email)) return json({ erro: "Informe nome e e-mail válidos" }, 400);
      if (String(b.senha || "").length < 8) return json({ erro: "A senha provisória precisa de 8 caracteres ou mais" }, 400);
      if (p.perfil === "admin" && eu.perfil !== "admin") return json({ erro: "Só um administrador cria outro administrador" }, 403);
      if (excede(p)) return json({ erro: "Você só pode dar acessos que também tem" }, 403);
      const { data, error } = await adm.auth.admin.createUser({
        email, password: b.senha, email_confirm: true,
        user_metadata: { nome: p.nome }, app_metadata: { ...p },
      });
      if (error) return json({ erro: error.message.includes("already") ? "Já existe um usuário com esse e-mail" : error.message }, 400);
      const { error: e2 } = await adm.from("profiles").update({ ...p, ativo: true }).eq("id", data.user.id);
      if (e2) return json({ erro: "O usuário foi criado, mas os acessos não foram salvos. Edite o usuário." }, 500);
      return json({ ok: true, id: data.user.id });
    }

    if (b.acao === "alterar" || b.acao === "excluir") {
      if (b.id === eu.id) return json({ erro: "Você não pode alterar ou excluir o próprio acesso aqui" }, 400);
      const { data: alvo } = await adm.from("profiles").select("*").eq("id", b.id).single();
      if (!alvo) return json({ erro: "Usuário não encontrado" }, 404);
      if (alvo.perfil === "admin" && eu.perfil !== "admin") return json({ erro: "Só um administrador altera outro administrador" }, 403);
      if (excede(alvo)) return json({ erro: "Este usuário tem mais acessos que você. Peça a um administrador." }, 403);
      if (b.acao === "excluir") {
        const { error } = await adm.auth.admin.deleteUser(b.id);
        if (error) return json({ erro: error.message }, 400);
        return json({ ok: true });
      }
      const p = limpa(b);
      if (p.perfil === "admin" && eu.perfil !== "admin") return json({ erro: "Só um administrador cria outro administrador" }, 403);
      if (excede(p)) return json({ erro: "Você só pode dar acessos que também tem" }, 403);
      if (!p.nome) return json({ erro: "Informe o nome" }, 400);
      if (b.senha && String(b.senha).length < 8) return json({ erro: "A senha provisória precisa de 8 caracteres ou mais" }, 400);
      const { error: e1 } = await adm.from("profiles").update({ ...p, ativo: !!b.ativo }).eq("id", b.id);
      if (e1) return json({ erro: e1.message }, 400);
      const { error: e2 } = await adm.auth.admin.updateUserById(b.id, { ban_duration: b.ativo ? "none" : "876000h", ...(b.senha ? { password: b.senha } : {}) });
      if (e2) return json({ erro: e2.message }, 400);
      return json({ ok: true });
    }
    return json({ erro: "Ação desconhecida" }, 400);
  } catch (e) {
    return json({ erro: String((e as Error).message || e) }, 500);
  }
});
