
export enum ViewType {
  DASHBOARD = 'DASHBOARD',
  SALES = 'SALES',
  PURCHASES = 'PURCHASES',
  INVENTORY = 'INVENTORY',
  CRM = 'CRM',
  PAYMENTS = 'PAYMENTS',
  ACCOUNTING = 'ACCOUNTING',
  EXPENSES = 'EXPENSES',
  SETTINGS = 'SETTINGS',
  WALKIN_REPORTS = 'WALKIN_REPORTS',
  BUDGETING = 'BUDGETING',
  PLANNER = 'PLANNER',
  BRAIN = 'BRAIN',
  ANALYZER = 'ANALYZER',
  MARKETING = 'MARKETING'
}

export interface AuthState {
  pin?: string;
  hint?: string;
  isEnabled: boolean;
}

export type PrintPaperSize = 'A4' | 'A5' | 'THERMAL';

export interface InvoicePrefixes {
  sale?: string;
  purchase?: string;
  creditNote?: string;
  debitNote?: string;
  proforma?: string;
  challan?: string;
}

export interface CompanyProfile {
  name: string;
  address: string;
  phone: string;
  gstin: string;
  email: string;
  currency: string;
  logo?: string;
  apiKey?: string; // New: AI API Key storage
  tagline?: string; // New: Invoice Header Tagline
  defaultPrintSize?: PrintPaperSize;
  invoicePrefixes?: InvoicePrefixes;
  bankDetails?: {   // New: Default Bank Details
    bankName: string;
    accNo: string;
    ifsc: string;
    branch: string;
    upiId?: string; // Optional UPI ID (VPA) for invoice payment QR code
  };
}

export interface Product {
  id: string;
  name: string;
  hsn: string;
  gstRate: number;
  purchasePrice: number;
  salePrice: number;
  stock: number;
  openingStock: number;
  minStockAlert: number;
  category: string;
  subCategory: string;
  lastRestockedDate: string; // Tracking for Ageing Analysis
  location?: string; // New: Physical location tracker (Stock Locator)
}

export interface Customer {
  id: string;
  name: string;
  contactPerson?: string;
  phone: string;
  address: string;
  gstin?: string;
  area?: string;
  subArea?: string;
  email?: string;
  remarks?: string;
  outstandingBalance: number;
  paymentReminderDate?: string;
  lastPurchaseDate?: string;
  lastPurchasedItem?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson?: string;
  phone: string;
  address: string;
  gstin?: string;
  area?: string;
  subArea?: string;
  email?: string;
  remarks?: string;
  outstandingBalance: number;
  paymentReminderDate?: string;
}

export interface OtherParty {
  id: string;
  name: string;
  type: 'EMPLOYEE' | 'PARTNER' | 'OTHER';
  phone?: string;
  outstandingBalance: number;
  remarks?: string;
  // Payroll specific fields
  monthlySalary?: number;
  salaryCycleDate?: number; // Day of month (1-31)
  designation?: string;
  joiningDate?: string;
  weeklyOffDay?: 'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';
  salaryDueDate?: number;
}

export interface InvoiceItem {
  productId: string;
  productName: string;
  quantity: number;
  rate: number;
  hsn: string;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  amount: number;
  serialNumber?: string;
  remarks?: string;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  date: string;
  partyId: string;
  partyName: string;
  partyPhone?: string;
  partyAddress?: string;
  partyArea?: string;
  partySubArea?: string;
  partyGstin?: string; // New: Store Party GSTIN on invoice
  items: InvoiceItem[];
  subTotal: number;
  totalGst: number;
  grandTotal: number;
  amountPaid: number;
  type: 'SALE' | 'PURCHASE';
  subType?: 'TAX_INVOICE' | 'DELIVERY_CHALLAN' | 'PROFORMA_INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  againstInvoiceNo?: string; // Linked invoice # for Credit/Debit notes or Challan/Proforma conversion
  paymentMode: 'CASH' | 'BANK' | 'UPI' | 'CHEQUE';
  paymentRef?: string; // Transaction ID / UTR / Cheque No for received or paid payment
  // Enhanced Fields
  isIgst?: boolean;
  roundOff?: number;
  discount?: number;
  extraCharges?: number;
  bankDetails?: {
    bankName: string;
    accNo: string;
    ifsc: string;
    branch: string;
    upiId?: string;
  };
  terms?: string;
  extraFields?: {
    ewayBill?: string;
    vehicleNo?: string;
    poNo?: string;
    customerCare?: string;
  };
  shippingDetails?: {
    name: string;
    address: string;
    gstin?: string;
  };
}

export interface BillAllocation {
  invoiceId: string;
  invoiceNo: string;
  amount: number;
}

export interface Transaction {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: 'DEBIT' | 'CREDIT';
  category: string;
  voucherType?: 'RECEIPT' | 'PAYMENT' | 'CONTRA' | 'JOURNAL';
  paymentMode?: 'CASH' | 'BANK' | 'UPI' | 'CHEQUE';
  paymentRef?: string;
  partyId?: string;
  partyName?: string;
  billRefType?: 'AGAINST_REF' | 'ON_ACCOUNT' | 'ADVANCE';
  billAllocations?: BillAllocation[];
  fromAccount?: 'CASH' | 'BANK';
  toAccount?: 'CASH' | 'BANK';
  debitAccount?: string;
  creditAccount?: string;
}

export interface PdcEntry {
  id: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyId?: string;
  partyName: string;
  bankName: string;
  chequeNo: string;
  chequeDate: string; // YYYY-MM-DD
  amount: number;
  status: 'PENDING' | 'CLEARED' | 'BOUNCED';
  remarks?: string;
  createdAt: string;
  clearedAt?: string;
}

export type CrmStage = 'NEW' | 'QUALIFIED' | 'PROPOSITION' | 'WON';

export interface Opportunity {
  id: string;
  title: string;
  customerId: string;
  customerName: string;
  expectedRevenue: number;
  probability: number;
  stage: CrmStage;
  priority: 1 | 2 | 3;
  date: string;
  notes?: string;
  tags?: string[];
}

export interface Inquiry {
  id: string;
  date: string;
  customerId: string;
  customerName: string;
  productId: string;
  productName: string;
  status: 'OPEN' | 'CONVERTED' | 'LOST';
  notes: string;
}

export interface WalkInRecord {
  id: string;
  date: string;
  count: number;
  remarks: string;
  productName?: string;
  price?: number;
}

export type BudgetPeriod = 'ANNUAL' | 'QUARTERLY' | 'MONTHLY' | 'WEEKLY' | 'DAILY';

export interface BudgetGoal {
  id: string;
  category: string;
  subCategory?: string; // New: Specific point/item within the pillar
  amount: number;
  essentialAmount: number; // Smart split for essential vs optional
  period: BudgetPeriod;
}

export type PriorityLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface PlannedTask {
  id: string;
  date: string; // ISO string (Date only)
  time?: string; // Format HH:MM
  title: string;
  description?: string;
  priority: PriorityLevel;
  status: 'PENDING' | 'COMPLETED';
  projectId?: string; // Optional: Link to project
}

export interface DailyNote {
  date: string; // YYYY-MM-DD
  content: string;
}

export type ProjectStatus = 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';

export interface Project {
  id: string;
  name: string;
  description?: string;
  startDate: string;
  endDate: string;
  status: ProjectStatus;
  color: string;
}

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'WEEKLY_OFF' | 'HOLIDAY';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: string; // ISO Date YYYY-MM-DD
  status: AttendanceStatus;
}

export type SeasonTag = 'SUMMER' | 'WINTER' | 'MONSOON' | 'FESTIVE_DIWALI' | 'WEDDING' | 'CUSTOM';

export interface FollowUpMilestone {
  id: string;
  name: string;
  unit: 'DAYS' | 'MONTHS';
  unitValue: number;
  intervalDays: number;
  enabled: boolean;
  template: string;
  whatsappTemplateName?: string;
  isDefault?: boolean;
}

export interface CampaignTargetFilter {
  purchaseMatchMode: 'ALL' | 'BOUGHT_MATCHING' | 'NOT_BOUGHT_MATCHING';
  keywordOrCategory?: string;
  boughtInSeasonOnly?: boolean;
  minInactiveMonths?: number;
}

export interface SeasonalCampaign {
  id: string;
  title: string;
  season: SeasonTag;
  customSeasonLabel?: string;
  productId?: string;
  productName: string;
  seasonalOffer: string;
  bannerImage?: string;
  messageTemplate: string;
  targetFilter: CampaignTargetFilter;
  scheduledDate?: string;
  status: 'DRAFT' | 'SCHEDULED' | 'ACTIVE' | 'COMPLETED';
  createdAt: string;
  lastBroadcastAt?: string;
}

export interface MarketingLogEntry {
  id: string;
  dedupKey: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  type: 'MILESTONE' | 'SEASONAL_CAMPAIGN' | 'DIRECT_WHATSAPP';
  refId: string;
  refName: string;
  channel: 'WHATSAPP_CLOUD_API' | 'WA_ME_LINK';
  status: 'SENT' | 'FAILED';
  messagePreview: string;
  sentAt: string;
  errorMessage?: string;
}

export interface MarketingAutomationSettings {
  autoRunDaily: boolean;
  dailyRunHour: number;
  defaultCountryCode: string;
  lastAutoRunDate?: string;
}

export interface AppData {
  auth: AuthState;
  companyProfile: CompanyProfile;
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  others: OtherParty[];
  invoices: Invoice[];
  transactions: Transaction[];
  inquiries: Inquiry[];
  opportunities: Opportunity[];
  walkInRecords: WalkInRecord[];
  productCategories: string[];
  budgetGoals: BudgetGoal[];
  plannedTasks: PlannedTask[];
  dailyNotes: DailyNote[];
  projects: Project[];
  attendance: AttendanceRecord[];
  followUpMilestones: FollowUpMilestone[];
  seasonalCampaigns: SeasonalCampaign[];
  marketingLogs: MarketingLogEntry[];
  marketingSettings: MarketingAutomationSettings;
  pdcEntries?: PdcEntry[];
}
