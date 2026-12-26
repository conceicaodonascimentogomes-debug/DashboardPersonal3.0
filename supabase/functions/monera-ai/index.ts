import { createClient } from "npm:@supabase/supabase-js@2.116.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

const outputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    reply: { type: "string" },
    action: {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["none", "add_transaction", "add_goal"] },
        name: { type: ["string", "null"] },
        direction: { type: "string", enum: ["none", "income", "expense"] },
        amount: { type: ["number", "null"] },
        category: { type: ["string", "null"] },
        date: { type: ["string", "null"] },
        status: { type: "string", enum: ["none", "paid", "received", "pending"] },
        target: { type: ["number", "null"] },
        current: { type: ["number", "null"] },
        deadline: { type: ["string", "null"] },
        description: { type: ["string", "null"] },
      },
      required: ["kind", "name", "direction", "amount", "category", "date", "status", "target", "current", "deadline", "description"],
    },
  },
  required: ["reply", "action"],
};

function moneyNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function currentBrazilMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  return year + "-" + month;
}

function buildFinancialContext(raw: unknown, accounts: unknown[] = []) {
  let state: Record<string, any> = {};
  try {
    state = typeof raw === "string" ? JSON.parse(raw) : (raw && typeof raw === "object" ? raw as Record<string, any> : {});
  } catch {
    state = {};
  }

  const tx = Array.isArray(state.tx) ? state.tx.filter((x: any) => x && typeof x === "object") : [];
  const month = currentBrazilMonth();
  let income = 0, expenses = 0, balance = 0;
  const categories = new Map<string, number>();

  for (const t of tx) {
    const value = moneyNumber(t.val);
    const isIncome = t.type === "in";
    const settled = t.status === (isIncome ? "Recebido" : "Pago");
    if (!settled || t.status === "Cancelada / Erro") continue;
    if (t.pay !== "Cartão de crédito") balance += isIncome ? value : -value;
    if (t.transfer || t.bill) continue;
    if (isIncome) {
      if (t.isRefund) expenses -= value;
      else income += value;
    } else {
      if (t.isRefund) income -= value;
      else {
        expenses += value;
        if (String(t.date || "").startsWith(month)) {
          const cat = String(t.cat || "Outros").slice(0, 50);
          categories.set(cat, (categories.get(cat) || 0) + value);
        }
      }
    }
  }

  const recentTransactions = [...tx]
    .sort((a: any, b: any) => String(b.date || "").localeCompare(String(a.date || "")))
    .slice(0, 100)
    .map((t: any) => ({
      date: String(t.date || ""),
      type: t.type === "in" ? "receita" : "despesa",
      name: String(t.name || "").slice(0, 80),
      category: String(t.cat || "Outros").slice(0, 50),
      amount: moneyNumber(t.val),
      status: String(t.status || ""),
      paymentMethod: String(t.pay || ""),
      refund: t.isRefund === true,
      internalTransfer: t.transfer === true,
      cardBill: t.bill === true,
    }));

  const safeRows = (key: string, fields: string[]) =>
    (Array.isArray(state[key]) ? state[key] : []).slice(0, 80).map((row: any) => {
      const result: Record<string, unknown> = {};
      for (const field of fields) {
        const value = row?.[field];
        if (typeof value === "number") result[field] = moneyNumber(value);
        else if (typeof value === "string" || typeof value === "boolean") result[field] = value;
      }
      return result;
    });

  return {
    referenceMonth: month,
    totals: {
      allTimeIncome: Math.round(income * 100) / 100,
      allTimeExpenses: Math.round(expenses * 100) / 100,
      allTimeNet: Math.round((income - expenses) * 100) / 100,
      calculatedBalance: Math.round(balance * 100) / 100,
      registeredTransactions: tx.length,
    },
    currentMonthExpenseByCategory: [...categories.entries()]
      .map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 }))
      .sort((a, b) => b.amount - a.amount),
    recentTransactions,
    financialAccounts: accounts.map((account: any) => ({
      name: String(account.name || "").slice(0, 80),
      institution: String(account.institution || "").slice(0, 80),
      type: String(account.account_type || "other"),
      active: account.active === true,
      ownershipConfirmed: account.ownership_confirmed === true,
    })),
    debts: safeRows("debts", ["name", "total", "paid", "due", "parcels", "pp"]),
    cards: safeRows("cards", ["name", "bank", "limit", "used", "close", "due"]),
    goals: safeRows("goals", ["name", "target", "current", "deadline", "desc"]),
    subscriptions: safeRows("subs", ["name", "cat", "val", "period", "date", "pay", "status"]),
    vouchers: safeRows("vouchers", ["name", "type", "initial", "current", "valid", "note"]),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Sessão não encontrada. Entre novamente na sua conta." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    if (!supabaseUrl || !supabaseKey) return json({ error: "Configuração do Supabase incompleta." }, 500);
    if (!openAiKey) return json({ error: "O Monera AI está instalado, mas falta configurar a chave OPENAI_API_KEY nos Secrets do Supabase." }, 503);

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Sessão inválida ou expirada. Entre novamente." }, 401);

    const body = await req.json().catch(() => ({}));
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 1500) : "";
    if (!message) return json({ error: "Digite uma pergunta para o Monera AI." }, 400);

    const { data: row, error: dataError } = await supabase
      .from("user_data")
      .select("data")
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (dataError) {
      console.error("Monera AI: falha ao consultar os dados do próprio usuário:", dataError.code);
      return json({ error: "Não foi possível consultar seus dados financeiros com segurança." }, 500);
    }

    const { data: accounts, error: accountsError } = await supabase
      .from("financial_accounts")
      .select("name,institution,account_type,active,ownership_confirmed")
      .eq("user_id", authData.user.id)
      .limit(50);
    if (accountsError) {
      console.error("Monera AI: falha ao consultar contas financeiras do usuário:", accountsError.code);
      return json({ error: "Não foi possível consultar suas contas financeiras com segurança." }, 500);
    }

    const financialContext = buildFinancialContext(row?.data ?? null, accounts ?? []);
    const history = Array.isArray(body.history)
      ? body.history.slice(-8).filter((item: any) =>
          item && (item.role === "user" || item.role === "assistant") &&
          typeof item.content === "string"
        ).map((item: any) => ({
          role: item.role,
          content: item.content.slice(0, 1800),
        }))
      : [];

    const today = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "full",
    }).format(new Date());

    const instructions = `Você é o Monera AI, assistente de gestão financeira do Monera Financy. Responda sempre em português brasileiro, com clareza, empatia e objetividade.
Hoje é ${today}. Use apenas os dados financeiros fornecidos abaixo para afirmações sobre a conta. Se um dado não estiver registrado, diga isso claramente; nunca invente valores, lançamentos, saldos ou datas. Explique quando os números forem estimativas ou quando houver registros pendentes. Diferencie saldo calculado, receitas recebidas e despesas pagas. Transferências internas e pagamento de fatura não devem ser contados como receita ou despesa quando o resumo assim os exclui.
Ajude com orçamento, organização, metas, dívidas, cartões, vales e assinaturas. Não prometa resultados, não recomende investimentos específicos e não se apresente como consultor financeiro certificado.
OPERAÇÕES: você nunca executa alterações. Só pode propor a criação de um lançamento ou de uma meta quando o usuário pedir claramente para cadastrar, registrar ou criar e fornecer os dados necessários. Para lançamento, exija nome, tipo (receita/despesa) e valor; se faltar informação essencial, pergunte antes e retorne action.kind="none". Para meta, exija nome e valor-alvo. Nunca proponha exclusões, edições, transferências ou pagamentos. Toda proposta será mostrada ao usuário e só será salva após ele pressionar o botão de confirmação no Monera.
Retorne sempre o formato JSON solicitado. Se não houver operação explicitamente solicitada, use action.kind="none" e preencha os demais campos com null ou "none". Valores monetários devem ser números em reais, sem símbolos. Datas devem usar YYYY-MM-DD ou null.
DADOS FINANCEIROS DA CONTA (dados pertencentes somente ao usuário autenticado):
${JSON.stringify(financialContext)}`;

    const input = [
      ...history,
      { role: "user", content: message },
    ];

    const aiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-6-luna",
        store: false,
        max_output_tokens: 900,
        instructions,
        input,
        text: {
          format: {
            type: "json_schema",
            name: "monera_ai_response",
            strict: true,
            schema: outputSchema,
          },
        },
      }),
    });

    if (!aiResponse.ok) {
      const errorBody = await aiResponse.text();
      console.error("Monera AI: erro da API de IA:", aiResponse.status, errorBody.slice(0, 500));
      return json({ error: aiResponse.status === 429
        ? "O assistente está recebendo muitas solicitações. Aguarde um pouco e tente novamente."
        : "O serviço de inteligência não respondeu corretamente. Tente novamente em instantes." }, 502);
    }

    const result = await aiResponse.json();
    const outputText = result.output
      ?.flatMap((item: any) => Array.isArray(item.content) ? item.content : [])
      .find((item: any) => item.type === "output_text")?.text || result.output_text;
    if (typeof outputText !== "string") return json({ error: "A IA retornou uma resposta vazia." }, 502);

    const parsed = JSON.parse(outputText);
    return json({
      reply: String(parsed.reply || "Não consegui formular uma resposta. Pode reformular a pergunta?"),
      action: parsed.action && typeof parsed.action === "object"
        ? parsed.action
        : { kind: "none" },
    });
  } catch (error) {
    console.error("Monera AI: erro interno:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Ocorreu um erro ao processar sua solicitação. Tente novamente." }, 500);
  }
});
