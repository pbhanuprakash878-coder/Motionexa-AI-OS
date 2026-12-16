import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Instagram,
  Link2,
  Mail,
  RefreshCw,
  Save,
  Shield,
  Unplug,
} from 'lucide-react';
import {
  fetchAllUsers,
  saveCompanySettings,
  updateUserRoleAndStatus,
} from '../../lib/firestoreService';
import {
  PRIMARY_AGENCY_EMAIL,
  requestGmailOAuthToken,
  startMetaInstagramOAuthPopup,
} from '../../lib/gmailOAuthClient';
import {
  connectGmailAccountApi,
  disconnectGmailApi,
  disconnectInstagramApi,
  fetchFullIntegrationsStatus,
  testGmailConnectionApi,
  testInstagramConnectionApi,
} from '../../lib/outreachApi';
import type {
  CompanySettingsRecord,
  CurrencyCode,
  DetailedConnectionStatus,
  ExternalIntegrationStatusItem,
  GmailConnectionSummary,
  InstagramConnectionSummary,
  UserProfile,
  UserRole,
  UserStatus,
  WatermarkPosition,
} from '../../types/os';

export { AiAgentCommandCenter as AiAgentsView } from './AiAgentCommandCenter';

function formatConnectionStatusLabel(
  status: DetailedConnectionStatus | 'BINARY_ONLY_UNCONFIGURED'
): string {
  switch (status) {
    case 'CONNECTED':
      return 'Connected';
    case 'AUTHORIZATION_REQUIRED':
      return 'Authorization Required';
    case 'ERROR':
      return 'Error';
    case 'DISCONNECTED':
      return 'Disconnected';
    case 'BINARY_ONLY_UNCONFIGURED':
      return 'Storage Pending';
    default:
      return 'Not Connected';
  }
}

function connectionStatusColor(
  status: DetailedConnectionStatus | 'BINARY_ONLY_UNCONFIGURED'
): string {
  switch (status) {
    case 'CONNECTED':
      return 'text-emerald-400';
    case 'AUTHORIZATION_REQUIRED':
      return 'text-amber-300';
    case 'ERROR':
      return 'text-red-400';
    case 'DISCONNECTED':
      return 'text-[#A1A8B6]';
    default:
      return 'text-[#7B8494]';
  }
}

export function TeamRolesView({ profile }: { profile: UserProfile }) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAllUsers();
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleUpdate = async (target: UserProfile, role: UserRole, status: UserStatus) => {
    setError(null);
    try {
      await updateUserRoleAndStatus(target.uid, role, status, profile);
      setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, role, status } : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role.');
    }
  };

  const handleCopyUid = (uid: string) => {
    navigator.clipboard?.writeText(uid);
    setCopiedUid(uid);
    setTimeout(() => setCopiedUid(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Team &amp; Role Permissions
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Assign CEO, Operations Manager, Editor, or Client access. All users sign in via Google and default to Client until promoted here.
          </p>
        </div>
        <button
          type="button"
          onClick={loadUsers}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.10] text-xs font-medium text-[#F4F5F7] rounded-lg whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Directory
        </button>
      </div>

      {error && (
        <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
          {error}
        </div>
      )}

      <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-[#A1A8B6]">Loading user directory...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs text-[#7B8494]">
                  <th className="py-3.5 px-4 font-medium">User</th>
                  <th className="py-3.5 px-4 font-medium">Account UID</th>
                  <th className="py-3.5 px-4 font-medium">Assigned Role</th>
                  <th className="py-3.5 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07] text-sm">
                {users.map((u) => {
                  const isSelf = u.uid === profile.uid;
                  return (
                    <tr key={u.uid} className="hover:bg-[#1B1F27]/60">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#F4F5F7]">{u.displayName}</span>
                          {isSelf && <span className="text-xs text-[#E5E8EE]">(You)</span>}
                        </div>
                        <p className="text-xs text-[#7B8494] mt-0.5">{u.email}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleCopyUid(u.uid)}
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
                          title="Copy UID for client or editor linking"
                        >
                          <span>{u.uid.slice(0, 14)}...</span>
                          {copiedUid === u.uid ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          disabled={isSelf}
                          value={u.role}
                          onChange={(e) => handleUpdate(u, e.target.value as UserRole, u.status)}
                          className="px-2.5 py-1.5 bg-[#090A0C] border border-white/[0.10] disabled:opacity-50 rounded-md text-xs text-[#F4F5F7] outline-none focus:border-white/40"
                        >
                          <option value="ceo">CEO / Admin</option>
                          <option value="operations">Operations Manager</option>
                          <option value="editor">Editor</option>
                          <option value="client">Client</option>
                        </select>
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          disabled={isSelf}
                          value={u.status}
                          onChange={(e) => handleUpdate(u, u.role, e.target.value as UserStatus)}
                          className="px-2.5 py-1.5 bg-[#090A0C] border border-white/[0.10] disabled:opacity-50 rounded-md text-xs text-[#F4F5F7] outline-none focus:border-white/40"
                        >
                          <option value="active">Active</option>
                          <option value="suspended">Suspended</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="p-4 bg-[#13161B] border border-white/[0.08] rounded-xl flex items-start gap-3 text-xs text-[#A1A8B6]">
        <Shield className="w-4 h-4 text-[#E5E8EE] shrink-0 mt-0.5" />
        <p>
          Security note: Users can never elevate their own roles. Firestore security rules reject any attempt by a Client, Editor, or Operations Manager to alter permissions or access restricted CEO collections.
        </p>
      </div>
    </div>
  );
}

export function SettingsView({
  profile,
  settings,
}: {
  profile: UserProfile;
  settings: CompanySettingsRecord | null;
}) {
  const [companyName, setCompanyName] = useState(settings?.companyName || 'Motionexa Agency');
  const [companyEmail, setCompanyEmail] = useState(settings?.companyEmail || PRIMARY_AGENCY_EMAIL);
  const [watermarkText, setWatermarkText] = useState(settings?.watermarkText || 'MOTIONEXA PREVIEW');
  const [watermarkPosition, setWatermarkPosition] = useState<WatermarkPosition>(
    settings?.watermarkPosition || 'bottom-right'
  );
  const [watermarkOpacity, setWatermarkOpacity] = useState(settings?.watermarkOpacity ?? 45);
  const [watermarkSize, setWatermarkSize] = useState(settings?.watermarkSize ?? 24);
  const [defaultRevisionLimit, setDefaultRevisionLimit] = useState(settings?.defaultRevisionLimit ?? 2);
  const [defaultTurnaroundDays, setDefaultTurnaroundDays] = useState(settings?.defaultTurnaroundDays ?? 5);
  const [monthlyOperatingExpenses, setMonthlyOperatingExpenses] = useState(
    settings?.monthlyOperatingExpenses ?? 0
  );
  const [currency, setCurrency] = useState<CurrencyCode>(settings?.currency || 'USD');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<ExternalIntegrationStatusItem[]>([]);
  const [gmailSummary, setGmailSummary] = useState<GmailConnectionSummary | null>(null);
  const [instagramSummary, setInstagramSummary] = useState<InstagramConnectionSummary | null>(null);
  const [loadingInt, setLoadingInt] = useState(true);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailFeedback, setGmailFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [igBusy, setIgBusy] = useState(false);
  const [igFeedback, setIgFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadIntegrationStatus = async () => {
    setLoadingInt(true);
    try {
      const payload = await fetchFullIntegrationsStatus();
      setIntegrations(payload.integrations);
      if (payload.gmail) setGmailSummary(payload.gmail);
      if (payload.instagram) setInstagramSummary(payload.instagram);
    } catch {
      setIntegrations([]);
    } finally {
      setLoadingInt(false);
    }
  };

  useEffect(() => {
    loadIntegrationStatus();
  }, []);

  const handleCopyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleConnectGmail = async () => {
    setGmailBusy(true);
    setGmailFeedback(null);
    try {
      const expected = gmailSummary?.expectedEmail || PRIMARY_AGENCY_EMAIL;
      const { accessToken, signedInEmail } = await requestGmailOAuthToken(expected);
      if (signedInEmail && signedInEmail !== expected.toLowerCase()) {
        setGmailFeedback({
          ok: false,
          text: `Selected "${signedInEmail}", which does not match ${expected}. Please sign in specifically with ${expected}.`,
        });
        await loadIntegrationStatus();
        return;
      }
      const res = await connectGmailAccountApi(accessToken);
      if (res.gmail) setGmailSummary(res.gmail);
      setGmailFeedback({ ok: res.ok, text: res.message });
      await loadIntegrationStatus();
    } catch (err) {
      setGmailFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Google Gmail authorization failed.',
      });
    } finally {
      setGmailBusy(false);
    }
  };

  const handleTestGmail = async () => {
    setGmailBusy(true);
    setGmailFeedback(null);
    try {
      const res = await testGmailConnectionApi();
      if (res.gmail) setGmailSummary(res.gmail);
      setGmailFeedback({ ok: res.ok, text: `${formatConnectionStatusLabel(res.status as DetailedConnectionStatus)}: ${res.message}` });
      await loadIntegrationStatus();
    } catch (err) {
      setGmailFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Live Gmail API test failed.',
      });
    } finally {
      setGmailBusy(false);
    }
  };

  const handleDisconnectGmail = async () => {
    setGmailBusy(true);
    setGmailFeedback(null);
    try {
      const res = await disconnectGmailApi();
      if (res.gmail) setGmailSummary(res.gmail);
      setGmailFeedback({ ok: true, text: res.message });
      await loadIntegrationStatus();
    } finally {
      setGmailBusy(false);
    }
  };

  const handleConnectInstagram = async () => {
    setIgBusy(true);
    setIgFeedback(null);
    try {
      const outcome = await startMetaInstagramOAuthPopup(loadIntegrationStatus);
      await loadIntegrationStatus();
      if (outcome.ok) {
        setIgFeedback({
          ok: true,
          text: `Connected Instagram Professional account${outcome.username ? ` (@${outcome.username})` : ''}. Run Test Connection to confirm live Graph API status.`,
        });
      } else {
        setIgFeedback({ ok: false, text: outcome.error || 'Meta authorization did not complete.' });
      }
    } catch (err) {
      setIgFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Instagram authorization error.',
      });
    } finally {
      setIgBusy(false);
    }
  };

  const handleTestInstagram = async () => {
    setIgBusy(true);
    setIgFeedback(null);
    try {
      const res = await testInstagramConnectionApi();
      if (res.instagram) setInstagramSummary(res.instagram);
      setIgFeedback({
        ok: res.ok,
        text: `${formatConnectionStatusLabel(res.status as DetailedConnectionStatus)}: ${res.message}`,
      });
      await loadIntegrationStatus();
    } catch (err) {
      setIgFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Live Instagram API test failed.',
      });
    } finally {
      setIgBusy(false);
    }
  };

  const handleDisconnectInstagram = async () => {
    setIgBusy(true);
    setIgFeedback(null);
    try {
      const res = await disconnectInstagramApi();
      if (res.instagram) setInstagramSummary(res.instagram);
      setIgFeedback({ ok: true, text: res.message });
      await loadIntegrationStatus();
    } finally {
      setIgBusy(false);
    }
  };

  useEffect(() => {
    if (!settings) return;
    setCompanyName(settings.companyName);
    setCompanyEmail(settings.companyEmail);
    setWatermarkText(settings.watermarkText);
    setWatermarkPosition(settings.watermarkPosition);
    setWatermarkOpacity(settings.watermarkOpacity);
    setWatermarkSize(settings.watermarkSize);
    setDefaultRevisionLimit(settings.defaultRevisionLimit);
    setDefaultTurnaroundDays(settings.defaultTurnaroundDays);
    setMonthlyOperatingExpenses(settings.monthlyOperatingExpenses);
    setCurrency(settings.currency);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      await saveCompanySettings(
        {
          companyName,
          companyEmail,
          watermarkText,
          watermarkPosition,
          watermarkOpacity,
          watermarkSize,
          defaultRevisionLimit,
          defaultTurnaroundDays,
          monthlyOperatingExpenses,
          currency,
          emailProviderStatus: settings?.emailProviderStatus || 'disconnected',
          instagramApiStatus: settings?.instagramApiStatus || 'disconnected',
          razorpayStatus: settings?.razorpayStatus || 'disconnected',
        },
        profile
      );
      setSavedMsg('Company settings saved to Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const posClasses: Record<WatermarkPosition, string> = {
    'top-left': 'top-4 left-4',
    'top-right': 'top-4 right-4',
    'bottom-left': 'bottom-4 left-4',
    'bottom-right': 'bottom-4 right-4',
    center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
  };

  return (
    <form onSubmit={handleSave} className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            System Settings
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Configure agency defaults, preview watermark appearance, operating expenses, and review integration statuses.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg whitespace-nowrap cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>

      {savedMsg && (
        <div className="p-3.5 bg-[#13161B] border border-emerald-500/40 rounded-lg text-sm text-emerald-300">
          {savedMsg}
        </div>
      )}
      {error && (
        <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
          {error}
        </div>
      )}

      {/* Company & Financial Defaults */}
      <section className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-4 pb-4 border-b border-white/[0.08]">
          <img
            src="/assets/aistudio/logo_9b03dbc3.png"
            alt="Motionexa Brand Logo"
            className="w-14 h-14 rounded-xl object-cover border border-white/[0.13] shrink-0"
          />
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
              Company Identity &amp; Agency Defaults
            </h2>
            <p className="text-xs text-[#A1A8B6] mt-0.5">
              Official Motionexa logo active across website, client portal, and preview branding.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Company Name</label>
            <input
              type="text"
              required
              maxLength={120}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Official Agency Email</label>
            <input
              type="email"
              required
              maxLength={200}
              value={companyEmail}
              onChange={(e) => setCompanyEmail(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              <option value="USD">USD ($)</option>
              <option value="INR">INR (₹)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Monthly Expenses</label>
            <input
              type="number"
              min={0}
              max={10000000}
              value={monthlyOperatingExpenses}
              onChange={(e) => setMonthlyOperatingExpenses(Number(e.target.value))}
              className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Default Revisions</label>
            <input
              type="number"
              min={1}
              max={20}
              value={defaultRevisionLimit}
              onChange={(e) => setDefaultRevisionLimit(Number(e.target.value))}
              className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Turnaround (Days)</label>
            <input
              type="number"
              min={1}
              max={60}
              value={defaultTurnaroundDays}
              onChange={(e) => setDefaultTurnaroundDays(Number(e.target.value))}
              className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
            />
          </div>
        </div>
      </section>

      {/* Watermark Configuration */}
      <section className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
            Video Preview Watermark Rules
          </h2>
          <p className="text-xs text-[#A1A8B6] mt-0.5">
            Stored now in Firestore and applied automatically by the FFmpeg preview worker in Stage 3.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="space-y-4">
            <div>
              <label className="block text-xs text-[#A1A8B6] mb-1.5">Watermark Text</label>
              <input
                type="text"
                required
                maxLength={80}
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A1A8B6] mb-1.5">Position</label>
              <select
                value={watermarkPosition}
                onChange={(e) => setWatermarkPosition(e.target.value as WatermarkPosition)}
                className="w-full px-3.5 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
              >
                <option value="top-left">Top Left</option>
                <option value="top-right">Top Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="bottom-right">Bottom Right</option>
                <option value="center">Center</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#A1A8B6] mb-1.5">
                  Opacity ({watermarkOpacity}%)
                </label>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={watermarkOpacity}
                  onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                  className="w-full accent-[#F4F5F7]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A1A8B6] mb-1.5">
                  Text Size ({watermarkSize}px)
                </label>
                <input
                  type="range"
                  min={12}
                  max={48}
                  value={watermarkSize}
                  onChange={(e) => setWatermarkSize(Number(e.target.value))}
                  className="w-full accent-[#F4F5F7]"
                />
              </div>
            </div>
          </div>

          <div className="relative aspect-video bg-[#090A0C] border border-white/[0.10] rounded-lg overflow-hidden flex items-center justify-center">
            <span className="text-xs text-[#5E6675] font-mono">16:9 Client Preview Frame</span>
            <span
              style={{ opacity: watermarkOpacity / 100, fontSize: `${Math.min(32, watermarkSize)}px` }}
              className={`absolute font-display font-bold tracking-wider text-[#E5E8EE] pointer-events-none select-none whitespace-nowrap ${posClasses[watermarkPosition]}`}
            >
              {watermarkText}
            </span>
          </div>
        </div>
      </section>

      {/* External Service Connections (CEO-Only Live Verification — ₹0 Free Tier First) */}
      <section className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
              External Service Connections (Live Server Status)
            </h2>
            <p className="text-xs text-[#A1A8B6] mt-0.5">
              ₹0 free-tier integrations first. OAuth tokens are encrypted server-side (AES-256-GCM) and never stored in browser storage. Status remains Not Connected until a real API test succeeds.
            </p>
          </div>
          <button
            type="button"
            onClick={loadIntegrationStatus}
            disabled={loadingInt}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingInt ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
        </div>

        {/* Dedicated Official Gmail API Card (contact.motionexa@gmail.com) */}
        <div className="bg-[#090A0C] border border-white/[0.10] rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#13161B] border border-white/[0.10] flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4 text-[#F4F5F7]" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F4F5F7]">
                    Official Google Gmail API
                  </h3>
                  <span className="font-mono text-[11px] text-[#7B8494]">
                    {gmailSummary?.expectedEmail || PRIMARY_AGENCY_EMAIL} · ₹0 Free
                  </span>
                </div>
                <p className="text-xs text-[#A1A8B6] mt-1">
                  Primary agency mailbox for client acquisition, client communication, editor recruitment, follow-ups, and live reply tracking. Strictly blocks accidental connection to personal Gmail.
                </p>
              </div>
            </div>
            <span
              className={`font-mono text-xs uppercase tracking-wider shrink-0 ${connectionStatusColor(
                gmailSummary?.status || 'NOT_CONNECTED'
              )}`}
            >
              {formatConnectionStatusLabel(gmailSummary?.status || 'NOT_CONNECTED')}
            </span>
          </div>

          {gmailSummary?.status === 'CONNECTED' && gmailSummary.connectedEmail && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-[#13161B] border border-emerald-500/25 rounded-lg text-xs">
              <div>
                <span className="text-[#7B8494] block">Verified Mailbox</span>
                <span className="font-mono text-emerald-400">{gmailSummary.connectedEmail}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Mailbox Volume</span>
                <span className="font-mono text-[#F4F5F7] tabular-nums">
                  {gmailSummary.messagesTotal ?? 0} messages · {gmailSummary.threadsTotal ?? 0} threads
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Last Verified</span>
                <span className="font-mono text-[#A1A8B6]">
                  {gmailSummary.verifiedAt ? new Date(gmailSummary.verifiedAt).toLocaleTimeString() : 'Just now'}
                </span>
              </div>
            </div>
          )}

          {gmailFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                gmailFeedback.ok
                  ? 'bg-[#13161B] border-emerald-500/35 text-emerald-300'
                  : 'bg-[#13161B] border-amber-500/35 text-amber-200'
              }`}
            >
              {gmailFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              )}
              <span>{gmailFeedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Official-style Sign in with Google button for contact.motionexa@gmail.com */}
            <button
              type="button"
              disabled={gmailBusy}
              onClick={handleConnectGmail}
              className="inline-flex items-center gap-2.5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer transition-colors"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>
                {gmailBusy
                  ? 'Verifying Gmail...'
                  : gmailSummary?.status === 'CONNECTED'
                  ? 'Reconnect contact.motionexa@gmail.com'
                  : 'Sign in with Google (contact.motionexa@gmail.com)'}
              </span>
            </button>

            <button
              type="button"
              disabled={gmailBusy}
              onClick={handleTestGmail}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] disabled:opacity-50 border border-white/[0.12] text-xs font-medium text-[#F4F5F7] rounded-lg cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Test Gmail Connection
            </button>

            {gmailSummary?.status === 'CONNECTED' && (
              <button
                type="button"
                disabled={gmailBusy}
                onClick={handleDisconnectGmail}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-transparent hover:bg-[#1B1F27] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-red-300 rounded-lg cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
          </div>

          {gmailSummary?.status !== 'CONNECTED' && (
            <div className="p-3.5 bg-[#13161B] border border-white/[0.08] rounded-lg space-y-1.5 text-xs">
              <p className="font-medium text-[#E5E8EE]">
                One-time Google Cloud setup (fixes Error 403: access_denied — ₹0 free)
              </p>
              <p className="text-[#A1A8B6] leading-relaxed">
                Because your Google Cloud project (<span className="font-mono text-[#E5E8EE]">linear-airship-m6t0w</span>) is in OAuth Testing mode, Google only allows developer-approved testers to grant Gmail permissions. Add{' '}
                <span className="font-mono text-[#F4F5F7]">{PRIMARY_AGENCY_EMAIL}</span> under{' '}
                <span className="text-[#E5E8EE]">Google Auth Platform → Audience → Test users</span>, click Save, then sign in above.
              </p>
              <a
                href="https://console.cloud.google.com/auth/audience?project=linear-airship-m6t0w"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F4F5F7] underline underline-offset-4 hover:text-white pt-0.5"
              >
                Open Google Cloud OAuth Audience (linear-airship-m6t0w)
              </a>
            </div>
          )}
        </div>

        {/* Dedicated Official Meta Instagram Messaging API Card */}
        <div className="bg-[#090A0C] border border-white/[0.10] rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#13161B] border border-white/[0.10] flex items-center justify-center shrink-0">
                <Instagram className="w-4 h-4 text-[#F4F5F7]" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F4F5F7]">
                    Official Meta Instagram Messaging API
                  </h3>
                  <span className="font-mono text-[11px] text-[#7B8494]">
                    {instagramSummary?.expectedHandle || '@motionexa.media'} · Graph API v21.0 + Signed Webhooks · ₹0 Free
                  </span>
                </div>
                <p className="text-xs text-[#A1A8B6] mt-1">
                  Connect your Instagram Professional account ({instagramSummary?.expectedHandle || '@motionexa.media'}) via Meta OAuth 2.0. Receives incoming DMs via HMAC-SHA256 verified webhooks and enforces Meta&apos;s 24-hour customer reply window. Strictly blocks connecting any other account; no unofficial bots or scraping.
                </p>
              </div>
            </div>
            <span
              className={`font-mono text-xs uppercase tracking-wider shrink-0 ${connectionStatusColor(
                instagramSummary?.status || 'NOT_CONNECTED'
              )}`}
            >
              {formatConnectionStatusLabel(instagramSummary?.status || 'NOT_CONNECTED')}
            </span>
          </div>

          {instagramSummary?.status === 'CONNECTED' && instagramSummary.igBusinessId && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-[#13161B] border border-emerald-500/25 rounded-lg text-xs">
              <div>
                <span className="text-[#7B8494] block">Verified Instagram Account</span>
                <span className="font-mono text-emerald-400">
                  {instagramSummary.username ? `@${instagramSummary.username}` : instagramSummary.igBusinessId}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">IG Business ID</span>
                <span className="font-mono text-[#F4F5F7]">{instagramSummary.igBusinessId}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Webhook Security</span>
                <span className="font-mono text-[#A1A8B6]">
                  {instagramSummary.webhookSignatureConfigured ? 'HMAC-SHA256 Active' : 'Add META_APP_SECRET'}
                </span>
              </div>
            </div>
          )}

          {igFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                igFeedback.ok
                  ? 'bg-[#13161B] border-emerald-500/35 text-emerald-300'
                  : 'bg-[#13161B] border-amber-500/35 text-amber-200'
              }`}
            >
              {igFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              )}
              <span>{igFeedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={igBusy}
              onClick={handleConnectInstagram}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer transition-colors"
            >
              <Instagram className="w-3.5 h-3.5" />
              <span>
                {igBusy
                  ? 'Authorizing Meta...'
                  : instagramSummary?.status === 'CONNECTED'
                  ? `Reconnect ${instagramSummary.expectedHandle || '@motionexa.media'}`
                  : `Connect ${instagramSummary?.expectedHandle || '@motionexa.media'} (Meta OAuth)`}
              </span>
            </button>

            <button
              type="button"
              disabled={igBusy}
              onClick={handleTestInstagram}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] disabled:opacity-50 border border-white/[0.12] text-xs font-medium text-[#F4F5F7] rounded-lg cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Test Instagram API
            </button>

            {instagramSummary?.status === 'CONNECTED' && (
              <button
                type="button"
                disabled={igBusy}
                onClick={handleDisconnectInstagram}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-transparent hover:bg-[#1B1F27] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-red-300 rounded-lg cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
          </div>

          {/* Exact Meta OAuth Redirect & Webhook URLs for Meta App Dashboard */}
          <div className="pt-3 border-t border-white/[0.08] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[#E5E8EE] font-medium">
                Meta Developer Dashboard Setup for {instagramSummary?.expectedHandle || '@motionexa.media'} (₹0 Free App)
              </p>
              <a
                href="https://developers.facebook.com/apps/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-[#F4F5F7] underline underline-offset-4 hover:text-white"
              >
                Open Meta Developers Console
              </a>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#13161B] border border-white/[0.08] rounded-lg">
                <div className="min-w-0">
                  <span className="text-[11px] text-[#7B8494] block">Valid OAuth Redirect URI</span>
                  <code className="font-mono text-[11px] text-[#E5E8EE] truncate block">
                    {`${window.location.origin}/auth/meta/callback`}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyText('meta_cb', `${window.location.origin}/auth/meta/callback`)}
                  className="px-2 py-1 bg-[#090A0C] border border-white/[0.10] rounded text-[11px] text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer shrink-0 inline-flex items-center gap-1"
                >
                  {copiedKey === 'meta_cb' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#13161B] border border-white/[0.08] rounded-lg">
                <div className="min-w-0">
                  <span className="text-[11px] text-[#7B8494] block">Instagram Webhook Callback URL</span>
                  <code className="font-mono text-[11px] text-[#E5E8EE] truncate block">
                    {`${window.location.origin}/api/webhooks/instagram`}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyText('meta_wh', `${window.location.origin}/api/webhooks/instagram`)}
                  className="px-2 py-1 bg-[#090A0C] border border-white/[0.10] rounded text-[11px] text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer shrink-0 inline-flex items-center gap-1"
                >
                  {copiedKey === 'meta_wh' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>
            </div>
            <p className="text-[11px] text-[#7B8494] leading-relaxed">
              Required Secrets in AI Studio (<span className="font-mono text-[#A1A8B6]">Settings → Secrets</span>):{' '}
              <span className="font-mono text-[#A1A8B6]">META_APP_ID</span>,{' '}
              <span className="font-mono text-[#A1A8B6]">META_APP_SECRET</span>, and{' '}
              <span className="font-mono text-[#A1A8B6]">META_WEBHOOK_VERIFY_TOKEN</span> (ensure{' '}
              <span className="font-mono text-[#E5E8EE]">@motionexa.media</span> is a Professional Business/Creator account linked to a Facebook Page).{' '}
              {instagramSummary?.appReviewNote}
            </p>
          </div>
        </div>

        {/* All Other Server Integrations */}
        <div className="divide-y divide-white/[0.07] text-sm">
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[#F4F5F7] font-medium">Firebase Auth &amp; Firestore Database</span>
              <p className="text-xs text-[#7B8494] mt-0.5">
                Live Enterprise Firestore with role-based security rules and verified ID token checks.
              </p>
            </div>
            <span className="text-xs font-mono text-emerald-400 shrink-0">Connected</span>
          </div>

          {loadingInt ? (
            <div className="py-4 text-xs text-[#7B8494]">Checking server integration status...</div>
          ) : (
            integrations
              .filter((svc) => svc.id !== 'email' && svc.id !== 'instagram')
              .map((svc) => (
                <div key={svc.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <span className="text-[#F4F5F7] font-medium">{svc.name}</span>
                    <span className="text-xs text-[#5E6675]"> · {svc.provider}</span>
                    <p className="text-xs text-[#7B8494] mt-0.5">{svc.details}</p>
                  </div>
                  <span className={`text-xs font-mono shrink-0 ${connectionStatusColor(svc.status)}`}>
                    {formatConnectionStatusLabel(svc.status)}
                  </span>
                </div>
              ))
          )}
        </div>
      </section>
    </form>
  );
}
