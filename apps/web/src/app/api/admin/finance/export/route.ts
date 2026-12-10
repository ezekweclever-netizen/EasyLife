import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  buildFinancialReportCsv,
  getPlatformFinancialSummary,
  queryFinancialLedgerEntries,
} from "@/lib/finance";

export async function GET(req: NextRequest) {
  const perm = await requireAdminPermission("financial_reports", "export");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const { searchParams } = new URL(req.url);
  const format = (searchParams.get("format") || "csv").toLowerCase();
  const startAt = searchParams.get("startAt") || null;
  const endAt = searchParams.get("endAt") || null;

  const [summary, ledgerEntries] = await Promise.all([
    getPlatformFinancialSummary({ startAt, endAt }),
    queryFinancialLedgerEntries({ limit: 500 }),
  ]);

  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === "json") {
    return new NextResponse(
      JSON.stringify(
        {
          generated_at: new Date().toISOString(),
          period: { startAt, endAt },
          summary,
          ledger_entries: ledgerEntries,
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="easylife-financial-report-${dateTag}.json"`,
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const csv = buildFinancialReportCsv(summary, ledgerEntries);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="easylife-financial-report-${dateTag}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
