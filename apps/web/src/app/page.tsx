import Link from "next/link";
import { redirect } from "next/navigation";
import { EASYLIFE_BRAND } from "@easylife/shared-config";
import { PublicShell } from "@/components/site/public-shell";
import { AuthHashCatcher } from "@/components/auth/auth-hash-catcher";
import { ScrollHeroSection } from "@/components/site/scroll-hero-section";
import { StackedCategoriesSection } from "@/components/site/stacked-categories-section";
import {
  Section,
  SectionHeading,
  FeatureCard,
  StepList,
  FaqList,
  CtaBanner,
} from "@/components/site/sections";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/site/icons";
import { getHomepageCatalogueData } from "@/lib/supabase/customer";
import { resolveCatalogueIcon } from "@/lib/catalogue-display";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedParams = await searchParams;
  if (resolvedParams && (resolvedParams.code || resolvedParams.error || resolvedParams.token_hash)) {
    const qs = new URLSearchParams();
    for (const [key, val] of Object.entries(resolvedParams)) {
      if (typeof val === "string") qs.set(key, val);
    }
    redirect(`/auth/callback?${qs.toString()}`);
  }

  const catalogueSummary = await getHomepageCatalogueData();
  const homepageSectors = catalogueSummary.mainCategories.filter((c) => c.show_on_homepage);

  const customerSteps = [
    {
      title: "Tell Us What You Need",
      description:
        "Select a service, describe the issue, and choose your city and preferred time.",
    },
    {
      title: "Get Clear Quotes",
      description:
        "Verified technicians send you price quotes showing parts and labour costs upfront.",
    },
    {
      title: "Pay Safely",
      description:
        "Accept the quote you like. Your money is held safely until the job is done.",
    },
    {
      title: "Approve and Release Payment",
      description:
        "Check the completed work. Once satisfied, release payment to the pro.",
    },
  ];

  const customerBenefits = [
    {
      icon: "shield" as const,
      title: "Verified Professionals",
      description:
        "Every technician has a verified government ID and checked workshop or operating address.",
    },
    {
      icon: "lock" as const,
      title: "Flexible Online & Direct Payments",
      description:
        "Pay online securely via Paystack or pay your professional directly via cash, transfer, or POS — with transparent records.",
    },
    {
      icon: "file-text" as const,
      title: "Clear Upfront Prices",
      description:
        "No hidden charges. Quotes clearly separate materials from labour before work begins.",
    },
    {
      icon: "clock" as const,
      title: "Fast Local Support",
      description:
        "Active in Port Harcourt, Lagos, and Abuja with direct WhatsApp and website customer support.",
    },
  ];

  const proBenefits = [
    {
      icon: "briefcase" as const,
      title: "Steady Stream of Real Jobs",
      description:
        "Get matched directly with customers and businesses in your area who need your skills.",
    },
    {
      icon: "check" as const,
      title: "Fast Wallet Earnings",
      description:
        "Receive online payments directly into your EasyLife wallet or collect direct payments from customers with clear commission tracking.",
    },
    {
      icon: "file-text" as const,
      title: "Simple Invoices",
      description:
        "Send clear quotes and invoices from your phone to build your verified reputation.",
    },
    {
      icon: "users" as const,
      title: "Direct Customer Support",
      description:
        "Our local support desk is available on WhatsApp and via the contact form whenever you need assistance.",
    },
  ];

  const homepageFaqs = [
    {
      question: "Which cities does EasyLife currently operate in?",
      answer:
        "EasyLife is active in Port Harcourt, Lagos, and Abuja. We are actively expanding to more areas.",
    },
    {
      question: "How are professionals verified?",
      answer:
        "Every technician completes government ID verification and a check of their physical workshop or operating address.",
    },
    {
      question: "How do payments work on EasyLife?",
      answer:
        "EasyLife offers flexible payment options. You can pay online through EasyLife using Paystack, or pay your verified professional directly by cash, bank transfer, or POS.",
    },
    {
      question: "How does Business Hub help my business?",
      answer:
        "Business accounts can list their business profile, showcase products and services, publish promotions and seasonal deals, post job openings, and book verified technicians whenever business repairs are needed.",
    },
    {
      question: "What happens if I need help with a booking or payment?",
      answer:
        "You can request a correction from your professional or reach EasyLife Customer Support directly on WhatsApp or through our website contact form with your booking reference.",
    },
  ];

  return (
    <PublicShell>
      <AuthHashCatcher />
      {/* 1. Full-Bleed Hero Section & Main Service Search */}
      <ScrollHeroSection />

      {/* 3. 3-Step Sticky Purpose Card Stack (Find Services, Jobs & Opportunities, Business Hub) */}
      <StackedCategoriesSection />

      {/* 3b. Quick Category Grid: All 12 Everyday Service Sectors */}
      <Section id="core-services" tone="white">
        <SectionHeading
          id="services-heading"
          eyebrow="12 Everyday Service Sectors"
          title="Explore Services Across Every Need"
          description="Discover verified professionals across home maintenance, tech & IT, creative, business, automotive, construction, education, beauty, logistics, events, agriculture, and industrial engineering."
          align="center"
        />
        <div className="mt-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {(homepageSectors.length > 0
            ? homepageSectors.map((sector) => ({
                title: sector.name,
                href: `/services?cat=${encodeURIComponent(sector.slug)}`,
                icon: resolveCatalogueIcon(sector.icon_name, sector.slug),
                count: `${sector.subcategory_count} ${
                  sector.subcategory_count === 1 ? "subcategory" : "subcategories"
                }`,
              }))
            : [
                {
                  title: "Home & Property Maintenance",
                  href: "/services?cat=home-property-maintenance",
                  icon: "wrench" as const,
                  count: "20+ subcategories",
                },
                {
                  title: "Technology & IT Services",
                  href: "/services?cat=technology-it-services",
                  icon: "laptop" as const,
                  count: "24 subcategories",
                },
                {
                  title: "Digital Marketing & Creative Services",
                  href: "/services?cat=digital-marketing-creative-services",
                  icon: "megaphone" as const,
                  count: "17 subcategories",
                },
                {
                  title: "Business & Professional Support",
                  href: "/services?cat=business-professional-support",
                  icon: "briefcase" as const,
                  count: "16 subcategories",
                },
                {
                  title: "Automotive & Transportation Services",
                  href: "/services?cat=automotive-transportation-services",
                  icon: "car" as const,
                  count: "14 subcategories",
                },
                {
                  title: "Construction, Interior & Engineering",
                  href: "/services?cat=construction-interior-engineering-services",
                  icon: "building" as const,
                  count: "16 subcategories",
                },
                {
                  title: "Education & Training",
                  href: "/services?cat=education-training",
                  icon: "graduation-cap" as const,
                  count: "14 subcategories",
                },
                {
                  title: "Beauty, Fashion & Personal Services",
                  href: "/services?cat=beauty-fashion-personal-services",
                  icon: "scissors" as const,
                  count: "14 subcategories",
                },
                {
                  title: "Logistics, Delivery & Moving",
                  href: "/services?cat=logistics-delivery-moving-services",
                  icon: "truck" as const,
                  count: "10 subcategories",
                },
                {
                  title: "Events & Hospitality Services",
                  href: "/services?cat=events-hospitality-services",
                  icon: "calendar" as const,
                  count: "14 subcategories",
                },
                {
                  title: "Agriculture & Environmental Services",
                  href: "/services?cat=agriculture-environmental-services",
                  icon: "leaf" as const,
                  count: "11 subcategories",
                },
                {
                  title: "Industrial & Specialist Technical",
                  href: "/services?cat=industrial-engineering-specialist-technical",
                  icon: "factory" as const,
                  count: "15 subcategories",
                },
              ]
          ).map((cat) => (
            <Link
              key={cat.title}
              href={cat.href}
              className="group p-4 sm:p-5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] hover:bg-white dark:hover:bg-[#1F2328] hover:border-[#E8590C] dark:hover:border-[#E8590C] hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <div className="w-11 h-11 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform border border-[#E8590C]/30">
                  <Icon name={cat.icon} className="w-5 h-5" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-[#1F2328] dark:text-[#FAF7F3] group-hover:text-[#E8590C] transition-colors leading-snug">
                  {cat.title}
                </h3>
              </div>
              <div className="mt-4 pt-2 border-t border-[#E6E0D8] dark:border-[#2E343B] text-[11px] font-semibold text-[#E8590C] flex items-center justify-between">
                <span>{cat.count}</span>
                <span className="group-hover:translate-x-1 transition-transform">&rarr;</span>
              </div>
            </Link>
          ))}
        </div>
        <div className="mt-8 text-center">
          <ButtonLink href="/services" size="md">
            Explore All 12 Service Sectors &rarr;
          </ButtonLink>
        </div>
      </Section>

      {/* 4. How EasyLife Works */}
      <Section id="how-it-works" tone="grey">
        <SectionHeading
          id="how-heading"
          eyebrow="Simple Process"
          title="How EasyLife Works"
          description="A simple 4-step process designed for safety, fair prices, and guaranteed quality."
          align="center"
        />
        <div className="mt-12">
          <StepList steps={customerSteps} />
        </div>
        <div className="mt-10 text-center">
          <ButtonLink
            href="/how-it-works"
            variant="outline"
            className="whitespace-normal! h-auto! py-3 text-center max-w-full"
          >
            See How It Works for Pros &amp; Businesses →
          </ButtonLink>
        </div>
      </Section>

      {/* 4b. Free Everyday Tools & Calculators Showcase */}
      <Section id="free-tools-preview" tone="peach">
        <div className="rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] p-6 sm:p-10 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-[#E6E0D8] dark:border-[#2E343B]">
            <div>
              <span className="text-xs font-bold tracking-wider text-[#E8590C] uppercase">
                100% Free Tools
              </span>
              <h2 className="text-xl sm:text-2xl lg:text-3xl font-bold text-[#1F2328] dark:text-[#FAF7F3] mt-1">
                Free Calculators for Homes and Businesses
              </h2>
              <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-1 max-w-xl">
                Get instant estimates with no sign-up. Check repair costs, calculate generator size, and plan maintenance.
              </p>
            </div>
            <ButtonLink href="/tools" size="md" className="shrink-0">
              Open All Free Tools &rarr;
            </ButtonLink>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Link
              href="/tools"
              className="bg-white dark:bg-[#1F2328] p-5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] dark:hover:border-[#E8590C] hover:shadow-md transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform border border-[#E8590C]/30">
                <Icon name="receipt" className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] group-hover:text-[#E8590C] transition-colors">
                Service Cost Estimator
              </h3>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-1">
                Instant price benchmarks for AC, generator, plumbing &amp; electrical repairs by city.
              </p>
            </Link>

            <Link
              href="/tools"
              className="bg-white dark:bg-[#1F2328] p-5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] dark:hover:border-[#E8590C] hover:shadow-md transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform border border-[#E8590C]/30">
                <Icon name="zap" className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] group-hover:text-[#E8590C] transition-colors">
                Generator Sizing Tool
              </h3>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-1">
                Check appliances in your home and calculate the exact kVA rating needed.
              </p>
            </Link>

            <Link
              href="/tools"
              className="bg-white dark:bg-[#1F2328] p-5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] dark:hover:border-[#E8590C] hover:shadow-md transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform border border-[#E8590C]/30">
                <Icon name="truck" className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] group-hover:text-[#E8590C] transition-colors">
                Relocation &amp; Van Haulage
              </h3>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-1">
                Apartment moving cost calculator with truck sizing and distance rates.
              </p>
            </Link>

            <Link
              href="/tools"
              className="bg-white dark:bg-[#1F2328] p-5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] dark:hover:border-[#E8590C] hover:shadow-md transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform border border-[#E8590C]/30">
                <Icon name="calendar" className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] group-hover:text-[#E8590C] transition-colors">
                Maintenance Planner
              </h3>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-1">
                Preventive servicing cycles for inverters, ACs, and water pumps.
              </p>
            </Link>
          </div>
        </div>
      </Section>

      {/* 5. Why Customers Use EasyLife */}
      <Section id="why-customers" tone="white">
        <SectionHeading
          id="why-heading"
          eyebrow="Built for Trust"
          title="Why Customers Choose EasyLife"
          description="We take the stress out of home repairs with verified pros, clear prices, and safe payments."
        />
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {customerBenefits.map((b) => (
            <FeatureCard
              key={b.title}
              icon={b.icon}
              title={b.title}
              description={b.description}
            />
          ))}
        </div>
      </Section>

      {/* 6. Benefits for Professionals */}
      <Section id="for-professionals" tone="navy">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-10">
          <div className="max-w-2xl">
            <SectionHeading
              id="pros-heading"
              eyebrow="For Skilled Technicians"
              title="Grow Your Trade Business with Confidence"
              description="Join our network of verified technicians. Get steady jobs and guaranteed payments."
              tone="dark"
            />
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {proBenefits.map((b) => (
                <div
                  key={b.title}
                  className="rounded-2xl bg-[#15181C] border border-[#2E343B] p-5 shadow-xs"
                >
                  <div className="h-10 w-10 rounded-lg bg-[#E8590C]/20 border border-[#E8590C]/40 text-[#E8590C] flex items-center justify-center mb-3.5">
                    <Icon name={b.icon} className="h-5 w-5" />
                  </div>
                  <h4 className="text-base sm:text-lg font-bold text-white">{b.title}</h4>
                  <p className="mt-2 text-sm sm:text-base text-[#C3C8CF] leading-relaxed">
                    {b.description}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-8">
              <ButtonLink href="/become-a-professional" size="lg">
                Join as a Professional
              </ButtonLink>
            </div>
          </div>

          <div className="lg:max-w-md w-full bg-[#15181C] border border-[#2E343B] rounded-3xl p-7 sm:p-9 shadow-lg">
            <h3 className="text-xl font-bold text-white">
              Vetting Requirements
            </h3>
            <p className="mt-2.5 text-sm sm:text-base text-[#C3C8CF] leading-relaxed">
              To protect both customers and great technicians, every applicant
              must provide:
            </p>
            <ul className="mt-5 space-y-3.5 text-sm sm:text-base text-[#C3C8CF]">
              <li className="flex items-start gap-2.5">
                <span className="text-[#E8590C] font-bold">✓</span>
                <span>Valid Government ID (NIN, Driver’s Licence, or Voter’s Card)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="text-[#E8590C] font-bold">✓</span>
                <span>Verifiable workshop or operating address</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="text-[#E8590C] font-bold">✓</span>
                <span>Active phone number and clear list of services offered</span>
              </li>
            </ul>
          </div>
        </div>
      </Section>

      {/* 7. Trust and Verification Explanation */}
      <Section id="trust-and-safety" tone="cream">
        <SectionHeading
          id="trust-heading"
          eyebrow="Uncompromising Standards"
          title="Safety and Protection at Every Step"
          description="How EasyLife protects both customers and technicians on every job."
          align="center"
        />
        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-7 sm:p-8 shadow-xs">
            <div className="h-12 w-12 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center font-bold text-base border border-[#E8590C]/30">
              01
            </div>
            <h3 className="mt-4 text-lg sm:text-xl font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Verified Technicians
            </h3>
            <p className="mt-2.5 text-sm sm:text-base text-[#4A525C] dark:text-[#C3C8CF] leading-relaxed">
              We check government ID, physical address, and trade skills before any pro can take jobs.
            </p>
          </div>

          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-7 sm:p-8 shadow-xs">
            <div className="h-12 w-12 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center font-bold text-base border border-[#E8590C]/30">
              02
            </div>
            <h3 className="mt-4 text-lg sm:text-xl font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Flexible, Transparent Payments
            </h3>
            <p className="mt-2.5 text-sm sm:text-base text-[#4A525C] dark:text-[#C3C8CF] leading-relaxed">
              Pay online through Paystack or pay your verified professional directly by cash, bank transfer, or POS.
            </p>
          </div>

          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-7 sm:p-8 shadow-xs">
            <div className="h-12 w-12 rounded-xl bg-[#FCEBDD] text-[#E8590C] flex items-center justify-center font-bold text-base border border-[#E8590C]/30">
              03
            </div>
            <h3 className="mt-4 text-lg sm:text-xl font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              Local Support Teams
            </h3>
            <p className="mt-2.5 text-sm sm:text-base text-[#4A525C] dark:text-[#C3C8CF] leading-relaxed">
              Our local teams in Port Harcourt, Lagos, and Abuja help with questions and ensure fast support.
            </p>
          </div>
        </div>
      </Section>

      {/* 9. Frequently Asked Questions */}
      <Section id="faq" tone="white">
        <SectionHeading
          id="faq-heading"
          eyebrow="Got Questions?"
          title="Frequently Asked Questions"
          description="Everything you need to know about booking, payments, verification, and business services."
          align="center"
        />
        <div className="mt-10 max-w-3xl mx-auto">
          <FaqList items={homepageFaqs} />
          <div className="mt-7 text-center">
            <p className="text-base text-[#4A525C] dark:text-[#C3C8CF]">
              Have another question?{" "}
              <Link
                href="/contact"
                className="text-[#E8590C] font-semibold hover:underline"
              >
                Contact Support
              </Link>
              .
            </p>
          </div>
        </div>
      </Section>

      {/* 10. Call-to-Action Section */}
      <CtaBanner
        id="home-cta"
        title="Ready to Get Started?"
        description="Book a repair, post a job, or register your business in minutes."
        primary={{ label: "Find Services", href: "/services" }}
        secondary={{ label: "Post a Need", href: "/post-a-need" }}
      />
    </PublicShell>
  );
}
