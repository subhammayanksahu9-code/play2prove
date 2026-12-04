import { createClient } from "@supabase/supabase-js";
import { getTournamentLifecycle } from "../../../../../lib/tournament-lifecycle";

export const dynamic = "force-dynamic";
export const revalidate = 0;
const table = "p2p_tournament_payments";
function reply(data, status = 200) { return Response.json(data, { status, headers: { "Cache-Control": "no-store" } }); }
function fail(message, status = 400) { return reply({ success: false, error: message }, status); }
function enabled() {
  return process.env.P2P_PAID_ESPORTS_APPROVED === "true" &&
    /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(process.env.P2P_APPROVED_MERCHANT_UPI || "") &&
    Boolean(process.env.P2P_APPROVED_MERCHANT_NAME);
}
async function context(request, params) {
  const token = (request.headers.get("authorization") || "").match(/^Bearer (.+)$/i)?.[1];
  if (!token) return { error: fail("Please log in.", 401) };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !secret) return { error: fail("Checkout unavailable.", 503) };
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const auth = createClient(url, key, options);
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data?.user) return { error: fail("Please log in again.", 401) };
  const db = createClient(url, secret, options);
  const { tournamentId } = await params;
  let result = await db.from("tournaments").select("id,tournament_id,match_date,start_time,status,publish,active").eq("tournament_id", tournamentId).maybeSingle();
  if (!result.error && !result.data && /^[0-9a-f-]{36}$/i.test(tournamentId)) result = await db.from("tournaments").select("id,tournament_id,match_date,start_time,status,publish,active").eq("id", tournamentId).maybeSingle();
  if (result.error) throw result.error;
  const tournament = result.data;
  if (!tournament) return { error: fail("Tournament not found.", 404) };
  const r = await db.from("registrations").select("id,registration_id,registration_fee,payment_status,registration_status").eq("user_id", data.user.id).eq("tournament_id", tournament.tournament_id).eq("active", true).not("registration_status", "in", "(cancelled,rejected,disqualified)").maybeSingle();
  if (r.error) throw r.error;
  if (!r.data) return { error: fail("Registration not found.", 404) };
  return { db, tournament, registration: r.data };
}
function view(registration, payment, open) {
  const amount = Math.round(Number(registration.registration_fee) * 100);
  const valid = registration.registration_status === "pending_payment" && registration.payment_status === "pending" && payment && payment.amount_paise === amount && payment.status === "pending" && open && enabled();
  const uri = valid ? "upi://pay?" + new URLSearchParams({ pa: payment.merchant_upi, pn: payment.merchant_name, am: (amount / 100).toFixed(2), cu: "INR", tr: payment.id.replace(/-/g, ""), tn: registration.registration_id }) : null;
  return { success: true, enabled: enabled(), registration_id: registration.registration_id, registration_status: registration.registration_status, payment_status: registration.payment_status, amount_paise: amount, status: payment?.status || registration.payment_status, payment_id: payment?.id || null, merchant_name: payment?.merchant_name || null, upi_uri: uri, utr: payment?.utr || null, payment_open: open };
}
function isOpen(t) { return t.active === true && t.publish === true && !["cancelled","canceled","closed","completed"].includes(String(t.status || "").toLowerCase()) && getTournamentLifecycle(t).paymentOpen; }
async function readPayment(db, id) { const q = await db.from(table).select("*").eq("registration_id", id).maybeSingle(); if (q.error) throw q.error; return q.data; }
export async function GET(request, { params }) {
  try {
    const c = await context(request, params); if (c.error) return c.error;
    return reply(view(c.registration, enabled() ? await readPayment(c.db, c.registration.id) : null, isOpen(c.tournament)));
  } catch { return fail("Payment service unavailable.", 503); }
}
export async function POST(request, { params }) {
  try {
    if (!enabled()) return fail("Payments are not activated for this platform.", 503);
    const c = await context(request, params); if (c.error) return c.error;
    const { db, registration: r, tournament } = c;
    const input = await request.json();
    if (r.registration_status !== "pending_payment" || r.payment_status !== "pending") return fail("Registration is no longer awaiting payment.", 409);
    const amount = Math.round(Number(r.registration_fee) * 100);
    if (!Number.isSafeInteger(amount) || amount <= 0) return fail("Invalid registration fee.", 409);
    const open = isOpen(tournament);
    let payment = await readPayment(db, r.id);
    if (input.action === "start") {
      if (!open) return fail("Payment window has closed.", 409);
      if (!payment) {
        const q = await db.from(table).upsert({ registration_id: r.id, amount_paise: amount, merchant_upi: process.env.P2P_APPROVED_MERCHANT_UPI, merchant_name: process.env.P2P_APPROVED_MERCHANT_NAME }, { onConflict: "registration_id", ignoreDuplicates: true });
        if (q.error) throw q.error;
        payment = await readPayment(db, r.id);
      }
      if (!payment || payment.amount_paise !== amount) return fail("Payment amount changed; contact support.", 409);
      return reply(view(r, payment, open));
    }
    if (input.action === "submit") {
      const utr = String(input.utr || "").trim();
      if (!/^[0-9]{12}$/.test(utr)) return fail("Enter the 12-digit UPI reference.");
      if (!payment || payment.amount_paise !== amount) return fail("Start checkout first.", 409);
      if (payment.status === "submitted" && payment.utr === utr) return reply(view(r, payment, open));
      // Accept a reference after the window closes for reconciliation of money already sent.
      // Submission never confirms a registration or grants room access.
      if (payment.status !== "pending") return fail("Payment is already under review or closed.", 409);
      const q = await db.from(table).update({ utr, status: "submitted", submitted_at: new Date().toISOString() }).eq("id", payment.id).eq("status", "pending").select("*").maybeSingle();
      if (q.error?.code === "23505") return fail("This UPI reference has already been submitted.", 409);
      if (q.error) throw q.error;
      if (!q.data) return fail("Payment changed. Refresh status.", 409);
      return reply(view(r, q.data, open));
    }
    return fail("Unknown payment action.");
  } catch { return fail("Payment service unavailable. No payment has been confirmed.", 503); }
}
