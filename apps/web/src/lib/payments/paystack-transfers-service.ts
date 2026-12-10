/**
 * EasyLife Paystack Nigerian Banks & Transfers Service (Stage 6)
 *
 * Official Paystack REST API Integration (server-only):
 * - GET  /bank?country=nigeria&currency=NGN
 * - GET  /bank/resolve?account_number=...&bank_code=...
 * - POST /transferrecipient  (type: "nuban", currency: "NGN")
 * - POST /transfer           (source: "balance", idempotent reference)
 * - GET  /transfer/verify/:reference
 * - GET  /balance
 *
 * STRICT SAFETY GUARD:
 * - NEVER exposes PAYSTACK_SECRET_KEY to frontend.
 * - Blocks real live bank transfers (`sk_live_`) unless BOTH
 *   `PAYSTACK_LIVE_TRANSFERS_ENABLED=true` AND database withdrawal policy
 *   `allow_live_paystack_transfers=true` are explicitly enabled by Super Admin.
 */

export interface PaystackBankItem {
  id: number;
  name: string;
  slug: string;
  code: string;
  active: boolean;
  type: string;
  currency: string;
}

export type BankResolutionErrorCode =
  | "PAYSTACK_NOT_CONFIGURED"
  | "INVALID_FORMAT"
  | "TEST_MODE_RATE_LIMIT"
  | "INVALID_ACCOUNT"
  | "NETWORK_ERROR";

export interface ResolveBankAccountResult {
  ok: boolean;
  accountNumber?: string;
  accountName?: string;
  bankCode?: string;
  bankId?: number;
  mode?: "test" | "live" | "missing";
  cached?: boolean;
  errorCode?: BankResolutionErrorCode;
  error?: string;
}

export interface CreateSubaccountResult {
  ok: boolean;
  subaccountCode?: string;
  subaccountId?: string;
  percentageCharge?: number;
  error?: string;
}

export interface CreateTransferRecipientResult {
  ok: boolean;
  recipientCode?: string;
  recipientId?: string;
  accountName?: string;
  bankName?: string;
  error?: string;
}

export interface InitiatePaystackTransferResult {
  ok: boolean;
  blockedBySafetyGuard?: boolean;
  transferCode?: string;
  transferId?: string;
  reference?: string;
  status?: string;
  error?: string;
}

export interface VerifyPaystackTransferResult {
  ok: boolean;
  reference: string;
  transferCode?: string;
  status?: string;
  amountKobo?: number;
  reason?: string;
  raw?: Record<string, unknown>;
  error?: string;
}

interface BankCache {
  mode: "test" | "live";
  banks: PaystackBankItem[];
  fetchedAt: number;
}

interface ResolvedNubanCacheEntry {
  result: ResolveBankAccountResult;
  cachedAt: number;
}

let cachedNigerianBanks: BankCache | null = null;
const BANK_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// Short-lived server-side cache of ACTUAL Paystack-verified NUBAN lookups (never populated by client input)
// Prevents burning a duplicate Paystack /bank/resolve call when the user confirms & saves immediately after auto-resolution.
const resolvedNubanCache = new Map<string, ResolvedNubanCacheEntry>();
const RESOLVED_NUBAN_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_RESOLVED_CACHE_ENTRIES = 500;

const PAYSTACK_OFFICIAL_TEST_BANK: PaystackBankItem = {
  id: 0,
  name: "Test Bank (Paystack Test Mode — 001)",
  slug: "paystack-test-bank-001",
  code: "001",
  active: true,
  type: "nuban",
  currency: "NGN",
};

export class PaystackTransfersService {
  private getSecretKey(): string | null {
    return process.env.PAYSTACK_SECRET_KEY?.trim() || null;
  }

  getKeyMode(): "test" | "live" | "missing" {
    const key = this.getSecretKey();
    if (!key) return "missing";
    if (key.startsWith("sk_live_")) return "live";
    return "test";
  }

  /**
   * Lists active Nigerian banks from Paystack (cached 1h in memory).
   * In Paystack test mode (`sk_test_`), also exposes Paystack's official Test Bank (`001`).
   */
  async listNigerianBanks(forceRefresh = false): Promise<{
    ok: boolean;
    mode: "test" | "live" | "missing";
    banks: PaystackBankItem[];
    errorCode?: BankResolutionErrorCode;
    error?: string;
  }> {
    const mode = this.getKeyMode();
    if (mode === "missing") {
      return {
        ok: false,
        mode,
        banks: [],
        errorCode: "PAYSTACK_NOT_CONFIGURED",
        error: "Paystack API credentials (PAYSTACK_SECRET_KEY) are not configured on the server.",
      };
    }

    if (
      !forceRefresh &&
      cachedNigerianBanks &&
      cachedNigerianBanks.mode === mode &&
      Date.now() - cachedNigerianBanks.fetchedAt < BANK_CACHE_TTL_MS &&
      cachedNigerianBanks.banks.length > 0
    ) {
      return { ok: true, mode, banks: cachedNigerianBanks.banks };
    }

    const secretKey = this.getSecretKey()!;

    try {
      const res = await fetch(
        "https://api.paystack.co/bank?country=nigeria&currency=NGN&perPage=200",
        {
          headers: { Authorization: `Bearer ${secretKey}` },
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        }
      );

      const json = await res.json();
      if (!res.ok || !json.status || !Array.isArray(json.data)) {
        return {
          ok: false,
          mode,
          banks: [],
          errorCode: "NETWORK_ERROR",
          error: json.message || `Paystack bank listing failed (HTTP ${res.status}).`,
        };
      }

      // Deduplicate by bank code and sort alphabetically
      const byCode = new Map<string, PaystackBankItem>();
      for (const b of json.data as PaystackBankItem[]) {
        if (!b.code || !b.name || b.active === false) continue;
        const code = String(b.code).trim();
        if (!byCode.has(code)) {
          byCode.set(code, {
            id: Number(b.id),
            name: String(b.name).trim(),
            slug: String(b.slug || ""),
            code,
            active: Boolean(b.active),
            type: String(b.type || "nuban"),
            currency: String(b.currency || "NGN"),
          });
        }
      }

      const banks = Array.from(byCode.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      );

      if (mode === "test" && !byCode.has("001")) {
        banks.unshift(PAYSTACK_OFFICIAL_TEST_BANK);
      }

      cachedNigerianBanks = { mode, banks, fetchedAt: Date.now() };
      return { ok: true, mode, banks };
    } catch (err) {
      return {
        ok: false,
        mode,
        banks: [],
        errorCode: "NETWORK_ERROR",
        error: err instanceof Error ? err.message : "Failed to fetch Nigerian banks from Paystack.",
      };
    }
  }

  /**
   * Resolves a 10-digit Nigerian NUBAN account number against Paystack /bank/resolve.
   * Server-side only; never fabricates account names.
   */
  async resolveNigerianBankAccount(params: {
    accountNumber: string;
    bankCode: string;
    bypassCache?: boolean;
  }): Promise<ResolveBankAccountResult> {
    const mode = this.getKeyMode();
    const secretKey = this.getSecretKey();
    if (!secretKey || mode === "missing") {
      return {
        ok: false,
        mode: "missing",
        errorCode: "PAYSTACK_NOT_CONFIGURED",
        error:
          "Bank account verification is unavailable because Paystack API credentials (PAYSTACK_SECRET_KEY) are not configured.",
      };
    }

    const digits = params.accountNumber.replace(/\D/g, "");
    const bankCode = params.bankCode.trim();
    if (digits.length !== 10) {
      return {
        ok: false,
        mode,
        errorCode: "INVALID_FORMAT",
        error: "Nigerian bank account number (NUBAN) must be exactly 10 digits.",
      };
    }
    if (!bankCode) {
      return {
        ok: false,
        mode,
        errorCode: "INVALID_FORMAT",
        error: "Please select a Nigerian bank first.",
      };
    }

    const cacheKey = `${mode}:${bankCode}:${digits}`;
    if (!params.bypassCache) {
      const hit = resolvedNubanCache.get(cacheKey);
      if (hit && Date.now() - hit.cachedAt < RESOLVED_NUBAN_CACHE_TTL_MS) {
        return { ...hit.result, cached: true };
      }
    }

    try {
      const url = `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(digits)}&bank_code=${encodeURIComponent(bankCode)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${secretKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });

      const json = await res.json().catch(() => ({}));

      if (res.status === 429) {
        const paystackMsg = typeof json?.message === "string" ? json.message : "";
        return {
          ok: false,
          mode,
          errorCode: "TEST_MODE_RATE_LIMIT",
          error:
            mode === "test"
              ? `Paystack test-mode daily lookup limit reached for live bank codes${paystackMsg ? ` (${paystackMsg})` : ""}. In test mode, you can verify immediately with "Test Bank (Paystack Test Mode — 001)" and test account 0001234567, or switch to a live Paystack key in production.`
              : paystackMsg || "Too many bank verification requests right now. Please wait a moment and try again.",
        };
      }

      if (!res.ok || !json?.status || !json?.data?.account_name) {
        return {
          ok: false,
          mode,
          errorCode: "INVALID_ACCOUNT",
          error:
            json?.message ||
            "Could not verify this account number with the selected bank. Please check both the bank and 10-digit account number and retry.",
        };
      }

      const verifiedResult: ResolveBankAccountResult = {
        ok: true,
        mode,
        bankCode,
        accountNumber: String(json.data.account_number || digits),
        accountName: String(json.data.account_name).trim(),
        bankId: json.data.bank_id ? Number(json.data.bank_id) : undefined,
      };

      if (resolvedNubanCache.size >= MAX_RESOLVED_CACHE_ENTRIES) {
        const oldestKey = resolvedNubanCache.keys().next().value;
        if (oldestKey) resolvedNubanCache.delete(oldestKey);
      }
      resolvedNubanCache.set(cacheKey, { result: verifiedResult, cachedAt: Date.now() });

      return verifiedResult;
    } catch (err) {
      return {
        ok: false,
        mode,
        errorCode: "NETWORK_ERROR",
        error: err instanceof Error ? err.message : "Network error contacting Paystack for bank account verification.",
      };
    }
  }

  /**
   * Creates a Paystack Subaccount (`ACCT_...`) for online payment splitting.
   * Official endpoint: POST https://api.paystack.co/subaccount
   */
  async createPaymentSplitSubaccount(params: {
    businessName: string;
    bankCode: string;
    accountNumber: string;
    percentageCharge: number;
    description?: string;
  }): Promise<CreateSubaccountResult> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return { ok: false, error: "Paystack secret key is not configured." };
    }

    const digits = params.accountNumber.replace(/\D/g, "");
    if (digits.length !== 10) {
      return { ok: false, error: "Nigerian NUBAN account number must be exactly 10 digits." };
    }

    const pct = Math.min(50, Math.max(0, Number(params.percentageCharge) || 10));

    try {
      const res = await fetch("https://api.paystack.co/subaccount", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          business_name: params.businessName.trim().slice(0, 120),
          settlement_bank: params.bankCode.trim(),
          account_number: digits,
          percentage_charge: pct,
          description: params.description || "EasyLife Professional Split Subaccount",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });

      const json = await res.json();
      if (!res.ok || !json.status || !json.data?.subaccount_code) {
        return {
          ok: false,
          error: json.message || `Failed to create Paystack split subaccount (HTTP ${res.status}).`,
        };
      }

      return {
        ok: true,
        subaccountCode: String(json.data.subaccount_code),
        subaccountId: json.data.id ? String(json.data.id) : undefined,
        percentageCharge: pct,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error creating Paystack subaccount.",
      };
    }
  }

  /**
   * Creates a Paystack NUBAN Transfer Recipient (`RCP_...`).
   */
  async createTransferRecipient(params: {
    name: string;
    accountNumber: string;
    bankCode: string;
    description?: string;
    metadata?: Record<string, unknown>;
  }): Promise<CreateTransferRecipientResult> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return { ok: false, error: "Paystack secret key is not configured." };
    }

    const digits = params.accountNumber.replace(/\D/g, "");
    if (digits.length !== 10) {
      return { ok: false, error: "Nigerian NUBAN account number must be exactly 10 digits." };
    }

    try {
      const res = await fetch("https://api.paystack.co/transferrecipient", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "nuban",
          name: params.name.trim(),
          account_number: digits,
          bank_code: params.bankCode.trim(),
          currency: "NGN",
          description: params.description || "EasyLife Professional Payout Recipient",
          metadata: params.metadata || {},
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });

      const json = await res.json();
      if (!res.ok || !json.status || !json.data?.recipient_code) {
        return {
          ok: false,
          error: json.message || `Paystack transfer recipient creation failed (HTTP ${res.status}).`,
        };
      }

      return {
        ok: true,
        recipientCode: String(json.data.recipient_code),
        recipientId: json.data.id !== undefined ? String(json.data.id) : undefined,
        accountName: String(json.data.details?.account_name || params.name),
        bankName: String(json.data.details?.bank_name || ""),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error creating transfer recipient.",
      };
    }
  }

  /**
   * Initiates a Paystack Transfer with strict live-mode safety protection and idempotent reference.
   */
  async initiateTransfer(params: {
    amountKobo: number;
    recipientCode: string;
    reference: string;
    reason: string;
    allowLiveTransfersFromPolicy: boolean;
  }): Promise<InitiatePaystackTransferResult> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return { ok: false, error: "Paystack secret key is not configured." };
    }

    const mode = this.getKeyMode();
    if (mode === "live") {
      const envLiveApproved = process.env.PAYSTACK_LIVE_TRANSFERS_ENABLED === "true";
      if (!envLiveApproved || !params.allowLiveTransfersFromPolicy) {
        return {
          ok: false,
          blockedBySafetyGuard: true,
          error:
            "Live Paystack bank transfers are disabled by EasyLife safety policy until Paystack Transfers compliance, balance funding, and Super Admin live-payout authorization are explicitly enabled.",
        };
      }
    }

    if (!Number.isInteger(params.amountKobo) || params.amountKobo <= 0) {
      return { ok: false, error: "Transfer amount must be a positive integer in kobo." };
    }

    try {
      const res = await fetch("https://api.paystack.co/transfer", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          source: "balance",
          amount: params.amountKobo,
          recipient: params.recipientCode.trim(),
          reference: params.reference.trim(),
          reason: params.reason.trim().slice(0, 100),
          currency: "NGN",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });

      const json = await res.json();
      if (!res.ok || !json.status || !json.data) {
        return {
          ok: false,
          error: json.message || `Paystack transfer initiation failed (HTTP ${res.status}).`,
        };
      }

      return {
        ok: true,
        transferCode: String(json.data.transfer_code || ""),
        transferId: json.data.id !== undefined ? String(json.data.id) : undefined,
        reference: String(json.data.reference || params.reference),
        status: String(json.data.status || "pending"),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error initiating Paystack transfer.",
      };
    }
  }

  /**
   * Verifies a Paystack Transfer status directly from Paystack API.
   */
  async verifyTransfer(reference: string): Promise<VerifyPaystackTransferResult> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return { ok: false, reference, error: "Paystack secret key is not configured." };
    }

    try {
      const res = await fetch(
        `https://api.paystack.co/transfer/verify/${encodeURIComponent(reference.trim())}`,
        {
          headers: { Authorization: `Bearer ${secretKey}` },
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        }
      );

      const json = await res.json();
      if (!res.ok || !json.status || !json.data) {
        return {
          ok: false,
          reference,
          error: json.message || `Paystack transfer verify failed (HTTP ${res.status}).`,
        };
      }

      return {
        ok: true,
        reference: String(json.data.reference || reference),
        transferCode: String(json.data.transfer_code || ""),
        status: String(json.data.status || "unknown"),
        amountKobo: Number(json.data.amount || 0),
        reason: typeof json.data.reason === "string" ? json.data.reason : undefined,
        raw: json.data,
      };
    } catch (err) {
      return {
        ok: false,
        reference,
        error: err instanceof Error ? err.message : "Network error verifying transfer.",
      };
    }
  }

  /**
   * Queries current Paystack settlement/transfer balance (read-only).
   */
  async getBalance(): Promise<{
    ok: boolean;
    mode: "test" | "live" | "missing";
    balances: Array<{ currency: string; balance_kobo: number }>;
    error?: string;
  }> {
    const secretKey = this.getSecretKey();
    const mode = this.getKeyMode();
    if (!secretKey) {
      return { ok: false, mode, balances: [], error: "Paystack secret key is not configured." };
    }

    try {
      const res = await fetch("https://api.paystack.co/balance", {
        headers: { Authorization: `Bearer ${secretKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      const json = await res.json();
      if (!res.ok || !json.status || !Array.isArray(json.data)) {
        return {
          ok: false,
          mode,
          balances: [],
          error: json.message || `Paystack balance check failed (HTTP ${res.status}).`,
        };
      }
      return {
        ok: true,
        mode,
        balances: json.data.map((b: any) => ({
          currency: String(b.currency || "NGN"),
          balance_kobo: Number(b.balance || 0),
        })),
      };
    } catch (err) {
      return {
        ok: false,
        mode,
        balances: [],
        error: err instanceof Error ? err.message : "Network error fetching Paystack balance.",
      };
    }
  }
}

export const paystackTransfersService = new PaystackTransfersService();
