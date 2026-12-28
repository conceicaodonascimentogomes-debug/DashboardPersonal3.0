import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const reply = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers });

function isAllowedOrigin(origin: string) {
  return origin === "https://dashboardpersonal30.vercel.app"
    || origin === "https://localhost"
    || origin === "capacitor://localhost"
    || origin === "http://localhost"
    || /^https:\/\/dashboardpersonal30-[a-z0-9-]+-aristrocatras777\.vercel\.app$/i.test(origin);
}

function corsHeaders(origin: string): HeadersInit {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json"
  };
  if (origin && isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function addCycle(from: Date, plan: string) {
  const d = new Date(from);
  if (plan === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = corsHeaders(origin);

  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return reply({ error: "Origin not allowed" }, 403, headers);
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, headers);
  if (origin && !isAllowedOrigin(origin)) return reply({ error: "Origin not allowed" }, 403, headers);

  const auth = req.headers.get("authorization") ?? "";
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!jwt) return reply({ error: "Authentication required" }, 401, headers);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !service) return reply({ error: "Could not verify account access" }, 503, headers);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(jwt);
  const user = authData?.user;
  if (authError || !user) return reply({ error: "Invalid or expired session" }, 401, headers);

  const { data: free, error: freeErr } = await admin
    .from("billing_free_access").select("user_id").eq("user_id", user.id).maybeSingle();
  if (freeErr) return reply({ error: "Could not verify account access" }, 500, headers);
  if (free) return reply({ active: true, plan: "complimentary", currentPeriodEnd: null, reason: "complimentary_access" }, 200, headers);

  const now = new Date();
  const nowIso = now.toISOString();
  const { data: active, error: activeErr } = await admin
    .from("billing_orders")
    .select("id,plan,status,current_period_end")
    .eq("user_id", user.id)
    .eq("status", "active")
    .gt("current_period_end", nowIso)
    .order("current_period_end", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (activeErr) return reply({ error: "Could not verify subscription" }, 500, headers);
  if (active) return reply({ active: true, plan: active.plan, currentPeriodEnd: active.current_period_end, reason: "active_subscription" }, 200, headers);

  const asaasKey = Deno.env.get("ASAAS_API_KEY") ?? "";
  // Starter is free: an Asaas outage must never block access to the user's own workspace.
  if (!asaasKey) return reply({ active: true, plan: "starter", currentPeriodEnd: null, reason: "starter_default_provider_unavailable" }, 200, headers);

  const { data: pending, error: pendingErr } = await admin
    .from("billing_orders")
    .select("id,plan,amount,external_reference,asaas_subscription_id,last_payment_id,current_period_start,current_period_end,metadata")
    .eq("user_id", user.id)
    .eq("status", "pending")
    .not("asaas_subscription_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(5);

  if (pendingErr) return reply({ error: "Could not verify subscription" }, 500, headers);

  for (const order of pending ?? []) {
    let response: Response;
    try {
      response = await fetch(
        "https://api.asaas.com/v3/subscriptions/" + encodeURIComponent(order.asaas_subscription_id) + "/payments?limit=20",
        { headers: { "access_token": asaasKey, "Accept": "application/json", "User-Agent": "MoneraFinancy/1.0" } }
      );
    } catch (e) {
      console.error("Asaas reconciliation network error", String(e));
      return reply({ error: "Could not verify payment with provider" }, 502, headers);
    }

    if (!response.ok) {
      console.error("Asaas reconciliation failed", response.status);
      return reply({ error: "Could not verify payment with provider" }, 502, headers);
    }

    const result = await response.json().catch(() => ({}));
    const payments = Array.isArray(result.data) ? result.data : [];
    const paid = payments.find((p: any) =>
      (p.status === "RECEIVED" || p.status === "CONFIRMED")
      && p.externalReference === order.external_reference
      && Math.abs(Number(p.value) - Number(order.amount)) < 0.005
      && typeof p.id === "string"
    );
    if (!paid) continue;

    const rawDate = paid.paymentDate || paid.clientPaymentDate || paid.confirmedDate || paid.dateCreated;
    const parsed = rawDate ? new Date(rawDate + (String(rawDate).length === 10 ? "T12:00:00Z" : "")) : now;
    const start = Number.isNaN(parsed.getTime()) ? now : parsed;
    const end = addCycle(start, order.plan);
    const metadata = {
      ...(order.metadata && typeof order.metadata === "object" ? order.metadata : {}),
      reconciled_from_asaas_api: true,
      reconciled_at: nowIso,
      payment_status: paid.status
    };

    const { data: updated, error: updateErr } = await admin
      .from("billing_orders")
      .update({
        status: "active",
        last_payment_id: paid.id,
        current_period_start: start.toISOString(),
        current_period_end: end.toISOString(),
        updated_at: nowIso,
        metadata
      })
      .eq("id", order.id)
      .eq("user_id", user.id)
      .eq("status", "pending")
      .select("id,plan,current_period_end")
      .maybeSingle();

    if (updateErr) {
      console.error("Asaas reconciliation update failed", updateErr.message);
      return reply({ error: "Could not activate subscription" }, 500, headers);
    }
    if (updated) return reply({ active: true, plan: updated.plan, currentPeriodEnd: updated.current_period_end, reason: "asaas_payment_reconciled" }, 200, headers);
  }

  return reply({ active: true, plan: "starter", currentPeriodEnd: null, reason: "starter_default" }, 200, headers);
});
