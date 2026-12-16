import { Type } from '@google/genai';
import { runStructuredGemini } from '../geminiClient.ts';
import type { SearchProviderId } from './searchProviders.ts';

export type StrategyKind = 'client' | 'editor';

export type ClientStrategyCategory =
  | 'Social Media Discovery'
  | 'Business Discovery'
  | 'Content Opportunity Discovery'
  | 'Buying-Intent & Opportunity Discovery';

export type EditorStrategyCategory =
  | 'Portfolio Platforms'
  | 'Social Platforms'
  | 'Professional Communities & Marketplaces'
  | 'Specialist Talent Discovery';

export interface ResearchStrategyDefinition {
  id: string;
  number: number;
  kind: StrategyKind;
  category: ClientStrategyCategory | EditorStrategyCategory;
  name: string;
  description: string;
  recommendedService: string;
  emailAngle: string;
  queryTemplates: string[];
  preferredProviderHint: SearchProviderId | 'auto';
  industryTags: string[];
}

export interface StrategyPerformanceRecord {
  strategyId: string;
  enabled: boolean;
  executions: number;
  queriesExecuted: number;
  sourcesFound: number;
  verifiedContactsOrPortfolios: number;
  qualifiedSaved: number;
  duplicatesSkipped: number;
  failures: number;
  emailsSent: number;
  repliesReceived: number;
  lastExecutedAt: string;
  lastQueryUsed: string;
  lastError: string;
  queryCursor: number;
}

export interface StrategyStatusSnapshot extends ResearchStrategyDefinition {
  performance: StrategyPerformanceRecord;
  qualificationRate: number;
  priorityScore: number;
}

export interface StrategyRecommendation {
  strategyId: string;
  strategyName: string;
  category: string;
  reason: string;
  suggestedQuery: string;
}

/**
 * 40 CONFIGURABLE CLIENT DISCOVERY METHODS (PART 2)
 */
export const CLIENT_DISCOVERY_STRATEGIES: ResearchStrategyDefinition[] = [
  // === SOCIAL MEDIA DISCOVERY (1-10) ===
  {
    id: 'client_01',
    number: 1,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'YouTube creator discovery',
    description: 'Discover growing YouTube educators, tech reviewers, and business creators needing retention editing and thumbnails.',
    recommendedService: 'YouTube Retention Video Editing & Thumbnail Design',
    emailAngle: 'Help scale watch-time and weekly publishing consistency without spending nights editing.',
    queryTemplates: [
      'youtube creator business tech channel "business inquiries" OR "sponsorships" official website',
      'youtube educator finance creator "media kit" OR "contact" newsletter website',
      'growing youtube channel founder interviews "contact" official site',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['YouTube Creators', 'Media', 'Education'],
  },
  {
    id: 'client_02',
    number: 2,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'Instagram creator discovery',
    description: 'Discover Instagram lifestyle, fitness, and business creators monetizing through brand partnerships and courses.',
    recommendedService: 'Instagram Reels Editing & Motion Graphics Package',
    emailAngle: 'Upgrade Reels hooks, pacing, and kinetic typography to increase reach and brand-deal conversions.',
    queryTemplates: [
      'instagram creator reels brand partnerships "media kit" OR "collab" official website',
      'instagram coach creator "reels" "contact" OR "work with me" site',
      'instagram lifestyle founder brand creator "business inquiries" email website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Instagram Creators', 'Personal Brands', 'Influencers'],
  },
  {
    id: 'client_03',
    number: 3,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'TikTok creator discovery',
    description: 'Discover TikTok educators, DTC founders, and commentators publishing high-frequency short-form content.',
    recommendedService: 'High-Retention Short-Form TikTok & Reels Production',
    emailAngle: 'Turn raw recordings into daily scroll-stopping vertical clips ready for TikTok, Reels, and Shorts.',
    queryTemplates: [
      'tiktok creator business brand "partnerships" OR "inquiries" website',
      'tiktok educator founder short form creator "contact" website',
      'tiktok shop creator brand founder "media kit" OR "email" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['TikTok Creators', 'Short-Form Video', 'DTC'],
  },
  {
    id: 'client_04',
    number: 4,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'LinkedIn founder discovery',
    description: 'Discover B2B founders and executives building thought leadership and video presence on LinkedIn.',
    recommendedService: 'Executive Founder Video Clips & LinkedIn Thought-Leadership Editing',
    emailAngle: 'Transform one 30-minute founder recording per week into polished LinkedIn video clips and Shorts.',
    queryTemplates: [
      'B2B SaaS founder advisor "speaking" OR "podcast" "contact" website',
      'startup founder thought leader newsletter "work with me" OR "media" website',
      'agency founder executive coach "about" "contact" video content website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['B2B Founders', 'Executive Brands', 'SaaS'],
  },
  {
    id: 'client_05',
    number: 5,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'LinkedIn company discovery',
    description: 'Discover B2B technology and service companies investing in organic social video and customer stories.',
    recommendedService: 'B2B Brand Video, Case Studies & Social Content Engine',
    emailAngle: 'Turn customer wins and webinars into polished social videos that generate pipeline.',
    queryTemplates: [
      'B2B software company "case studies" "resources" "contact" website',
      'cloud software startup "customers" "blog" "contact" official site',
      'enterprise consulting firm "insights" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['B2B Companies', 'SaaS', 'Consulting'],
  },
  {
    id: 'client_06',
    number: 6,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'Facebook business page discovery',
    description: 'Discover active consumer brands, local multi-location businesses, and community brands promoting via Facebook.',
    recommendedService: 'Social Video Ads & Facebook/Instagram Reels Retainer',
    emailAngle: 'Refresh social ad creatives and organic reels to improve click-through rates and lower CAC.',
    queryTemplates: [
      'direct to consumer brand "facebook" "instagram" "contact us" shop website',
      'local clinic medspa fitness studio "book now" "contact" website',
      'home services franchise brand "contact" "about" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Consumer Brands', 'Local Business', 'Paid Social'],
  },
  {
    id: 'client_07',
    number: 7,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'X/Twitter founder and creator discovery',
    description: 'Discover indie hackers, newsletter operators, and tech founders growing audiences on X and YouTube.',
    recommendedService: 'Founder Demo Videos, Product Launch Reels & Clips',
    emailAngle: 'Pair written threads with crisp 60-second motion-graphics product demos and founder clips.',
    queryTemplates: [
      'indie founder SaaS newsletter "sponsor" OR "contact" website',
      'tech creator startup newsletter "about" "contact" website',
      'AI tool founder launch "demo" "contact" official website',
    ],
    preferredProviderHint: 'public_open_index',
    industryTags: ['Tech Founders', 'AI Tools', 'Newsletters'],
  },
  {
    id: 'client_08',
    number: 8,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'Podcast creator discovery',
    description: 'Discover active business, marketing, entrepreneurship, and tech podcasts via official public podcast directories.',
    recommendedService: 'Full Podcast Video Editing & Viral Short-Form Clipping',
    emailAngle: 'Repurpose every weekly podcast episode into 10-15 high-retention Reels, Shorts, and TikToks.',
    queryTemplates: [
      'business entrepreneurship podcast founder',
      'marketing SaaS startup podcast',
      'ecommerce creator economy podcast',
      'real estate investing wealth podcast',
    ],
    preferredProviderHint: 'public_open_index',
    industryTags: ['Podcasts', 'Media', 'Creators'],
  },
  {
    id: 'client_09',
    number: 9,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'Public creator community discovery',
    description: 'Discover creator collectives, mastermind groups, and paid community hosts publishing member content.',
    recommendedService: 'Community Content Editing, Trailers & Short-Form Clips',
    emailAngle: 'Turn member workshops and live Q&As into evergreen acquisition clips and trailers.',
    queryTemplates: [
      'creator community membership "join" "contact" website',
      'entrepreneur mastermind community "about" "contact" website',
      'online cohort community founder "apply" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Creator Communities', 'Masterminds', 'Education'],
  },
  {
    id: 'client_10',
    number: 10,
    kind: 'client',
    category: 'Social Media Discovery',
    name: 'Influencer and brand collaboration discovery',
    description: 'Discover talent managers, creator agencies, and brands actively running influencer video campaigns.',
    recommendedService: 'Creator Campaign Post-Production & UGC Ad Editing',
    emailAngle: 'Speed up turnaround on sponsored creator deliverables and paid whitelisting variations.',
    queryTemplates: [
      'influencer marketing agency "brands" "creators" "contact" website',
      'talent management agency creators "inquiries" OR "contact" website',
      'UGC creative agency "portfolio" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Influencer Agencies', 'Talent Management', 'UGC'],
  },

  // === BUSINESS DISCOVERY (11-20) ===
  {
    id: 'client_11',
    number: 11,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Google-indexed business discovery',
    description: 'Discover established SMBs and growth-stage companies with active websites needing modern video marketing.',
    recommendedService: 'Brand Video Production & Monthly Social Content Retainer',
    emailAngle: 'Upgrade static website pages and social feeds with high-converting brand and explainer videos.',
    queryTemplates: [
      'boutique brand studio "about us" "contact" services website',
      'modern consumer company "our story" "contact" website',
      'B2B growth consultancy "services" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['SMBs', 'Professional Services', 'Brands'],
  },
  {
    id: 'client_12',
    number: 12,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Google Maps permitted business discovery',
    description: 'Discover premium local clinics, hospitality venues, gyms, and studios listed publicly with official websites.',
    recommendedService: 'Local Brand Reels, Promo Videos & Paid Ad Creatives',
    emailAngle: 'Stand out locally with cinematic social reels and conversion-focused ad videos.',
    queryTemplates: [
      'aesthetic clinic dental studio "book consultation" "contact" website',
      'luxury boutique hotel restaurant group "contact" website',
      'architecture interior design studio "projects" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Clinics', 'Hospitality', 'Design Studios'],
  },
  {
    id: 'client_13',
    number: 13,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Startup directory discovery',
    description: 'Discover newly launched startups from public launch indexes needing launch trailers and product explainers.',
    recommendedService: 'Startup Launch Video, Motion Graphics & Product Demo',
    emailAngle: 'Make your product launch unmistakable with a crisp 60-second motion-graphics explainer video.',
    queryTemplates: [
      'Show HN SaaS startup launch',
      'Show HN AI productivity tool',
      'Show HN developer platform video',
      'Show HN ecommerce analytics app',
    ],
    preferredProviderHint: 'public_open_index',
    industryTags: ['Startups', 'Product Launches', 'Tech'],
  },
  {
    id: 'client_14',
    number: 14,
    kind: 'client',
    category: 'Business Discovery',
    name: 'SaaS company discovery',
    description: 'Discover B2B & PLG SaaS companies needing UI motion graphics, onboarding videos, and feature release clips.',
    recommendedService: 'SaaS UI Motion Graphics & Feature Launch Videos',
    emailAngle: 'Turn complex software workflows into clean animated UI explainers that lift trial conversions.',
    queryTemplates: [
      'B2B SaaS platform "pricing" "book a demo" "contact" website',
      'workflow automation SaaS "features" "pricing" "contact" website',
      'CRM analytics SaaS startup "solutions" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['SaaS', 'Software', 'B2B Tech'],
  },
  {
    id: 'client_15',
    number: 15,
    kind: 'client',
    category: 'Business Discovery',
    name: 'E-commerce brand discovery',
    description: 'Discover DTC skincare, wellness, apparel, and gadget brands scaling Meta/TikTok video ads.',
    recommendedService: 'DTC Performance Video Ads, UGC Editing & Product Reels',
    emailAngle: 'Deliver weekly winning ad hooks and product-showcase reels engineered for ROAS.',
    queryTemplates: [
      'skincare wellness ecommerce brand "shop" "contact" website',
      'DTC coffee nutrition supplement brand "our story" "contact" website',
      'modern homeware lifestyle DTC brand "shop" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['E-commerce', 'DTC', 'Consumer Goods'],
  },
  {
    id: 'client_16',
    number: 16,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Real estate business discovery',
    description: 'Discover luxury real estate brokerages, property developers, and realtor personal brands.',
    recommendedService: 'Luxury Property Tour Reels & Realtor Personal Brand Editing',
    emailAngle: 'Elevate property walkthroughs and market-update videos into cinematic reels that win listings.',
    queryTemplates: [
      'luxury real estate brokerage "listings" "contact" website',
      'real estate team advisor "properties" "contact" website',
      'commercial real estate investment firm "about" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Real Estate', 'Property', 'Brokerages'],
  },
  {
    id: 'client_17',
    number: 17,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Coaching business discovery',
    description: 'Discover business coaches, sales trainers, and executive mentors acquiring clients via video funnels.',
    recommendedService: 'VSL Editing, Authority Reels & YouTube Coaching Content',
    emailAngle: 'Turn your coaching insights into daily authority reels and polished VSLs that book calls.',
    queryTemplates: [
      'business coach executive mentor "book a call" "contact" website',
      'sales leadership coach "programs" "contact" website',
      'founder mindset coach "work with me" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Coaching', 'Consulting', 'Info Products'],
  },
  {
    id: 'client_18',
    number: 18,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Fitness business discovery',
    description: 'Discover online fitness coaches, strength brands, supplement companies, and boutique studios.',
    recommendedService: 'Fitness Reels Editing, Transformation Stories & Ad Creatives',
    emailAngle: 'Produce energetic workout reels and client-result edits that fill coaching spots consistently.',
    queryTemplates: [
      'online fitness coaching brand "programs" "contact" website',
      'strength performance gym studio "membership" "contact" website',
      'sports nutrition fitness brand "shop" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Fitness', 'Health & Wellness', 'Coaching'],
  },
  {
    id: 'client_19',
    number: 19,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Education business discovery',
    description: 'Discover online academies, EdTech platforms, bootcamps, and course creators.',
    recommendedService: 'Course Video Post-Production, Trailers & Student Acquisition Ads',
    emailAngle: 'Make course modules, trailers, and promotional reels feel studio-grade and engaging.',
    queryTemplates: [
      'online academy bootcamp "courses" "contact" website',
      'edtech learning platform "for students" "contact" website',
      'cohort course creator school "curriculum" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Education', 'EdTech', 'Courses'],
  },
  {
    id: 'client_20',
    number: 20,
    kind: 'client',
    category: 'Business Discovery',
    name: 'Digital marketing agency discovery',
    description: 'Discover performance marketing, SEO, and social agencies needing reliable white-label video editing.',
    recommendedService: 'White-Label Video Editing & Motion Graphics Partner',
    emailAngle: 'Give your agency dedicated 24-48h turnaround on client reels and ads without full-time overhead.',
    queryTemplates: [
      'performance marketing agency "paid social" "contact" website',
      'digital marketing agency ecommerce "case studies" "contact" website',
      'social media marketing agency "services" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Marketing Agencies', 'Paid Social', 'White-Label'],
  },

  // === CONTENT OPPORTUNITY DISCOVERY (21-30) ===
  {
    id: 'client_21',
    number: 21,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Long-form YouTubers lacking short-form content',
    description: 'Discover long-form YouTube educators and interviewers leaving Shorts/Reels distribution untapped.',
    recommendedService: 'Long-Form to Short-Form Repurposing (Shorts, Reels, TikTok)',
    emailAngle: 'Extract 15-20 punchy vertical clips from your existing long-form episodes with custom motion captions.',
    queryTemplates: [
      'long form youtube interview show "episodes" "contact" website',
      'youtube documentary tech channel "about" "contact" website',
      'youtube educational creator "newsletter" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['YouTube Creators', 'Repurposing', 'Short-Form'],
  },
  {
    id: 'client_22',
    number: 22,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Podcasts lacking video clips',
    description: 'Discover active audio/video podcasts that publish full episodes but underutilize short social video clips.',
    recommendedService: 'Podcast Audiogram & Multi-Cam Video Clipping Retainer',
    emailAngle: 'Turn every podcast interview into shareable video clips that guests immediately repost.',
    queryTemplates: [
      'leadership founder interview podcast',
      'investing venture capital startup podcast',
      'health longevity fitness podcast',
    ],
    preferredProviderHint: 'public_open_index',
    industryTags: ['Podcasts', 'Clipping', 'B2B Media'],
  },
  {
    id: 'client_23',
    number: 23,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Businesses with poor video presentation',
    description: 'Discover growing B2B/consumer businesses whose website messaging lacks polished motion or video.',
    recommendedService: 'Homepage Brand Explainer & Product Story Video',
    emailAngle: 'Replace dense text blocks with a clear 90-second video explainer that lifts visitor conversion.',
    queryTemplates: [
      'B2B logistics fintech software "request demo" "contact" website',
      'specialty wellness clinic consultancy "services" "contact" website',
      'managed IT cybersecurity provider "about" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['B2B', 'Fintech', 'Explainer Video'],
  },
  {
    id: 'client_24',
    number: 24,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Creators with inconsistent editing',
    description: 'Discover solo creators and coaches juggling filming, business operations, and inconsistent posting.',
    recommendedService: 'Dedicated Monthly Video Editing Retainer (48h Turnaround)',
    emailAngle: 'Offload post-production completely so your channel publishes on schedule every single week.',
    queryTemplates: [
      'creator business newsletter "youtube" "contact" website',
      'solo entrepreneur creator "blog" "videos" "contact" website',
      'finance real estate creator "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Solo Creators', 'Retainers', 'Personal Brands'],
  },
  {
    id: 'client_25',
    number: 25,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Brands with weak product ads',
    description: 'Discover consumer product brands relying on static images instead of scroll-stopping motion ads.',
    recommendedService: 'Performance Product Ad Editing & Kinetic Motion Graphics',
    emailAngle: 'Produce fresh hook variations and dynamic product ads every week to combat ad fatigue.',
    queryTemplates: [
      'direct to consumer gadget accessories brand "shop" "contact" website',
      'organic beverage snack DTC brand "contact" website',
      'pet care wellness ecommerce brand "shop" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['DTC Ads', 'E-commerce', 'Creative Testing'],
  },
  {
    id: 'client_26',
    number: 26,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Businesses launching new products',
    description: 'Discover tech and consumer companies actively launching new releases, apps, or product lines.',
    recommendedService: 'Product Launch Trailer, Teasers & Social Rollout Kit',
    emailAngle: 'Amplify your product launch with a flagship trailer plus 10 social cutdowns ready for launch week.',
    queryTemplates: [
      'Show HN launching new product app',
      'Show HN beta launch platform',
      'product launch press release DTC brand "contact" website',
    ],
    preferredProviderHint: 'public_open_index',
    industryTags: ['Product Launches', 'Startups', 'Motion Graphics'],
  },
  {
    id: 'client_27',
    number: 27,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Brands running webinars or events',
    description: 'Discover B2B firms and summit organizers hosting live webinars, conferences, and virtual events.',
    recommendedService: 'Webinar Highlight Reels, Event Sizzle Videos & Clip Packs',
    emailAngle: 'Turn every 60-minute webinar into a full month of crisp B2B video clips and sizzle reels.',
    queryTemplates: [
      'B2B webinar series summit "register" "contact" website',
      'industry conference event organizer "sponsors" "contact" website',
      'SaaS virtual summit "speakers" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Webinars', 'Events', 'B2B Marketing'],
  },
  {
    id: 'client_28',
    number: 28,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Companies scaling social publishing frequency',
    description: 'Discover brands actively publishing blogs, newsletters, and social campaigns ready to scale video output.',
    recommendedService: 'Always-On Short-Form Content Engine (15-30 Videos/Month)',
    emailAngle: 'Scale from occasional posts to a dependable daily video cadence across Reels, Shorts, and LinkedIn.',
    queryTemplates: [
      'growth stage brand "blog" "instagram" "youtube" "contact" website',
      'content marketing driven SaaS "resources" "contact" website',
      'consumer media brand "advertise" OR "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Content Scaling', 'Media Brands', 'Social Growth'],
  },
  {
    id: 'client_29',
    number: 29,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Founders building personal brands',
    description: 'Discover CEOs, VC partners, and agency founders growing personal authority via podcasts and keynotes.',
    recommendedService: 'Founder Personal Brand Video & Thumbnail System',
    emailAngle: 'Build unmistakable executive authority with clean, minimal, studio-grade founder video edits.',
    queryTemplates: [
      'founder keynote speaker author "contact" website',
      'venture capital partner newsletter "about" "contact" website',
      'agency CEO podcast guest "media" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Personal Brands', 'Founders', 'Executive Content'],
  },
  {
    id: 'client_30',
    number: 30,
    kind: 'client',
    category: 'Content Opportunity Discovery',
    name: 'Companies with outdated promotional videos',
    description: 'Discover established software, agency, and consumer firms ready for a modern motion-design refresh.',
    recommendedService: 'Modern Brand Refresh Video & Motion Graphics Package',
    emailAngle: 'Modernize your brand video and product reel to match the caliber of your current product.',
    queryTemplates: [
      'established software company "about us" "demo" "contact" website',
      'B2B healthcare fintech company "solutions" "contact" website',
      'industrial robotics hardware startup "press" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Brand Refresh', 'B2B Video', 'Motion Design'],
  },

  // === BUYING-INTENT & OPPORTUNITY DISCOVERY (31-40) ===
  {
    id: 'client_31',
    number: 31,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Public job posts for video editors',
    description: 'Discover companies publicly hiring video editors or content producers who can benefit from a fractional agency partner.',
    recommendedService: 'Fractional Video Editing Team (Faster & Lower Cost Than Full-Time Hire)',
    emailAngle: 'Start shipping edited videos this week with a dedicated agency pod while avoiding full-time hiring delays.',
    queryTemplates: [
      '"hiring" "video editor" OR "content producer" company careers website',
      '"video editor" remote job startup brand "careers" website',
      '"short-form video editor" brand agency hiring website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Hiring Signal', 'High Intent', 'Fractional Team'],
  },
  {
    id: 'client_32',
    number: 32,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Businesses seeking content agencies',
    description: 'Discover companies and founders actively evaluating creative, social, and video production partners.',
    recommendedService: 'End-to-End Video Production, Editing & Creative Strategy',
    emailAngle: 'Offer a transparent monthly editing & motion retainer with fast turnaround and clear SLAs.',
    queryTemplates: [
      'brand studio "creative partner" OR "press" "contact" website',
      'ecommerce growth brand "partnerships" "contact" website',
      'B2B marketing team "brand" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Agency Buyers', 'Creative Retainers', 'High Intent'],
  },
  {
    id: 'client_33',
    number: 33,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Brands expanding social media teams',
    description: 'Discover growth-stage companies hiring social media managers and scaling paid/organic video output.',
    recommendedService: 'Dedicated Post-Production Pod for Social Media Teams',
    emailAngle: 'Empower your social media manager with an on-demand editing and motion-graphics studio.',
    queryTemplates: [
      '"social media manager" hiring DTC brand startup careers website',
      '"head of content" OR "content marketing manager" startup careers website',
      '"creative strategist" ecommerce brand careers website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Social Teams', 'Hiring Signal', 'DTC'],
  },
  {
    id: 'client_34',
    number: 34,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Companies actively running digital ads',
    description: 'Discover DTC and SaaS advertisers scaling Meta, YouTube, and TikTok customer acquisition.',
    recommendedService: 'High-Velocity Paid Social Video Ad Variations',
    emailAngle: 'Ship 10-20 fresh video ad variations per month so your media buyers never hit creative fatigue.',
    queryTemplates: [
      'DTC subscription brand "try now" "contact" website',
      'online consumer brand "best sellers" "contact" website',
      'performance ecommerce brand "reviews" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Performance Marketing', 'Paid Social', 'DTC'],
  },
  {
    id: 'client_35',
    number: 35,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Agencies needing white-label creative partners',
    description: 'Discover branding, web design, PR, and paid-media agencies without an in-house video editing department.',
    recommendedService: 'White-Label Video Editing, Motion Graphics & Thumbnail Production',
    emailAngle: 'Add high-margin video retainers to your agency offer while Motionexa handles production behind the scenes.',
    queryTemplates: [
      'branding web design agency "services" "contact" website',
      'PR communications agency "clients" "contact" website',
      'shopify web development agency "work" "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['White-Label', 'Agencies', 'B2B Partnerships'],
  },
  {
    id: 'client_36',
    number: 36,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Multi-creator brand collaborations',
    description: 'Discover consumer brands partnering with multiple ambassadors and creators who need unified ad editing.',
    recommendedService: 'Multi-Creator UGC Compilation & Brand Ad Post-Production',
    emailAngle: 'Turn raw ambassador submissions into cohesive, on-brand paid ads and launch reels.',
    queryTemplates: [
      'ambassador program consumer brand "apply" "contact" website',
      'creator affiliate program skincare fitness brand "contact" website',
      'brand partnerships creator program "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Creator Collabs', 'Ambassador Programs', 'UGC'],
  },
  {
    id: 'client_37',
    number: 37,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Agencies needing overflow editing',
    description: 'Discover video production houses and creative agencies facing peak-season post-production bottlenecks.',
    recommendedService: 'Overflow Post-Production, Color, Motion & Cutdown Support',
    emailAngle: 'Plug in vetted freelance editors and motion designers under NDA whenever client volume spikes.',
    queryTemplates: [
      'video production studio agency "work" "contact" website',
      'creative production agency commercial "contact" website',
      'podcast production agency B2B "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Production Studios', 'Overflow Support', 'Agencies'],
  },
  {
    id: 'client_38',
    number: 38,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Growing podcast networks',
    description: 'Discover multi-show podcast networks and B2B media houses scaling video syndication.',
    recommendedService: 'Multi-Show Podcast Post-Production & Clipping Infrastructure',
    emailAngle: 'Standardize fast video clipping, intros, and thumbnails across your entire podcast network.',
    queryTemplates: [
      'podcast network shows "advertise" OR "contact" website',
      'B2B media podcast network "shows" "contact" website',
      'entrepreneurship media network podcast',
    ],
    preferredProviderHint: 'public_open_index',
    industryTags: ['Podcast Networks', 'Media Houses', 'Syndication'],
  },
  {
    id: 'client_39',
    number: 39,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Public requests for editing services',
    description: 'Discover creators, startups, and teams publicly seeking freelance or agency video editing help.',
    recommendedService: 'Fast-Start Video Editing Trial & Monthly Retainer',
    emailAngle: 'Offer a clean, zero-friction sample edit or trial sprint tailored to their exact style.',
    queryTemplates: [
      '"looking for a video editor" OR "need a video editor" creator startup website',
      '"video editing partner" OR "youtube editor needed" blog website',
      '"podcast editor" OR "reels editor" founder request website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Direct Requests', 'High Intent', 'Creators'],
  },
  {
    id: 'client_40',
    number: 40,
    kind: 'client',
    category: 'Buying-Intent & Opportunity Discovery',
    name: 'Dynamic AI-generated niche searches',
    description: 'Uses Gemini adaptive planning to generate fresh high-converting niche queries based on past strategy wins.',
    recommendedService: 'Tailored Video Editing, Short-Form Growth & Motion Graphics',
    emailAngle: 'Hyper-relevant outreach tailored to an emerging niche with high video ROI.',
    queryTemplates: [
      'AI B2B SaaS founder newsletter "contact" website',
      'boutique architecture luxury brand "contact" website',
      'healthtech longevity clinic startup "contact" website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Adaptive AI', 'Emerging Niches', 'High ROI'],
  },
];

/**
 * 30 CONFIGURABLE EDITOR DISCOVERY METHODS (PART 3)
 */
export const EDITOR_DISCOVERY_STRATEGIES: ResearchStrategyDefinition[] = [
  // === PORTFOLIO PLATFORMS (1-8) ===
  {
    id: 'editor_01',
    number: 1,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'Behance video editing and motion portfolios',
    description: 'Discover public Behance portfolios showcasing motion graphics, kinetic typography, and commercial video edits.',
    recommendedService: 'Freelance Motion Designer / Video Editor',
    emailAngle: 'Invite to apply for Motionexa freelance roster & paid test edit after verifying Behance portfolio.',
    queryTemplates: [
      'site:behance.net "video editor" OR "motion designer" showreel freelance',
      'site:behance.net "after effects" "premiere pro" reel portfolio',
      'site:behance.net "kinetic typography" OR "youtube thumbnail" designer portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Behance', 'Motion Graphics', 'Design'],
  },
  {
    id: 'editor_02',
    number: 2,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'Dribbble motion and design portfolios',
    description: 'Discover Dribbble motion designers, UI animators, and graphic designers specializing in SaaS product visuals.',
    recommendedService: 'SaaS UI Motion Designer & Graphic Designer',
    emailAngle: 'Invite to join Motionexa freelance motion & thumbnail talent pool.',
    queryTemplates: [
      'site:dribbble.com "motion designer" OR "after effects" freelance',
      'site:dribbble.com "UI animation" OR "video graphics" portfolio',
      'site:dribbble.com "brand designer" "motion" available for work',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Dribbble', 'UI Motion', 'Brand Design'],
  },
  {
    id: 'editor_03',
    number: 3,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'YouTube editor showreels',
    description: 'Discover video editors publishing public 2025/2026 editing showreels and retention breakdown portfolios on YouTube.',
    recommendedService: 'YouTube Retention & Documentary Video Editor',
    emailAngle: 'Compliment specific pacing/sound-design in their showreel and invite them to confirm freelance availability.',
    queryTemplates: [
      'site:youtube.com "video editing showreel" OR "video editor portfolio" freelance',
      'site:youtube.com "motion graphics showreel" after effects editor',
      'site:youtube.com "youtube editor portfolio" retention editing',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['YouTube Showreels', 'Retention Editing', 'Showreels'],
  },
  {
    id: 'editor_04',
    number: 4,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'Vimeo editor showreels',
    description: 'Discover commercial video editors, colorists, and motion artists hosting high-bitrate showreels on Vimeo.',
    recommendedService: 'Commercial Video Editor & Colorist',
    emailAngle: 'Reach out referencing their Vimeo reel and ask if they are open to ongoing remote freelance projects.',
    queryTemplates: [
      'site:vimeo.com "video editor" showreel OR portfolio freelance',
      'site:vimeo.com "motion graphics reel" OR "commercial editor" reel',
      'site:vimeo.com "davinci resolve" colorist editor reel',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Vimeo', 'Commercial Editing', 'Color Grading'],
  },
  {
    id: 'editor_05',
    number: 5,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'Independent portfolio websites',
    description: 'Discover freelance video editors and motion designers with dedicated personal portfolio websites and public emails.',
    recommendedService: 'Senior Freelance Video Editor / Motion Artist',
    emailAngle: 'Personalized recruitment note referencing their portfolio site and inviting them to confirm freelance rates.',
    queryTemplates: [
      '"freelance video editor" portfolio showreel "contact" -indeed -glassdoor',
      '"motion graphics designer" freelance portfolio "available" OR "contact"',
      '"short-form video editor" portfolio "work with me" OR "email"',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Independent Portfolios', 'Senior Editors', 'Direct Email'],
  },
  {
    id: 'editor_06',
    number: 6,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'Adobe Portfolio profiles',
    description: 'Discover creative editors and Adobe After Effects/Premiere specialists hosting work on MyPortfolio/Adobe Portfolio.',
    recommendedService: 'Premiere Pro & After Effects Specialist',
    emailAngle: 'Invite to apply via Motionexa Careers portal after reviewing their Adobe Portfolio.',
    queryTemplates: [
      'site:myportfolio.com "video editor" OR "motion graphics" reel',
      'site:myportfolio.com "premiere pro" "after effects" portfolio',
      'site:myportfolio.com "thumbnail designer" OR "graphic designer" youtube',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Adobe Portfolio', 'Premiere Pro', 'After Effects'],
  },
  {
    id: 'editor_07',
    number: 7,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'ArtStation motion and 3D portfolios',
    description: 'Discover 3D motion artists, Blender/Cinema4D designers, and visual effects specialists on ArtStation.',
    recommendedService: '3D Motion & VFX Specialist',
    emailAngle: 'Invite to collaborate on high-ticket SaaS product animations and brand launch trailers.',
    queryTemplates: [
      'site:artstation.com "motion graphics" OR "3d animation" freelance',
      'site:artstation.com "blender" "product animation" portfolio',
      'site:artstation.com "motion designer" "after effects" reel',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['ArtStation', '3D Motion', 'VFX'],
  },
  {
    id: 'editor_08',
    number: 8,
    kind: 'editor',
    category: 'Portfolio Platforms',
    name: 'Public design and motion portfolios',
    description: 'Discover editors and designers publishing portfolios on Read.cv, Contra, Notion, Carrd, and Framer sites.',
    recommendedService: 'Modern Freelance Video Editor & Motion Designer',
    emailAngle: 'Invite to confirm availability and join Motionexa’s vetted remote creator roster.',
    queryTemplates: [
      'site:contra.com "video editor" OR "motion designer" portfolio',
      'site:framer.website "video editor" OR "motion designer" portfolio',
      'site:notion.site "video editor portfolio" OR "editing portfolio"',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Contra', 'Framer', 'Notion Portfolios'],
  },

  // === SOCIAL PLATFORMS (9-14) ===
  {
    id: 'editor_09',
    number: 9,
    kind: 'editor',
    category: 'Social Platforms',
    name: 'Instagram editor portfolios',
    description: 'Discover short-form and reels editors showcasing edits and before/after breakdowns publicly on Instagram.',
    recommendedService: 'Instagram Reels & Viral Short-Form Editor',
    emailAngle: 'Ask if they are open to remote freelance projects and invite them to submit a Careers application.',
    queryTemplates: [
      'site:instagram.com "video editor" "reels" "dm for" OR "portfolio"',
      'site:instagram.com "motion designer" "after effects" freelance',
      'instagram "reels editor" portfolio linktree OR website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Instagram Editors', 'Reels', 'Short-Form'],
  },
  {
    id: 'editor_10',
    number: 10,
    kind: 'editor',
    category: 'Social Platforms',
    name: 'LinkedIn freelance video editors',
    description: 'Discover public profiles of freelance video editors and motion designers specializing in B2B & creator video.',
    recommendedService: 'B2B & Agency Freelance Video Editor',
    emailAngle: 'Verify portfolio link and invite to confirm freelance availability and day/project rates.',
    queryTemplates: [
      'site:linkedin.com/in "freelance video editor" "premiere pro" OR "after effects"',
      'site:linkedin.com/in "motion graphics designer" freelance portfolio',
      'site:linkedin.com/in "youtube video editor" "davinci resolve" freelance',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['LinkedIn', 'B2B Editors', 'Freelancers'],
  },
  {
    id: 'editor_11',
    number: 11,
    kind: 'editor',
    category: 'Social Platforms',
    name: 'TikTok editing showcases',
    description: 'Discover fast-paced editors posting CapCut/After Effects/Premiere editing breakdowns and showreels.',
    recommendedService: 'Fast-Paced TikTok & UGC Ad Editor',
    emailAngle: 'Invite to join Motionexa freelance short-form roster with steady weekly volume.',
    queryTemplates: [
      '"tiktok video editor" portfolio "short form" freelance website',
      '"capcut" OR "after effects" "short-form editor" portfolio website',
      'site:tiktok.com "video editor" "portfolio" OR "commissions open"',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['TikTok Editors', 'UGC Ads', 'Short-Form'],
  },
  {
    id: 'editor_12',
    number: 12,
    kind: 'editor',
    category: 'Social Platforms',
    name: 'X/Twitter editor portfolios',
    description: 'Discover YouTube editors and thumbnail designers actively sharing creator client work and open slots on X.',
    recommendedService: 'Creator Economy Video Editor & Thumbnail Designer',
    emailAngle: 'Reference their public creator edits and invite them to confirm current freelance capacity.',
    queryTemplates: [
      'site:x.com "video editor" "portfolio" "available" OR "clients"',
      'site:x.com "thumbnail designer" youtube portfolio',
      '"youtube editor" "portfolio" "twitter" OR "x.com" freelance',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['X/Twitter', 'YouTube Editors', 'Thumbnails'],
  },
  {
    id: 'editor_13',
    number: 13,
    kind: 'editor',
    category: 'Social Platforms',
    name: 'Public Facebook editor communities',
    description: 'Discover publicly indexed editor pages and freelance editing collectives sharing portfolios.',
    recommendedService: 'Freelance Video Editor',
    emailAngle: 'Invite verified editors to apply through the official Motionexa Careers portal.',
    queryTemplates: [
      '"freelance video editor" "showreel" "premiere" "contact" portfolio',
      '"video editing services" freelance individual editor portfolio website',
      '"post production freelancer" video editor portfolio contact',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Editor Communities', 'Post-Production', 'Freelance'],
  },
  {
    id: 'editor_14',
    number: 14,
    kind: 'editor',
    category: 'Social Platforms',
    name: 'Public Reddit portfolio posts (compliance-respecting)',
    description: 'Discover publicly indexed portfolio links from editor showcases via search engines (respecting HTTP 403/platform rules).',
    recommendedService: 'Vetted Freelance Video Editor',
    emailAngle: 'Verify their linked external portfolio and invite them to confirm current availability.',
    queryTemplates: [
      '"for hire" "video editor" portfolio showreel premiere after effects',
      '"video editor" "looking for clients" portfolio vimeo OR youtube',
      '"motion designer" "available for freelance" portfolio website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Public Showcases', 'For Hire', 'Freelancers'],
  },

  // === PROFESSIONAL COMMUNITIES & MARKETPLACES (15-23) ===
  {
    id: 'editor_15',
    number: 15,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Video editing communities',
    description: 'Discover active editors in public post-production directories and filmmaker collectives.',
    recommendedService: 'Narrative & Commercial Video Editor',
    emailAngle: 'Invite to join Motionexa freelance post-production bench.',
    queryTemplates: [
      '"post-production" freelance "video editor" directory portfolio',
      '"remote video editor" portfolio "reel" "email"',
      '"filmmaker" "video editor" freelance portfolio "contact"',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Filmmakers', 'Post-Production', 'Directories'],
  },
  {
    id: 'editor_16',
    number: 16,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'After Effects communities',
    description: 'Discover Adobe After Effects specialists creating kinetic type, UI animation, and explainer visuals.',
    recommendedService: 'Adobe After Effects Motion Specialist',
    emailAngle: 'Highlight Motionexa SaaS and creator motion projects and ask for freelance availability.',
    queryTemplates: [
      '"after effects" "motion designer" freelance portfolio showreel',
      '"after effects specialist" freelance portfolio contact',
      '"2d motion graphics" "after effects" freelance reel website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['After Effects', 'Motion Graphics', 'Animation'],
  },
  {
    id: 'editor_17',
    number: 17,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Premiere Pro communities',
    description: 'Discover Adobe Premiere Pro editors proficient in multi-cam, YouTube pacing, and podcast editing.',
    recommendedService: 'Adobe Premiere Pro Freelance Editor',
    emailAngle: 'Invite to apply for ongoing weekly Premiere Pro creator and agency retainers.',
    queryTemplates: [
      '"premiere pro" "freelance video editor" portfolio showreel',
      '"adobe premiere" editor youtube podcast portfolio contact',
      '"premiere pro" "after effects" freelance editor website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Premiere Pro', 'YouTube', 'Podcasts'],
  },
  {
    id: 'editor_18',
    number: 18,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'DaVinci Resolve communities',
    description: 'Discover DaVinci Resolve editors and colorists for high-end brand films, documentaries, and YouTube.',
    recommendedService: 'DaVinci Resolve Editor & Colorist',
    emailAngle: 'Invite to collaborate on cinematic brand stories and documentary YouTube projects.',
    queryTemplates: [
      '"davinci resolve" "video editor" OR "colorist" freelance portfolio',
      '"davinci resolve" showreel freelance contact website',
      '"color grading" "davinci resolve" freelance portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['DaVinci Resolve', 'Color Grading', 'Cinematic'],
  },
  {
    id: 'editor_19',
    number: 19,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Motion graphics communities',
    description: 'Discover independent motion designers specializing in brand explainers, intros, and kinetic visuals.',
    recommendedService: 'Motion Graphics Designer',
    emailAngle: 'Invite to review Motionexa freelance motion design opportunities and test-edit process.',
    queryTemplates: [
      '"motion graphics artist" freelance portfolio showreel contact',
      '"explainer video" "motion designer" freelance portfolio',
      '"freelance motion designer" SaaS product animation portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Motion Graphics', 'Explainers', 'Animation'],
  },
  {
    id: 'editor_20',
    number: 20,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Permitted freelance marketplaces',
    description: 'Discover publicly indexed freelance editor profiles on Contra, Working Not Working, and Behance Hire.',
    recommendedService: 'Vetted Freelance Video Editor',
    emailAngle: 'Invite to apply directly via Motionexa Careers for long-term recurring client retainers.',
    queryTemplates: [
      'site:contra.com "premiere pro" OR "after effects" video editor',
      'site:workingnotworking.com "editor" OR "motion designer" freelance',
      'site:behance.net "available for freelance" "video editor" OR "motion"',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Marketplaces', 'Contra', 'Vetted Talent'],
  },
  {
    id: 'editor_21',
    number: 21,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Public freelance job boards',
    description: 'Discover creative talent directories and freelance showcase boards listing available editors.',
    recommendedService: 'Remote Freelance Video Editor',
    emailAngle: 'Reach out with clear freelance scope and invite them to confirm availability.',
    queryTemplates: [
      'site:ytjobs.co "video editor" OR "thumbnail designer" portfolio',
      '"ytjobs" video editor portfolio youtube',
      '"creator editor" portfolio directory freelance video editor',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['YTJobs', 'Creator Talent', 'Job Boards'],
  },
  {
    id: 'editor_22',
    number: 22,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Editor availability posts',
    description: 'Discover editors explicitly advertising open client slots or freelance availability on their public sites.',
    recommendedService: 'Immediately Available Freelance Editor',
    emailAngle: 'Fast-track invitation to confirm availability and complete a paid evaluation edit.',
    queryTemplates: [
      '"video editor" "currently available" OR "taking on new clients" portfolio',
      '"motion designer" "available for" freelance projects portfolio',
      '"freelance editor" "open for" "bookings" OR "clients" portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Available Now', 'Open Slots', 'High Readiness'],
  },
  {
    id: 'editor_23',
    number: 23,
    kind: 'editor',
    category: 'Professional Communities & Marketplaces',
    name: 'Creator-editor collaboration communities',
    description: 'Discover editors actively collaborating with YouTubers, podcasters, and online educators.',
    recommendedService: 'Creator Ecosystem Video Editor',
    emailAngle: 'Invite to partner with Motionexa on multiple growing creator accounts.',
    queryTemplates: [
      '"youtube video editor" "clients" "views" portfolio website',
      '"creator economy" "video editor" portfolio showreel',
      '"podcast video editor" freelance portfolio contact',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Creator Collaborators', 'YouTube', 'Podcasts'],
  },

  // === SPECIALIST TALENT DISCOVERY (24-30) ===
  {
    id: 'editor_24',
    number: 24,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'Short-form video editors',
    description: 'Discover specialists in viral Reels, TikToks, and YouTube Shorts with strong hooks and captions.',
    recommendedService: 'Short-Form Video Editor (Reels / Shorts / TikTok)',
    emailAngle: 'Invite to join our high-velocity short-form editing pod.',
    queryTemplates: [
      '"short-form video editor" portfolio reels shorts tiktok freelance',
      '"reels editor" "youtube shorts" freelance portfolio contact',
      '"viral shorts editor" portfolio website',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Short-Form', 'Reels', 'Shorts'],
  },
  {
    id: 'editor_25',
    number: 25,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'Long-form YouTube editors',
    description: 'Discover long-form documentary, video-essay, and talking-head YouTube retention editors.',
    recommendedService: 'Long-Form YouTube Retention Editor',
    emailAngle: 'Invite to take on recurring weekly 15-30 min YouTube creator edits.',
    queryTemplates: [
      '"long-form" "youtube video editor" portfolio retention documentary',
      '"documentary style" youtube editor portfolio freelance',
      '"talking head" youtube editor portfolio showreel',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Long-Form YouTube', 'Documentary', 'Retention'],
  },
  {
    id: 'editor_26',
    number: 26,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'Podcast editors',
    description: 'Discover multi-cam video podcast editors and audio cleanup specialists.',
    recommendedService: 'Video Podcast Editor & Clipping Specialist',
    emailAngle: 'Invite to handle recurring B2B and creator video podcast episodes + social clips.',
    queryTemplates: [
      '"podcast editor" video clips freelance portfolio contact',
      '"video podcast" editor multi-cam freelance portfolio',
      '"podcast production" freelance editor showreel',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Podcast Editing', 'Multi-Cam', 'Audio/Video'],
  },
  {
    id: 'editor_27',
    number: 27,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'UGC ad editors',
    description: 'Discover direct-response performance ad editors experienced with Meta/TikTok DTC hooks and CTAs.',
    recommendedService: 'Direct-Response UGC & Performance Ad Editor',
    emailAngle: 'Invite to edit weekly DTC performance ads with clear briefs and fast turnaround.',
    queryTemplates: [
      '"UGC editor" OR "ad video editor" ecommerce portfolio freelance',
      '"direct response" video editor meta ads tiktok portfolio',
      '"performance creative" video editor DTC freelance portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['UGC Ads', 'Performance Creative', 'DTC'],
  },
  {
    id: 'editor_28',
    number: 28,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'Motion graphics designers',
    description: 'Discover 2D/3D motion designers building SaaS product explainers, logo stings, and brand motion systems.',
    recommendedService: 'Freelance Motion Graphics Designer',
    emailAngle: 'Invite to collaborate on SaaS launch videos and creator motion packages.',
    queryTemplates: [
      '"motion graphics designer" SaaS explainer reel freelance portfolio',
      '"2D motion designer" freelance showreel contact website',
      '"product launch video" motion designer freelance portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Motion Graphics', 'SaaS Videos', 'Brand Motion'],
  },
  {
    id: 'editor_29',
    number: 29,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'Typography and kinetic text editors',
    description: 'Discover kinetic typography and visual storytelling editors who excel at crisp text animation.',
    recommendedService: 'Kinetic Typography & Editorial Motion Editor',
    emailAngle: 'Invite to work on high-retention founder reels and brand manifesto edits.',
    queryTemplates: [
      '"kinetic typography" video editor OR motion designer portfolio',
      '"typography animation" after effects freelance portfolio',
      '"text animation" reel motion designer portfolio',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Kinetic Typography', 'Editorial Motion', 'After Effects'],
  },
  {
    id: 'editor_30',
    number: 30,
    kind: 'editor',
    category: 'Specialist Talent Discovery',
    name: 'Graphic and thumbnail designers',
    description: 'Discover high-CTR YouTube thumbnail designers, channel branding artists, and social graphic designers.',
    recommendedService: 'YouTube Thumbnail & Brand Graphic Designer',
    emailAngle: 'Invite to join Motionexa’s thumbnail & visual packaging design bench.',
    queryTemplates: [
      '"youtube thumbnail designer" portfolio freelance contact',
      '"thumbnail artist" youtube CTR portfolio behance OR website',
      '"social media graphic designer" creator brands portfolio freelance',
    ],
    preferredProviderHint: 'auto',
    industryTags: ['Thumbnails', 'Graphic Design', 'YouTube CTR'],
  },
];

export const ALL_STRATEGIES: ResearchStrategyDefinition[] = [
  ...CLIENT_DISCOVERY_STRATEGIES,
  ...EDITOR_DISCOVERY_STRATEGIES,
];

export function getStrategiesByKind(kind: StrategyKind): ResearchStrategyDefinition[] {
  return kind === 'client' ? CLIENT_DISCOVERY_STRATEGIES : EDITOR_DISCOVERY_STRATEGIES;
}

export function getStrategyById(strategyId: string): ResearchStrategyDefinition | undefined {
  return ALL_STRATEGIES.find((s) => s.id === strategyId);
}

export function createDefaultPerformanceRecord(strategyId: string): StrategyPerformanceRecord {
  return {
    strategyId,
    enabled: true,
    executions: 0,
    queriesExecuted: 0,
    sourcesFound: 0,
    verifiedContactsOrPortfolios: 0,
    qualifiedSaved: 0,
    duplicatesSkipped: 0,
    failures: 0,
    emailsSent: 0,
    repliesReceived: 0,
    lastExecutedAt: '',
    lastQueryUsed: '',
    lastError: '',
    queryCursor: 0,
  };
}

export function computeStrategyQualificationRate(perf: StrategyPerformanceRecord): number {
  if (perf.executions <= 0) return 0;
  if (perf.sourcesFound > 0) {
    return Number(Math.min(100, (perf.qualifiedSaved / perf.sourcesFound) * 100).toFixed(1));
  }
  return Number(Math.min(100, (perf.qualifiedSaved / Math.max(1, perf.executions)) * 25).toFixed(1));
}

/**
 * Adaptive priority scoring:
 * - Balances exploitation (high qualificationRate & verified contacts/portfolios)
 * - With exploration (bonus for untried or less-recently-run strategies)
 * - Applies penalties for recent failures or heavy duplicate saturation
 * - Slight boost for reliable ₹0 open-index strategies when other providers face limits
 */
export function computeStrategyPriorityScore(
  def: ResearchStrategyDefinition,
  perf: StrategyPerformanceRecord,
  nowMs = Date.now(),
  preferredIndustries: string[] = []
): number {
  if (!perf.enabled) return -1000;

  let score = 50;

  // Exploration bonus for untouched strategies
  if (perf.executions === 0) {
    score += 22;
    if (def.preferredProviderHint === 'public_open_index') {
      // High-yield ₹0 open APIs (iTunes Podcasts / HN Launches) get a slight early boost for verified websites & emails
      score += 10;
    }
  } else {
    const qualRate = computeStrategyQualificationRate(perf);
    const yieldPerRun = perf.qualifiedSaved / perf.executions;
    const verifiedPerRun = perf.verifiedContactsOrPortfolios / perf.executions;
    score += Math.min(35, qualRate * 0.4 + yieldPerRun * 8 + verifiedPerRun * 6);

    // Duplicate saturation penalty -> automatically rotate away from saturated angles
    if (perf.duplicatesSkipped > perf.qualifiedSaved * 2 && perf.duplicatesSkipped >= 4) {
      score -= 18;
    }

    // Failure penalty
    const failRate = perf.failures / perf.executions;
    score -= Math.min(35, failRate * 38);

    // Recency cooldown so the worker rotates across diverse methods instead of hammering 1 strategy
    if (perf.lastExecutedAt) {
      const elapsedMin = (nowMs - Date.parse(perf.lastExecutedAt)) / 60_000;
      if (Number.isFinite(elapsedMin)) {
        if (elapsedMin < 15) score -= 35;
        else if (elapsedMin < 60) score -= 18;
        else if (elapsedMin > 360) score += 8;
      }
    }
  }

  // Industry alignment boost
  if (preferredIndustries.length > 0) {
    const hay = `${def.name} ${def.description} ${def.industryTags.join(' ')}`.toLowerCase();
    const matched = preferredIndustries.some((ind) => hay.includes(ind.toLowerCase()));
    if (matched) score += 10;
  }

  return Number(score.toFixed(2));
}

export function selectAdaptiveStrategy(params: {
  kind: StrategyKind;
  performanceMap: Record<string, StrategyPerformanceRecord>;
  excludeIds?: string[];
  preferredIndustries?: string[];
  forceStrategyId?: string;
}): ResearchStrategyDefinition {
  const catalog = getStrategiesByKind(params.kind);

  if (params.forceStrategyId) {
    const forced = catalog.find((s) => s.id === params.forceStrategyId);
    if (forced) return forced;
  }

  const excluded = new Set(params.excludeIds || []);
  const nowMs = Date.now();

  const ranked = catalog
    .map((def) => {
      const perf = params.performanceMap[def.id] || createDefaultPerformanceRecord(def.id);
      const priority = excluded.has(def.id)
        ? -999
        : computeStrategyPriorityScore(def, perf, nowMs, params.preferredIndustries);
      return { def, perf, priority };
    })
    .filter((item) => item.perf.enabled && !excluded.has(item.def.id))
    .sort((a, b) => b.priority - a.priority || a.def.number - b.def.number);

  if (ranked.length > 0) {
    return ranked[0].def;
  }

  // Fallback if all excluded
  return catalog[0];
}

/**
 * Generates fresh, non-repetitive search queries for the chosen strategy.
 * For Strategy #40 (Dynamic AI-generated niche searches), uses Gemini Free Tier with safe fallback.
 */
export async function buildAdaptiveQueriesForStrategy(params: {
  strategy: ResearchStrategyDefinition;
  perf: StrategyPerformanceRecord;
  targetCountry?: string;
  targetIndustry?: string;
  topWinningStrategyNames?: string[];
}): Promise<string[]> {
  const templates = params.strategy.queryTemplates;
  const cursor = perfCursor(params.perf, templates.length);

  // Strategy #40: Dynamic AI-generated niche searches
  if (params.strategy.id === 'client_40') {
    try {
      const aiRes = await runStructuredGemini<{ queries: string[] }>({
        systemInstruction:
          'You generate concise public web search queries to discover real businesses, creators, or startups that need video editing, Reels/Shorts, podcast clipping, or motion graphics. Return 2 specific, non-generic search queries targeting official business websites with public contact pages. Never invent brands.',
        userPrompt: JSON.stringify({
          agency: 'Motionexa (video editing, short-form reels, podcast clips, SaaS motion graphics)',
          targetCountry: params.targetCountry || 'Global / United States / India / UK',
          targetIndustry: params.targetIndustry || 'High-growth DTC, SaaS, Podcasts, Creators',
          recentWinningStrategies: params.topWinningStrategyNames || [],
          previousQueryAvoid: params.perf.lastQueryUsed || '',
        }),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            queries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['queries'],
        },
        maxRetries: 1,
      });

      const valid = (aiRes.data.queries || [])
        .map((q) => String(q || '').trim())
        .filter((q) => q.length >= 8 && q.length <= 180)
        .slice(0, 2);
      if (valid.length > 0) {
        return valid;
      }
    } catch {
      // Fall through cleanly to rotating curated templates if Gemini hits transient 429/503
    }
  }

  const primary = templates[cursor % templates.length];
  const secondary = templates[(cursor + 1) % templates.length];
  const countryHint =
    params.targetCountry &&
    params.targetCountry.toLowerCase() !== 'global' &&
    params.strategy.preferredProviderHint !== 'public_open_index'
      ? ` ${params.targetCountry.trim()}`
      : '';

  const q1 = `${primary}${countryHint}`.trim().slice(0, 220);
  const q2 = `${secondary}${countryHint}`.trim().slice(0, 220);

  return q1 === q2 ? [q1] : [q1, q2];
}

function perfCursor(perf: StrategyPerformanceRecord, len: number): number {
  if (len <= 0) return 0;
  return Math.max(0, perf.queryCursor || perf.executions || 0) % len;
}

export function buildStrategySnapshots(
  kind: StrategyKind,
  performanceMap: Record<string, StrategyPerformanceRecord>
): StrategyStatusSnapshot[] {
  const nowMs = Date.now();
  return getStrategiesByKind(kind).map((def) => {
    const perf = performanceMap[def.id] || createDefaultPerformanceRecord(def.id);
    return {
      ...def,
      performance: perf,
      qualificationRate: computeStrategyQualificationRate(perf),
      priorityScore: computeStrategyPriorityScore(def, perf, nowMs),
    };
  });
}

export function buildAdaptiveRecommendations(
  kind: StrategyKind,
  performanceMap: Record<string, StrategyPerformanceRecord>
): StrategyRecommendation[] {
  const snapshots = buildStrategySnapshots(kind, performanceMap)
    .filter((s) => s.performance.enabled)
    .sort((a, b) => b.priorityScore - a.priorityScore);

  return snapshots.slice(0, 4).map((s) => {
    const cursor = perfCursor(s.performance, s.queryTemplates.length);
    const reason =
      s.performance.executions === 0
        ? s.preferredProviderHint === 'public_open_index'
          ? 'High-yield ₹0 public open-index source not yet explored — strong verified website/contact rate.'
          : 'Untested discovery angle ready for exploration to diversify prospect sources.'
        : s.qualificationRate >= 25
        ? `Top converter (${s.qualificationRate}% qualification rate, ${s.performance.qualifiedSaved} saved).`
        : `Rotated for fresh query angle (${s.performance.executions} runs so far).`;

    return {
      strategyId: s.id,
      strategyName: s.name,
      category: s.category,
      reason,
      suggestedQuery: s.queryTemplates[cursor] || s.queryTemplates[0] || s.name,
    };
  });
}
