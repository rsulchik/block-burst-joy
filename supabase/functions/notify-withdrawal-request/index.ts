import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const authorization = request.headers.get("Authorization");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const fromEmail = Deno.env.get("RESEND_FROM_EMAIL");

  if (!authorization || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Server configuration is incomplete" }, 500);
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return jsonResponse({ error: "Authentication required" }, 401);

  let body: { request_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  if (typeof body.request_id !== "string") return jsonResponse({ error: "request_id is required" }, 400);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: withdrawal, error: withdrawalError } = await admin
    .from("wallet_withdrawal_requests")
    .select("id, user_id, amount, status, requested_at, email_sent_at, profiles!wallet_withdrawal_requests_user_id_fkey(name, phone)")
    .eq("id", body.request_id)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (withdrawalError) {
    console.error("Unable to load withdrawal request:", withdrawalError);
    return jsonResponse({ error: "Unable to load withdrawal request" }, 500);
  }
  if (!withdrawal) return jsonResponse({ error: "Withdrawal request not found" }, 404);
  if (withdrawal.status !== "pending") return jsonResponse({ error: "Withdrawal request is not pending" }, 409);
  if (withdrawal.email_sent_at) return jsonResponse({ sent: true, duplicate: true });
  if (!resendApiKey || !fromEmail) {
    return jsonResponse({ error: "Email provider is not configured" }, 503);
  }

  const profile = Array.isArray(withdrawal.profiles) ? withdrawal.profiles[0] : withdrawal.profiles;
  const playerName = profile?.name || "Unknown player";
  const playerPhone = profile?.phone || "Not provided";
  const recipient = "resulsopyyev71@gmail.com";
  const requestedAt = new Date(withdrawal.requested_at).toLocaleString("en-GB", {
    timeZone: "Asia/Ashgabat",
    dateStyle: "medium",
    timeStyle: "short",
  });

  const emailResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [recipient],
      subject: `Money Blast: withdrawal request — ${withdrawal.amount} m`,
      text: [
        "A player requested a withdrawal from Money Blast.",
        "",
        `Amount: ${withdrawal.amount} m`,
        `Player: ${playerName}`,
        `Phone: ${playerPhone}`,
        `Player ID: ${withdrawal.user_id}`,
        `Request ID: ${withdrawal.id}`,
        `Requested at: ${requestedAt} (Ashgabat time)`,
        "",
        "The amount is reserved in the player's wallet while this request is pending.",
      ].join("\n"),
    }),
  });

  if (!emailResponse.ok) {
    const providerError = await emailResponse.text();
    console.error("Resend rejected withdrawal email:", emailResponse.status, providerError);
    return jsonResponse({ error: "Email provider rejected the message" }, 502);
  }

  const { error: markError } = await admin
    .from("wallet_withdrawal_requests")
    .update({ email_sent_at: new Date().toISOString() })
    .eq("id", withdrawal.id)
    .is("email_sent_at", null);
  if (markError) console.error("Email sent but request could not be marked notified:", markError);

  return jsonResponse({ sent: true });
});
