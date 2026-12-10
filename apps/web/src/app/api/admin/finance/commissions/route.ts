import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  adminAdjustCommissionObligation,
  adminArbitrateDirectPayment,
  adminTriggerFifoRecovery,
  getAdminHybridCommissionSnapshot,
  type DirectPaymentMethod,
} from "@/lib/finance";

export async function GET() {
  const perm = await requireAdminPermission("finance_transactions", "read");
  if (!perm.ok) {
    const wpPerm = await requireAdminPermission("wallets_payouts", "read");
    if (!wpPerm.ok) {
      return NextResponse.json({ error: perm.message }, { status: perm.status });
    }
    const snapshot = await getAdminHybridCommissionSnapshot();
    return NextResponse.json(
      {
        ok: true,
        capabilities: {
          canManageObligations: Boolean(wpPerm.admin.permissions.finance_transactions?.edit),
          canExecuteRecovery: Boolean(
            wpPerm.admin.permissions.wallets_payouts?.financial_execute ||
              wpPerm.admin.permissions.wallets_payouts?.approve
          ),
        },
        ...snapshot,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const snapshot = await getAdminHybridCommissionSnapshot();
  return NextResponse.json(
    {
      ok: true,
      capabilities: {
        canManageObligations: Boolean(perm.admin.permissions.finance_transactions?.edit),
        canExecuteRecovery: Boolean(
          perm.admin.permissions.wallets_payouts?.financial_execute ||
            perm.admin.permissions.wallets_payouts?.approve
        ),
      },
      ...snapshot,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "");

  if (action === "waive_obligation" || action === "reverse_obligation") {
    const perm = await requireAdminPermission("refunds", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });

    const res = await adminAdjustCommissionObligation({
      obligationId: String(body.obligationId || ""),
      action: action === "waive_obligation" ? "waived" : "reversed",
      reason: String(body.reason || ""),
      actorUserId: perm.admin.user.id,
    });
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "trigger_fifo_recovery") {
    const perm = await requireAdminPermission("wallets_payouts", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });

    const res = await adminTriggerFifoRecovery({
      professionalId: String(body.professionalId || ""),
      actorUserId: perm.admin.user.id,
    });
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "arbitrate_direct_payment") {
    const perm = await requireAdminPermission("refunds", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });

    const amountKobo =
      body.confirmedAmountNaira && Number(body.confirmedAmountNaira) > 0
        ? Math.round(Number(body.confirmedAmountNaira) * 100)
        : undefined;

    const res = await adminArbitrateDirectPayment({
      bookingId: String(body.bookingId || ""),
      confirmedAmountKobo: amountKobo,
      directMethod: body.directMethod as DirectPaymentMethod | undefined,
      actorUserId: perm.admin.user.id,
    });
    return NextResponse.json(res, { status: res.status });
  }

  return NextResponse.json({ error: "Unsupported hybrid commission action." }, { status: 400 });
}
