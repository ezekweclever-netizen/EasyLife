-- =============================================================================
-- EasyLife Migration: Allow Custom Selectable Input Values
-- Relaxes rigid text allowlist CHECK constraints on user-facing selectable
-- fields so "Other / Enter your own" custom text entries persist cleanly
-- without breaking any existing predefined options or records.
-- =============================================================================

BEGIN;

-- 1. job_vacancies: allow custom employment_type, workplace_type, salary_period
ALTER TABLE public.job_vacancies
  DROP CONSTRAINT IF EXISTS job_vacancies_employment_type_check;
ALTER TABLE public.job_vacancies
  ADD CONSTRAINT job_vacancies_employment_type_check
  CHECK (char_length(trim(employment_type)) >= 2 AND char_length(employment_type) <= 80);

ALTER TABLE public.job_vacancies
  DROP CONSTRAINT IF EXISTS job_vacancies_workplace_type_check;
ALTER TABLE public.job_vacancies
  ADD CONSTRAINT job_vacancies_workplace_type_check
  CHECK (char_length(trim(workplace_type)) >= 2 AND char_length(workplace_type) <= 80);

ALTER TABLE public.job_vacancies
  DROP CONSTRAINT IF EXISTS job_vacancies_salary_period_check;
ALTER TABLE public.job_vacancies
  ADD CONSTRAINT job_vacancies_salary_period_check
  CHECK (char_length(trim(salary_period)) >= 2 AND char_length(salary_period) <= 60);

-- 2. professional_profiles: allow custom provider_type (in addition to predefined options)
ALTER TABLE public.professional_profiles
  DROP CONSTRAINT IF EXISTS professional_profiles_provider_type_check;
ALTER TABLE public.professional_profiles
  ADD CONSTRAINT professional_profiles_provider_type_check
  CHECK (char_length(trim(provider_type)) >= 2 AND char_length(provider_type) <= 80);

COMMIT;
