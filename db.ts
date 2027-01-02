
import { AppData, CompanyProfile, AuthState, FollowUpMilestone, MarketingAutomationSettings, Invoice } from './types';

const STORAGE_KEY = 'usha_sales_corp_data';
const LOCAL_BACKUPS_KEY = 'usha_sales_corp_local_backups';
const AUTO_BACKUP_SETTINGS_KEY = 'usha_sales_corp_auto_backup_settings';

export interface AutoBackupSettings {
  enabled: boolean;
  maxDailyBackups: number;
  lastRunDate?: string;
}

export interface LocalBackupEntry {
  id: string;
  label: string;
  createdAt: string;
  source: 'MANUAL' | 'IMPORTED' | 'AUTO_SAFETY' | 'AUTO_DAILY';
  sizeBytes: number;
  counts: {
    invoices: number;
    customers: number;
    products: number;
    transactions: number;
  };
  data: AppData;
}

const getBridge = () => (window as any).pywebview?.api;

const defaultProfile: CompanyProfile = {
  name: 'USHA SALES CORP',
  address: '123 Business Hub, Industrial Area, Mumbai, Maharashtra',
  phone: '+91 98765 43210',
  gstin: '27AAAAA0000A1Z5',
  email: 'contact@ushasales.com',
  currency: 'INR',
  apiKey: 'AIzaSyAx1Ioi2786grsi8kmhCUAMfVJNYLyOwD8',
  tagline: 'Authorized Distributors & Stockists',
  bankDetails: {
    bankName: 'HDFC Bank',
    accNo: '502000XXXXXX',
    ifsc: 'HDFC0000123',
    branch: 'Mumbai Main'
  }
};

const defaultAuth: AuthState = {
  isEnabled: false
};

const defaultCategories = [
  "Steel Products",
  "Industrial Valves",
  "Pipes & Fittings",
  "Electrical Supplies",
  "Hardware & Tools",
  "Safety Equipment",
  "Consumables",
  "Others"
];

export const defaultMilestones: FollowUpMilestone[] = [
  {
    id: 'ms_15d',
    name: '15-Day Usage Check-In',
    unit: 'DAYS',
    unitValue: 15,
    intervalDays: 15,
    enabled: true,
    isDefault: true,
    template: 'Hi {{CustomerName}}, hope you are enjoying your {{LastPurchasedItem}} from {{CompanyName}}! Need any usage tips or setup assistance? Reply here and we will be happy to help.'
  },
  {
    id: 'ms_30d',
    name: '30-Day Warranty & Accessories',
    unit: 'DAYS',
    unitValue: 30,
    intervalDays: 30,
    enabled: true,
    isDefault: true,
    template: 'Hello {{CustomerName}}, it has been 30 days since you purchased {{LastPurchasedItem}}. Register your warranty and ask us about compatible accessories or spares with exclusive customer pricing!'
  },
  {
    id: 'ms_3m',
    name: '3-Month Service & Referral',
    unit: 'MONTHS',
    unitValue: 3,
    intervalDays: 90,
    enabled: true,
    isDefault: true,
    template: 'Hi {{CustomerName}}, your {{LastPurchasedItem}} is 3 months old! Time for a quick performance/maintenance check. Refer a friend to {{CompanyName}} and unlock special loyalty rewards.'
  },
  {
    id: 'ms_6m',
    name: '6-Month Repeat Purchase Nudge',
    unit: 'MONTHS',
    unitValue: 6,
    intervalDays: 180,
    enabled: true,
    isDefault: true,
    template: 'Namaste {{CustomerName}}, it has been {{MonthsSincePurchase}} months since your last order ({{LastPurchasedItem}}) with {{CompanyName}}. Check out our latest arrivals and returning customer offers!'
  }
];

export const defaultMarketingSettings: MarketingAutomationSettings = {
  autoRunDaily: false,
  dailyRunHour: 9,
  defaultCountryCode: '91'
};

const initialData: AppData = {
  auth: defaultAuth,
  companyProfile: defaultProfile,
  products: [],
  customers: [],
  suppliers: [],
  others: [],
  invoices: [],
  transactions: [],
  inquiries: [],
  opportunities: [],
  walkInRecords: [],
  productCategories: defaultCategories,
  budgetGoals: [],
  plannedTasks: [],
  dailyNotes: [],
  projects: [],
  attendance: [],
  followUpMilestones: defaultMilestones,
  seasonalCampaigns: [],
  marketingLogs: [],
  marketingSettings: defaultMarketingSettings,
  pdcEntries: []
};

export const loadData = (): AppData => {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return initialData;
  try {
    const parsed = JSON.parse(stored);
    return sanitizeData(parsed);
  } catch (e) {
    return initialData;
  }
};

export const sanitizeData = (parsed: any): AppData => {
    if (!parsed.auth) parsed.auth = defaultAuth;
    if (!parsed.companyProfile) parsed.companyProfile = defaultProfile;
    if (!parsed.companyProfile.bankDetails) parsed.companyProfile.bankDetails = defaultProfile.bankDetails;
    if (!parsed.companyProfile.tagline) parsed.companyProfile.tagline = defaultProfile.tagline;
    if (!parsed.walkInRecords) parsed.walkInRecords = [];
    if (!parsed.others) parsed.others = [];
    if (!parsed.products) parsed.products = [];
    if (!parsed.customers) parsed.customers = [];
    if (!parsed.invoices) parsed.invoices = [];
    if (!parsed.opportunities) parsed.opportunities = [];
    if (!parsed.budgetGoals) parsed.budgetGoals = [];
    if (!parsed.plannedTasks) parsed.plannedTasks = [];
    if (!parsed.dailyNotes) parsed.dailyNotes = [];
    if (!parsed.projects) parsed.projects = [];
    if (!parsed.attendance) parsed.attendance = [];
    if (!parsed.followUpMilestones || parsed.followUpMilestones.length === 0) parsed.followUpMilestones = defaultMilestones;
    if (!parsed.seasonalCampaigns) parsed.seasonalCampaigns = [];
    if (!parsed.marketingLogs) parsed.marketingLogs = [];
    if (!parsed.marketingSettings) parsed.marketingSettings = defaultMarketingSettings;
    if (!Array.isArray(parsed.pdcEntries)) parsed.pdcEntries = [];
    
    // Ensure products have a lastRestockedDate for ageing analysis
    parsed.products = parsed.products.map((p: any) => ({
      ...p,
      lastRestockedDate: p.lastRestockedDate || new Date().toISOString()
    }));

    // Hydrate customer lastPurchaseDate & lastPurchasedItem from sales invoices
    const salesByCustomer = new Map<string, Invoice>();
    parsed.invoices
      .filter((inv: Invoice) => inv.type === 'SALE' && inv.partyId && inv.partyId !== 'WALKIN')
      .forEach((inv: Invoice) => {
        const existing = salesByCustomer.get(inv.partyId);
        if (!existing || new Date(inv.date).getTime() >= new Date(existing.date).getTime()) {
          salesByCustomer.set(inv.partyId, inv);
        }
      });

    parsed.customers = parsed.customers.map((c: any) => {
      const latestSale = salesByCustomer.get(c.id);
      if (!latestSale) return c;
      const latestItem = latestSale.items?.[0]?.productName || c.lastPurchasedItem;
      const shouldUpdate = !c.lastPurchaseDate || new Date(latestSale.date).getTime() > new Date(c.lastPurchaseDate).getTime();
      return {
        ...c,
        lastPurchaseDate: shouldUpdate ? latestSale.date : c.lastPurchaseDate,
        lastPurchasedItem: shouldUpdate ? latestItem : (c.lastPurchasedItem || latestItem)
      };
    });

    if (!parsed.productCategories || parsed.productCategories.length === 0) {
      parsed.productCategories = defaultCategories;
    }
    return parsed;
};

export const saveData = async (data: AppData) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  const bridge = getBridge();
  if (bridge) {
    try {
      await bridge.save_data(data);
    } catch (e) {
      console.error("Desktop Vault Save Error", e);
    }
  }
};

export const getLocalBackups = (): LocalBackupEntry[] => {
  try {
    const raw = localStorage.getItem(LOCAL_BACKUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const isValidBackupPayload = (obj: any): boolean => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  return Boolean(
    obj.companyProfile ||
    Array.isArray(obj.invoices) ||
    Array.isArray(obj.products) ||
    Array.isArray(obj.customers) ||
    Array.isArray(obj.transactions)
  );
};

export const saveLocalBackup = (
  backupData: AppData,
  label?: string,
  source: LocalBackupEntry['source'] = 'MANUAL'
): { ok: boolean; entry?: LocalBackupEntry; backups?: LocalBackupEntry[]; error?: string } => {
  const clean = sanitizeData(JSON.parse(JSON.stringify(backupData)));
  const serializedData = JSON.stringify(clean);
  const now = new Date();
  const defaultLabel =
    source === 'AUTO_SAFETY'
      ? `Safety Backup (${now.toLocaleDateString()})`
      : source === 'AUTO_DAILY'
      ? `Daily Auto Backup (${now.toLocaleDateString()})`
      : source === 'IMPORTED'
      ? `Imported Backup (${now.toLocaleDateString()})`
      : `Local Backup (${now.toLocaleDateString()})`;

  const entry: LocalBackupEntry = {
    id: `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    label: (label || '').trim() || defaultLabel,
    createdAt: now.toISOString(),
    source,
    sizeBytes: new Blob([serializedData]).size,
    counts: {
      invoices: clean.invoices.length,
      customers: clean.customers.length,
      products: clean.products.length,
      transactions: clean.transactions?.length || 0
    },
    data: clean
  };

  const existing = getLocalBackups();
  const updated = [entry, ...existing];
  try {
    localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(updated));
    return { ok: true, entry, backups: updated };
  } catch {
    return {
      ok: false,
      error: 'Browser local storage is full. Please delete older local backups or download a JSON file instead.'
    };
  }
};

export const deleteLocalBackup = (id: string): LocalBackupEntry[] => {
  const updated = getLocalBackups().filter(b => b.id !== id);
  try {
    localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to update local backups', e);
  }
  return updated;
};

const getLocalTodayKey = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const getAutoBackupSettings = (): AutoBackupSettings => {
  try {
    const raw = localStorage.getItem(AUTO_BACKUP_SETTINGS_KEY);
    if (!raw) return { enabled: true, maxDailyBackups: 7 };
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      maxDailyBackups: Number(parsed.maxDailyBackups) > 0 ? Number(parsed.maxDailyBackups) : 7,
      lastRunDate: typeof parsed.lastRunDate === 'string' ? parsed.lastRunDate : undefined
    };
  } catch {
    return { enabled: true, maxDailyBackups: 7 };
  }
};

export const saveAutoBackupSettings = (settings: AutoBackupSettings): AutoBackupSettings => {
  try {
    localStorage.setItem(AUTO_BACKUP_SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    console.error('Failed to save auto backup settings', e);
  }
  return settings;
};

export const ensureDailyAutoBackup = (data: AppData): { created: boolean; backups?: LocalBackupEntry[]; settings: AutoBackupSettings } => {
  const settings = getAutoBackupSettings();
  const today = getLocalTodayKey();
  if (!settings.enabled || settings.lastRunDate === today) {
    return { created: false, settings };
  }

  const hasData =
    (data.invoices?.length || 0) > 0 ||
    (data.customers?.length || 0) > 0 ||
    (data.products?.length || 0) > 0 ||
    (data.transactions?.length || 0) > 0;
  if (!hasData) {
    return { created: false, settings };
  }

  const res = saveLocalBackup(data, `Daily Auto Backup (${today})`, 'AUTO_DAILY');
  if (!res.ok || !res.backups) {
    return { created: false, settings };
  }

  // Keep only the newest maxDailyBackups AUTO_DAILY snapshots; preserve MANUAL/IMPORTED/SAFETY
  let autoDailySeen = 0;
  const pruned = res.backups.filter(b => {
    if (b.source !== 'AUTO_DAILY') return true;
    autoDailySeen += 1;
    return autoDailySeen <= settings.maxDailyBackups;
  });

  if (pruned.length !== res.backups.length) {
    try {
      localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(pruned));
    } catch {
      // ignore pruning error
    }
  }

  const nextSettings: AutoBackupSettings = { ...settings, lastRunDate: today };
  saveAutoBackupSettings(nextSettings);
  return { created: true, backups: pruned, settings: nextSettings };
};

