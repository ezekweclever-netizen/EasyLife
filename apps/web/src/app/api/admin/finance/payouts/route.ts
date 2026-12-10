import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  approveWithdrawalRequest,
  executeWithdrawalPayout,
  getAdminPayoutsSnapshot,
  manualFinalizeWithdrawal,
  reconcileAllProfessionalWallets,
  reconcileTransferWithPaystack,
  rejectWithdrawalRequest,
  setProfessionalWalletStatus,
  updateWithdrawalPolicy,
} from "@/lib/finance";

export async function GET() {
  const perm = await requireAdminPermission("wallets_payouts", "read");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const snapshot = await getAdminPayoutsSnapshot();
  return NextResponse.json(
    {
      ok: true,
      capabilities: {
        canApprove: Boolean(perm.admin.permissions.wallets_payouts?.approve),
        canExecuteTransfer: Boolean(perm.admin.permissions.wallets_payouts?.financial_execute),
        canEditPolicy:
          perm.admin.adminRole === "super_admin" &&
          Boolean(perm.admin.permissions.settings?.edit),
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

  if (action === "approve_withdrawal") {
    const perm = await requireAdminPermission("wallets_payouts", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await approveWithdrawalRequest(
      perm.admin,
      String(body.withdrawalId || ""),
      typeof body.notes === "string" ? body.notes : undefined
    );
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "reject_withdrawal") {
    const perm = await requireAdminPermission("wallets_payouts", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await rejectWithdrawalRequest(
      perm.admin,
      String(body.withdrawalId || ""),
      String(body.reason || "")
    );
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "execute_transfer") {
    const perm = await requireAdminPermission("wallets_payouts", "financial_execute");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await executeWithdrawalPayout(perm.admin, String(body.withdrawalId || ""));
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "finalize_withdrawal") {
    const perm = await requireAdminPermission("wallets_payouts", "financial_execute");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const outcome = String(body.outcome || "");
    if (!["completed", "failed", "reversed"].includes(outcome)) {
      return NextResponse.json({ error: "Outcome must be completed, failed, or reversed." }, { status: 400 });
    }
    const res = await manualFinalizeWithdrawal(
      perm.admin,
      String(body.withdrawalId || ""),
      outcome as "completed" | "failed" | "reversed",
      String(body.reason || "")
    );
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "set_wallet_status") {
    const perm = await requireAdminPermission("wallets_payouts", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const status = String(body.status || "");
    if (!["active", "frozen", "suspended"].includes(status)) {
      return NextResponse.json({ error: "Status must be active, frozen, or suspended." }, { status: 400 });
    }
    const res = await setProfessionalWalletStatus(
      perm.admin,
      String(body.walletId || ""),
      status as "active" | "frozen" | "suspended",
      typeof body.reason === "string" ? body.reason : undefined
    );
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "reconcile_all_wallets") {
    const perm = await requireAdminPermission("wallets_payouts", "read");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await reconcileAllProfessionalWallets(perm.admin.user.id);
    return NextResponse.json(res);
  }

  if (action === "reconcile_transfer") {
    const perm = await requireAdminPermission("wallets_payouts", "read");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await reconcileTransferWithPaystack(
      perm.admin.user.id,
      String(body.withdrawalId || "")
    );
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "update_withdrawal_policy") {
    const perm = await requireAdminPermission("settings", "edit");
    if (!perm.ok || perm.admin.adminRole !== "super_admin") {
      return NextResponse.json(
        { error: "Only an active Super Administrator may modify global withdrawal policy." },
        { status: 403 }
      );
    }
    const res = await updateWithdrawalPolicy(perm.admin.user.id, {
      withdrawals_enabled:
        typeof body.withdrawals_enabled === "boolean" ? body.withdrawals_enabled : undefined,
      min_withdrawal_kobo:
        body.min_withdrawal_naira !== undefined
          ? Math.round(Number(body.min_withdrawal_naira) * 100)
          : undefined,
      max_withdrawal_kobo:
        body.max_withdrawal_naira !== undefined
          ? Math.round(Number(body.max_withdrawal_naira) * 100)
          : undefined,
      daily_limit_kobo:
        body.daily_limit_naira !== undefined
          ? Math.round(Number(body.daily_limit_naira) * 100)
          : undefined,
      flat_fee_kobo:
        body.flat_fee_naira !== undefined
          ? Math.round(Number(body.flat_fee_naira) * 100)
          : undefined,
      cooldown_minutes:
        body.cooldown_minutes !== undefined ? Number(body.cooldown_minutes) : undefined,
      require_admin_approval:
        typeof body.require_admin_approval === "boolean" ? body.require_admin_approval : undefined,
      allow_live_paystack_transfers:
        typeof body.allow_live_paystack_transfers === "boolean"
          ? body.allow_live_paystack_transfers
          : undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  return NextResponse.json({ error: `Unsupported payout action: ${action}` }, { status: 400 });
}
