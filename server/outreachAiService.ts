import { Type, type Schema } from '@google/genai';
import { runStructuredGemini } from './geminiClient.ts';
import { getPrimaryAgencyEmail } from './tokenVault.ts';

export interface OutreachDraftRequest {
  channel: 'email' | 'instagram';
  purpose: 'client_acquisition' | 'client_update' | 'editor_recruitment' | 'follow_up' | 'contextual_reply';
  recipientName: string;
  recipientAddress: string;
  entitySummary: string;
  conversationContext?: string;
  customInstructions?: string;
}

export interface OutreachDraftResult {
  subject: string;
  body: string;
  suggestedFollowUpDays: number;
  rationale: string;
  modelUsed: string;
  totalTokens: number;
}

const DRAFT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    subject: {
      type: Type.STRING,
      description: 'Concise, non-spammy subject line (for email) or short conversation topic (for Instagram DM).',
    },
    body: {
      type: Type.STRING,
      description: 'Natural, concise, personalized message body ready for CEO review before sending.',
    },
    suggestedFollowUpDays: {
      type: Type.NUMBER,
      description: 'Recommended follow-up interval in days (1 to 14).',
    },
    rationale: {
      type: Type.STRING,
      description: 'One short sentence explaining the personalization angle used.',
    },
  },
  required: ['subject', 'body', 'suggestedFollowUpDays', 'rationale'],
};

export async function generateOutreachDraft(
  req: OutreachDraftRequest
): Promise<OutreachDraftResult> {
  const agencyEmail = getPrimaryAgencyEmail();
  const isIg = req.channel === 'instagram';

  const systemInstruction = [
    'You are the Senior Communications Strategist for Motionexa Agency, a premium creative production agency specializing in short-form video editing, long-form YouTube/podcast editing, graphic design, and content repurposing.',
    `All official emails are sent from ${agencyEmail} ONLY after explicit CEO approval.`,
    isIg
      ? 'Channel: Official Meta Instagram Messaging DM reply (must be concise, natural, conversational, under 650 characters, no email headers or robotic templates).'
      : 'Channel: Official Gmail outreach / reply email (concise, warm, professional, plain text, under 180 words, clear single call to action, no fabricated claims or invented case studies).',
    'NEVER invent portfolio stats, fake client names, or unverified facts about the recipient. Rely strictly on the provided context.',
  ].join(' ');

  const userPrompt = [
    `Channel: ${req.channel}`,
    `Purpose: ${req.purpose}`,
    `Recipient Name: ${req.recipientName || 'Contact'}`,
    `Recipient Contact: ${req.recipientAddress || 'Not provided'}`,
    `CRM / Record Context:\n${(req.entitySummary || 'No extra record details').slice(0, 1500)}`,
    req.conversationContext
      ? `Recent Conversation History:\n${req.conversationContext.slice(0, 2000)}`
      : '',
    req.customInstructions
      ? `CEO Instructions:\n${req.customInstructions.slice(0, 600)}`
      : '',
    'Write a personalized draft ready for CEO approval.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await runStructuredGemini<{
    subject: string;
    body: string;
    suggestedFollowUpDays: number;
    rationale: string;
  }>({
    systemInstruction,
    userPrompt,
    responseSchema: DRAFT_SCHEMA,
  });

  return {
    subject: String(res.data.subject || (isIg ? 'Instagram Reply' : 'Motionexa Agency')).slice(0, 220),
    body: String(res.data.body || '').slice(0, isIg ? 950 : 3500),
    suggestedFollowUpDays: Math.max(1, Math.min(14, Math.round(Number(res.data.suggestedFollowUpDays || 4)))),
    rationale: String(res.data.rationale || '').slice(0, 300),
    modelUsed: res.modelUsed,
    totalTokens: res.totalTokens,
  };
}
