"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAuthenticatedUser, clearSession, readAccessToken } from "@/lib/auth/session";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { storageService } from "@/lib/storage/storage-service";

export interface ProfileFormState {
  status: "idle" | "success" | "error";
  message: string;
}

export interface CustomerSavedAddress {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  landmark?: string;
  isDefault?: boolean;
}

export interface CustomerNotificationPrefs {
  bookingUpdates: boolean;
  newMessages: boolean;
  paymentReceipts: boolean;
  serviceTips: boolean;
  emailAlerts: boolean;
}

export async function saveCustomerAddressesAction(
  addresses: CustomerSavedAddress[]
): Promise<{ ok: boolean; addresses?: CustomerSavedAddress[]; message: string }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "You must be signed in to manage saved addresses." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Configuration unavailable." };
  }

  const sanitized: CustomerSavedAddress[] = addresses
    .slice(0, 10)
    .map((item, idx) => ({
      id: String(item.id || `addr-${Date.now()}-${idx}`).slice(0, 64),
      label: String(item.label || "Home").trim().slice(0, 40) || "Home",
      addressLine: String(item.addressLine || "").trim().slice(0, 200),
      city: String(item.city || "Port Harcourt").trim().slice(0, 80) || "Port Harcourt",
      landmark: String(item.landmark || "").trim().slice(0, 120) || undefined,
      isDefault: Boolean(item.isDefault),
    }))
    .filter((a) => a.addressLine.length >= 3);

  if (sanitized.length > 0 && !sanitized.some((a) => a.isDefault)) {
    sanitized[0]!.isDefault = true;
  }

  const metaRes = await supabaseFetch(config, "/auth/v1/user", {
    method: "PUT",
    accessToken: auth.accessToken,
    body: {
      data: {
        saved_addresses: sanitized,
      },
    },
  });

  if (!metaRes.ok) {
    return { ok: false, message: metaRes.message || "Failed to save addresses." };
  }

  const defaultAddr = sanitized.find((a) => a.isDefault);
  if (defaultAddr) {
    let state = "Nigeria";
    if (defaultAddr.city === "Port Harcourt") state = "Rivers State";
    else if (defaultAddr.city === "Lagos") state = "Lagos State";
    else if (defaultAddr.city === "Abuja") state = "Federal Capital Territory";

    await supabaseFetch(config, `/rest/v1/profiles?id=eq.${auth.user.id}`, {
      method: "PATCH",
      accessToken: auth.accessToken,
      body: {
        address_line: defaultAddr.addressLine,
        city: defaultAddr.city,
        state,
        updated_at: new Date().toISOString(),
      },
    });
  }

  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath("/post-a-need");

  return {
    ok: true,
    addresses: sanitized,
    message: "Saved addresses updated.",
  };
}

export async function updateNotificationPreferencesAction(
  prefs: CustomerNotificationPrefs
): Promise<{ ok: boolean; prefs?: CustomerNotificationPrefs; message: string }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "You must be signed in to update notification preferences." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Configuration unavailable." };
  }

  const normalized: CustomerNotificationPrefs = {
    bookingUpdates: Boolean(prefs.bookingUpdates),
    newMessages: Boolean(prefs.newMessages),
    paymentReceipts: true, // Always keep payment/escrow receipts enabled
    serviceTips: Boolean(prefs.serviceTips),
    emailAlerts: Boolean(prefs.emailAlerts),
  };

  const res = await supabaseFetch(config, "/auth/v1/user", {
    method: "PUT",
    accessToken: auth.accessToken,
    body: {
      data: {
        notification_preferences: normalized,
      },
    },
  });

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to update notification preferences." };
  }

  revalidatePath("/profile");
  revalidatePath("/notifications");
  return {
    ok: true,
    prefs: normalized,
    message: "Notification preferences saved.",
  };
}

export async function changeCustomerPasswordAction(
  _prevState: ProfileFormState,
  formData: FormData
): Promise<ProfileFormState> {
  const auth = await getAuthenticatedUser();
  if (!auth || !auth.user.email) {
    return { status: "error", message: "You must be signed in to change your password." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { status: "error", message: "Authentication service unavailable." };
  }

  const currentPassword = String(formData.get("currentPassword") || "");
  const newPassword = String(formData.get("newPassword") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");

  if (!currentPassword) {
    return { status: "error", message: "Please enter your current password." };
  }
  if (newPassword.length < 8) {
    return { status: "error", message: "New password must be at least 8 characters long." };
  }
  if (newPassword !== confirmPassword) {
    return { status: "error", message: "New password and confirmation do not match." };
  }
  if (newPassword === currentPassword) {
    return { status: "error", message: "New password must be different from your current password." };
  }

  // Verify current password first
  const verifyRes = await supabaseFetch(config, "/auth/v1/token?grant_type=password", {
    method: "POST",
    body: {
      email: auth.user.email,
      password: currentPassword,
    },
  });

  if (!verifyRes.ok) {
    return { status: "error", message: "Your current password is incorrect." };
  }

  // Update password via Supabase Auth
  const updateRes = await supabaseFetch(config, "/auth/v1/user", {
    method: "PUT",
    accessToken: auth.accessToken,
    body: {
      password: newPassword,
    },
  });

  if (!updateRes.ok) {
    return {
      status: "error",
      message: updateRes.message || "Could not update password. Please try again.",
    };
  }

  return {
    status: "success",
    message: "Your password has been updated successfully.",
  };
}

export async function updateCustomerProfileAction(
  _prevState: ProfileFormState,
  formData: FormData
): Promise<ProfileFormState> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { status: "error", message: "You must be signed in to update your profile." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { status: "error", message: "Supabase configuration missing." };
  }

  const fullName = String(formData.get("fullName") || "").trim();
  const displayName = String(formData.get("displayName") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  const city = String(formData.get("city") || "Port Harcourt").trim();
  const addressLine = String(formData.get("addressLine") || "").trim();

  if (!fullName || fullName.length < 2) {
    return { status: "error", message: "Full name must be at least 2 characters." };
  }

  if (!city || city.length < 2 || city.length > 80) {
    return { status: "error", message: "Please select or enter a valid city (2–80 characters)." };
  }

  let state = "Nigeria";
  if (city === "Port Harcourt") state = "Rivers State";
  else if (city === "Lagos") state = "Lagos State";
  else if (city === "Abuja") state = "Federal Capital Territory";

  const res = await supabaseFetch(
    config,
    `/rest/v1/profiles?id=eq.${auth.user.id}`,
    {
      method: "PATCH",
      accessToken: auth.accessToken,
      body: {
        full_name: fullName,
        display_name: displayName || fullName,
        phone: phone || null,
        city,
        state,
        address_line: addressLine || null,
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!res.ok) {
    return { status: "error", message: res.message || "Failed to update profile." };
  }

  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath("/bookings");
  revalidatePath("/messages");
  revalidatePath("/notifications");
  revalidatePath("/assistant");
  revalidatePath("/book");

  return { status: "success", message: "Your profile has been saved successfully." };
}

export async function uploadAvatarAction(
  formData: FormData
): Promise<{ ok: boolean; avatarUrl?: string; error?: string }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, error: "You must be signed in to upload a profile photo." };
  }

  const file = formData.get("file") as File | null;
  if (!file || typeof file === "string" || file.size === 0) {
    return { ok: false, error: "Please select an image file to upload." };
  }

  if (file.size > 2 * 1024 * 1024) {
    return { ok: false, error: "Image file size exceeds the 2 MB limit." };
  }

  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!allowedTypes.includes(file.type)) {
    return { ok: false, error: "Only JPG, PNG, and WebP images are allowed." };
  }

  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${auth.user.id}/avatar-${Date.now()}.${extension}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const uploadResult = await storageService.uploadFile({
    bucketId: "avatars",
    path,
    data: buffer,
    mimeType: file.type,
    userId: auth.user.id,
    upsert: true,
  });

  if (!uploadResult.success || !uploadResult.url) {
    return { ok: false, error: uploadResult.error || "Failed to upload image." };
  }

  const avatarUrl = uploadResult.url;

  const config = getSupabasePublicConfig();
  if (config) {
    await supabaseFetch(config, `/rest/v1/profiles?id=eq.${auth.user.id}`, {
      method: "PATCH",
      accessToken: auth.accessToken,
      body: {
        avatar_url: avatarUrl,
        updated_at: new Date().toISOString(),
      },
    });

    await supabaseAdminFetch(`/rest/v1/professional_profiles?user_id=eq.${auth.user.id}`, {
      method: "PATCH",
      body: {
        avatar_url: avatarUrl,
        updated_at: new Date().toISOString(),
      },
    });
  }

  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath("/pro/profile");
  revalidatePath("/pro/dashboard");

  return { ok: true, avatarUrl };
}

export async function removeAvatarAction(): Promise<{ ok: boolean; error?: string }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, error: "You must be signed in to remove your profile photo." };
  }

  const config = getSupabasePublicConfig();
  if (config) {
    await supabaseFetch(config, `/rest/v1/profiles?id=eq.${auth.user.id}`, {
      method: "PATCH",
      accessToken: auth.accessToken,
      body: {
        avatar_url: null,
        updated_at: new Date().toISOString(),
      },
    });

    await supabaseAdminFetch(`/rest/v1/professional_profiles?user_id=eq.${auth.user.id}`, {
      method: "PATCH",
      body: {
        avatar_url: null,
        updated_at: new Date().toISOString(),
      },
    });
  }

  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath("/pro/profile");
  revalidatePath("/pro/dashboard");

  return { ok: true };
}

export async function logoutAction(): Promise<void> {
  try {
    const config = getSupabasePublicConfig();
    const accessToken = await readAccessToken();
    if (config && accessToken) {
      await fetch(`${config.url}/auth/v1/logout`, {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${accessToken}`,
        },
        cache: "no-store",
      });
    }
  } catch {
    // Best-effort upstream session revocation; always clear local cookies below.
  }
  await clearSession();
  redirect("/login");
}
