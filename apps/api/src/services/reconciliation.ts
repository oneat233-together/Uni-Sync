/**
 * Nightly Reconciliation Cron
 * Runs at midnight WAT (UTC-0 / no daylight saving in Ghana).
 * Compares local payments table against Paystack transaction records.
 * Any missing or mismatched payments are logged as audit discrepancies.
 */

interface PaystackTransaction {
  reference: string;
  status: string;
  amount: number; // in kobo (pesewas) × 100
}

interface PaystackListResponse {
  status: boolean;
  data: PaystackTransaction[];
  meta: { total: number; page: number; pageSize: number };
}

/** Fetch last 24h transactions from Paystack. */
async function fetchPaystackTransactions(from: Date): Promise<PaystackTransaction[]> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    console.log("[Reconciliation] No PAYSTACK_SECRET_KEY — skipping Paystack fetch");
    return [];
  }

  const params = new URLSearchParams({
    from: from.toISOString(),
    to: new Date().toISOString(),
    perPage: "100",
    status: "success",
  });

  const res = await fetch(`https://api.paystack.co/transaction?${params}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });

  if (!res.ok) {
    console.error("[Reconciliation] Paystack API error:", res.status);
    return [];
  }

  const data = await res.json() as PaystackListResponse;
  return data.data ?? [];
}

/** Main reconciliation job — call this from server.ts on a schedule. */
export async function runNightlyReconciliation(
  findPaymentByRef: (ref: string) => Promise<{ status: string; amount: number } | null>,
  logDiscrepancy: (details: Record<string, unknown>) => Promise<void>
): Promise<{ checked: number; discrepancies: number }> {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const transactions = await fetchPaystackTransactions(yesterday);

  let discrepancies = 0;

  for (const tx of transactions) {
    const local = await findPaymentByRef(tx.reference);

    if (!local) {
      // Paystack has a successful payment we have no record of
      discrepancies++;
      await logDiscrepancy({
        type: "missing_local_payment",
        reference: tx.reference,
        paystackAmount: tx.amount / 100,
        paystackStatus: tx.status,
      });
      console.warn(`[Reconciliation] Missing local payment: ${tx.reference}`);
      continue;
    }

    if (local.status === "initiated" && tx.status === "success") {
      // Dropped webhook — payment succeeded but we didn't get notified
      discrepancies++;
      await logDiscrepancy({
        type: "dropped_webhook",
        reference: tx.reference,
        localStatus: local.status,
        paystackStatus: tx.status,
      });
      console.warn(`[Reconciliation] Dropped webhook: ${tx.reference}`);
    }
  }

  console.log(`[Reconciliation] Done — checked ${transactions.length}, discrepancies: ${discrepancies}`);
  return { checked: transactions.length, discrepancies };
}

/** Schedule the reconciliation to run at midnight WAT every day. */
export function scheduleNightlyReconciliation(
  findPaymentByRef: (ref: string) => Promise<{ status: string; amount: number } | null>,
  logDiscrepancy: (details: Record<string, unknown>) => Promise<void>
): NodeJS.Timeout {
  const msUntilMidnight = (): number => {
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(0, 5, 0, 0); // 00:05 WAT
    if (midnight <= now) midnight.setDate(midnight.getDate() + 1);
    return midnight.getTime() - now.getTime();
  };

  let interval: NodeJS.Timeout;

  const scheduleNext = () => {
    setTimeout(() => {
      runNightlyReconciliation(findPaymentByRef, logDiscrepancy).catch(console.error);
      interval = setInterval(
        () => runNightlyReconciliation(findPaymentByRef, logDiscrepancy).catch(console.error),
        24 * 60 * 60 * 1000
      );
    }, msUntilMidnight());
  };

  scheduleNext();
  return interval!;
}
