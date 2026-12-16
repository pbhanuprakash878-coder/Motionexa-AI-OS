import { ArrowRight, Check } from 'lucide-react';
import type { PublicPage } from '../../types/os';
import { SafeImage } from './SafeImage';

interface HomePageProps {
  onNavigate: (page: PublicPage) => void;
  isAuthenticated: boolean;
  onEnterOs: () => void;
}

const CAPABILITIES = [
  {
    index: '01.',
    title: 'Short-Form Content Systems',
    summary:
      'High-retention Reels, Shorts, and TikTok edits engineered with tight pacing, clean motion typography, and native sound design for daily publishing.',
    deliverables: 'Vertical 9:16 masters · Custom captions · Hook variants · 48-hour turnaround',
    wide: true,
  },
  {
    index: '02.',
    title: 'Long-Form Video Production',
    summary:
      'Narrative YouTube episodes, founder documentaries, and podcast video edits graded for broadcast clarity and sustained viewer retention.',
    deliverables: '4K mastered exports · Multi-cam sync · Color grading · Audio mastering',
    wide: false,
  },
  {
    index: '03.',
    title: 'Graphic Design & Visual Systems',
    summary:
      'Click-tested YouTube thumbnails, brand motion packages, campaign carousels, and channel art built to unify your visual presence.',
    deliverables: 'Thumbnail systems · Lower thirds · Social templates · Brand kits',
    wide: false,
  },
  {
    index: '04.',
    title: 'Content Repurposing Pipelines',
    summary:
      'Turn one weekly podcast, keynote, or webinar into a structured multi-platform content library without adding overhead to your internal team.',
    deliverables: 'Long-to-short extraction · Platform reformatting · Asset archiving',
    wide: true,
  },
];

const WORKFLOW_STEPS = [
  {
    step: 'Step 01',
    title: 'Structured Creative Intake',
    detail:
      'Clients submit raw footage links, visual references, and turnaround targets directly through the Motionexa client portal.',
  },
  {
    step: 'Step 02',
    title: 'Vetted Editor Execution',
    detail:
      'Projects are matched to specialized video editors and motion designers based on format skill, workload capacity, and deadline.',
  },
  {
    step: 'Step 03',
    title: 'Quality Verification & Watermarked Preview',
    detail:
      'Every deliverable passes technical inspection and watermarked review before final unwatermarked master files are released upon approval.',
  },
];

export function HomePage({ onNavigate, isAuthenticated, onEnterOs }: HomePageProps) {
  return (
    <div className="bg-[#090A0C]">
      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-6 lg:px-8 pt-16 pb-24 lg:pt-24 lg:pb-28">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#7B8494] mb-5 tracking-wide">
              Motionexa Agency · Creative Post-Production &amp; Operating System
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold text-[#F4F5F7] leading-[1.08] tracking-tight text-balance">
              Precision video editing built for modern brands.
            </h1>
            <p className="mt-6 text-base sm:text-lg text-[#A1A8B6] leading-relaxed max-w-xl">
              Motionexa combines senior post-production craft with an internal operating system
              designed for predictable turnarounds, transparent review cycles, and disciplined
              creative quality across short-form, long-form, and design retainers.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Start a Project
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => (isAuthenticated ? onEnterOs() : onNavigate('login'))}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.11] text-[#F4F5F7] font-medium text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAuthenticated ? 'Open Motionexa OS' : 'Client & Team Portal'}
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden border border-white/[0.1] bg-[#13161B]">
              <SafeImage
                src="/src/assets/images/hero_editing_suite_1797303071981.jpg"
                alt="Motionexa color grading and video editing studio suite"
                fallbackTitle="Motionexa Post-Production Suite"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-Width Operating Standards Strip */}
        <div className="mt-16 pt-10 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <p className="font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">48 Hours</p>
            <p className="mt-1.5 text-sm text-[#7B8494]">Standard short-form first draft turnaround</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">4K · 60fps</p>
            <p className="mt-1.5 text-sm text-[#7B8494]">Calibrated finishing &amp; technical QC baseline</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">Protected</p>
            <p className="mt-1.5 text-sm text-[#7B8494]">Watermarked preview before master release</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">Direct OS</p>
            <p className="mt-1.5 text-sm text-[#7B8494]">Dedicated role portals for clients &amp; editors</p>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Section — Crisp Architectural Alabaster Band */}
      <section className="border-t border-white/[0.08] bg-[#F7F8FA] text-[#0F1115]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-[#5A6270] mb-3 tracking-wide">Core Capabilities</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#0F1115] tracking-tight text-balance">
                Post-production built for consistency at scale.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('services')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#181B22] hover:text-[#090A0C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Explore all services
              <ArrowRight className="w-4 h-4 text-[#5A6270]" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {CAPABILITIES.map((cap) => (
              <article
                key={cap.index}
                className={`${
                  cap.wide ? 'md:col-span-2' : 'md:col-span-1'
                } bg-white border border-[#E4E7EC] rounded-xl p-8 flex flex-col justify-between hover:border-[#C5CCD6] transition-colors`}
              >
                <div>
                  <span className="font-mono text-xs font-medium text-[#6B7280]">{cap.index}</span>
                  <h3 className="mt-3 font-display text-xl font-bold text-[#0F1115]">{cap.title}</h3>
                  <p className="mt-3 text-sm text-[#4B5563] leading-relaxed max-w-xl">{cap.summary}</p>
                </div>
                <div className="mt-8 pt-5 border-t border-[#ECEEF2] text-xs text-[#6B7280]">
                  {cap.deliverables}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Operating Workflow & OS Architecture */}
      <section className="border-t border-white/[0.08] bg-[#090A0C]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-24">
          <div className="max-w-2xl mb-14">
            <p className="text-xs font-medium text-[#7B8494] mb-3 tracking-wide">How Motionexa Operates</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F5F7] tracking-tight text-balance">
              One operating system from raw footage to final delivery.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {WORKFLOW_STEPS.map((item) => (
              <div key={item.step} className="pt-6 border-t border-white/[0.1]">
                <p className="font-mono text-xs text-[#7B8494]">{item.step}</p>
                <h3 className="mt-3 font-display text-lg font-semibold text-[#F4F5F7]">{item.title}</h3>
                <p className="mt-3 text-sm text-[#A1A8B6] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>

          {/* Selected Work Preview */}
          <div className="mt-20 grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden hover:border-white/[0.16] transition-colors">
              <div className="aspect-[4/3] overflow-hidden">
                <SafeImage
                  src="/src/assets/images/portfolio_shortform_1797303072918.jpg"
                  alt="Commercial short-form studio campaign production"
                  fallbackTitle="Short-Form Brand Campaigns"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-7">
                <p className="text-xs text-[#7B8494]">Short-Form Campaigns · Commercial Production</p>
                <h3 className="mt-2 font-display text-xl font-semibold text-[#F4F5F7]">
                  High-Velocity Consumer Brand Reels
                </h3>
                <p className="mt-2 text-sm text-[#A1A8B6] leading-relaxed">
                  Structured weekly short-form pipelines covering hook testing, pacing, subtitles,
                  and color consistency across Instagram Reels and YouTube Shorts.
                </p>
              </div>
            </div>

            <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden hover:border-white/[0.16] transition-colors">
              <div className="aspect-[4/3] overflow-hidden">
                <SafeImage
                  src="/src/assets/images/portfolio_longform_1797303072730.jpg"
                  alt="Documentary long-form interview production set"
                  fallbackTitle="Long-Form Documentary Production"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-7">
                <p className="text-xs text-[#7B8494]">Long-Form Video · Founder Documentaries</p>
                <h3 className="mt-2 font-display text-xl font-semibold text-[#F4F5F7]">
                  Executive Interviews &amp; YouTube Episodes
                </h3>
                <p className="mt-2 text-sm text-[#A1A8B6] leading-relaxed">
                  Editorial storytelling, custom motion graphics, and cinema-grade sound design built
                  for authority channels and B2B founders.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Conversion Band */}
      <section className="border-t border-white/[0.08] bg-[#111318]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-20 flex flex-col lg:flex-row lg:items-center justify-between gap-10">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold text-[#F4F5F7] tracking-tight text-balance">
              Ready to streamline your video production?
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#A1A8B6] leading-relaxed">
              Submit your brief directly to our team or apply to join Motionexa&apos;s roster of
              specialized video editors and motion designers.
            </p>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#A1A8B6]">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#F4F5F7]" /> Dedicated client portal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#F4F5F7]" /> Defined revision cycles
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#F4F5F7]" /> Transparent per-project pricing
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('contact')}
              className="px-6 py-3 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Request Project Quote
            </button>
            <button
              type="button"
              onClick={() => onNavigate('careers')}
              className="px-6 py-3 bg-transparent hover:bg-white/[0.05] border border-white/[0.14] text-[#F4F5F7] font-medium text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Apply as an Editor
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
