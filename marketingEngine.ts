import type {
  Customer,
  FollowUpMilestone,
  Invoice,
  MarketingLogEntry,
  Product,
  SeasonalCampaign,
  SeasonTag
} from '../types.ts';

export interface MarketableCustomer extends Customer {
  source: 'CRM' | 'WALKIN';
  totalOrders?: number;
  totalSpent?: number;
  formattedPhone?: string;
}

export interface CustomerPurchaseSummary {
  customer: MarketableCustomer;
  lastPurchaseDate?: string;
  lastPurchasedItem: string;
  daysSincePurchase: number | null;
  monthsSincePurchase: number | null;
  purchasedItems: Array<{
    productName: string;
    category: string;
    subCategory: string;
    date: string;
  }>;
}

export interface DueMilestoneItem {
  dedupKey: string;
  milestone: FollowUpMilestone;
  customer: MarketableCustomer;
  summary: CustomerPurchaseSummary;
  renderedMessage: string;
  waMeUrl: string;
  formattedPhone: string;
}

export interface TargetedCampaignRecipient {
  dedupKey: string;
  campaign: SeasonalCampaign;
  customer: MarketableCustomer;
  summary: CustomerPurchaseSummary;
  renderedMessage: string;
  waMeUrl: string;
  formattedPhone: string;
  alreadySent: boolean;
}

const SEASON_MONTHS: Record<SeasonTag, number[]> = {
  SUMMER: [2, 3, 4, 5], // Mar-Jun
  MONSOON: [6, 7, 8], // Jul-Sep
  FESTIVE_DIWALI: [9, 10], // Oct-Nov
  WINTER: [10, 11, 0, 1], // Nov-Feb
  WEDDING: [10, 11, 0, 1, 3, 4], // Nov-Feb, Apr-May
  CUSTOM: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};

export function toLocalDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffDaysExact(fromDateInput: string | Date, toDateInput: Date = new Date()): number {
  const from = typeof fromDateInput === 'string' ? new Date(fromDateInput) : fromDateInput;
  if (Number.isNaN(from.getTime())) return -1;

  const fromUtcDay = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtcDay = Date.UTC(toDateInput.getFullYear(), toDateInput.getMonth(), toDateInput.getDate());
  return Math.round((toUtcDay - fromUtcDay) / 86400000);
}

export function diffMonthsElapsed(fromDateInput: string | Date, toDateInput: Date = new Date()): number {
  const from = typeof fromDateInput === 'string' ? new Date(fromDateInput) : fromDateInput;
  if (Number.isNaN(from.getTime())) return 0;

  let months = (toDateInput.getFullYear() - from.getFullYear()) * 12 + (toDateInput.getMonth() - from.getMonth());
  if (toDateInput.getDate() < from.getDate()) {
    months -= 1;
  }
  return Math.max(0, months);
}

export function formatWhatsAppPhone(phone: string | undefined, defaultCountryCode = '91'): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  if (digits.length === 10 && defaultCountryCode) {
    return `${defaultCountryCode}${digits}`;
  }
  return digits;
}

export function buildWaMeUrl(phone: string | undefined, message: string, defaultCountryCode = '91'): string {
  const formatted = formatWhatsAppPhone(phone, defaultCountryCode);
  if (!formatted || formatted.length < 10) return '';
  return `https://wa.me/${formatted}?text=${encodeURIComponent(message)}`;
}

export function renderMarketingTemplate(
  template: string,
  vars: {
    customerName: string;
    lastPurchasedItem?: string;
    daysSincePurchase?: number | null;
    monthsSincePurchase?: number | null;
    seasonalOffer?: string;
    productName?: string;
    companyName?: string;
  }
): string {
  const monthsStr = vars.monthsSincePurchase !== null && vars.monthsSincePurchase !== undefined
    ? String(vars.monthsSincePurchase)
    : '0';
  const daysStr = vars.daysSincePurchase !== null && vars.daysSincePurchase !== undefined
    ? String(vars.daysSincePurchase)
    : '0';

  return template
    .replace(/\{\{CustomerName\}\}/gi, vars.customerName || 'Valued Customer')
    .replace(/\{\{LastPurchasedItem\}\}/gi, vars.lastPurchasedItem || 'your recent purchase')
    .replace(/\{\{DaysSincePurchase\}\}/gi, daysStr)
    .replace(/\{\{MonthsSincePurchase\}\}/gi, monthsStr)
    .replace(/\{\{SeasonalOffer\}\}/gi, vars.seasonalOffer || '')
    .replace(/\{\{ProductName\}\}/gi, vars.productName || '')
    .replace(/\{\{CompanyName\}\}/gi, vars.companyName || 'Our Store');
}

export function getAllMarketableCustomers(
  customers: Customer[],
  invoices: Invoice[],
  defaultCountryCode = '91'
): MarketableCustomer[] {
  const byId = new Map<string, MarketableCustomer>();
  const idByPhone = new Map<string, string>();
  const customerIdSet = new Set(customers.map(c => c.id));

  // 1. Seed all registered CRM customers
  customers.forEach(c => {
    const formattedPhone = formatWhatsAppPhone(c.phone, defaultCountryCode);
    const hasValidPhone = formattedPhone.length >= 10;
    const mc: MarketableCustomer = {
      ...c,
      source: 'CRM',
      totalOrders: 0,
      totalSpent: 0,
      formattedPhone: hasValidPhone ? formattedPhone : ''
    };
    byId.set(c.id, mc);
    if (hasValidPhone && !idByPhone.has(formattedPhone)) {
      idByPhone.set(formattedPhone, c.id);
    }
  });

  // 2. Fold in all Sales invoices (including Walk-in / normal customers with phone numbers)
  const salesSorted = invoices
    .filter(inv => inv.type === 'SALE')
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  salesSorted.forEach(inv => {
    const invPhoneFormatted = formatWhatsAppPhone(inv.partyPhone, defaultCountryCode);
    const hasValidInvPhone = invPhoneFormatted.length >= 10;

    // Case A: Matches an existing CRM customer by partyId
    if (inv.partyId && inv.partyId !== 'WALKIN' && customerIdSet.has(inv.partyId)) {
      const existing = byId.get(inv.partyId)!;
      existing.totalOrders = (existing.totalOrders || 0) + 1;
      existing.totalSpent = (existing.totalSpent || 0) + (inv.grandTotal || 0);
      if (!existing.formattedPhone && hasValidInvPhone) {
        existing.phone = inv.partyPhone || existing.phone;
        existing.formattedPhone = invPhoneFormatted;
        if (!idByPhone.has(invPhoneFormatted)) {
          idByPhone.set(invPhoneFormatted, existing.id);
        }
      }
      return;
    }

    // Case B: Walk-in / normal sales customer — only include if a valid phone number was entered in Sales
    if (!hasValidInvPhone) return;

    // If phone already matches a CRM customer or an earlier walk-in entry, merge into it
    const existingIdForPhone = idByPhone.get(invPhoneFormatted);
    if (existingIdForPhone) {
      const existing = byId.get(existingIdForPhone)!;
      existing.totalOrders = (existing.totalOrders || 0) + 1;
      existing.totalSpent = (existing.totalSpent || 0) + (inv.grandTotal || 0);
      if (
        existing.source === 'WALKIN' &&
        (!existing.lastPurchaseDate || new Date(inv.date).getTime() > new Date(existing.lastPurchaseDate).getTime())
      ) {
        existing.lastPurchaseDate = inv.date;
        existing.lastPurchasedItem = inv.items?.[0]?.productName || existing.lastPurchasedItem;
        if (inv.partyName && inv.partyName.trim()) existing.name = inv.partyName.trim();
        if (inv.partyArea) existing.area = inv.partyArea;
        if (inv.partyAddress) existing.address = inv.partyAddress;
      }
      return;
    }

    // Create a new virtual marketable customer from this walk-in sales record
    const walkInId = `WALKIN:${invPhoneFormatted}`;
    const mc: MarketableCustomer = {
      id: walkInId,
      name: (inv.partyName && inv.partyName.trim()) || 'Walk-in Customer',
      phone: inv.partyPhone || invPhoneFormatted,
      address: inv.partyAddress || '',
      area: inv.partyArea || '',
      subArea: inv.partySubArea || '',
      gstin: inv.partyGstin || '',
      outstandingBalance: 0,
      lastPurchaseDate: inv.date,
      lastPurchasedItem: inv.items?.[0]?.productName || 'Recent Purchase',
      source: 'WALKIN',
      totalOrders: 1,
      totalSpent: inv.grandTotal || 0,
      formattedPhone: invPhoneFormatted
    };

    byId.set(walkInId, mc);
    idByPhone.set(invPhoneFormatted, walkInId);
  });

  return Array.from(byId.values());
}

export function getCustomerPurchaseSummary(
  customer: Customer | MarketableCustomer,
  invoices: Invoice[],
  products: Product[],
  referenceDate: Date = new Date(),
  defaultCountryCode = '91'
): CustomerPurchaseSummary {
  const productMap = new Map<string, Product>();
  products.forEach(p => productMap.set(p.id, p));

  const isWalkIn = ('source' in customer && customer.source === 'WALKIN') || customer.id.startsWith('WALKIN:');
  const customerFormattedPhone = formatWhatsAppPhone(customer.phone, defaultCountryCode);

  const customerSales = invoices
    .filter(inv => {
      if (inv.type !== 'SALE') return false;
      if (isWalkIn) {
        if (!customerFormattedPhone) return false;
        const invPhone = formatWhatsAppPhone(inv.partyPhone, defaultCountryCode);
        return (inv.partyId === 'WALKIN' || !inv.partyId) && invPhone === customerFormattedPhone;
      }
      if (inv.partyId === customer.id) return true;
      // Also merge walk-in sales made with this CRM customer's exact phone number
      if (customerFormattedPhone.length >= 10 && (!inv.partyId || inv.partyId === 'WALKIN')) {
        return formatWhatsAppPhone(inv.partyPhone, defaultCountryCode) === customerFormattedPhone;
      }
      return false;
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const purchasedItems: CustomerPurchaseSummary['purchasedItems'] = [];
  customerSales.forEach(sale => {
    sale.items.forEach(item => {
      const prod = item.productId ? productMap.get(item.productId) : undefined;
      purchasedItems.push({
        productName: item.productName || prod?.name || '',
        category: prod?.category || '',
        subCategory: prod?.subCategory || '',
        date: sale.date
      });
    });
  });

  const latestSale = customerSales[0];
  const lastPurchaseDate = latestSale?.date || customer.lastPurchaseDate;
  const lastPurchasedItem = latestSale?.items?.[0]?.productName || customer.lastPurchasedItem || 'your recent purchase';

  const daysSincePurchase = lastPurchaseDate ? diffDaysExact(lastPurchaseDate, referenceDate) : null;
  const monthsSincePurchase = lastPurchaseDate ? diffMonthsElapsed(lastPurchaseDate, referenceDate) : null;

  const marketable: MarketableCustomer = 'source' in customer
    ? customer
    : {
        ...customer,
        source: isWalkIn ? 'WALKIN' : 'CRM',
        totalOrders: customerSales.length,
        totalSpent: customerSales.reduce((acc, s) => acc + (s.grandTotal || 0), 0),
        formattedPhone: customerFormattedPhone
      };

  return {
    customer: marketable,
    lastPurchaseDate,
    lastPurchasedItem,
    daysSincePurchase,
    monthsSincePurchase,
    purchasedItems
  };
}

export function buildMilestoneDedupKey(milestoneId: string, customerId: string, lastPurchaseDate: string): string {
  return `MILESTONE:${milestoneId}:${customerId}:${toLocalDateKey(lastPurchaseDate)}`;
}

export function buildCampaignDedupKey(campaignId: string, customerId: string): string {
  return `CAMPAIGN:${campaignId}:${customerId}`;
}

export function buildDirectWhatsAppDedupKey(templateTag: string, customerId: string, dateKey: string): string {
  return `DIRECT:${templateTag}:${customerId}:${dateKey}`;
}

export function getDueTodayMilestones(params: {
  customers: Customer[];
  invoices: Invoice[];
  products: Product[];
  milestones: FollowUpMilestone[];
  logs: MarketingLogEntry[];
  companyName: string;
  defaultCountryCode?: string;
  referenceDate?: Date;
}): DueMilestoneItem[] {
  const {
    customers,
    invoices,
    products,
    milestones,
    logs,
    companyName,
    defaultCountryCode = '91',
    referenceDate = new Date()
  } = params;

  const sentKeys = new Set(
    logs.filter(l => l.status === 'SENT').map(l => l.dedupKey)
  );

  const enabledMilestones = milestones.filter(m => m.enabled && m.intervalDays > 0);
  const queue: DueMilestoneItem[] = [];
  const allCustomers = getAllMarketableCustomers(customers, invoices, defaultCountryCode);

  allCustomers.forEach(customer => {
    const formattedPhone = customer.formattedPhone || formatWhatsAppPhone(customer.phone, defaultCountryCode);
    if (!formattedPhone || formattedPhone.length < 10) return;

    const summary = getCustomerPurchaseSummary(customer, invoices, products, referenceDate, defaultCountryCode);
    if (!summary.lastPurchaseDate || summary.daysSincePurchase === null) return;

    enabledMilestones.forEach(milestone => {
      if (summary.daysSincePurchase !== milestone.intervalDays) return;

      const dedupKey = buildMilestoneDedupKey(milestone.id, customer.id, summary.lastPurchaseDate!);
      if (sentKeys.has(dedupKey)) return;

      const renderedMessage = renderMarketingTemplate(milestone.template, {
        customerName: customer.name,
        lastPurchasedItem: summary.lastPurchasedItem,
        daysSincePurchase: summary.daysSincePurchase,
        monthsSincePurchase: summary.monthsSincePurchase,
        companyName
      });

      const waMeUrl = buildWaMeUrl(customer.phone, renderedMessage, defaultCountryCode);

      queue.push({
        dedupKey,
        milestone,
        customer,
        summary,
        renderedMessage,
        waMeUrl,
        formattedPhone
      });
    });
  });

  return queue.sort((a, b) => a.milestone.intervalDays - b.milestone.intervalDays);
}

export function getSeasonalCampaignTargets(params: {
  campaign: SeasonalCampaign;
  customers: Customer[];
  invoices: Invoice[];
  products: Product[];
  logs: MarketingLogEntry[];
  companyName: string;
  defaultCountryCode?: string;
  referenceDate?: Date;
}): TargetedCampaignRecipient[] {
  const {
    campaign,
    customers,
    invoices,
    products,
    logs,
    companyName,
    defaultCountryCode = '91',
    referenceDate = new Date()
  } = params;

  const sentKeys = new Set(
    logs.filter(l => l.status === 'SENT').map(l => l.dedupKey)
  );

  const keywords = (campaign.targetFilter.keywordOrCategory || '')
    .split(',')
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);

  const seasonMonths = SEASON_MONTHS[campaign.season] || SEASON_MONTHS.CUSTOM;
  const minInactiveMonths = campaign.targetFilter.minInactiveMonths || 0;

  const recipients: TargetedCampaignRecipient[] = [];
  const allCustomers = getAllMarketableCustomers(customers, invoices, defaultCountryCode);

  allCustomers.forEach(customer => {
    const formattedPhone = customer.formattedPhone || formatWhatsAppPhone(customer.phone, defaultCountryCode);
    if (!formattedPhone || formattedPhone.length < 10) return;

    const summary = getCustomerPurchaseSummary(customer, invoices, products, referenceDate, defaultCountryCode);

    // 1. Inactivity filter
    if (minInactiveMonths > 0) {
      if (summary.monthsSincePurchase === null || summary.monthsSincePurchase < minInactiveMonths) {
        return;
      }
    }

    // 2. Past purchase history filter
    if (campaign.targetFilter.purchaseMatchMode !== 'ALL' && keywords.length > 0) {
      const hasMatchingPurchase = summary.purchasedItems.some(item => {
        const haystack = `${item.productName} ${item.category} ${item.subCategory}`.toLowerCase();
        const matchesKeyword = keywords.some(kw => haystack.includes(kw));
        if (!matchesKeyword) return false;
        if (campaign.targetFilter.boughtInSeasonOnly) {
          const purchaseDate = new Date(item.date);
          if (Number.isNaN(purchaseDate.getTime())) return false;
          return seasonMonths.includes(purchaseDate.getMonth());
        }
        return true;
      });

      if (campaign.targetFilter.purchaseMatchMode === 'BOUGHT_MATCHING' && !hasMatchingPurchase) {
        return;
      }
      if (campaign.targetFilter.purchaseMatchMode === 'NOT_BOUGHT_MATCHING' && hasMatchingPurchase) {
        return;
      }
    }

    const dedupKey = buildCampaignDedupKey(campaign.id, customer.id);
    const alreadySent = sentKeys.has(dedupKey);

    const renderedMessage = renderMarketingTemplate(campaign.messageTemplate, {
      customerName: customer.name,
      lastPurchasedItem: summary.lastPurchasedItem,
      daysSincePurchase: summary.daysSincePurchase,
      monthsSincePurchase: summary.monthsSincePurchase,
      seasonalOffer: campaign.seasonalOffer,
      productName: campaign.productName,
      companyName
    });

    const waMeUrl = buildWaMeUrl(customer.phone, renderedMessage, defaultCountryCode);

    recipients.push({
      dedupKey,
      campaign,
      customer,
      summary,
      renderedMessage,
      waMeUrl,
      formattedPhone,
      alreadySent
    });
  });

  return recipients;
}

export function getDueScheduledCampaigns(
  campaigns: SeasonalCampaign[],
  referenceDate: Date = new Date()
): SeasonalCampaign[] {
  const todayKey = toLocalDateKey(referenceDate);
  return campaigns.filter(
    c => c.status === 'SCHEDULED' && c.scheduledDate && c.scheduledDate <= todayKey
  );
}
