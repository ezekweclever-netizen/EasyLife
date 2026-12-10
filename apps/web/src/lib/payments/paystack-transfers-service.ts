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

export interface ResolveBankAccountResult {
  ok: boolean;
  accountNumber?: string;
  accountName?: string;
  bankId?: number;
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
  banks: PaystackBankItem[];
  fetchedAt: number;
}

let cachedNigerianBanks: BankCache | null = null;
const BANK_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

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
   */
  async listNigerianBanks(forceRefresh = false): Promise<{
    ok: boolean;
    banks: PaystackBankItem[];
    error?: string;
  }> {
    if (
      !forceRefresh &&
      cachedNigerianBanks &&
      Date.now() - cachedNigerianBanks.fetchedAt < BANK_CACHE_TTL_MS &&
      cachedNigerianBanks.banks.length > 0
    ) {
      return { ok: true, banks: cachedNigerianBanks.banks };
    }

    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return { ok: false, banks: [], error: "Paystack secret key is not configured." };
    }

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
          banks: [],
          error: json.message || `Paystack bank listing failed (HTTP ${res.status}).`,
        };
      }

      // Deduplicate by bank code and sort alphabetically
      const byCode = new Map<string, PaystackBankItem>();
      for (const b of json.data as PaystackBankItem[]) {
        if (!b.code || !b.name || b.active === false) continue;
        if (!byCode.has(b.code)) {
          byCode.set(b.code, {
            id: Number(b.id),
            name: String(b.name).trim(),
            slug: String(b.slug || ""),
            code: String(b.code).trim(),
            active: Boolean(b.active),
            type: String(b.type || "nuban"),
            currency: String(b.currency || "NGN"),
          });
        }
      }

      const banks = Array.from(byCode.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      );

      cachedNigerianBanks = { banks, fetchedAt: Date.now() };
      return { ok: true, banks };
    } catch (err) {
      return {
        ok: false,
        banks: [],
        error: err instanceof Error ? err.message : "Failed to fetch Nigerian banks from Paystack.",
      };
    }
  }

  /**
   * Resolves a 10-digit Nigerian NUBAN account number against Paystack /bank/resolve.
   */
  async resolveNigerianBankAccount(params: {
    accountNumber: string;
    bankCode: string;
  }): Promise<ResolveBankAccountResult> {
    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return { ok: false, error: "Paystack secret key is not configured." };
    }

    const digits = params.accountNumber.replace(/\D/g, "");
    const bankCode = params.bankCode.trim();
    if (digits.length !== 10) {
      return { ok: false, error: "Nigerian NUBAN account number must be exactly 10 digits." };
    }
    if (!bankCode) {
      return { ok: false, error: "Bank code is required." };
    }

    try {
      const url = `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(digits)}&bank_code=${encodeURIComponent(bankCode)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${secretKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });

      const json = await res.json();
      if (!res.ok || !json.status || !json.data?.account_name) {
        return {
          ok: false,
          error:
            json.message ||
            "Could not verify this Nigerian bank account number. Please check the bank and 10-digit NUBAN.",
        };
      }

      return {
        ok: true,
        accountNumber: String(json.data.account_number || digits),
        accountName: String(json.data.account_name).trim(),
        bankId: json.data.bank_id ? Number(json.data.bank_id) : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error resolving bank account.",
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
