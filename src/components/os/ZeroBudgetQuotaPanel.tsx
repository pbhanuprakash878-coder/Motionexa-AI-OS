import React, { useState } from 'react';
import {
  AlertTriangle,
  Database,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  controlZeroBudgetResearchApi,
  type SearchProviderStatusItem,
  type ZeroBudgetResearchStatus,
} from '../../lib/researchApi';

interface ZeroBudgetQuotaPanelProps {
  status: ZeroBudgetResearchStatus | null;
  onStatusChange: (next: ZeroBudgetResearchStatus) => void;
  onRefresh: () => void;
}

function providerStatusColor(status: SearchProviderStatusItem['status']): string {
  if (status === 'CONNECTED') return 'text-emerald-400';
  if (status === 'AVAILABLE_FALLBACK') return 'text-[#E5E8EE]';
  if (status === 'QUOTA_EXHAUSTED') return 'text-amber-300';
  return 'text-[#7B8494]';
}

function providerStatusLabel(status: SearchProviderStatusItem['status']): string {
  if (status === 'CONNECTED') return 'CONNECTED · ₹0';
  if (status === 'AVAILABLE_FALLBACK') return 'OPTIONAL FALLBACK · ₹0';
  if (status === 'QUOTA_EXHAUSTED') return 'QUOTA EXHAUSTED · PAUSED';
  return 'NOT CONFIGURED';
}

export function ZeroBudgetQuotaPanel({
  status,
  onStatusChange,
  onRefresh,
}: ZeroBudgetQuotaPanelProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [controlError, setControlError] = useState<string | null>(null);

  if (!status) return null;

  const handleControl = async (action: 'pause' | 'resume' | 'clear_cache') => {
    setBusyAction(action);
    setControlError(null);
    try {
      const updated = await controlZeroBudgetResearchApi(action);
      onStatusChange(updated);
    } catch (err) {
      setControlError(err instanceof Error ? err.message : 'Unable to update zero-budget controls.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="bg-[#13161B] border border-white/[0.10] rounded-xl p-5 space-y-4">
      {/* Top Zero-Budget Guarantee & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F4F5F7]">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Zero-Budget Research Engine ({status.targetSpend} Target Spend)
            </span>
            <span className="font-mono text-[11px] text-[#E5E8EE] tabular-nums">
              Daily Conservation Cap: {status.dailyConservationLimit.usedToday}/
              {status.dailyConservationLimit.maxPerDay} runs
            </span>
            <span className="font-mono text-[11px] text-emerald-300 tabular-nums inline-flex items-center gap-1">
              <Database className="w-3 h-3" />
              Cache: {status.cacheStats.entriesCount} stored · {status.cacheStats.hitsSaved} free hits saved
            </span>
          </div>
          <p className="text-[11px] text-[#A1A8B6]">
            Strictly free-tier providers only · No credit card required · Never switches to paid APIs or triggers billing · Queries cached for {status.cacheStats.ttlHours}h.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {status.researchPaused ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleControl('resume')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {busyAction === 'resume' ? 'Resuming...' : 'Resume / Reset Cooldown'}
            </button>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleControl('pause')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.13] text-xs text-[#F4F5F7] rounded-lg cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              {busyAction === 'pause' ? 'Pausing...' : 'Pause Research'}
            </button>
          )}

          {status.cacheStats.entriesCount > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleControl('clear_cache')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg cursor-pointer"
              title="Clear cached public web search results"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Cache
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg cursor-pointer"
            title="Refresh live provider and quota status"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Automatic Quota Pause / Gemini Free-Tier Exhaustion Alerts */}
      {status.researchPaused && (
        <div className="p-3.5 bg-[#1B1F27] border border-amber-400/40 rounded-lg flex items-start gap-2.5 text-xs text-[#F4F5F7]">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-amber-200">Research Currently Paused (₹0 Spend Protected)</p>
            <p className="text-[#F4F5F7]/90 leading-relaxed">
              {status.pauseReason || 'Research is paused to prevent exceeding free quotas.'}
            </p>
          </div>
        </div>
      )}

      {status.geminiAnalysis.exhausted && (
        <div className="p-3.5 bg-[#090A0C] border border-amber-400/40 rounded-lg flex items-start gap-2.5 text-xs text-[#F4F5F7]">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-amber-200">
              Gemini Free Tier AI Analysis Quota Exhausted (HTTP 429)
            </p>
            <p className="text-[#A1A8B6] leading-relaxed">
              {status.geminiAnalysis.lastError ||
                'Gemini Free Tier hit its daily request limit. AI scoring is paused until the free quota resets — no billing or paid upgrade will ever be triggered.'}
            </p>
          </div>
        </div>
      )}

      {controlError && (
        <p className="text-xs text-amber-300">{controlError}</p>
      )}

      {/* Strictly ₹0 Provider Status Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {status.providers.map((prov) => (
          <div
            key={prov.id}
            className="bg-[#090A0C] border border-white/[0.08] rounded-lg p-3.5 space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-[#F4F5F7] leading-snug">{prov.name}</span>
              <span className={`text-[10px] font-mono font-semibold whitespace-nowrap ${providerStatusColor(prov.status)}`}>
                {providerStatusLabel(prov.status)}
              </span>
            </div>
            <p className="text-[11px] text-[#A1A8B6] leading-relaxed">{prov.tierInfo}</p>
            <p className="text-[10px] text-[#7B8494] leading-relaxed">{prov.termsNotice}</p>
            <div className="pt-1 flex items-center justify-between text-[10px] font-mono text-[#7B8494] tabular-nums">
              <span>{prov.costLabel}</span>
              <span>Today: {prov.requestsToday} req</span>
            </div>
            {prov.lastError && (
              <p className="text-[10px] text-amber-300 pt-1 border-t border-white/[0.06] leading-snug">
                Last status: {prov.lastError}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
