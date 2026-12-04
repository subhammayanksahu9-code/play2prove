"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { supabase } from "../../../lib/supabase";

export default function TournamentPayment({ tournamentId, registrationId, onDone }) {
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [utr, setUtr] = useState("");
  const [qrReady, setQrReady] = useState(false);
  const qr = useRef(null);
  const request = useCallback(async (action, reference) => {
    setBusy(true); setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) throw new Error("Please log in again.");
      const response = await fetch("/api/tournaments/" + encodeURIComponent(tournamentId) + "/payment", {
        cache: "no-store",
        method: action ? "POST" : "GET",
        headers: { Authorization: "Bearer " + token, ...(action ? { "Content-Type": "application/json" } : {}) },
        ...(action ? { body: JSON.stringify({ action, utr: reference }) } : {})
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Payment is unavailable.");
      if (registrationId && result.registration_id !== registrationId) throw new Error("Registration changed. Reopen checkout.");
      setPayment(result);
    } catch (e) { setError(e.message || "Payment is unavailable."); }
    finally { setBusy(false); }
  }, [tournamentId, registrationId]);
  useEffect(() => { request(); }, [request]);
  useEffect(() => {
    if (!qrReady || !qr.current || !payment?.upi_uri || !window.QRCode) return;
    const node = qr.current;
    node.replaceChildren();
    try { new window.QRCode(node, { text: payment.upi_uri, width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M }); }
    catch { setError("QR could not be rendered. Refresh checkout before paying."); }
    return () => node.replaceChildren();
  }, [qrReady, payment?.upi_uri]);
  const confirmed = payment?.registration_status === "confirmed" && ["paid","verified","not_required"].includes(payment?.payment_status);
  return <div className="tdForm" style={{ textAlign: "center" }}>
    <Script src="/p2p-payment-qr.js" strategy="afterInteractive" onReady={() => setQrReady(true)} onError={() => setError("QR library could not load.")} />
    <span className="tdEyebrow">TOURNAMENT PAYMENT</span>
    <h2>{confirmed ? "Registration confirmed" : payment?.status === "submitted" ? "Awaiting bank verification" : "Complete your payment"}</h2>
    <div className="tdFormSummary"><div><span>REGISTRATION ID</span><strong>{registrationId}</strong></div><div><span>AMOUNT</span><strong>{payment ? "₹" + (payment.amount_paise / 100).toFixed(2) : "—"}</strong></div></div>
    {error && <div role="alert" className="tdFormError">{error}</div>}
    {payment && !confirmed && !payment.enabled && <p>Payments are not activated. Do not send money outside this checkout.</p>}
    {payment?.enabled && !confirmed && payment.status === "pending" && !payment.upi_uri && payment.payment_open && <button className="tdPrimaryButton" disabled={busy} onClick={() => request("start")}>GENERATE PAYMENT QR</button>}
    {payment?.upi_uri && !confirmed && <><p>Scan with a UPI app. Check the merchant and exact amount before paying.</p><strong>{payment.merchant_name}</strong><div ref={qr} aria-label="Payment QR code" style={{ background: "white", padding: 16, margin: "12px auto", width: "fit-content", maxWidth: "100%", overflow: "auto" }} />
    </>}
    {payment?.enabled && payment.payment_id && payment.status === "pending" && !confirmed && <form onSubmit={e => { e.preventDefault(); request("submit", utr); }}><label>12-digit UPI reference / UTR<input value={utr} onChange={e => setUtr(e.target.value.replace(/\D/g, "").slice(0,12))} inputMode="numeric" pattern="[0-9]{12}" maxLength={12} required /></label><button className="tdPrimaryButton" disabled={busy || utr.length !== 12}>VERIFY PAYMENT</button><p>Submitting a UTR requests manual bank verification. It does not confirm payment.</p></form>}
    {payment?.status === "submitted" && !confirmed && <p>Your reference was submitted. The slot is not confirmed until the bank credit is verified.</p>}
    {payment?.enabled && !payment.payment_open && !confirmed && <p>Payment window closed. Do not send money. If already paid, submit the reference for reconciliation.</p>}
    <button className="tdSecondaryButton" disabled={busy} onClick={() => request()}>{busy ? "LOADING..." : "REFRESH PAYMENT STATUS"}</button>
    <button className="tdPrimaryButton" disabled={busy} onClick={onDone}>{confirmed ? "DONE" : "CLOSE · RESUME LATER"}</button>
  </div>;
}
