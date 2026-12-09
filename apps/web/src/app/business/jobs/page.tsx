import { redirect } from "next/navigation";

export default async function BusinessJobsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ verification_ref?: string; reference?: string; trxref?: string }>;
}) {
  const params = await searchParams;
  const verRef = params?.verification_ref || params?.reference || params?.trxref;
  if (verRef) {
    redirect(`/business?tab=verification&verification_ref=${encodeURIComponent(verRef)}#get-verified`);
  }
  redirect("/business?tab=jobs");
}
