
import React, { useMemo, useState, useEffect } from 'react';
import { AppData, Invoice, Transaction } from '../types';
import { FileText, ArrowRightLeft, Landmark, DollarSign, Wallet, Printer, ShieldCheck, ChevronRight, Activity, TrendingUp, TrendingDown, FileSpreadsheet, X, Eye, Calculator, LayoutDashboard, Scale, Briefcase, BookOpen, Clock, Search, CheckCircle2, AlertCircle } from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  AgingBucket,
  buildAgingReport,
  buildCashAndBankBooks,
  buildDayBook,
  buildFinancialYearOptions,
  buildTrialBalance,
  DayBookEntry,
  isDateInRange
} from '../services/tallyEngine';

interface AccountingProps {
  data: AppData;
  initialFilter?: string | null;
}

type DrillDownView = 'REVENUE' | 'PURCHASES' | 'EXPENSES' | 'PROFIT' | 'COLLECTED' | 'GIVEN' | null;
type ReportTab = 'GENERAL' | 'PL' | 'BALANCE_SHEET' | 'GST' | 'DAY_BOOK' | 'TRIAL_BALANCE' | 'CASH_BANK' | 'AGING';

interface UnifiedLedgerEntry {
  id: string;
  date: string;
  description: string;
  ref: string;
  amount: number;
  type: 'DEBIT' | 'CREDIT';
  category: string;
}

const Accounting: React.FC<AccountingProps> = ({ data, initialFilter }) => {
  const [detailView, setDetailView] = useState<DrillDownView>(null);
  const [activeReport, setActiveReport] = useState<ReportTab>('GENERAL');
  const [gstMonth, setGstMonth] = useState(new Date().getMonth());
  const [gstYear, setGstYear] = useState(new Date().getFullYear());
  const [gstSlabSide, setGstSlabSide] = useState<'SALES' | 'PURCHASES'>('SALES');
  const [ledgerDateFrom, setLedgerDateFrom] = useState('');
  const [ledgerDateTo, setLedgerDateTo] = useState('');
  const [selectedFy, setSelectedFy] = useState('ALL');
  const [dayBookType, setDayBookType] = useState<string>('ALL');
  const [dayBookSearch, setDayBookSearch] = useState('');
  const [cashBankTab, setCashBankTab] = useState<'CASH' | 'BANK'>('CASH');
  const [agingSide, setAgingSide] = useState<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  const [agingBucketFilter, setAgingBucketFilter] = useState<AgingBucket | 'ALL'>('ALL');

  const fyOptions = useMemo(
    () => buildFinancialYearOptions(data.invoices, data.transactions),
    [data.invoices, data.transactions]
  );

  const handleSelectFy = (fyId: string) => {
    setSelectedFy(fyId);
    const opt = fyOptions.find(o => o.id === fyId);
    if (!opt || fyId === 'ALL') {
      setLedgerDateFrom('');
      setLedgerDateTo('');
    } else {
      setLedgerDateFrom(opt.startDate);
      setLedgerDateTo(opt.endDate);
    }
  };

  const applyDatePreset = (preset: 'ALL' | 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QTR' | 'THIS_FY') => {
    const now = new Date();
    const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (preset === 'ALL') {
      setSelectedFy('ALL');
      setLedgerDateFrom('');
      setLedgerDateTo('');
      return;
    }
    if (preset === 'THIS_MONTH') {
      setSelectedFy('CUSTOM');
      setLedgerDateFrom(fmt(new Date(now.getFullYear(), now.getMonth(), 1)));
      setLedgerDateTo(fmt(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
      return;
    }
    if (preset === 'LAST_MONTH') {
      setSelectedFy('CUSTOM');
      setLedgerDateFrom(fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setLedgerDateTo(fmt(new Date(now.getFullYear(), now.getMonth(), 0)));
      return;
    }
    if (preset === 'THIS_QTR') {
      setSelectedFy('CUSTOM');
      const qStart = Math.floor(now.getMonth() / 3) * 3;
      setLedgerDateFrom(fmt(new Date(now.getFullYear(), qStart, 1)));
      setLedgerDateTo(fmt(new Date(now.getFullYear(), qStart + 3, 0)));
      return;
    }
    if (preset === 'THIS_FY') {
      const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      setSelectedFy(`${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`);
      setLedgerDateFrom(fmt(new Date(fyStartYear, 3, 1)));
      setLedgerDateTo(fmt(new Date(fyStartYear + 1, 2, 31)));
    }
  };

  const isInLedgerRange = (dateStr: string) => isDateInRange(dateStr, ledgerDateFrom, ledgerDateTo);

  const periodLabel = useMemo(() => {
    if (!ledgerDateFrom && !ledgerDateTo) return 'All Time';
    if (ledgerDateFrom && ledgerDateTo) return `${new Date(ledgerDateFrom).toLocaleDateString('en-IN')} – ${new Date(ledgerDateTo).toLocaleDateString('en-IN')}`;
    if (ledgerDateFrom) return `From ${new Date(ledgerDateFrom).toLocaleDateString('en-IN')}`;
    return `Up to ${new Date(ledgerDateTo).toLocaleDateString('en-IN')}`;
  }, [ledgerDateFrom, ledgerDateTo]);

  useEffect(() => {
    if (initialFilter) {
       if (initialFilter === 'REVENUE') setDetailView('REVENUE');
       else if (initialFilter === 'PURCHASES') setDetailView('PURCHASES');
       else if (initialFilter === 'EXPENSES') setDetailView('EXPENSES');
       else if (initialFilter === 'COLLECTED') setDetailView('COLLECTED');
       else if (initialFilter === 'GIVEN') setDetailView('GIVEN');
    }
  }, [initialFilter]);

  const filteredLedgerInvoices = useMemo(() => data.invoices.filter(i => isInLedgerRange(i.date)), [data.invoices, ledgerDateFrom, ledgerDateTo]);
  const filteredLedgerTransactions = useMemo(
    () => data.transactions.filter(t => isInLedgerRange(t.date)).slice().sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0)),
    [data.transactions, ledgerDateFrom, ledgerDateTo]
  );

  const isExpenseTx = (t: Transaction) =>
    t.type === 'DEBIT' &&
    t.category !== 'Purchase' &&
    t.category !== 'Contra' &&
    t.category !== 'Journal' &&
    t.voucherType !== 'CONTRA' &&
    t.voucherType !== 'JOURNAL';

  const stats = useMemo(() => {
    const grossSales = filteredLedgerInvoices
      .filter(i => i.type === 'SALE' && i.subType !== 'CREDIT_NOTE' && i.subType !== 'PROFORMA_INVOICE')
      .reduce((acc, i) => acc + i.grandTotal, 0);
    const salesReturns = filteredLedgerInvoices
      .filter(i => i.subType === 'CREDIT_NOTE')
      .reduce((acc, i) => acc + i.grandTotal, 0);
    const revenue = Math.round((grossSales - salesReturns) * 100) / 100;

    const grossPurchases = filteredLedgerInvoices
      .filter(i => i.type === 'PURCHASE' && i.subType !== 'DEBIT_NOTE' && i.subType !== 'PROFORMA_INVOICE')
      .reduce((acc, i) => acc + i.grandTotal, 0);
    const purchaseReturns = filteredLedgerInvoices
      .filter(i => i.subType === 'DEBIT_NOTE')
      .reduce((acc, i) => acc + i.grandTotal, 0);
    const purchases = Math.round((grossPurchases - purchaseReturns) * 100) / 100;

    const expenses = filteredLedgerTransactions.filter(isExpenseTx).reduce((acc, t) => acc + t.amount, 0);
    const profit = Math.round((revenue - purchases - expenses) * 100) / 100;

    const stockValue = data.products.reduce((acc, p) => acc + Math.max(0, p.stock) * (p.purchasePrice || p.salePrice || 0), 0);
    const debtors = data.customers.reduce((acc, c) => acc + Math.max(0, c.outstandingBalance), 0);
    const creditors = data.suppliers.reduce((acc, s) => acc + Math.max(0, s.outstandingBalance), 0);
    const netCash = data.transactions
      .filter(t => t.voucherType !== 'CONTRA' && t.category !== 'Contra' && t.voucherType !== 'JOURNAL' && t.category !== 'Journal')
      .reduce((acc, t) => acc + (t.type === 'CREDIT' ? t.amount : -t.amount), 0);

    return { revenue, grossSales, salesReturns, purchases, grossPurchases, purchaseReturns, expenses, profit, stockValue, debtors, creditors, netCash };
  }, [filteredLedgerInvoices, filteredLedgerTransactions, data.products, data.customers, data.suppliers, data.transactions]);

  const dayBookEntries = useMemo(
    () => buildDayBook(filteredLedgerInvoices, filteredLedgerTransactions),
    [filteredLedgerInvoices, filteredLedgerTransactions]
  );

  const filteredDayBook = useMemo(() => {
    const q = dayBookSearch.trim().toLowerCase();
    return dayBookEntries.filter(e => {
      if (dayBookType !== 'ALL' && e.voucherType !== dayBookType) return false;
      if (q && !e.particulars.toLowerCase().includes(q) && !e.voucherNo.toLowerCase().includes(q) && !(e.ref || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [dayBookEntries, dayBookType, dayBookSearch]);

  const trialBalance = useMemo(
    () => buildTrialBalance(data, filteredLedgerInvoices, filteredLedgerTransactions),
    [data, filteredLedgerInvoices, filteredLedgerTransactions]
  );

  const cashAndBank = useMemo(
    () => buildCashAndBankBooks(filteredLedgerTransactions),
    [filteredLedgerTransactions]
  );

  const agingReport = useMemo(
    () => buildAgingReport(data.invoices, agingSide),
    [data.invoices, agingSide]
  );

  const filteredAgingBills = useMemo(
    () => (agingBucketFilter === 'ALL' ? agingReport.bills : agingReport.bills.filter(b => b.bucket === agingBucketFilter)),
    [agingReport.bills, agingBucketFilter]
  );

  const handlePrintLedger = () => {
    setTimeout(() => {
      window.print();
    }, 200);
  };

  const getItemTaxable = (item: { quantity: number; rate: number; amount: number; cgst?: number; sgst?: number; igst?: number }) => {
    const tax = (item.cgst || 0) + (item.sgst || 0) + (item.igst || 0);
    const qtyRate = Number(item.quantity) * Number(item.rate);
    if (Number.isFinite(qtyRate) && qtyRate > 0) return qtyRate;
    return Math.max(0, (Number(item.amount) || 0) - tax);
  };

  const getItemEffectiveRate = (item: { gstRate: number; cgst?: number; sgst?: number; igst?: number }) => {
    const tax = (item.cgst || 0) + (item.sgst || 0) + (item.igst || 0);
    if (tax <= 0) return 0;
    const raw = Number(item.gstRate);
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  };

  const gstYearOptions = useMemo(() => {
    const maxYear = Math.max(2027, new Date().getFullYear() + 1);
    const years = new Set<number>();
    for (let y = 2023; y <= maxYear; y++) years.add(y);
    data.invoices.forEach(inv => {
      const y = new Date(inv.date).getFullYear();
      if (Number.isFinite(y) && y > 2000 && y < 2100) years.add(y);
    });
    return Array.from(years).sort((a, b) => a - b);
  }, [data.invoices]);

  const gstSummaryData = useMemo(() => {
    const inPeriod = (i: Invoice) => {
      if (i.subType === 'PROFORMA_INVOICE') return false;
      const d = new Date(i.date);
      return d.getMonth() === gstMonth && d.getFullYear() === gstYear;
    };

    const sales = data.invoices.filter(i => inPeriod(i) && i.type === 'SALE' && i.subType !== 'CREDIT_NOTE');
    const creditNotes = data.invoices.filter(i => inPeriod(i) && i.subType === 'CREDIT_NOTE');
    const purchases = data.invoices.filter(i => inPeriod(i) && i.type === 'PURCHASE' && i.subType !== 'DEBIT_NOTE');
    const debitNotes = data.invoices.filter(i => inPeriod(i) && i.subType === 'DEBIT_NOTE');

    const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

    const buildSlabSummary = (invs: Invoice[], returns: Invoice[] = []) => {
      const baseSlabs = [5, 12, 18, 28];
      const map = new Map<number, { rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; gross: number; lineCount: number }>();

      baseSlabs.forEach(rate => {
        map.set(rate, { rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, gross: 0, lineCount: 0 });
      });

      const applyList = (list: Invoice[], sign: 1 | -1) => {
        list.forEach(inv => {
          inv.items.forEach(item => {
            const rate = getItemEffectiveRate(item);
            const taxable = getItemTaxable(item) * sign;
            const cgst = (Number(item.cgst) || 0) * sign;
            const sgst = (Number(item.sgst) || 0) * sign;
            const igst = (Number(item.igst) || 0) * sign;
            const totalTax = cgst + sgst + igst;
            const gross = taxable + totalTax;

            const existing = map.get(rate) || { rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, gross: 0, lineCount: 0 };
            existing.taxable += taxable;
            existing.cgst += cgst;
            existing.sgst += sgst;
            existing.igst += igst;
            existing.totalTax += totalTax;
            existing.gross += gross;
            existing.lineCount += 1;
            map.set(rate, existing);
          });
        });
      };

      applyList(invs, 1);
      applyList(returns, -1);

      const rows = Array.from(map.values())
        .sort((a, b) => a.rate - b.rate)
        .map(r => ({
          ...r,
          taxable: round2(r.taxable),
          cgst: round2(r.cgst),
          sgst: round2(r.sgst),
          igst: round2(r.igst),
          totalTax: round2(r.totalTax),
          gross: round2(r.gross)
        }));

      const totals = rows.reduce(
        (acc, r) => ({
          taxable: round2(acc.taxable + r.taxable),
          cgst: round2(acc.cgst + r.cgst),
          sgst: round2(acc.sgst + r.sgst),
          igst: round2(acc.igst + r.igst),
          totalTax: round2(acc.totalTax + r.totalTax),
          gross: round2(acc.gross + r.gross),
          lineCount: acc.lineCount + r.lineCount
        }),
        { taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, gross: 0, lineCount: 0 }
      );

      return { rows, totals };
    };

    const outwardSlabs = buildSlabSummary(sales, creditNotes);
    const inwardSlabs = buildSlabSummary(purchases, debitNotes);

    const allRates = Array.from(new Set([
      ...outwardSlabs.rows.map(r => r.rate),
      ...inwardSlabs.rows.map(r => r.rate)
    ])).sort((a, b) => a - b);

    const netBySlab = allRates.map(rate => {
      const out = outwardSlabs.rows.find(r => r.rate === rate);
      const inn = inwardSlabs.rows.find(r => r.rate === rate);
      const outTax = out ? out.totalTax : 0;
      const inTax = inn ? inn.totalTax : 0;
      return {
        rate,
        outwardTaxable: out ? out.taxable : 0,
        outwardTax: outTax,
        inwardTaxable: inn ? inn.taxable : 0,
        inwardItc: inTax,
        netPayable: round2(outTax - inTax)
      };
    });

    const calcTotals = (invs: Invoice[], returns: Invoice[] = []) => {
      let taxable = 0, cgst = 0, sgst = 0, igst = 0;
      const apply = (list: Invoice[], sign: 1 | -1) => {
        list.forEach(inv => {
          inv.items.forEach(item => {
            taxable += getItemTaxable(item) * sign;
            cgst += (Number(item.cgst) || 0) * sign;
            sgst += (Number(item.sgst) || 0) * sign;
            igst += (Number(item.igst) || 0) * sign;
          });
        });
      };
      apply(invs, 1);
      apply(returns, -1);
      taxable = round2(taxable);
      cgst = round2(cgst);
      sgst = round2(sgst);
      igst = round2(igst);
      return { taxable, cgst, sgst, igst, totalTax: round2(cgst + sgst + igst), total: round2(taxable + cgst + sgst + igst) };
    };

    // HSN Summary (Outward Sales minus Credit Notes)
    const hsnMap = new Map<string, { hsn: string; rate: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number; total: number }>();
    const addHsn = (list: Invoice[], sign: 1 | -1) => {
      list.forEach(inv => {
        inv.items.forEach(item => {
          const hsn = (item.hsn || 'UNCLASSIFIED').trim() || 'UNCLASSIFIED';
          const rate = getItemEffectiveRate(item);
          const key = `${hsn}__${rate}`;
          const taxable = getItemTaxable(item) * sign;
          const cgst = (Number(item.cgst) || 0) * sign;
          const sgst = (Number(item.sgst) || 0) * sign;
          const igst = (Number(item.igst) || 0) * sign;
          const cur = hsnMap.get(key) || { hsn, rate, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
          cur.qty = round2(cur.qty + (Number(item.quantity) || 0) * sign);
          cur.taxable = round2(cur.taxable + taxable);
          cur.cgst = round2(cur.cgst + cgst);
          cur.sgst = round2(cur.sgst + sgst);
          cur.igst = round2(cur.igst + igst);
          cur.total = round2(cur.total + taxable + cgst + sgst + igst);
          hsnMap.set(key, cur);
        });
      });
    };
    addHsn(sales, 1);
    addHsn(creditNotes, -1);
    const hsnSummary = Array.from(hsnMap.values()).sort((a, b) => a.hsn.localeCompare(b.hsn));

    const b2b = sales.filter(i => !!i.partyGstin);
    const b2c = sales.filter(i => !i.partyGstin);

    return {
      sales,
      creditNotes,
      purchases,
      debitNotes,
      b2bCount: b2b.length,
      b2cCount: b2c.length,
      b2bStats: calcTotals(b2b),
      b2cStats: calcTotals(b2c),
      creditNoteStats: calcTotals(creditNotes),
      debitNoteStats: calcTotals(debitNotes),
      outward: calcTotals(sales, creditNotes),
      inward: calcTotals(purchases, debitNotes),
      outwardSlabs,
      inwardSlabs,
      netBySlab,
      hsnSummary
    };
  }, [data.invoices, gstMonth, gstYear]);

  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();

    if (activeReport === 'GST') {
      const monthLabel = new Date(gstYear, gstMonth).toLocaleString('default', { month: 'short' });
      const fileName = `GST_Rate_Summary_${monthLabel}_${gstYear}`;

      const formatSlabSheet = (slabs: typeof gstSummaryData.outwardSlabs) => {
        const rows = slabs.rows.map(r => ({
          'GST Rate (%)': r.rate === 0 ? '0% (Exempt/Nil)' : `${r.rate}%`,
          'Line Items': r.lineCount,
          'Taxable Value (₹)': r.taxable,
          'CGST (₹)': r.cgst,
          'SGST (₹)': r.sgst,
          'IGST (₹)': r.igst,
          'Total Tax (₹)': r.totalTax,
          'Gross Value (₹)': r.gross
        }));
        rows.push({
          'GST Rate (%)': 'TOTAL',
          'Line Items': slabs.totals.lineCount,
          'Taxable Value (₹)': slabs.totals.taxable,
          'CGST (₹)': slabs.totals.cgst,
          'SGST (₹)': slabs.totals.sgst,
          'IGST (₹)': slabs.totals.igst,
          'Total Tax (₹)': slabs.totals.totalTax,
          'Gross Value (₹)': slabs.totals.gross
        });
        return rows;
      };

      const netRows = gstSummaryData.netBySlab.map(r => ({
        'GST Rate (%)': r.rate === 0 ? '0% (Exempt/Nil)' : `${r.rate}%`,
        'Outward Taxable (₹)': r.outwardTaxable,
        'Output Tax (₹)': r.outwardTax,
        'Inward Taxable (₹)': r.inwardTaxable,
        'Eligible ITC (₹)': r.inwardItc,
        'Net Tax / (ITC C/F) (₹)': r.netPayable
      }));
      netRows.push({
        'GST Rate (%)': 'TOTAL',
        'Outward Taxable (₹)': gstSummaryData.outwardSlabs.totals.taxable,
        'Output Tax (₹)': gstSummaryData.outwardSlabs.totals.totalTax,
        'Inward Taxable (₹)': gstSummaryData.inwardSlabs.totals.taxable,
        'Eligible ITC (₹)': gstSummaryData.inwardSlabs.totals.totalTax,
        'Net Tax / (ITC C/F) (₹)': Math.round((gstSummaryData.outwardSlabs.totals.totalTax - gstSummaryData.inwardSlabs.totals.totalTax) * 100) / 100
      });

      const buildRegisterRows = (invs: Invoice[], label: string) =>
        invs.flatMap(inv =>
          inv.items.map(item => {
            const taxable = Math.round(getItemTaxable(item) * 100) / 100;
            const cgst = Math.round((Number(item.cgst) || 0) * 100) / 100;
            const sgst = Math.round((Number(item.sgst) || 0) * 100) / 100;
            const igst = Math.round((Number(item.igst) || 0) * 100) / 100;
            const totalTax = Math.round((cgst + sgst + igst) * 100) / 100;
            return {
              'Type': label,
              'Voucher No': inv.invoiceNo,
              'Date': new Date(inv.date).toLocaleDateString('en-IN'),
              'Party': inv.partyName,
              'GSTIN': inv.partyGstin || (label === 'Sale' ? 'B2C' : 'Unregistered'),
              'Item': item.productName,
              'HSN': item.hsn || '',
              'Qty': item.quantity,
              'GST Rate (%)': getItemEffectiveRate(item),
              'Taxable Value (₹)': taxable,
              'CGST (₹)': cgst,
              'SGST (₹)': sgst,
              'IGST (₹)': igst,
              'Total Tax (₹)': totalTax,
              'Gross Line Total (₹)': Math.round((taxable + totalTax) * 100) / 100
            };
          })
        );

      const lineRegister = [
        ...buildRegisterRows(gstSummaryData.sales, 'Sale'),
        ...buildRegisterRows(gstSummaryData.creditNotes, 'Credit Note (Sale Return)'),
        ...buildRegisterRows(gstSummaryData.purchases, 'Purchase'),
        ...buildRegisterRows(gstSummaryData.debitNotes, 'Debit Note (Purchase Return)')
      ];

      const hsnRows = gstSummaryData.hsnSummary.map(r => ({
        'HSN Code': r.hsn,
        'GST Rate (%)': r.rate,
        'Net Qty': r.qty,
        'Taxable Value (₹)': r.taxable,
        'CGST (₹)': r.cgst,
        'SGST (₹)': r.sgst,
        'IGST (₹)': r.igst,
        'Total Value (₹)': r.total
      }));

      const cdnrRows = [
        ...gstSummaryData.creditNotes.map(inv => ({
          'Note Type': 'Credit Note (Sale Return)',
          'Voucher No': inv.invoiceNo,
          'Against Invoice': inv.againstInvoiceNo || '',
          'Date': new Date(inv.date).toLocaleDateString('en-IN'),
          'Party': inv.partyName,
          'GSTIN': inv.partyGstin || 'B2C',
          'Taxable (₹)': inv.subTotal,
          'GST (₹)': inv.totalGst,
          'Total (₹)': inv.grandTotal
        })),
        ...gstSummaryData.debitNotes.map(inv => ({
          'Note Type': 'Debit Note (Purchase Return)',
          'Voucher No': inv.invoiceNo,
          'Against Invoice': inv.againstInvoiceNo || '',
          'Date': new Date(inv.date).toLocaleDateString('en-IN'),
          'Party': inv.partyName,
          'GSTIN': inv.partyGstin || 'Unregistered',
          'Taxable (₹)': inv.subTotal,
          'GST (₹)': inv.totalGst,
          'Total (₹)': inv.grandTotal
        }))
      ];

      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(formatSlabSheet(gstSummaryData.outwardSlabs)), 'Outward GST (Sales)');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(formatSlabSheet(gstSummaryData.inwardSlabs)), 'Inward GST (Purchases)');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(netRows), 'Net GST Summary');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(hsnRows), 'HSN Summary');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(cdnrRows), 'CDNR Notes');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(lineRegister), 'Invoice Line Register');
      XLSX.writeFile(workbook, `${fileName}.xlsx`);
      return;
    }

    if (activeReport === 'DAY_BOOK') {
      const rows = filteredDayBook.map(e => ({
        Date: new Date(e.date).toLocaleDateString('en-IN'),
        'Voucher Type': e.voucherType,
        'Voucher No': e.voucherNo,
        Particulars: e.particulars,
        Mode: e.mode || '',
        'Txn Ref': e.ref || '',
        'Debit (₹)': e.debit,
        'Credit (₹)': e.credit
      }));
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Day Book');
      XLSX.writeFile(workbook, `Day_Book_${ledgerDateFrom || 'All'}_${ledgerDateTo || 'Now'}.xlsx`);
      return;
    }

    if (activeReport === 'TRIAL_BALANCE') {
      const rows = trialBalance.rows.map(r => ({
        Group: r.group,
        Ledger: r.ledger,
        'Debit (₹)': r.debit,
        'Credit (₹)': r.credit
      }));
      rows.push({
        Group: 'TOTAL',
        Ledger: '',
        'Debit (₹)': trialBalance.totalDebit,
        'Credit (₹)': trialBalance.totalCredit
      });
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Trial Balance');
      XLSX.writeFile(workbook, `Trial_Balance_${selectedFy || 'All'}.xlsx`);
      return;
    }

    if (activeReport === 'CASH_BANK') {
      const formatBook = (list: typeof cashAndBank.cashEntries) =>
        list.map(e => ({
          Date: new Date(e.date).toLocaleDateString('en-IN'),
          Particulars: e.particulars,
          Ref: e.ref,
          Mode: e.mode,
          'Inflow (₹)': e.inflow,
          'Outflow (₹)': e.outflow,
          'Running Balance (₹)': e.runningBalance
        }));
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(formatBook(cashAndBank.cashEntries)), 'Cash Book');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(formatBook(cashAndBank.bankEntries)), 'Bank & UPI Book');
      XLSX.writeFile(workbook, `Cash_Bank_Book_${ledgerDateFrom || 'All'}_${ledgerDateTo || 'Now'}.xlsx`);
      return;
    }

    if (activeReport === 'AGING') {
      const rows = filteredAgingBills.map(b => ({
        'Invoice No': b.invoiceNo,
        Date: new Date(b.date).toLocaleDateString('en-IN'),
        Party: b.partyName,
        'Age (Days)': b.ageDays,
        Bucket: b.bucket,
        'Bill Total (₹)': b.grandTotal,
        'Paid (₹)': b.amountPaid,
        'Due Amount (₹)': b.dueAmount
      }));
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), `${agingSide}_Aging`);
      XLSX.writeFile(workbook, `Bills_${agingSide}_Aging.xlsx`);
      return;
    }

    if (activeReport === 'PL') {
      const expenseCats = Array.from(new Set(filteredLedgerTransactions.filter(isExpenseTx).map(t => t.category)));
      const plRows = [
        { Section: 'Operating Revenue', Item: 'Sales Income (Net of Returns)', 'Amount (₹)': stats.revenue },
        { Section: 'COGS', Item: 'Purchases (Net of Returns)', 'Amount (₹)': -stats.purchases },
        ...expenseCats.map(cat => ({
          Section: 'Indirect Expenses',
          Item: cat,
          'Amount (₹)': -filteredLedgerTransactions.filter(t => isExpenseTx(t) && t.category === cat).reduce((acc, t) => acc + t.amount, 0)
        })),
        { Section: 'Bottom Line', Item: `Net Profit / Surplus (${periodLabel})`, 'Amount (₹)': stats.profit }
      ];
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(plRows), 'Profit & Loss');
      XLSX.writeFile(workbook, `Usha_PL_${ledgerDateFrom || 'All'}_${ledgerDateTo || 'Now'}.xlsx`);
      return;
    }

    const exportData = filteredLedgerTransactions.map(t => ({
      'Date': new Date(t.date).toLocaleDateString('en-IN'),
      'Category': t.category,
      'Mode': t.paymentMode || '',
      'Txn ID / Ref #': t.paymentRef || '',
      'Description': t.description,
      'Type': t.type,
      'Debit (-)': t.type === 'DEBIT' ? t.amount : 0,
      'Credit (+)': t.type === 'CREDIT' ? t.amount : 0
    }));
    const fileName = `Usha_Ledger_${ledgerDateFrom || 'All'}_${ledgerDateTo || new Date().toISOString().split('T')[0]}`;
    const worksheet = XLSX.utils.json_to_sheet(exportData);
    XLSX.utils.book_append_sheet(workbook, worksheet, 'General Ledger');
    XLSX.writeFile(workbook, `${fileName}.xlsx`);
  };

  const detailRecords = useMemo(() => {
    const byDateDesc = (a: { date: string; invoiceNo?: string }, b: { date: string; invoiceNo?: string }) => {
      const diff = (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0);
      if (diff !== 0) return diff;
      if (a.invoiceNo && b.invoiceNo) return b.invoiceNo.localeCompare(a.invoiceNo, undefined, { numeric: true });
      return 0;
    };
    if (detailView === 'REVENUE') return filteredLedgerInvoices.filter(i => i.type === 'SALE' && i.subType !== 'PROFORMA_INVOICE').slice().sort(byDateDesc);
    if (detailView === 'PURCHASES') return filteredLedgerInvoices.filter(i => i.type === 'PURCHASE' && i.subType !== 'PROFORMA_INVOICE').slice().sort(byDateDesc);
    if (detailView === 'EXPENSES') return filteredLedgerTransactions.filter(isExpenseTx).slice().sort(byDateDesc);
    
    if (detailView === 'COLLECTED') {
      const entries: UnifiedLedgerEntry[] = [];
      filteredLedgerInvoices.filter(i => i.type === 'SALE' && i.amountPaid > 0).forEach(i => {
        entries.push({ id: i.id, date: i.date, description: `Receipt [${i.paymentMode || 'CASH'}${i.paymentRef ? ` • Ref: ${i.paymentRef}` : ''}]: ${i.partyName}`, ref: i.invoiceNo, amount: i.amountPaid, type: 'CREDIT', category: 'Sale' });
      });
      filteredLedgerTransactions.filter(t => t.type === 'CREDIT' && t.category === 'Payment').forEach(t => {
        entries.push({ id: t.id, date: t.date, description: t.description, ref: t.paymentRef || 'TX', amount: t.amount, type: 'CREDIT', category: 'Payment' });
      });
      return entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }

    if (detailView === 'GIVEN') {
      const entries: UnifiedLedgerEntry[] = [];
      filteredLedgerInvoices.filter(i => i.type === 'PURCHASE' && i.amountPaid > 0).forEach(i => {
        entries.push({ id: i.id, date: i.date, description: `Settlement [${i.paymentMode || 'CASH'}${i.paymentRef ? ` • Ref: ${i.paymentRef}` : ''}]: ${i.partyName}`, ref: i.invoiceNo, amount: i.amountPaid, type: 'DEBIT', category: 'Purchase' });
      });
      filteredLedgerTransactions.filter(t => t.type === 'DEBIT' && t.category !== 'Purchase').forEach(t => {
        entries.push({ id: t.id, date: t.date, description: t.description, ref: t.paymentRef || 'TX', amount: t.amount, type: 'DEBIT', category: t.category });
      });
      return entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }
    return [];
  }, [detailView, filteredLedgerInvoices, filteredLedgerTransactions]);

  return (
    <div className="space-y-8 animate-in fade-in duration-700 pb-20">
      <style>{`
        @media print {
          html, body { height: auto !important; overflow: visible !important; background: white !important; padding: 0 !important; margin: 0 !important; }
          .no-print, header, aside, nav, button { display: none !important; visibility: hidden !important; }
          #root, main, #root > div { display: block !important; position: static !important; width: 100% !important; overflow: visible !important; height: auto !important; padding: 0 !important; margin: 0 !important; }
          #printable-report { display: block !important; visibility: visible !important; position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; padding: 20mm !important; margin: 0 !important; background: white !important; border: none !important; box-shadow: none !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          #printable-report * { visibility: visible !important; }
          @page { margin: 0; size: auto; }
        }
      `}</style>

      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 no-print">
         <div className="flex flex-wrap bg-white p-1.5 rounded-[1.5rem] border border-slate-200 shadow-sm gap-1">
            <button onClick={() => setActiveReport('GENERAL')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'GENERAL' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>Transactions</button>
            <button onClick={() => setActiveReport('DAY_BOOK')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'DAY_BOOK' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>Day Book</button>
            <button onClick={() => setActiveReport('TRIAL_BALANCE')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'TRIAL_BALANCE' ? 'bg-violet-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>Trial Bal.</button>
            <button onClick={() => setActiveReport('CASH_BANK')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'CASH_BANK' ? 'bg-teal-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>Cash / Bank</button>
            <button onClick={() => setActiveReport('AGING')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'AGING' ? 'bg-rose-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>Aging</button>
            <button onClick={() => setActiveReport('PL')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'PL' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>P &amp; L</button>
            <button onClick={() => setActiveReport('BALANCE_SHEET')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'BALANCE_SHEET' ? 'bg-emerald-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>Balance Sheet</button>
            <button onClick={() => setActiveReport('GST')} className={`px-4 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${activeReport === 'GST' ? 'bg-amber-500 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800'}`}>GST</button>
         </div>
         <div className="flex gap-3 shrink-0">
            <button onClick={exportToExcel} className="px-5 py-3 bg-emerald-50 text-emerald-600 text-[10px] font-black rounded-2xl uppercase tracking-widest border border-emerald-100 hover:bg-emerald-600 hover:text-white transition-all shadow-sm flex items-center gap-2"><FileSpreadsheet size={16} /> Export .xlsx</button>
            <button onClick={handlePrintLedger} className="px-5 py-3 bg-white border-2 border-slate-100 hover:border-slate-200 rounded-2xl text-[10px] font-black text-slate-700 transition-all flex items-center gap-2 uppercase tracking-widest shadow-sm"><Printer size={16} className="text-blue-600" /> Print</button>
         </div>
      </div>

      <div id="printable-report">
        <div className="hidden print:block mb-12 border-b-4 border-slate-900 pb-10">
           <div className="flex justify-between items-start">
              <div>
                 <h1 className="text-4xl font-black uppercase tracking-tighter">{data.companyProfile.name}</h1>
                 <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-2">{data.companyProfile.address}</p>
                 <p className="text-xs font-black text-blue-600 uppercase mt-1">GSTIN: {data.companyProfile.gstin}</p>
              </div>
              <div className="text-right">
                 <h2 className="text-2xl font-black uppercase tracking-widest text-slate-400">
                    {activeReport === 'PL' ? 'Profit & Loss Statement' : activeReport === 'BALANCE_SHEET' ? 'Balance Sheet Snapshot' : activeReport === 'GST' ? 'GST Filing Summaries' : activeReport === 'DAY_BOOK' ? 'Tally Day Book' : activeReport === 'TRIAL_BALANCE' ? 'Trial Balance' : activeReport === 'CASH_BANK' ? (cashBankTab === 'CASH' ? 'Cash Book' : 'Bank / UPI Book') : activeReport === 'AGING' ? `Bills ${agingSide === 'RECEIVABLE' ? 'Receivable' : 'Payable'} Aging` : 'General Ledger Audit'}
                 </h2>
                 <p className="text-[10px] font-black text-slate-500 uppercase mt-2">
                   {activeReport === 'GST' ? `${new Date(gstYear, gstMonth).toLocaleString('default', { month: 'long' })} ${gstYear}` : activeReport === 'BALANCE_SHEET' || activeReport === 'AGING' ? `As of ${new Date().toLocaleDateString('en-IN')}` : `Period: ${periodLabel}`}
                 </p>
              </div>
           </div>
        </div>

        {(activeReport === 'GENERAL' || activeReport === 'PL' || activeReport === 'DAY_BOOK' || activeReport === 'TRIAL_BALANCE' || activeReport === 'CASH_BANK') && (
          <div className="mb-6 bg-white px-5 py-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">FY:</span>
              <select
                value={selectedFy}
                onChange={e => handleSelectFy(e.target.value)}
                className="bg-slate-900 text-white rounded-xl px-3 py-1.5 text-[10px] font-black uppercase tracking-wider outline-none"
              >
                {fyOptions.map(fy => (
                  <option key={fy.id} value={fy.id}>{fy.label}</option>
                ))}
                {selectedFy === 'CUSTOM' && <option value="CUSTOM">Custom Range</option>}
              </select>
              {([
                { id: 'ALL', label: 'All' },
                { id: 'THIS_MONTH', label: 'This Month' },
                { id: 'LAST_MONTH', label: 'Last Month' },
                { id: 'THIS_QTR', label: 'This Qtr' },
                { id: 'THIS_FY', label: 'This FY' }
              ] as const).map(p => (
                <button
                  key={p.id}
                  onClick={() => applyDatePreset(p.id)}
                  className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-600 transition-all"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={ledgerDateFrom}
                onChange={e => { setSelectedFy('CUSTOM'); setLedgerDateFrom(e.target.value); }}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold outline-none focus:border-blue-500"
                title="From Date"
              />
              <span className="text-[10px] font-black text-slate-400">to</span>
              <input
                type="date"
                value={ledgerDateTo}
                onChange={e => { setSelectedFy('CUSTOM'); setLedgerDateTo(e.target.value); }}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold outline-none focus:border-blue-500"
                title="To Date"
              />
              {(ledgerDateFrom || ledgerDateTo) && (
                <button
                  onClick={() => applyDatePreset('ALL')}
                  className="px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase text-rose-600 bg-rose-50 hover:bg-rose-100 transition-all"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {activeReport === 'GENERAL' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-[700px]">
              <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50 no-print">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-slate-900 text-white rounded-2xl shadow-xl"><FileText size={24}/></div>
                  <div><h3 className="font-black text-slate-800 text-lg uppercase tracking-tight">{detailView ? detailView.replace('_', ' ') + ' Detail' : 'Master Transaction Log'}</h3><p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">General Ledger View</p></div>
                </div>
                {detailView && <button onClick={() => setDetailView(null)} className="p-3 text-slate-400 hover:text-rose-500 transition-colors"><X size={24}/></button>}
              </div>
              <div className="overflow-x-auto flex-1">
                {detailView ? (
                  <table className="w-full text-left">
                    <thead className="bg-slate-50/50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                      <tr><th className="px-8 py-6">Date</th><th className="px-6 py-6">Entity/Description</th><th className="px-6 py-6 text-center">Reference</th><th className="px-8 py-6 text-right">Value (₹)</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {detailRecords.map((entry: any) => (
                        <tr key={entry.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-8 py-5 text-xs font-bold text-slate-500">{new Date(entry.date).toLocaleDateString()}</td>
                          <td className="px-6 py-5 text-xs font-black text-slate-700 uppercase">{entry.partyName || entry.description}</td>
                          <td className="px-6 py-5 text-center"><span className="px-2 py-0.5 bg-slate-100 rounded text-[9px] font-black text-slate-500 uppercase">{entry.invoiceNo || entry.ref || 'DIR'}</span></td>
                          <td className={`px-8 py-5 text-right font-black text-base tabular-nums ${entry.type === 'CREDIT' ? 'text-emerald-600' : 'text-rose-600'}`}>₹{entry.grandTotal?.toLocaleString() || entry.amount?.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-slate-50/50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                      <tr><th className="px-8 py-6">Timeline</th><th className="px-6 py-6">Description</th><th className="px-6 py-6 text-center">Category</th><th className="px-6 py-6 text-right">Debit (-)</th><th className="px-8 py-6 text-right">Credit (+)</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {filteredLedgerTransactions.map(t => (
                        <tr key={t.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-8 py-5"><span className="font-black text-slate-600 text-xs tabular-nums">{new Date(t.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })}</span></td>
                          <td className="px-6 py-5 text-xs font-bold text-slate-700 uppercase truncate max-w-xs">
                            {t.description}
                            {t.paymentRef && <span className="ml-2 inline-block px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[9px] font-black">Txn: {t.paymentRef}</span>}
                          </td>
                          <td className="px-6 py-5 text-center"><span className="px-3 py-1 rounded-xl bg-white border border-slate-100 text-slate-400 font-black text-[8px] uppercase tracking-widest">{t.category}</span></td>
                          <td className="px-6 py-5 text-right text-rose-600 font-black tabular-nums text-xs">{t.type === 'DEBIT' ? `₹${t.amount.toLocaleString('en-IN')}` : '—'}</td>
                          <td className="px-8 py-5 text-right text-emerald-600 font-black tabular-nums text-xs">{t.type === 'CREDIT' ? `₹${t.amount.toLocaleString('en-IN')}` : '—'}</td>
                        </tr>
                      ))}
                      {filteredLedgerTransactions.length === 0 && (
                        <tr><td colSpan={5} className="py-16 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">No transactions in selected period</td></tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            <div className="space-y-6 no-print">
               <AccountStatCard title="Total Revenue" amount={stats.revenue} color="blue" icon={<DollarSign size={20}/>} active={detailView === 'REVENUE'} onClick={() => setDetailView('REVENUE')} />
               <AccountStatCard title="Procurement Spend" amount={stats.purchases} color="rose" icon={<ArrowRightLeft size={20}/>} active={detailView === 'PURCHASES'} onClick={() => setDetailView('PURCHASES')} />
               <AccountStatCard title="Indirect Expenses" amount={stats.expenses} color="amber" icon={<Wallet size={20}/>} active={detailView === 'EXPENSES'} onClick={() => setDetailView('EXPENSES')} />
               <div className="bg-slate-900 p-8 rounded-[2.5rem] text-white shadow-2xl space-y-6 border border-white/5">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">Financial Summary</h4>
                  <div><p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1">Net Retained Earnings</p><p className={`text-4xl font-black tracking-tighter ${stats.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>₹{stats.profit.toLocaleString()}</p></div>
                  <div className="pt-6 border-t border-white/10 grid grid-cols-2 gap-6"><div onClick={() => setDetailView('COLLECTED')} className="cursor-pointer group"><p className="text-[8px] font-black text-slate-500 uppercase tracking-widest mb-1 group-hover:text-white transition-colors">Inflow</p><p className="text-sm font-black text-emerald-400">₹{(stats.revenue).toLocaleString()}</p></div><div onClick={() => setDetailView('GIVEN')} className="cursor-pointer group"><p className="text-[8px] font-black text-slate-500 uppercase tracking-widest mb-1 group-hover:text-white transition-colors">Outflow</p><p className="text-sm font-black text-rose-400">₹{(stats.purchases + stats.expenses).toLocaleString()}</p></div></div>
               </div>
            </div>
          </div>
        )}

        {activeReport === 'PL' && (
          <div className="bg-white rounded-[3rem] border border-slate-200 shadow-sm p-12 max-w-4xl mx-auto space-y-12">
            <div className="flex items-center gap-6 border-b pb-10">
               <div className="p-5 bg-blue-600 text-white rounded-[2rem] shadow-xl"><Calculator size={32}/></div>
               <div><h3 className="text-3xl font-black text-slate-900 uppercase tracking-tighter">Profit & Loss</h3><p className="text-xs font-black text-slate-400 uppercase tracking-widest">Period Revenue vs operational burn</p></div>
            </div>
            <div className="space-y-8">
               <div className="space-y-4">
                  <h4 className="text-[11px] font-black text-blue-600 uppercase tracking-[0.3em] border-l-4 border-blue-600 pl-4">Operating Revenue</h4>
                  <div className="flex justify-between items-center py-2 border-b border-slate-50 font-bold text-sm"><span>Sales Income (Net GST)</span><span className="font-black">₹{stats.revenue.toLocaleString()}</span></div>
               </div>
               <div className="space-y-4">
                  <h4 className="text-[11px] font-black text-rose-600 uppercase tracking-[0.3em] border-l-4 border-rose-600 pl-4">Cost of Goods Sold (COGS)</h4>
                  <div className="flex justify-between items-center py-2 border-b border-slate-50 text-sm"><span>Purchases</span><span className="font-bold text-rose-500">₹{stats.purchases.toLocaleString()}</span></div>
                  <div className="flex justify-between items-center py-2 border-b border-slate-50 font-black text-sm"><span>Total Direct Costs</span><span>(₹{stats.purchases.toLocaleString()})</span></div>
               </div>
               <div className="space-y-4">
                  <h4 className="text-[11px] font-black text-amber-600 uppercase tracking-[0.3em] border-l-4 border-amber-600 pl-4">Indirect Expenses ({periodLabel})</h4>
                  {Array.from(new Set(filteredLedgerTransactions.filter(isExpenseTx).map(t => t.category))).map(cat => {
                    const amt = filteredLedgerTransactions.filter(t => isExpenseTx(t) && t.category === cat).reduce((acc, t) => acc + t.amount, 0);
                    return <div key={cat} className="flex justify-between items-center py-2 border-b border-slate-50 text-sm italic"><span>{cat}</span><span>₹{amt.toLocaleString('en-IN')}</span></div>
                  })}
               </div>
               <div className="pt-10 border-t-4 border-slate-900 flex justify-between items-end">
                  <div><p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.4em] mb-1">Bottom Line</p><p className="text-2xl font-black uppercase text-slate-900 tracking-tighter">Net Profit / Surplus</p></div>
                  <p className={`text-5xl font-black tabular-nums tracking-tighter ${stats.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>₹{stats.profit.toLocaleString()}</p>
               </div>
            </div>
          </div>
        )}

        {activeReport === 'BALANCE_SHEET' && (
          <div className="bg-white rounded-[3rem] border border-slate-200 shadow-sm p-12 max-w-4xl mx-auto space-y-12">
            <div className="flex items-center gap-6 border-b pb-10">
               <div className="p-5 bg-emerald-600 text-white rounded-[2rem] shadow-xl"><Scale size={32}/></div>
               <div><h3 className="text-3xl font-black text-slate-900 uppercase tracking-tighter">Balance Sheet</h3><p className="text-xs font-black text-slate-400 uppercase tracking-widest">Snapshot of corporate assets & liabilities</p></div>
            </div>
            <div className="grid grid-cols-2 gap-16">
               <div className="space-y-8">
                  <h4 className="text-[11px] font-black text-emerald-600 uppercase tracking-[0.3em] border-b-2 border-emerald-100 pb-3">Current Assets</h4>
                  <div className="space-y-5">
                     <div className="flex justify-between text-sm italic"><span>Closing Stock (Valuation)</span><span className="font-bold">₹{stats.stockValue.toLocaleString()}</span></div>
                     <div className="flex justify-between text-sm italic"><span>Accounts Receivable (Debtors)</span><span className="font-bold">₹{stats.debtors.toLocaleString()}</span></div>
                     <div className="flex justify-between text-sm italic"><span>Cash & Bank Equiv.</span><span className="font-bold">₹{stats.netCash.toLocaleString()}</span></div>
                     <div className="pt-5 border-t border-slate-100 flex justify-between font-black text-base text-slate-900"><span>Total Assets</span><span>₹{(stats.stockValue + stats.debtors + stats.netCash).toLocaleString()}</span></div>
                  </div>
               </div>
               <div className="space-y-8">
                  <h4 className="text-[11px] font-black text-rose-600 uppercase tracking-[0.3em] border-b-2 border-rose-100 pb-3">Liabilities & Capital</h4>
                  <div className="space-y-5">
                     <div className="flex justify-between text-sm italic"><span>Accounts Payable (Creditors)</span><span className="font-bold">₹{stats.creditors.toLocaleString()}</span></div>
                     <div className="flex justify-between text-sm italic"><span>Accumulated Earnings</span><span className="font-bold">₹{stats.profit.toLocaleString()}</span></div>
                     <div className="pt-5 border-t border-slate-100 flex justify-between font-black text-base text-slate-900"><span>Total Equities</span><span>₹{(stats.creditors + stats.profit).toLocaleString()}</span></div>
                  </div>
               </div>
            </div>
            <div className="p-8 bg-slate-50 rounded-[2.5rem] border border-slate-200 text-center space-y-2">
               <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.4em]">Integrated Accounting Check</p>
               <div className="flex items-center justify-center gap-3"><ShieldCheck className="text-emerald-500" size={20}/><span className="text-lg font-black text-slate-800 uppercase tracking-tighter">Vault Ledger In-Balance</span></div>
            </div>
          </div>
        )}

        {activeReport === 'GST' && (
          <div className="space-y-8 max-w-6xl mx-auto">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm no-print">
               <div className="flex items-center gap-4">
                  <Calculator className="text-amber-500" />
                  <div>
                    <span className="font-black uppercase tracking-widest text-xs block">GST Filing Period</span>
                    <span className="text-[10px] font-bold text-slate-400">
                      {gstSummaryData.sales.length} Sales • {gstSummaryData.purchases.length} Purchases in period
                    </span>
                  </div>
               </div>
               <div className="flex flex-wrap items-center gap-3">
                  <select className="bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-2 font-bold text-xs" value={gstMonth} onChange={e => setGstMonth(Number(e.target.value))}>
                    {Array.from({length: 12}, (_, i) => <option key={i} value={i}>{new Date(0, i).toLocaleString('default', {month: 'long'})}</option>)}
                  </select>
                  <select className="bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-2 font-bold text-xs" value={gstYear} onChange={e => setGstYear(Number(e.target.value))}>
                    {gstYearOptions.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                  <button
                    onClick={exportToExcel}
                    className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase tracking-widest rounded-xl shadow-sm transition-all flex items-center gap-2"
                  >
                    <FileSpreadsheet size={15} /> Export GST Excel
                  </button>
               </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
               {/* GSTR-1 Section */}
               <div className="bg-white rounded-[3rem] border border-slate-200 shadow-sm p-8 space-y-6">
                  <div className="flex items-center justify-between border-b pb-5">
                     <div>
                        <h3 className="text-xl font-black text-slate-900 uppercase tracking-tight">GSTR-1 Summary</h3>
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Outward Supplies (Sales)</p>
                     </div>
                     <div className="p-4 bg-amber-50 text-amber-600 rounded-2xl"><TrendingUp size={24}/></div>
                  </div>

                  <div className="space-y-5">
                     <div className="space-y-3">
                        <div className="flex justify-between items-center"><span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">B2B Invoices ({gstSummaryData.b2bCount})</span><span className="font-black text-slate-900 tabular-nums">₹{gstSummaryData.b2bStats.total.toLocaleString('en-IN')}</span></div>
                        <div className="grid grid-cols-2 gap-4"><div className="p-4 bg-slate-50 rounded-2xl"><p className="text-[8px] font-black text-slate-400 uppercase mb-1">Taxable</p><p className="font-black text-xs text-slate-700 tabular-nums">₹{gstSummaryData.b2bStats.taxable.toLocaleString('en-IN')}</p></div><div className="p-4 bg-slate-50 rounded-2xl"><p className="text-[8px] font-black text-slate-400 uppercase mb-1">Total Tax</p><p className="font-black text-xs text-blue-600 tabular-nums">₹{gstSummaryData.b2bStats.totalTax.toLocaleString('en-IN')}</p></div></div>
                     </div>
                     <div className="space-y-3 pt-5 border-t border-slate-50">
                        <div className="flex justify-between items-center"><span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">B2C Invoices ({gstSummaryData.b2cCount})</span><span className="font-black text-slate-900 tabular-nums">₹{gstSummaryData.b2cStats.total.toLocaleString('en-IN')}</span></div>
                        <div className="grid grid-cols-2 gap-4"><div className="p-4 bg-slate-50 rounded-2xl"><p className="text-[8px] font-black text-slate-400 uppercase mb-1">Taxable</p><p className="font-black text-xs text-slate-700 tabular-nums">₹{gstSummaryData.b2cStats.taxable.toLocaleString('en-IN')}</p></div><div className="p-4 bg-slate-50 rounded-2xl"><p className="text-[8px] font-black text-slate-400 uppercase mb-1">Total Tax</p><p className="font-black text-xs text-blue-600 tabular-nums">₹{gstSummaryData.b2cStats.totalTax.toLocaleString('en-IN')}</p></div></div>
                     </div>
                     <div className="space-y-3 pt-5 border-t border-slate-50">
                        <div className="flex justify-between items-center"><span className="text-[10px] font-black text-rose-500 uppercase tracking-widest">CDNR: Credit Notes ({gstSummaryData.creditNotes.length}) / Debit Notes ({gstSummaryData.debitNotes.length})</span><span className="font-black text-rose-600 tabular-nums">-₹{gstSummaryData.creditNoteStats.total.toLocaleString('en-IN')}</span></div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="p-3 bg-rose-50 rounded-2xl"><p className="text-[8px] font-black text-rose-400 uppercase mb-0.5">Sale Returns (Tax)</p><p className="font-black text-xs text-rose-700 tabular-nums">-₹{gstSummaryData.creditNoteStats.totalTax.toLocaleString('en-IN')}</p></div>
                          <div className="p-3 bg-indigo-50 rounded-2xl"><p className="text-[8px] font-black text-indigo-400 uppercase mb-0.5">Pur. Returns (ITC Rev.)</p><p className="font-black text-xs text-indigo-700 tabular-nums">-₹{gstSummaryData.debitNoteStats.totalTax.toLocaleString('en-IN')}</p></div>
                        </div>
                     </div>
                     <div className="pt-5 border-t-2 border-slate-900 flex justify-between items-end">
                        <p className="text-sm font-black uppercase text-slate-900">Net Outward Value</p>
                        <p className="text-3xl font-black text-emerald-600 tabular-nums">₹{gstSummaryData.outward.total.toLocaleString('en-IN')}</p>
                     </div>
                  </div>
               </div>

               {/* GSTR-3B Section */}
               <div className="bg-white rounded-[3rem] border border-slate-200 shadow-sm p-8 space-y-6">
                  <div className="flex items-center justify-between border-b pb-5">
                     <div>
                        <h3 className="text-xl font-black text-slate-900 uppercase tracking-tight">GSTR-3B Summary</h3>
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Self-Declaration Summary</p>
                     </div>
                     <div className="p-4 bg-blue-50 text-blue-600 rounded-2xl"><LayoutDashboard size={24}/></div>
                  </div>

                  {(() => {
                    const netPayable = Math.round((gstSummaryData.outward.totalTax - gstSummaryData.inward.totalTax) * 100) / 100;
                    return (
                      <div className="space-y-5">
                        <div className="space-y-3">
                           <h4 className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-l-4 border-emerald-500 pl-3">3.1 Outward Taxable Supplies</h4>
                           <div className="p-4 bg-emerald-50 rounded-2xl flex justify-between items-center">
                              <div>
                                <p className="text-[10px] font-bold text-emerald-800 uppercase">Total Tax Liability</p>
                                <p className="text-[9px] font-semibold text-emerald-700/80">Taxable: ₹{gstSummaryData.outward.taxable.toLocaleString('en-IN')}</p>
                              </div>
                              <p className="font-black text-lg text-emerald-900 tabular-nums">₹{gstSummaryData.outward.totalTax.toLocaleString('en-IN')}</p>
                           </div>
                        </div>
                        <div className="space-y-3">
                           <h4 className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-l-4 border-blue-500 pl-3">4. Eligible ITC (Purchases)</h4>
                           <div className="p-4 bg-blue-50 rounded-2xl flex justify-between items-center">
                              <div>
                                <p className="text-[10px] font-bold text-blue-800 uppercase">Total ITC Available</p>
                                <p className="text-[9px] font-semibold text-blue-700/80">Taxable: ₹{gstSummaryData.inward.taxable.toLocaleString('en-IN')}</p>
                              </div>
                              <p className="font-black text-lg text-blue-900 tabular-nums">₹{gstSummaryData.inward.totalTax.toLocaleString('en-IN')}</p>
                           </div>
                        </div>
                        <div className="pt-6 border-t-2 border-slate-900 space-y-2">
                           <div className="flex justify-between items-center">
                              <p className="text-sm font-black uppercase text-slate-900">Net Tax Payable / (ITC C/F)</p>
                              <p className={`text-3xl font-black tabular-nums ${netPayable >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>₹{Math.abs(netPayable).toLocaleString('en-IN')}</p>
                           </div>
                           <p className="text-[8px] font-bold text-slate-400 uppercase text-center">{netPayable >= 0 ? 'Tax to be paid in cash' : 'Excess ITC to be carried forward'}</p>
                        </div>
                      </div>
                    );
                  })()}
               </div>
            </div>

            {/* Rate-Wise GST Summary */}
            <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50/60">
                <div>
                  <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">Rate-Wise GST Summary</h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">
                    Slab breakdown (5%, 12%, 18%, 28% &amp; other active rates) — {new Date(gstYear, gstMonth).toLocaleString('default', { month: 'long' })} {gstYear}
                  </p>
                </div>
                <div className="flex bg-white p-1 rounded-xl border border-slate-200 no-print">
                  <button
                    onClick={() => setGstSlabSide('SALES')}
                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${gstSlabSide === 'SALES' ? 'bg-amber-500 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Outward (Sales)
                  </button>
                  <button
                    onClick={() => setGstSlabSide('PURCHASES')}
                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${gstSlabSide === 'PURCHASES' ? 'bg-blue-600 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Inward / ITC (Purchases)
                  </button>
                </div>
              </div>

              {(['SALES', 'PURCHASES'] as const).map(side => {
                const isActive = gstSlabSide === side;
                const slabs = side === 'SALES' ? gstSummaryData.outwardSlabs : gstSummaryData.inwardSlabs;
                const label = side === 'SALES' ? 'Outward Supplies (Sales)' : 'Inward Supplies / ITC (Purchases)';
                return (
                  <div key={side} className={`${isActive ? 'block' : 'hidden print:block'} print:mb-6`}>
                    <div className="hidden print:block px-6 pt-4 pb-2 text-xs font-black uppercase tracking-widest text-slate-700">
                      {label}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b border-slate-100">
                          <tr>
                            <th className="px-6 py-4">GST Slab</th>
                            <th className="px-4 py-4 text-center">Items</th>
                            <th className="px-4 py-4 text-right">Taxable Value (₹)</th>
                            <th className="px-4 py-4 text-right">CGST (₹)</th>
                            <th className="px-4 py-4 text-right">SGST (₹)</th>
                            <th className="px-4 py-4 text-right">IGST (₹)</th>
                            <th className="px-4 py-4 text-right">Total Tax (₹)</th>
                            <th className="px-6 py-4 text-right">Gross Value (₹)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {slabs.rows.map(row => (
                            <tr key={row.rate} className={`transition-colors ${row.lineCount > 0 ? 'hover:bg-slate-50/80' : 'opacity-50'}`}>
                              <td className="px-6 py-4 font-black text-slate-900">
                                <span className={`inline-block px-2.5 py-1 rounded-lg text-[10px] font-black tracking-wide ${side === 'SALES' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                                  {row.rate === 0 ? '0% Exempt' : `${row.rate}% GST`}
                                </span>
                              </td>
                              <td className="px-4 py-4 text-center font-bold text-slate-500 tabular-nums">{row.lineCount}</td>
                              <td className="px-4 py-4 text-right font-bold text-slate-700 tabular-nums">₹{row.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                              <td className="px-4 py-4 text-right font-semibold text-slate-600 tabular-nums">₹{row.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                              <td className="px-4 py-4 text-right font-semibold text-slate-600 tabular-nums">₹{row.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                              <td className="px-4 py-4 text-right font-semibold text-slate-600 tabular-nums">₹{row.igst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                              <td className={`px-4 py-4 text-right font-black tabular-nums ${side === 'SALES' ? 'text-amber-700' : 'text-blue-700'}`}>₹{row.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                              <td className="px-6 py-4 text-right font-black text-slate-900 tabular-nums">₹{row.gross.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-900 text-white text-xs font-black">
                            <td className="px-6 py-4 uppercase tracking-widest">Total</td>
                            <td className="px-4 py-4 text-center tabular-nums">{slabs.totals.lineCount}</td>
                            <td className="px-4 py-4 text-right tabular-nums">₹{slabs.totals.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="px-4 py-4 text-right tabular-nums">₹{slabs.totals.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="px-4 py-4 text-right tabular-nums">₹{slabs.totals.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="px-4 py-4 text-right tabular-nums">₹{slabs.totals.igst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="px-4 py-4 text-right tabular-nums text-amber-300">₹{slabs.totals.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="px-6 py-4 text-right tabular-nums text-emerald-300">₹{slabs.totals.gross.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                );
              })}

              {/* Compact Net Slab Liability Strip */}
              <div className="p-5 bg-slate-50 border-t border-slate-100 grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl p-4 border border-slate-200">
                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Output GST (Sales)</p>
                  <p className="text-lg font-black text-amber-600 tabular-nums mt-1">₹{gstSummaryData.outwardSlabs.totals.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-200">
                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Input ITC (Purchases)</p>
                  <p className="text-lg font-black text-blue-600 tabular-nums mt-1">₹{gstSummaryData.inwardSlabs.totals.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-200">
                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">CGST / SGST / IGST Out</p>
                  <p className="text-[11px] font-black text-slate-700 tabular-nums mt-2">
                    ₹{gstSummaryData.outwardSlabs.totals.cgst.toLocaleString('en-IN')} / ₹{gstSummaryData.outwardSlabs.totals.sgst.toLocaleString('en-IN')} / ₹{gstSummaryData.outwardSlabs.totals.igst.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-200">
                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    {gstSummaryData.outwardSlabs.totals.totalTax - gstSummaryData.inwardSlabs.totals.totalTax >= 0 ? 'Net Cash Payable' : 'Excess ITC C/F'}
                  </p>
                  <p className={`text-lg font-black tabular-nums mt-1 ${gstSummaryData.outwardSlabs.totals.totalTax - gstSummaryData.inwardSlabs.totals.totalTax >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    ₹{Math.abs(gstSummaryData.outwardSlabs.totals.totalTax - gstSummaryData.inwardSlabs.totals.totalTax).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeReport === 'DAY_BOOK' && (
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 bg-slate-50/60 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 no-print">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg"><BookOpen size={20} /></div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">Day Book</h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{filteredDayBook.length} vouchers • {periodLabel}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={dayBookSearch}
                    onChange={e => setDayBookSearch(e.target.value)}
                    placeholder="Party / Voucher # / Ref..."
                    className="pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-500 w-52"
                  />
                </div>
                {(['ALL', 'SALE', 'PURCHASE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'RECEIPT', 'PAYMENT', 'CONTRA', 'JOURNAL', 'EXPENSE'] as const).map(vt => (
                  <button
                    key={vt}
                    onClick={() => setDayBookType(vt)}
                    className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${dayBookType === vt ? 'bg-indigo-600 text-white shadow' : 'bg-white border border-slate-200 text-slate-500 hover:text-slate-900'}`}
                  >
                    {vt.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                  <tr>
                    <th className="px-6 py-4">Date</th>
                    <th className="px-4 py-4">Voucher Type</th>
                    <th className="px-4 py-4">Voucher #</th>
                    <th className="px-4 py-4">Particulars</th>
                    <th className="px-4 py-4">Mode / Ref</th>
                    <th className="px-4 py-4 text-right">Debit (₹)</th>
                    <th className="px-6 py-4 text-right">Credit (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 text-xs">
                  {filteredDayBook.map((entry: DayBookEntry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-6 py-4 font-bold text-slate-500 tabular-nums whitespace-nowrap">{new Date(entry.date).toLocaleDateString('en-IN')}</td>
                      <td className="px-4 py-4">
                        <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                          entry.voucherType === 'SALE' || entry.voucherType === 'RECEIPT' ? 'bg-emerald-50 text-emerald-700' :
                          entry.voucherType === 'CREDIT_NOTE' || entry.voucherType === 'DEBIT_NOTE' ? 'bg-rose-50 text-rose-700' :
                          entry.voucherType === 'CONTRA' ? 'bg-teal-50 text-teal-700' :
                          entry.voucherType === 'JOURNAL' ? 'bg-violet-50 text-violet-700' :
                          'bg-slate-100 text-slate-700'
                        }`}>
                          {entry.voucherType.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-black text-slate-800 whitespace-nowrap">{entry.voucherNo}</td>
                      <td className="px-4 py-4 font-semibold text-slate-700 max-w-sm truncate">{entry.particulars}</td>
                      <td className="px-4 py-4 text-[10px] font-bold text-slate-500">{entry.mode || '—'}{entry.ref ? ` • ${entry.ref}` : ''}</td>
                      <td className="px-4 py-4 text-right font-black text-rose-600 tabular-nums">{entry.debit > 0 ? `₹${entry.debit.toLocaleString('en-IN')}` : '—'}</td>
                      <td className="px-6 py-4 text-right font-black text-emerald-600 tabular-nums">{entry.credit > 0 ? `₹${entry.credit.toLocaleString('en-IN')}` : '—'}</td>
                    </tr>
                  ))}
                  {filteredDayBook.length === 0 && (
                    <tr><td colSpan={7} className="py-16 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">No vouchers found for current filters</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeReport === 'TRIAL_BALANCE' && (
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden max-w-5xl mx-auto">
            <div className="p-6 border-b border-slate-100 bg-slate-50/60 flex flex-wrap justify-between items-center gap-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-violet-600 text-white rounded-2xl shadow-lg"><Scale size={20} /></div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">Trial Balance</h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Period: {periodLabel}</p>
                </div>
              </div>
              <div className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${Math.abs(trialBalance.diff) < 0.01 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                {Math.abs(trialBalance.diff) < 0.01 ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                {Math.abs(trialBalance.diff) < 0.01 ? 'Dr / Cr Balanced' : `Opening Diff: ₹${Math.abs(trialBalance.diff).toLocaleString('en-IN')}`}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                  <tr>
                    <th className="px-6 py-4">Ledger Group</th>
                    <th className="px-6 py-4">Particulars / Account</th>
                    <th className="px-6 py-4 text-right">Debit (₹)</th>
                    <th className="px-6 py-4 text-right">Credit (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 text-xs">
                  {trialBalance.rows.map((row, idx) => (
                    <tr key={`${row.group}-${row.ledger}-${idx}`} className={`hover:bg-slate-50/70 ${row.group === 'Capital / Opening' ? 'bg-amber-50/40 italic' : ''}`}>
                      <td className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">{row.group}</td>
                      <td className="px-6 py-4 font-bold text-slate-800">{row.ledger}</td>
                      <td className="px-6 py-4 text-right font-black text-slate-900 tabular-nums">{row.debit > 0 ? `₹${row.debit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</td>
                      <td className="px-6 py-4 text-right font-black text-slate-900 tabular-nums">{row.credit > 0 ? `₹${row.credit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-900 text-white text-xs font-black">
                    <td colSpan={2} className="px-6 py-4 uppercase tracking-widest">Grand Total</td>
                    <td className="px-6 py-4 text-right tabular-nums text-emerald-300">₹{trialBalance.totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td className="px-6 py-4 text-right tabular-nums text-amber-300">₹{trialBalance.totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {activeReport === 'CASH_BANK' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div onClick={() => setCashBankTab('CASH')} className={`p-6 rounded-3xl border-2 cursor-pointer transition-all ${cashBankTab === 'CASH' ? 'bg-teal-600 text-white border-teal-600 shadow-xl' : 'bg-white border-slate-200 hover:border-teal-300'}`}>
                <p className={`text-[10px] font-black uppercase tracking-widest ${cashBankTab === 'CASH' ? 'text-teal-100' : 'text-slate-400'}`}>Cash-in-Hand Book</p>
                <p className="text-3xl font-black tabular-nums mt-2">₹{cashAndBank.cashClosing.toLocaleString('en-IN')}</p>
                <p className={`text-[10px] font-bold mt-1 ${cashBankTab === 'CASH' ? 'text-teal-100' : 'text-slate-400'}`}>{cashAndBank.cashEntries.length} cash entries</p>
              </div>
              <div onClick={() => setCashBankTab('BANK')} className={`p-6 rounded-3xl border-2 cursor-pointer transition-all ${cashBankTab === 'BANK' ? 'bg-blue-600 text-white border-blue-600 shadow-xl' : 'bg-white border-slate-200 hover:border-blue-300'}`}>
                <p className={`text-[10px] font-black uppercase tracking-widest ${cashBankTab === 'BANK' ? 'text-blue-100' : 'text-slate-400'}`}>Bank / UPI / Cheque Book</p>
                <p className="text-3xl font-black tabular-nums mt-2">₹{cashAndBank.bankClosing.toLocaleString('en-IN')}</p>
                <p className={`text-[10px] font-bold mt-1 ${cashBankTab === 'BANK' ? 'text-blue-100' : 'text-slate-400'}`}>{cashAndBank.bankEntries.length} bank/UPI entries</p>
              </div>
            </div>

            <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-100 bg-slate-50/60 flex items-center gap-3">
                <Landmark className="text-teal-600" size={20} />
                <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                  {cashBankTab === 'CASH' ? 'Cash Book Register' : 'Bank / UPI / Cheque Register'}
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                    <tr>
                      <th className="px-6 py-4">Date</th>
                      <th className="px-4 py-4">Particulars</th>
                      <th className="px-4 py-4">Mode / Ref</th>
                      <th className="px-4 py-4 text-right">Inflow (₹)</th>
                      <th className="px-4 py-4 text-right">Outflow (₹)</th>
                      <th className="px-6 py-4 text-right">Balance (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50 text-xs">
                    {(cashBankTab === 'CASH' ? cashAndBank.cashEntries : cashAndBank.bankEntries).map(entry => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="px-6 py-4 font-bold text-slate-500 tabular-nums whitespace-nowrap">{new Date(entry.date).toLocaleDateString('en-IN')}</td>
                        <td className="px-4 py-4 font-semibold text-slate-800 max-w-md truncate">{entry.particulars}</td>
                        <td className="px-4 py-4 text-[10px] font-bold text-slate-500">{entry.mode} • {entry.ref}</td>
                        <td className="px-4 py-4 text-right font-black text-emerald-600 tabular-nums">{entry.inflow > 0 ? `₹${entry.inflow.toLocaleString('en-IN')}` : '—'}</td>
                        <td className="px-4 py-4 text-right font-black text-rose-600 tabular-nums">{entry.outflow > 0 ? `₹${entry.outflow.toLocaleString('en-IN')}` : '—'}</td>
                        <td className={`px-6 py-4 text-right font-black tabular-nums ${entry.runningBalance >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>₹{entry.runningBalance.toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                    {(cashBankTab === 'CASH' ? cashAndBank.cashEntries : cashAndBank.bankEntries).length === 0 && (
                      <tr><td colSpan={6} className="py-16 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">No entries recorded in selected period</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeReport === 'AGING' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm no-print">
              <div className="flex bg-slate-100 p-1 rounded-2xl">
                <button
                  onClick={() => { setAgingSide('RECEIVABLE'); setAgingBucketFilter('ALL'); }}
                  className={`px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${agingSide === 'RECEIVABLE' ? 'bg-rose-600 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}
                >
                  Receivable (Debtors)
                </button>
                <button
                  onClick={() => { setAgingSide('PAYABLE'); setAgingBucketFilter('ALL'); }}
                  className={`px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${agingSide === 'PAYABLE' ? 'bg-blue-600 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}
                >
                  Payable (Creditors)
                </button>
              </div>
              <div className="text-right">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Total Overdue / Open</p>
                <p className="text-2xl font-black text-slate-900 tabular-nums">₹{agingReport.totalDue.toLocaleString('en-IN')}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {(['0-30', '31-60', '61-90', '90+'] as AgingBucket[]).map(bucket => {
                const isActive = agingBucketFilter === bucket;
                const badgeColor = bucket === '90+' ? 'border-rose-300 bg-rose-50 text-rose-700' : bucket === '61-90' ? 'border-amber-300 bg-amber-50 text-amber-700' : bucket === '31-60' ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-emerald-300 bg-emerald-50 text-emerald-700';
                return (
                  <button
                    key={bucket}
                    onClick={() => setAgingBucketFilter(prev => (prev === bucket ? 'ALL' : bucket))}
                    className={`p-5 rounded-3xl border-2 text-left transition-all ${isActive ? badgeColor + ' shadow-md scale-[1.02]' : 'bg-white border-slate-200 hover:border-slate-300'}`}
                  >
                    <p className="text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5"><Clock size={12} /> {bucket} Days</p>
                    <p className="text-2xl font-black tabular-nums mt-2">₹{agingReport.buckets[bucket].toLocaleString('en-IN')}</p>
                    <p className="text-[9px] font-bold opacity-70 mt-1">{agingReport.bills.filter(b => b.bucket === bucket).length} unpaid bill(s)</p>
                  </button>
                );
              })}
            </div>

            <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                    <tr>
                      <th className="px-6 py-4">Bill #</th>
                      <th className="px-4 py-4">Date</th>
                      <th className="px-4 py-4">Party</th>
                      <th className="px-4 py-4 text-center">Age</th>
                      <th className="px-4 py-4 text-right">Bill Total (₹)</th>
                      <th className="px-4 py-4 text-right">Paid (₹)</th>
                      <th className="px-6 py-4 text-right">Pending Due (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50 text-xs">
                    {filteredAgingBills.map(b => (
                      <tr key={b.invoiceId} className="hover:bg-slate-50/70">
                        <td className="px-6 py-4 font-black text-slate-800">{b.invoiceNo}</td>
                        <td className="px-4 py-4 font-bold text-slate-500 tabular-nums">{new Date(b.date).toLocaleDateString('en-IN')}</td>
                        <td className="px-4 py-4 font-bold text-slate-700 uppercase">{b.partyName}</td>
                        <td className="px-4 py-4 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase ${b.bucket === '90+' ? 'bg-rose-100 text-rose-700' : b.bucket === '61-90' ? 'bg-amber-100 text-amber-700' : b.bucket === '31-60' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {b.ageDays}d ({b.bucket})
                          </span>
                        </td>
                        <td className="px-4 py-4 text-right font-semibold text-slate-600 tabular-nums">₹{b.grandTotal.toLocaleString('en-IN')}</td>
                        <td className="px-4 py-4 text-right font-semibold text-emerald-600 tabular-nums">₹{b.amountPaid.toLocaleString('en-IN')}</td>
                        <td className="px-6 py-4 text-right font-black text-rose-600 tabular-nums">₹{b.dueAmount.toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                    {filteredAgingBills.length === 0 && (
                      <tr><td colSpan={7} className="py-16 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">No pending bills in this aging bucket</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const AccountStatCard = ({ title, amount, color, icon, active = false, onClick }: any) => {
  const themes: Record<string, any> = {
    blue: 'border-blue-100 bg-blue-50 text-blue-600',
    rose: 'border-rose-100 bg-rose-50 text-rose-600',
    amber: 'border-amber-100 bg-amber-50 text-amber-600'
  };
  return (
    <div onClick={onClick} className={`p-6 rounded-3xl border-2 transition-all cursor-pointer group hover:scale-[1.02] active:scale-95 ${active ? themes[color] + ' shadow-xl' : 'border-slate-100 bg-white hover:border-slate-200 shadow-sm'}`}>
       <div className="flex justify-between items-center mb-6">
          <p className={`text-[10px] font-black uppercase tracking-widest ${active ? '' : 'text-slate-400'}`}>{title}</p>
          <div className={`p-2.5 rounded-xl ${active ? 'bg-white/20' : 'bg-slate-50'}`}>{icon}</div>
       </div>
       <p className={`text-2xl font-black tabular-nums tracking-tighter ${active ? '' : 'text-slate-900'}`}>₹{amount.toLocaleString()}</p>
    </div>
  );
};

export default Accounting;
