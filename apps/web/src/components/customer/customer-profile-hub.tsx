"use client";

import React, { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DirectSupportPanel } from "@/components/support/support-actions";
import { ProfilePhotoUploader } from "@/components/ui/profile-photo-uploader";
import { ProfileFormClient } from "@/components/customer/profile-form-client";
import {
  changeCustomerPasswordAction,
  logoutAction,
  saveCustomerAddressesAction,
  updateNotificationPreferencesAction,
  type CustomerNotificationPrefs,
  type CustomerSavedAddress,
  type ProfileFormState,
} from "@/app/actions/profile";
import type { CustomerPaymentRecord } from "@/lib/supabase/customer";

type ProfileSectionId = "personal" | "addresses" | "payments" | "notifications" | "security";

interface CustomerProfileHubProps {
  email: string;
  avatarUrl?: string | null;
  fullName: string;
  displayName: string;
  phone: string;
  city: string;
  addressLine: string;
  initialAddresses: CustomerSavedAddress[];
  initialNotificationPrefs: CustomerNotificationPrefs;
  payments: CustomerPaymentRecord[];
  totalBookingsCount: number;
  completedBookingsCount: number;
  initialSection?: ProfileSectionId;
}

const SECTIONS: Array<{ id: ProfileSectionId; label: string; icon: string }> = [
  { id: "personal", label: "Personal", icon: "👤" },
  { id: "addresses", label: "Addresses", icon: "📍" },
  { id: "payments", label: "Payments", icon: "💳" },
  { id: "notifications", label: "Alerts", icon: "🔔" },
  { id: "security", label: "Security", icon: "🔒" },
];

const initialPasswordState: ProfileFormState = {
  status: "idle",
  message: "",
};

function formatPaymentStatus(status: string): { label: string; className: string } {
  const s = (status || "").toLowerCase();
  if (s === "paid") {
    return {
      label: "Paid",
      className:
        "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800",
    };
  }
  if (s === "released" || s === "settled" || s === "completed") {
    return {
      label: "Completed",
      className:
        "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800",
    };
  }
  if (s === "refunded") {
    return {
      label: "Refunded",
      className:
        "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700",
    };
  }
  if (s === "failed") {
    return {
      label: "Failed",
      className:
        "bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800",
    };
  }
  return {
    label: "Pending",
    className:
      "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800",
  };
}

export function CustomerProfileHub({
  email,
  avatarUrl,
  fullName,
  displayName,
  phone,
  city,
  addressLine,
  initialAddresses,
  initialNotificationPrefs,
  payments,
  totalBookingsCount,
  completedBookingsCount,
  initialSection = "personal",
}: CustomerProfileHubProps) {
  const router = useRouter();
  const [activeSection, setActiveSection] = useState<ProfileSectionId>(initialSection);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const handleSelectSection = (sec: ProfileSectionId) => {
    setActiveSection(sec);
    router.replace(`/profile?tab=${sec}`, { scroll: false });
  };

  // Saved addresses state
  const [addresses, setAddresses] = useState<CustomerSavedAddress[]>(initialAddresses);
  const [newLabel, setNewLabel] = useState("Home");
  const [newCity, setNewCity] = useState(city || "Port Harcourt");
  const [newAddressLine, setNewAddressLine] = useState("");
  const [newLandmark, setNewLandmark] = useState("");
  const [addrFeedback, setAddrFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSavingAddr, startAddrTransition] = useTransition();

  // Notification preferences state
  const [notifPrefs, setNotifPrefs] = useState<CustomerNotificationPrefs>(initialNotificationPrefs);
  const [notifFeedback, setNotifFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSavingNotif, startNotifTransition] = useTransition();

  // Password change state
  const [passwordState, passwordAction, isChangingPassword] = useActionState(
    changeCustomerPasswordAction,
    initialPasswordState
  );

  const persistAddresses = (next: CustomerSavedAddress[]) => {
    setAddrFeedback(null);
    startAddrTransition(async () => {
      const res = await saveCustomerAddressesAction(next);
      if (res.ok && res.addresses) {
        setAddresses(res.addresses);
        setAddrFeedback({ type: "success", text: res.message });
        router.refresh();
      } else {
        setAddrFeedback({ type: "error", text: res.message });
      }
    });
  };

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (newAddressLine.trim().length < 3) {
      setAddrFeedback({ type: "error", text: "Please enter a street or estate address." });
      return;
    }
    const created: CustomerSavedAddress = {
      id: `addr-${Date.now()}`,
      label: newLabel.trim() || "Home",
      addressLine: newAddressLine.trim(),
      city: newCity.trim() || "Port Harcourt",
      landmark: newLandmark.trim() || undefined,
      isDefault: addresses.length === 0,
    };
    const next = [...addresses, created];
    setNewAddressLine("");
    setNewLandmark("");
    persistAddresses(next);
  };

  const handleSetDefaultAddress = (id: string) => {
    const next = addresses.map((a) => ({ ...a, isDefault: a.id === id }));
    persistAddresses(next);
  };

  const handleRemoveAddress = (id: string) => {
    const next = addresses.filter((a) => a.id !== id);
    persistAddresses(next);
  };

  const handleToggleNotif = (key: keyof CustomerNotificationPrefs) => {
    if (key === "paymentReceipts") return; // Mandatory receipt alert
    const next = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(next);
    setNotifFeedback(null);
    startNotifTransition(async () => {
      const res = await updateNotificationPreferencesAction(next);
      if (res.ok && res.prefs) {
        setNotifPrefs(res.prefs);
        setNotifFeedback({ type: "success", text: res.message });
      } else {
        setNotifFeedback({ type: "error", text: res.message });
      }
    });
  };

  const fallbackInitial = (fullName || email || "C")[0]?.toUpperCase() || "C";

  return (
    <div className="space-y-6">
      {/* Compact Account Overview Banner */}
      <div className="rounded-3xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight truncate">
            {displayName || fullName || "Customer Profile"}
          </h1>
          <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] truncate mt-0.5">
            {email} · {city || "Port Harcourt"}
          </p>
        </div>

        <Link
          href="/bookings"
          className="inline-flex items-center justify-between sm:justify-center gap-3 px-4 py-2.5 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition-colors shrink-0 min-h-[44px]"
        >
          <div className="text-left">
            <p className="text-[11px] font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
              Booking History
            </p>
            <p className="text-xs font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
              {totalBookingsCount} total · {completedBookingsCount} completed
            </p>
          </div>
          <span className="text-xs font-bold text-[#E8590C]">&rarr;</span>
        </Link>
      </div>

      {/* Mobile-Friendly Section Pills */}
      <div
        role="tablist"
        aria-label="Profile settings sections"
        className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
      >
        {SECTIONS.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectSection(sec.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors min-h-[44px] cursor-pointer ${
                active
                  ? "bg-[#E8590C] text-white shadow-xs"
                  : "bg-white dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] hover:text-[#E8590C]"
              }`}
            >
              <span aria-hidden="true">{sec.icon}</span>
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: PERSONAL INFO & PHOTO */}
      {activeSection === "personal" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 shadow-xs space-y-6">
          <div className="pb-5 border-b border-[#E6E0D8] dark:border-[#2E343B]">
            <h2 className="text-base font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-3">
              Profile Photo
            </h2>
            <ProfilePhotoUploader
              currentAvatarUrl={avatarUrl}
              fallbackInitial={fallbackInitial}
              size="lg"
            />
          </div>

          <ProfileFormClient
            email={email}
            initialFullName={fullName}
            initialDisplayName={displayName}
            initialPhone={phone}
            initialCity={city}
            initialAddressLine={addressLine}
          />
        </section>
      )}

      {/* SECTION 2: SAVED ADDRESSES */}
      {activeSection === "addresses" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 shadow-xs space-y-6">
          <div>
            <h2 className="text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Saved Service Addresses
            </h2>
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              Save your home, office, or family locations for faster bookings. Your default address syncs automatically with your profile.
            </p>
          </div>

          {addrFeedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
                addrFeedback.type === "success"
                  ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300"
                  : "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
              }`}
            >
              {addrFeedback.text}
            </div>
          )}

          {addresses.length > 0 ? (
            <div className="space-y-3">
              {addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                        {addr.label}
                      </span>
                      {addr.isDefault && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C]">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF]">
                      {addr.addressLine}, {addr.city}
                    </p>
                    {addr.landmark && (
                      <p className="text-xs text-[#4A525C]/80 dark:text-[#C3C8CF]/80">
                        Landmark: {addr.landmark}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!addr.isDefault && (
                      <button
                        type="button"
                        disabled={isSavingAddr}
                        onClick={() => handleSetDefaultAddress(addr.id)}
                        className="px-3 py-2 rounded-xl text-xs font-semibold border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] min-h-[38px] cursor-pointer"
                      >
                        Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isSavingAddr}
                      onClick={() => handleRemoveAddress(addr.id)}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/40 min-h-[38px] cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] bg-[#FAF7F3] dark:bg-[#15181C] rounded-2xl p-4 border border-dashed border-[#E6E0D8] dark:border-[#2E343B]">
              No saved addresses yet. Add your primary home or office address below.
            </p>
          )}

          {/* Add New Address Form */}
          <form onSubmit={handleAddAddress} className="space-y-4 pt-4 border-t border-[#E6E0D8] dark:border-[#2E343B]">
            <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Add a New Address
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label htmlFor="addr-label" className="block text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
                  Label
                </label>
                <select
                  id="addr-label"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
                >
                  <option value="Home">Home</option>
                  <option value="Office">Office</option>
                  <option value="Family Residence">Family Residence</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="addr-city" className="block text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
                  City
                </label>
                <select
                  id="addr-city"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
                >
                  <option value="Port Harcourt">Port Harcourt</option>
                  <option value="Lagos">Lagos</option>
                  <option value="Abuja">Abuja</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="addr-street" className="block text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
                Street / Estate Address
              </label>
              <input
                id="addr-street"
                type="text"
                value={newAddressLine}
                onChange={(e) => setNewAddressLine(e.target.value)}
                placeholder="e.g. Plot 14 New GRA Phase 2"
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="addr-landmark" className="block text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
                Nearest Landmark (optional)
              </label>
              <input
                id="addr-landmark"
                type="text"
                value={newLandmark}
                onChange={(e) => setNewLandmark(e.target.value)}
                placeholder="e.g. Opposite Total Filling Station"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
              />
            </div>

            <button
              type="submit"
              disabled={isSavingAddr}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white font-bold text-sm transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
            >
              {isSavingAddr ? "Saving..." : "Save Address"}
            </button>
          </form>
        </section>
      )}

      {/* SECTION 3: PAYMENT HISTORY & METHODS */}
      {activeSection === "payments" && (
        <section className="space-y-4">
          {/* Payment Methods Info */}
          <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                Payment Methods &amp; Security
              </h2>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                Paystack Secured
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] leading-relaxed">
              EasyLife supports online payments through Paystack Checkout (card, bank transfer, USSD) as well as direct payments to your professional (cash, bank transfer, or POS). EasyLife never stores raw card numbers on platform servers.
            </p>
          </div>

          {/* Real Payment History */}
          <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                Payment History
              </h2>
              <Link href="/bookings" className="text-xs font-bold text-[#E8590C] hover:underline">
                View Bookings &rarr;
              </Link>
            </div>

            {payments.length > 0 ? (
              <div className="space-y-3">
                {payments.map((p) => {
                  const badge = formatPaymentStatus(p.status);
                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                          {p.booking?.title || "Service Payment"}
                        </p>
                        <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] font-mono truncate">
                          {p.booking?.reference_code ? `${p.booking.reference_code} · ` : ""}
                          Ref: {p.reference}
                        </p>
                        <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF]">
                          {new Date(p.paid_at || p.created_at).toLocaleDateString("en-NG", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </p>
                      </div>

                      <div className="flex items-center sm:flex-col sm:items-end justify-between gap-1.5 shrink-0">
                        <span className="text-base font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
                          ₦{Math.round(p.gross_amount_kobo / 100).toLocaleString()}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] p-6 text-center space-y-2">
                <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                  No payments recorded yet
                </p>
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                  Once you complete an online Paystack payment for a booking, your receipts will appear here.
                </p>
              </div>
            )}
          </div>

          <DirectSupportPanel
            title="Need Help With a Payment?"
            description="Have a question about a receipt, online checkout, or refund? Contact EasyLife Customer Support directly."
            accountType="customer"
            category="payment_issue"
          />
        </section>
      )}

      {/* SECTION 4: NOTIFICATION PREFERENCES */}
      {activeSection === "notifications" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 shadow-xs space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Notification Preferences
            </h2>
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              Choose which updates you want to receive. Essential payment and account security receipts remain enabled.
            </p>
          </div>

          {notifFeedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
                notifFeedback.type === "success"
                  ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300"
                  : "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
              }`}
            >
              {notifFeedback.text}
            </div>
          )}

          <div className="divide-y divide-[#E6E0D8] dark:divide-[#2E343B]">
            {(
              [
                {
                  key: "bookingUpdates" as const,
                  title: "Booking & Quote Updates",
                  desc: "Alerts when a pro sends a quote, confirms your appointment, or marks a job done.",
                  locked: false,
                },
                {
                  key: "newMessages" as const,
                  title: "New Messages",
                  desc: "Alerts when a professional replies to your conversation.",
                  locked: false,
                },
                {
                  key: "emailAlerts" as const,
                  title: "Email Notifications",
                  desc: "Receive copies of important booking and message updates via email.",
                  locked: false,
                },
                {
                  key: "paymentReceipts" as const,
                  title: "Payment & Transaction Receipts",
                  desc: "Always enabled for transaction safety and account audit records.",
                  locked: true,
                },
                {
                  key: "serviceTips" as const,
                  title: "Seasonal Maintenance Reminders",
                  desc: "Occasional helpful reminders for AC servicing, generator checks, and home care.",
                  locked: false,
                },
              ]
            ).map((item) => {
              const checked = notifPrefs[item.key];
              return (
                <div key={item.key} className="py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">{item.title}</p>
                    <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.title}
                    disabled={item.locked || isSavingNotif}
                    onClick={() => handleToggleNotif(item.key)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      checked ? "bg-[#E8590C]" : "bg-slate-300 dark:bg-slate-700"
                    } ${item.locked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                        checked ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* SECTION 5: SECURITY & CHANGE PASSWORD */}
      {activeSection === "security" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 shadow-xs space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Change Password
            </h2>
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              Keep your EasyLife account secure with a strong password of at least 8 characters.
            </p>
          </div>

          {passwordState.status === "error" && passwordState.message && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-300 font-medium"
            >
              {passwordState.message}
            </div>
          )}

          {passwordState.status === "success" && passwordState.message && (
            <div
              role="status"
              className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 font-medium"
            >
              {passwordState.message}
            </div>
          )}

          <form action={passwordAction} className="space-y-4 max-w-md">
            <div className="space-y-1">
              <label htmlFor="currentPassword" className="block text-xs font-bold uppercase tracking-wider text-[#1F2328] dark:text-[#FAF7F3]">
                Current Password
              </label>
              <input
                id="currentPassword"
                name="currentPassword"
                type="password"
                required
                autoComplete="current-password"
                className="w-full px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="newPassword" className="block text-xs font-bold uppercase tracking-wider text-[#1F2328] dark:text-[#FAF7F3]">
                New Password
              </label>
              <input
                id="newPassword"
                name="newPassword"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="confirmPassword" className="block text-xs font-bold uppercase tracking-wider text-[#1F2328] dark:text-[#FAF7F3]">
                Confirm New Password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm text-[#1F2328] dark:text-[#FAF7F3] min-h-[44px]"
              />
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white font-bold text-sm transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
            >
              {isChangingPassword ? "Updating Password..." : "Update Password"}
            </button>
          </form>
        </section>
      )}

      {/* Helpful Tools & Account Sign Out */}
      <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-xs space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[#4A525C] dark:text-[#C3C8CF]">
          Quick Tools &amp; Support
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Link
            href="/assistant"
            className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition-colors min-h-[48px]"
          >
            <span className="text-xs sm:text-sm font-semibold text-[#1F2328] dark:text-[#FAF7F3]">
              ⚡ AI Service Helper
            </span>
            <span className="text-[#E8590C] font-bold text-xs">&rarr;</span>
          </Link>
          <Link
            href="/notifications"
            className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition-colors min-h-[48px]"
          >
            <span className="text-xs sm:text-sm font-semibold text-[#1F2328] dark:text-[#FAF7F3]">
              🔔 All Notifications
            </span>
            <span className="text-[#E8590C] font-bold text-xs">&rarr;</span>
          </Link>
          <Link
            href="/contact"
            className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition-colors min-h-[48px]"
          >
            <span className="text-xs sm:text-sm font-semibold text-[#1F2328] dark:text-[#FAF7F3]">
              💬 Help &amp; Support
            </span>
            <span className="text-[#E8590C] font-bold text-xs">&rarr;</span>
          </Link>
        </div>

        <div className="pt-4 border-t border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">Sign Out</h3>
            <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
              Sign out of your customer session on this device
            </p>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors min-h-[44px] cursor-pointer"
            >
              Log Out
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
