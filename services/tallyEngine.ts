import { AppData, Invoice, Product, Transaction } from '../types';
import QRCode from 'qrcode';

export type FinancialYearOption = {
  id: string; // e.g. 'ALL' | '2026-27'
  label: string;
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string;   // YYYY-MM-DD (inclusive)
};

export function isCreditNote(inv: Pick<Invoice, 'subType'>): boolean {
  return inv.subType === 'CREDIT_NOTE';
}

export function isDebitNote(inv: Pick<Invoice, 'subType'>): boolean {
  return inv.subType === 'DEBIT_NOTE';
}

export function isReturnNote(inv: Pick<Invoice, 'subType'>): boolean {
  return inv.subType === 'CREDIT_NOTE' || inv.subType === 'DEBIT_NOTE';
}

/**
 * Signed stock movement delta for an invoice line item.
 * SALE reduces stock (-qty); CREDIT_NOTE (Sale Return) adds stock back (+qty).
 * PURCHASE adds stock (+qty); DEBIT_NOTE (Purchase Return) deducts stock (-qty).
 */
export function getStockDeltaForInvoice(inv: Pick<Invoice, 'type' | 'subType'>, qty: number): number {
  const q = Number(qty) || 0;
  if (inv.subType === 'PROFORMA_INVOICE') return 0;
  if (inv.subType === 'CREDIT_NOTE') return q;
  if (inv.subType === 'DEBIT_NOTE') return -q;
  return inv.type === 'SALE' ? -q : q;
}

/**
 * Signed receivable delta (positive = party owes us more; negative = we owe party more)
 * for an invoice's unpaid balance (grandTotal - amountPaid).
 */
export function getReceivableDeltaForInvoice(
  inv: Pick<Invoice, 'type' | 'subType' | 'grandTotal' | 'amountPaid'>
): number {
  if (inv.subType === 'PROFORMA_INVOICE') return 0;
  const unpaid = (Number(inv.grandTotal) || 0) - (Number(inv.amountPaid) || 0);
  if (inv.subType === 'CREDIT_NOTE') return -unpaid;
  if (inv.subType === 'DEBIT_NOTE') return unpaid;
  return inv.type === 'SALE' ? unpaid : -unpaid;
}

/**
 * Cash/Bank direction of the amountPaid on an invoice.
 */
export function getPaymentTxTypeForInvoice(inv: Pick<Invoice, 'type' | 'subType'>): 'CREDIT' | 'DEBIT' {
  if (inv.subType === 'CREDIT_NOTE') return 'DEBIT'; // Refund paid out to customer
  if (inv.subType === 'DEBIT_NOTE') return 'CREDIT'; // Refund received from supplier
  return inv.type === 'SALE' ? 'CREDIT' : 'DEBIT';
}

/**
 * Friendly label for an invoice subType.
 */
export function getSubTypeLabel(subType?: Invoice['subType']): string {
  switch (subType) {
    case 'CREDIT_NOTE':
      return 'Credit Note (Sale Return)';
    case 'DEBIT_NOTE':
      return 'Debit Note (Purchase Return)';
    case 'DELIVERY_CHALLAN':
      return 'Delivery Challan';
    case 'PROFORMA_INVOICE':
      return 'Proforma Invoice';
    default:
      return 'Tax Invoice';
  }
}

export function getLocalDayKey(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildFinancialYearOptions(invoices: Invoice[], transactions: Transaction[]): FinancialYearOption[] {
  const years = new Set<number>();
  const now = new Date();
  const currentFyStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  years.add(currentFyStart);
  years.add(currentFyStart - 1);
  years.add(currentFyStart - 2);

  const registerDate = (raw?: string) => {
    if (!raw) return;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return;
    const fyStart = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    if (fyStart >= 2018 && fyStart <= 2040) years.add(fyStart);
  };

  invoices.forEach(i => registerDate(i.date));
  transactions.forEach(t => registerDate(t.date));

  const sorted = Array.from(years).sort((a, b) => b - a);
  return [
    { id: 'ALL', label: 'All Time', startDate: '', endDate: '' },
    ...sorted.map(y => ({
      id: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      label: `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: `${y}-04-01`,
      endDate: `${y + 1}-03-31`
    }))
  ];
}

export function isDateInRange(dateStr: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  const key = getLocalDayKey(dateStr);
  if (!key) return false;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

// --- DAY BOOK ---
export interface DayBookEntry {
  id: string;
  date: string;
  voucherType: 'SALE' | 'PURCHASE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'RECEIPT' | 'PAYMENT' | 'CONTRA' | 'JOURNAL' | 'EXPENSE' | 'DELIVERY_CHALLAN' | 'PROFORMA_INVOICE';
  voucherNo: string;
  particulars: string;
  mode?: string;
  ref?: string;
  debit: number;
  credit: number;
}

export function buildDayBook(invoices: Invoice[], transactions: Transaction[]): DayBookEntry[] {
  const entries: DayBookEntry[] = [];
  const invoiceNos = new Set<string>();

  invoices.forEach(inv => {
    invoiceNos.add(inv.invoiceNo);
    const vType: DayBookEntry['voucherType'] =
      inv.subType === 'CREDIT_NOTE'
        ? 'CREDIT_NOTE'
        : inv.subType === 'DEBIT_NOTE'
          ? 'DEBIT_NOTE'
          : inv.subType === 'DELIVERY_CHALLAN'
            ? 'DELIVERY_CHALLAN'
            : inv.subType === 'PROFORMA_INVOICE'
              ? 'PROFORMA_INVOICE'
              : inv.type === 'SALE'
                ? 'SALE'
                : 'PURCHASE';

    entries.push({
      id: `inv_${inv.id}`,
      date: inv.date,
      voucherType: vType,
      voucherNo: inv.invoiceNo,
      particulars: `${inv.partyName}${inv.againstInvoiceNo ? ` (Ref #${inv.againstInvoiceNo})` : ''}`,
      mode: inv.paymentMode,
      ref: inv.paymentRef,
      debit: inv.type === 'SALE' && vType !== 'CREDIT_NOTE' ? inv.grandTotal : vType === 'DEBIT_NOTE' ? inv.grandTotal : 0,
      credit: inv.type === 'PURCHASE' && vType !== 'DEBIT_NOTE' ? inv.grandTotal : vType === 'CREDIT_NOTE' ? inv.grandTotal : 0
    });
  });

  transactions.forEach(tx => {
    // Skip zero-value placeholder transactions generated alongside invoices
    if ((Number(tx.amount) || 0) <= 0) return;

    const isContra = tx.voucherType === 'CONTRA' || tx.category === 'Contra';
    const isJournal = tx.voucherType === 'JOURNAL' || tx.category === 'Journal';
    const isExpense = !isContra && !isJournal && tx.type === 'DEBIT' && tx.category !== 'Purchase' && tx.category !== 'Payment' && !tx.partyId;

    // Skip invoice-payment duplicate narration rows if we want pure voucher view?
    // Keep them visible so Cash/Bank receipts & payments show up clearly in Day Book!
    const vType: DayBookEntry['voucherType'] = isContra
      ? 'CONTRA'
      : isJournal
        ? 'JOURNAL'
        : isExpense
          ? 'EXPENSE'
          : tx.type === 'CREDIT'
            ? 'RECEIPT'
            : 'PAYMENT';

    entries.push({
      id: `tx_${tx.id}`,
      date: tx.date,
      voucherType: vType,
      voucherNo: tx.paymentRef || `TX-${tx.id.slice(0, 4).toUpperCase()}`,
      particulars: tx.partyName ? `${tx.partyName} — ${tx.description}` : tx.description,
      mode: tx.paymentMode,
      ref: tx.paymentRef,
      debit: tx.type === 'DEBIT' ? tx.amount : 0,
      credit: tx.type === 'CREDIT' ? tx.amount : 0
    });
  });

  return entries.sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0));
}

// --- CASH BOOK & BANK BOOK ---
export interface BookEntry {
  id: string;
  date: string;
  particulars: string;
  ref: string;
  mode: string;
  inflow: number;
  outflow: number;
  runningBalance: number;
}

export function buildCashAndBankBooks(transactions: Transaction[]): {
  cashEntries: BookEntry[];
  bankEntries: BookEntry[];
  cashClosing: number;
  bankClosing: number;
} {
  const sorted = transactions
    .filter(t => (Number(t.amount) || 0) > 0 && t.voucherType !== 'JOURNAL' && t.category !== 'Journal')
    .slice()
    .sort((a, b) => (new Date(a.date).getTime() || 0) - (new Date(b.date).getTime() || 0));

  const cashRaw: Omit<BookEntry, 'runningBalance'>[] = [];
  const bankRaw: Omit<BookEntry, 'runningBalance'>[] = [];

  sorted.forEach(tx => {
    const mode = tx.paymentMode || (tx.description.match(/\[(CASH|UPI|BANK|CHEQUE)\]/)?.[1] as string) || 'CASH';
    const ref = tx.paymentRef || `TX-${tx.id.slice(0, 4).toUpperCase()}`;

    if (tx.voucherType === 'CONTRA' || tx.category === 'Contra') {
      const from = tx.fromAccount || 'CASH';
      const to = tx.toAccount || 'BANK';
      if (from === 'CASH') {
        cashRaw.push({ id: `${tx.id}_out`, date: tx.date, particulars: `Contra → ${to}: ${tx.description}`, ref, mode: 'CONTRA', inflow: 0, outflow: tx.amount });
      } else {
        bankRaw.push({ id: `${tx.id}_out`, date: tx.date, particulars: `Contra → ${to}: ${tx.description}`, ref, mode: 'CONTRA', inflow: 0, outflow: tx.amount });
      }
      if (to === 'CASH') {
        cashRaw.push({ id: `${tx.id}_in`, date: tx.date, particulars: `Contra ← ${from}: ${tx.description}`, ref, mode: 'CONTRA', inflow: tx.amount, outflow: 0 });
      } else {
        bankRaw.push({ id: `${tx.id}_in`, date: tx.date, particulars: `Contra ← ${from}: ${tx.description}`, ref, mode: 'CONTRA', inflow: tx.amount, outflow: 0 });
      }
      return;
    }

    const row: Omit<BookEntry, 'runningBalance'> = {
      id: tx.id,
      date: tx.date,
      particulars: tx.partyName ? `${tx.partyName} — ${tx.description}` : tx.description,
      ref,
      mode,
      inflow: tx.type === 'CREDIT' ? tx.amount : 0,
      outflow: tx.type === 'DEBIT' ? tx.amount : 0
    };

    if (mode === 'CASH') cashRaw.push(row);
    else bankRaw.push(row);
  });

  const withRunning = (rows: Omit<BookEntry, 'runningBalance'>[]) => {
    let bal = 0;
    const mapped = rows.map(r => {
      bal = Math.round((bal + r.inflow - r.outflow) * 100) / 100;
      return { ...r, runningBalance: bal };
    });
    return { entries: mapped.reverse(), closing: bal };
  };

  const cash = withRunning(cashRaw);
  const bank = withRunning(bankRaw);
  return {
    cashEntries: cash.entries,
    bankEntries: bank.entries,
    cashClosing: cash.closing,
    bankClosing: bank.closing
  };
}

// --- TRIAL BALANCE ---
export interface TrialBalanceRow {
  group: string;
  ledger: string;
  debit: number;
  credit: number;
}

export function buildTrialBalance(
  data: AppData,
  invoices: Invoice[],
  transactions: Transaction[]
): { rows: TrialBalanceRow[]; totalDebit: number; totalCredit: number; diff: number } {
  const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const rows: TrialBalanceRow[] = [];

  const books = buildCashAndBankBooks(transactions);
  if (books.cashClosing !== 0) {
    rows.push({
      group: 'Current Assets',
      ledger: 'Cash-in-Hand',
      debit: books.cashClosing > 0 ? books.cashClosing : 0,
      credit: books.cashClosing < 0 ? Math.abs(books.cashClosing) : 0
    });
  }
  if (books.bankClosing !== 0) {
    rows.push({
      group: 'Current Assets',
      ledger: 'Bank / UPI Accounts',
      debit: books.bankClosing > 0 ? books.bankClosing : 0,
      credit: books.bankClosing < 0 ? Math.abs(books.bankClosing) : 0
    });
  }

  const debtors = round2(data.customers.reduce((s, c) => s + Math.max(0, Number(c.outstandingBalance) || 0), 0));
  const creditors = round2(data.suppliers.reduce((s, sp) => s + Math.max(0, Number(sp.outstandingBalance) || 0), 0));
  const stockValue = round2(data.products.reduce((s, p) => s + Math.max(0, p.stock) * (p.purchasePrice || p.salePrice || 0), 0));

  if (debtors > 0) rows.push({ group: 'Current Assets', ledger: 'Sundry Debtors (Receivable)', debit: debtors, credit: 0 });
  if (creditors > 0) rows.push({ group: 'Current Liabilities', ledger: 'Sundry Creditors (Payable)', debit: 0, credit: creditors });
  if (stockValue > 0) rows.push({ group: 'Current Assets', ledger: 'Closing Stock-in-Trade', debit: stockValue, credit: 0 });

  const salesTaxInv = invoices.filter(i => i.type === 'SALE' && i.subType !== 'CREDIT_NOTE' && i.subType !== 'PROFORMA_INVOICE');
  const salesReturns = invoices.filter(i => i.subType === 'CREDIT_NOTE');
  const purchaseTaxInv = invoices.filter(i => i.type === 'PURCHASE' && i.subType !== 'DEBIT_NOTE' && i.subType !== 'PROFORMA_INVOICE');
  const purchaseReturns = invoices.filter(i => i.subType === 'DEBIT_NOTE');

  const sumSub = (list: Invoice[]) => round2(list.reduce((s, i) => s + (Number(i.subTotal) || 0), 0));
  const sumTax = (list: Invoice[]) => round2(list.reduce((s, i) => s + (Number(i.totalGst) || 0), 0));

  const salesVal = sumSub(salesTaxInv);
  const saleRetVal = sumSub(salesReturns);
  const purchVal = sumSub(purchaseTaxInv);
  const purchRetVal = sumSub(purchaseReturns);
  const outputGst = round2(sumTax(salesTaxInv) - sumTax(salesReturns));
  const inputGst = round2(sumTax(purchaseTaxInv) - sumTax(purchaseReturns));

  if (salesVal > 0) rows.push({ group: 'Sales Accounts', ledger: 'Sales Account (Taxable)', debit: 0, credit: salesVal });
  if (saleRetVal > 0) rows.push({ group: 'Sales Accounts', ledger: 'Sales Returns (Credit Notes)', debit: saleRetVal, credit: 0 });
  if (purchVal > 0) rows.push({ group: 'Purchase Accounts', ledger: 'Purchase Account (Taxable)', debit: purchVal, credit: 0 });
  if (purchRetVal > 0) rows.push({ group: 'Purchase Accounts', ledger: 'Purchase Returns (Debit Notes)', debit: 0, credit: purchRetVal });

  if (outputGst !== 0) {
    rows.push({
      group: 'Duties & Taxes',
      ledger: 'Output GST Payable',
      debit: outputGst < 0 ? Math.abs(outputGst) : 0,
      credit: outputGst > 0 ? outputGst : 0
    });
  }
  if (inputGst !== 0) {
    rows.push({
      group: 'Duties & Taxes',
      ledger: 'Input GST Credit (ITC)',
      debit: inputGst > 0 ? inputGst : 0,
      credit: inputGst < 0 ? Math.abs(inputGst) : 0
    });
  }

  // Expenses grouped by category
  const expenseMap = new Map<string, number>();
  transactions
    .filter(t => t.type === 'DEBIT' && t.category !== 'Purchase' && t.category !== 'Payment' && t.voucherType !== 'CONTRA' && t.category !== 'Contra' && t.voucherType !== 'JOURNAL' && t.category !== 'Journal')
    .forEach(t => {
      expenseMap.set(t.category || 'Expenses', round2((expenseMap.get(t.category || 'Expenses') || 0) + t.amount));
    });
  expenseMap.forEach((amt, cat) => {
    if (amt > 0) rows.push({ group: 'Indirect Expenses', ledger: cat, debit: amt, credit: 0 });
  });

  // Journal adjustments
  const journalMap = new Map<string, { debit: number; credit: number }>();
  transactions
    .filter(t => t.voucherType === 'JOURNAL' || t.category === 'Journal')
    .forEach(t => {
      if (t.debitAccount) {
        const cur = journalMap.get(t.debitAccount) || { debit: 0, credit: 0 };
        cur.debit = round2(cur.debit + t.amount);
        journalMap.set(t.debitAccount, cur);
      }
      if (t.creditAccount) {
        const cur = journalMap.get(t.creditAccount) || { debit: 0, credit: 0 };
        cur.credit = round2(cur.credit + t.amount);
        journalMap.set(t.creditAccount, cur);
      }
    });
  journalMap.forEach((val, acc) => {
    rows.push({ group: 'Journal Adjustments', ledger: acc, debit: val.debit, credit: val.credit });
  });

  const totalDebit = round2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(rows.reduce((s, r) => s + r.credit, 0));
  const diff = round2(totalDebit - totalCredit);

  // Add Opening / Balancing Capital difference line so user can inspect Tally-style Difference in Opening Balances
  if (Math.abs(diff) >= 0.01) {
    rows.push({
      group: 'Capital / Opening',
      ledger: 'Opening Equity / Diff. in Opening Balances',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0
    });
  }

  return {
    rows,
    totalDebit: round2(rows.reduce((s, r) => s + r.debit, 0)),
    totalCredit: round2(rows.reduce((s, r) => s + r.credit, 0)),
    diff
  };
}

// --- BILLS RECEIVABLE / PAYABLE AGING ---
export type AgingBucket = '0-30' | '31-60' | '61-90' | '90+';

export interface AgingBill {
  invoiceId: string;
  invoiceNo: string;
  date: string;
  partyId: string;
  partyName: string;
  grandTotal: number;
  amountPaid: number;
  dueAmount: number;
  ageDays: number;
  bucket: AgingBucket;
}

export function buildAgingReport(invoices: Invoice[], side: 'RECEIVABLE' | 'PAYABLE'): {
  bills: AgingBill[];
  buckets: Record<AgingBucket, number>;
  totalDue: number;
} {
  const nowMs = Date.now();
  const buckets: Record<AgingBucket, number> = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
  const targetType = side === 'RECEIVABLE' ? 'SALE' : 'PURCHASE';

  const bills: AgingBill[] = invoices
    .filter(inv => {
      if (inv.type !== targetType) return false;
      if (inv.subType === 'PROFORMA_INVOICE' || inv.subType === 'CREDIT_NOTE' || inv.subType === 'DEBIT_NOTE') return false;
      return (Number(inv.grandTotal) || 0) - (Number(inv.amountPaid) || 0) > 0.5;
    })
    .map(inv => {
      const dueAmount = Math.round(((Number(inv.grandTotal) || 0) - (Number(inv.amountPaid) || 0)) * 100) / 100;
      const ageDays = Math.max(0, Math.floor((nowMs - (new Date(inv.date).getTime() || nowMs)) / 86400000));
      const bucket: AgingBucket = ageDays <= 30 ? '0-30' : ageDays <= 60 ? '31-60' : ageDays <= 90 ? '61-90' : '90+';
      buckets[bucket] = Math.round((buckets[bucket] + dueAmount) * 100) / 100;
      return {
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        date: inv.date,
        partyId: inv.partyId,
        partyName: inv.partyName,
        grandTotal: inv.grandTotal,
        amountPaid: inv.amountPaid,
        dueAmount,
        ageDays,
        bucket
      };
    })
    .sort((a, b) => b.ageDays - a.ageDays);

  const totalDue = Math.round(bills.reduce((s, b) => s + b.dueAmount, 0) * 100) / 100;
  return { bills, buckets, totalDue };
}

// --- INVENTORY STOCK SUMMARY ---
export interface StockSummaryRow {
  productId: string;
  name: string;
  hsn: string;
  category: string;
  location: string;
  openingQty: number;
  inwardQty: number;
  outwardQty: number;
  saleReturnQty: number;
  purchaseReturnQty: number;
  closingQty: number;
  costRate: number;
  closingValue: number;
}

export function buildStockSummary(products: Product[], invoices: Invoice[]): StockSummaryRow[] {
  return products.map(p => {
    let inwardQty = 0;
    let outwardQty = 0;
    let saleReturnQty = 0;
    let purchaseReturnQty = 0;

    invoices.forEach(inv => {
      if (inv.subType === 'PROFORMA_INVOICE') return;
      inv.items.forEach(item => {
        if (item.productId !== p.id) return;
        const q = Number(item.quantity) || 0;
        if (inv.subType === 'CREDIT_NOTE') saleReturnQty += q;
        else if (inv.subType === 'DEBIT_NOTE') purchaseReturnQty += q;
        else if (inv.type === 'PURCHASE') inwardQty += q;
        else outwardQty += q;
      });
    });

    const netMove = inwardQty + saleReturnQty - outwardQty - purchaseReturnQty;
    const derivedOpening = Math.round(((Number(p.stock) || 0) - netMove) * 100) / 100;
    const openingQty = Number(p.openingStock) > 0 ? Number(p.openingStock) : Math.max(0, derivedOpening);
    const costRate = Number(p.purchasePrice) > 0 ? Number(p.purchasePrice) : Number(p.salePrice) || 0;
    const closingQty = Number(p.stock) || 0;
    const closingValue = Math.round(Math.max(0, closingQty) * costRate * 100) / 100;

    return {
      productId: p.id,
      name: p.name,
      hsn: p.hsn || '',
      category: p.category || 'General',
      location: p.location || 'Main Godown',
      openingQty,
      inwardQty,
      outwardQty,
      saleReturnQty,
      purchaseReturnQty,
      closingQty,
      costRate,
      closingValue
    };
  });
}

// --- UPI PAYMENT QR CODE ---
export async function generateUpiQrDataUrl(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
}): Promise<string | null> {
  const upiId = (params.upiId || '').trim();
  if (!upiId || !upiId.includes('@')) return null;
  const amount = Math.max(0, Math.round((Number(params.amount) || 0) * 100) / 100);
  const query = new URLSearchParams({
    pa: upiId,
    pn: (params.payeeName || 'Business').slice(0, 50),
    cu: 'INR'
  });
  if (amount > 0) query.set('am', amount.toFixed(2));
  if (params.note) query.set('tn', params.note.slice(0, 50));
  const uri = `upi://pay?${query.toString()}`;
  try {
    return await QRCode.toDataURL(uri, { width: 180, margin: 1, errorCorrectionLevel: 'M' });
  } catch {
    return null;
  }
}

// --- CUSTOM VOUCHER PREFIX + TIMESTAMP NUMBERING ---
export function getVoucherPrefix(
  type: 'SALE' | 'PURCHASE',
  subType: Invoice['subType'] = 'TAX_INVOICE',
  prefixes?: {
    sale?: string;
    purchase?: string;
    creditNote?: string;
    debitNote?: string;
    proforma?: string;
    challan?: string;
  }
): string {
  const clean = (val: string | undefined, fallback: string) =>
    (val || '').trim().toUpperCase().replace(/[^A-Z0-9/_-]/g, '') || fallback;

  if (subType === 'CREDIT_NOTE') return clean(prefixes?.creditNote, 'CN');
  if (subType === 'DEBIT_NOTE') return clean(prefixes?.debitNote, 'DN');
  if (subType === 'PROFORMA_INVOICE') return clean(prefixes?.proforma, 'PI');
  if (subType === 'DELIVERY_CHALLAN') return clean(prefixes?.challan, 'DC');
  return type === 'SALE' ? clean(prefixes?.sale, 'SL') : clean(prefixes?.purchase, 'PR');
}

export function generateVoucherNumber(
  type: 'SALE' | 'PURCHASE',
  subType: Invoice['subType'] = 'TAX_INVOICE',
  prefixes?: {
    sale?: string;
    purchase?: string;
    creditNote?: string;
    debitNote?: string;
    proforma?: string;
    challan?: string;
  }
): string {
  const prefix = getVoucherPrefix(type, subType, prefixes);
  const sep = prefix.endsWith('/') || prefix.endsWith('-') ? '' : '-';
  return `${prefix}${sep}${Date.now().toString().slice(-6)}`;
}

