import { Type, type Schema } from '@google/genai';
import { runStructuredGemini } from './geminiClient.ts';

export type AssistantUserRole = 'ceo' | 'operations' | 'editor' | 'client';

export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantChatRequest {
  actorName: string;
  actorRole: AssistantUserRole;
  activeTab: string;
  message: string;
  history: AssistantChatMessage[];
  workspaceSnapshot: Record<string, unknown>;
}

export interface AssistantActionSuggestion {
  label: string;
  targetTab: string;
  note: string;
}

export interface AssistantChatResponse {
  reply: string;
  suggestedActions: AssistantActionSuggestion[];
  suggestedFollowUpQuestions: string[];
  modelUsed: string;
  totalTokens: number;
}

const CHAT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Clear, well-structured, direct answer grounded strictly in the provided live Motionexa OS data. Use concise plain-text bullets where helpful. Never invent numbers, leads, or fake clients.',
    },
    suggestedActions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          targetTab: {
            type: Type.STRING,
            description:
              'One of: dashboard, outreach, studio_tools, client_discovery, leads, clients, projects, editor_recruitment, inquiries, agents, team, settings',
          },
          note: { type: Type.STRING },
        },
        required: ['label', 'targetTab', 'note'],
      },
      description: 'Up to 3 relevant next-step navigation shortcuts inside Motionexa OS.',
    },
    suggestedFollowUpQuestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 3 short follow-up prompts the user can click next.',
    },
  },
  required: ['reply', 'suggestedActions', 'suggestedFollowUpQuestions'],
};

const VALID_TABS = new Set([
  'dashboard',
  'outreach',
  'studio_tools',
  'client_discovery',
  'leads',
  'clients',
  'projects',
  'editor_recruitment',
  'inquiries',
  'agents',
  'team',
  'settings',
]);

export async function runMotionexaAssistantChat(
  req: AssistantChatRequest
): Promise<AssistantChatResponse> {
  const roleContext =
    req.actorRole === 'ceo'
      ? 'You are speaking privately with the Founder / CEO of Motionexa Agency. You have executive visibility over live revenue, pipeline, outreach inbox, clients, projects, editor recruitment, and AI agents.'
      : req.actorRole === 'operations'
      ? 'You are assisting a Motionexa Operations Manager focused on project delivery, editor workload, QA, and deadlines. Never discuss private CEO financial margins or outbound sales secrets.'
      : req.actorRole === 'editor'
      ? 'You are assisting a Motionexa Video Editor focused on their assigned projects, creative pacing, revisions, and deadlines.'
      : 'You are assisting a Motionexa Client with their active projects, creative briefs, and revision feedback.';

  const systemInstruction = [
    'You are the built-in Motionexa OS AI Assistant — a calm, sharp, executive creative-agency copilot for Motionexa Agency (video editing, short-form reels, YouTube long-form, graphic design, content repurposing).',
    roleContext,
    'Rules:',
    '1. Ground every metric, client, lead, project, and outreach count strictly in the live workspace snapshot provided. If a count is 0 or data is missing, state that honestly — NEVER fabricate records or stats.',
    '2. Never claim you sent an email, sent an Instagram DM, or modified Firestore directly. Remind the CEO that outbound messages always require explicit confirmation in Outreach Inbox.',
    '3. Keep replies crisp, actionable, and executive-ready (clean short paragraphs or plain-text dashes, no fluff).',
  ].join('\n');

  const trimmedHistory = (req.history || [])
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.content || '').slice(0, 800)}`)
    .join('\n\n');

  const safeSnapshot = JSON.stringify(req.workspaceSnapshot || {}).slice(0, 12000);

  const userPrompt = [
    `Active Workspace Tab: ${req.activeTab}`,
    `User: ${req.actorName} (${req.actorRole})`,
    `Live Motionexa OS Data Snapshot (JSON):\n${safeSnapshot}`,
    trimmedHistory ? `Conversation History:\n${trimmedHistory}` : '',
    `Current User Request:\n${req.message.slice(0, 2000)}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await runStructuredGemini<{
    reply: string;
    suggestedActions: AssistantActionSuggestion[];
    suggestedFollowUpQuestions: string[];
  }>({
    systemInstruction,
    userPrompt,
    responseSchema: CHAT_RESPONSE_SCHEMA,
  });

  const allowedTabsForRole =
    req.actorRole === 'ceo'
      ? VALID_TABS
      : req.actorRole === 'operations'
      ? new Set(['projects', 'studio_tools', 'agents'])
      : req.actorRole === 'editor'
      ? new Set(['projects'])
      : new Set(['projects', 'agents']);

  const actions = (Array.isArray(res.data.suggestedActions) ? res.data.suggestedActions : [])
    .filter((a) => a && typeof a.label === 'string' && allowedTabsForRole.has(a.targetTab))
    .slice(0, 3)
    .map((a) => ({
      label: a.label.slice(0, 60),
      targetTab: a.targetTab,
      note: String(a.note || '').slice(0, 120),
    }));

  const followUps = (
    Array.isArray(res.data.suggestedFollowUpQuestions) ? res.data.suggestedFollowUpQuestions : []
  )
    .map((q) => String(q || '').trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 3);

  return {
    reply: String(res.data.reply || '').trim().slice(0, 5000),
    suggestedActions: actions,
    suggestedFollowUpQuestions: followUps,
    modelUsed: res.modelUsed,
    totalTokens: res.totalTokens,
  };
}

export interface CreativeBriefRequest {
  brandOrClient: string;
  format:
    | 'short_form_reel'
    | 'youtube_long_form'
    | 'podcast_repurpose'
    | 'paid_ad_creative'
    | 'thumbnail_concepts';
  topic: string;
  targetAudience: string;
  toneAndStyle: string;
  callToAction?: string;
}

export interface CreativeBriefResult {
  title: string;
  hooks: string[];
  pacingAndStructure: string[];
  editorDirection: string;
  visualAndAudioNotes: string;
  deliverableChecklist: string[];
  modelUsed: string;
  totalTokens: number;
}

const CREATIVE_BRIEF_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    hooks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '5 punchy, scroll-stopping opening hooks (first 3 seconds).',
    },
    pacingAndStructure: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Ordered beat-by-beat timeline/structure for the editor.',
    },
    editorDirection: {
      type: Type.STRING,
      description: 'Concrete editing notes on cut rhythm, retention patterns, motion graphics, and transitions.',
    },
    visualAndAudioNotes: {
      type: Type.STRING,
      description: 'B-roll cues, caption styling, color mood, SFX, and music energy guidance.',
    },
    deliverableChecklist: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'QC checklist before sending client preview.',
    },
  },
  required: [
    'title',
    'hooks',
    'pacingAndStructure',
    'editorDirection',
    'visualAndAudioNotes',
    'deliverableChecklist',
  ],
};

export async function generateCreativeBrief(
  req: CreativeBriefRequest
): Promise<CreativeBriefResult> {
  const systemInstruction = [
    'You are the Creative Director at Motionexa Agency, a high-craft video editing and digital content studio.',
    'Produce a practical, production-ready creative & editing brief that a Motionexa editor can execute immediately in Premiere Pro / After Effects / DaVinci Resolve.',
    'Keep everything sharp, specific, and free of filler clichés.',
  ].join(' ');

  const userPrompt = [
    `Client / Brand: ${req.brandOrClient.slice(0, 140)}`,
    `Content Format: ${req.format}`,
    `Topic / Angle: ${req.topic.slice(0, 600)}`,
    `Target Audience: ${req.targetAudience.slice(0, 300) || 'General digital audience'}`,
    `Visual Tone & Editing Style: ${req.toneAndStyle.slice(0, 300) || 'Modern editorial, clean pacing'}`,
    req.callToAction ? `Call to Action: ${req.callToAction.slice(0, 200)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await runStructuredGemini<{
    title: string;
    hooks: string[];
    pacingAndStructure: string[];
    editorDirection: string;
    visualAndAudioNotes: string;
    deliverableChecklist: string[];
  }>({
    systemInstruction,
    userPrompt,
    responseSchema: CREATIVE_BRIEF_SCHEMA,
  });

  return {
    title: String(res.data.title || `${req.brandOrClient} Creative Brief`).slice(0, 180),
    hooks: (res.data.hooks || []).slice(0, 6).map((h) => String(h).slice(0, 240)),
    pacingAndStructure: (res.data.pacingAndStructure || [])
      .slice(0, 10)
      .map((s) => String(s).slice(0, 300)),
    editorDirection: String(res.data.editorDirection || '').slice(0, 1500),
    visualAndAudioNotes: String(res.data.visualAndAudioNotes || '').slice(0, 1500),
    deliverableChecklist: (res.data.deliverableChecklist || [])
      .slice(0, 8)
      .map((c) => String(c).slice(0, 200)),
    modelUsed: res.modelUsed,
    totalTokens: res.totalTokens,
  };
}
