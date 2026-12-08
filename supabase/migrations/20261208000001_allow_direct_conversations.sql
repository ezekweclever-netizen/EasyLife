-- Allow direct Customer <-> Professional inquiry conversations (started from a
-- Professional Profile before a booking exists) to reuse the existing shared
-- `public.conversations` table without introducing a duplicate messaging table.
-- Existing booking-linked conversations remain uniquely constrained by
-- `conversations_booking_id_unique` (PostgreSQL UNIQUE permits multiple NULLs).

ALTER TABLE public.conversations
  ALTER COLUMN booking_id DROP NOT NULL;
