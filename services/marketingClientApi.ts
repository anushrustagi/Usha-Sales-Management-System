import type { AppData, MarketingLogEntry, SeasonalCampaign } from '../types.ts';

export interface WhatsAppServerStatus {
  configured: boolean;
  apiVersion: string;
  lastCronRunAt: string | null;
  lastAutoRunDate: string | null;
  cronSchedule: string;
}

export async function fetchWhatsAppStatus(): Promise<WhatsAppServerStatus | null> {
  try {
    const res = await fetch('/api/whatsapp/status');
    if (!res.ok) return null;
    return (await res.json()) as WhatsAppServerStatus;
  } catch {
    return null;
  }
}

export async function syncMarketingStateToServer(data: AppData): Promise<{
  ok: boolean;
  serverLogs?: MarketingLogEntry[];
}> {
  try {
    const res = await fetch('/api/marketing/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: JSON.stringify({
        companyName: data.companyProfile.name,
        customers: data.customers,
        invoices: data.invoices,
        products: data.products,
        followUpMilestones: data.followUpMilestones,
        seasonalCampaigns: data.seasonalCampaigns,
        marketingLogs: data.marketingLogs,
        marketingSettings: data.marketingSettings
      })
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; serverLogs?: MarketingLogEntry[] };
  } catch {
    return { ok: false };
  }
}

export async function fetchServerMarketingLogs(): Promise<{
  marketingLogs: MarketingLogEntry[];
  seasonalCampaigns: SeasonalCampaign[];
  lastCronRunAt: string | null;
} | null> {
  try {
    const res = await fetch('/api/marketing/logs');
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function sendWhatsAppCloudMessage(payload: {
  to: string;
  message: string;
  bannerImage?: string;
}): Promise<{ ok: boolean; configured?: boolean; messageId?: string; error?: string }> {
  try {
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error calling WhatsApp Cloud API proxy.' };
  }
}

export async function triggerServerDailyScheduler(): Promise<{
  ok: boolean;
  configured: boolean;
  dispatchedCount: number;
  failedCount: number;
  dueMilestonesFound: number;
  dueCampaignTargetsFound: number;
  newLogs: MarketingLogEntry[];
  completedCampaignIds: string[];
} | null> {
  try {
    const res = await fetch('/api/marketing/run-daily', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
      }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
