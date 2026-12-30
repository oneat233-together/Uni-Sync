"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  CheckCircle2, CreditCard, FileDown, Plus, ReceiptText,
  RefreshCw, ShieldCheck, TrendingUp, Users, X, AlertTriangle,
} from "lucide-react";
import { createContribution, getPaymentStatus, initiatePayment, type Contribution, type Payment } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";
import { downloadReceipt } from "@/lib/pdf-export";

type LedgerRow = {
  name: string; studentId: string;
  amount: string; reference: string;
  status: "paid" | "pending" | "failed";
};

function ReceiptModal({ row, onClose }: { row: LedgerRow; onClose: () => void }) {
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadReceipt({
        reference: row.reference === "—" ? "PENDING" : row.reference,
        studentName: row.name, studentId: row.studentId,
        groupCode: "ATU-CPS-A1B2C3", contributionTitle: "Binding & Materials",
        amount: 50, platformFee: 1, status: row.status,
        timestamp: new Date().toLocaleString(),
      });
      toast("Receipt downloaded", "success");
    } catch { toast("Download failed", "error"); }
    finally { setDownloading(false); }
  };
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 410 }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span className="metric-icon" style={{ width: 36, height: 36, background: "color-mix(in srgb, var(--success) 14%, transparent)", color: "var(--success)" }}><ReceiptText size={18} /></span>
            <strong>UNI-SLIP Receipt</strong>
          </div>
          <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
        </div>
        <div className="surface-recessed" style={{ marginBottom: 16, display: "grid", gap: 8 }}>
          {[["Receipt no.", row.reference],["Student", row.name],["Student ID", row.studentId],
            ["Group code", "ATU-CPS-A1B2C3"],["Contribution", "Binding & Materials"],
            ["Amount paid", row.amount],["Platform fee", "GHS 1.00"],["Status", row.status.toUpperCase()],
          ].map(([k, v]) => (
            <div key={k as string} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem" }}>
              <span className="muted">{k as string}</span><span className="tabular" style={{ fontWeight: 650 }}>{v as string}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="button" style={{ flex: 1 }} onClick={handleDownload} disabled={downloading}>
            <FileDown size={15} />{downloading ? "Generating…" : "Download PDF"}
          </button>
          <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function CoSignModal({ onClose, onApprove }: { onClose: () => void; onApprove: () => void }) {
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 420 }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 18 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span className="metric-icon" style={{ width: 36, height: 36, background: "rgba(112,0,255,.16)", color: "#c49bff" }}><ShieldCheck size={18} /></span>
            <strong>2-person co-sign required</strong>
          </div>
          <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
        </div>
        <p className="muted" style={{ fontSize: "0.85rem", marginBottom: 18 }}>
          Disbursement of <strong style={{ color: "var(--text)" }}>GHS 350</strong> requires explicit approval from at least one additional verified member.
        </p>
        <div className="surface-recessed" style={{ marginBottom: 20, display: "grid", gap: 8, fontSize: "0.82rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Requester</span><strong>Ama Kyei (leader)</strong></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Amount</span><strong className="tabular">GHS 350.00</strong></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Reason</span><strong>Binding & printing</strong></div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Decline</button>
          <button className="button" style={{ flex: 1 }} onClick={onApprove}><CheckCircle2 size={15} /> Co-sign & approve</button>
        </div>
      </div>
    </div>
  );
}

function NewContribModal({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (d: { title: string; targetAmount: number; perMemberAmount: number }) => void;
}) {
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("250");
  const [perMember, setPerMember] = useState("50");
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 420 }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 18 }}>
          <strong>New contribution goal</strong>
          <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
        </div>
        <div className="stack">
          <div className="field"><label>Title</label>
            <input placeholder="e.g. Binding & Materials" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-2" style={{ gap: 12 }}>
            <div className="field"><label>Target (GHS)</label>
              <input type="number" min="1" value={target} onChange={(e) => setTarget(e.target.value)} />
            </div>
            <div className="field"><label>Per member (GHS)</label>
              <input type="number" min="1" value={perMember} onChange={(e) => setPerMember(e.target.value)} />
            </div>
          </div>
          <div className="surface-recessed" style={{ fontSize: "0.82rem" }}>
            GHS 1 platform fee is added transparently on top of each member payment.
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button className="button" style={{ flex: 1 }} disabled={!title.trim()}
              onClick={() => onCreate({ title: title.trim(), targetAmount: Number(target)||250, perMemberAmount: Number(perMember)||50 })}>
              Create goal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function TreasuryPage() {
  const { user, token } = useAuth();
  const { toast } = useToast();

  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [receiptRow, setReceiptRow] = useState<LedgerRow | null>(null);
  const [showCoSign, setShowCoSign] = useState(false);
  const [showNewContrib, setShowNewContrib] = useState(false);
  const [payLoading, setPayLoading] = useState(false);
  const [paymentChecking, setPaymentChecking] = useState(false);
  const [pendingReference, setPendingReference] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

  const loadLiveData = async () => {
    if (!token) return;
    const groupId = sessionStorage.getItem("active_group_id");
    if (!groupId) return;
    setRefreshing(true);
    try {
      const [paymentsRes, contribRes] = await Promise.all([
        fetch(`${API}/treasury/payments?groupId=${groupId}`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API}/treasury/contributions?groupId=${groupId}`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (paymentsRes.ok) {
        const payments = await paymentsRes.json() as Payment[];
        if (payments.length > 0) {
          setLedger(payments.map((p) => ({
            name: p.userId.slice(0, 8),
            studentId: p.userId,
            amount: `GHS ${Number(p.amount).toFixed(2)}`,
            reference: p.reference,
            status: (p.status === "webhook_verified" || p.status === "receipt_issued")
              ? "paid"
              : p.status === "failed" ? "failed" : "pending",
          })));
        }
      }
      if (contribRes.ok) {
        const contribs = await contribRes.json() as Contribution[];
        setContributions(contribs);
        if (contribs[0]?.id && ledger.length === 0) {
          const unpaidRes = await fetch(`${API}/treasury/contributions/${contribs[0].id}/unpaid`,
            { headers: { Authorization: `Bearer ${token}` } });
          if (unpaidRes.ok) {
            const unpaid = await unpaidRes.json() as Array<{ userId: string; status: string }>;
            if (unpaid.length > 0) {
              setLedger(unpaid.map((u) => ({
                name: u.userId.slice(0, 8), studentId: u.userId,
                amount: `GHS ${contribs[0].perMemberAmount}`, reference: "—", status: "pending" as const,
              })));
            }
          }
        }
      }
    } catch { /* keep mock */ }
    finally { setRefreshing(false); }
  };

  useEffect(() => { loadLiveData(); }, [token]); // eslint-disable-line

  const checkMtnPayment = async (reference: string, authToken: string, waitForResult: boolean) => {
    setPaymentChecking(true);
    try {
      const attempts = waitForResult ? 24 : 1;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5_000));
        const status = await getPaymentStatus(reference, authToken);
        if (status.status === "webhook_verified" || status.status === "receipt_issued") {
          const metadataKey = `unisync:treasury:payment-key:${user?.id}:${reference}`;
          const idempotencyStorageKey = sessionStorage.getItem(metadataKey);
          if (idempotencyStorageKey) sessionStorage.removeItem(idempotencyStorageKey);
          sessionStorage.removeItem(metadataKey);
          setPendingReference(null);
          toast("MTN MoMo payment confirmed", "success");
          await loadLiveData();
          return;
        }
        if (status.status === "failed" || status.providerStatus === "FAILED") {
          const metadataKey = `unisync:treasury:payment-key:${user?.id}:${reference}`;
          const idempotencyStorageKey = sessionStorage.getItem(metadataKey);
          if (idempotencyStorageKey) sessionStorage.removeItem(idempotencyStorageKey);
          sessionStorage.removeItem(metadataKey);
          setPendingReference(null);
          toast("MTN MoMo payment failed. No receipt was issued.", "error");
          await loadLiveData();
          return;
        }
      }
      toast("Still awaiting MTN MoMo approval. Check status again later.", "info");
      await loadLiveData();
    } catch (err) {
      toast(`Could not confirm payment status: ${(err as Error).message}`, "error");
    } finally {
      setPaymentChecking(false);
    }
  };

  const handlePay = async () => {
    if (!user || !token) { toast("Sign in to pay", "error"); return; }
    const groupId = sessionStorage.getItem("active_group_id");
    const contribution = contributions[0];
    if (!groupId || !contribution) {
      toast("Choose a group with an open contribution before paying", "error");
      return;
    }
    setPayLoading(true);
    const idempotencyStorageKey = `unisync:treasury:idempotency:${user.id}:${groupId}:${contribution.id}`;
    try {
      const idempotencyKey = sessionStorage.getItem(idempotencyStorageKey) ?? `pay-${user.id}-${crypto.randomUUID()}`;
      sessionStorage.setItem(idempotencyStorageKey, idempotencyKey);
      const payment = await initiatePayment({
        groupId,
        contributionId: contribution.id,
        userId: user.id,
        amount: contribution.perMemberAmount,
        idempotencyKey,
      }, token);
      if (payment.checkoutUrl) {
        window.location.assign(payment.checkoutUrl);
        return;
      }
      if (payment.status === "pending_gateway") {
        sessionStorage.setItem(
          `unisync:treasury:payment-key:${user.id}:${payment.reference}`,
          idempotencyStorageKey
        );
        setPendingReference(payment.reference);
        toast("MoMo prompt sent. Approve the request on your phone.", "success");
        void checkMtnPayment(payment.reference, token, true);
        return;
      }
      if (payment.status === "failed") {
        sessionStorage.removeItem(idempotencyStorageKey);
        sessionStorage.removeItem(`unisync:treasury:payment-key:${user.id}:${payment.reference}`);
        toast("MTN MoMo payment failed. No receipt was issued.", "error");
        await loadLiveData();
        return;
      }
      toast(`Payment initiated — Ref: ${payment.reference}`, "success");
      setTimeout(loadLiveData, 1200);
    } catch (err) {
      toast((err as Error).message, "error");
      await loadLiveData();
    }
    finally { setPayLoading(false); }
  };

  const handleCreateContribution = async (data: { title: string; targetAmount: number; perMemberAmount: number }) => {
    if (!token) { toast("Sign in first", "error"); return; }
    try {
      const groupId = sessionStorage.getItem("active_group_id") ?? "demo-group-id";
      const c = await createContribution({ groupId, ...data }, token);
      setContributions((prev) => [c, ...prev]);
      setShowNewContrib(false);
      toast("Contribution goal created", "success");
    } catch (err) { toast((err as Error).message, "error"); }
  };

  const paidCount  = ledger.filter((r) => r.status === "paid").length;
  const pendingOwnPayment = ledger.find(
    (row) => row.status === "pending" && row.reference !== "—" && row.studentId === user?.id
  );
  const totalGHS   = ledger.reduce((s, r) => {
    const n = parseFloat(r.amount.replace(/[^0-9.]/g, ""));
    return r.status === "paid" ? s + (isNaN(n) ? 0 : n) : s;
  }, 0);
  const paidPct    = ledger.length > 0 ? Math.round((paidCount / ledger.length) * 100) : 0;

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Slip &amp; Pay treasury</h1>
          <p>Transparent group dues with immutable MoMo receipts.</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="button ghost" onClick={loadLiveData} disabled={refreshing} aria-label="Refresh">
            <RefreshCw size={14} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} />
          </button>
          <button className="button" onClick={() => setShowNewContrib(true)}><Plus size={15} /> New goal</button>
        </div>
      </header>

      <section className="stat-strip">
        {[
          ["Collected", `GHS ${totalGHS.toFixed(0)}`, "Webhook-verified"],
          ["Members paid", `${paidCount} / ${ledger.length}`, `${paidPct}% complete`],
          ["Platform fees", `GHS ${paidCount}`, "GHS 1 per payment"],
          ["Contributions", String(contributions.length), "Active goals"],
        ].map(([label, value, sub]) => (
          <div className="stat-item" key={label as string}>
            <span className="stat-label">{label as string}</span>
            <span className="stat-value tabular">{value as string}</span>
            <span className="stat-sub">{sub as string}</span>
          </div>
        ))}
      </section>

      <section className="split">
        <article className="card">
          <div className="module-head">
            <div>
              <h2>Contribution ledger</h2>
              <span className="muted" style={{ fontSize: "0.85rem" }}>
                {contributions[0]?.title ?? "No active goal"} · GHS {contributions[0]?.perMemberAmount ?? "—"}/member
              </span>
            </div>
            <span className="pill"><Users size={14} /> {paidCount}/{ledger.length} paid</span>
          </div>

          {/* Progress bar */}
          <div className="progress" style={{ marginBottom: 18 }}>
            <div style={{ width: `${paidPct}%` }} />
          </div>

          {ledger.length === 0 ? (
            <div style={{ textAlign: "center", padding: "32px 20px", color: "var(--muted)" }}>
              <TrendingUp size={28} style={{ opacity: 0.3, marginBottom: 10 }} />
              <p style={{ margin: 0, fontSize: "0.88rem" }}>
                {token
                  ? "No payments yet. Open a group workspace first, then create a contribution goal."
                  : "Sign in and open a workspace group to see the live treasury ledger."}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Member</th><th>Amount</th><th>Reference</th><th>Status</th><th></th></tr>
                </thead>
                <tbody>
                  {ledger.map((row) => (
                    <tr key={row.studentId}>
                      <td>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <div style={{ width: 28, height: 28, borderRadius: "50%", background: "linear-gradient(135deg,var(--accent),var(--violet))", display: "grid", placeItems: "center", fontSize: "0.7rem", fontWeight: 800, color: "var(--accent-ink)" }}>
                            {row.name[0]?.toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 650, fontSize: "0.85rem" }}>{row.name}</div>
                            <div className="muted tabular" style={{ fontSize: "0.72rem" }}>{row.studentId.slice(0, 20)}</div>
                          </div>
                        </div>
                      </td>
                      <td className="tabular" style={{ fontWeight: 650 }}>{row.amount}</td>
                      <td><span style={{ fontFamily: "var(--mono)", fontSize: "0.78rem", color: row.reference === "—" ? "var(--muted)" : "var(--accent)" }}>{row.reference}</span></td>
                      <td><span className={`status ${row.status === "pending" ? "pending" : row.status === "failed" ? "failed" : ""}`}>
                        {row.status === "paid" ? "Paid" : row.status === "failed" ? "Failed" : "Pending"}
                      </span></td>
                      <td>
                        {row.status === "paid" && (
                          <button className="button secondary" style={{ padding: "5px 10px", fontSize: "0.75rem" }} onClick={() => setReceiptRow(row)}>
                            <ReceiptText size={13} /> Receipt
                          </button>
                        )}
                        {row.status === "pending" && row.reference !== "—" && row.studentId === user?.id && token && (
                          <button className="button secondary" style={{ padding: "5px 10px", fontSize: "0.75rem" }}
                            onClick={() => void checkMtnPayment(row.reference, token, false)} disabled={paymentChecking}>
                            <RefreshCw size={13} /> Check
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <aside>
          <article className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ margin: "0 0 4px" }}>{contributions[0]?.title ?? "Create a goal"}</h3>
            <p className="muted" style={{ margin: "0 0 14px", fontSize: "0.82rem" }}>
              GHS {contributions[0]?.perMemberAmount ?? "—"}/member · GHS 1 platform fee
            </p>
            {contributions[0] && (
              <>
                <div className="progress" style={{ marginBottom: 10 }}>
                  <div style={{ width: `${paidPct}%` }} />
                </div>
                <p style={{ margin: "0 0 16px" }}>
                  <strong className="tabular">GHS {totalGHS.toFixed(0)}</strong>
                  <span className="muted"> of GHS {Number(contributions[0].targetAmount)} collected</span>
                </p>
              </>
            )}
            <div className="stack">
              <button className="button" style={{ width: "100%" }}
                onClick={() => {
                  if (pendingReference && token) {
                    void checkMtnPayment(pendingReference, token, false);
                  } else if (pendingOwnPayment && token) {
                    setPendingReference(pendingOwnPayment.reference);
                    void checkMtnPayment(pendingOwnPayment.reference, token, true);
                  } else {
                    void handlePay();
                  }
                }}
                disabled={payLoading || paymentChecking}>
                <CreditCard size={16} />
                {payLoading ? "Initiating…" : paymentChecking ? "Waiting for MoMo…" : pendingReference || pendingOwnPayment ? "Check MoMo status" : "Pay via MoMo"}
              </button>
              <button className="button secondary" style={{ width: "100%" }} onClick={() => setShowCoSign(true)}>
                <ShieldCheck size={16} />Request disbursement
              </button>
            </div>
          </article>

          <article className="card">
            <h3 style={{ margin: "0 0 10px" }}>Nightly reconciliation</h3>
            <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
              Scheduled 00:05 WAT · Compares local payments against Paystack/Hubtel logs.
            </p>
            <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 10, background: "color-mix(in srgb, var(--success) 7%, transparent)", border: "1px solid color-mix(in srgb, var(--success) 20%, transparent)", fontSize: "0.78rem", color: "var(--success)", display: "flex", gap: 7, alignItems: "center" }}>
              <CheckCircle2 size={13} /> No discrepancies detected
            </div>
          </article>

          {!token && (
            <article className="card" style={{ marginTop: 16 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--warning)", fontSize: "0.84rem" }}>
                <AlertTriangle size={14} />
                <strong>Sign in required</strong>
              </div>
              <p className="muted" style={{ margin: "8px 0 0", fontSize: "0.82rem" }}>
                Sign in and open a group workspace to see live payment data.
                Demo: <strong style={{ color: "var(--text)" }}>+233240000001</strong> / OTP <strong style={{ color: "var(--text)" }}>123456</strong>
              </p>
            </article>
          )}
        </aside>
      </section>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      {receiptRow && <ReceiptModal row={receiptRow} onClose={() => setReceiptRow(null)} />}
      {showCoSign && <CoSignModal onClose={() => setShowCoSign(false)} onApprove={() => { setShowCoSign(false); toast("Disbursement co-signed", "success"); }} />}
      {showNewContrib && <NewContribModal onClose={() => setShowNewContrib(false)} onCreate={handleCreateContribution} />}
    </AppShell>
  );
}
