import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  SlidersHorizontal,
  Square,
  Zap,
} from 'lucide-react';
import type { AutomationDashboardPayload, LiveAutomationControl } from '../../lib/automationApi';
import type { AutomationModuleKey, AutomationState } from '../../types/os';

interface AutomationControlBarProps {
  moduleKey: 'leads' | 'hiring';
  automationDashboard: AutomationDashboardPayload | null;
  busyModule: AutomationModuleKey | null;
  onStartModule: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onStopModule: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onOpenAutomationCenter: () => void;
}

function formatShortTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function AutomationControlBar({
  moduleKey,
  automationDashboard,
  busyModule,
  onStartModule,
  onStopModule,
  onOpenAutomationCenter,
}: AutomationControlBarProps) {
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ctrl: LiveAutomationControl | null = automationDashboard?.controls[moduleKey] || null;
  const isBusyHere = busyModule === moduleKey;
  const effectiveState: AutomationState = isBusyHere
    ? 'STARTING'
    : ctrl?.status || 'OFF';

  const isLeads = moduleKey === 'leads';
  const startLabel = isLeads ? 'AUTOMATE LEADS' : 'AUTOMATE HIRING';
  const stopLabel = isLeads ? 'STOP LEADS' : 'STOP HIRING';
  const headline = isLeads
    ? 'Autonomous Client Acquisition (40 Strategies)'
    : 'Autonomous Editor Recruitment (30 Strategies)';
  const subtitle = isLeads
    ? 'Runs server-side across 40 adaptive discovery methods, verifies websites & public emails, saves qualified CRM leads, and sends personalized Gmail outreach automatically when contact.motionexa@gmail.com is connected.'
    : 'Runs server-side across 30 adaptive portfolio discovery methods, evaluates editor showreels, tracks Careers applications, and prepares recruitment & test-edit invitations.';

  const gmailConnected = Boolean(automationDashboard?.integrations.gmailConnected);
  const autoSendEnabled = Boolean(ctrl?.autoSendGmail);
  const emailPaused = Boolean(automationDashboard?.emailOutreachPaused);

  async function handleStart() {
    setFeedback(null);
    const res = await onStartModule(moduleKey);
    setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  async function handleStop() {
    setFeedback(null);
    const res = await onStopModule(moduleKey);
    setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  const badgeStyle =
    effectiveState === 'RUNNING'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : effectiveState === 'STARTING'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-white/[0.06] text-[#A1A8B6] border-white/[0.12]';

  return (
    <div className="bg-[#13161B] border border-white/[0.10] rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <Zap className="w-4 h-4 text-[#F4F5F7] shrink-0" />
            <h3 className="font-display text-sm font-bold text-[#F4F5F7] tracking-tight">
              {headline}
            </h3>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold border ${badgeStyle}`}
            >
              {effectiveState === 'RUNNING' && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              )}
              {effectiveState === 'STARTING' && <Loader2 className="w-3 h-3 animate-spin" />}
              {effectiveState}
            </span>
            <span className="text-[11px] font-mono text-[#6F7787]">
              ₹0 Free-Tier Protected
            </span>
          </div>
          <p className="text-xs text-[#A1A8B6] leading-relaxed max-w-3xl">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {effectiveState === 'OFF' ? (
            <button
              type="button"
              disabled={busyModule !== null}
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F4F5F7] hover:bg-white text-[#090A0C] text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {startLabel}
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusyHere && effectiveState !== 'STARTING' ? true : false}
              onClick={() => void handleStop()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200 text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              {stopLabel}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAutomationCenter}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-[#0E1014] hover:bg-[#1B1F27] border border-white/[0.10] text-xs font-medium text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Strategies &amp; Dashboard
          </button>
        </div>
      </div>

      {/* Compact Live Telemetry Row */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2.5 border-t border-white/[0.06] text-[11px] font-mono text-[#A1A8B6]">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#6F7787]" />
          Last run: <strong className="text-[#F4F5F7]">{formatShortTime(ctrl?.lastRunAt || '')}</strong>
        </span>
        <span>
          Next run:{' '}
          <strong className="text-[#F4F5F7]">
            {effectiveState === 'RUNNING' ? formatShortTime(ctrl?.nextRunAt || '') : 'Paused (OFF)'}
          </strong>
        </span>
        {ctrl?.lastStrategyName && (
          <span>
            Last Strategy: <strong className="text-[#F4F5F7]">{ctrl.lastStrategyName}</strong>
          </span>
        )}
        {isLeads ? (
          <>
            <span>
              Qualified Added: <strong className="text-[#F4F5F7]">{ctrl?.qualifiedLeadsAdded ?? 0}</strong>
            </span>
            <span>
              Emails Sent: <strong className="text-[#F4F5F7]">{ctrl?.outreachSent ?? 0}</strong>
            </span>
            <span>
              Replies: <strong className="text-[#F4F5F7]">{ctrl?.repliesReceived ?? 0}</strong>
            </span>
          </>
        ) : (
          <>
            <span>
              Editors Found: <strong className="text-[#F4F5F7]">{ctrl?.editorsDiscovered ?? 0}</strong>
            </span>
            <span>
              Applications: <strong className="text-[#F4F5F7]">{ctrl?.applicationsReceived ?? 0}</strong>
            </span>
            <span>
              Invites Sent: <strong className="text-[#F4F5F7]">{ctrl?.outreachSent ?? 0}</strong>
            </span>
          </>
        )}
        <span>
          Instant Gmail:{' '}
          <strong
            className={
              gmailConnected && autoSendEnabled && !emailPaused
                ? 'text-emerald-300'
                : emailPaused
                ? 'text-amber-300'
                : 'text-[#A1A8B6]'
            }
          >
            {!gmailConnected
              ? 'SAVING DRAFTS (GMAIL OFFLINE)'
              : emailPaused
              ? 'PAUSED (SAVING DRAFTS)'
              : autoSendEnabled
              ? 'INSTANT SEND ACTIVE'
              : 'DRAFTS ONLY'}
          </strong>
        </span>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-lg text-xs border ${
            feedback.kind === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
              : 'bg-red-500/10 border-red-500/25 text-red-200'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
          )}
          <span className="leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {!feedback && ctrl?.lastError && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg text-xs bg-amber-500/10 border border-amber-500/25 text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span className="leading-relaxed">Last error: {ctrl.lastError}</span>
        </div>
      )}
    </div>
  );
}
