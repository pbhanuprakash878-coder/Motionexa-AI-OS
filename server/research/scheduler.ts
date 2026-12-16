import { isAutomationModuleRunning } from '../automationEngine.ts';

export interface ScheduledJobSnapshot {
  id: string;
  jobType: 'client_discovery' | 'editor_recruitment';
  title: string;
  scheduleCadence: 'manual' | 'daily' | 'weekly';
  status: 'active' | 'paused' | 'running' | 'completed' | 'failed';
  nextRunAt: string;
  lastRunAt: string;
}

const registeredScheduledJobs = new Map<string, ScheduledJobSnapshot>();

export function syncScheduledJobsRegistry(jobs: ScheduledJobSnapshot[]): void {
  registeredScheduledJobs.clear();
  for (const job of jobs) {
    if (job.id && /^[a-zA-Z0-9_-]{1,128}$/.test(job.id)) {
      registeredScheduledJobs.set(job.id, job);
    }
  }
}

export function getDueScheduledJobs(nowMs = Date.now()): ScheduledJobSnapshot[] {
  const due: ScheduledJobSnapshot[] = [];
  for (const job of registeredScheduledJobs.values()) {
    // STRICT CEO MANUAL AUTOMATION GATE: Never run independent scheduled jobs while automation is OFF
    if (job.jobType === 'client_discovery' && !isAutomationModuleRunning('leads')) continue;
    if (job.jobType === 'editor_recruitment' && !isAutomationModuleRunning('hiring')) continue;

    if (job.status !== 'active') continue;
    if (job.scheduleCadence !== 'daily' && job.scheduleCadence !== 'weekly') continue;
    if (!job.nextRunAt) {
      due.push(job);
      continue;
    }
    const nextTs = Date.parse(job.nextRunAt);
    if (!Number.isNaN(nextTs) && nextTs <= nowMs) {
      due.push(job);
    }
  }
  return due;
}

export function computeNextRunIso(cadence: 'manual' | 'daily' | 'weekly'): string {
  const now = Date.now();
  if (cadence === 'daily') {
    return new Date(now + 24 * 60 * 60 * 1000).toISOString();
  }
  if (cadence === 'weekly') {
    return new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return '';
}
