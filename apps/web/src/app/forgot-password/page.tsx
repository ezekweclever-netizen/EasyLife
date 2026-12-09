import React from "react";
import type { Metadata } from "next";
import { PublicShell } from "@/components/site/public-shell";
import { ForgotPasswordClient } from "@/components/auth/forgot-password-client";

export const metadata: Metadata = {
  title: "Reset Password — EasyLife Nigeria",
  description: "Reset your EasyLife account password quickly and securely.",
};

export default function ForgotPasswordPage() {
  return (
    <PublicShell>
      <ForgotPasswordClient />
    </PublicShell>
  );
}
