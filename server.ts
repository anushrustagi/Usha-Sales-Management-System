import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cron from 'node-cron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  Customer,
  FollowUpMilestone,
  Invoice,
  MarketingAutomationSettings,
  MarketingLogEntry,
  Product,
  SeasonalCampaign
} from './types.ts';
import {
  getDueScheduledCampaigns,
  getDueTodayMilestones,
  getSeasonalCampaignTargets,
  toLocalDateKey
} from './services/marketingEngine.ts';

interface MarketingSyncSnapshot {
  companyName: string;
  customers: Customer[];
  invoices: Invoice[];
  products: Product[];
  followUpMilestones: FollowUpMilestone[];
  seasonalCampaigns: SeasonalCampaign[];
  marketingLogs: MarketingLogEntry[];
  marketingSettings: MarketingAutomationSettings;
  lastSyncedAt?: string;
  lastCronRunAt?: string;
}

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.resolve(DATA_DIR, 'marketing-state.json');

if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid marketing state file path.');
}

const DEFAULT_SNAPSHOT: MarketingSyncSnapshot = {
  companyName: 'USHA SALES CORP',
  customers: [],
  invoices: [],
  products: [],
  followUpMilestones: [],
  seasonalCampaigns: [],
  marketingLogs: [],
  marketingSettings: {
    autoRunDaily: false,
    dailyRunHour: 9,
    defaultCountryCode: '91'
  }
};

function loadSnapshot(): MarketingSyncSnapshot {
  try {
    if (!fs.existsSync(STATE_FILE)) return { ...DEFAULT_SNAPSHOT };
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SNAPSHOT,
      ...parsed,
      customers: Array.isArray(parsed.customers) ? parsed.customers : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      followUpMilestones: Array.isArray(parsed.followUpMilestones) ? parsed.followUpMilestones : [],
      seasonalCampaigns: Array.isArray(parsed.seasonalCampaigns) ? parsed.seasonalCampaigns : [],
      marketingLogs: Array.isArray(parsed.marketingLogs) ? parsed.marketingLogs : []
    };
  } catch {
    return { ...DEFAULT_SNAPSHOT };
  }
}

function saveSnapshot(snapshot: MarketingSyncSnapshot): void {
  if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
}

function getWhatsAppConfig() {
  const accessToken = (process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || '').trim();
  const rawPhoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const rawVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();

  const phoneNumberId = /^\d{5,25}$/.test(rawPhoneId) ? rawPhoneId : '';
  const apiVersion = /^v\d+\.\d+$/.test(rawVersion) ? rawVersion : 'v21.0';

  return {
    configured: Boolean(accessToken && phoneNumberId),
    accessToken,
    phoneNumberId,
    apiVersion
  };
}

function sanitizeBannerForCloudApi(banner?: string): { type: 'none' | 'https' | 'data'; value?: string; mimeType?: string; base64?: string } {
  if (!banner || typeof banner !== 'string') return { type: 'none' };
  const trimmed = banner.trim();
  if (trimmed.startsWith('https://')) {
    return { type: 'https', value: trimmed };
  }
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (match && trimmed.length <= 2_500_000) {
    return { type: 'data', mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1], base64: match[2] };
  }
  return { type: 'none' };
}

async function uploadMediaToWhatsApp(
  apiVersion: string,
  phoneNumberId: string,
  accessToken: string,
  mimeType: string,
  base64: string
): Promise<string | null> {
  const buffer = Buffer.from(base64, 'base64');
  const ext = mimeType.split('/')[1] || 'png';
  const form = new FormData();
  const blob = new Blob([buffer], { type: mimeType });
  form.append('messaging_product', 'whatsapp');
  form.append('file', blob, `campaign-banner.${ext}`);

  const uploadUrl = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/media`;
  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`
    },
    body: form
  });

  if (!res.ok) return null;
  const json = (await res.json()) as { id?: string };
  return json.id || null;
}

async function sendViaWhatsAppCloudApi(params: {
  to: string;
  message: string;
  bannerImage?: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string; configured: boolean }> {
  const cfg = getWhatsAppConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      error: 'WhatsApp Business Cloud API credentials are not configured in server environment variables.'
    };
  }

  const sanitizedTo = params.to.replace(/\D/g, '');
  if (sanitizedTo.length < 10 || sanitizedTo.length > 15) {
    return { ok: false, configured: true, error: 'Invalid recipient phone number format.' };
  }

  const messageText = params.message.trim().slice(0, 4096);
  if (!messageText) {
    return { ok: false, configured: true, error: 'Message text cannot be empty.' };
  }

  const endpoint = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
  const banner = sanitizeBannerForCloudApi(params.bannerImage);

  let payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: sanitizedTo,
    type: 'text',
    text: {
      preview_url: false,
      body: messageText
    }
  };

  if (banner.type === 'https' && banner.value) {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: sanitizedTo,
      type: 'image',
      image: {
        link: banner.value,
        caption: messageText.slice(0, 1024)
      }
    };
  } else if (banner.type === 'data' && banner.mimeType && banner.base64) {
    const mediaId = await uploadMediaToWhatsApp(
      cfg.apiVersion,
      cfg.phoneNumberId,
      cfg.accessToken,
      banner.mimeType,
      banner.base64
    );
    if (mediaId) {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: sanitizedTo,
        type: 'image',
        image: {
          id: mediaId,
          caption: messageText.slice(0, 1024)
        }
      };
    }
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = (await response.json()) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };

  if (!response.ok) {
    return {
      ok: false,
      configured: true,
      error: data.error?.message || `WhatsApp Cloud API returned HTTP ${response.status}`
    };
  }

  return {
    ok: true,
    configured: true,
    messageId: data.messages?.[0]?.id
  };
}

export async function runDailyAutomationJob(triggerSource: 'CRON' | 'MANUAL' = 'CRON'): Promise<{
  ok: boolean;
  configured: boolean;
  dispatchedCount: number;
  failedCount: number;
  dueMilestonesFound: number;
  dueCampaignTargetsFound: number;
  newLogs: MarketingLogEntry[];
  completedCampaignIds: string[];
}> {
  const snapshot = loadSnapshot();
  const now = new Date();
  const cfg = getWhatsAppConfig();
  const countryCode = snapshot.marketingSettings?.defaultCountryCode || '91';

  const dueMilestones = getDueTodayMilestones({
    customers: snapshot.customers,
    invoices: snapshot.invoices,
    products: snapshot.products,
    milestones: snapshot.followUpMilestones,
    logs: snapshot.marketingLogs,
    companyName: snapshot.companyName,
    defaultCountryCode: countryCode,
    referenceDate: now
  });

  const dueCampaigns = getDueScheduledCampaigns(snapshot.seasonalCampaigns, now);
  const campaignTargets = dueCampaigns.flatMap(campaign =>
    getSeasonalCampaignTargets({
      campaign,
      customers: snapshot.customers,
      invoices: snapshot.invoices,
      products: snapshot.products,
      logs: snapshot.marketingLogs,
      companyName: snapshot.companyName,
      defaultCountryCode: countryCode,
      referenceDate: now
    }).filter(t => !t.alreadySent)
  );

  if (!cfg.configured) {
    snapshot.lastCronRunAt = now.toISOString();
    saveSnapshot(snapshot);
    return {
      ok: false,
      configured: false,
      dispatchedCount: 0,
      failedCount: 0,
      dueMilestonesFound: dueMilestones.length,
      dueCampaignTargetsFound: campaignTargets.length,
      newLogs: [],
      completedCampaignIds: []
    };
  }

  const newLogs: MarketingLogEntry[] = [];
  let dispatchedCount = 0;
  let failedCount = 0;

  for (const item of dueMilestones) {
    const result = await sendViaWhatsAppCloudApi({
      to: item.formattedPhone,
      message: item.renderedMessage
    });

    const entry: MarketingLogEntry = {
      id: Math.random().toString(36).slice(2, 11),
      dedupKey: item.dedupKey,
      customerId: item.customer.id,
      customerName: item.customer.name,
      customerPhone: item.customer.phone,
      type: 'MILESTONE',
      refId: item.milestone.id,
      refName: item.milestone.name,
      channel: 'WHATSAPP_CLOUD_API',
      status: result.ok ? 'SENT' : 'FAILED',
      messagePreview: item.renderedMessage,
      sentAt: new Date().toISOString(),
      errorMessage: result.error
    };

    newLogs.push(entry);
    if (result.ok) dispatchedCount++;
    else failedCount++;
  }

  const completedCampaignIds: string[] = [];

  for (const campaign of dueCampaigns) {
    const targets = campaignTargets.filter(t => t.campaign.id === campaign.id);
    for (const target of targets) {
      const result = await sendViaWhatsAppCloudApi({
        to: target.formattedPhone,
        message: target.renderedMessage,
        bannerImage: campaign.bannerImage
      });

      const entry: MarketingLogEntry = {
        id: Math.random().toString(36).slice(2, 11),
        dedupKey: target.dedupKey,
        customerId: target.customer.id,
        customerName: target.customer.name,
        customerPhone: target.customer.phone,
        type: 'SEASONAL_CAMPAIGN',
        refId: campaign.id,
        refName: campaign.title,
        channel: 'WHATSAPP_CLOUD_API',
        status: result.ok ? 'SENT' : 'FAILED',
        messagePreview: target.renderedMessage,
        sentAt: new Date().toISOString(),
        errorMessage: result.error
      };

      newLogs.push(entry);
      if (result.ok) dispatchedCount++;
      else failedCount++;
    }
    completedCampaignIds.push(campaign.id);
  }

  const existingDedupSent = new Set(
    snapshot.marketingLogs.filter(l => l.status === 'SENT').map(l => l.dedupKey)
  );
  const filteredNewLogs = newLogs.filter(l => !(l.status === 'SENT' && existingDedupSent.has(l.dedupKey)));

  snapshot.marketingLogs = [...snapshot.marketingLogs, ...filteredNewLogs];
  snapshot.seasonalCampaigns = snapshot.seasonalCampaigns.map(c =>
    completedCampaignIds.includes(c.id)
      ? { ...c, status: 'COMPLETED', lastBroadcastAt: now.toISOString() }
      : c
  );
  snapshot.lastCronRunAt = now.toISOString();
  snapshot.marketingSettings = {
    ...snapshot.marketingSettings,
    lastAutoRunDate: toLocalDateKey(now)
  };
  saveSnapshot(snapshot);

  console.log(
    `[MarketingScheduler:${triggerSource}] Checked due milestones (${dueMilestones.length}) & scheduled campaigns (${dueCampaigns.length}). Sent: ${dispatchedCount}, Failed: ${failedCount}`
  );

  return {
    ok: true,
    configured: true,
    dispatchedCount,
    failedCount,
    dueMilestonesFound: dueMilestones.length,
    dueCampaignTargetsFound: campaignTargets.length,
    newLogs: filteredNewLogs,
    completedCampaignIds
  };
}

function verifySameOriginOrCustomHeader(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const requestedWith = req.headers['x-requested-with'];

  if (requestedWith === 'XMLHttpRequest') {
    next();
    return;
  }
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to reject
    }
  }
  res.status(403).json({ ok: false, error: 'Cross-origin request rejected.' });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Check WhatsApp Cloud API & Scheduler Status (never exposes secret token)
  app.get('/api/whatsapp/status', (_req: Request, res: Response) => {
    const cfg = getWhatsAppConfig();
    const snapshot = loadSnapshot();
    res.json({
      configured: cfg.configured,
      apiVersion: cfg.apiVersion,
      lastCronRunAt: snapshot.lastCronRunAt || null,
      lastAutoRunDate: snapshot.marketingSettings?.lastAutoRunDate || null,
      cronSchedule: '09:00 AM Daily (0 9 * * *)'
    });
  });

  // Send single WhatsApp message via Meta Cloud API
  app.post('/api/whatsapp/send', verifySameOriginOrCustomHeader, async (req: Request, res: Response) => {
    const { to, message, bannerImage } = req.body ?? {};
    if (typeof to !== 'string' || typeof message !== 'string') {
      res.status(400).json({ ok: false, error: 'Both "to" and "message" strings are required.' });
      return;
    }

    const result = await sendViaWhatsAppCloudApi({
      to,
      message,
      bannerImage: typeof bannerImage === 'string' ? bannerImage : undefined
    });

    if (!result.ok) {
      res.status(result.configured ? 502 : 400).json(result);
      return;
    }
    res.json(result);
  });

  // Sync marketing rules, customers, invoices, campaigns & logs for server cron execution
  app.post('/api/marketing/sync', verifySameOriginOrCustomHeader, (req: Request, res: Response) => {
    const body = req.body ?? {};
    if (
      !Array.isArray(body.customers) ||
      !Array.isArray(body.invoices) ||
      !Array.isArray(body.followUpMilestones) ||
      !Array.isArray(body.seasonalCampaigns) ||
      !Array.isArray(body.marketingLogs)
    ) {
      res.status(400).json({ ok: false, error: 'Invalid marketing sync payload.' });
      return;
    }

    const existing = loadSnapshot();
    // Merge existing server-side logs that client might not have pulled yet
    const mergedLogMap = new Map<string, MarketingLogEntry>();
    existing.marketingLogs.forEach(l => mergedLogMap.set(l.id, l));
    (body.marketingLogs as MarketingLogEntry[]).forEach(l => mergedLogMap.set(l.id, l));

    const updated: MarketingSyncSnapshot = {
      companyName: typeof body.companyName === 'string' ? body.companyName.slice(0, 120) : existing.companyName,
      customers: body.customers,
      invoices: body.invoices,
      products: Array.isArray(body.products) ? body.products : existing.products,
      followUpMilestones: body.followUpMilestones,
      seasonalCampaigns: body.seasonalCampaigns,
      marketingLogs: Array.from(mergedLogMap.values()),
      marketingSettings: body.marketingSettings || existing.marketingSettings,
      lastSyncedAt: new Date().toISOString(),
      lastCronRunAt: existing.lastCronRunAt
    };

    saveSnapshot(updated);
    res.json({
      ok: true,
      syncedAt: updated.lastSyncedAt,
      serverLogs: updated.marketingLogs
    });
  });

  // Fetch latest server-side logs (e.g. from daily background cron)
  app.get('/api/marketing/logs', (_req: Request, res: Response) => {
    const snapshot = loadSnapshot();
    res.json({
      ok: true,
      marketingLogs: snapshot.marketingLogs,
      seasonalCampaigns: snapshot.seasonalCampaigns,
      lastCronRunAt: snapshot.lastCronRunAt || null
    });
  });

  // Trigger the daily due-date & scheduled campaign scheduler immediately
  app.post('/api/marketing/run-daily', verifySameOriginOrCustomHeader, async (_req: Request, res: Response) => {
    const summary = await runDailyAutomationJob('MANUAL');
    res.json(summary);
  });

  // Daily Background Cron Job at 09:00 AM server local time
  cron.schedule('0 9 * * *', () => {
    const snapshot = loadSnapshot();
    if (snapshot.marketingSettings?.autoRunDaily) {
      runDailyAutomationJob('CRON').catch(err => {
        console.error('[MarketingScheduler:CRON] Error:', err);
      });
    }
  });

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Business Manager server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
