import { getBearerHeaders } from './agentApi';

export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantActionSuggestion {
  label: string;
  targetTab: string;
  note: string;
}

export interface AssistantChatResult {
  reply: string;
  suggestedActions: AssistantActionSuggestion[];
  suggestedFollowUpQuestions: string[];
  modelUsed: string;
  totalTokens: number;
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

export async function sendAssistantChatMessage(params: {
  activeTab: string;
  message: string;
  history: AssistantChatMessage[];
  workspaceSnapshot: Record<string, unknown>;
}): Promise<AssistantChatResult> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/assistant/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AssistantChatResult> & {
    error?: string;
  };
  if (!res.ok || !data.reply) {
    throw new Error(data.error || `AI Assistant request failed (HTTP ${res.status}).`);
  }
  return {
    reply: data.reply,
    suggestedActions: data.suggestedActions || [],
    suggestedFollowUpQuestions: data.suggestedFollowUpQuestions || [],
    modelUsed: data.modelUsed || 'gemini-4-hydrogen',
    totalTokens: Number(data.totalTokens || 0),
  };
}

export async function generateCreativeBriefApi(params: {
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
}): Promise<CreativeBriefResult> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/assistant/creative-brief', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    brief?: CreativeBriefResult;
    error?: string;
  };
  if (!res.ok || !data.brief) {
    throw new Error(data.error || `Creative brief generation failed (HTTP ${res.status}).`);
  }
  return data.brief;
}
