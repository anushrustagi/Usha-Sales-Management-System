import React, { useEffect, useMemo, useState } from 'react';
import {
  AppData,
  CampaignTargetFilter,
  FollowUpMilestone,
  MarketingLogEntry,
  SeasonalCampaign,
  SeasonTag
} from '../types.ts';
import {
  buildDirectWhatsAppDedupKey,
  buildWaMeUrl,
  formatWhatsAppPhone,
  getAllMarketableCustomers,
  getCustomerPurchaseSummary,
  getDueTodayMilestones,
  getSeasonalCampaignTargets,
  renderMarketingTemplate,
  toLocalDateKey
} from '../services/marketingEngine.ts';
import {
  fetchServerMarketingLogs,
  fetchWhatsAppStatus,
  sendWhatsAppCloudMessage,
  syncMarketingStateToServer,
  triggerServerDailyScheduler,
  WhatsAppServerStatus
} from '../services/marketingClientApi.ts';
import {
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Filter,
  Flame,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Megaphone,
  MessageCircle,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Snowflake,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
  CloudRain,
  Heart,
  Tag,
  AlertCircle,
  CheckCheck,
  BarChart3
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';

interface MarketingAutomationProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
}

const SEASON_OPTIONS: Array<{
  id: SeasonTag;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badgeClass: string;
}> = [
  { id: 'SUMMER', label: 'Summer', icon: Sun, badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  { id: 'WINTER', label: 'Winter', icon: Snowflake, badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  { id: 'MONSOON', label: 'Monsoon', icon: CloudRain, badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { id: 'FESTIVE_DIWALI', label: 'Festive / Diwali', icon: Flame, badgeClass: 'bg-orange-50 text-orange-700 border-orange-200' },
  { id: 'WEDDING', label: 'Wedding Season', icon: Heart, badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  { id: 'CUSTOM', label: 'Custom Season', icon: Tag, badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' }
];

const MILESTONE_VARIABLES = [
  '{{CustomerName}}',
  '{{LastPurchasedItem}}',
  '{{DaysSincePurchase}}',
  '{{MonthsSincePurchase}}',
  '{{CompanyName}}'
];

const CAMPAIGN_VARIABLES = [
  '{{CustomerName}}',
  '{{LastPurchasedItem}}',
  '{{MonthsSincePurchase}}',
  '{{SeasonalOffer}}',
  '{{ProductName}}',
  '{{CompanyName}}'
];

const DIRECT_PRESETS: Array<{ label: string; template: string }> = [
  {
    label: 'Thank You',
    template:
      'Hi {{CustomerName}}, thank you for shopping with {{CompanyName}}! Hope you are satisfied with your {{LastPurchasedItem}}. Reply anytime if you need help or support.'
  },
  {
    label: 'Special Offer',
    template:
      'Namaste {{CustomerName}}! Special offer from {{CompanyName}} for our valued customers. Since you bought {{LastPurchasedItem}}, reply to get exclusive pricing on our latest stock!'
  },
  {
    label: 'Repeat Order',
    template:
      'Hi {{CustomerName}}, it has been {{DaysSincePurchase}} days since your last purchase ({{LastPurchasedItem}}) from {{CompanyName}}. Need a refill or upgrade? Message us here!'
  }
];

const MarketingAutomation: React.FC<MarketingAutomationProps> = ({ data, updateData }) => {
  const [activeTab, setActiveTab] = useState<'DUE_TODAY' | 'SALES_WHATSAPP' | 'MILESTONES' | 'SEASONAL' | 'LOGS'>('DUE_TODAY');
  const [serverStatus, setServerStatus] = useState<WhatsAppServerStatus | null>(null);
  const [isSendingKey, setIsSendingKey] = useState<string | null>(null);
  const [isRunningScheduler, setIsRunningScheduler] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [salesContactFilter, setSalesContactFilter] = useState<'ALL' | 'WALKIN' | 'CRM'>('ALL');
  const [salesContactSearch, setSalesContactSearch] = useState('');
  const [directTemplate, setDirectTemplate] = useState(DIRECT_PRESETS[0].template);
  const [directCampaignTag, setDirectCampaignTag] = useState('Sales Follow-Up');
  const [isBroadcastingDirect, setIsBroadcastingDirect] = useState(false);

  // Milestone editing & creation state
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
  const [milestoneDraftTemplate, setMilestoneDraftTemplate] = useState('');
  const [milestoneDraftWaName, setMilestoneDraftWaName] = useState('');
  const [showNewMilestoneModal, setShowNewMilestoneModal] = useState(false);
  const [newMilestoneForm, setNewMilestoneForm] = useState<{
    name: string;
    unit: 'DAYS' | 'MONTHS';
    unitValue: number;
    template: string;
  }>({
    name: '9-Month Repeat Offer',
    unit: 'MONTHS',
    unitValue: 9,
    template:
      'Hi {{CustomerName}}, it has been {{MonthsSincePurchase}} months since your {{LastPurchasedItem}} purchase with {{CompanyName}}. Check out our seasonal upgrades & loyalty offers!'
  });

  // Seasonal Campaign composer & inspection state
  const [showCampaignComposer, setShowCampaignComposer] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(
    data.seasonalCampaigns[0]?.id || null
  );
  const [campaignForm, setCampaignForm] = useState<{
    title: string;
    season: SeasonTag;
    customSeasonLabel: string;
    productId: string;
    productName: string;
    seasonalOffer: string;
    bannerImage: string;
    messageTemplate: string;
    targetFilter: CampaignTargetFilter;
    scheduledDate: string;
  }>({
    title: '',
    season: 'SUMMER',
    customSeasonLabel: '',
    productId: '',
    productName: '',
    seasonalOffer: '',
    bannerImage: '',
    messageTemplate:
      'Hi {{CustomerName}}, special {{SeasonalOffer}} on {{ProductName}} from {{CompanyName}}! Since you bought {{LastPurchasedItem}} {{MonthsSincePurchase}} months ago, enjoy priority member pricing this season.',
    targetFilter: {
      purchaseMatchMode: 'ALL',
      keywordOrCategory: '',
      boughtInSeasonOnly: false,
      minInactiveMonths: 0
    },
    scheduledDate: toLocalDateKey(new Date())
  });

  // Logs filter state
  const [logFilterType, setLogFilterType] = useState<'ALL' | 'MILESTONE' | 'SEASONAL_CAMPAIGN' | 'DIRECT_WHATSAPP'>('ALL');
  const [logSearch, setLogSearch] = useState('');
  const [timelineSearch, setTimelineSearch] = useState('');

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Load server WhatsApp Cloud API status & pull any server cron logs
  useEffect(() => {
    let mounted = true;
    const initStatusAndLogs = async () => {
      const [status, serverLogRes] = await Promise.all([
        fetchWhatsAppStatus(),
        fetchServerMarketingLogs()
      ]);
      if (!mounted) return;
      if (status) setServerStatus(status);
      if (serverLogRes && serverLogRes.marketingLogs.length > 0) {
        const existingIds = new Set(data.marketingLogs.map(l => l.id));
        const missingLogs = serverLogRes.marketingLogs.filter(l => !existingIds.has(l.id));
        if (missingLogs.length > 0) {
          updateData({
            marketingLogs: [...data.marketingLogs, ...missingLogs]
          });
        }
      }
    };
    initStatusAndLogs();
    return () => {
      mounted = false;
    };
  }, []);

  // Keep server snapshot synchronized so daily 09:00 AM cron job always has current data
  useEffect(() => {
    const timer = setTimeout(() => {
      syncMarketingStateToServer(data);
    }, 500);
    return () => clearTimeout(timer);
  }, [
    data.customers,
    data.invoices,
    data.products,
    data.followUpMilestones,
    data.seasonalCampaigns,
    data.marketingLogs,
    data.marketingSettings
  ]);

  const defaultCountryCode = data.marketingSettings?.defaultCountryCode || '91';

  const dueTodayQueue = useMemo(() => {
    return getDueTodayMilestones({
      customers: data.customers,
      invoices: data.invoices,
      products: data.products,
      milestones: data.followUpMilestones,
      logs: data.marketingLogs,
      companyName: data.companyProfile.name,
      defaultCountryCode
    });
  }, [
    data.customers,
    data.invoices,
    data.products,
    data.followUpMilestones,
    data.marketingLogs,
    data.companyProfile.name,
    defaultCountryCode
  ]);

  const allMarketableCustomers = useMemo(() => {
    return getAllMarketableCustomers(data.customers, data.invoices, defaultCountryCode);
  }, [data.customers, data.invoices, defaultCountryCode]);

  const walkInContactsCount = useMemo(() => {
    return allMarketableCustomers.filter(c => c.source === 'WALKIN').length;
  }, [allMarketableCustomers]);

  const customerTimelines = useMemo(() => {
    const q = timelineSearch.trim().toLowerCase();
    return allMarketableCustomers
      .map(c => getCustomerPurchaseSummary(c, data.invoices, data.products, new Date(), defaultCountryCode))
      .filter(s => {
        if (!q) return true;
        return (
          s.customer.name.toLowerCase().includes(q) ||
          s.customer.phone.includes(q) ||
          s.lastPurchasedItem.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (!a.lastPurchaseDate && !b.lastPurchaseDate) return 0;
        if (!a.lastPurchaseDate) return 1;
        if (!b.lastPurchaseDate) return -1;
        return new Date(b.lastPurchaseDate).getTime() - new Date(a.lastPurchaseDate).getTime();
      });
  }, [allMarketableCustomers, data.invoices, data.products, timelineSearch, defaultCountryCode]);

  const salesWhatsAppList = useMemo(() => {
    const q = salesContactSearch.trim().toLowerCase();
    const todayKey = toLocalDateKey(new Date());
    const tagSlug = (directCampaignTag.trim() || 'general').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const sentKeys = new Set(
      data.marketingLogs.filter(l => l.status === 'SENT').map(l => l.dedupKey)
    );

    return allMarketableCustomers
      .filter(c => Boolean(c.formattedPhone && c.formattedPhone.length >= 10))
      .filter(c => {
        if (salesContactFilter === 'WALKIN') return c.source === 'WALKIN';
        if (salesContactFilter === 'CRM') return c.source === 'CRM';
        return true;
      })
      .map(c => {
        const summary = getCustomerPurchaseSummary(c, data.invoices, data.products, new Date(), defaultCountryCode);
        const renderedMessage = renderMarketingTemplate(directTemplate, {
          customerName: c.name,
          lastPurchasedItem: summary.lastPurchasedItem,
          daysSincePurchase: summary.daysSincePurchase,
          monthsSincePurchase: summary.monthsSincePurchase,
          companyName: data.companyProfile.name
        });
        const dedupKey = buildDirectWhatsAppDedupKey(tagSlug, c.id, todayKey);
        const waMeUrl = buildWaMeUrl(c.phone, renderedMessage, defaultCountryCode);
        const lastLog = data.marketingLogs
          .filter(l => l.customerId === c.id && l.status === 'SENT')
          .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())[0];

        return {
          customer: c,
          summary,
          formattedPhone: c.formattedPhone || formatWhatsAppPhone(c.phone, defaultCountryCode),
          renderedMessage,
          waMeUrl,
          dedupKey,
          sentTodayWithTag: sentKeys.has(dedupKey),
          lastLog
        };
      })
      .filter(item => {
        if (!q) return true;
        return (
          item.customer.name.toLowerCase().includes(q) ||
          item.customer.phone.includes(q) ||
          (item.customer.area || '').toLowerCase().includes(q) ||
          item.summary.lastPurchasedItem.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (!a.summary.lastPurchaseDate && !b.summary.lastPurchaseDate) return 0;
        if (!a.summary.lastPurchaseDate) return 1;
        if (!b.summary.lastPurchaseDate) return -1;
        return new Date(b.summary.lastPurchaseDate).getTime() - new Date(a.summary.lastPurchaseDate).getTime();
      });
  }, [
    allMarketableCustomers,
    salesContactFilter,
    salesContactSearch,
    directTemplate,
    directCampaignTag,
    data.invoices,
    data.products,
    data.marketingLogs,
    data.companyProfile.name,
    defaultCountryCode
  ]);

  const sentTodayCount = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    return data.marketingLogs.filter(
      l => l.status === 'SENT' && toLocalDateKey(l.sentAt) === todayKey
    ).length;
  }, [data.marketingLogs]);

  const selectedCampaign = useMemo(
    () => data.seasonalCampaigns.find(c => c.id === selectedCampaignId) || data.seasonalCampaigns[0] || null,
    [data.seasonalCampaigns, selectedCampaignId]
  );

  const selectedCampaignTargets = useMemo(() => {
    if (!selectedCampaign) return [];
    return getSeasonalCampaignTargets({
      campaign: selectedCampaign,
      customers: data.customers,
      invoices: data.invoices,
      products: data.products,
      logs: data.marketingLogs,
      companyName: data.companyProfile.name,
      defaultCountryCode
    });
  }, [
    selectedCampaign,
    data.customers,
    data.invoices,
    data.products,
    data.marketingLogs,
    data.companyProfile.name,
    defaultCountryCode
  ]);

  const seasonalDeliveryAnalytics = useMemo(() => {
    const seasonalLogs = data.marketingLogs.filter(l => l.type === 'SEASONAL_CAMPAIGN');
    let totalCloudSent = 0;
    let totalWaMeSent = 0;
    let totalFailed = 0;
    let totalPending = 0;

    const perCampaign = data.seasonalCampaigns.map(camp => {
      const targets = getSeasonalCampaignTargets({
        campaign: camp,
        customers: data.customers,
        invoices: data.invoices,
        products: data.products,
        logs: data.marketingLogs,
        companyName: data.companyProfile.name,
        defaultCountryCode
      });

      const campLogs = seasonalLogs.filter(l => l.refId === camp.id);
      const sentLogs = campLogs.filter(l => l.status === 'SENT');
      const failedLogs = campLogs.filter(l => l.status === 'FAILED');

      const cloudApiSent = sentLogs.filter(l => l.channel === 'WHATSAPP_CLOUD_API').length;
      const waMeSent = sentLogs.filter(l => l.channel === 'WA_ME_LINK').length;
      const delivered = sentLogs.length;
      const failed = failedLogs.length;
      const pending = targets.filter(t => !t.alreadySent).length;

      const attempts = delivered + failed;
      const successRate = attempts > 0 ? Math.round((delivered / attempts) * 100) : 0;
      const reachRate = targets.length > 0 ? Math.round((delivered / targets.length) * 100) : 0;

      totalCloudSent += cloudApiSent;
      totalWaMeSent += waMeSent;
      totalFailed += failed;
      totalPending += pending;

      return {
        id: camp.id,
        name: camp.title.length > 18 ? `${camp.title.slice(0, 18)}…` : camp.title,
        fullName: camp.title,
        season: camp.customSeasonLabel || camp.season.replace('_', ' '),
        delivered,
        failed,
        pending,
        successRate,
        reachRate,
        targeted: targets.length
      };
    });

    const totalDelivered = totalCloudSent + totalWaMeSent;
    const totalAttempts = totalDelivered + totalFailed;
    const overallSuccessRate = totalAttempts > 0 ? Math.round((totalDelivered / totalAttempts) * 100) : 0;

    const statusDistribution = [
      { name: 'Cloud API Sent', value: totalCloudSent, color: '#059669' },
      { name: 'wa.me Sent', value: totalWaMeSent, color: '#2563eb' },
      { name: 'Failed', value: totalFailed, color: '#e11d48' },
      { name: 'Pending', value: totalPending, color: '#cbd5e1' }
    ].filter(item => item.value > 0);

    return {
      perCampaign,
      totalDelivered,
      totalFailed,
      totalPending,
      totalAttempts,
      overallSuccessRate,
      statusDistribution
    };
  }, [
    data.seasonalCampaigns,
    data.marketingLogs,
    data.customers,
    data.invoices,
    data.products,
    data.companyProfile.name,
    defaultCountryCode
  ]);

  // Live preview of audience count inside Campaign Composer
  const composerPreviewTargets = useMemo(() => {
    if (!showCampaignComposer) return [];
    const tempCampaign: SeasonalCampaign = {
      id: editingCampaignId || 'PREVIEW',
      title: campaignForm.title || 'Preview',
      season: campaignForm.season,
      customSeasonLabel: campaignForm.customSeasonLabel,
      productId: campaignForm.productId,
      productName: campaignForm.productName || 'Seasonal Offer',
      seasonalOffer: campaignForm.seasonalOffer || 'Special Offer',
      bannerImage: campaignForm.bannerImage,
      messageTemplate: campaignForm.messageTemplate,
      targetFilter: campaignForm.targetFilter,
      scheduledDate: campaignForm.scheduledDate,
      status: 'DRAFT',
      createdAt: new Date().toISOString()
    };
    return getSeasonalCampaignTargets({
      campaign: tempCampaign,
      customers: data.customers,
      invoices: data.invoices,
      products: data.products,
      logs: data.marketingLogs,
      companyName: data.companyProfile.name,
      defaultCountryCode
    });
  }, [
    showCampaignComposer,
    editingCampaignId,
    campaignForm,
    data.customers,
    data.invoices,
    data.products,
    data.marketingLogs,
    data.companyProfile.name,
    defaultCountryCode
  ]);

  const appendMarketingLog = (entry: MarketingLogEntry) => {
    const alreadySent =
      entry.status === 'SENT' &&
      data.marketingLogs.some(l => l.status === 'SENT' && l.dedupKey === entry.dedupKey);
    if (alreadySent) return;
    updateData({ marketingLogs: [...data.marketingLogs, entry] });
  };

  // Manual 1-click wa.me execution (opens pre-filled link + logs to prevent duplicate sends)
  const handleManualWaMeSend = (params: {
    dedupKey: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    type: 'MILESTONE' | 'SEASONAL_CAMPAIGN' | 'DIRECT_WHATSAPP';
    refId: string;
    refName: string;
    message: string;
    waMeUrl: string;
  }) => {
    if (!params.waMeUrl || !params.waMeUrl.startsWith('https://wa.me/')) {
      showToast('error', `Invalid or missing phone number for ${params.customerName}.`);
      return;
    }

    const link = document.createElement('a');
    link.href = params.waMeUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    appendMarketingLog({
      id: Math.random().toString(36).slice(2, 11),
      dedupKey: params.dedupKey,
      customerId: params.customerId,
      customerName: params.customerName,
      customerPhone: params.customerPhone,
      type: params.type,
      refId: params.refId,
      refName: params.refName,
      channel: 'WA_ME_LINK',
      status: 'SENT',
      messagePreview: params.message,
      sentAt: new Date().toISOString()
    });
    showToast('success', `WhatsApp opened & logged for ${params.customerName}.`);
  };

  // Automated WhatsApp Cloud API single send
  const handleCloudApiSend = async (params: {
    dedupKey: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    formattedPhone: string;
    type: 'MILESTONE' | 'SEASONAL_CAMPAIGN' | 'DIRECT_WHATSAPP';
    refId: string;
    refName: string;
    message: string;
    bannerImage?: string;
  }) => {
    setIsSendingKey(params.dedupKey);
    const res = await sendWhatsAppCloudMessage({
      to: params.formattedPhone,
      message: params.message,
      bannerImage: params.bannerImage
    });
    setIsSendingKey(null);

    appendMarketingLog({
      id: Math.random().toString(36).slice(2, 11),
      dedupKey: params.dedupKey,
      customerId: params.customerId,
      customerName: params.customerName,
      customerPhone: params.customerPhone,
      type: params.type,
      refId: params.refId,
      refName: params.refName,
      channel: 'WHATSAPP_CLOUD_API',
      status: res.ok ? 'SENT' : 'FAILED',
      messagePreview: params.message,
      sentAt: new Date().toISOString(),
      errorMessage: res.error
    });

    if (res.ok) {
      showToast('success', `Cloud API delivered to ${params.customerName}.`);
    } else {
      showToast('error', res.error || 'Failed to send via WhatsApp Cloud API.');
    }
  };

  // Broadcast all pending targets of a Seasonal Campaign via Cloud API
  const handleBroadcastCampaignCloudApi = async (campaign: SeasonalCampaign) => {
    const pending = selectedCampaignTargets.filter(t => !t.alreadySent);
    if (pending.length === 0) {
      showToast('error', 'All targeted customers have already received this campaign.');
      return;
    }

    setIsRunningScheduler(true);
    const newLogs: MarketingLogEntry[] = [];
    let sent = 0;
    let failed = 0;

    for (const target of pending) {
      const res = await sendWhatsAppCloudMessage({
        to: target.formattedPhone,
        message: target.renderedMessage,
        bannerImage: campaign.bannerImage
      });

      newLogs.push({
        id: Math.random().toString(36).slice(2, 11),
        dedupKey: target.dedupKey,
        customerId: target.customer.id,
        customerName: target.customer.name,
        customerPhone: target.customer.phone,
        type: 'SEASONAL_CAMPAIGN',
        refId: campaign.id,
        refName: campaign.title,
        channel: 'WHATSAPP_CLOUD_API',
        status: res.ok ? 'SENT' : 'FAILED',
        messagePreview: target.renderedMessage,
        sentAt: new Date().toISOString(),
        errorMessage: res.error
      });

      if (res.ok) sent++;
      else failed++;
    }

    const updatedCampaigns = data.seasonalCampaigns.map(c =>
      c.id === campaign.id
        ? { ...c, status: sent > 0 ? ('COMPLETED' as const) : c.status, lastBroadcastAt: new Date().toISOString() }
        : c
    );

    updateData({
      marketingLogs: [...data.marketingLogs, ...newLogs],
      seasonalCampaigns: updatedCampaigns
    });
    setIsRunningScheduler(false);

    if (sent > 0) {
      showToast('success', `Campaign broadcast finished: ${sent} sent, ${failed} failed.`);
    } else {
      showToast('error', newLogs[0]?.errorMessage || 'Cloud API broadcast failed.');
    }
  };

  // Run server daily scheduler now
  const handleRunDailySchedulerNow = async () => {
    setIsRunningScheduler(true);
    await syncMarketingStateToServer(data);
    const result = await triggerServerDailyScheduler();
    setIsRunningScheduler(false);

    if (!result) {
      showToast('error', 'Could not reach daily scheduler endpoint.');
      return;
    }

    if (!result.configured) {
      showToast(
        'error',
        `Found ${result.dueMilestonesFound} due milestone(s) & ${result.dueCampaignTargetsFound} scheduled target(s). Set WhatsApp Cloud API env vars for auto-send, or use one-click "Send via WhatsApp" links.`
      );
      return;
    }

    const existingIds = new Set(data.marketingLogs.map(l => l.id));
    const freshLogs = result.newLogs.filter(l => !existingIds.has(l.id));
    const updatedCampaigns = data.seasonalCampaigns.map(c =>
      result.completedCampaignIds.includes(c.id)
        ? { ...c, status: 'COMPLETED' as const, lastBroadcastAt: new Date().toISOString() }
        : c
    );

    updateData({
      marketingLogs: [...data.marketingLogs, ...freshLogs],
      seasonalCampaigns: updatedCampaigns,
      marketingSettings: {
        ...data.marketingSettings,
        lastAutoRunDate: toLocalDateKey(new Date())
      }
    });

    const refreshed = await fetchWhatsAppStatus();
    if (refreshed) setServerStatus(refreshed);

    showToast(
      'success',
      `Daily check complete: ${result.dispatchedCount} dispatched, ${result.failedCount} failed.`
    );
  };

  // Milestone Handlers
  const toggleMilestoneEnabled = (id: string) => {
    const updated = data.followUpMilestones.map(m =>
      m.id === id ? { ...m, enabled: !m.enabled } : m
    );
    updateData({ followUpMilestones: updated });
  };

  const startEditingMilestone = (m: FollowUpMilestone) => {
    setEditingMilestoneId(m.id);
    setMilestoneDraftTemplate(m.template);
    setMilestoneDraftWaName(m.whatsappTemplateName || '');
  };

  const saveMilestoneEdit = (id: string) => {
    if (!milestoneDraftTemplate.trim()) return;
    const updated = data.followUpMilestones.map(m =>
      m.id === id
        ? {
            ...m,
            template: milestoneDraftTemplate,
            whatsappTemplateName: milestoneDraftWaName.trim() || undefined
          }
        : m
    );
    updateData({ followUpMilestones: updated });
    setEditingMilestoneId(null);
    showToast('success', 'Milestone message template updated.');
  };

  const handleCreateCustomMilestone = () => {
    if (!newMilestoneForm.name.trim() || newMilestoneForm.unitValue <= 0 || !newMilestoneForm.template.trim()) {
      showToast('error', 'Please enter milestone name, interval, and template.');
      return;
    }
    const intervalDays =
      newMilestoneForm.unit === 'MONTHS'
        ? newMilestoneForm.unitValue * 30
        : newMilestoneForm.unitValue;

    const newMs: FollowUpMilestone = {
      id: `ms_${Math.random().toString(36).slice(2, 9)}`,
      name: newMilestoneForm.name.trim(),
      unit: newMilestoneForm.unit,
      unitValue: newMilestoneForm.unitValue,
      intervalDays,
      enabled: true,
      template: newMilestoneForm.template.trim(),
      isDefault: false
    };

    updateData({
      followUpMilestones: [...data.followUpMilestones, newMs].sort((a, b) => a.intervalDays - b.intervalDays)
    });
    setShowNewMilestoneModal(false);
    showToast('success', `Custom ${newMs.intervalDays}-day milestone added.`);
  };

  const handleDeleteMilestone = (id: string) => {
    updateData({
      followUpMilestones: data.followUpMilestones.filter(m => m.id !== id)
    });
  };

  // Campaign Composer Handlers
  const openNewCampaignComposer = () => {
    setEditingCampaignId(null);
    setCampaignForm({
      title: '',
      season: 'SUMMER',
      customSeasonLabel: '',
      productId: '',
      productName: '',
      seasonalOffer: '',
      bannerImage: '',
      messageTemplate:
        'Hi {{CustomerName}}, special {{SeasonalOffer}} on {{ProductName}} from {{CompanyName}}! Since you bought {{LastPurchasedItem}} {{MonthsSincePurchase}} months ago, enjoy priority member pricing this season.',
      targetFilter: {
        purchaseMatchMode: 'ALL',
        keywordOrCategory: '',
        boughtInSeasonOnly: false,
        minInactiveMonths: 0
      },
      scheduledDate: toLocalDateKey(new Date())
    });
    setShowCampaignComposer(true);
  };

  const openEditCampaignComposer = (c: SeasonalCampaign) => {
    setEditingCampaignId(c.id);
    setCampaignForm({
      title: c.title,
      season: c.season,
      customSeasonLabel: c.customSeasonLabel || '',
      productId: c.productId || '',
      productName: c.productName,
      seasonalOffer: c.seasonalOffer,
      bannerImage: c.bannerImage || '',
      messageTemplate: c.messageTemplate,
      targetFilter: { ...c.targetFilter },
      scheduledDate: c.scheduledDate || toLocalDateKey(new Date())
    });
    setShowCampaignComposer(true);
  };

  const handleBannerUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      showToast('error', 'Please upload a PNG, JPG, or WEBP image.');
      return;
    }
    if (file.size > 1_500_000) {
      showToast('error', 'Promotional banner must be under 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const result = ev.target?.result;
      if (typeof result === 'string' && result.startsWith('data:image/')) {
        setCampaignForm(prev => ({ ...prev, bannerImage: result }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCampaign = (status: SeasonalCampaign['status']) => {
    if (!campaignForm.title.trim() || !campaignForm.productName.trim() || !campaignForm.messageTemplate.trim()) {
      showToast('error', 'Title, seasonal product, and message template are required.');
      return;
    }

    const campaignId = editingCampaignId || `camp_${Math.random().toString(36).slice(2, 9)}`;
    const existing = data.seasonalCampaigns.find(c => c.id === campaignId);

    const record: SeasonalCampaign = {
      id: campaignId,
      title: campaignForm.title.trim(),
      season: campaignForm.season,
      customSeasonLabel: campaignForm.season === 'CUSTOM' ? campaignForm.customSeasonLabel.trim() : undefined,
      productId: campaignForm.productId || undefined,
      productName: campaignForm.productName.trim(),
      seasonalOffer: campaignForm.seasonalOffer.trim(),
      bannerImage: campaignForm.bannerImage || undefined,
      messageTemplate: campaignForm.messageTemplate,
      targetFilter: campaignForm.targetFilter,
      scheduledDate: status === 'SCHEDULED' ? campaignForm.scheduledDate : existing?.scheduledDate,
      status,
      createdAt: existing?.createdAt || new Date().toISOString(),
      lastBroadcastAt: existing?.lastBroadcastAt
    };

    const updatedCampaigns = editingCampaignId
      ? data.seasonalCampaigns.map(c => (c.id === editingCampaignId ? record : c))
      : [record, ...data.seasonalCampaigns];

    updateData({ seasonalCampaigns: updatedCampaigns });
    setSelectedCampaignId(record.id);
    setShowCampaignComposer(false);
    showToast(
      'success',
      status === 'SCHEDULED'
        ? `Campaign scheduled for ${record.scheduledDate}.`
        : status === 'ACTIVE'
        ? 'Campaign activated & ready to broadcast.'
        : 'Campaign saved as draft.'
    );
  };

  const handleDeleteCampaign = (id: string) => {
    const remaining = data.seasonalCampaigns.filter(c => c.id !== id);
    updateData({ seasonalCampaigns: remaining });
    if (selectedCampaignId === id) {
      setSelectedCampaignId(remaining[0]?.id || null);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return data.marketingLogs
      .filter(l => (logFilterType === 'ALL' ? true : l.type === logFilterType))
      .filter(l => {
        if (!q) return true;
        return (
          l.customerName.toLowerCase().includes(q) ||
          l.customerPhone.includes(q) ||
          l.refName.toLowerCase().includes(q)
        );
      })
      .slice()
      .reverse();
  }, [data.marketingLogs, logFilterType, logSearch]);

  return (
    <div className="space-y-8 pb-20 animate-in fade-in duration-500">
      {toast && (
        <div className="fixed top-24 right-8 z-[600] animate-in slide-in-from-right-8 fade-in duration-300">
          <div
            className={`px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 font-bold text-xs border ${
              toast.type === 'success'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-rose-600 text-white border-rose-500'
            }`}
          >
            {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* Module Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm">
        <div className="flex items-center gap-5">
          <div className="p-4 bg-blue-600 text-white rounded-3xl shadow-xl shadow-blue-500/20">
            <Megaphone size={28} />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-900 uppercase tracking-tight">
              Follow-Up & Seasonal Marketing
            </h1>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-[0.2em] mt-1">
              Time-Based Customer Drips • Smart Seasonal Targeting • WhatsApp Automation
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className={`px-4 py-2.5 rounded-2xl border text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${
              serverStatus?.configured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-amber-50 border-amber-200 text-amber-700'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${
                serverStatus?.configured ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            {serverStatus?.configured ? 'Cloud API Ready' : 'wa.me Zero-Cost Mode'}
          </div>

          <button
            onClick={handleRunDailySchedulerNow}
            disabled={isRunningScheduler}
            className="px-6 py-3 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 shadow-xl hover:bg-blue-600 transition-all active:scale-95 disabled:opacity-50"
          >
            {isRunningScheduler ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            Run Daily Check Now
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
        <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Due Today</p>
            <p className="text-3xl font-black text-blue-600 mt-2 tabular-nums">{dueTodayQueue.length}</p>
            <p className="text-[10px] font-bold text-slate-400 mt-1">Exact milestone matches</p>
          </div>
          <div className="p-4 bg-blue-50 text-blue-600 rounded-2xl">
            <BellRing size={24} />
          </div>
        </div>

        <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Sales WhatsApp Contacts</p>
            <p className="text-3xl font-black text-emerald-600 mt-2 tabular-nums">
              {allMarketableCustomers.filter(c => Boolean(c.formattedPhone && c.formattedPhone.length >= 10)).length}
            </p>
            <p className="text-[10px] font-bold text-slate-400 mt-1">
              {walkInContactsCount} normal (walk-in) from Sales
            </p>
          </div>
          <div className="p-4 bg-emerald-50 text-emerald-600 rounded-2xl">
            <MessageCircle size={24} />
          </div>
        </div>

        <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Active Milestones</p>
            <p className="text-3xl font-black text-slate-900 mt-2 tabular-nums">
              {data.followUpMilestones.filter(m => m.enabled).length} / {data.followUpMilestones.length}
            </p>
            <p className="text-[10px] font-bold text-slate-400 mt-1">Drip rules enabled</p>
          </div>
          <div className="p-4 bg-slate-100 text-slate-700 rounded-2xl">
            <Clock size={24} />
          </div>
        </div>

        <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Sent Today / Total</p>
            <p className="text-3xl font-black text-slate-900 mt-2 tabular-nums">
              {sentTodayCount}{' '}
              <span className="text-base text-slate-400 font-bold">
                / {data.marketingLogs.filter(l => l.status === 'SENT').length}
              </span>
            </p>
            <p className="text-[10px] font-bold text-slate-400 mt-1">
              {data.seasonalCampaigns.length} seasonal campaigns
            </p>
          </div>
          <div className="p-4 bg-amber-50 text-amber-600 rounded-2xl">
            <CheckCheck size={24} />
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap bg-white p-1.5 rounded-[1.5rem] border border-slate-200 shadow-sm w-fit gap-1">
        <button
          onClick={() => setActiveTab('DUE_TODAY')}
          className={`px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${
            activeTab === 'DUE_TODAY' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <BellRing size={16} />
          Due Today Queue
          {dueTodayQueue.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-blue-500 text-white text-[9px] font-black">
              {dueTodayQueue.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('SALES_WHATSAPP')}
          className={`px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${
            activeTab === 'SALES_WHATSAPP' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <MessageCircle size={16} />
          Sales Contacts
          {walkInContactsCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-white text-[9px] font-black">
              {walkInContactsCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('MILESTONES')}
          className={`px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${
            activeTab === 'MILESTONES' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Clock size={16} />
          Drip Milestones
        </button>

        <button
          onClick={() => setActiveTab('SEASONAL')}
          className={`px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${
            activeTab === 'SEASONAL' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Sparkles size={16} />
          Seasonal Campaigns
        </button>

        <button
          onClick={() => setActiveTab('LOGS')}
          className={`px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${
            activeTab === 'LOGS' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <History size={16} />
          Logs & Cron
        </button>
      </div>

      {/* TAB 1: DUE TODAY QUEUE */}
      {activeTab === 'DUE_TODAY' && (
        <div className="space-y-8">
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex flex-wrap justify-between items-center gap-4">
              <div>
                <h2 className="font-black text-slate-800 uppercase tracking-widest text-xs">
                  Due Today — Exact Post-Purchase Milestones
                </h2>
                <p className="text-[11px] font-bold text-slate-400 mt-1">
                  Customers hitting exact enabled milestone day counts since their Last Purchase Date ({toLocalDateKey(new Date())})
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  {dueTodayQueue.length} Pending Today
                </span>
              </div>
            </div>

            {dueTodayQueue.length === 0 ? (
              <div className="p-16 text-center space-y-4">
                <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto">
                  <CheckCircle2 size={32} />
                </div>
                <h3 className="text-base font-black text-slate-800 uppercase tracking-tight">
                  All Caught Up For Today
                </h3>
                <p className="text-xs font-medium text-slate-500 max-w-md mx-auto">
                  No customers hit an enabled milestone day count today (or all due messages have already been sent and logged).
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {dueTodayQueue.map(item => (
                  <div
                    key={item.dedupKey}
                    className="p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 hover:bg-slate-50/50 transition-all"
                  >
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-black uppercase tracking-widest">
                          {item.milestone.name} ({item.milestone.intervalDays}d)
                        </span>
                        <span className="text-sm font-black text-slate-900 uppercase">{item.customer.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-widest ${
                            item.customer.source === 'WALKIN'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.customer.source === 'WALKIN' ? 'Walk-in' : 'CRM'}
                        </span>
                        <span className="text-xs font-bold text-slate-400">{item.customer.phone}</span>
                      </div>

                      <div className="flex flex-wrap gap-4 text-[11px] font-bold text-slate-500">
                        <span>
                          Last Purchase:{' '}
                          <strong className="text-slate-700">
                            {item.summary.lastPurchaseDate
                              ? new Date(item.summary.lastPurchaseDate).toLocaleDateString()
                              : '—'}
                          </strong>
                        </span>
                        <span>
                          Item: <strong className="text-slate-700 uppercase">{item.summary.lastPurchasedItem}</strong>
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-xs font-medium text-slate-700 leading-relaxed">
                        {item.renderedMessage}
                      </div>
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
                      <button
                        onClick={() =>
                          handleManualWaMeSend({
                            dedupKey: item.dedupKey,
                            customerId: item.customer.id,
                            customerName: item.customer.name,
                            customerPhone: item.customer.phone,
                            type: 'MILESTONE',
                            refId: item.milestone.id,
                            refName: item.milestone.name,
                            message: item.renderedMessage,
                            waMeUrl: item.waMeUrl
                          })
                        }
                        className="px-5 py-3.5 bg-emerald-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 shadow-lg hover:bg-emerald-700 transition-all active:scale-95"
                      >
                        <MessageCircle size={15} />
                        Send via WhatsApp
                        <ExternalLink size={12} />
                      </button>

                      {serverStatus?.configured && (
                        <button
                          onClick={() =>
                            handleCloudApiSend({
                              dedupKey: item.dedupKey,
                              customerId: item.customer.id,
                              customerName: item.customer.name,
                              customerPhone: item.customer.phone,
                              formattedPhone: item.formattedPhone,
                              type: 'MILESTONE',
                              refId: item.milestone.id,
                              refName: item.milestone.name,
                              message: item.renderedMessage
                            })
                          }
                          disabled={isSendingKey === item.dedupKey}
                          className="px-5 py-3.5 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 shadow-lg hover:bg-blue-600 transition-all active:scale-95 disabled:opacity-50"
                        >
                          {isSendingKey === item.dedupKey ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Send size={14} />
                          )}
                          Cloud API
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Customer Last Purchase Tracker */}
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex flex-wrap justify-between items-center gap-4">
              <div>
                <h3 className="font-black text-slate-800 uppercase tracking-widest text-xs">
                  Customer Purchase Timeline (Linked to Sales & CRM)
                </h3>
                <p className="text-[11px] font-bold text-slate-400 mt-1">
                  Automatically tracks Last Purchase Date & days elapsed from Sales Invoices
                </p>
              </div>
              <input
                type="text"
                value={timelineSearch}
                onChange={e => setTimelineSearch(e.target.value)}
                placeholder="Search customer or item..."
                className="border-2 border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-bold bg-white outline-none focus:border-blue-500 w-64"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                  <tr>
                    <th className="px-8 py-4">Customer</th>
                    <th className="px-6 py-4">Phone</th>
                    <th className="px-6 py-4">Last Purchase Date</th>
                    <th className="px-6 py-4">Last Item</th>
                    <th className="px-6 py-4 text-right">Days Elapsed</th>
                    <th className="px-8 py-4 text-right">Next Milestone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 text-xs">
                  {customerTimelines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-8 py-12 text-center text-slate-400 font-bold">
                        No customers found. Add customers and sales invoices to begin tracking follow-ups.
                      </td>
                    </tr>
                  ) : (
                    customerTimelines.slice(0, 25).map(summary => {
                      const nextMilestone = data.followUpMilestones
                        .filter(m => m.enabled && summary.daysSincePurchase !== null && m.intervalDays >= summary.daysSincePurchase)
                        .sort((a, b) => a.intervalDays - b.intervalDays)[0];
                      const daysUntilNext =
                        nextMilestone && summary.daysSincePurchase !== null
                          ? nextMilestone.intervalDays - summary.daysSincePurchase
                          : null;

                      return (
                        <tr key={summary.customer.id} className="hover:bg-slate-50/50">
                          <td className="px-8 py-4">
                            <div className="flex items-center gap-2">
                              <span className="font-black text-slate-800 uppercase">{summary.customer.name}</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest ${
                                  summary.customer.source === 'WALKIN'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {summary.customer.source === 'WALKIN' ? 'Walk-in' : 'CRM'}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4 font-bold text-slate-500">{summary.customer.phone || '—'}</td>
                          <td className="px-6 py-4 font-bold text-slate-700">
                            {summary.lastPurchaseDate
                              ? new Date(summary.lastPurchaseDate).toLocaleDateString()
                              : 'No sales yet'}
                          </td>
                          <td className="px-6 py-4 font-bold text-slate-600 uppercase">
                            {summary.lastPurchaseDate ? summary.lastPurchasedItem : '—'}
                          </td>
                          <td className="px-6 py-4 text-right font-black tabular-nums text-slate-900">
                            {summary.daysSincePurchase !== null ? `${summary.daysSincePurchase}d` : '—'}
                          </td>
                          <td className="px-8 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {nextMilestone ? (
                                <span
                                  className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                                    daysUntilNext === 0
                                      ? 'bg-blue-600 text-white'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {daysUntilNext === 0
                                    ? `Due Today (${nextMilestone.name})`
                                    : `In ${daysUntilNext}d (${nextMilestone.intervalDays}d)`}
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-slate-400">—</span>
                              )}
                              {summary.customer.formattedPhone && summary.customer.formattedPhone.length >= 10 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSalesContactSearch(summary.customer.phone);
                                    setSalesContactFilter('ALL');
                                    setActiveTab('SALES_WHATSAPP');
                                  }}
                                  className="p-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white transition-all"
                                  title="Open WhatsApp message composer for this customer"
                                >
                                  <MessageCircle size={14} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: SALES WHATSAPP CONTACTS (NORMAL / WALK-IN & CRM) */}
      {activeTab === 'SALES_WHATSAPP' && (
        <div className="space-y-6">
          {/* Quick Direct WhatsApp Message Composer */}
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm p-8 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                  Direct WhatsApp for Sales Customers
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-1">
                  All normal (walk-in) and CRM customers whose phone number was entered in Sales are listed automatically.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {DIRECT_PRESETS.map(preset => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setDirectTemplate(preset.template);
                      setDirectCampaignTag(preset.label);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
                      directCampaignTag === preset.label
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-400'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="space-y-2 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    WhatsApp Message Template
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {MILESTONE_VARIABLES.map(v => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setDirectTemplate(prev => `${prev} ${v}`.trim())}
                        className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-bold hover:bg-blue-100"
                      >
                        + {v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={directTemplate}
                  onChange={e => setDirectTemplate(e.target.value)}
                  placeholder="Write your WhatsApp message..."
                  className="w-full border-2 border-slate-200 rounded-2xl p-4 text-xs font-medium text-slate-800 outline-none focus:border-emerald-500 bg-slate-50"
                />
              </div>

              <div className="space-y-3 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Message Label (for Log & Anti-Duplicate)
                  </label>
                  <input
                    type="text"
                    value={directCampaignTag}
                    onChange={e => setDirectCampaignTag(e.target.value)}
                    placeholder="e.g., Sales Follow-Up"
                    className="w-full border-2 border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold bg-slate-50 outline-none focus:border-emerald-500"
                  />
                </div>

                {serverStatus?.configured && (
                  <button
                    type="button"
                    disabled={isBroadcastingDirect || salesWhatsAppList.filter(i => !i.sentTodayWithTag).length === 0}
                    onClick={async () => {
                      const pending = salesWhatsAppList.filter(i => !i.sentTodayWithTag);
                      if (pending.length === 0) {
                        showToast('error', 'All visible contacts already received this message today.');
                        return;
                      }
                      setIsBroadcastingDirect(true);
                      const newLogs: MarketingLogEntry[] = [];
                      let sent = 0;
                      let failed = 0;
                      for (const item of pending) {
                        const res = await sendWhatsAppCloudMessage({
                          to: item.formattedPhone,
                          message: item.renderedMessage
                        });
                        newLogs.push({
                          id: Math.random().toString(36).slice(2, 11),
                          dedupKey: item.dedupKey,
                          customerId: item.customer.id,
                          customerName: item.customer.name,
                          customerPhone: item.customer.phone,
                          type: 'DIRECT_WHATSAPP',
                          refId: directCampaignTag.trim() || 'direct',
                          refName: directCampaignTag.trim() || 'Sales Follow-Up',
                          channel: 'WHATSAPP_CLOUD_API',
                          status: res.ok ? 'SENT' : 'FAILED',
                          messagePreview: item.renderedMessage,
                          sentAt: new Date().toISOString(),
                          errorMessage: res.error
                        });
                        if (res.ok) sent++;
                        else failed++;
                      }
                      updateData({ marketingLogs: [...data.marketingLogs, ...newLogs] });
                      setIsBroadcastingDirect(false);
                      if (sent > 0) {
                        showToast('success', `Direct broadcast done: ${sent} sent, ${failed} failed.`);
                      } else {
                        showToast('error', newLogs[0]?.errorMessage || 'Cloud API broadcast failed.');
                      }
                    }}
                    className="w-full py-3.5 bg-slate-900 hover:bg-emerald-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg transition-all disabled:opacity-50"
                  >
                    {isBroadcastingDirect ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Send All Pending ({salesWhatsAppList.filter(i => !i.sentTodayWithTag).length}) via Cloud API
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Filter & Contact List */}
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap bg-white p-1 rounded-xl border border-slate-200">
                {(
                  [
                    { id: 'ALL', label: 'All Contacts' },
                    { id: 'WALKIN', label: `Normal / Walk-in (${walkInContactsCount})` },
                    { id: 'CRM', label: 'CRM Customers' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSalesContactFilter(opt.id)}
                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${
                      salesContactFilter === opt.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={salesContactSearch}
                onChange={e => setSalesContactSearch(e.target.value)}
                placeholder="Search name, phone, area, or item..."
                className="border-2 border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-bold bg-white outline-none focus:border-emerald-500 w-72"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                  <tr>
                    <th className="px-8 py-4">Customer</th>
                    <th className="px-6 py-4">Phone</th>
                    <th className="px-6 py-4">Last Sale & Item</th>
                    <th className="px-6 py-4 text-right">Orders / Spent</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-8 py-4 text-right">WhatsApp Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 text-xs">
                  {salesWhatsAppList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-8 py-14 text-center text-slate-400 font-bold">
                        No sales customers with valid contact numbers found yet. Enter a customer mobile number in Sales to see them here automatically.
                      </td>
                    </tr>
                  ) : (
                    salesWhatsAppList.map(item => (
                      <tr key={item.customer.id} className="hover:bg-slate-50/50">
                        <td className="px-8 py-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-slate-900 uppercase">{item.customer.name}</span>
                            <span
                              className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest ${
                                item.customer.source === 'WALKIN'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {item.customer.source === 'WALKIN' ? 'Walk-in' : 'CRM'}
                            </span>
                          </div>
                          {item.customer.area && (
                            <div className="text-[10px] font-bold text-slate-400 mt-0.5 uppercase">{item.customer.area}</div>
                          )}
                        </td>
                        <td className="px-6 py-4 font-bold text-slate-600 whitespace-nowrap">{item.customer.phone}</td>
                        <td className="px-6 py-4">
                          <div className="font-bold text-slate-800 uppercase">
                            {item.summary.lastPurchaseDate ? item.summary.lastPurchasedItem : 'No sales yet'}
                          </div>
                          {item.summary.lastPurchaseDate && (
                            <div className="text-[10px] font-bold text-slate-400 mt-0.5">
                              {new Date(item.summary.lastPurchaseDate).toLocaleDateString()} ({item.summary.daysSincePurchase}d ago)
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right whitespace-nowrap">
                          <div className="font-black text-slate-800 tabular-nums">{item.customer.totalOrders || 0} bill(s)</div>
                          <div className="text-[10px] font-bold text-slate-400 tabular-nums">
                            ₹{(item.customer.totalSpent || 0).toLocaleString()}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          {item.sentTodayWithTag ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-black uppercase tracking-widest">
                              Sent Today
                            </span>
                          ) : item.lastLog ? (
                            <span className="text-[10px] font-bold text-slate-400">
                              Last: {new Date(item.lastLog.sentAt).toLocaleDateString()}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-400">Not contacted</span>
                          )}
                        </td>
                        <td className="px-8 py-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleManualWaMeSend({
                                  dedupKey: item.dedupKey,
                                  customerId: item.customer.id,
                                  customerName: item.customer.name,
                                  customerPhone: item.customer.phone,
                                  type: 'DIRECT_WHATSAPP',
                                  refId: directCampaignTag.trim() || 'direct',
                                  refName: directCampaignTag.trim() || 'Sales Follow-Up',
                                  message: item.renderedMessage,
                                  waMeUrl: item.waMeUrl
                                })
                              }
                              className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center gap-1.5 shadow hover:bg-emerald-700 transition-all whitespace-nowrap"
                            >
                              <MessageCircle size={13} />
                              WhatsApp
                              <ExternalLink size={11} />
                            </button>

                            {serverStatus?.configured && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCloudApiSend({
                                    dedupKey: item.dedupKey,
                                    customerId: item.customer.id,
                                    customerName: item.customer.name,
                                    customerPhone: item.customer.phone,
                                    formattedPhone: item.formattedPhone,
                                    type: 'DIRECT_WHATSAPP',
                                    refId: directCampaignTag.trim() || 'direct',
                                    refName: directCampaignTag.trim() || 'Sales Follow-Up',
                                    message: item.renderedMessage
                                  })
                                }
                                disabled={isSendingKey === item.dedupKey}
                                className="px-3.5 py-2.5 bg-slate-900 text-white rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center gap-1.5 shadow hover:bg-blue-600 transition-all disabled:opacity-50"
                              >
                                {isSendingKey === item.dedupKey ? (
                                  <Loader2 size={13} className="animate-spin" />
                                ) : (
                                  <Send size={13} />
                                )}
                                API
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DRIP MILESTONES */}
      {activeTab === 'MILESTONES' && (
        <div className="space-y-6">
          <div className="flex flex-wrap justify-between items-center gap-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                Automated Post-Purchase Follow-Up Rules
              </h2>
              <p className="text-xs font-medium text-slate-500">
                Enable or pause intervals, customize WhatsApp templates, or add custom milestones (e.g., 9 months, 12 months).
              </p>
            </div>
            <button
              onClick={() => setShowNewMilestoneModal(true)}
              className="px-6 py-3.5 bg-blue-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 shadow-xl hover:bg-blue-700 transition-all"
            >
              <Plus size={16} /> Add Custom Interval
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {data.followUpMilestones.map(milestone => {
              const isEditing = editingMilestoneId === milestone.id;
              return (
                <div
                  key={milestone.id}
                  className={`bg-white p-8 rounded-[2.5rem] border transition-all shadow-sm space-y-5 ${
                    milestone.enabled ? 'border-slate-200' : 'border-slate-100 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div
                        className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center font-black shrink-0 ${
                          milestone.enabled ? 'bg-blue-600 text-white shadow-lg' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <span className="text-lg leading-none">{milestone.unitValue}</span>
                        <span className="text-[8px] uppercase tracking-widest mt-1">
                          {milestone.unit === 'MONTHS' ? 'MOS' : 'DAYS'}
                        </span>
                      </div>
                      <div>
                        <h3 className="font-black text-slate-900 uppercase text-sm">{milestone.name}</h3>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                          Triggers at Day {milestone.intervalDays} Post-Purchase
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => toggleMilestoneEnabled(milestone.id)}
                        className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 transition-all ${
                          milestone.enabled
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {milestone.enabled ? <Play size={12} /> : <PauseCircle size={12} />}
                        {milestone.enabled ? 'Active' : 'Paused'}
                      </button>

                      {!milestone.isDefault && (
                        <button
                          onClick={() => handleDeleteMilestone(milestone.id)}
                          className="p-2 text-slate-300 hover:text-rose-600 transition-colors"
                          title="Delete Custom Milestone"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="space-y-4 pt-2 border-t border-slate-100">
                      <div className="flex flex-wrap gap-1.5">
                        {MILESTONE_VARIABLES.map(variable => (
                          <button
                            key={variable}
                            type="button"
                            onClick={() => setMilestoneDraftTemplate(prev => `${prev} ${variable}`.trim())}
                            className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-bold hover:bg-blue-100 transition-all"
                          >
                            + {variable}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={4}
                        value={milestoneDraftTemplate}
                        onChange={e => setMilestoneDraftTemplate(e.target.value)}
                        className="w-full border-2 border-slate-200 rounded-2xl p-4 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 bg-slate-50"
                      />
                      <input
                        type="text"
                        value={milestoneDraftWaName}
                        onChange={e => setMilestoneDraftWaName(e.target.value)}
                        placeholder="Optional Meta WhatsApp Template Name (e.g. post_purchase_15d)"
                        className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => setEditingMilestoneId(null)}
                          className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-[10px] font-black uppercase tracking-widest"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => saveMilestoneEdit(milestone.id)}
                          className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-[10px] font-black uppercase tracking-widest"
                        >
                          Save Template
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-2 border-t border-slate-100">
                      <p className="text-xs font-medium text-slate-600 bg-slate-50 p-4 rounded-2xl border border-slate-100 leading-relaxed">
                        {milestone.template}
                      </p>
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold text-slate-400">
                          {milestone.whatsappTemplateName
                            ? `Meta Template: ${milestone.whatsappTemplateName}`
                            : 'Dynamic Text / Banner Message'}
                        </span>
                        <button
                          onClick={() => startEditingMilestone(milestone)}
                          className="text-[10px] font-black text-blue-600 uppercase tracking-widest hover:underline"
                        >
                          Edit Template
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: SEASONAL CAMPAIGNS */}
      {activeTab === 'SEASONAL' && (
        <div className="space-y-8">
          <div className="flex flex-wrap justify-between items-center gap-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                Seasonal Product Advertising Engine
              </h2>
              <p className="text-xs font-medium text-slate-500">
                Target customers by past purchase history, season, and inactivity with promotional banners & personalized offers.
              </p>
            </div>
            <button
              onClick={openNewCampaignComposer}
              className="px-6 py-3.5 bg-blue-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 shadow-xl hover:bg-blue-700 transition-all"
            >
              <Plus size={16} /> Create Seasonal Campaign
            </button>
          </div>

          {/* Seasonal Campaign Delivery Success Rates (Recharts Visual Breakdown) */}
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
                  <BarChart3 size={20} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 uppercase tracking-widest text-xs">
                    Seasonal Campaign Delivery Success Rates
                  </h3>
                  <p className="text-[11px] font-bold text-slate-400 mt-0.5">
                    Per-campaign delivery success rate, channel mix & pending audience breakdown
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="px-4 py-2 rounded-2xl bg-emerald-50 border border-emerald-100 text-right">
                  <span className="block text-[9px] font-black uppercase tracking-widest text-emerald-600">
                    Overall Success Rate
                  </span>
                  <span className="text-lg font-black text-emerald-700 tabular-nums">
                    {seasonalDeliveryAnalytics.overallSuccessRate}%
                  </span>
                </div>
                <div className="px-4 py-2 rounded-2xl bg-slate-50 border border-slate-200 text-right">
                  <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400">
                    Delivered / Attempts
                  </span>
                  <span className="text-lg font-black text-slate-800 tabular-nums">
                    {seasonalDeliveryAnalytics.totalDelivered} / {seasonalDeliveryAnalytics.totalAttempts}
                  </span>
                </div>
              </div>
            </div>

            {data.seasonalCampaigns.length === 0 ? (
              <div className="h-44 rounded-3xl bg-slate-50 border border-slate-100 flex flex-col items-center justify-center text-center p-6">
                <BarChart3 size={28} className="text-slate-300 mb-2" />
                <p className="text-xs font-black uppercase text-slate-500">No Campaign Analytics Yet</p>
                <p className="text-[11px] font-medium text-slate-400 mt-1">
                  Create a seasonal campaign to visualize delivery success rates and channel distribution.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-center">
                <div className="lg:col-span-2 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={seasonalDeliveryAnalytics.perCampaign}
                      margin={{ top: 10, right: 16, left: -10, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }}
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '16px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.1)',
                          fontSize: '12px',
                          fontWeight: 700
                        }}
                        formatter={(value: any, name: any) => {
                          if (name === 'Success Rate (%)') return [`${value}%`, name];
                          return [value, name];
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 700 }} />
                      <Bar dataKey="delivered" name="Delivered" stackId="a" fill="#059669" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="failed" name="Failed" stackId="a" fill="#e11d48" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="pending" name="Pending" stackId="a" fill="#cbd5e1" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="lg:col-span-1 space-y-4">
                  <div className="h-56 w-full">
                    {seasonalDeliveryAnalytics.statusDistribution.length === 0 ? (
                      <div className="h-full rounded-3xl bg-slate-50 border border-slate-100 flex items-center justify-center text-xs font-bold text-slate-400">
                        No targeted recipients yet
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={seasonalDeliveryAnalytics.statusDistribution}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={76}
                            paddingAngle={3}
                          >
                            {seasonalDeliveryAnalytics.statusDistribution.map((entry, idx) => (
                              <Cell key={idx} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              borderRadius: '14px',
                              border: '1px solid #e2e8f0',
                              fontSize: '11px',
                              fontWeight: 700
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: '10px', fontWeight: 700 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                  </div>

                  <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                    {seasonalDeliveryAnalytics.perCampaign.map(item => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-[11px] font-bold bg-slate-50 px-3 py-2 rounded-xl border border-slate-100"
                      >
                        <span className="truncate text-slate-700 pr-2">{item.fullName}</span>
                        <span
                          className={`shrink-0 font-black tabular-nums ${
                            item.successRate >= 80
                              ? 'text-emerald-600'
                              : item.delivered + item.failed > 0
                              ? 'text-amber-600'
                              : 'text-slate-400'
                          }`}
                        >
                          {item.delivered + item.failed > 0 ? `${item.successRate}% success` : `${item.pending} queued`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
            {/* Campaigns List */}
            <div className="xl:col-span-1 space-y-4">
              {data.seasonalCampaigns.length === 0 ? (
                <div className="bg-white p-10 rounded-[2.5rem] border border-slate-200 text-center space-y-4">
                  <Sparkles className="mx-auto text-amber-500" size={32} />
                  <p className="text-xs font-black uppercase text-slate-700">No Seasonal Campaigns Yet</p>
                  <p className="text-xs text-slate-500">
                    Create a Summer, Winter, Monsoon, Diwali, or Wedding Season campaign to target past customers.
                  </p>
                </div>
              ) : (
                data.seasonalCampaigns.map(camp => {
                  const seasonMeta = SEASON_OPTIONS.find(s => s.id === camp.season) || SEASON_OPTIONS[5];
                  const SeasonIcon = seasonMeta.icon;
                  const isSelected = selectedCampaign?.id === camp.id;
                  return (
                    <div
                      key={camp.id}
                      onClick={() => setSelectedCampaignId(camp.id)}
                      className={`p-6 rounded-[2rem] border cursor-pointer transition-all space-y-3 bg-white ${
                        isSelected
                          ? 'border-blue-600 ring-4 ring-blue-50 shadow-md'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border inline-flex items-center gap-1.5 ${seasonMeta.badgeClass}`}
                        >
                          <SeasonIcon size={12} />
                          {camp.season === 'CUSTOM' && camp.customSeasonLabel
                            ? camp.customSeasonLabel
                            : seasonMeta.label}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-widest ${
                            camp.status === 'COMPLETED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : camp.status === 'SCHEDULED'
                              ? 'bg-blue-50 text-blue-700'
                              : camp.status === 'ACTIVE'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {camp.status}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-black text-slate-900 text-sm uppercase">{camp.title}</h3>
                        <p className="text-xs font-bold text-slate-500 mt-0.5">
                          Product: {camp.productName} {camp.seasonalOffer ? `• ${camp.seasonalOffer}` : ''}
                        </p>
                      </div>

                      {camp.scheduledDate && camp.status === 'SCHEDULED' && (
                        <p className="text-[10px] font-bold text-blue-600 flex items-center gap-1.5">
                          <Calendar size={12} /> Scheduled: {camp.scheduledDate}
                        </p>
                      )}

                      <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            openEditCampaignComposer(camp);
                          }}
                          className="text-[10px] font-black text-blue-600 uppercase tracking-widest hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleDeleteCampaign(camp.id);
                          }}
                          className="text-[10px] font-black text-rose-500 uppercase tracking-widest hover:underline"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Selected Campaign Audience & Execution Panel */}
            <div className="xl:col-span-2">
              {selectedCampaign ? (
                <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-8 border-b border-slate-100 bg-slate-50/50 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                          {selectedCampaign.title}
                        </h3>
                        <p className="text-xs font-bold text-slate-500 mt-1">
                          Targeted Audience: {selectedCampaignTargets.length} customer(s) •{' '}
                          {selectedCampaignTargets.filter(t => !t.alreadySent).length} pending •{' '}
                          {selectedCampaignTargets.filter(t => t.alreadySent).length} already sent
                        </p>
                      </div>

                      {serverStatus?.configured && (
                        <button
                          onClick={() => handleBroadcastCampaignCloudApi(selectedCampaign)}
                          disabled={
                            isRunningScheduler ||
                            selectedCampaignTargets.filter(t => !t.alreadySent).length === 0
                          }
                          className="px-6 py-3.5 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 shadow-xl hover:bg-blue-600 transition-all disabled:opacity-50"
                        >
                          {isRunningScheduler ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : (
                            <Send size={15} />
                          )}
                          Broadcast All Pending (Cloud API)
                        </button>
                      )}
                    </div>

                    {selectedCampaign.bannerImage && (
                      <div className="rounded-2xl overflow-hidden border border-slate-200 max-h-48 bg-slate-100 flex items-center justify-center">
                        <img
                          src={selectedCampaign.bannerImage}
                          alt={selectedCampaign.title}
                          className="max-h-48 w-auto object-contain"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-widest text-slate-500">
                      <span className="px-3 py-1 bg-white rounded-xl border border-slate-200">
                        Filter: {selectedCampaign.targetFilter.purchaseMatchMode.replace(/_/g, ' ')}
                      </span>
                      {selectedCampaign.targetFilter.keywordOrCategory && (
                        <span className="px-3 py-1 bg-white rounded-xl border border-slate-200">
                          Match: {selectedCampaign.targetFilter.keywordOrCategory}
                        </span>
                      )}
                      {selectedCampaign.targetFilter.minInactiveMonths ? (
                        <span className="px-3 py-1 bg-white rounded-xl border border-slate-200">
                          Inactive: {selectedCampaign.targetFilter.minInactiveMonths}+ Months
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
                    {selectedCampaignTargets.length === 0 ? (
                      <div className="p-12 text-center text-slate-400 text-xs font-bold">
                        No customers match this campaign's targeting filters yet. Adjust the filters or add customer sales records.
                      </div>
                    ) : (
                      selectedCampaignTargets.map(target => (
                        <div
                          key={target.dedupKey}
                          className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/50"
                        >
                          <div className="space-y-1.5 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-black text-slate-900 uppercase">
                                {target.customer.name}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest ${
                                  target.customer.source === 'WALKIN'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {target.customer.source === 'WALKIN' ? 'Walk-in' : 'CRM'}
                              </span>
                              <span className="text-xs font-bold text-slate-400">{target.customer.phone}</span>
                              {target.alreadySent && (
                                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-black uppercase tracking-widest">
                                  Already Sent
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-bold text-slate-500">
                              Last Item: {target.summary.lastPurchasedItem} •{' '}
                              {target.summary.monthsSincePurchase !== null
                                ? `${target.summary.monthsSincePurchase} mo ago`
                                : 'No prior sales'}
                            </p>
                            <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                              {target.renderedMessage}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {target.alreadySent ? (
                              <span className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-400 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5">
                                <CheckCheck size={14} /> Sent
                              </span>
                            ) : (
                              <>
                                <button
                                  onClick={() =>
                                    handleManualWaMeSend({
                                      dedupKey: target.dedupKey,
                                      customerId: target.customer.id,
                                      customerName: target.customer.name,
                                      customerPhone: target.customer.phone,
                                      type: 'SEASONAL_CAMPAIGN',
                                      refId: selectedCampaign.id,
                                      refName: selectedCampaign.title,
                                      message: target.renderedMessage,
                                      waMeUrl: target.waMeUrl
                                    })
                                  }
                                  className="px-4 py-3 bg-emerald-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center gap-1.5 shadow hover:bg-emerald-700 transition-all"
                                >
                                  <MessageCircle size={14} />
                                  Send via WhatsApp
                                </button>

                                {serverStatus?.configured && (
                                  <button
                                    onClick={() =>
                                      handleCloudApiSend({
                                        dedupKey: target.dedupKey,
                                        customerId: target.customer.id,
                                        customerName: target.customer.name,
                                        customerPhone: target.customer.phone,
                                        formattedPhone: target.formattedPhone,
                                        type: 'SEASONAL_CAMPAIGN',
                                        refId: selectedCampaign.id,
                                        refName: selectedCampaign.title,
                                        message: target.renderedMessage,
                                        bannerImage: selectedCampaign.bannerImage
                                      })
                                    }
                                    disabled={isSendingKey === target.dedupKey}
                                    className="px-4 py-3 bg-slate-900 text-white rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center gap-1.5 shadow hover:bg-blue-600 transition-all disabled:opacity-50"
                                  >
                                    {isSendingKey === target.dedupKey ? (
                                      <Loader2 size={14} className="animate-spin" />
                                    ) : (
                                      <Send size={14} />
                                    )}
                                    Cloud API
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-white p-16 rounded-[2.5rem] border border-slate-200 text-center text-slate-400 text-xs font-bold">
                  Select or create a seasonal campaign to preview targeted customers and send broadcasts.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: LOGS & CRON SCHEDULER */}
      {activeTab === 'LOGS' && (
        <div className="space-y-8">
          {/* Scheduler Configuration Card */}
          <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-slate-900 text-white rounded-2xl">
                  <Settings2 size={20} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 uppercase tracking-widest text-xs">
                    Background Daily Scheduler & WhatsApp Cloud API
                  </h3>
                  <p className="text-[11px] font-bold text-slate-400 mt-0.5">
                    Server Cron: {serverStatus?.cronSchedule || '09:00 AM Daily'} • Last Check:{' '}
                    {serverStatus?.lastCronRunAt
                      ? new Date(serverStatus.lastCronRunAt).toLocaleString()
                      : 'Not run yet'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div
                  onClick={() =>
                    updateData({
                      marketingSettings: {
                        ...data.marketingSettings,
                        autoRunDaily: !data.marketingSettings?.autoRunDaily
                      }
                    })
                  }
                  className={`p-5 rounded-2xl border-2 cursor-pointer flex items-center justify-between transition-all ${
                    data.marketingSettings?.autoRunDaily
                      ? 'border-emerald-500 bg-emerald-50/50'
                      : 'border-slate-100 bg-slate-50'
                  }`}
                >
                  <div>
                    <p className="text-xs font-black uppercase text-slate-800">Auto-Run Daily Cron</p>
                    <p className="text-[10px] font-bold text-slate-500 mt-0.5">
                      Dispatch due milestones & scheduled ads at 9:00 AM
                    </p>
                  </div>
                  <div
                    className={`w-11 h-6 rounded-full relative transition-colors ${
                      data.marketingSettings?.autoRunDaily ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${
                        data.marketingSettings?.autoRunDaily ? 'translate-x-5' : ''
                      }`}
                    />
                  </div>
                </div>

                <div className="p-5 rounded-2xl border-2 border-slate-100 bg-slate-50 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-black uppercase text-slate-800">Default Country Code</p>
                    <p className="text-[10px] font-bold text-slate-500 mt-0.5">For 10-digit WhatsApp numbers</p>
                  </div>
                  <input
                    type="text"
                    value={data.marketingSettings?.defaultCountryCode || '91'}
                    onChange={e =>
                      updateData({
                        marketingSettings: {
                          ...data.marketingSettings,
                          defaultCountryCode: e.target.value.replace(/\D/g, '').slice(0, 4)
                        }
                      })
                    }
                    className="w-20 text-center bg-white border-2 border-slate-200 rounded-xl py-2 font-black text-sm outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            <div className="p-6 rounded-3xl bg-slate-900 text-white flex flex-col justify-between space-y-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Cloud API Environment Status
                </p>
                <p className="text-sm font-black mt-2">
                  {serverStatus?.configured
                    ? 'WhatsApp Business Cloud API Connected'
                    : 'Manual wa.me Mode Active'}
                </p>
                <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">
                  {serverStatus?.configured
                    ? `Meta Graph API ${serverStatus.apiVersion} is configured securely on the server.`
                    : 'Configure WHATSAPP_CLOUD_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in server environment variables to enable automated background Cloud API dispatch.'}
                </p>
              </div>
              <button
                onClick={handleRunDailySchedulerNow}
                disabled={isRunningScheduler}
                className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-black text-[10px] uppercase tracking-widest transition-all"
              >
                {isRunningScheduler ? 'Running Scheduler...' : 'Trigger Daily Check Now'}
              </button>
            </div>
          </div>

          {/* Per-Customer Execution Log */}
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex flex-wrap justify-between items-center gap-4">
              <div>
                <h3 className="font-black text-slate-800 uppercase tracking-widest text-xs">
                  Customer Dispatch Audit Log (Zero-Duplicate Guarantee)
                </h3>
                <p className="text-[11px] font-bold text-slate-400 mt-1">
                  Every milestone & seasonal ad sent is logged per customer so it is never sent twice.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex bg-white p-1 rounded-xl border border-slate-200">
                  {(['ALL', 'MILESTONE', 'SEASONAL_CAMPAIGN', 'DIRECT_WHATSAPP'] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => setLogFilterType(f)}
                      className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest ${
                        logFilterType === f ? 'bg-slate-900 text-white' : 'text-slate-500'
                      }`}
                    >
                      {f === 'ALL'
                        ? 'All'
                        : f === 'MILESTONE'
                        ? 'Milestones'
                        : f === 'SEASONAL_CAMPAIGN'
                        ? 'Seasonal'
                        : 'Direct'}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={logSearch}
                  onChange={e => setLogSearch(e.target.value)}
                  placeholder="Search log..."
                  className="border-2 border-slate-200 rounded-xl px-4 py-2 text-xs font-bold bg-white outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                  <tr>
                    <th className="px-8 py-4">Sent At</th>
                    <th className="px-6 py-4">Customer</th>
                    <th className="px-6 py-4">Type</th>
                    <th className="px-6 py-4">Rule / Campaign</th>
                    <th className="px-6 py-4">Channel</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-8 py-4">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 text-xs">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-8 py-12 text-center text-slate-400 font-bold">
                        No follow-ups or seasonal campaigns have been sent yet.
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50/50">
                        <td className="px-8 py-4 text-slate-500 font-bold whitespace-nowrap">
                          {new Date(log.sentAt).toLocaleString()}
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-black text-slate-800 uppercase">{log.customerName}</div>
                          <div className="text-[10px] text-slate-400 font-bold">{log.customerPhone}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest ${
                              log.type === 'MILESTONE'
                                ? 'bg-blue-50 text-blue-700'
                                : log.type === 'DIRECT_WHATSAPP'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {log.type === 'MILESTONE'
                              ? 'Drip'
                              : log.type === 'DIRECT_WHATSAPP'
                              ? 'Direct'
                              : 'Seasonal'}
                          </span>
                        </td>
                        <td className="px-6 py-4 font-bold text-slate-700">{log.refName}</td>
                        <td className="px-6 py-4 text-[10px] font-black uppercase text-slate-500">
                          {log.channel === 'WHATSAPP_CLOUD_API' ? 'Cloud API' : 'wa.me Link'}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest ${
                              log.status === 'SENT'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {log.status}
                          </span>
                          {log.errorMessage && (
                            <p className="text-[10px] text-rose-500 mt-1 max-w-xs">{log.errorMessage}</p>
                          )}
                        </td>
                        <td className="px-8 py-4 text-slate-500 max-w-xs truncate" title={log.messagePreview}>
                          {log.messagePreview}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD CUSTOM MILESTONE */}
      {showNewMilestoneModal && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4">
          <div className="bg-white rounded-[3rem] w-full max-w-lg shadow-2xl overflow-hidden animate-in zoom-in border border-white/20">
            <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-blue-600 text-white rounded-2xl shadow-lg">
                  <Clock size={22} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 uppercase tracking-tight text-lg">
                    New Custom Milestone
                  </h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    e.g., 9 Months, 12 Months, or Custom Days
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowNewMilestoneModal(false)}
                className="p-2 text-slate-400 hover:bg-white rounded-full"
              >
                <X size={22} />
              </button>
            </div>

            <div className="p-8 space-y-5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setNewMilestoneForm(prev => ({
                      ...prev,
                      name: '9-Month Upgrade Check-In',
                      unit: 'MONTHS',
                      unitValue: 9
                    }))
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[10px] font-black uppercase tracking-widest hover:bg-blue-50 hover:text-blue-700"
                >
                  Preset: 9 Months
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setNewMilestoneForm(prev => ({
                      ...prev,
                      name: '12-Month Annual Renewal',
                      unit: 'MONTHS',
                      unitValue: 12
                    }))
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[10px] font-black uppercase tracking-widest hover:bg-blue-50 hover:text-blue-700"
                >
                  Preset: 12 Months
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Milestone Name
                </label>
                <input
                  type="text"
                  value={newMilestoneForm.name}
                  onChange={e => setNewMilestoneForm({ ...newMilestoneForm, name: e.target.value })}
                  className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Interval Value
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newMilestoneForm.unitValue}
                    onChange={e =>
                      setNewMilestoneForm({ ...newMilestoneForm, unitValue: Math.max(1, Number(e.target.value)) })
                    }
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-black bg-slate-50 outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Unit</label>
                  <select
                    value={newMilestoneForm.unit}
                    onChange={e =>
                      setNewMilestoneForm({
                        ...newMilestoneForm,
                        unit: e.target.value as 'DAYS' | 'MONTHS'
                      })
                    }
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                  >
                    <option value="DAYS">Days</option>
                    <option value="MONTHS">Months (30d/mo)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Message Template
                </label>
                <div className="flex flex-wrap gap-1.5 pb-1">
                  {MILESTONE_VARIABLES.map(v => (
                    <button
                      key={v}
                      type="button"
                      onClick={() =>
                        setNewMilestoneForm(prev => ({ ...prev, template: `${prev.template} ${v}`.trim() }))
                      }
                      className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-bold"
                    >
                      + {v}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={4}
                  value={newMilestoneForm.template}
                  onChange={e => setNewMilestoneForm({ ...newMilestoneForm, template: e.target.value })}
                  className="w-full border-2 border-slate-100 rounded-2xl p-4 text-xs font-medium bg-slate-50 outline-none focus:border-blue-500"
                />
              </div>

              <button
                onClick={handleCreateCustomMilestone}
                className="w-full py-4 bg-slate-900 text-white font-black rounded-2xl uppercase tracking-widest text-xs hover:bg-blue-600 transition-all shadow-xl"
              >
                Save Follow-Up Milestone
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SEASONAL CAMPAIGN COMPOSER */}
      {showCampaignComposer && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4">
          <div className="bg-white rounded-[3rem] w-full max-w-4xl shadow-2xl overflow-hidden animate-in zoom-in border border-white/20 flex flex-col max-h-[90vh]">
            <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-amber-500 text-white rounded-2xl shadow-lg">
                  <Sparkles size={22} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 uppercase tracking-tight text-xl">
                    {editingCampaignId ? 'Edit Seasonal Campaign' : 'Seasonal Campaign Composer'}
                  </h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    Smart Purchase History Targeting • {composerPreviewTargets.length} Customer(s) Matched
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCampaignComposer(false)}
                className="p-2 text-slate-400 hover:bg-white rounded-full"
              >
                <X size={24} />
              </button>
            </div>

            <div className="p-8 overflow-y-auto space-y-8 flex-1">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Campaign Title *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Summer Cooling Upgrade 2026"
                    value={campaignForm.title}
                    onChange={e => setCampaignForm({ ...campaignForm, title: e.target.value })}
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Season Tag
                  </label>
                  <select
                    value={campaignForm.season}
                    onChange={e => setCampaignForm({ ...campaignForm, season: e.target.value as SeasonTag })}
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                  >
                    {SEASON_OPTIONS.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                {campaignForm.season === 'CUSTOM' && (
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      Custom Season Label
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., Harvest / Year-End Clearance"
                      value={campaignForm.customSeasonLabel}
                      onChange={e => setCampaignForm({ ...campaignForm, customSeasonLabel: e.target.value })}
                      className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Featured Seasonal Product *
                  </label>
                  <input
                    list="seasonal-products-list"
                    placeholder="Select or type product..."
                    value={campaignForm.productName}
                    onChange={e => {
                      const val = e.target.value;
                      const prod = data.products.find(p => p.name === val);
                      setCampaignForm({
                        ...campaignForm,
                        productName: val,
                        productId: prod?.id || ''
                      });
                    }}
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                  />
                  <datalist id="seasonal-products-list">
                    {data.products.map(p => (
                      <option key={p.id} value={p.name} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Seasonal Offer Text
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Flat 15% Off + Free Installation"
                    value={campaignForm.seasonalOffer}
                    onChange={e => setCampaignForm({ ...campaignForm, seasonalOffer: e.target.value })}
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Smart Targeting Filters */}
              <div className="p-6 rounded-3xl bg-slate-50 border border-slate-200 space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Filter size={16} className="text-blue-600" />
                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-800">
                      Smart Targeting Filters
                    </h4>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-blue-600 text-white text-[10px] font-black uppercase tracking-widest">
                    {composerPreviewTargets.length} Matched Customers
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      Purchase History Rule
                    </label>
                    <select
                      value={campaignForm.targetFilter.purchaseMatchMode}
                      onChange={e =>
                        setCampaignForm({
                          ...campaignForm,
                          targetFilter: {
                            ...campaignForm.targetFilter,
                            purchaseMatchMode: e.target.value as CampaignTargetFilter['purchaseMatchMode']
                          }
                        })
                      }
                      className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none focus:border-blue-500"
                    >
                      <option value="ALL">All Customers</option>
                      <option value="BOUGHT_MATCHING">Bought Matching Product/Category</option>
                      <option value="NOT_BOUGHT_MATCHING">Have NOT Bought Product/Category</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      Category / Keyword Filter
                    </label>
                    <input
                      type="text"
                      list="campaign-categories-list"
                      disabled={campaignForm.targetFilter.purchaseMatchMode === 'ALL'}
                      placeholder="e.g., Cooling, Heater, Valves"
                      value={campaignForm.targetFilter.keywordOrCategory || ''}
                      onChange={e =>
                        setCampaignForm({
                          ...campaignForm,
                          targetFilter: {
                            ...campaignForm.targetFilter,
                            keywordOrCategory: e.target.value
                          }
                        })
                      }
                      className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none focus:border-blue-500 disabled:opacity-50"
                    />
                    <datalist id="campaign-categories-list">
                      {data.productCategories.map(cat => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      Time Elapsed Since Last Purchase
                    </label>
                    <select
                      value={campaignForm.targetFilter.minInactiveMonths || 0}
                      onChange={e =>
                        setCampaignForm({
                          ...campaignForm,
                          targetFilter: {
                            ...campaignForm.targetFilter,
                            minInactiveMonths: Number(e.target.value)
                          }
                        })
                      }
                      className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none focus:border-blue-500"
                    >
                      <option value={0}>Any Time</option>
                      <option value={1}>Inactive 1+ Month</option>
                      <option value={3}>Inactive 3+ Months</option>
                      <option value={6}>Inactive 6+ Months</option>
                      <option value={9}>Inactive 9+ Months</option>
                      <option value={12}>Inactive 12+ Months</option>
                    </select>
                  </div>
                </div>

                {campaignForm.targetFilter.purchaseMatchMode === 'BOUGHT_MATCHING' && (
                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(campaignForm.targetFilter.boughtInSeasonOnly)}
                      onChange={e =>
                        setCampaignForm({
                          ...campaignForm,
                          targetFilter: {
                            ...campaignForm.targetFilter,
                            boughtInSeasonOnly: e.target.checked
                          }
                        })
                      }
                      className="w-4 h-4 rounded accent-blue-600"
                    />
                    Only customers who purchased during this season's months (e.g., last Summer / Winter)
                  </label>
                )}
              </div>

              {/* Banner Upload + Message Composer */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Promotional Banner Image (Optional)
                  </label>
                  <div className="border-2 border-dashed border-slate-200 rounded-2xl p-5 bg-slate-50 flex flex-col items-center justify-center gap-3 text-center min-h-[170px]">
                    {campaignForm.bannerImage ? (
                      <div className="relative w-full">
                        <img
                          src={campaignForm.bannerImage}
                          alt="Campaign Banner Preview"
                          className="max-h-36 mx-auto rounded-xl object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => setCampaignForm({ ...campaignForm, bannerImage: '' })}
                          className="mt-2 text-[10px] font-black text-rose-600 uppercase tracking-widest hover:underline"
                        >
                          Remove Banner
                        </button>
                      </div>
                    ) : (
                      <>
                        <ImageIcon size={28} className="text-slate-300" />
                        <p className="text-[11px] font-bold text-slate-500">
                          Upload PNG / JPG / WEBP (Max 1.5 MB)
                        </p>
                        <label className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest cursor-pointer hover:border-blue-500 transition-all flex items-center gap-1.5">
                          <Upload size={13} /> Choose Image
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleBannerUpload}
                            className="hidden"
                          />
                        </label>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Message Template & Variables
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {CAMPAIGN_VARIABLES.map(v => (
                      <button
                        key={v}
                        type="button"
                        onClick={() =>
                          setCampaignForm(prev => ({
                            ...prev,
                            messageTemplate: `${prev.messageTemplate} ${v}`.trim()
                          }))
                        }
                        className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-bold hover:bg-blue-100"
                      >
                        + {v}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={5}
                    value={campaignForm.messageTemplate}
                    onChange={e => setCampaignForm({ ...campaignForm, messageTemplate: e.target.value })}
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 text-xs font-medium bg-slate-50 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Schedule Broadcast Date (for Automated Daily Cron)
                </label>
                <input
                  type="date"
                  value={campaignForm.scheduledDate}
                  onChange={e => setCampaignForm({ ...campaignForm, scheduledDate: e.target.value })}
                  className="border-2 border-slate-100 rounded-2xl px-4 py-3 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => handleSaveCampaign('DRAFT')}
                className="px-6 py-3.5 rounded-2xl bg-white border border-slate-200 text-slate-700 font-black text-[10px] uppercase tracking-widest hover:bg-slate-100"
              >
                Save Draft
              </button>
              <button
                type="button"
                onClick={() => handleSaveCampaign('SCHEDULED')}
                className="px-6 py-3.5 rounded-2xl bg-blue-600 text-white font-black text-[10px] uppercase tracking-widest hover:bg-blue-700 shadow-lg"
              >
                Schedule Campaign
              </button>
              <button
                type="button"
                onClick={() => handleSaveCampaign('ACTIVE')}
                className="px-6 py-3.5 rounded-2xl bg-slate-900 text-white font-black text-[10px] uppercase tracking-widest hover:bg-emerald-600 shadow-lg"
              >
                Activate & Open Broadcast
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MarketingAutomation;
