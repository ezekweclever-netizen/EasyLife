/**
 * EasyLife Backend Security & Authorization Policy Guards
 * Enforces defense-in-depth authorization on server endpoints alongside PostgreSQL RLS.
 */

import type {
  BookingStatus,
  BusinessMemberRole,
  StorageBucketId,
  UserRole,
  VerificationStatus,
} from "@easylife/shared-types";

export interface AuthenticatedActor {
  userId: string;
  primaryRole: UserRole;
  roles: readonly UserRole[];
  isActive: boolean;
  isSuspended: boolean;
  professionalProfile?: {
    id: string;
    verificationStatus: VerificationStatus;
  };
  businessMemberships?: ReadonlyArray<{
    businessId: string;
    memberRole: BusinessMemberRole;
    isOwner: boolean;
    isActive: boolean;
  }>;
}

export interface AuthorizationDecision {
  allowed: boolean;
  reason: string;
}

export function isActorAdmin(actor: AuthenticatedActor): boolean {
  return (
    actor.isActive &&
    !actor.isSuspended &&
    (actor.primaryRole === "admin" || actor.roles.includes("admin"))
  );
}

export function isActorModerator(actor: AuthenticatedActor): boolean {
  return (
    actor.isActive &&
    !actor.isSuspended &&
    (actor.primaryRole === "moderator" ||
      actor.roles.includes("moderator") ||
      actor.primaryRole === "admin" ||
      actor.roles.includes("admin"))
  );
}

export function isActorEmployer(actor: AuthenticatedActor): boolean {
  if (isActorAdmin(actor)) return false;
  return (
    actor.isActive &&
    !actor.isSuspended &&
    (actor.primaryRole === "business" || actor.primaryRole === "employer")
  );
}

/**
 * Enforces One Account = One Primary Role across customer, professional,
 * business, employer, and admin primary roles.
 */
export function validateSinglePrimaryRole(
  primaryRole: UserRole,
  roles: readonly UserRole[]
): AuthorizationDecision {
  const PRIMARY_SET = new Set<UserRole>([
    "customer",
    "professional",
    "business",
    "employer",
    "admin",
  ]);
  if (!PRIMARY_SET.has(primaryRole)) {
    return {
      allowed: false,
      reason: `INVALID_PRIMARY_ROLE: "${primaryRole}" is not an authorised primary account role.`,
    };
  }
  const activePrimaryRoles = Array.from(new Set(roles.filter((r) => PRIMARY_SET.has(r))));
  const conflicting = activePrimaryRoles.filter((r) => r !== primaryRole);
  if (conflicting.length > 0) {
    return {
      allowed: false,
      reason: `ONE_PRIMARY_ROLE_ONLY: Account holds primary_role "${primaryRole}" and cannot simultaneously hold "${conflicting.join(", ")}".`,
    };
  }
  return { allowed: true, reason: "Single authoritative primary role verified." };
}

/**
 * Enforces that an Admin account holds ONLY the 'admin' role and never
 * simultaneously holds customer, employer, business, or professional roles.
 */
export function validateAdminRoleExclusivity(
  primaryRole: UserRole,
  roles: readonly UserRole[]
): AuthorizationDecision {
  const hasAdmin = primaryRole === "admin" || roles.includes("admin");
  if (!hasAdmin) {
    return { allowed: true, reason: "Non-admin role combination permitted." };
  }
  const nonAdminRoles = roles.filter((r) => r !== "admin");
  if (primaryRole !== "admin" || nonAdminRoles.length > 0) {
    return {
      allowed: false,
      reason:
        "ADMIN_ROLE_EXCLUSIVE: An Admin account must hold the admin role only and cannot simultaneously hold customer, professional, business, or employer roles.",
    };
  }
  return { allowed: true, reason: "Exclusive admin role verified." };
}

export function canManageJobVacancy(
  actor: AuthenticatedActor,
  vacancy: { postedBy: string }
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (isActorModerator(actor)) {
    return { allowed: true, reason: "Admin/Moderator management access granted." };
  }
  if (vacancy.postedBy === actor.userId) {
    return { allowed: true, reason: "Vacancy owner access granted." };
  }
  return {
    allowed: false,
    reason: "FORBIDDEN: You do not have permission to manage this vacancy.",
  };
}

export function canApplyToJobVacancy(
  actor: AuthenticatedActor,
  vacancy: { status: string; moderationStatus: string }
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (vacancy.status !== "open" || vacancy.moderationStatus !== "approved") {
    return {
      allowed: false,
      reason: "This job opportunity is not currently open for applications.",
    };
  }
  return { allowed: true, reason: "Applicant authorized to apply." };
}

export function canAccessJobApplication(
  actor: AuthenticatedActor,
  application: { applicantId: string; vacancyPostedBy: string }
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (isActorModerator(actor)) {
    return { allowed: true, reason: "Admin/Moderator access granted." };
  }
  if (application.applicantId === actor.userId) {
    return { allowed: true, reason: "Applicant access granted." };
  }
  if (application.vacancyPostedBy === actor.userId) {
    return { allowed: true, reason: "Hiring manager access granted." };
  }
  return {
    allowed: false,
    reason: "FORBIDDEN: You do not have permission to access this application.",
  };
}

export function canManageBusinessPromotion(
  actor: AuthenticatedActor,
  promotion: { createdBy: string; businessId: string }
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (isActorModerator(actor)) {
    return { allowed: true, reason: "Admin/Moderator access granted." };
  }
  if (promotion.createdBy === actor.userId) {
    return { allowed: true, reason: "Promotion creator access granted." };
  }
  if (actor.businessMemberships) {
    const isMember = actor.businessMemberships.some(
      (m) => m.businessId === promotion.businessId && m.isActive
    );
    if (isMember) {
      return { allowed: true, reason: "Business member access granted." };
    }
  }
  return {
    allowed: false,
    reason: "FORBIDDEN: You do not have permission to manage this promotion.",
  };
}

export function canAccessBookingRecord(
  actor: AuthenticatedActor,
  booking: {
    id: string;
    customerId: string;
    professionalId: string | null;
    businessId: string | null;
    status: BookingStatus;
    quotedProfessionalIds?: readonly string[];
  }
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }

  if (isActorAdmin(actor)) {
    return { allowed: true, reason: "Admin access granted." };
  }

  if (booking.customerId === actor.userId) {
    return { allowed: true, reason: "Booking owner access granted." };
  }

  if (booking.businessId && actor.businessMemberships) {
    const hasMembership = actor.businessMemberships.some(
      (m) => m.businessId === booking.businessId && m.isActive
    );
    if (hasMembership) {
      return { allowed: true, reason: "Authorised business member access granted." };
    }
  }

  if (actor.professionalProfile) {
    const proId = actor.professionalProfile.id;
    if (booking.professionalId === proId) {
      return { allowed: true, reason: "Assigned professional access granted." };
    }
    if (booking.quotedProfessionalIds?.includes(proId)) {
      return { allowed: true, reason: "Quoting professional access granted." };
    }
    if (
      (booking.status === "open" || booking.status === "quoted") &&
      actor.professionalProfile.verificationStatus === "approved"
    ) {
      return {
        allowed: true,
        reason: "Verified professional marketplace discovery access granted.",
      };
    }
    return {
      allowed: false,
      reason:
        "FORBIDDEN: Unverified professionals cannot view open marketplace bookings or other professionals' jobs.",
    };
  }

  return {
    allowed: false,
    reason: "FORBIDDEN: Actor is not authorised to access this booking.",
  };
}

export function canSubmitQuotation(
  actor: AuthenticatedActor,
  bookingStatus: BookingStatus
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (!actor.professionalProfile) {
    return {
      allowed: false,
      reason: "FORBIDDEN: Only professional accounts can submit quotations.",
    };
  }
  if (actor.professionalProfile.verificationStatus !== "approved") {
    return {
      allowed: false,
      reason:
        "FORBIDDEN: Professional verification must be approved before submitting quotations.",
    };
  }
  if (bookingStatus !== "open" && bookingStatus !== "quoted") {
    return {
      allowed: false,
      reason: `INVALID_STATE_TRANSITION: Cannot quote on a booking with status '${bookingStatus}'.`,
    };
  }
  return { allowed: true, reason: "Verified professional allowed to submit quotation." };
}

export function canAccessBusinessResource(
  actor: AuthenticatedActor,
  targetBusinessId: string,
  operation: "read" | "write" | "owner_only"
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (isActorAdmin(actor)) {
    return { allowed: true, reason: "Admin access granted." };
  }

  const membership = actor.businessMemberships?.find(
    (m) => m.businessId === targetBusinessId && m.isActive
  );
  if (!membership) {
    return {
      allowed: false,
      reason: "FORBIDDEN: User is not an active member of this business.",
    };
  }

  if (operation === "read") {
    return { allowed: true, reason: "Business member read access granted." };
  }

  if (operation === "owner_only") {
    if (membership.isOwner || membership.memberRole === "owner") {
      return { allowed: true, reason: "Business owner access granted." };
    }
    return {
      allowed: false,
      reason: "FORBIDDEN: Only the business owner can perform this operation.",
    };
  }

  // operation === "write"
  if (
    membership.isOwner ||
    membership.memberRole === "owner" ||
    membership.memberRole === "admin" ||
    membership.memberRole === "facility_manager"
  ) {
    return {
      allowed: true,
      reason: "Authorised business manager write access granted.",
    };
  }

  return {
    allowed: false,
    reason: "FORBIDDEN: Business viewers have read-only access.",
  };
}

export function canModifyUserRoleOrVerification(
  actor: AuthenticatedActor,
  action: "grant_admin" | "approve_verification" | "read_audit_logs"
): AuthorizationDecision {
  if (isActorAdmin(actor)) {
    return {
      allowed: true,
      reason: `Admin authorised to perform '${action}'.`,
    };
  }
  return {
    allowed: false,
    reason: `FORBIDDEN: Ordinary users and professionals cannot perform '${action}'.`,
  };
}

export function canAccessPrivateStorageObject(
  actor: AuthenticatedActor,
  bucketId: StorageBucketId,
  storagePath: string,
  context?: {
    bookingCustomerId?: string;
    bookingProfessionalUserId?: string;
    disputeParticipantUserIds?: readonly string[];
  }
): AuthorizationDecision {
  if (!actor.isActive || actor.isSuspended) {
    return { allowed: false, reason: "Account is inactive or suspended." };
  }
  if (isActorAdmin(actor)) {
    return { allowed: true, reason: "Admin storage access granted." };
  }

  const segments = storagePath.split("/").filter(Boolean);
  if (bucketId === "verification-documents") {
    const ownerUserId = segments[0];
    if (ownerUserId === actor.userId) {
      return { allowed: true, reason: "Document owner access granted." };
    }
    return {
      allowed: false,
      reason:
        "FORBIDDEN: Cannot access another professional's private verification documents.",
    };
  }

  if (bucketId === "service-request-media") {
    const uploaderUserId = segments[1];
    if (
      uploaderUserId === actor.userId ||
      context?.bookingCustomerId === actor.userId ||
      context?.bookingProfessionalUserId === actor.userId
    ) {
      return { allowed: true, reason: "Booking participant media access granted." };
    }
    return {
      allowed: false,
      reason: "FORBIDDEN: Cannot access private attachments of an unrelated booking.",
    };
  }

  if (bucketId === "maintenance-and-disputes") {
    const uploaderUserId = segments[1];
    if (
      uploaderUserId === actor.userId ||
      context?.disputeParticipantUserIds?.includes(actor.userId)
    ) {
      return { allowed: true, reason: "Dispute participant access granted." };
    }
    return {
      allowed: false,
      reason: "FORBIDDEN: Cannot access private maintenance or dispute files.",
    };
  }

  return { allowed: true, reason: "Public bucket read allowed." };
}
