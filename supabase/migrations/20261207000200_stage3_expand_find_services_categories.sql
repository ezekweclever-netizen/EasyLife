-- ============================================================================
-- EasyLife Stage 3 — Expansion of Find Services Categories & Marketplace Schema
-- 12 Parent Sectors (A–L) + Expanded Subcategories (~191 total)
-- Preserves 100% of existing category UUIDs, bookings, services, and pro links.
-- Idempotent & transactional.
-- ============================================================================

BEGIN;

-- 1. Extend provider_type validation in enforce_service_hierarchy_and_eligibility()
CREATE OR REPLACE FUNCTION public.enforce_service_hierarchy_and_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cat_parent UUID;
  v_cat_deleted TIMESTAMPTZ;
  v_sub_parent UUID;
  v_sub_deleted TIMESTAMPTZ;
  v_ptype TEXT;
BEGIN
  NEW.name := trim(NEW.name);
  NEW.slug := lower(trim(NEW.slug));
  NEW.service_code := upper(trim(NEW.service_code));

  SELECT parent_id, deleted_at
  INTO v_cat_parent, v_cat_deleted
  FROM public.service_categories
  WHERE id = NEW.category_id;

  IF NOT FOUND OR v_cat_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'HIERARCHY_ERROR: Active main category % does not exist.', NEW.category_id;
  END IF;

  IF v_cat_parent IS NOT NULL THEN
    RAISE EXCEPTION 'HIERARCHY_ERROR: services.category_id (%) must reference a top-level main category (parent_id IS NULL).', NEW.category_id;
  END IF;

  IF NEW.subcategory_id IS NOT NULL THEN
    IF NEW.subcategory_id = NEW.category_id THEN
      RAISE EXCEPTION 'HIERARCHY_ERROR: subcategory_id cannot equal category_id.';
    END IF;

    SELECT parent_id, deleted_at
    INTO v_sub_parent, v_sub_deleted
    FROM public.service_categories
    WHERE id = NEW.subcategory_id;

    IF NOT FOUND OR v_sub_deleted IS NOT NULL THEN
      RAISE EXCEPTION 'HIERARCHY_ERROR: Active subcategory % does not exist.', NEW.subcategory_id;
    END IF;

    IF v_sub_parent IS DISTINCT FROM NEW.category_id THEN
      RAISE EXCEPTION 'HIERARCHY_ERROR: Subcategory % belongs to parent %, not category %.', NEW.subcategory_id, v_sub_parent, NEW.category_id;
    END IF;
  END IF;

  FOREACH v_ptype IN ARRAY NEW.eligible_provider_types LOOP
    IF v_ptype NOT IN (
      'trade_technician',
      'general_artisan',
      'dispatch_rider',
      'property_agent',
      'freelancer',
      'technical_specialist',
      'consultant',
      'service_business',
      'agency'
    ) THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Unsupported eligible_provider_types entry "%".', v_ptype;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

-- 2. Add portfolio_photos JSONB gallery column to professional_profiles
ALTER TABLE public.professional_profiles
  ADD COLUMN IF NOT EXISTS portfolio_photos JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Upsert the 8 new top-level Parent Sectors (parent_id IS NULL)
INSERT INTO public.service_categories (
  id, parent_id, name, slug, description, icon_name, image_url, keywords,
  default_commission_bps, is_active, display_order, is_featured, is_popular, show_on_homepage, metadata
) VALUES
  (
    '10000000-0000-4000-8000-000000000021', NULL,
    'Home & Property Maintenance', 'home-property-maintenance',
    'Plumbing, electrical, solar, inverters, generators, AC, cleaning, pest control, painting, carpentry, appliances, and property upkeep.',
    'wrench', '/categories/home-repairs.png',
    ARRAY['home maintenance','plumbing','electrical','solar','inverter','generator','ac repair','cleaning','fumigation','painting','carpentry','appliance','facility management']::text[],
    1000, true, 1, true, true, true, '{"sector":"A"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000022', NULL,
    'Technology & IT Services', 'technology-it-services',
    'Laptop and phone repairs, website & mobile app development, networking, Wi-Fi, CCTV, cybersecurity, cloud, data, AI chatbots, POS, and servers.',
    'laptop', NULL,
    ARRAY['technology','it support','laptop repair','phone repair','website development','mobile app','cctv','networking','wifi','cybersecurity','cloud','data analysis','ai chatbot','pos','printer']::text[],
    1000, true, 2, true, true, true, '{"sector":"B"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000023', NULL,
    'Digital Marketing & Creative Services', 'digital-marketing-creative-services',
    'Graphic design, branding, social media management, Meta/TikTok ads, SEO, copywriting, photography, videography, animation, and printing.',
    'megaphone', NULL,
    ARRAY['digital marketing','graphic design','logo','social media','seo','content writing','copywriting','video editing','photography','videography','animation','podcast','youtube','printing']::text[],
    1000, true, 3, true, true, true, '{"sector":"C"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000024', NULL,
    'Business & Professional Support', 'business-professional-support',
    'Accounting, tax advisory, CAC business registration, business plans, consulting, payroll, HR, recruitment, virtual assistants, and compliance.',
    'briefcase', '/categories/professional-business.png',
    ARRAY['accounting','bookkeeping','tax','cac registration','business plan','consulting','payroll','hr','recruitment','virtual assistant','project management','procurement','proposal','tender','compliance']::text[],
    1000, true, 4, true, false, true, '{"sector":"D"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000025', NULL,
    'Construction, Interior & Engineering Services', 'construction-interior-engineering-services',
    'Architecture, structural engineering, building construction, interior design & decor, furniture making, aluminium, glass, roofing, welding, and fencing.',
    'building', NULL,
    ARRAY['construction','architecture','structural engineering','interior design','interior decoration','furniture','aluminium','glass','roofing','tiling','pop','welding','fencing','building inspection']::text[],
    1000, true, 6, true, false, true, '{"sector":"F"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000026', NULL,
    'Education & Training', 'education-training',
    'Home & online tutoring, maths & science, coding, computer & digital skills, IELTS, certifications, CV & interview prep, music, and vocational training.',
    'graduation-cap', NULL,
    ARRAY['tutoring','home tutor','maths','science','coding','computer training','digital skills','ielts','ican','acca','career coaching','cv writing','music lessons','vocational']::text[],
    1000, true, 7, false, true, true, '{"sector":"G"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000027', NULL,
    'Agriculture & Environmental Services', 'agriculture-environmental-services',
    'Farm management, agro consultancy, poultry, fish farming, irrigation, farm machinery repairs, waste collection, pest control, and water treatment.',
    'leaf', NULL,
    ARRAY['agriculture','farm management','poultry','fish farming','irrigation','tractor','landscaping','waste collection','waste disposal','fumigation','water treatment','environmental']::text[],
    1000, true, 11, false, false, true, '{"sector":"K"}'::jsonb
  ),
  (
    '10000000-0000-4000-8000-000000000028', NULL,
    'Industrial, Engineering & Specialist Technical Services', 'industrial-engineering-specialist-technical',
    'Mechanical & industrial electrical engineering, coded welding, plant & turbine maintenance, commercial HVAC, marine, NDT inspection, drones, CAD, and oil & gas support.',
    'factory', NULL,
    ARRAY['industrial','mechanical engineering','industrial electrical','coded welding','turbine','commercial hvac','marine','ndt','inspection','drone survey','cad drafting','oil and gas','industrial cleaning']::text[],
    1000, true, 12, false, false, true,
    '{"sector":"L","specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  slug = EXCLUDED.slug,
  description = EXCLUDED.description,
  icon_name = EXCLUDED.icon_name,
  keywords = EXCLUDED.keywords,
  display_order = EXCLUDED.display_order,
  is_active = true,
  show_on_homepage = EXCLUDED.show_on_homepage,
  metadata = EXCLUDED.metadata,
  deleted_at = NULL,
  updated_at = now();

-- 4. Rename & expand the 4 existing sector-aligned Parent Categories in-place (exact UUIDs preserved!)
UPDATE public.service_categories SET
  name = 'Automotive & Transportation Services',
  slug = 'automotive-transportation-services',
  description = 'Vehicle mechanical & auto electrical repairs, OBD diagnostics, car AC, tyres, mobile car wash, detailing, towing, motorcycles, fleet care, and chauffeurs.',
  icon_name = 'car',
  keywords = ARRAY['automotive','mechanic','auto electrical','car diagnostics','car ac','car battery','tyre','vulcaniser','car wash','detailing','towing','bodywork','motorcycle','fleet','chauffeur','driver']::text[],
  display_order = 5,
  is_active = true,
  is_featured = true,
  show_on_homepage = true,
  metadata = COALESCE(metadata, '{}'::jsonb) || '{"sector":"E","legacy_slug":"auto-electrical-services"}'::jsonb,
  deleted_at = NULL,
  updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000012';

UPDATE public.service_categories SET
  name = 'Beauty, Fashion & Personal Services',
  slug = 'beauty-fashion-personal-services',
  description = 'Hairdressing, barbering, makeup, nails, fashion design, tailoring & alterations, personal styling, spa, massage, personal shopping, fitness, and laundry.',
  icon_name = 'scissors',
  keywords = ARRAY['beauty','hairdressing','barbering','makeup','nails','fashion design','tailoring','styling','spa','massage','personal shopping','fitness','laundry','dry cleaning']::text[],
  display_order = 8,
  is_active = true,
  is_popular = true,
  show_on_homepage = true,
  metadata = COALESCE(metadata, '{}'::jsonb) || '{"sector":"H","legacy_slug":"beauty-personal-care"}'::jsonb,
  deleted_at = NULL,
  updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000015';

UPDATE public.service_categories SET
  name = 'Logistics, Delivery & Moving Services',
  slug = 'logistics-delivery-moving-services',
  description = 'Local dispatch riders, package & courier delivery, interstate waybill, home & office moving, furniture transport, warehousing, freight forwarding, and vehicle hire.',
  icon_name = 'truck',
  keywords = ARRAY['logistics','dispatch rider','delivery','courier','interstate','moving','relocation','furniture transport','warehouse','freight','vehicle hire','pickup']::text[],
  display_order = 9,
  is_active = true,
  is_popular = true,
  show_on_homepage = true,
  metadata = COALESCE(metadata, '{}'::jsonb) || '{"sector":"I","legacy_slug":"moving-relocation-services"}'::jsonb,
  deleted_at = NULL,
  updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000013';

UPDATE public.service_categories SET
  name = 'Events & Hospitality Services',
  slug = 'events-hospitality-services',
  description = 'Event & wedding planning, catering, private chefs, decoration, event photo & video, DJs, MCs, live entertainment, tent/chair/equipment rentals, security, and hospitality.',
  icon_name = 'calendar',
  keywords = ARRAY['events','event planning','wedding','catering','private chef','decoration','event photography','videography','dj','mc','live band','tent rental','chair rental','event security','hospitality']::text[],
  display_order = 10,
  is_active = true,
  show_on_homepage = true,
  metadata = COALESCE(metadata, '{}'::jsonb) || '{"sector":"J","legacy_slug":"event-planning-services"}'::jsonb,
  deleted_at = NULL,
  updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000016';

-- 5. Safe Zero-Breakage Re-Parenting of Existing Home-Trade & Utility Categories
-- Step 5A: Temporarily clear subcategory_id on services under legacy parents being re-parented
--          and re-point their category_id to the new top-level Parent Sector first.
UPDATE public.services SET
  category_id = '10000000-0000-4000-8000-000000000021',
  subcategory_id = NULL,
  updated_at = now()
WHERE category_id IN (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000006',
  '10000000-0000-4000-8000-000000000007',
  '10000000-0000-4000-8000-000000000008',
  '10000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000017'
) AND id <> '20000000-0000-4000-8000-000000000010';

-- Commercial Chiller & Standing AC moves to Sector L (Industrial)
UPDATE public.services SET
  category_id = '10000000-0000-4000-8000-000000000028',
  subcategory_id = NULL,
  updated_at = now()
WHERE id = '20000000-0000-4000-8000-000000000010';

-- Laundry service moves to Sector H (Beauty, Fashion & Personal Services)
UPDATE public.services SET
  category_id = '10000000-0000-4000-8000-000000000015',
  subcategory_id = NULL,
  updated_at = now()
WHERE category_id = '10000000-0000-4000-8000-000000000014';

-- Step 5B: Promote the 6 reusable existing subcategories directly under their new Parent Sectors (exact UUIDs preserved!)
UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Solar Panel Installation', display_order = 4, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000010';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Inverter Installation & Repairs', display_order = 5, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000105';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Pest Control & Fumigation', display_order = 9, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000009';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Locksmith Services', display_order = 16, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000110';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'POP Installation', display_order = 15, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000115';

UPDATE public.service_categories SET
  parent_id = '10000000-0000-4000-8000-000000000028',
  name = 'Commercial HVAC Services',
  display_order = 7,
  is_active = true,
  deleted_at = NULL,
  metadata = COALESCE(metadata, '{}'::jsonb) || '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb,
  updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000107';

-- Step 5C: Soft-archive obsolete intermediate wrapper subcategories (no active services or pros reference them)
UPDATE public.service_categories SET
  is_active = false,
  show_on_homepage = false,
  deleted_at = COALESCE(deleted_at, now()),
  updated_at = now()
WHERE id IN (
  '10000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000102',
  '10000000-0000-4000-8000-000000000103',
  '10000000-0000-4000-8000-000000000104',
  '10000000-0000-4000-8000-000000000106',
  '10000000-0000-4000-8000-000000000108',
  '10000000-0000-4000-8000-000000000109',
  '10000000-0000-4000-8000-000000000111',
  '10000000-0000-4000-8000-000000000112',
  '10000000-0000-4000-8000-000000000113',
  '10000000-0000-4000-8000-000000000114',
  '10000000-0000-4000-8000-000000000116',
  '10000000-0000-4000-8000-000000000117',
  '10000000-0000-4000-8000-000000000118',
  '10000000-0000-4000-8000-000000000122',
  '10000000-0000-4000-8000-000000000126'
);

-- Step 5D: Convert the 11 legacy parents into Subcategories under their new Parent Sectors (exact UUIDs preserved!)
UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Plumbing & Water Systems', display_order = 1, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000001';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Electrical Installation & Repairs', display_order = 2, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000002';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Generator Maintenance & Repairs', display_order = 3, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000004';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Air Conditioning & Refrigeration', display_order = 7, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000003';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Cleaning & Housekeeping', display_order = 8, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000006';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Painting & Decoration', display_order = 10, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000007';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Carpentry & Furniture Repairs', display_order = 11, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000005';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Tiling & Flooring', display_order = 13, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000011';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Appliance Repairs', display_order = 17, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000008';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000021', name = 'Everyday Tasks & Chores', display_order = 21, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000017';

UPDATE public.service_categories SET parent_id = '10000000-0000-4000-8000-000000000015', name = 'Laundry & Dry Cleaning', display_order = 12, show_on_homepage = false, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000014';

-- Step 5E: Re-attach subcategory_id on all 24 migrated public.services rows cleanly
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000001' WHERE id IN ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000004');
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000010' WHERE id = '20000000-0000-4000-8000-000000000005';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000002' WHERE id IN ('20000000-0000-4000-8000-000000000006','20000000-0000-4000-8000-000000000008');
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000105' WHERE id = '20000000-0000-4000-8000-000000000007';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000003' WHERE id = '20000000-0000-4000-8000-000000000009';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000107' WHERE id = '20000000-0000-4000-8000-000000000010';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000004' WHERE id IN ('20000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000012');
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000110' WHERE id = '20000000-0000-4000-8000-000000000013';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000005' WHERE id = '20000000-0000-4000-8000-000000000014';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000006' WHERE id IN ('20000000-0000-4000-8000-000000000015','20000000-0000-4000-8000-000000000017');
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000009' WHERE id = '20000000-0000-4000-8000-000000000016';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000007' WHERE id = '20000000-0000-4000-8000-000000000018';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000115' WHERE id = '20000000-0000-4000-8000-000000000019';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000008' WHERE id IN ('20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000021');
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000011' WHERE id = '20000000-0000-4000-8000-000000000022';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000014' WHERE id = '20000000-0000-4000-8000-000000000026';
UPDATE public.services SET subcategory_id = '10000000-0000-4000-8000-000000000017' WHERE id = '20000000-0000-4000-8000-000000000030';

-- Step 5F: Preserve existing historical bookings by linking parent category_id + preserved subcategory_id
UPDATE public.bookings SET
  subcategory_id = COALESCE(subcategory_id, category_id),
  category_id = '10000000-0000-4000-8000-000000000021',
  updated_at = now()
WHERE category_id IN (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000006',
  '10000000-0000-4000-8000-000000000007',
  '10000000-0000-4000-8000-000000000008',
  '10000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000017'
);

UPDATE public.bookings SET
  subcategory_id = COALESCE(subcategory_id, category_id),
  category_id = '10000000-0000-4000-8000-000000000015',
  updated_at = now()
WHERE category_id = '10000000-0000-4000-8000-000000000014';

-- Step 5G: Align names & ordering of the 6 preserved subcategories under the 4 renamed parents
UPDATE public.service_categories SET name = 'Vehicle Diagnostics', display_order = 1, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000119';

UPDATE public.service_categories SET name = 'Auto Electrical Repairs', display_order = 2, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000120';

UPDATE public.service_categories SET name = 'Moving & Relocation', display_order = 1, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000121';

UPDATE public.service_categories SET name = 'Barbering', display_order = 1, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000123';

UPDATE public.service_categories SET name = 'Makeup Services', display_order = 2, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000124';

UPDATE public.service_categories SET name = 'Event Planning', display_order = 1, is_active = true, deleted_at = NULL, updated_at = now()
WHERE id = '10000000-0000-4000-8000-000000000125';

-- 6. Upsert all 163 expanded subcategories across Sectors A–L
INSERT INTO public.service_categories (
  parent_id, name, slug, description, icon_name, keywords,
  default_commission_bps, is_active, display_order, is_featured, is_popular, show_on_homepage, metadata
) VALUES
  ('10000000-0000-4000-8000-000000000021', 'Battery Installation & Replacement', 'battery-installation-replacement', 'Inverter deep-cycle, lithium, and tubular battery supply, installation, and replacement.', 'zap', ARRAY['battery', 'inverter battery', 'lithium', 'tubular battery', 'solar battery']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000021', 'Roofing & Ceiling Installation', 'roofing-ceiling-installation', 'Residential roof leak repairs, roofing sheets, trusses, and ceiling installation.', 'hammer', ARRAY['roofing', 'roof leak', 'ceiling', 'stone coated', 'aluminium roof']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000021', 'Aluminium & Glass Installation', 'aluminium-glass-installation', 'Aluminium windows, sliding doors, shower cubicles, and glass repairs.', 'grid', ARRAY['aluminium', 'glass', 'sliding door', 'casement window', 'shower cubicle']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000021', 'Landscaping & Gardening', 'landscaping-gardening', 'Lawn mowing, compound gardening, interlocking care, and residential landscaping.', 'leaf', ARRAY['landscaping', 'gardening', 'lawn', 'flowers', 'compound care']::text[], 1000, true, 18, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000021', 'Property Maintenance', 'property-maintenance', 'Ongoing residential and estate upkeep, preventive maintenance, and handyman care (non-real-estate).', 'wrench', ARRAY['property maintenance', 'estate upkeep', 'handyman', 'preventive maintenance']::text[], 1000, true, 19, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000021', 'Facility Management', 'facility-management', 'Integrated building operations, office maintenance, and commercial facility care.', 'building', ARRAY['facility management', 'office maintenance', 'building operations', 'estate facility']::text[], 1000, true, 20, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Computer & Laptop Repairs', 'computer-laptop-repairs', 'Laptop screen, battery, motherboard, keyboard, and hardware repairs.', 'laptop', ARRAY['laptop repair', 'computer repair', 'screen replacement', 'macbook', 'hp', 'dell']::text[], 1000, true, 1, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Desktop Computer Maintenance', 'desktop-computer-maintenance', 'Desktop PC assembly, upgrades, cooling, and routine maintenance.', 'laptop', ARRAY['desktop', 'pc maintenance', 'workstation', 'ram upgrade', 'ssd']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Smartphone & Tablet Repairs', 'smartphone-tablet-repairs', 'iPhone, Android phone, and tablet screen, charging port, and battery repairs.', 'laptop', ARRAY['phone repair', 'iphone repair', 'android repair', 'tablet repair', 'screen fix']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Software Installation & Troubleshooting', 'software-installation-troubleshooting', 'OS installation, Office suite setup, driver fixes, and software troubleshooting.', 'laptop', ARRAY['software', 'windows install', 'macos', 'troubleshooting', 'drivers']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Website Development', 'website-development', 'Business websites, landing pages, CMS setups, and responsive web design.', 'laptop', ARRAY['website', 'web developer', 'web design', 'wordpress', 'nextjs', 'react']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'E-Commerce Website Development', 'ecommerce-website-development', 'Online stores with Paystack checkout, inventory, and delivery integration.', 'laptop', ARRAY['ecommerce', 'online store', 'shopify', 'woocommerce', 'paystack store']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Mobile Application Development', 'mobile-application-development', 'Android, iOS, Flutter, and React Native mobile app development.', 'laptop', ARRAY['mobile app', 'android app', 'ios app', 'flutter', 'react native']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Custom Software Development', 'custom-software-development', 'Bespoke ERP, SaaS, internal tools, and enterprise software engineering.', 'laptop', ARRAY['custom software', 'saas', 'erp', 'backend', 'api development']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'IT Support & Consultancy', 'it-support-consultancy', 'Helpdesk support, IT strategy, hardware procurement, and managed IT.', 'laptop', ARRAY['it support', 'it consultant', 'helpdesk', 'tech support', 'managed it']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Computer Networking', 'computer-networking', 'Office LAN cabling, switches, structured cabling, and network diagnostics.', 'laptop', ARRAY['networking', 'lan', 'ethernet', 'structured cabling', 'cisco', 'mikrotik']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Wi-Fi & Router Installation', 'wifi-router-installation', 'Starlink, fibre, mesh Wi-Fi, access points, and router configuration.', 'laptop', ARRAY['wifi', 'router', 'starlink', 'mesh wifi', 'internet setup', 'access point']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'CCTV Installation & Maintenance', 'cctv-installation-maintenance', 'HD/IP security cameras, DVR/NVR setup, solar CCTV, and remote viewing.', 'laptop', ARRAY['cctv', 'security camera', 'hikvision', 'dahua', 'surveillance']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Access Control Installation', 'access-control-installation', 'Biometric doors, keycard readers, intercoms, and smart gate access.', 'laptop', ARRAY['access control', 'biometric', 'intercom', 'smart lock', 'time attendance']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Cybersecurity Services', 'cybersecurity-services', 'Security audits, vulnerability assessments, firewall setup, and penetration testing.', 'laptop', ARRAY['cybersecurity', 'security audit', 'pentest', 'firewall', 'infosec']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Malware Removal & Computer Security', 'malware-removal-computer-security', 'Virus cleanup, ransomware recovery, antivirus setup, and endpoint protection.', 'laptop', ARRAY['malware', 'virus removal', 'antivirus', 'computer security']::text[], 1000, true, 15, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Cloud Setup & Management', 'cloud-setup-management', 'AWS, Google Cloud, Azure, Microsoft 365, and Google Workspace administration.', 'laptop', ARRAY['cloud', 'aws', 'azure', 'gcp', 'google workspace', 'microsoft 365']::text[], 1000, true, 16, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Data Recovery', 'data-recovery', 'Deleted file recovery from hard drives, SSDs, flash drives, and phones.', 'laptop', ARRAY['data recovery', 'hard drive recovery', 'lost files', 'ssd recovery']::text[], 1000, true, 17, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Database Management', 'database-management', 'PostgreSQL, MySQL, SQL Server administration, backups, and tuning.', 'laptop', ARRAY['database', 'postgresql', 'mysql', 'dba', 'sql']::text[], 1000, true, 18, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Data Analysis', 'data-analysis', 'Power BI, Excel dashboards, Python analytics, and business reporting.', 'laptop', ARRAY['data analysis', 'power bi', 'excel', 'analytics', 'data science']::text[], 1000, true, 19, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'AI Chatbot Development', 'ai-chatbot-development', 'WhatsApp, web, and customer-service AI chatbots and LLM integrations.', 'laptop', ARRAY['ai chatbot', 'whatsapp bot', 'chatgpt', 'ai agent', 'llm']::text[], 1000, true, 20, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Business Process Automation', 'business-process-automation', 'Workflow automation, CRM integrations, Zapier/Make/n8n, and custom scripts.', 'laptop', ARRAY['automation', 'workflow', 'n8n', 'zapier', 'crm automation']::text[], 1000, true, 21, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'POS Installation & Technical Support', 'pos-installation-technical-support', 'Retail POS hardware, barcode scanners, receipt printers, and POS software setup.', 'laptop', ARRAY['pos', 'point of sale', 'supermarket pos', 'barcode', 'receipt printer']::text[], 1000, true, 22, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Printer Repairs & Maintenance', 'printer-repairs-maintenance', 'LaserJet, Inkjet, photocopier, and office multifunction printer servicing.', 'laptop', ARRAY['printer repair', 'photocopier', 'toner', 'hp printer', 'epson']::text[], 1000, true, 23, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000022', 'Server Installation & Maintenance', 'server-installation-maintenance', 'On-premise server racks, Linux/Windows Server setup, UPS, and maintenance.', 'laptop', ARRAY['server', 'linux server', 'windows server', 'data centre', 'rack setup']::text[], 1000, true, 24, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Graphic Design', 'graphic-design', 'Flyers, social posts, pitch decks, brochures, and marketing visuals.', 'megaphone', ARRAY['graphic design', 'flyer', 'poster', 'brochure', 'canva', 'photoshop']::text[], 1000, true, 1, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Logo Design & Brand Identity', 'logo-design-brand-identity', 'Logos, brand guidelines, typography, packaging, and corporate identity.', 'megaphone', ARRAY['logo design', 'brand identity', 'branding', 'visual identity']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Social Media Management', 'social-media-management', 'Content calendars, community management, and daily page growth.', 'megaphone', ARRAY['social media', 'instagram manager', 'community manager', 'page management']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Digital Marketing', 'digital-marketing', 'Full-funnel online marketing strategy, lead generation, and analytics.', 'megaphone', ARRAY['digital marketing', 'online marketing', 'lead generation', 'growth marketing']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Facebook & Instagram Advertising', 'facebook-instagram-advertising', 'Meta Ads campaign setup, audience targeting, and conversion optimisation.', 'megaphone', ARRAY['facebook ads', 'instagram ads', 'meta ads', 'sponsored ads']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'TikTok Marketing', 'tiktok-marketing', 'Short-form TikTok content strategy, creator campaigns, and TikTok Ads.', 'megaphone', ARRAY['tiktok', 'tiktok marketing', 'tiktok ads', 'short video']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Search Engine Optimisation', 'search-engine-optimisation', 'On-page SEO, technical SEO, Google Business Profile, and search ranking.', 'megaphone', ARRAY['seo', 'search engine optimisation', 'google ranking', 'local seo']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Content Writing', 'content-writing', 'Blog articles, website content, newsletters, and thought leadership.', 'megaphone', ARRAY['content writing', 'blog writer', 'articles', 'web content']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Copywriting', 'copywriting', 'Sales pages, ad copy, product descriptions, and persuasive brand messaging.', 'megaphone', ARRAY['copywriting', 'sales copy', 'ad copy', 'email copy']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Video Editing', 'video-editing', 'Reels, YouTube edits, corporate videos, colour grading, and subtitles.', 'megaphone', ARRAY['video editing', 'reels', 'premiere pro', 'capcut', 'davinci']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Photography', 'photography', 'Portrait, corporate, lifestyle, studio, and commercial photography.', 'megaphone', ARRAY['photography', 'photographer', 'studio shoot', 'corporate portraits']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Videography', 'videography', 'Commercial shoots, documentaries, interviews, and promotional video production.', 'megaphone', ARRAY['videography', 'videographer', 'video production', 'commercial video']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Product Photography', 'product-photography', 'Clean e-commerce, food, fashion, and catalogue product photography.', 'megaphone', ARRAY['product photography', 'ecommerce photos', 'food photography']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Animation & Motion Graphics', 'animation-motion-graphics', '2D/3D explainer videos, logo reveals, and motion graphics.', 'megaphone', ARRAY['animation', 'motion graphics', 'explainer video', 'after effects', '3d']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Podcast Production', 'podcast-production', 'Podcast recording, audio mixing, video podcasting, and distribution.', 'megaphone', ARRAY['podcast', 'audio editing', 'podcast studio', 'sound mixing']::text[], 1000, true, 15, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'YouTube Channel Management', 'youtube-channel-management', 'YouTube strategy, thumbnails, SEO, publishing, and channel growth.', 'megaphone', ARRAY['youtube', 'youtube manager', 'thumbnails', 'channel growth']::text[], 1000, true, 16, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000023', 'Printing & Promotional Design', 'printing-promotional-design', 'Business cards, banners, branded merch, packaging, and print-ready artwork.', 'megaphone', ARRAY['printing', 'banners', 'business cards', 'branded merch', 'promotional']::text[], 1000, true, 17, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Accounting & Bookkeeping', 'accounting-bookkeeping', 'Monthly bookkeeping, financial statements, reconciliation, and audit prep.', 'briefcase', ARRAY['accounting', 'bookkeeping', 'accountant', 'quickbooks', 'sage', 'financial statements']::text[], 1000, true, 1, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Tax Preparation & Advisory', 'tax-preparation-advisory', 'FIRS/State tax filing, VAT, PAYE, withholding tax, and tax compliance.', 'briefcase', ARRAY['tax', 'firs', 'vat', 'paye', 'tax advisory', 'tax clearance']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Business Registration Assistance', 'business-registration-assistance', 'CAC business name/company registration, post-incorporation, and TIN setup.', 'briefcase', ARRAY['cac', 'business registration', 'company registration', 'tin', 'scuml']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Business Plan Development', 'business-plan-development', 'Investor-ready business plans, financial projections, and pitch decks.', 'briefcase', ARRAY['business plan', 'financial projections', 'pitch deck', 'feasibility study']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Business Consulting', 'business-consulting', 'SME strategy, operations turnaround, market entry, and growth advisory.', 'briefcase', ARRAY['business consulting', 'strategy', 'sme consultant', 'management consulting']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Financial Record Management', 'financial-record-management', 'Expense tracking, ledger cleanup, inventory accounting, and cashflow reports.', 'briefcase', ARRAY['financial records', 'cashflow', 'ledger', 'inventory records']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Payroll Management', 'payroll-management', 'Monthly staff payroll processing, payslips, pension, and statutory remittances.', 'briefcase', ARRAY['payroll', 'payslip', 'pension', 'nhf', 'staff salary']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Human Resource Management', 'human-resource-management', 'HR policies, staff handbooks, performance appraisals, and employee relations.', 'briefcase', ARRAY['hr', 'human resources', 'staff handbook', 'hr policy']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Recruitment Assistance', 'recruitment-assistance', 'Candidate sourcing, screening, shortlisting, and interview coordination.', 'briefcase', ARRAY['recruitment', 'hiring', 'headhunting', 'talent sourcing']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Administrative Assistance', 'administrative-assistance', 'Office documentation, scheduling, data entry, and executive admin support.', 'briefcase', ARRAY['admin assistant', 'data entry', 'office support', 'secretarial']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Virtual Assistant Services', 'virtual-assistant-services', 'Remote inbox management, calendar scheduling, research, and client follow-up.', 'briefcase', ARRAY['virtual assistant', 'va', 'remote assistant', 'executive assistant']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Project Management', 'project-management', 'Project planning, vendor coordination, milestone tracking, and delivery.', 'briefcase', ARRAY['project management', 'pmp', 'project manager', 'agile', 'delivery']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Procurement & Sourcing', 'procurement-sourcing', 'Supplier sourcing, vendor comparison, purchasing, and supply coordination.', 'briefcase', ARRAY['procurement', 'sourcing', 'purchasing', 'vendor management']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Business Proposal Writing', 'business-proposal-writing', 'Corporate proposals, partnership decks, grant applications, and company profiles.', 'briefcase', ARRAY['proposal writing', 'company profile', 'grant writing', 'corporate proposal']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Tender & Bid Documentation Assistance', 'tender-bid-documentation-assistance', 'Public and corporate tender preparation, BOQ packaging, and bid compliance.', 'briefcase', ARRAY['tender', 'bid documentation', 'rfp', 'rfq', 'public procurement']::text[], 1000, true, 15, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000024', 'Compliance & Documentation Support', 'compliance-documentation-support', 'Regulatory filings, NAFDAC/SON/NSITF/PENCOM/ITF compliance support.', 'briefcase', ARRAY['compliance', 'nafdac', 'pencom', 'itf', 'nsitf', 'regulatory']::text[], 1000, true, 16, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Vehicle Mechanical Repairs', 'vehicle-mechanical-repairs', 'Engine, transmission, suspension, brake, and general auto mechanic repairs.', 'car', ARRAY['mechanic', 'car repair', 'engine repair', 'brake pads', 'gearbox', 'suspension']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Car Air Conditioning Repairs', 'car-air-conditioning-repairs', 'Auto AC gas refill, compressor repair, condenser, and cabin cooling fix.', 'car', ARRAY['car ac', 'auto ac', 'car air conditioning', 'ac gas']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Car Battery Replacement', 'car-battery-replacement', 'On-site car battery testing, jump-start, and replacement.', 'car', ARRAY['car battery', 'jump start', 'battery replacement', 'auto battery']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Tyre Replacement & Vulcanising', 'tyre-replacement-vulcanising', 'Mobile vulcanising, puncture repair, tyre changing, and wheel balancing.', 'car', ARRAY['tyre', 'vulcaniser', 'puncture', 'wheel alignment', 'flat tyre']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Mobile Car Wash', 'mobile-car-wash', 'Doorstep exterior wash, interior vacuuming, and home/office car wash.', 'car', ARRAY['car wash', 'mobile car wash', 'auto wash']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Vehicle Detailing', 'vehicle-detailing', 'Interior steam detailing, paint polishing, ceramic coating, and upholstery care.', 'car', ARRAY['car detailing', 'polishing', 'ceramic coating', 'interior detailing']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Towing & Roadside Assistance', 'towing-roadside-assistance', '24/7 breakdown towing, flatbed recovery, fuel delivery, and roadside rescue.', 'car', ARRAY['towing', 'tow truck', 'roadside assistance', 'breakdown recovery']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Vehicle Inspection', 'vehicle-inspection', 'Pre-purchase used car inspection, diagnostic checks, and roadworthiness checks.', 'car', ARRAY['vehicle inspection', 'pre-purchase inspection', 'tokunbo check', 'car check']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Vehicle Bodywork & Painting', 'vehicle-bodywork-painting', 'Panel beating, dent removal, bumper repairs, and oven spray painting.', 'car', ARRAY['panel beating', 'car painting', 'bodywork', 'dent removal', 'spray painting']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Motorcycle Repairs', 'motorcycle-repairs', 'Dispatch bike and motorcycle servicing, engine, brakes, and electrical repairs.', 'car', ARRAY['motorcycle', 'bike repair', 'okada', 'dispatch bike mechanic']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Fleet Maintenance', 'fleet-maintenance', 'Scheduled preventive servicing and maintenance for corporate vehicle fleets.', 'car', ARRAY['fleet maintenance', 'corporate vehicles', 'fleet servicing']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000012', 'Chauffeur & Driver Services', 'chauffeur-driver-services', 'Verified private, corporate, airport-transfer, and daily chauffeur drivers.', 'car', ARRAY['chauffeur', 'driver', 'private driver', 'corporate driver']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Architectural Design', 'architectural-design', 'Residential and commercial architectural drawings, 3D renders, and approvals.', 'building', ARRAY['architect', 'architectural design', 'building plan', '3d render']::text[], 1000, true, 1, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Structural Engineering', 'structural-engineering', 'Structural analysis, reinforcement drawings, and foundation engineering.', 'building', ARRAY['structural engineer', 'structural drawing', 'civil engineer', 'foundation']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Building Construction', 'building-construction', 'New builds, renovations, extensions, masonry, and general contracting.', 'building', ARRAY['building construction', 'builder', 'renovation', 'bricklayer', 'masonry', 'contractor']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Interior Design', 'interior-design', 'Space planning, 3D interior concepts, lighting, and turnkey fit-outs.', 'building', ARRAY['interior design', 'space planning', 'office fit-out', 'turnkey interior']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Interior Decoration', 'interior-decoration', 'Curtains, blinds, wallpapers, wall panels, staging, and home styling.', 'building', ARRAY['interior decoration', 'wallpaper', 'blinds', 'curtains', 'wall panels']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Furniture Making', 'furniture-making', 'Bespoke sofas, wardrobes, kitchen cabinets, office desks, and woodwork.', 'building', ARRAY['furniture making', 'custom furniture', 'wardrobe', 'kitchen cabinet', 'upholstery']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Aluminium Fabrication', 'aluminium-fabrication', 'Custom aluminium windows, partitions, shopfronts, and railings.', 'building', ARRAY['aluminium fabrication', 'office partition', 'shopfront', 'aluminium railings']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Glass Installation', 'glass-installation', 'Tempered glass doors, balustrades, mirrors, and frameless enclosures.', 'building', ARRAY['glass installation', 'tempered glass', 'glass balustrade', 'mirror fitting']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Structural & Building Roofing', 'construction-roofing', 'Full building roof framing, Gerard/stone-coated tiles, and long-span roofing.', 'building', ARRAY['construction roofing', 'roof framing', 'stone coated roof', 'long span', 'roofing']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Commercial Tiling & Flooring', 'construction-tiling-flooring', 'Large-scale porcelain, marble, epoxy, vinyl, and wooden floor installation.', 'building', ARRAY['construction tiling', 'tiling and flooring', 'epoxy flooring', 'marble floor', 'wooden floor']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'POP & Suspended Ceiling Systems', 'construction-pop-ceiling', 'Full-building POP ceilings, acoustic suspended ceilings, and lighting coves.', 'building', ARRAY['pop ceiling', 'pop installation', 'suspended ceiling', 'gypsum board', 'acoustic ceiling']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Welding & Fabrication', 'welding-fabrication', 'Steel doors, burglary proofs, railings, carports, and structural metal works.', 'building', ARRAY['welding', 'fabrication', 'burglary proof', 'iron bender', 'carport']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Compound Landscaping & Hardscaping', 'construction-landscaping', 'Hardscaping, interlocking paving stones, drainage, and compound design.', 'building', ARRAY['landscaping', 'interlocking', 'paving stones', 'hardscaping', 'compound landscaping']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Fencing & Gate Installation', 'fencing-gate-installation', 'Perimeter fencing, electric wire fencing, sliding gates, and gate automation.', 'building', ARRAY['fencing', 'electric fence', 'sliding gate', 'automated gate', 'security wire']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Construction Consultancy', 'construction-consultancy', 'Quantity surveying, BOQ estimation, site supervision, and cost control.', 'building', ARRAY['quantity surveyor', 'boq', 'construction consultant', 'site supervision']::text[], 1000, true, 15, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000025', 'Building Inspection', 'building-inspection', 'Structural integrity checks, pre-handover snagging, and damp/defect audits.', 'building', ARRAY['building inspection', 'snagging', 'structural audit', 'defect inspection']::text[], 1000, true, 16, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Home Tutoring', 'home-tutoring', 'One-on-one in-home tutors for primary, secondary, WAEC, and JAMB students.', 'graduation-cap', ARRAY['home tutor', 'lesson teacher', 'waec', 'jamb', 'neco', 'private tutor']::text[], 1000, true, 1, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Mathematics & Science Tutoring', 'mathematics-science-tutoring', 'Focused coaching in Maths, Physics, Chemistry, Further Maths, and Biology.', 'graduation-cap', ARRAY['maths tutor', 'physics', 'chemistry', 'science tutor', 'stem']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Coding Lessons', 'coding-lessons', 'Beginner to advanced Python, JavaScript, web, and kids coding classes.', 'graduation-cap', ARRAY['coding', 'programming lessons', 'python tutor', 'javascript', 'kids coding']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Computer Training', 'computer-training', 'Practical Microsoft Office, Excel, typing, and everyday computer literacy.', 'graduation-cap', ARRAY['computer training', 'excel training', 'microsoft office', 'computer literacy']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Digital Skills Training', 'digital-skills-training', 'Hands-on training in digital marketing, UI/UX, data skills, and freelancing.', 'graduation-cap', ARRAY['digital skills', 'tech training', 'ui ux', 'freelancing training']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Graphic Design Training', 'graphic-design-training', 'Guided coaching in Photoshop, Illustrator, CorelDraw, Figma, and Canva.', 'graduation-cap', ARRAY['graphic design training', 'coreldraw', 'photoshop class', 'figma training']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Professional Certification Preparation', 'professional-certification-preparation', 'Exam prep for ICAN, ACCA, PMP, AWS, Cisco, and professional bodies.', 'graduation-cap', ARRAY['ican', 'acca', 'pmp', 'aws certification', 'exam prep']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'IELTS & Language Tutoring', 'ielts-language-tutoring', 'IELTS, TOEFL, SAT, French, English, and Nigerian language lessons.', 'graduation-cap', ARRAY['ielts', 'toefl', 'sat', 'french tutor', 'language lessons']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Business Training', 'business-training', 'Sales, customer service, leadership, and SME management workshops.', 'graduation-cap', ARRAY['business training', 'sales training', 'corporate workshop', 'leadership']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Career Coaching', 'career-coaching', 'Career transition mentoring, LinkedIn positioning, and growth planning.', 'graduation-cap', ARRAY['career coach', 'mentoring', 'linkedin profile', 'career guidance']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'CV & Interview Preparation', 'cv-interview-preparation', 'ATS-friendly CV revamps, cover letters, and mock interview coaching.', 'graduation-cap', ARRAY['cv writing', 'resume', 'interview prep', 'mock interview']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Music Lessons', 'music-lessons', 'Piano, guitar, drums, saxophone, violin, and vocal coaching.', 'graduation-cap', ARRAY['music lessons', 'piano teacher', 'guitar lessons', 'voice coach', 'drums']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Vocational Training', 'vocational-training', 'Practical apprenticeship and training in fashion, catering, solar, and trades.', 'graduation-cap', ARRAY['vocational training', 'skill acquisition', 'apprenticeship', 'trade school']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000026', 'Online Private Tutoring', 'online-private-tutoring', 'Live remote one-on-one tutoring across academic and professional subjects.', 'graduation-cap', ARRAY['online tutor', 'remote lessons', 'zoom tutoring']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Hairdressing', 'hairdressing', 'Braiding, wig installation, revamping, locs, relaxing, and hair treatments.', 'scissors', ARRAY['hairdresser', 'braids', 'wig install', 'hairstylist', 'salon', 'locs']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Nail Technicians', 'nail-technicians', 'Acrylics, gel polish, BIAB, manicure, and pedicure (home or salon).', 'scissors', ARRAY['nails', 'nail tech', 'manicure', 'pedicure', 'acrylic nails']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Fashion Design', 'fashion-design', 'Bespoke native, bridal, ready-to-wear, and contemporary fashion design.', 'scissors', ARRAY['fashion designer', 'aso ebi', 'bridal wear', 'bespoke fashion']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Tailoring & Alterations', 'tailoring-alterations', 'Senator wear, suits, dresses, adjustments, zip replacement, and hemming.', 'scissors', ARRAY['tailor', 'alterations', 'senator wear', 'native tailor', 'seamstress']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Personal Styling', 'personal-styling', 'Wardrobe curation, event outfit styling, and corporate image consulting.', 'scissors', ARRAY['personal stylist', 'wardrobe', 'fashion styling']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Spa & Beauty Services', 'spa-beauty-services', 'Facials, waxing, lashes, brows, skincare treatments, and home spa care.', 'scissors', ARRAY['spa', 'facials', 'lashes', 'brows', 'skincare', 'waxing']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Massage Services', 'massage-services', 'Relaxation, deep-tissue, sports recovery, and home therapeutic massage.', 'scissors', ARRAY['massage', 'massage therapist', 'deep tissue', 'wellness']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Personal Shopping', 'personal-shopping', 'Grocery, market runs, gift sourcing, and personal errands shopping.', 'scissors', ARRAY['personal shopper', 'market run', 'grocery shopping', 'errands']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000015', 'Personal Fitness Training', 'personal-fitness-training', 'Home and gym personal trainers, weight loss, and fitness coaching.', 'scissors', ARRAY['fitness trainer', 'personal trainer', 'gym coach', 'workout']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Local Dispatch Services', 'local-dispatch-services', 'Same-day intra-city dispatch riders for businesses and personal errands.', 'truck', ARRAY['dispatch rider', 'dispatch', 'same day delivery', 'bike delivery']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Package Delivery', 'package-delivery', 'Door-to-door parcel and e-commerce order delivery.', 'truck', ARRAY['package delivery', 'parcel', 'order delivery', 'drop off']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Courier Services', 'courier-services', 'Tracked document and express commercial courier services.', 'truck', ARRAY['courier', 'express courier', 'document delivery']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Interstate Delivery', 'interstate-delivery', 'Waybill, bus-park, and direct interstate parcel delivery across Nigeria.', 'truck', ARRAY['interstate delivery', 'waybill', 'lagos to abuja', 'port harcourt delivery']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Furniture Transportation', 'furniture-transportation', 'Safe van/truck pickup and transport for furniture and heavy appliances.', 'truck', ARRAY['furniture transport', 'van delivery', 'heavy item delivery']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Warehouse Services', 'warehouse-services', 'Short-term storage, inventory fulfilment, and distribution support.', 'truck', ARRAY['warehouse', 'storage', 'fulfilment', 'inventory storage']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Freight Forwarding', 'freight-forwarding', 'Air and sea cargo clearing, customs brokerage, and freight logistics.', 'truck', ARRAY['freight forwarding', 'cargo', 'clearing agent', 'import export']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Business Logistics', 'business-logistics', 'Dedicated B2B supply distribution and scheduled commercial deliveries.', 'truck', ARRAY['business logistics', 'b2b delivery', 'supply chain']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Commercial Vehicle Hire', 'commercial-vehicle-hire', 'Hiace buses, Hilux vans, and box trucks with drivers for hire.', 'truck', ARRAY['van hire', 'truck hire', 'bus hire', 'commercial vehicle']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000013', 'Pickup & Drop-off Services', 'pickup-drop-off-services', 'Scheduled item pickup, airport luggage drops, and errand logistics.', 'truck', ARRAY['pickup', 'drop off', 'errand delivery']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Wedding Planning', 'wedding-planning', 'Traditional and white wedding coordination, vendor management, and timelines.', 'calendar', ARRAY['wedding planner', 'traditional wedding', 'bridal coordination']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Catering', 'catering', 'Party jollof, small chops, continental buffets, and corporate catering.', 'calendar', ARRAY['catering', 'caterer', 'small chops', 'event food', 'party food']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Private Chefs', 'private-chefs', 'In-home meal prep, intimate dinners, and executive private chefs.', 'calendar', ARRAY['private chef', 'home chef', 'meal prep', 'cook']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Event Decoration', 'event-decoration', 'Hall styling, floral arches, stage backdrops, and balloon installations.', 'calendar', ARRAY['event decoration', 'decorator', 'hall decor', 'balloon decor']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Event Photography', 'event-photography', 'Weddings, birthdays, corporate conferences, and live event photographers.', 'calendar', ARRAY['event photography', 'wedding photographer', 'party photos']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Event Videography', 'event-videography', 'Cinematic wedding films, highlight reels, and multi-camera event coverage.', 'calendar', ARRAY['event videography', 'wedding video', 'livestreaming']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'DJ Services', 'dj-services', 'Party, wedding, corporate, and outdoor DJs with professional sound systems.', 'calendar', ARRAY['dj', 'disc jockey', 'party music', 'sound system']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'MC & Event Hosting', 'mc-event-hosting', 'Engaging masters of ceremony, corporate compères, and wedding hosts.', 'calendar', ARRAY['mc', 'master of ceremony', 'event host', 'compere']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Live Entertainment', 'live-entertainment', 'Live bands, saxophonists, comedians, talking drummers, and performers.', 'calendar', ARRAY['live band', 'saxophonist', 'comedian', 'entertainment']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Event Equipment Rentals', 'event-equipment-rentals', 'Sound systems, LED screens, lighting rigs, generators, and stage rentals.', 'calendar', ARRAY['event rentals', 'sound rental', 'led screen', 'stage lighting']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Tent & Chair Rentals', 'tent-chair-rentals', 'Marquee canopies, chiavari chairs, banquet tables, and cooling fans.', 'calendar', ARRAY['tent rental', 'canopy', 'chair rental', 'marquee', 'tables']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Event Security', 'event-security', 'Trained bouncers, crowd control, VIP ushers, and venue security teams.', 'calendar', ARRAY['event security', 'bouncers', 'vip security', 'crowd control']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000016', 'Hospitality Support', 'hospitality-support', 'Waiters, ushers, cocktail bartenders, and guest registration teams.', 'calendar', ARRAY['ushers', 'waiters', 'bartender', 'cocktail', 'hospitality staff']::text[], 1000, true, 14, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Farm Management', 'farm-management', 'Crop farm operations, farm supervision, labour coordination, and yield tracking.', 'leaf', ARRAY['farm management', 'farm manager', 'agribusiness', 'crop farm']::text[], 1000, true, 1, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Agricultural Consultancy', 'agricultural-consultancy', 'Soil testing, crop planning, agribusiness feasibility, and extension advisory.', 'leaf', ARRAY['agricultural consultant', 'agronomist', 'soil testing', 'agro consultancy']::text[], 1000, true, 2, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Poultry Services', 'poultry-services', 'Broiler/layer pen setup, poultry vaccination, biosecurity, and vet support.', 'leaf', ARRAY['poultry', 'chicken farm', 'broiler', 'layers', 'poultry vet']::text[], 1000, true, 3, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Fish Farming Consultancy', 'fish-farming-consultancy', 'Catfish/tilapia pond setup, water quality, feed planning, and aquaculture.', 'leaf', ARRAY['fish farming', 'catfish', 'aquaculture', 'fish pond', 'tarpaulin pond']::text[], 1000, true, 4, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Irrigation Installation', 'irrigation-installation', 'Drip irrigation, sprinklers, solar farm pumps, and greenhouse watering.', 'leaf', ARRAY['irrigation', 'drip irrigation', 'farm pump', 'sprinkler']::text[], 1000, true, 5, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Farm Equipment Repairs', 'farm-equipment-repairs', 'Tractor, tiller, sprayer, mill, and agricultural machinery repairs.', 'leaf', ARRAY['farm equipment', 'tractor repair', 'agro machinery', 'milling machine']::text[], 1000, true, 6, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Commercial Landscaping & Groundskeeping', 'environmental-landscaping-gardening', 'Commercial green spaces, estate groundskeeping, tree trimming, and turfing.', 'leaf', ARRAY['landscaping', 'gardening', 'groundskeeping', 'tree trimming', 'commercial landscaping']::text[], 1000, true, 7, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Waste Collection', 'waste-collection', 'Scheduled residential, estate, and commercial refuse pickup.', 'leaf', ARRAY['waste collection', 'refuse pickup', 'trash removal', 'garbage']::text[], 1000, true, 8, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Waste Disposal', 'waste-disposal', 'Construction debris haulage, septic evacuation, and compliant disposal.', 'leaf', ARRAY['waste disposal', 'debris removal', 'septic tank', 'evacuation']::text[], 1000, true, 9, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Agricultural & Commercial Pest Control', 'environmental-pest-control', 'Farm, warehouse, and commercial rodent, termite, and vector control.', 'leaf', ARRAY['pest control', 'commercial pest control', 'termite', 'rodent control', 'warehouse pest']::text[], 1000, true, 10, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Environmental Fumigation', 'environmental-fumigation', 'Large-scale facility, agricultural store, and environmental fumigation.', 'leaf', ARRAY['fumigation', 'environmental fumigation', 'warehouse fumigation', 'disinfection']::text[], 1000, true, 11, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Environmental Cleaning', 'environmental-cleaning', 'Drainage desilting, site clearing, industrial compound and environmental cleanup.', 'leaf', ARRAY['environmental cleaning', 'site clearing', 'drainage clearing', 'bush clearing']::text[], 1000, true, 12, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000027', 'Water Treatment Services', 'water-treatment-services', 'Borehole water testing, iron/odour removal, reverse osmosis, and filtration.', 'leaf', ARRAY['water treatment', 'borehole treatment', 'water filtration', 'reverse osmosis']::text[], 1000, true, 13, false, false, false, '{}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Mechanical Engineering', 'mechanical-engineering', 'Industrial machinery, rotating equipment, pumps, and mechanical engineering.', 'factory', ARRAY['mechanical engineering', 'industrial pumps', 'rotating equipment', 'machinery']::text[], 1000, true, 1, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Industrial Electrical Engineering', 'industrial-electrical-engineering', 'High/medium voltage panels, transformers, motor control centres, and industrial wiring.', 'factory', ARRAY['industrial electrical', 'transformer', 'mcc', 'high voltage', '3-phase', 'switchgear']::text[], 1000, true, 2, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Industrial Welding & Fabrication', 'industrial-welding-fabrication', 'Coded TIG/MIG/arc welding, steel structures, pressure vessels, and piping.', 'factory', ARRAY['welding', 'fabrication', 'industrial welding', 'coded welder', 'tig welding', 'mig', 'steel fabrication', 'piping']::text[], 1000, true, 3, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Industrial Equipment Maintenance', 'industrial-equipment-maintenance', 'Factory line servicing, hydraulics, pneumatics, and preventive maintenance.', 'factory', ARRAY['industrial maintenance', 'factory equipment', 'hydraulics', 'pneumatics', 'plant maintenance']::text[], 1000, true, 4, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Generator & Turbine Maintenance', 'generator-turbine-maintenance', 'Heavy-duty Perkins/CAT/Cummins industrial generators and turbine overhauls.', 'factory', ARRAY['industrial generator', 'cat generator', 'perkins', 'cummins', 'turbine maintenance']::text[], 1000, true, 5, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Industrial Plumbing', 'industrial-plumbing', 'Industrial piping, booster stations, boiler lines, and commercial waterworks.', 'factory', ARRAY['industrial plumbing', 'boiler piping', 'booster pump', 'industrial water']::text[], 1000, true, 6, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Equipment Installation', 'equipment-installation', 'Heavy machinery rigging, plant commissioning, and factory equipment installation.', 'factory', ARRAY['equipment installation', 'commissioning', 'rigging', 'plant installation']::text[], 1000, true, 8, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Marine Equipment Maintenance', 'marine-equipment-maintenance', 'Outboard/inboard marine engines, vessel electricals, and marine technical service.', 'factory', ARRAY['marine maintenance', 'boat engine', 'vessel repair', 'offshore marine']::text[], 1000, true, 9, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Technical Inspection', 'technical-inspection', 'NDT testing, safety audits, calibration, and statutory equipment inspection.', 'factory', ARRAY['technical inspection', 'ndt', 'calibration', 'safety inspection', 'qa qc']::text[], 1000, true, 10, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Drone Photography & Surveying', 'drone-photography-surveying', 'Aerial site mapping, topographical surveys, and pipeline/roof drone inspections.', 'factory', ARRAY['drone survey', 'aerial mapping', 'drone inspection', 'drone photography']::text[], 1000, true, 11, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'CAD Drafting & Technical Drawing', 'cad-drafting-technical-drawing', 'AutoCAD, SolidWorks, Revit, MEP, and as-built engineering drawings.', 'factory', ARRAY['cad drafting', 'autocad', 'solidworks', 'revit', 'mep drawing', 'technical drawing']::text[], 1000, true, 12, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Oil & Gas Technical Support', 'oil-gas-technical-support', 'Qualified oilfield engineering, HSE, instrumentation, and technical support services.', 'factory', ARRAY['oil and gas', 'oilfield', 'instrumentation', 'hse', 'offshore', 'upstream', 'downstream']::text[], 1000, true, 13, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb),
  ('10000000-0000-4000-8000-000000000028', 'Industrial Cleaning & Maintenance', 'industrial-cleaning-maintenance', 'Tank cleaning, high-pressure jetting, factory degreasing, and hazardous cleanup.', 'factory', ARRAY['industrial cleaning', 'tank cleaning', 'pressure jetting', 'factory cleaning']::text[], 1000, true, 14, false, false, false, '{"specialist_industrial":true,"supports_qualifications":true,"supports_business_verification":true}'::jsonb)
ON CONFLICT (slug) DO UPDATE SET
  parent_id = EXCLUDED.parent_id,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  icon_name = EXCLUDED.icon_name,
  keywords = EXCLUDED.keywords,
  display_order = EXCLUDED.display_order,
  is_active = true,
  metadata = EXCLUDED.metadata,
  deleted_at = NULL,
  updated_at = now();

COMMIT;
