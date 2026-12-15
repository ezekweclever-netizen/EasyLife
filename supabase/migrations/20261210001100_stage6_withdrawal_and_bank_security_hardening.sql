-- ============================================================================
-- Stage 6: Withdrawal & Bank Account Security Hardening
-- ----------------------------------------------------------------------------
-- Findings from the Stage 6 audit (live database inspection):
--  1. finance_reserve_wallet_withdrawal / finance_finalize_wallet_withdrawal /
--     finance_reconcile_wallet were executable by PUBLIC / anon / authenticated.
--     A professional could call the reserve RPC directly with their own JWT and
--     bypass the withdrawal policy (min/max/daily limit, cooldown, verified bank,
--     fee) while supplying their own fee, bank details and transfer recipient code.
--  2. RLS policy `professional_withdrawals_admin_update` allowed ANY active admin
--     (including view-only / support roles) to UPDATE withdrawal rows directly with
--     their own JWT, bypassing wallets_payouts:approve / :financial_execute dual
--     control (status, net_payout_kobo, transfer_recipient_code, bank details).
--  3. anon / authenticated held full table privileges (incl. TRUNCATE, TRIGGER,
--     REFERENCES) on the wallet, withdrawal and bank-account tables.
--
-- All legitimate writes already go through the server (service_role). Reads by
-- professionals / admins use SELECT policies and are untouched.
-- Idempotent and backward compatible.
-- ============================================================================

-- 1. Lock the withdrawal / reconciliation RPCs to the backend (service_role) only
REVOKE EXECUTE ON FUNCTION public.finance_reserve_wallet_withdrawal(uuid, bigint, bigint, text, text, text, text, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.finance_finalize_wallet_withdrawal(uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.finance_reconcile_wallet(uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.finance_reserve_wallet_withdrawal(uuid, bigint, bigint, text, text, text, text, text, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finance_finalize_wallet_withdrawal(uuid, text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.finance_reconcile_wallet(uuid, uuid) TO service_role;

-- 2. Remove direct admin UPDATE path on withdrawals (approve/execute run server-side with permission checks)
DROP POLICY IF EXISTS professional_withdrawals_admin_update ON public.professional_withdrawals;

-- 3. Least-privilege table grants for client roles on money tables
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.professional_wallets, public.professional_withdrawals, public.professional_bank_accounts
  FROM anon, authenticated;

REVOKE SELECT ON public.professional_wallets, public.professional_withdrawals, public.professional_bank_accounts FROM anon;
GRANT SELECT ON public.professional_wallets, public.professional_withdrawals, public.professional_bank_accounts TO authenticated;
