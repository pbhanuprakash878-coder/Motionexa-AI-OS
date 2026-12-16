import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Instagram,
  Link2,
  Loader2,
  Mail,
  MessageSquareReply,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  addSuppressionEntry,
  createOutreachMessage,
  deleteOutreachMessage,
  logActivity,
  removeSuppressionEntry,
  updateLead,
  updateOutreachMessage,
} from '../../lib/firestoreService';
import {
  PRIMARY_AGENCY_EMAIL,
  requestGmailOAuthToken,
  startMetaInstagramOAuthPopup,
} from '../../lib/gmailOAuthClient';
import {
  connectGmailAccountApi,
  fetchFullIntegrationsStatus,
  generateAiOutreachDraftApi,
  sendApprovedOutreachApi,
  syncGmailInboxApi,
  syncInstagramInboxApi,
} from '../../lib/outreachApi';
import {
  type ClientRecord,
  type DetailedConnectionStatus,
  type EditorApplicationRecord,
  type EditorCandidateRecord,
  type GmailConnectionSummary,
  type InstagramConnectionSummary,
  type LeadRecord,
  type OutreachLinkedEntityType,
  type OutreachMessageChannel,
  type OutreachMessageRecord,
  type SuppressionChannel,
  type SuppressionEntryRecord,
  type SuppressionReason,
  type UserProfile,
  makeSafeDocId,
} from '../../types/os';

type WorkspaceFolder =
  | 'email_inbox'
  | 'instagram_inbox'
  | 'approval_queue'
  | 'sent'
  | 'replies'
  | 'failed'
  | 'follow_ups'
  | 'suppression';

type DraftPurpose =
  | 'client_acquisition'
  | 'client_update'
  | 'editor_recruitment'
  | 'follow_up'
  | 'contextual_reply';

interface OutreachWorkspaceProps {
  profile: UserProfile;
  leads: LeadRecord[];
  clients: ClientRecord[];
  editorCandidates: EditorCandidateRecord[];
  editorApplications: EditorApplicationRecord[];
  outreachMessages: OutreachMessageRecord[];
  suppressionList: SuppressionEntryRecord[];
  onOpenSettings: () => void;
}

const CONNECTION_META: Record<
  DetailedConnectionStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  CONNECTED: {
    label: 'Connected',
    dotClass: 'bg-emerald-400',
    textClass: 'text-emerald-400',
  },
  AUTHORIZATION_REQUIRED: {
    label: 'Authorization Required',
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-400',
  },
  NOT_CONNECTED: {
    label: 'Not Connected',
    dotClass: 'bg-[#5E6675]',
    textClass: 'text-[#A1A8B6]',
  },
  DISCONNECTED: {
    label: 'Disconnected',
    dotClass: 'bg-[#5E6675]',
    textClass: 'text-[#A1A8B6]',
  },
  ERROR: {
    label: 'Error',
    dotClass: 'bg-red-400',
    textClass: 'text-red-400',
  },
};

function normalizeContact(value: string): string {
  return (value || '').trim().toLowerCase();
}

function extractEmailFromHeader(raw: string): string {
  const match = (raw || '').match(/<([^>]+)>/);
  const candidate = match ? match[1] : raw;
  return candidate.trim().toLowerCase();
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnly(iso?: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function addDaysIsoDate(days: number): string {
  const d = new Date(Date.now() + Math.max(1, days) * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function getInstagramWindowInfo(windowExpiresAt?: string): {
  valid: boolean;
  label: string;
  expired: boolean;
} {
  if (!windowExpiresAt) {
    return {
      valid: false,
      label: 'Awaiting inbound IG message (24h window)',
      expired: true,
    };
  }
  const expMs = Date.parse(windowExpiresAt);
  if (Number.isNaN(expMs)) {
    return {
      valid: false,
      label: '24h window unverified',
      expired: true,
    };
  }
  const remainingMs = expMs - Date.now();
  if (remainingMs <= 0) {
    return {
      valid: false,
      label: '24h Meta reply window expired',
      expired: true,
    };
  }
  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
  return {
    valid: true,
    label: `${hours}h ${mins}m left in 24h Meta window`,
    expired: false,
  };
}

function getStatusBadgeStyle(status: OutreachMessageRecord['status']): string {
  switch (status) {
    case 'sent':
    case 'delivered':
      return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
    case 'replied':
    case 'received':
      return 'text-sky-300 border-sky-500/30 bg-sky-500/10';
    case 'pending_approval':
    case 'draft':
    case 'approved':
      return 'text-amber-300 border-amber-500/30 bg-amber-500/10';
    case 'failed':
    case 'suppressed':
      return 'text-red-400 border-red-500/30 bg-red-500/10';
    default:
      return 'text-[#A1A8B6] border-white/[0.12] bg-[#1B1F27]';
  }
}

export function OutreachWorkspace({
  profile,
  leads,
  clients,
  editorCandidates,
  editorApplications,
  outreachMessages,
  suppressionList,
  onOpenSettings,
}: OutreachWorkspaceProps) {
  const [folder, setFolder] = useState<WorkspaceFolder>('approval_queue');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [gmailSummary, setGmailSummary] = useState<GmailConnectionSummary | null>(null);
  const [instagramSummary, setInstagramSummary] = useState<InstagramConnectionSummary | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [syncingGmail, setSyncingGmail] = useState(false);
  const [syncingInstagram, setSyncingInstagram] = useState(false);
  const [connectingChannel, setConnectingChannel] = useState<'gmail' | 'instagram' | null>(null);

  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Compose modal state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeChannel, setComposeChannel] = useState<OutreachMessageChannel>('email');
  const [composePurpose, setComposePurpose] = useState<DraftPurpose>('client_acquisition');
  const [composeEntityType, setComposeEntityType] = useState<OutreachLinkedEntityType>('lead');
  const [composeEntityId, setComposeEntityId] = useState('');
  const [composeRecipientName, setComposeRecipientName] = useState('');
  const [composeToAddress, setComposeToAddress] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeFollowUpDate, setComposeFollowUpDate] = useState(addDaysIsoDate(3));
  const [composeThreadId, setComposeThreadId] = useState('');
  const [composeWindowExpiresAt, setComposeWindowExpiresAt] = useState('');
  const [composeInstructions, setComposeInstructions] = useState('');
  const [composeAiGenerated, setComposeAiGenerated] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  // Inline draft editor state (for selected draft / pending_approval)
  const [editTo, setEditTo] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editFollowUp, setEditFollowUp] = useState('');
  const [savingInline, setSavingInline] = useState(false);
  const [generatingReplyForId, setGeneratingReplyForId] = useState<string | null>(null);

  // Mandatory CEO Send Confirmation Modal state
  const [confirmSendTarget, setConfirmSendTarget] = useState<OutreachMessageRecord | null>(null);
  const [sendingConfirmed, setSendingConfirmed] = useState(false);

  // Suppression form state
  const [supChannel, setSupChannel] = useState<SuppressionChannel>('email');
  const [supIdentifier, setSupIdentifier] = useState('');
  const [supReason, setSupReason] = useState<SuppressionReason>('manual_ceo');
  const [supNotes, setSupNotes] = useState('');
  const [addingSup, setAddingSup] = useState(false);

  const loadConnectionStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const payload = await fetchFullIntegrationsStatus();
      setGmailSummary(payload.gmail || null);
      setInstagramSummary(payload.instagram || null);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to check Gmail and Instagram status.',
      });
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadConnectionStatus();
  }, [loadConnectionStatus]);

  // Fast suppression lookup
  const isRecipientSuppressed = useCallback(
    (channel: OutreachMessageChannel, address: string): SuppressionEntryRecord | null => {
      const normalized = extractEmailFromHeader(address);
      if (!normalized) return null;
      for (const entry of suppressionList) {
        const matchChannel = entry.channel === 'all' || entry.channel === channel;
        if (matchChannel && normalizeContact(entry.identifier) === normalized) {
          return entry;
        }
      }
      // Also respect Lead unsubscribed flag
      if (channel === 'email') {
        const unsubLead = leads.find(
          (l) => l.unsubscribed && normalizeContact(l.businessEmail) === normalized
        );
        if (unsubLead) {
          return {
            id: `lead_unsub_${unsubLead.id}`,
            channel: 'email',
            identifier: normalized,
            reason: 'unsubscribe_reply',
            notes: `Lead "${unsubLead.brandName}" is marked unsubscribed in CRM.`,
            addedByUid: profile.uid,
          };
        }
      }
      return null;
    },
    [suppressionList, leads, profile.uid]
  );

  // Auto-match an email or IG handle to existing CRM records
  const matchContactToEntity = useCallback(
    (
      channel: OutreachMessageChannel,
      contactValue: string,
      displayName = ''
    ): {
      linkedEntityType: OutreachLinkedEntityType;
      linkedEntityId: string;
      linkedEntityLabel: string;
    } => {
      const norm = extractEmailFromHeader(contactValue);
      const normName = normalizeContact(displayName);

      if (channel === 'email' && norm) {
        const lead = leads.find((l) => normalizeContact(l.businessEmail) === norm);
        if (lead) {
          return {
            linkedEntityType: 'lead',
            linkedEntityId: lead.id,
            linkedEntityLabel: lead.brandName,
          };
        }
        const client = clients.find((c) => normalizeContact(c.email) === norm);
        if (client) {
          return {
            linkedEntityType: 'client',
            linkedEntityId: client.id,
            linkedEntityLabel: client.company || client.clientName,
          };
        }
        const app = editorApplications.find((a) => normalizeContact(a.email) === norm);
        if (app) {
          return {
            linkedEntityType: 'editor_application',
            linkedEntityId: app.id,
            linkedEntityLabel: app.fullName,
          };
        }
        const cand = editorCandidates.find((c) => normalizeContact(c.publicContact).includes(norm));
        if (cand) {
          return {
            linkedEntityType: 'editor_candidate',
            linkedEntityId: cand.id,
            linkedEntityLabel: cand.fullName,
          };
        }
      }

      if (channel === 'instagram' && (norm || normName)) {
        const cleanHandle = normName.replace(/^@/, '');
        const lead = leads.find(
          (l) =>
            (cleanHandle && normalizeContact(l.instagramUrl).includes(cleanHandle)) ||
            (cleanHandle && normalizeContact(l.brandName).includes(cleanHandle))
        );
        if (lead) {
          return {
            linkedEntityType: 'lead',
            linkedEntityId: lead.id,
            linkedEntityLabel: lead.brandName,
          };
        }
        const client = clients.find(
          (c) =>
            cleanHandle &&
            (normalizeContact(c.clientName).includes(cleanHandle) ||
              normalizeContact(c.company).includes(cleanHandle))
        );
        if (client) {
          return {
            linkedEntityType: 'client',
            linkedEntityId: client.id,
            linkedEntityLabel: client.company || client.clientName,
          };
        }
      }

      return {
        linkedEntityType: 'none',
        linkedEntityId: '',
        linkedEntityLabel: '',
      };
    },
    [leads, clients, editorApplications, editorCandidates]
  );

  // Connect Gmail directly from workspace
  const handleQuickConnectGmail = async () => {
    setConnectingChannel('gmail');
    setBanner(null);
    try {
      const { accessToken, signedInEmail } = await requestGmailOAuthToken(PRIMARY_AGENCY_EMAIL);
      if (signedInEmail && signedInEmail !== PRIMARY_AGENCY_EMAIL) {
        setBanner({
          type: 'error',
          text: `Selected ${signedInEmail}. Please authorize ${PRIMARY_AGENCY_EMAIL} specifically (never your personal login).`,
        });
        return;
      }
      const res = await connectGmailAccountApi(accessToken);
      if (res.gmail) setGmailSummary(res.gmail);
      setBanner({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gmail authorization cancelled or failed.',
      });
    } finally {
      setConnectingChannel(null);
    }
  };

  // Connect Meta Instagram directly from workspace
  const handleQuickConnectInstagram = async () => {
    setConnectingChannel('instagram');
    setBanner(null);
    try {
      const outcome = await startMetaInstagramOAuthPopup(loadConnectionStatus);
      await loadConnectionStatus();
      setBanner({
        type: outcome.ok ? 'success' : 'error',
        text: outcome.ok
          ? `Connected Instagram Professional account${outcome.username ? ` (@${outcome.username})` : ''}.`
          : outcome.error || 'Meta Instagram authorization did not complete.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Instagram OAuth failed.',
      });
    } finally {
      setConnectingChannel(null);
    }
  };

  // Sync Gmail Inbox + Replies + Auto-Link CRM + Auto-Suppression on unsubscribe
  const handleSyncGmail = async () => {
    setSyncingGmail(true);
    setBanner(null);
    try {
      const res = await syncGmailInboxApi(25);
      if (res.gmail) setGmailSummary(res.gmail);
      if (!res.ok) {
        setBanner({
          type: 'error',
          text: res.error || 'Unable to sync Gmail inbox. Verify Gmail is connected.',
        });
        return;
      }

      const existingByProviderId = new Set(
        outreachMessages
          .filter((m) => m.channel === 'email' && m.providerMessageId)
          .map((m) => m.providerMessageId)
      );

      let importedCount = 0;
      let repliesLinked = 0;
      let unsubDetected = 0;

      for (const item of res.messages) {
        if (existingByProviderId.has(item.providerMessageId)) continue;

        const counterpartyAddress =
          item.direction === 'inbound' ? item.fromAddress : item.toAddress;
        const entityMatch = matchContactToEntity('email', counterpartyAddress, item.fromName);

        await createOutreachMessage(
          {
            channel: 'email',
            direction: item.direction,
            status: item.direction === 'inbound' ? 'received' : 'sent',
            threadId: item.threadId,
            providerMessageId: item.providerMessageId,
            fromAddress: item.fromAddress,
            toAddress: item.toAddress,
            recipientName: item.fromName || counterpartyAddress,
            subject: item.subject,
            body: item.body || item.snippet,
            linkedEntityType: entityMatch.linkedEntityType,
            linkedEntityId: entityMatch.linkedEntityId,
            linkedEntityLabel: entityMatch.linkedEntityLabel,
            approvalStatus: item.direction === 'inbound' ? 'not_required' : 'approved',
            approvedByUid: item.direction === 'inbound' ? 'none' : profile.uid,
            aiGenerated: false,
            sentOrReceivedAt: item.sentOrReceivedAt,
          },
          profile
        );
        importedCount += 1;

        if (item.direction === 'inbound') {
          // Mark any prior outbound messages in this thread as replied
          const priorOutbound = outreachMessages.filter(
            (m) =>
              m.channel === 'email' &&
              m.direction === 'outbound' &&
              m.threadId === item.threadId &&
              (m.status === 'sent' || m.status === 'delivered')
          );
          for (const out of priorOutbound) {
            await updateOutreachMessage(out.id, { status: 'replied' });
            repliesLinked += 1;
          }

          // Update linked Lead status to REPLIED (or unsubscribed if opt-out detected)
          if (entityMatch.linkedEntityType === 'lead' && entityMatch.linkedEntityId) {
            const lead = leads.find((l) => l.id === entityMatch.linkedEntityId);
            if (lead) {
              if (item.detectedUnsubscribe && !lead.unsubscribed) {
                await updateLead(
                  lead.id,
                  { unsubscribed: true, outreachStatus: 'NOT INTERESTED' },
                  profile
                );
              } else if (lead.outreachStatus === 'CONTACTED') {
                await updateLead(lead.id, { outreachStatus: 'REPLIED' }, profile);
              }
            }
          }

          // Auto-add unsubscribe reply to suppression list
          if (item.detectedUnsubscribe) {
            const senderEmail = extractEmailFromHeader(item.fromAddress);
            if (senderEmail && !isRecipientSuppressed('email', senderEmail)) {
              await addSuppressionEntry(
                {
                  channel: 'email',
                  identifier: senderEmail,
                  reason: 'unsubscribe_reply',
                  notes: `Auto-detected opt-out in Gmail thread ${item.threadId}`,
                },
                profile
              );
              unsubDetected += 1;
            }
          }
        }
      }

      setBanner({
        type: 'success',
        text: `Gmail sync complete (${PRIMARY_AGENCY_EMAIL}): ${importedCount} new message(s) imported, ${repliesLinked} thread(s) marked replied${
          unsubDetected > 0 ? `, ${unsubDetected} unsubscribe opt-out(s) added to suppression list` : ''
        }.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gmail sync failed.',
      });
    } finally {
      setSyncingGmail(false);
    }
  };

  // Sync Instagram Webhook Buffer + Live Conversations
  const handleSyncInstagram = async () => {
    setSyncingInstagram(true);
    setBanner(null);
    try {
      const res = await syncInstagramInboxApi();
      if (res.instagram) setInstagramSummary(res.instagram);
      if (!res.ok) {
        setBanner({
          type: 'error',
          text: res.error || 'Unable to sync Instagram conversations.',
        });
        return;
      }

      const existingByProviderId = new Set(
        outreachMessages
          .filter((m) => m.channel === 'instagram' && m.providerMessageId)
          .map((m) => m.providerMessageId)
      );

      let importedCount = 0;
      for (const item of res.messages) {
        if (existingByProviderId.has(item.providerMessageId)) continue;
        const counterparty = item.direction === 'inbound' ? item.fromAddress : item.toAddress;
        const entityMatch = matchContactToEntity('instagram', counterparty, item.recipientName);

        await createOutreachMessage(
          {
            channel: 'instagram',
            direction: item.direction,
            status: item.status,
            threadId: item.threadId,
            providerMessageId: item.providerMessageId,
            fromAddress: item.fromAddress,
            toAddress: item.toAddress,
            recipientName: item.recipientName || counterparty,
            subject: '',
            body: item.body,
            linkedEntityType: entityMatch.linkedEntityType,
            linkedEntityId: entityMatch.linkedEntityId,
            linkedEntityLabel: entityMatch.linkedEntityLabel,
            approvalStatus: item.direction === 'inbound' ? 'not_required' : 'approved',
            approvedByUid: item.direction === 'inbound' ? 'none' : profile.uid,
            aiGenerated: false,
            windowExpiresAt: item.windowExpiresAt,
            sentOrReceivedAt: item.sentOrReceivedAt,
          },
          profile
        );
        importedCount += 1;
      }

      setBanner({
        type: res.warning ? 'info' : 'success',
        text:
          `Instagram sync complete: ${importedCount} new message(s) imported.` +
          (res.warning ? ` Note: ${res.warning}` : ''),
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Instagram sync failed.',
      });
    } finally {
      setSyncingInstagram(false);
    }
  };

  // Folder counts & filtered list
  const counts = useMemo(() => {
    const emailCount = outreachMessages.filter((m) => m.channel === 'email').length;
    const igCount = outreachMessages.filter((m) => m.channel === 'instagram').length;
    const approvalCount = outreachMessages.filter(
      (m) => m.status === 'draft' || m.status === 'pending_approval'
    ).length;
    const sentCount = outreachMessages.filter(
      (m) =>
        m.direction === 'outbound' &&
        (m.status === 'sent' || m.status === 'delivered' || m.status === 'replied')
    ).length;
    const repliesCount = outreachMessages.filter((m) => m.direction === 'inbound').length;
    const failedCount = outreachMessages.filter(
      (m) => m.status === 'failed' || m.status === 'suppressed'
    ).length;
    const followUpMsgCount = outreachMessages.filter((m) => Boolean(m.followUpDueDate)).length;
    const followUpLeadCount = leads.filter(
      (l) => Boolean(l.nextFollowUpDate) && !l.unsubscribed && l.outreachStatus !== 'CONVERTED'
    ).length;

    return {
      email_inbox: emailCount,
      instagram_inbox: igCount,
      approval_queue: approvalCount,
      sent: sentCount,
      replies: repliesCount,
      failed: failedCount,
      follow_ups: followUpMsgCount + followUpLeadCount,
      suppression: suppressionList.length,
    };
  }, [outreachMessages, leads, suppressionList]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = outreachMessages.filter((m) => {
      if (folder === 'email_inbox') return m.channel === 'email';
      if (folder === 'instagram_inbox') return m.channel === 'instagram';
      if (folder === 'approval_queue') {
        return m.status === 'draft' || m.status === 'pending_approval';
      }
      if (folder === 'sent') {
        return (
          m.direction === 'outbound' &&
          (m.status === 'sent' || m.status === 'delivered' || m.status === 'replied')
        );
      }
      if (folder === 'replies') return m.direction === 'inbound';
      if (folder === 'failed') return m.status === 'failed' || m.status === 'suppressed';
      if (folder === 'follow_ups') return Boolean(m.followUpDueDate);
      return false;
    });

    const searched = !q
      ? base
      : base.filter((m) =>
          [
            m.recipientName,
            m.toAddress,
            m.fromAddress,
            m.subject,
            m.body,
            m.linkedEntityLabel,
            m.status,
          ]
            .join(' ')
            .toLowerCase()
            .includes(q)
        );

    return searched.sort((a, b) => {
      if (folder === 'follow_ups') {
        return (a.followUpDueDate || '9999').localeCompare(b.followUpDueDate || '9999');
      }
      return (b.sentOrReceivedAt || '').localeCompare(a.sentOrReceivedAt || '');
    });
  }, [outreachMessages, folder, searchQuery]);

  const leadFollowUps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads
      .filter(
        (l) => Boolean(l.nextFollowUpDate) && !l.unsubscribed && l.outreachStatus !== 'CONVERTED'
      )
      .filter((l) =>
        !q
          ? true
          : [l.brandName, l.contactName, l.businessEmail, l.industry].join(' ').toLowerCase().includes(q)
      )
      .sort((a, b) => a.nextFollowUpDate.localeCompare(b.nextFollowUpDate));
  }, [leads, searchQuery]);

  const selectedMessage = useMemo(
    () => outreachMessages.find((m) => m.id === selectedId) || null,
    [outreachMessages, selectedId]
  );

  // Populate inline editor whenever selection changes
  useEffect(() => {
    if (!selectedMessage) return;
    setEditTo(selectedMessage.toAddress || '');
    setEditSubject(selectedMessage.subject || '');
    setEditBody(selectedMessage.body || '');
    setEditFollowUp(formatDateOnly(selectedMessage.followUpDueDate));
  }, [selectedMessage?.id]);

  // Thread history for the currently selected message
  const threadMessages = useMemo(() => {
    if (!selectedMessage) return [];
    const targetThread = selectedMessage.threadId;
    const counterparty = normalizeContact(
      selectedMessage.direction === 'inbound'
        ? selectedMessage.fromAddress
        : selectedMessage.toAddress
    );

    return outreachMessages
      .filter((m) => {
        if (targetThread && m.threadId && m.threadId === targetThread) return true;
        if (m.channel !== selectedMessage.channel) return false;
        const mCounterparty = normalizeContact(
          m.direction === 'inbound' ? m.fromAddress : m.toAddress
        );
        return Boolean(counterparty && mCounterparty && counterparty === mCounterparty);
      })
      .sort((a, b) => (a.sentOrReceivedAt || '').localeCompare(b.sentOrReceivedAt || ''));
  }, [selectedMessage, outreachMessages]);

  // Latest valid 24h Instagram window in current thread
  const threadInstagramWindow = useMemo(() => {
    if (!selectedMessage || selectedMessage.channel !== 'instagram') return '';
    const windows = threadMessages
      .map((m) => m.windowExpiresAt)
      .filter((w): w is string => Boolean(w && !Number.isNaN(Date.parse(w))))
      .sort((a, b) => Date.parse(b) - Date.parse(a));
    return windows[0] || selectedMessage.windowExpiresAt || '';
  }, [selectedMessage, threadMessages]);

  // Entity selection helper for Compose modal
  const handleSelectComposeEntity = (type: OutreachLinkedEntityType, id: string) => {
    setComposeEntityType(type);
    setComposeEntityId(id);
    if (!id || type === 'none') return;

    if (type === 'lead') {
      const lead = leads.find((l) => l.id === id);
      if (lead) {
        setComposeRecipientName(lead.contactName || lead.brandName);
        if (composeChannel === 'email') {
          setComposeToAddress(lead.businessEmail || '');
          if (lead.draftEmailSubject && !composeSubject) setComposeSubject(lead.draftEmailSubject);
          if (lead.draftEmailBody && !composeBody) setComposeBody(lead.draftEmailBody);
        } else {
          setComposeToAddress(lead.instagramUrl || '');
          if (lead.draftInstagramDm && !composeBody) setComposeBody(lead.draftInstagramDm);
        }
        setComposePurpose('client_acquisition');
      }
    } else if (type === 'client') {
      const client = clients.find((c) => c.id === id);
      if (client) {
        setComposeRecipientName(client.clientName || client.company);
        if (composeChannel === 'email') setComposeToAddress(client.email || '');
        setComposePurpose('client_update');
      }
    } else if (type === 'editor_candidate') {
      const cand = editorCandidates.find((c) => c.id === id);
      if (cand) {
        setComposeRecipientName(cand.fullName);
        if (composeChannel === 'email') setComposeToAddress(cand.publicContact || '');
        if (cand.recruitmentInviteDraft && !composeBody) setComposeBody(cand.recruitmentInviteDraft);
        setComposePurpose('editor_recruitment');
      }
    } else if (type === 'editor_application') {
      const app = editorApplications.find((a) => a.id === id);
      if (app) {
        setComposeRecipientName(app.fullName);
        if (composeChannel === 'email') setComposeToAddress(app.email || '');
        setComposePurpose('editor_recruitment');
      }
    }
  };

  const getSelectedEntitySummary = (
    type: OutreachLinkedEntityType,
    id: string
  ): { label: string; summary: string } => {
    if (type === 'lead') {
      const lead = leads.find((l) => l.id === id);
      if (lead) {
        return {
          label: lead.brandName,
          summary: `Lead: ${lead.brandName} (${lead.industry}). Contact: ${lead.contactName || 'Team'}. Stage: ${lead.outreachStatus}. Score: ${lead.leadScore}/100. Notes: ${lead.researchNotes.slice(0, 500)}`,
        };
      }
    }
    if (type === 'client') {
      const client = clients.find((c) => c.id === id);
      if (client) {
        return {
          label: client.company || client.clientName,
          summary: `Client: ${client.clientName} at ${client.company}. Service: ${client.serviceRequested} (${client.numberOfVideos} videos, ${client.videoDuration}). Status: ${client.status}. Deadline: ${client.deadline || 'TBD'}.`,
        };
      }
    }
    if (type === 'editor_candidate') {
      const cand = editorCandidates.find((c) => c.id === id);
      if (cand) {
        return {
          label: cand.fullName,
          summary: `Editor Candidate: ${cand.fullName}. Skills: ${cand.verifiedSkills}. Styles: ${cand.editingStyles}. Portfolio: ${cand.portfolioUrl}. Score: ${cand.score}/100.`,
        };
      }
    }
    if (type === 'editor_application') {
      const app = editorApplications.find((a) => a.id === id);
      if (app) {
        return {
          label: app.fullName,
          summary: `Editor Applicant: ${app.fullName}. Stage: ${app.stage}. Skills: ${app.softwareSkills}. Styles: ${app.editingStyles}. Rate: ${app.expectedRate}. Portfolio: ${app.portfolioUrl}.`,
        };
      }
    }
    return {
      label: '',
      summary: `Direct Motionexa agency outreach to ${composeRecipientName || composeToAddress}.`,
    };
  };

  const openNewCompose = (opts?: {
    channel?: OutreachMessageChannel;
    purpose?: DraftPurpose;
    entityType?: OutreachLinkedEntityType;
    entityId?: string;
    recipientName?: string;
    toAddress?: string;
    subject?: string;
    body?: string;
    threadId?: string;
    windowExpiresAt?: string;
  }) => {
    setComposeChannel(opts?.channel || 'email');
    setComposePurpose(opts?.purpose || 'client_acquisition');
    setComposeEntityType(opts?.entityType || 'lead');
    setComposeEntityId(opts?.entityId || '');
    setComposeRecipientName(opts?.recipientName || '');
    setComposeToAddress(opts?.toAddress || '');
    setComposeSubject(opts?.subject || '');
    setComposeBody(opts?.body || '');
    setComposeFollowUpDate(addDaysIsoDate(3));
    setComposeThreadId(opts?.threadId || '');
    setComposeWindowExpiresAt(opts?.windowExpiresAt || '');
    setComposeInstructions('');
    setComposeAiGenerated(false);
    setComposeOpen(true);
  };

  // Generate AI Draft inside Compose Modal
  const handleGenerateComposeAiDraft = async () => {
    setDraftingAi(true);
    setBanner(null);
    try {
      const entity = getSelectedEntitySummary(composeEntityType, composeEntityId);
      const draft = await generateAiOutreachDraftApi({
        channel: composeChannel,
        purpose: composePurpose,
        recipientName: composeRecipientName || entity.label || 'there',
        recipientAddress: composeToAddress,
        entitySummary: entity.summary,
        customInstructions: composeInstructions,
      });
      if (composeChannel === 'email' && draft.subject) {
        setComposeSubject(draft.subject);
      }
      setComposeBody(draft.body);
      setComposeFollowUpDate(addDaysIsoDate(draft.suggestedFollowUpDays || 3));
      setComposeAiGenerated(true);
      setBanner({
        type: 'success',
        text: `Gemini AI drafted a ${composeChannel === 'email' ? 'Gmail email' : 'Instagram reply'} (${draft.totalTokens} tokens). Review & queue for CEO approval before sending.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate AI outreach draft.',
      });
    } finally {
      setDraftingAi(false);
    }
  };

  // Save Compose as CEO Approval Queue draft
  const handleSaveComposeToQueue = async (openConfirmImmediately = false) => {
    if (!composeToAddress.trim() || !composeBody.trim()) {
      setBanner({
        type: 'error',
        text: 'Recipient address/IGSID and message body are required.',
      });
      return;
    }
    if (composeChannel === 'email' && !composeSubject.trim()) {
      setBanner({
        type: 'error',
        text: 'Email subject is required.',
      });
      return;
    }

    setSavingDraft(true);
    setBanner(null);
    try {
      const entity = getSelectedEntitySummary(composeEntityType, composeEntityId);
      const idempotencyKey = makeSafeDocId('idem');
      const fromAddr =
        composeChannel === 'email'
          ? gmailSummary?.connectedEmail || PRIMARY_AGENCY_EMAIL
          : instagramSummary?.username
          ? `@${instagramSummary.username}`
          : instagramSummary?.igBusinessId || 'instagram_unconnected';

      const newId = await createOutreachMessage(
        {
          channel: composeChannel,
          direction: 'outbound',
          status: 'pending_approval',
          threadId: composeThreadId || undefined,
          fromAddress: fromAddr,
          toAddress: composeToAddress.trim(),
          recipientName: composeRecipientName.trim() || entity.label || composeToAddress.trim(),
          subject: composeChannel === 'email' ? composeSubject.trim() : '',
          body: composeBody.trim(),
          linkedEntityType: composeEntityType,
          linkedEntityId: composeEntityId,
          linkedEntityLabel: entity.label,
          approvalStatus: 'pending',
          approvedByUid: 'none',
          idempotencyKey,
          aiGenerated: composeAiGenerated,
          followUpDueDate: composeFollowUpDate,
          windowExpiresAt: composeWindowExpiresAt,
          sentOrReceivedAt: new Date().toISOString(),
        },
        profile
      );

      setComposeOpen(false);
      setFolder('approval_queue');
      setSelectedId(newId);

      if (openConfirmImmediately) {
        const draftObj: OutreachMessageRecord = {
          id: newId,
          channel: composeChannel,
          direction: 'outbound',
          status: 'pending_approval',
          threadId: composeThreadId || newId,
          providerMessageId: '',
          fromAddress: fromAddr,
          toAddress: composeToAddress.trim(),
          recipientName: composeRecipientName.trim() || entity.label || composeToAddress.trim(),
          subject: composeChannel === 'email' ? composeSubject.trim() : '',
          body: composeBody.trim(),
          linkedEntityType: composeEntityType,
          linkedEntityId: composeEntityId,
          linkedEntityLabel: entity.label,
          approvalStatus: 'pending',
          approvedByUid: 'none',
          idempotencyKey,
          aiGenerated: composeAiGenerated,
          followUpDueDate: composeFollowUpDate,
          windowExpiresAt: composeWindowExpiresAt,
          errorMessage: '',
          sentOrReceivedAt: new Date().toISOString(),
          createdBy: profile.uid,
        };
        setConfirmSendTarget(draftObj);
      } else {
        setBanner({
          type: 'success',
          text: 'Draft saved to CEO Approval Queue. Nothing is sent until you explicitly confirm.',
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save draft.',
      });
    } finally {
      setSavingDraft(false);
    }
  };

  // Draft Contextual AI Reply for any inbound message or thread
  const handleDraftAiReply = async (sourceMsg: OutreachMessageRecord) => {
    setGeneratingReplyForId(sourceMsg.id);
    setBanner(null);
    try {
      const counterparty =
        sourceMsg.direction === 'inbound' ? sourceMsg.fromAddress : sourceMsg.toAddress;
      const cleanTo =
        sourceMsg.channel === 'email' ? extractEmailFromHeader(counterparty) : counterparty;

      const entity = getSelectedEntitySummary(
        sourceMsg.linkedEntityType,
        sourceMsg.linkedEntityId
      );

      const recentThreadText = threadMessages
        .slice(-5)
        .map(
          (m) =>
            `[${m.direction.toUpperCase()} ${formatShortTimestamp(m.sentOrReceivedAt)}] ${
              m.subject ? `Subject: ${m.subject}\n` : ''
            }${m.body}`
        )
        .join('\n---\n');

      const draft = await generateAiOutreachDraftApi({
        channel: sourceMsg.channel,
        purpose: 'contextual_reply',
        recipientName: sourceMsg.recipientName || cleanTo,
        recipientAddress: cleanTo,
        entitySummary: entity.summary,
        conversationContext: recentThreadText || sourceMsg.body,
      });

      const replySubject =
        sourceMsg.channel === 'email'
          ? sourceMsg.subject?.toLowerCase().startsWith('re:')
            ? sourceMsg.subject
            : `Re: ${sourceMsg.subject || draft.subject}`
          : '';

      const fromAddr =
        sourceMsg.channel === 'email'
          ? gmailSummary?.connectedEmail || PRIMARY_AGENCY_EMAIL
          : instagramSummary?.username
          ? `@${instagramSummary.username}`
          : instagramSummary?.igBusinessId || 'instagram_unconnected';

      const newDraftId = await createOutreachMessage(
        {
          channel: sourceMsg.channel,
          direction: 'outbound',
          status: 'pending_approval',
          threadId: sourceMsg.threadId,
          fromAddress: fromAddr,
          toAddress: cleanTo,
          recipientName: sourceMsg.recipientName || cleanTo,
          subject: replySubject,
          body: draft.body,
          linkedEntityType: sourceMsg.linkedEntityType,
          linkedEntityId: sourceMsg.linkedEntityId,
          linkedEntityLabel: sourceMsg.linkedEntityLabel,
          approvalStatus: 'pending',
          approvedByUid: 'none',
          aiGenerated: true,
          followUpDueDate: addDaysIsoDate(draft.suggestedFollowUpDays || 3),
          windowExpiresAt:
            sourceMsg.channel === 'instagram'
              ? threadInstagramWindow || sourceMsg.windowExpiresAt
              : '',
          sentOrReceivedAt: new Date().toISOString(),
        },
        profile
      );

      setFolder('approval_queue');
      setSelectedId(newDraftId);
      setBanner({
        type: 'success',
        text: `AI contextual reply created in CEO Approval Queue (${draft.totalTokens} tokens). Review & confirm before sending.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to draft contextual AI reply.',
      });
    } finally {
      setGeneratingReplyForId(null);
    }
  };

  // Save inline edits on a selected draft
  const handleSaveInlineDraft = async () => {
    if (!selectedMessage) return;
    setSavingInline(true);
    try {
      await updateOutreachMessage(selectedMessage.id, {
        toAddress: editTo.trim(),
        subject: selectedMessage.channel === 'email' ? editSubject.trim() : '',
        body: editBody.trim(),
        followUpDueDate: editFollowUp,
      });
      setBanner({ type: 'success', text: 'Draft changes saved.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save draft edits.',
      });
    } finally {
      setSavingInline(false);
    }
  };

  // Re-link message to CRM entity
  const handleRelinkEntity = async (
    msg: OutreachMessageRecord,
    entityType: OutreachLinkedEntityType,
    entityId: string
  ) => {
    const entity = getSelectedEntitySummary(entityType, entityId);
    try {
      await updateOutreachMessage(msg.id, {
        linkedEntityType: entityType,
        linkedEntityId: entityId,
        linkedEntityLabel: entity.label,
      });
      setBanner({
        type: 'success',
        text: entityId ? `Linked conversation to ${entity.label}.` : 'Cleared CRM link.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update CRM link.',
      });
    }
  };

  // Execute Approved Outbound Send ONLY after explicit CEO Confirmation Modal
  const handleExecuteConfirmedSend = async () => {
    if (!confirmSendTarget) return;
    const msg = confirmSendTarget;

    // Make sure latest inline edits are used if editing the selected draft
    const finalTo = selectedMessage?.id === msg.id ? editTo.trim() || msg.toAddress : msg.toAddress;
    const finalSubject =
      selectedMessage?.id === msg.id ? editSubject.trim() || msg.subject : msg.subject;
    const finalBody = selectedMessage?.id === msg.id ? editBody.trim() || msg.body : msg.body;
    const finalFollowUp =
      selectedMessage?.id === msg.id ? editFollowUp || msg.followUpDueDate : msg.followUpDueDate;

    const suppressedMatch = isRecipientSuppressed(msg.channel, finalTo);
    if (suppressedMatch) {
      await updateOutreachMessage(msg.id, {
        status: 'suppressed',
        errorMessage: `Blocked by suppression list (${suppressedMatch.reason}): ${suppressedMatch.identifier}`,
      });
      setConfirmSendTarget(null);
      setBanner({
        type: 'error',
        text: `Send blocked: ${finalTo} is on the suppression / unsubscribe list.`,
      });
      return;
    }

    setSendingConfirmed(true);
    setBanner(null);
    try {
      // Save any edited draft text first
      if (selectedMessage?.id === msg.id) {
        await updateOutreachMessage(msg.id, {
          toAddress: finalTo,
          subject: msg.channel === 'email' ? finalSubject : '',
          body: finalBody,
          followUpDueDate: finalFollowUp,
        });
      }

      const effectiveWindow =
        msg.channel === 'instagram' ? msg.windowExpiresAt || threadInstagramWindow : undefined;

      const result = await sendApprovedOutreachApi({
        channel: msg.channel,
        to: finalTo,
        subject: msg.channel === 'email' ? finalSubject : undefined,
        body: finalBody,
        threadId: msg.threadId && !msg.threadId.startsWith('emmsg_') ? msg.threadId : undefined,
        windowExpiresAt: effectiveWindow,
        idempotencyKey: msg.idempotencyKey || makeSafeDocId('idem'),
        suppressed: false,
        ceoApproved: true,
      });

      if (result.dispatched) {
        await updateOutreachMessage(msg.id, {
          status: 'sent',
          approvalStatus: 'approved',
          approvedByUid: profile.uid,
          providerMessageId: result.providerMessageId || msg.providerMessageId,
          threadId: result.threadId || msg.threadId,
          sentOrReceivedAt: result.sentAt || new Date().toISOString(),
          errorMessage: '',
        });

        // Update linked Lead CRM record if applicable
        if (msg.linkedEntityType === 'lead' && msg.linkedEntityId) {
          const linkedLead = leads.find((l) => l.id === msg.linkedEntityId);
          if (linkedLead) {
            await updateLead(
              linkedLead.id,
              {
                outreachStatus: 'CONTACTED',
                lastContactDate: new Date().toISOString().slice(0, 10),
                nextFollowUpDate: finalFollowUp || linkedLead.nextFollowUpDate,
              },
              profile
            );
          }
        }

        await logActivity({
          actorUid: profile.uid,
          actorName: profile.displayName,
          actorRole: profile.role,
          category: msg.linkedEntityType === 'client' ? 'client' : 'lead',
          action: `Sent CEO-approved ${msg.channel === 'email' ? 'Gmail email' : 'Instagram reply'}`,
          details: `To: ${finalTo} · Provider ID: ${result.providerMessageId || 'confirmed'}`,
        });

        setBanner({
          type: 'success',
          text: `${result.message}${result.providerMessageId ? ` (ID: ${result.providerMessageId})` : ''}`,
        });
        setConfirmSendTarget(null);
      } else {
        await updateOutreachMessage(msg.id, {
          status: 'failed',
          errorMessage: result.message,
        });
        setBanner({
          type: 'error',
          text: result.message,
        });
        setConfirmSendTarget(null);
      }
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Outbound dispatch failed.';
      await updateOutreachMessage(msg.id, {
        status: 'failed',
        errorMessage: errText,
      }).catch(() => {});
      setBanner({ type: 'error', text: errText });
      setConfirmSendTarget(null);
    } finally {
      setSendingConfirmed(false);
    }
  };

  // Reject / Delete draft
  const handleRejectDraft = async (msg: OutreachMessageRecord) => {
    try {
      await deleteOutreachMessage(msg.id);
      if (selectedId === msg.id) setSelectedId(null);
      setBanner({ type: 'info', text: 'Draft discarded from queue.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to discard draft.',
      });
    }
  };

  // Retry failed message as a fresh draft with new idempotency key
  const handleRetryFailedAsDraft = async (msg: OutreachMessageRecord) => {
    try {
      const newId = await createOutreachMessage(
        {
          channel: msg.channel,
          direction: 'outbound',
          status: 'pending_approval',
          threadId: msg.threadId,
          fromAddress: msg.fromAddress,
          toAddress: msg.toAddress,
          recipientName: msg.recipientName,
          subject: msg.subject,
          body: msg.body,
          linkedEntityType: msg.linkedEntityType,
          linkedEntityId: msg.linkedEntityId,
          linkedEntityLabel: msg.linkedEntityLabel,
          approvalStatus: 'pending',
          approvedByUid: 'none',
          idempotencyKey: makeSafeDocId('idem'),
          aiGenerated: msg.aiGenerated,
          followUpDueDate: msg.followUpDueDate,
          windowExpiresAt: msg.windowExpiresAt,
          sentOrReceivedAt: new Date().toISOString(),
        },
        profile
      );
      setFolder('approval_queue');
      setSelectedId(newId);
      setBanner({
        type: 'success',
        text: 'Cloned failed message into CEO Approval Queue for review and retry.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not clone failed message.',
      });
    }
  };

  // Quick suppress contact from a conversation
  const handleSuppressConversationContact = async (msg: OutreachMessageRecord) => {
    const rawAddr = msg.direction === 'inbound' ? msg.fromAddress : msg.toAddress;
    const identifier = msg.channel === 'email' ? extractEmailFromHeader(rawAddr) : rawAddr.trim();
    if (!identifier) return;
    if (isRecipientSuppressed(msg.channel, identifier)) {
      setBanner({ type: 'info', text: `${identifier} is already on the suppression list.` });
      return;
    }
    try {
      await addSuppressionEntry(
        {
          channel: msg.channel,
          identifier,
          reason: 'manual_ceo',
          notes: `Suppressed from Outreach Inbox (${msg.linkedEntityLabel || msg.recipientName})`,
        },
        profile
      );
      if (msg.linkedEntityType === 'lead' && msg.linkedEntityId) {
        await updateLead(msg.linkedEntityId, { unsubscribed: true }, profile).catch(() => {});
      }
      setBanner({
        type: 'success',
        text: `Added ${identifier} to the suppression list. Future sends to this contact will be blocked.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add suppression entry.',
      });
    }
  };

  // Manual suppression form submit
  const handleAddManualSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supIdentifier.trim()) return;
    setAddingSup(true);
    try {
      await addSuppressionEntry(
        {
          channel: supChannel,
          identifier: supIdentifier.trim(),
          reason: supReason,
          notes: supNotes.trim(),
        },
        profile
      );
      setSupIdentifier('');
      setSupNotes('');
      setBanner({ type: 'success', text: 'Contact added to suppression / unsubscribe list.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add suppression entry.',
      });
    } finally {
      setAddingSup(false);
    }
  };

  const gmailStatus: DetailedConnectionStatus = gmailSummary?.status || 'NOT_CONNECTED';
  const igStatus: DetailedConnectionStatus = instagramSummary?.status || 'NOT_CONNECTED';
  const gmailMeta = CONNECTION_META[gmailStatus];
  const igMeta = CONNECTION_META[igStatus];

  const folderTabs: Array<{ id: WorkspaceFolder; label: string; count: number }> = [
    { id: 'approval_queue', label: 'AI Drafts & Approval', count: counts.approval_queue },
    { id: 'email_inbox', label: 'Email Inbox', count: counts.email_inbox },
    { id: 'instagram_inbox', label: 'Instagram Inbox', count: counts.instagram_inbox },
    { id: 'sent', label: 'Sent', count: counts.sent },
    { id: 'replies', label: 'Replies', count: counts.replies },
    { id: 'failed', label: 'Failed', count: counts.failed },
    { id: 'follow_ups', label: 'Follow-Ups', count: counts.follow_ups },
    { id: 'suppression', label: 'Suppression List', count: counts.suppression },
  ];

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F5F7]">
            Unified Outreach Workspace
          </h1>
          <p className="text-sm text-[#A1A8B6] mt-1">
            Official Gmail ({PRIMARY_AGENCY_EMAIL}) &amp; Meta Instagram Messaging · ₹0 Integration ·
            Mandatory CEO Send Approval
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.10] rounded-lg text-xs font-medium text-[#E5E8EE] cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            Connection Settings
          </button>
          <button
            type="button"
            onClick={() => openNewCompose()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Compose Outreach
          </button>
        </div>
      </div>

      {/* Live Channel Status Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Gmail Card */}
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#E5E8EE] shrink-0" />
              <span className="text-sm font-semibold text-[#F4F5F7]">Official Gmail API</span>
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${gmailMeta.textClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${gmailMeta.dotClass}`} />
                {loadingStatus ? 'Checking...' : gmailMeta.label}
              </span>
            </div>
            <p className="text-xs text-[#7B8494] truncate">
              {gmailStatus === 'CONNECTED' && gmailSummary?.connectedEmail
                ? `Verified mailbox: ${gmailSummary.connectedEmail}`
                : `Required mailbox: ${PRIMARY_AGENCY_EMAIL} (never personal account)`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {gmailStatus === 'CONNECTED' ? (
              <button
                type="button"
                onClick={handleSyncGmail}
                disabled={syncingGmail}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.12] rounded-lg text-xs font-medium text-[#F4F5F7] disabled:opacity-50 cursor-pointer"
              >
                {syncingGmail ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Sync Gmail
              </button>
            ) : (
              <button
                type="button"
                onClick={handleQuickConnectGmail}
                disabled={connectingChannel === 'gmail'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {connectingChannel === 'gmail' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Mail className="w-3.5 h-3.5" />
                )}
                Connect Gmail
              </button>
            )}
          </div>
        </div>

        {/* Instagram Card */}
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Instagram className="w-4 h-4 text-[#E5E8EE] shrink-0" />
              <span className="text-sm font-semibold text-[#F4F5F7]">Meta Instagram Messaging</span>
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${igMeta.textClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${igMeta.dotClass}`} />
                {loadingStatus ? 'Checking...' : igMeta.label}
              </span>
            </div>
            <p className="text-xs text-[#7B8494] truncate">
              {igStatus === 'CONNECTED' && instagramSummary?.username
                ? `Verified account: @${instagramSummary.username} · Signed webhooks & 24h reply window`
                : `Required account: ${instagramSummary?.expectedHandle || '@motionexa.media'} · Official Meta OAuth & signed webhooks`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {igStatus === 'CONNECTED' ? (
              <button
                type="button"
                onClick={handleSyncInstagram}
                disabled={syncingInstagram}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.12] rounded-lg text-xs font-medium text-[#F4F5F7] disabled:opacity-50 cursor-pointer"
              >
                {syncingInstagram ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Sync Instagram
              </button>
            ) : instagramSummary?.oauthConfigured ? (
              <button
                type="button"
                onClick={handleQuickConnectInstagram}
                disabled={connectingChannel === 'instagram'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {connectingChannel === 'instagram' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Instagram className="w-3.5 h-3.5" />
                )}
                Connect Instagram
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.12] rounded-lg text-xs font-medium text-[#E5E8EE] cursor-pointer"
              >
                Configure Meta App
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              : banner.type === 'error'
              ? 'bg-red-500/10 border-red-500/25 text-red-300'
              : 'bg-[#13161B] border-white/[0.12] text-[#E5E8EE]'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Folder Tabs */}
      <div className="border-b border-white/[0.08] overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {folderTabs.map((tab) => {
            const active = folder === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFolder(tab.id);
                  setSelectedId(null);
                }}
                className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
                  active
                    ? 'border-[#F4F5F7] text-[#F4F5F7]'
                    : 'border-transparent text-[#A1A8B6] hover:text-[#F4F5F7]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-[#F4F5F7]' : 'text-[#7B8494]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUPPRESSION LIST VIEW */}
      {folder === 'suppression' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleAddManualSuppression}
            className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-red-400" />
              <h2 className="text-sm font-semibold text-[#F4F5F7]">Add Suppressed Contact</h2>
            </div>
            <p className="text-xs text-[#7B8494]">
              Any email address or Instagram handle/IGSID on this list is automatically blocked from
              receiving outbound Gmail or Instagram messages.
            </p>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A1A8B6]">Channel</label>
              <select
                value={supChannel}
                onChange={(e) => setSupChannel(e.target.value as SuppressionChannel)}
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              >
                <option value="email">Email (Gmail)</option>
                <option value="instagram">Instagram</option>
                <option value="all">All Channels</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A1A8B6]">Email Address or Instagram Handle / IGSID</label>
              <input
                type="text"
                required
                value={supIdentifier}
                onChange={(e) => setSupIdentifier(e.target.value)}
                placeholder="name@company.com or ig_user_id"
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] placeholder:text-[#5E6675]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A1A8B6]">Reason</label>
              <select
                value={supReason}
                onChange={(e) => setSupReason(e.target.value as SuppressionReason)}
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              >
                <option value="manual_ceo">Manual CEO Opt-Out</option>
                <option value="unsubscribe_reply">Unsubscribe Reply</option>
                <option value="bounce">Bounced Address</option>
                <option value="platform_restriction">Platform Restriction</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#A1A8B6]">Notes (Optional)</label>
              <input
                type="text"
                value={supNotes}
                onChange={(e) => setSupNotes(e.target.value)}
                placeholder="Requested removal on call / reply"
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] placeholder:text-[#5E6675]"
              />
            </div>
            <button
              type="submit"
              disabled={addingSup}
              className="w-full py-2 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {addingSup ? 'Saving...' : 'Block Contact'}
            </button>
          </form>

          <div className="lg:col-span-2 bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F4F5F7]">
                Active Unsubscribe &amp; Suppression List ({suppressionList.length})
              </h2>
            </div>
            {suppressionList.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7B8494]">
                No suppressed contacts yet. Unsubscribe replies detected during Gmail sync are added
                here automatically.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {suppressionList.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-[#F4F5F7] truncate">
                          {entry.identifier}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-white/[0.10] text-[#A1A8B6]">
                          {entry.channel}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-red-500/30 bg-red-500/10 text-red-400">
                          {entry.reason.replace('_', ' ')}
                        </span>
                      </div>
                      {entry.notes && (
                        <p className="text-xs text-[#7B8494] mt-1 truncate">{entry.notes}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSuppressionEntry(entry.id)}
                      className="p-1.5 text-[#7B8494] hover:text-red-400 cursor-pointer"
                      title="Remove from suppression list"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MAIN SPLIT MASTER-DETAIL OUTREACH WORKSPACE */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[540px]">
          {/* Left Column: Message / Follow-Up List */}
          <div className="lg:col-span-5 bg-[#13161B] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
            <div className="p-3.5 border-b border-white/[0.08]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#7B8494] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search contact, subject, CRM brand, or body..."
                  className="w-full pl-9 pr-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] placeholder:text-[#5E6675]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] max-h-[640px]">
              {/* Lead Follow-Up Reminders Section when on Follow-Ups tab */}
              {folder === 'follow_ups' && leadFollowUps.length > 0 && (
                <div className="bg-[#0E1014]/60">
                  <div className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#7B8494] border-b border-white/[0.06]">
                    CRM Lead Follow-Up Reminders ({leadFollowUps.length})
                  </div>
                  {leadFollowUps.map((lead) => {
                    const overdue = lead.nextFollowUpDate <= todayStr;
                    return (
                      <div
                        key={lead.id}
                        className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <CalendarClock
                              className={`w-3.5 h-3.5 shrink-0 ${
                                overdue ? 'text-amber-400' : 'text-[#A1A8B6]'
                              }`}
                            />
                            <span className="text-xs font-semibold text-[#F4F5F7] truncate">
                              {lead.brandName}
                            </span>
                            <span
                              className={`text-[10px] font-mono ${
                                overdue ? 'text-amber-400' : 'text-[#7B8494]'
                              }`}
                            >
                              {overdue ? 'DUE' : ''} {lead.nextFollowUpDate}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#7B8494] truncate mt-0.5">
                            {lead.businessEmail || lead.instagramUrl || 'No direct email on record'} ·{' '}
                            {lead.outreachStatus}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openNewCompose({
                              channel: lead.businessEmail ? 'email' : 'instagram',
                              purpose: 'follow_up',
                              entityType: 'lead',
                              entityId: lead.id,
                              recipientName: lead.contactName || lead.brandName,
                              toAddress: lead.businessEmail || lead.instagramUrl || '',
                              subject: lead.draftEmailSubject
                                ? `Re: ${lead.draftEmailSubject}`
                                : `Following up — ${lead.brandName} x Motionexa`,
                            })
                          }
                          className="px-2.5 py-1.5 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.12] rounded-lg text-[11px] font-medium text-[#F4F5F7] shrink-0 cursor-pointer"
                        >
                          Draft Follow-Up
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {filteredMessages.length === 0 && !(folder === 'follow_ups' && leadFollowUps.length > 0) ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-xs font-medium text-[#E5E8EE]">No messages in this view</p>
                  <p className="text-[11px] text-[#7B8494]">
                    {folder === 'approval_queue'
                      ? 'Compose a new outreach message or generate an AI draft to queue it for CEO approval.'
                      : folder === 'email_inbox'
                      ? 'Connect contact.motionexa@gmail.com and click Sync Gmail to pull recent inbox & sent threads.'
                      : folder === 'instagram_inbox'
                      ? 'Connect your Meta Instagram Professional account and sync conversations or receive live webhooks.'
                      : 'Records will appear here automatically as outreach runs.'}
                  </p>
                </div>
              ) : (
                filteredMessages.map((msg) => {
                  const selected = msg.id === selectedId;
                  const counterparty =
                    msg.direction === 'inbound' ? msg.fromAddress : msg.toAddress;
                  const igWin =
                    msg.channel === 'instagram'
                      ? getInstagramWindowInfo(msg.windowExpiresAt)
                      : null;
                  const overdueFollowUp =
                    Boolean(msg.followUpDueDate) && msg.followUpDueDate <= todayStr;

                  return (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => setSelectedId(msg.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        selected ? 'bg-[#1B1F27]' : 'hover:bg-[#161A20]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {msg.channel === 'email' ? (
                            <Mail className="w-3.5 h-3.5 text-[#A1A8B6] shrink-0" />
                          ) : (
                            <Instagram className="w-3.5 h-3.5 text-[#A1A8B6] shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-[#F4F5F7] truncate">
                            {msg.recipientName || counterparty || 'Unnamed Contact'}
                          </span>
                          {msg.aiGenerated && (
                            <Sparkles
                              className="w-3 h-3 text-amber-300 shrink-0"
                              aria-label="AI Drafted"
                            />
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-[#7B8494] shrink-0">
                          {formatShortTimestamp(msg.sentOrReceivedAt)}
                        </span>
                      </div>

                      {msg.subject && (
                        <p className="text-xs text-[#E5E8EE] font-medium truncate mt-1">
                          {msg.subject}
                        </p>
                      )}
                      <p className="text-[11px] text-[#7B8494] line-clamp-2 mt-0.5">{msg.body}</p>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span
                          className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${getStatusBadgeStyle(
                            msg.status
                          )}`}
                        >
                          {msg.status.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-white/[0.08] text-[#A1A8B6]">
                          {msg.direction}
                        </span>
                        {msg.linkedEntityLabel && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-white/[0.10] bg-[#0E1014] text-[#E5E8EE] truncate max-w-[140px]">
                            {msg.linkedEntityLabel}
                          </span>
                        )}
                        {igWin && msg.direction === 'inbound' && (
                          <span
                            className={`text-[10px] ${
                              igWin.valid ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            · {igWin.valid ? igWin.label : 'Window expired'}
                          </span>
                        )}
                        {folder === 'follow_ups' && msg.followUpDueDate && (
                          <span
                            className={`text-[10px] font-mono ${
                              overdueFollowUp ? 'text-amber-400' : 'text-[#A1A8B6]'
                            }`}
                          >
                            · Follow-up {msg.followUpDueDate}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Conversation Detail, CRM Link & Approval Action Panel */}
          <div className="lg:col-span-7 bg-[#13161B] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden">
            {!selectedMessage ? (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-3">
                <Mail className="w-8 h-8 text-[#5E6675]" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#F4F5F7]">
                    Select a conversation or draft
                  </p>
                  <p className="text-xs text-[#7B8494] max-w-md">
                    Inspect full prospect, client, or editor thread history, generate contextual
                    Gemini AI drafts, and approve outbound Gmail or Instagram messages.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openNewCompose()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Outreach Message
                </button>
              </div>
            ) : (
              <div className="flex flex-col h-full">
                {/* Detail Header */}
                <div className="p-5 border-b border-white/[0.08] space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        {selectedMessage.channel === 'email' ? (
                          <Mail className="w-4 h-4 text-[#E5E8EE]" />
                        ) : (
                          <Instagram className="w-4 h-4 text-[#E5E8EE]" />
                        )}
                        <h2 className="text-base font-semibold text-[#F4F5F7] truncate">
                          {selectedMessage.subject ||
                            selectedMessage.recipientName ||
                            selectedMessage.fromAddress}
                        </h2>
                      </div>
                      <p className="text-xs text-[#7B8494] font-mono break-all">
                        From: {selectedMessage.fromAddress || '—'} → To:{' '}
                        {selectedMessage.toAddress || '—'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[11px] uppercase tracking-wider px-2 py-1 rounded border ${getStatusBadgeStyle(
                          selectedMessage.status
                        )}`}
                      >
                        {selectedMessage.status.replace('_', ' ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSuppressConversationContact(selectedMessage)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1B1F27] hover:bg-red-500/15 border border-white/[0.10] hover:border-red-500/30 rounded-lg text-[11px] text-[#A1A8B6] hover:text-red-300 cursor-pointer"
                        title="Add contact to suppression / unsubscribe list"
                      >
                        <Ban className="w-3 h-3" />
                        Suppress
                      </button>
                    </div>
                  </div>

                  {/* CRM Record Link Bar */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link2 className="w-3.5 h-3.5 text-[#7B8494]" />
                    <span className="text-[11px] text-[#A1A8B6]">CRM Link:</span>
                    <select
                      value={`${selectedMessage.linkedEntityType}:${selectedMessage.linkedEntityId}`}
                      onChange={(e) => {
                        const [type, id] = e.target.value.split(':') as [
                          OutreachLinkedEntityType,
                          string
                        ];
                        void handleRelinkEntity(selectedMessage, type || 'none', id || '');
                      }}
                      className="px-2.5 py-1 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#E5E8EE] max-w-xs"
                    >
                      <option value="none:">Unlinked</option>
                      <optgroup label="Leads CRM">
                        {leads.map((l) => (
                          <option key={l.id} value={`lead:${l.id}`}>
                            Lead: {l.brandName} ({l.outreachStatus})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Clients">
                        {clients.map((c) => (
                          <option key={c.id} value={`client:${c.id}`}>
                            Client: {c.company || c.clientName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Editor Candidates">
                        {editorCandidates.map((c) => (
                          <option key={c.id} value={`editor_candidate:${c.id}`}>
                            Editor: {c.fullName}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Editor Applications">
                        {editorApplications.map((a) => (
                          <option key={a.id} value={`editor_application:${a.id}`}>
                            Applicant: {a.fullName}
                          </option>
                        ))}
                      </optgroup>
                    </select>

                    {selectedMessage.channel === 'instagram' && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] ml-auto ${
                          getInstagramWindowInfo(threadInstagramWindow).valid
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {getInstagramWindowInfo(threadInstagramWindow).label}
                      </span>
                    )}
                  </div>
                </div>

                {/* Error Banner for Failed/Suppressed Messages */}
                {selectedMessage.errorMessage && (
                  <div className="mx-5 mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/25 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 text-xs text-red-300">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{selectedMessage.errorMessage}</span>
                    </div>
                    {selectedMessage.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => handleRetryFailedAsDraft(selectedMessage)}
                        className="px-2.5 py-1 bg-[#1B1F27] border border-white/[0.12] rounded text-[11px] font-medium text-[#F4F5F7] shrink-0 cursor-pointer"
                      >
                        Retry as Draft
                      </button>
                    )}
                  </div>
                )}

                {/* Draft Editor & Approval Actions (if draft / pending_approval) */}
                {selectedMessage.status === 'draft' ||
                selectedMessage.status === 'pending_approval' ? (
                  <div className="p-5 space-y-4 flex-1 overflow-y-auto">
                    {isRecipientSuppressed(selectedMessage.channel, editTo) && (
                      <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
                        <Ban className="w-4 h-4 shrink-0" />
                        <span>
                          Blocked: <strong>{editTo}</strong> is on the Suppression / Unsubscribe
                          List.
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A8B6]">
                          {selectedMessage.channel === 'email'
                            ? 'Recipient Email'
                            : 'Instagram Recipient IGSID'}
                        </label>
                        <input
                          type="text"
                          value={editTo}
                          onChange={(e) => setEditTo(e.target.value)}
                          className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A8B6]">Follow-Up Reminder Date</label>
                        <input
                          type="date"
                          value={editFollowUp}
                          onChange={(e) => setEditFollowUp(e.target.value)}
                          className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                        />
                      </div>
                    </div>

                    {selectedMessage.channel === 'email' && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A8B6]">Email Subject</label>
                        <input
                          type="text"
                          value={editSubject}
                          onChange={(e) => setEditSubject(e.target.value)}
                          className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A8B6]">Message Body</label>
                      <textarea
                        rows={8}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        className="w-full px-3 py-2.5 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] leading-relaxed"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSaveInlineDraft}
                          disabled={savingInline}
                          className="px-3 py-2 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.12] rounded-lg text-xs font-medium text-[#E5E8EE] cursor-pointer"
                        >
                          {savingInline ? 'Saving...' : 'Save Edits'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRejectDraft(selectedMessage)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 bg-transparent hover:bg-red-500/10 border border-white/[0.10] hover:border-red-500/30 rounded-lg text-xs text-[#A1A8B6] hover:text-red-300 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Discard
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setConfirmSendTarget(selectedMessage)}
                        disabled={Boolean(isRecipientSuppressed(selectedMessage.channel, editTo))}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Review &amp; Approve Send
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Thread History View */
                  <div className="flex-1 flex flex-col overflow-hidden">
                    <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[460px]">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7B8494]">
                        Conversation History ({threadMessages.length})
                      </p>
                      {threadMessages.map((tm) => {
                        const isInbound = tm.direction === 'inbound';
                        return (
                          <div
                            key={tm.id}
                            className={`p-4 rounded-xl border space-y-2 ${
                              isInbound
                                ? 'bg-[#0E1014] border-white/[0.10]'
                                : 'bg-[#171B22] border-white/[0.08] ml-6'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#E5E8EE]">
                                {isInbound ? tm.recipientName || tm.fromAddress : `Motionexa (${tm.fromAddress})`}
                              </span>
                              <div className="flex items-center gap-2 text-[#7B8494] font-mono">
                                <span>{formatShortTimestamp(tm.sentOrReceivedAt)}</span>
                                {tm.providerMessageId && (
                                  <span title={`Provider ID: ${tm.providerMessageId}`}>
                                    #{tm.providerMessageId.slice(0, 8)}
                                  </span>
                                )}
                              </div>
                            </div>
                            {tm.subject && (
                              <p className="text-xs font-medium text-[#F4F5F7]">{tm.subject}</p>
                            )}
                            <p className="text-xs text-[#C8CDD8] whitespace-pre-wrap leading-relaxed">
                              {tm.body}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {/* Thread Action Footer */}
                    <div className="p-4 border-t border-white/[0.08] bg-[#0E1014] flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openNewCompose({
                            channel: selectedMessage.channel,
                            purpose: 'contextual_reply',
                            entityType: selectedMessage.linkedEntityType,
                            entityId: selectedMessage.linkedEntityId,
                            recipientName: selectedMessage.recipientName,
                            toAddress:
                              selectedMessage.channel === 'email'
                                ? extractEmailFromHeader(
                                    selectedMessage.direction === 'inbound'
                                      ? selectedMessage.fromAddress
                                      : selectedMessage.toAddress
                                  )
                                : selectedMessage.direction === 'inbound'
                                ? selectedMessage.fromAddress
                                : selectedMessage.toAddress,
                            subject:
                              selectedMessage.channel === 'email' && selectedMessage.subject
                                ? selectedMessage.subject.toLowerCase().startsWith('re:')
                                  ? selectedMessage.subject
                                  : `Re: ${selectedMessage.subject}`
                                : '',
                            threadId: selectedMessage.threadId,
                            windowExpiresAt: threadInstagramWindow,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.12] rounded-lg text-xs font-medium text-[#F4F5F7] cursor-pointer"
                      >
                        <MessageSquareReply className="w-3.5 h-3.5" />
                        Write Manual Reply
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDraftAiReply(selectedMessage)}
                        disabled={generatingReplyForId === selectedMessage.id}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        {generatingReplyForId === selectedMessage.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        Draft Contextual AI Reply
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* COMPOSE OUTREACH MODAL */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75">
          <div className="bg-[#13161B] border border-white/[0.12] rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-[#F4F5F7]">
                  Compose Outreach Draft
                </h2>
                <p className="text-xs text-[#7B8494]">
                  Draft manually or with free-tier Gemini AI · Requires explicit CEO confirmation to
                  send
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Channel & Purpose */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">Channel</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setComposeChannel('email')}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer ${
                        composeChannel === 'email'
                          ? 'bg-[#F4F5F7] text-[#090A0C] border-[#F4F5F7] font-semibold'
                          : 'bg-[#0E1014] text-[#A1A8B6] border-white/[0.10]'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Gmail
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposeChannel('instagram')}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer ${
                        composeChannel === 'instagram'
                          ? 'bg-[#F4F5F7] text-[#090A0C] border-[#F4F5F7] font-semibold'
                          : 'bg-[#0E1014] text-[#A1A8B6] border-white/[0.10]'
                      }`}
                    >
                      <Instagram className="w-3.5 h-3.5" />
                      Instagram
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">Outreach Purpose</label>
                  <select
                    value={composePurpose}
                    onChange={(e) => setComposePurpose(e.target.value as DraftPurpose)}
                    className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                  >
                    <option value="client_acquisition">Client Acquisition</option>
                    <option value="client_update">Client Communication / Update</option>
                    <option value="editor_recruitment">Editor Recruitment Invite</option>
                    <option value="follow_up">Follow-Up</option>
                    <option value="contextual_reply">Contextual Reply</option>
                  </select>
                </div>
              </div>

              {/* Linked CRM Record */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">Record Type</label>
                  <select
                    value={composeEntityType}
                    onChange={(e) => {
                      const nextType = e.target.value as OutreachLinkedEntityType;
                      setComposeEntityType(nextType);
                      setComposeEntityId('');
                    }}
                    className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                  >
                    <option value="lead">Leads CRM</option>
                    <option value="client">Active Clients</option>
                    <option value="editor_candidate">Editor Candidates</option>
                    <option value="editor_application">Editor Applications</option>
                    <option value="none">Custom / Unlinked Contact</option>
                  </select>
                </div>

                {composeEntityType !== 'none' && (
                  <div className="space-y-1">
                    <label className="text-xs text-[#A1A8B6]">Select Record</label>
                    <select
                      value={composeEntityId}
                      onChange={(e) => handleSelectComposeEntity(composeEntityType, e.target.value)}
                      className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                    >
                      <option value="">— Choose record —</option>
                      {composeEntityType === 'lead' &&
                        leads.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.brandName} {l.businessEmail ? `(${l.businessEmail})` : ''}
                          </option>
                        ))}
                      {composeEntityType === 'client' &&
                        clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.company || c.clientName} ({c.email})
                          </option>
                        ))}
                      {composeEntityType === 'editor_candidate' &&
                        editorCandidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.fullName} ({c.publicContact || 'no public email'})
                          </option>
                        ))}
                      {composeEntityType === 'editor_application' &&
                        editorApplications.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.fullName} ({a.email})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Recipient Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">Recipient Name</label>
                  <input
                    type="text"
                    value={composeRecipientName}
                    onChange={(e) => setComposeRecipientName(e.target.value)}
                    placeholder="Contact or brand name"
                    className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">
                    {composeChannel === 'email'
                      ? 'Recipient Email Address'
                      : 'Instagram Recipient IGSID (from inbound DM)'}
                  </label>
                  <input
                    type="text"
                    value={composeToAddress}
                    onChange={(e) => setComposeToAddress(e.target.value)}
                    placeholder={
                      composeChannel === 'email' ? 'contact@brand.com' : 'Numeric Meta IGSID'
                    }
                    className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] font-mono"
                  />
                </div>
              </div>

              {isRecipientSuppressed(composeChannel, composeToAddress) && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
                  <Ban className="w-4 h-4 shrink-0" />
                  <span>
                    Warning: <strong>{composeToAddress}</strong> is on the suppression list and
                    cannot be sent outbound messages.
                  </span>
                </div>
              )}

              {/* Gemini AI Draft Assistant Bar */}
              <div className="p-3.5 rounded-xl bg-[#0E1014] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#E5E8EE] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    Gemini AI Draft Assistant (Free Tier)
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateComposeAiDraft}
                    disabled={draftingAi}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.14] rounded-lg text-xs font-medium text-[#F4F5F7] disabled:opacity-50 cursor-pointer"
                  >
                    {draftingAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {draftingAi ? 'Drafting...' : 'Generate AI Draft'}
                  </button>
                </div>
                <input
                  type="text"
                  value={composeInstructions}
                  onChange={(e) => setComposeInstructions(e.target.value)}
                  placeholder="Optional instructions (e.g. mention their recent YouTube documentary, offer a 48h test cut)..."
                  className="w-full px-3 py-1.5 bg-[#13161B] border border-white/[0.08] rounded-lg text-xs text-[#F4F5F7] placeholder:text-[#5E6675]"
                />
              </div>

              {composeChannel === 'email' && (
                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">Subject</label>
                  <input
                    type="text"
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder="Concise, natural subject line"
                    className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Message Body</label>
                <textarea
                  rows={6}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Write your message or click Generate AI Draft above..."
                  className="w-full px-3 py-2.5 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[#A1A8B6]">Follow-Up Reminder Date</label>
                  <input
                    type="date"
                    value={composeFollowUpDate}
                    onChange={(e) => setComposeFollowUpDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                  />
                </div>
                <div className="flex items-end text-[11px] text-[#7B8494]">
                  Sender:{' '}
                  <span className="font-mono text-[#E5E8EE] ml-1.5">
                    {composeChannel === 'email'
                      ? gmailSummary?.connectedEmail || PRIMARY_AGENCY_EMAIL
                      : instagramSummary?.username
                      ? `@${instagramSummary.username}`
                      : 'Instagram (not connected)'}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/[0.08] flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="px-4 py-2 text-xs text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveComposeToQueue(false)}
                disabled={savingDraft}
                className="px-4 py-2 bg-[#1B1F27] hover:bg-[#232833] border border-white/[0.12] rounded-lg text-xs font-medium text-[#F4F5F7] disabled:opacity-50 cursor-pointer"
              >
                Save to Approval Queue
              </button>
              <button
                type="button"
                onClick={() => handleSaveComposeToQueue(true)}
                disabled={
                  savingDraft || Boolean(isRecipientSuppressed(composeChannel, composeToAddress))
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Review &amp; Send Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANDATORY EXPLICIT CEO SEND CONFIRMATION MODAL */}
      {confirmSendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80">
          <div className="bg-[#13161B] border border-white/[0.14] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <h2 className="font-display text-base font-bold text-[#F4F5F7]">
                  CEO Send Confirmation Required
                </h2>
                <p className="text-xs text-[#7B8494]">
                  Verify recipient, channel, and exact message content before external dispatch.
                </p>
              </div>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="bg-[#0E1014] border border-white/[0.08] rounded-xl p-4 space-y-2">
                <div className="flex justify-between gap-3">
                  <span className="text-[#7B8494]">Channel</span>
                  <span className="text-[#F4F5F7] font-semibold">
                    {confirmSendTarget.channel === 'email'
                      ? `Official Gmail API (${gmailSummary?.connectedEmail || PRIMARY_AGENCY_EMAIL})`
                      : `Meta Instagram API (${
                          instagramSummary?.username
                            ? `@${instagramSummary.username}`
                            : 'Instagram Business'
                        })`}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#7B8494]">Recipient</span>
                  <span className="text-[#F4F5F7] font-mono break-all text-right">
                    {selectedMessage?.id === confirmSendTarget.id
                      ? editTo || confirmSendTarget.toAddress
                      : confirmSendTarget.toAddress}
                  </span>
                </div>
                {confirmSendTarget.channel === 'email' && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#7B8494]">Subject</span>
                    <span className="text-[#F4F5F7] font-medium text-right">
                      {selectedMessage?.id === confirmSendTarget.id
                        ? editSubject || confirmSendTarget.subject
                        : confirmSendTarget.subject}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-[#7B8494]">Suppression Check</span>
                  <span className="text-emerald-400 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Verified Clear
                  </span>
                </div>
                {confirmSendTarget.channel === 'instagram' && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#7B8494]">24h Meta Window</span>
                    <span
                      className={
                        getInstagramWindowInfo(
                          confirmSendTarget.windowExpiresAt || threadInstagramWindow
                        ).valid
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }
                    >
                      {
                        getInstagramWindowInfo(
                          confirmSendTarget.windowExpiresAt || threadInstagramWindow
                        ).label
                      }
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] uppercase tracking-wider text-[#7B8494]">
                  Message Preview
                </span>
                <div className="p-3.5 bg-[#0E1014] border border-white/[0.08] rounded-xl text-xs text-[#E5E8EE] whitespace-pre-wrap max-h-52 overflow-y-auto leading-relaxed">
                  {selectedMessage?.id === confirmSendTarget.id
                    ? editBody || confirmSendTarget.body
                    : confirmSendTarget.body}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/[0.08] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSendTarget(null)}
                disabled={sendingConfirmed}
                className="px-4 py-2 text-xs text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteConfirmedSend}
                disabled={sendingConfirmed}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E5E8EE] text-[#090A0C] rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {sendingConfirmed ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {sendingConfirmed ? 'Sending...' : 'Confirm & Send Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
