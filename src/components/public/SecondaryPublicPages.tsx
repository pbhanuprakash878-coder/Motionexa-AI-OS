import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { submitEditorApplication, submitPublicInquiry } from '../../lib/firestoreService';
import type { PublicPage } from '../../types/os';
import { SafeImage } from './SafeImage';

export function AboutPage({ onNavigate }: { onNavigate: (page: PublicPage) => void }) {
  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-24 space-y-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6">
          <p className="text-sm font-medium text-[#E5E8EE] mb-3">About Motionexa Agency</p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F4F5F7] tracking-tight text-balance">
            Built like a technology company. Run by post-production specialists.
          </h1>
          <p className="mt-6 text-base text-[#A1A8B6] leading-relaxed">
            Most creative agencies break down as volume grows: missed deadlines, scattered Drive
            folders, inconsistent color grades, and unclear payment tracking. Motionexa was built to
            solve creative delivery from the inside out through Motionexa OS.
          </p>
          <p className="mt-4 text-base text-[#A1A8B6] leading-relaxed">
            Every brief, revision limit, editor assignment, watermarked preview, and approval is
            tracked inside a single operating system—allowing our editors to focus purely on
            storytelling while clients receive reliable, predictable outputs.
          </p>
          <div className="mt-8">
            <button
              type="button"
              onClick={() => onNavigate('contact')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Work with Motionexa
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="lg:col-span-6">
          <div className="aspect-[16/10] rounded-xl overflow-hidden border border-white/[0.10] bg-[#13161B]">
            <SafeImage
              src="/src/assets/images/studio_about_team_1797303073964.jpg"
              alt="Motionexa creative studio and color grading hardware console"
              fallbackTitle="Motionexa Studio"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>

      <div className="border-t border-white/[0.08] pt-16 grid grid-cols-1 md:grid-cols-3 gap-10">
        <div>
          <p className="font-mono text-xs text-[#E5E8EE]">01. Discipline</p>
          <h2 className="mt-2 font-display text-xl font-semibold text-[#F4F5F7]">Structured Delivery</h2>
          <p className="mt-2 text-sm text-[#A1A8B6] leading-relaxed">
            Every engagement begins with explicit deliverable counts, revision limits, and locked
            deadlines inside our database.
          </p>
        </div>
        <div>
          <p className="font-mono text-xs text-[#E5E8EE]">02. Protection</p>
          <h2 className="mt-2 font-display text-xl font-semibold text-[#F4F5F7]">Protected Workflows</h2>
          <p className="mt-2 text-sm text-[#A1A8B6] leading-relaxed">
            Role-based access ensures client footage, pricing, and final masters stay strictly
            private to authorized accounts.
          </p>
        </div>
        <div>
          <p className="font-mono text-xs text-[#E5E8EE]">03. Automation</p>
          <h2 className="mt-2 font-display text-xl font-semibold text-[#F4F5F7]">AI-Assisted Operations</h2>
          <p className="mt-2 text-sm text-[#A1A8B6] leading-relaxed">
            We automate repetitive coordination—lead research, project intake, and status alerts—while
            keeping humans in control of creative approval and hiring.
          </p>
        </div>
      </div>
    </div>
  );
}

const SERVICE_CATALOG = [
  {
    index: '01.',
    name: 'Short-Form Content Editing',
    turnaround: '48 hours per batch',
    idealFor: 'Founders, DTC brands, creators scaling daily vertical output',
    scope: [
      'Vertical 9:16 editing for Reels, Shorts, and TikTok',
      'Dynamic hook pacing, sound design, and custom motion captions',
      'Brand-consistent color correction and typography',
      'Watermarked preview link before master delivery',
    ],
  },
  {
    index: '02.',
    name: 'Long-Form Video Editing',
    turnaround: '3–5 business days',
    idealFor: 'YouTube channels, podcasts, SaaS product documentaries',
    scope: [
      'Narrative pacing, A-roll/B-roll assembly, and multi-cam syncing',
      'Bespoke lower thirds, title sequences, and visual explainers',
      'Dialogue cleanup, loudness normalization, and licensed music',
      'Dedicated YouTube thumbnail design option',
    ],
  },
  {
    index: '03.',
    name: 'Graphic Design & Brand Systems',
    turnaround: '24–72 hours',
    idealFor: 'Agencies and brands needing high-CTR visual packaging',
    scope: [
      'High-contrast YouTube thumbnails and A/B concepts',
      'LinkedIn and Instagram editorial carousel systems',
      'Channel banners, broadcast overlays, and motion templates',
    ],
  },
  {
    index: '04.',
    name: 'Content Repurposing',
    turnaround: 'Weekly retainer cadence',
    idealFor: 'Podcast hosts, B2B executives, and conference teams',
    scope: [
      'Extract 10–20 standalone clips from one long-form recording',
      'Platform-specific aspect ratio framing (16:9, 9:16, 1:1)',
      'Structured archive organized inside the Motionexa Client Portal',
    ],
  },
];

export function ServicesPage({ onNavigate }: { onNavigate: (page: PublicPage) => void }) {
  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-24">
      <div className="max-w-2xl mb-16">
        <p className="text-sm font-medium text-[#E5E8EE] mb-3">Agency Services</p>
        <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F4F5F7] tracking-tight text-balance">
          Focused post-production services with clear scope.
        </h1>
        <p className="mt-5 text-base text-[#A1A8B6] leading-relaxed">
          Every project is scoped by deliverable count, video duration, and agreed revision limits so
          there are never surprise delays or ambiguous handoffs.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {SERVICE_CATALOG.map((service) => (
          <div
            key={service.index}
            className="bg-[#13161B] border border-white/[0.08] rounded-xl p-8 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-4 text-xs text-[#7B8494]">
                <span className="font-mono text-[#E5E8EE]">{service.index}</span>
                <span>{service.turnaround}</span>
              </div>
              <h2 className="mt-3 font-display text-2xl font-semibold text-[#F4F5F7]">{service.name}</h2>
              <p className="mt-2 text-sm text-[#A1A8B6]">Built for: {service.idealFor}</p>
              <ul className="mt-6 space-y-3 border-t border-white/[0.08] pt-6">
                {service.scope.map((item) => (
                  <li key={item} className="text-sm text-[#F4F5F7]/90 flex items-start gap-2.5">
                    <span className="text-[#E5E8EE] font-mono text-xs mt-1">—</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-8 pt-6 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[#E5E8EE] hover:text-[#F4F5F7] transition-colors cursor-pointer"
              >
                Request quotation for this service
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type PortfolioCategory = 'All' | 'Short-Form' | 'Long-Form' | 'Design' | 'Repurposing';

const PORTFOLIO_SHOWCASE: Array<{
  id: string;
  category: Exclude<PortfolioCategory, 'All'>;
  title: string;
  format: string;
  summary: string;
  image?: string;
}> = [
  {
    id: 'sf-1',
    category: 'Short-Form',
    title: 'Direct-to-Consumer Product Launch Reels',
    format: '9:16 Vertical · 30–45s · 16 deliverables/month',
    summary:
      'Fast-cut editorial lighting, synchronized sound effects, and clean minimal captioning built for paid and organic acquisition.',
    image: '/src/assets/images/portfolio_shortform_1797303072918.jpg',
  },
  {
    id: 'lf-1',
    category: 'Long-Form',
    title: 'Founder Documentary & Studio Interview Series',
    format: '16:9 4K Master · 18–25 min · Multi-cam grade',
    summary:
      'Editorial narrative structure, custom graphic callouts, and cinema LUT color pipeline crafted for YouTube executive channels.',
    image: '/src/assets/images/portfolio_longform_1797303072730.jpg',
  },
  {
    id: 'ds-1',
    category: 'Design',
    title: 'Channel Visual Identity & Thumbnail Architecture',
    format: 'High-contrast thumbnails · Motion lower thirds · Brand kit',
    summary:
      'Consistent typographic hierarchy and subject framing developed to raise browse-feed click-through across weekly uploads.',
  },
  {
    id: 'rp-1',
    category: 'Repurposing',
    title: 'Weekly B2B Podcast to Multi-Platform Engine',
    format: '1 Long Episode → 12 Vertical Clips + 4 Carousels',
    summary:
      'End-to-end clip selection, narrative trimming, framing adaptation, and review delivery orchestrated in Motionexa OS.',
  },
];

export function PortfolioPage({ onNavigate }: { onNavigate: (page: PublicPage) => void }) {
  const [filter, setFilter] = useState<PortfolioCategory>('All');
  const categories: PortfolioCategory[] = ['All', 'Short-Form', 'Long-Form', 'Design', 'Repurposing'];
  const visible =
    filter === 'All'
      ? PORTFOLIO_SHOWCASE
      : PORTFOLIO_SHOWCASE.filter((item) => item.category === filter);

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-24">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 mb-14">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#E5E8EE] mb-3">Production Formats</p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F4F5F7] tracking-tight text-balance">
            Crafted formats across every screen.
          </h1>
          <p className="mt-4 text-base text-[#A1A8B6]">
            Explore our core production standards across short-form campaigns, documentary long-form,
            thumbnail design, and content repurposing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#13161B] border border-white/[0.10] rounded-lg self-start">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === cat
                  ? 'bg-[#F4F5F7] text-[#090A0C] font-semibold'
                  : 'text-[#A1A8B6] hover:text-[#F4F5F7]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {visible.map((item) => (
          <article
            key={item.id}
            className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col justify-between"
          >
            {item.image ? (
              <div className="aspect-[16/10] overflow-hidden border-b border-white/[0.08]">
                <SafeImage
                  src={item.image}
                  alt={item.title}
                  fallbackTitle={item.title}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="px-8 pt-8 pb-4 border-b border-white/[0.08] bg-[#1B1F27]">
                <p className="font-mono text-xs text-[#E5E8EE]">{item.category} Production Spec</p>
                <p className="mt-2 font-mono text-xs text-[#A1A8B6]">{item.format}</p>
              </div>
            )}
            <div className="p-8 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-xs text-[#7B8494]">
                  {item.category} · {item.format}
                </p>
                <h2 className="mt-2 font-display text-xl font-semibold text-[#F4F5F7]">{item.title}</h2>
                <p className="mt-3 text-sm text-[#A1A8B6] leading-relaxed">{item.summary}</p>
              </div>
              <div className="mt-6 pt-5 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => onNavigate('contact')}
                  className="inline-flex items-center gap-2 text-sm font-semibold text-[#E5E8EE] hover:text-[#F4F5F7] transition-colors cursor-pointer"
                >
                  Commission a similar format
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function CareersPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [showreelUrl, setShowreelUrl] = useState('');
  const [specialty, setSpecialty] = useState('Short-Form Video Editor');
  const [softwareSkills, setSoftwareSkills] = useState('Premiere Pro, After Effects');
  const [yearsExperience, setYearsExperience] = useState(2);
  const [availabilityHours, setAvailabilityHours] = useState(25);
  const [expectedRate, setExpectedRate] = useState('');
  const [experience, setExperience] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!portfolioUrl.trim()) {
      setError('Please include a link to your editing reel or portfolio.');
      return;
    }
    if (!expectedRate.trim()) {
      setError('Please enter your expected per-video or monthly rate.');
      return;
    }
    if (experience.trim().length < 10) {
      setError('Please briefly describe your editing experience and turnaround capability.');
      return;
    }

    setSubmitting(true);
    try {
      const appId = await submitEditorApplication({
        fullName,
        email,
        portfolioUrl,
        showreelUrl,
        softwareSkills,
        editingStyles: specialty,
        yearsExperience,
        availabilityHoursPerWeek: availabilityHours,
        expectedRate,
        notes: experience,
      });
      // Also keep backward-compatible entry in inquiries for Website Inquiries view
      await submitPublicInquiry({
        inquiryType: 'career_application',
        fullName,
        email,
        companyOrPortfolio: portfolioUrl,
        serviceOrRole: specialty,
        message: `Software: ${softwareSkills} | Exp: ${yearsExperience} yrs | Avail: ${availabilityHours} hrs/wk | Rate: ${expectedRate} | ${experience}`,
      }).catch(() => {});

      setSubmittedId(appId);
      setFullName('');
      setEmail('');
      setPortfolioUrl('');
      setShowreelUrl('');
      setExpectedRate('');
      setExperience('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit application right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-24">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-14">
        <div className="lg:col-span-5 space-y-8">
          <div>
            <p className="text-sm font-medium text-[#E5E8EE] mb-3">Careers at Motionexa</p>
            <h1 className="font-display text-4xl font-bold text-[#F4F5F7] tracking-tight text-balance">
              Join our roster of specialized editors &amp; designers.
            </h1>
            <p className="mt-4 text-base text-[#A1A8B6] leading-relaxed">
              We work with disciplined video editors, motion designers, and thumbnail artists who
              value structured briefs, clear deadlines, and reliable payouts. Final hiring approval
              is always reviewed personally by our founder.
            </p>
          </div>

          <div className="space-y-4 border-t border-white/[0.08] pt-6">
            <h2 className="text-sm font-semibold text-[#F4F5F7]">Open Disciplines</h2>
            {[
              { role: 'Short-Form Video Editor', tools: 'Premiere Pro · After Effects · DaVinci Resolve' },
              { role: 'Long-Form Documentary Editor', tools: 'Narrative pacing · Sound design · 4K Color' },
              { role: 'Motion & Thumbnail Designer', tools: 'Photoshop · After Effects · Figma' },
            ].map((open) => (
              <div key={open.role} className="pb-4 border-b border-white/[0.08]">
                <p className="text-sm font-medium text-[#F4F5F7]">{open.role}</p>
                <p className="mt-1 text-xs text-[#7B8494]">{open.tools}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-8">
            <h2 className="font-display text-xl font-semibold text-[#F4F5F7]">Editor Application</h2>
            <p className="mt-1 text-sm text-[#A1A8B6]">
              Your submission is stored directly in Motionexa OS for founder review.
            </p>

            {submittedId ? (
              <div className="mt-6 p-6 bg-[#090A0C] border border-white/[0.10] rounded-lg space-y-3">
                <div className="flex items-center gap-2 text-emerald-400 font-medium text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  Application received
                </div>
                <p className="text-sm text-[#A1A8B6]">
                  Thank you for applying to Motionexa Agency. Reference ID:{' '}
                  <span className="font-mono text-[#F4F5F7]">{submittedId}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setSubmittedId(null)}
                  className="text-xs font-medium text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
                >
                  Submit another application
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-5">
                {error && (
                  <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Full Name *</label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Email Address *</label>
                    <input
                      type="email"
                      required
                      maxLength={200}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="alex@studio.com"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Primary Discipline *</label>
                    <select
                      value={specialty}
                      onChange={(e) => setSpecialty(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none transition-colors"
                    >
                      <option>Short-Form Video Editor</option>
                      <option>Long-Form Video Editor</option>
                      <option>Graphic &amp; Thumbnail Designer</option>
                      <option>Motion Graphics Specialist</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Portfolio / Showreel URL *</label>
                    <input
                      type="url"
                      required
                      maxLength={300}
                      value={portfolioUrl}
                      onChange={(e) => setPortfolioUrl(e.target.value)}
                      placeholder="https://vimeo.com/your-reel"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Showreel URL (YouTube / Vimeo)</label>
                    <input
                      type="url"
                      maxLength={350}
                      value={showreelUrl}
                      onChange={(e) => setShowreelUrl(e.target.value)}
                      placeholder="https://youtube.com/watch?v=..."
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Software Stack *</label>
                    <input
                      type="text"
                      required
                      maxLength={300}
                      value={softwareSkills}
                      onChange={(e) => setSoftwareSkills(e.target.value)}
                      placeholder="Premiere Pro, After Effects, DaVinci Resolve"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Years Experience</label>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      value={yearsExperience}
                      onChange={(e) => setYearsExperience(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm font-mono text-[#F4F5F7] outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Hours / Week</label>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      value={availabilityHours}
                      onChange={(e) => setAvailabilityHours(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm font-mono text-[#F4F5F7] outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Expected Rate *</label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={expectedRate}
                      onChange={(e) => setExpectedRate(e.target.value)}
                      placeholder="$40/reel or $1,200/mo"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A8B6] mb-2">
                    Experience Notes &amp; Turnaround Capability *
                  </label>
                  <textarea
                    required
                    rows={3}
                    maxLength={2000}
                    value={experience}
                    onChange={(e) => setExperience(e.target.value)}
                    placeholder="Share your editing specialties, notable client channels, timezone, and readiness for a paid/trial test edit."
                    className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors resize-y"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto px-6 py-3 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {submitting ? 'Submitting Application...' : 'Submit Editor Application'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ContactPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [service, setService] = useState('Short-Form Content');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Please enter your name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid business email address.');
      return;
    }
    if (message.trim().length < 10) {
      setError('Please share brief details about your project goals and volume.');
      return;
    }

    setSubmitting(true);
    try {
      const id = await submitPublicInquiry({
        inquiryType: 'project_quote',
        fullName,
        email,
        companyOrPortfolio: company,
        serviceOrRole: service,
        message,
      });
      setSubmittedId(id);
      setFullName('');
      setEmail('');
      setCompany('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send inquiry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-24">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-14">
        <div className="lg:col-span-5">
          <p className="text-sm font-medium text-[#E5E8EE] mb-3">Start a Conversation</p>
          <h1 className="font-display text-4xl font-bold text-[#F4F5F7] tracking-tight text-balance">
            Request a tailored production quote.
          </h1>
          <p className="mt-4 text-base text-[#A1A8B6] leading-relaxed">
            Tell us about your brand, monthly video volume, reference style, and target deadlines.
            Every inquiry logs straight into our agency workspace so nothing falls through the
            cracks.
          </p>
          <div className="mt-10 pt-8 border-t border-white/[0.08] space-y-4 text-sm text-[#A1A8B6]">
            <div>
              <p className="text-xs text-[#7B8494]">Direct Agency Desk</p>
              <p className="text-[#F4F5F7] mt-0.5">Motionexa Agency Operations</p>
            </div>
            <div>
              <p className="text-xs text-[#7B8494]">Response Window</p>
              <p className="text-[#F4F5F7] mt-0.5">Within 1 business day</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-8">
            <h2 className="font-display text-xl font-semibold text-[#F4F5F7]">Project Inquiry</h2>
            {submittedId ? (
              <div className="mt-6 p-6 bg-[#090A0C] border border-white/[0.10] rounded-lg space-y-3">
                <div className="flex items-center gap-2 text-emerald-400 font-medium text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  Project inquiry logged
                </div>
                <p className="text-sm text-[#A1A8B6]">
                  We have received your brief in Motionexa OS. Reference ID:{' '}
                  <span className="font-mono text-[#F4F5F7]">{submittedId}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setSubmittedId(null)}
                  className="text-xs font-medium text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
                >
                  Send another inquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-5">
                {error && (
                  <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Your Name *</label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Jordan Blake"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Business Email *</label>
                    <input
                      type="email"
                      required
                      maxLength={200}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jordan@company.com"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Brand / Company</label>
                    <input
                      type="text"
                      maxLength={140}
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder="Northstar Labs"
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A8B6] mb-2">Service Needed *</label>
                    <select
                      value={service}
                      onChange={(e) => setService(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none transition-colors"
                    >
                      <option>Short-Form Content</option>
                      <option>Long-Form Video</option>
                      <option>Video Editing</option>
                      <option>Graphic Design</option>
                      <option>Content Repurposing</option>
                      <option>Full Retainer</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A8B6] mb-2">
                    Project Scope, References &amp; Target Deadline *
                  </label>
                  <textarea
                    required
                    rows={4}
                    maxLength={2000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share number of videos, target duration, reference links, and preferred timeline."
                    className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none transition-colors resize-y"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto px-6 py-3 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {submitting ? 'Sending Brief...' : 'Submit Project Inquiry'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface LoginPageProps {
  loading: boolean;
  authError: string | null;
  onGoogleSignIn: () => Promise<void>;
}

export function LoginPage({ loading, authError, onGoogleSignIn }: LoginPageProps) {
  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-8 py-16 lg:py-24">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <div className="lg:col-span-6 bg-[#13161B] border border-white/[0.10] rounded-xl p-8 sm:p-10">
          <img
            src="/assets/aistudio/logo_9b03dbc3.png"
            alt="Motionexa"
            className="w-16 h-16 rounded-xl object-cover border border-white/[0.13] mb-6"
          />
          <div className="flex items-center gap-2 text-[#E5E8EE] text-xs font-medium mb-3">
            <ShieldCheck className="w-4 h-4" />
            <span>Role-Based Access Control</span>
          </div>
          <h1 className="font-display text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Sign in to Motionexa OS
          </h1>
          <p className="mt-3 text-sm text-[#A1A8B6] leading-relaxed">
            Authenticate with your verified Google account. Your workspace automatically opens to
            the exact tools permitted for your assigned role.
          </p>

          {authError && (
            <div className="mt-6 p-4 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
              {authError}
            </div>
          )}

          <div className="mt-8">
            <button
              type="button"
              disabled={loading}
              onClick={onGoogleSignIn}
              className="w-full flex items-center justify-center gap-3 px-5 py-3.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {loading ? 'Authenticating...' : 'Continue with Google'}
            </button>
          </div>

          <p className="mt-6 text-xs text-[#7B8494] leading-relaxed">
            New accounts default to the <span className="text-[#F4F5F7]">Client</span> role with
            strict data isolation. Team roles (Operations Manager, Editor, CEO) are granted
            exclusively by the CEO inside Team &amp; Roles settings.
          </p>
        </div>

        <div className="lg:col-span-6 space-y-6 pt-2">
          <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">Four Isolated Roles</h2>
          {[
            {
              title: 'CEO / Admin',
              desc: 'Complete operational visibility, real-time financials, Leads CRM, Client directory, AI agent controls, and team role assignments.',
            },
            {
              title: 'Operations Manager',
              desc: 'Manages production workflows, project status transitions, and editor assignments without access to restricted financial settings.',
            },
            {
              title: 'Editor',
              desc: 'Sees only assigned projects, raw footage briefs, deadlines, and work submission status.',
            },
            {
              title: 'Client',
              desc: 'Submits new project requests and views only their own projects, deliverables, and account details.',
            },
          ].map((role) => (
            <div key={role.title} className="pb-5 border-b border-white/[0.08]">
              <h3 className="text-sm font-semibold text-[#F4F5F7]">{role.title}</h3>
              <p className="mt-1 text-sm text-[#A1A8B6] leading-relaxed">{role.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
