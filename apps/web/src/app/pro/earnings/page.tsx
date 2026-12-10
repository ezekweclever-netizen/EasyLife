import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getProfessionalProfile,
  getProEarningsSummary,
} from "@/lib/supabase/pro";
import {
  getProfessionalHybridCommissionData,
  getWithdrawalPolicy,
  listProfessionalBankAccounts,
} from "@/lib/finance";
import { ProEarningsClient } from "@/components/pro/pro-earnings-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Wallet & Earnings — EasyLife Professional",
  description: "View your wallet balance, pending earnings, verified Nigerian bank accounts, and bank withdrawals.",
};

interface ProEarningsPageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function ProEarningsPage({ searchParams }: ProEarningsPageProps) {
  const { tab } = await searchParams;
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/earnings");
  }

  const profile = await getProfessionalProfile(auth.user.id, auth.accessToken);
  if (!profile) {
    redirect("/pro/register");
  }

  const [earnings, bankAccounts, withdrawalPolicy, hybridData] = await Promise.all([
    getProEarningsSummary(profile.id, auth.accessToken),
    listProfessionalBankAccounts(profile.id),
    getWithdrawalPolicy(),
    getProfessionalHybridCommissionData(profile.id),
  ]);

  const initialTab =
    tab === "withdrawals"
      ? "withdrawals"
      : tab === "banks"
        ? "banks"
        : tab === "commissions"
          ? "commissions"
          : tab === "transactions"
            ? "transactions"
            : "ledger";

  return (
    <ProEarningsClient
      professionalId={profile.id}
      businessName={profile.business_name}
      earnings={earnings}
      initialBankAccounts={bankAccounts}
      withdrawalPolicy={withdrawalPolicy}
      hybridData={hybridData}
      initialTab={initialTab}
    />
  );
}
