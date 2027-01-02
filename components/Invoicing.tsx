
import React, { useState, useMemo, useEffect } from 'react';
import { AppData, Invoice, InvoiceItem, Product, Transaction, Customer, Supplier, ViewType, PrintPaperSize } from '../types';
import { 
  Plus, Trash2, Save, Calculator, X, Zap, MapPin, Phone, History, User, 
  Truck, Eye, PackagePlus, Search as SearchIcon, Printer, IndianRupee, 
  Smartphone, Landmark, CreditCard, Wallet as WalletIcon, CheckCircle, 
  ShieldCheck, MapPinHouse, Hash, UserCircle, Briefcase, ShoppingBag, 
  Package, Tag, AlertCircle, ChevronRight, FileText, Calendar, Info, 
  Building2, UserSearch, UserPlus, ClipboardList, Quote, Receipt, ListFilter,
  UserCheck, Layers, Building, MapPinned, Bookmark, Edit2, UserRoundPlus,
  Eraser, Sparkles, ZapIcon, FileSpreadsheet, ArrowRight, Activity, CalendarDays,
  Download, Map as MapIcon, ShieldAlert, ChevronDown, Loader2, Mail, Globe, 
  Truck as TruckIcon, FileSignature, BookOpenCheck, Copy, MessageCircle
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { buildWaMeUrl, formatWhatsAppPhone } from '../services/marketingEngine';
import {
  applyUnifiedBalanceDelta,
  findPartyByGstin,
  getSelectableParties,
  normalizeGstin,
  upsertUnifiedParty
} from '../services/partyAccounts';
import {
  generateUpiQrDataUrl,
  generateVoucherNumber,
  getPaymentTxTypeForInvoice,
  getReceivableDeltaForInvoice,
  getStockDeltaForInvoice,
  getSubTypeLabel
} from '../services/tallyEngine';

interface InvoicingProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
  type: 'SALE' | 'PURCHASE';
}

// Utility to convert number to words (Indian Format)
const numberToWords = (price: number): string => {
  const sglDigit = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  const dblDigit = ["Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tensPlace = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const handle_tens = (d: number, trial: any) => { return tensPlace[d] + " " + trial; };
  const handle_ut = (d: number, trial: any) => { return sglDigit[d] + " " + trial; };

  let str = "";
  let digit: any[] = price.toString().split("");
  let p = digit.indexOf(".");
  if (p !== -1) digit = digit.slice(0, p); // Truncate decimals for words
  
  digit = digit.reverse();
  let len = digit.length;
  
  if (len === 0) return "";
  if (len === 1) return sglDigit[digit[0]];

  // Return a formatted string for now to ensure reliability without external heavy libs
  return price.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '') + " Only";
};

// Format text so the first letter of every word is capitalized and the rest are lowercase (works even with Caps Lock ON)
const toTitleCase = (value: string): string =>
  value
    .toLowerCase()
    .replace(/(^|[\s,./()\-+&])([a-z])/g, (_, sep, char) => sep + char.toUpperCase());

const toUpperText = (value: string): string => value.toUpperCase();

const formatTaxRate = (rate: number): string =>
  Number.isInteger(rate) ? String(rate) : String(Number(rate.toFixed(2)));

const getTaxBreakdown = (items: InvoiceItem[], isIgst?: boolean) => {
  const map = new Map<number, { rate: number; cgst: number; sgst: number; igst: number }>();
  items.forEach(item => {
    const rate = Number(item.gstRate) || 0;
    const taxAmt = (Number(item.cgst) || 0) + (Number(item.sgst) || 0) + (Number(item.igst) || 0);
    if (rate <= 0 || taxAmt <= 0) return;
    const existing = map.get(rate) || { rate, cgst: 0, sgst: 0, igst: 0 };
    if (isIgst) {
      existing.igst += Number(item.igst) || 0;
    } else {
      existing.cgst += Number(item.cgst) || 0;
      existing.sgst += Number(item.sgst) || 0;
    }
    map.set(rate, existing);
  });
  return Array.from(map.values()).sort((a, b) => a.rate - b.rate);
};

interface HsnSummaryRow {
  hsn: string;
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
}

const getHsnTaxSummary = (items: InvoiceItem[], isIgst?: boolean): HsnSummaryRow[] => {
  const map = new Map<string, HsnSummaryRow>();
  items.forEach(item => {
    const hsn = (item.hsn || 'N/A').trim().toUpperCase() || 'N/A';
    const rate = Number(item.gstRate) || 0;
    const taxable = Number(item.quantity) * Number(item.rate);
    const cgst = isIgst ? 0 : Number(item.cgst) || 0;
    const sgst = isIgst ? 0 : Number(item.sgst) || 0;
    const igst = isIgst ? Number(item.igst) || 0 : 0;
    const totalTax = cgst + sgst + igst;
    const effectiveRate = totalTax > 0 ? rate : 0;
    const key = `${hsn}__${effectiveRate}`;

    const existing = map.get(key) || {
      hsn,
      taxableValue: 0,
      cgstRate: isIgst ? 0 : effectiveRate / 2,
      cgstAmount: 0,
      sgstRate: isIgst ? 0 : effectiveRate / 2,
      sgstAmount: 0,
      igstRate: isIgst ? effectiveRate : 0,
      igstAmount: 0,
      totalTax: 0
    };
    existing.taxableValue += Number.isFinite(taxable) ? taxable : 0;
    existing.cgstAmount += cgst;
    existing.sgstAmount += sgst;
    existing.igstAmount += igst;
    existing.totalTax += totalTax;
    map.set(key, existing);
  });

  return Array.from(map.values()).sort((a, b) => a.hsn.localeCompare(b.hsn) || (a.igstRate + a.cgstRate * 2) - (b.igstRate + b.cgstRate * 2));
};

const Invoicing: React.FC<InvoicingProps> = ({ data, updateData, type }) => {
  const [activeTab, setActiveTab] = useState<'NEW' | 'HISTORY'>('NEW');
  const [dateSortOrder, setDateSortOrder] = useState<'DESC' | 'ASC'>('DESC');
  const [logSearch, setLogSearch] = useState('');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState<'ALL' | 'PAID' | 'PARTIAL' | 'DUE'>('ALL');
  const [logModeFilter, setLogModeFilter] = useState<'ALL' | 'CASH' | 'UPI' | 'BANK' | 'CHEQUE'>('ALL');
  const [printCopyPreset, setPrintCopyPreset] = useState<'ORIGINAL' | 'DUPLICATE' | 'TRIPLICATE'>('ORIGINAL');
  const [printPaperSize, setPrintPaperSize] = useState<PrintPaperSize>(data.companyProfile.defaultPrintSize || 'A4');
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState(() =>
    generateVoucherNumber(type, 'TAX_INVOICE', data.companyProfile.invoicePrefixes)
  );
  const [paymentMode, setPaymentMode] = useState<Invoice['paymentMode']>('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [gstEnabled, setGstEnabled] = useState(true);
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);
  const [extraCharges, setExtraCharges] = useState<number>(0);
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [detailInvoice, setDetailInvoice] = useState<Invoice | null>(null);
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<Invoice | null>(null);
  const [quickPayAmount, setQuickPayAmount] = useState<number>(0);
  const [quickPayMode, setQuickPayMode] = useState<Invoice['paymentMode']>('CASH');
  const [quickPayRef, setQuickPayRef] = useState('');
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  
  // Enhanced Fields State - Initialize with defaults from profile
  const [subType, setSubType] = useState<'TAX_INVOICE' | 'DELIVERY_CHALLAN' | 'PROFORMA_INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE'>('TAX_INVOICE');
  const [againstInvoiceNo, setAgainstInvoiceNo] = useState('');
  const [upiQrUrl, setUpiQrUrl] = useState<string | null>(null);
  const [isIgst, setIsIgst] = useState(false);
  const [bankDetails, setBankDetails] = useState<{ bankName: string; accNo: string; ifsc: string; branch: string; upiId?: string }>(
    data.companyProfile.bankDetails || { bankName: '', accNo: '', ifsc: '', branch: '', upiId: '' }
  );
  const [terms, setTerms] = useState('Goods once sold will not be taken back.\nInterest @18% p.a. if not paid by due date.\nSubject to Rewari Jurisdiction.');
  const [extraFields, setExtraFields] = useState({ ewayBill: '', vehicleNo: '', poNo: '', customerCare: data.companyProfile.phone });

  // Shipping Details State
  const [enableShipping, setEnableShipping] = useState(false);
  const [shipName, setShipName] = useState('');
  const [shipAddress, setShipAddress] = useState('');
  const [shipGstin, setShipGstin] = useState('');

  // Modals
  const [showQuickProductModal, setShowQuickProductModal] = useState(false);
  const [showQuickPartyModal, setShowQuickPartyModal] = useState(false);

  // Manual Identity State
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualArea, setManualArea] = useState('');
  const [manualSubArea, setManualSubArea] = useState(''); // New: Sub-area
  const [manualAddress, setManualAddress] = useState('');
  const [manualGstin, setManualGstin] = useState('');

  const parties = useMemo(() => {
    return getSelectableParties(type, data.customers, data.suppliers);
  }, [data.customers, data.suppliers, type]);

  const selectedParty = useMemo(() => parties.find(p => p.id === selectedPartyId), [parties, selectedPartyId]);

  const manualGstinMatch = useMemo(() => {
    if (selectedPartyId) return null;
    const norm = normalizeGstin(manualGstin);
    if (norm.length < 10) return null;
    return findPartyByGstin(norm, data.customers, data.suppliers).primary || null;
  }, [selectedPartyId, manualGstin, data.customers, data.suppliers]);

  const totals = useMemo(() => {
    const subTotal = items.reduce((acc, curr) => acc + (curr.quantity * curr.rate), 0);
    const totalGst = items.reduce((acc, curr) => acc + (gstEnabled ? (curr.quantity * curr.rate * curr.gstRate / 100) : 0), 0);
    const grossTotal = subTotal + totalGst + Number(extraCharges) - Number(discount);
    const roundOff = Math.round(grossTotal) - grossTotal;
    return { subTotal, totalGst, grandTotal: Math.round(grossTotal), roundOff };
  }, [items, gstEnabled, extraCharges, discount]);

  const remainingBalance = useMemo(() => totals.grandTotal - amountPaid, [totals.grandTotal, amountPaid]);

  const enrichInvoice = (inv: Invoice) => {
      if (!inv.partyGstin && inv.partyId && inv.partyId !== 'WALKIN') {
          const party = [...data.customers, ...data.suppliers].find(p => p.id === inv.partyId);
          if (party?.gstin) {
              return { ...inv, partyGstin: party.gstin };
          }
      }
      return inv;
  };

  const lastVoucherForType = useMemo(() => {
    return data.invoices
      .filter(inv => inv.type === type)
      .slice()
      .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0))[0] || null;
  }, [data.invoices, type]);

  const printPresetShort = printCopyPreset === 'ORIGINAL' ? 'Orig.' : printCopyPreset === 'DUPLICATE' ? 'Dup.' : 'Trip.';

  const cyclePrintPreset = () => {
    setPrintCopyPreset(prev =>
      prev === 'ORIGINAL' ? 'DUPLICATE' : prev === 'DUPLICATE' ? 'TRIPLICATE' : 'ORIGINAL'
    );
  };

  const handlePrint = (invoice: Invoice | null, presetOverride?: 'ORIGINAL' | 'DUPLICATE' | 'TRIPLICATE') => {
    if (presetOverride) setPrintCopyPreset(presetOverride);
    const invoiceToView = invoice ? enrichInvoice(invoice) : {
        id: 'PREVIEW', invoiceNo, date: invoiceDate, partyId: selectedPartyId || 'WALKIN',
        partyName: selectedParty?.name || manualName || 'Walk-in Customer',
        partyPhone: selectedParty?.phone || manualPhone,
        partyAddress: selectedParty?.address || manualAddress,
        partyArea: selectedParty?.area || manualArea,
        partySubArea: selectedParty?.subArea || manualSubArea,
        partyGstin: selectedParty?.gstin || manualGstin, // Include GSTIN for preview
        items, subTotal: totals.subTotal, totalGst: totals.totalGst, grandTotal: totals.grandTotal,
        amountPaid, type, paymentMode,
        paymentRef: paymentRef.trim().toUpperCase() || undefined,
        subType, isIgst, roundOff: totals.roundOff,
        discount, extraCharges,
        bankDetails, terms, extraFields,
        shippingDetails: enableShipping ? { name: shipName, address: shipAddress, gstin: shipGstin } : undefined
    };

    setViewingInvoice(invoiceToView);
    const triggerPrint = () => {
      requestAnimationFrame(() => {
        setTimeout(() => window.print(), 120);
      });
    };
    const upiId = invoiceToView.bankDetails?.upiId || data.companyProfile.bankDetails?.upiId || '';
    const qrAmount = Math.max(0, (Number(invoiceToView.grandTotal) || 0) - (Number(invoiceToView.amountPaid) || 0)) || Number(invoiceToView.grandTotal) || 0;
    if (upiId && invoiceToView.type === 'SALE' && invoiceToView.subType !== 'CREDIT_NOTE') {
      generateUpiQrDataUrl({
        upiId,
        payeeName: data.companyProfile.name,
        amount: qrAmount,
        note: `Inv ${invoiceToView.invoiceNo}`
      }).then(url => {
        setUpiQrUrl(url);
        triggerPrint();
      }).catch(() => {
        setUpiQrUrl(null);
        triggerPrint();
      });
    } else {
      setUpiQrUrl(null);
      triggerPrint();
    }
  };

  useEffect(() => {
    if (!viewingInvoice) {
      setUpiQrUrl(null);
      return;
    }
    const upiId = viewingInvoice.bankDetails?.upiId || data.companyProfile.bankDetails?.upiId || '';
    if (!upiId || viewingInvoice.type !== 'SALE' || viewingInvoice.subType === 'CREDIT_NOTE') {
      setUpiQrUrl(null);
      return;
    }
    const qrAmount = Math.max(0, (Number(viewingInvoice.grandTotal) || 0) - (Number(viewingInvoice.amountPaid) || 0)) || Number(viewingInvoice.grandTotal) || 0;
    let cancelled = false;
    generateUpiQrDataUrl({
      upiId,
      payeeName: data.companyProfile.name,
      amount: qrAmount,
      note: `Inv ${viewingInvoice.invoiceNo}`
    }).then(url => {
      if (!cancelled) setUpiQrUrl(url);
    });
    return () => { cancelled = true; };
  }, [viewingInvoice, data.companyProfile.bankDetails?.upiId, data.companyProfile.name]);

  const handleDownloadPdf = (invoice: Invoice) => {
    const html2pdf = (window as any).html2pdf;
    if (!html2pdf) {
        alert("PDF Generator library not loaded. Please refresh or check connection.");
        return;
    }

    window.scrollTo(0,0);
    setViewingInvoice(enrichInvoice(invoice));
    setIsGeneratingPdf(true);
    
    setTimeout(() => {
      const element = document.getElementById('printable-invoice-content');
      if (element) {
        const isThermal = printPaperSize === 'THERMAL';
        const isA5 = printPaperSize === 'A5';
        const canvasWidth = isThermal ? 302 : isA5 ? 559 : 794;
        const jsPdfFormat: string | [number, number] = isThermal
          ? [80, Math.max(120, Math.ceil((element.scrollHeight / canvasWidth) * 80) + 10)]
          : isA5
            ? 'a5'
            : 'a4';
        const opt = {
          margin: 0,
          filename: `${invoice.subType || 'TAX_INVOICE'}_${invoice.invoiceNo}_${printPaperSize}.pdf`,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, scrollY: 0, logging: false, width: canvasWidth },
          jsPDF: { unit: 'mm', format: jsPdfFormat, orientation: 'portrait' }
        };
        
        html2pdf().set(opt).from(element).save().then(() => {
          setIsGeneratingPdf(false);
          setViewingInvoice(null);
        }).catch((err: any) => {
            console.error("PDF Generation Error", err);
            setIsGeneratingPdf(false);
            setViewingInvoice(null);
            alert("Failed to generate PDF. Check console.");
        });
      } else {
        console.error("Element not found for PDF generation");
        setIsGeneratingPdf(false);
      }
    }, 1000);
  };

  const handleSaveInvoice = () => {
    if (!selectedPartyId && !manualName) return alert("Validation: Identity required.");
    if (items.length === 0) return alert("Manifest: Add items.");

    let updatedProducts = [...data.products];
    let updatedCustomers = [...data.customers];
    let updatedSuppliers = [...data.suppliers];
    let updatedInvoices = [...data.invoices];
    let updatedTransactions = [...data.transactions];

    if (editingInvoice) {
        editingInvoice.items.forEach(item => {
            const pIdx = updatedProducts.findIndex(p => p.id === item.productId);
            if (pIdx > -1) {
                const oldDelta = getStockDeltaForInvoice(editingInvoice, item.quantity);
                updatedProducts[pIdx] = { ...updatedProducts[pIdx], stock: updatedProducts[pIdx].stock - oldDelta };
            }
        });
        if (editingInvoice.partyId && editingInvoice.partyId !== 'WALKIN') {
            const revertDelta = -getReceivableDeltaForInvoice(editingInvoice);
            if (revertDelta !== 0) {
              const revRes = applyUnifiedBalanceDelta({
                customers: updatedCustomers,
                suppliers: updatedSuppliers,
                partyId: editingInvoice.partyId,
                partyGstin: editingInvoice.partyGstin,
                deltaReceivable: revertDelta
              });
              updatedCustomers = revRes.customers;
              updatedSuppliers = revRes.suppliers;
            }
        }
        updatedInvoices = updatedInvoices.filter(i => i.id !== editingInvoice.id);
        updatedTransactions = updatedTransactions.filter(t => !t.description.includes(`#${editingInvoice.invoiceNo}`));
    }

    const isManual = !selectedPartyId;
    const rawGstin = normalizeGstin(isManual ? manualGstin : selectedParty?.gstin);
    const gstinMatch = rawGstin.length >= 10 ? findPartyByGstin(rawGstin, updatedCustomers, updatedSuppliers).primary : undefined;

    const effectiveParty = selectedParty || gstinMatch;
    const effectivePartyId = effectiveParty?.id || 'WALKIN';

    const partyName = toTitleCase(effectiveParty?.name || manualName || '');
    const partyPhone = isManual ? (manualPhone || effectiveParty?.phone) : selectedParty?.phone;
    const rawAddr = isManual ? (manualAddress || effectiveParty?.address) : selectedParty?.address;
    const partyAddress = rawAddr ? toTitleCase(rawAddr) : rawAddr;
    const rawArea = isManual ? (manualArea || effectiveParty?.area) : selectedParty?.area;
    const partyArea = rawArea ? toTitleCase(rawArea) : rawArea;
    const rawSubArea = isManual ? (manualSubArea || effectiveParty?.subArea) : selectedParty?.subArea;
    const partySubArea = rawSubArea ? toTitleCase(rawSubArea) : rawSubArea;
    const partyGstin = rawGstin || undefined;

    const invoiceId = editingInvoice ? editingInvoice.id : Math.random().toString(36).substr(2, 9);
    const normalizedItems = items.map(it => ({
      ...it,
      productName: toTitleCase(it.productName),
      hsn: (it.hsn || '').toUpperCase(),
      remarks: it.remarks ? toTitleCase(it.remarks) : it.remarks
    }));
    
    const normalizedPaymentRef = paymentRef.trim().toUpperCase() || undefined;
    let finalPartyId = effectivePartyId;

    items.forEach(it => {
      const pIdx = updatedProducts.findIndex(p => p.id === it.productId);
      if (pIdx > -1) {
        const diff = getStockDeltaForInvoice({ type, subType }, it.quantity);
        updatedProducts[pIdx] = { ...updatedProducts[pIdx], stock: updatedProducts[pIdx].stock + diff };
      }
    });

    if (effectivePartyId && effectivePartyId !== 'WALKIN') {
      const deltaReceivable = getReceivableDeltaForInvoice({
        type,
        subType,
        grandTotal: totals.grandTotal,
        amountPaid
      });
      if (deltaReceivable !== 0) {
        const applied = applyUnifiedBalanceDelta({
          customers: updatedCustomers,
          suppliers: updatedSuppliers,
          partyId: effectivePartyId,
          partyGstin,
          deltaReceivable,
          ensureSide: type === 'SALE' ? 'CUSTOMER' : 'SUPPLIER',
          fallbackProfile: {
            name: partyName,
            phone: partyPhone,
            address: partyAddress,
            area: partyArea,
            subArea: partySubArea,
            gstin: partyGstin
          }
        });
        updatedCustomers = applied.customers;
        updatedSuppliers = applied.suppliers;
        finalPartyId = applied.canonicalPartyId;
      }
    }

    const newInvoice: Invoice = {
      id: invoiceId, invoiceNo: invoiceNo.toUpperCase(), date: new Date(invoiceDate).toISOString(), 
      partyId: finalPartyId,
      partyName, partyPhone, partyAddress, partyArea, partySubArea, partyGstin, items: normalizedItems, 
      subTotal: totals.subTotal, totalGst: totals.totalGst, grandTotal: totals.grandTotal,
      amountPaid, type, subType, paymentMode,
      againstInvoiceNo: againstInvoiceNo.trim().toUpperCase() || undefined,
      paymentRef: normalizedPaymentRef,
      isIgst, roundOff: totals.roundOff,
      discount, extraCharges,
      bankDetails: {
        ...bankDetails,
        bankName: toTitleCase(bankDetails.bankName || ''),
        ifsc: (bankDetails.ifsc || '').toUpperCase(),
        branch: toTitleCase(bankDetails.branch || ''),
        upiId: (bankDetails.upiId || '').trim() || undefined
      },
      terms, extraFields,
      shippingDetails: enableShipping ? { name: toTitleCase(shipName), address: toTitleCase(shipAddress), gstin: (shipGstin || '').toUpperCase() } : undefined
    };

    updatedInvoices.push(newInvoice);
    updatedInvoices.sort((a, b) => {
      const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (diff !== 0) return diff;
      return a.invoiceNo.localeCompare(b.invoiceNo, undefined, { numeric: true });
    });

    if (type === 'SALE' && subType !== 'CREDIT_NOTE' && subType !== 'PROFORMA_INVOICE' && finalPartyId && finalPartyId !== 'WALKIN') {
      const pIdx = updatedCustomers.findIndex(p => p.id === finalPartyId);
      if (pIdx > -1) {
        const customerSales = updatedInvoices
          .filter(i => i.type === 'SALE' && i.subType !== 'CREDIT_NOTE' && i.subType !== 'PROFORMA_INVOICE' && i.partyId === finalPartyId)
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        const latestSale = customerSales[0];
        updatedCustomers[pIdx] = {
          ...updatedCustomers[pIdx],
          lastPurchaseDate: latestSale?.date,
          lastPurchasedItem: latestSale?.items?.[0]?.productName
        };
      }
    }

    if (subType !== 'PROFORMA_INVOICE') {
      const txTag = subType === 'DELIVERY_CHALLAN' ? '(Challan) ' : subType === 'CREDIT_NOTE' ? '(Credit Note / Return) ' : subType === 'DEBIT_NOTE' ? '(Debit Note / Return) ' : '';
      const txType = getPaymentTxTypeForInvoice({ type, subType });
      updatedTransactions.push({ 
        id: Math.random().toString(36).substr(2, 9), 
        date: newInvoice.date, 
        description: `${type} ${txTag}#${invoiceNo} [${paymentMode}${normalizedPaymentRef ? ` • Ref: ${normalizedPaymentRef}` : ''}] — ${partyName}`, 
        amount: amountPaid, 
        type: txType, 
        category: subType === 'CREDIT_NOTE' ? 'Sales Return' : subType === 'DEBIT_NOTE' ? 'Purchase Return' : (type === 'SALE' ? 'Sale' : 'Purchase'),
        voucherType: txType === 'CREDIT' ? 'RECEIPT' : 'PAYMENT',
        paymentMode,
        paymentRef: normalizedPaymentRef,
        partyId: finalPartyId !== 'WALKIN' ? finalPartyId : undefined,
        partyName
      });
      updatedTransactions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }

    updateData({ 
      invoices: updatedInvoices, 
      transactions: updatedTransactions, 
      products: updatedProducts, 
      customers: updatedCustomers,
      suppliers: updatedSuppliers
    });

    resetForm();
    setActiveTab('HISTORY');
  };

  const handleEditInvoice = (inv: Invoice) => {
    setEditingInvoice(inv);
    setItems(inv.items);
    setInvoiceNo(inv.invoiceNo);
    setInvoiceDate(inv.date.split('T')[0]);
    setPaymentMode(inv.paymentMode);
    setPaymentRef(inv.paymentRef || '');
    setAmountPaid(inv.amountPaid);
    setDiscount(inv.discount || 0);
    setExtraCharges(inv.extraCharges || 0);
    setSubType(inv.subType || 'TAX_INVOICE');
    setAgainstInvoiceNo(inv.againstInvoiceNo || '');
    setIsIgst(inv.isIgst || false);
    if(inv.bankDetails) setBankDetails(inv.bankDetails);
    if(inv.terms) setTerms(inv.terms);
    if(inv.extraFields) setExtraFields(inv.extraFields);
    
    // Shipping fields
    if (inv.shippingDetails) {
        setEnableShipping(true);
        setShipName(inv.shippingDetails.name);
        setShipAddress(inv.shippingDetails.address);
        setShipGstin(inv.shippingDetails.gstin || '');
    } else {
        setEnableShipping(false);
        setShipName(''); setShipAddress(''); setShipGstin('');
    }
    
    if (inv.partyId === 'WALKIN') {
       setSelectedPartyId('');
       setManualName(inv.partyName);
       setManualPhone(inv.partyPhone || '');
       setManualAddress(inv.partyAddress || '');
       setManualArea(inv.partyArea || '');
       setManualSubArea(inv.partySubArea || '');
       setManualGstin(inv.partyGstin || '');
    } else {
       setSelectedPartyId(inv.partyId);
    }
    setActiveTab('NEW');
  };

  const handleDeleteInvoice = (inv: Invoice) => {
    if (!confirm("Are you sure? This will revert stock and balances associated with this invoice.")) return;

    let updatedProducts = [...data.products];
    let updatedCustomers = [...data.customers];
    let updatedSuppliers = [...data.suppliers];
    let updatedInvoices = [...data.invoices];
    let updatedTransactions = [...data.transactions];

    inv.items.forEach(item => {
        const pIdx = updatedProducts.findIndex(p => p.id === item.productId);
        if (pIdx > -1) {
            const oldDelta = getStockDeltaForInvoice(inv, item.quantity);
            updatedProducts[pIdx] = { ...updatedProducts[pIdx], stock: updatedProducts[pIdx].stock - oldDelta };
        }
    });

    if (inv.partyId && inv.partyId !== 'WALKIN') {
        const revertDelta = -getReceivableDeltaForInvoice(inv);
        if (revertDelta !== 0) {
          const revRes = applyUnifiedBalanceDelta({
            customers: updatedCustomers,
            suppliers: updatedSuppliers,
            partyId: inv.partyId,
            partyGstin: inv.partyGstin,
            deltaReceivable: revertDelta
          });
          updatedCustomers = revRes.customers;
          updatedSuppliers = revRes.suppliers;
        }
    }

    updatedInvoices = updatedInvoices.filter(i => i.id !== inv.id);
    updatedTransactions = updatedTransactions.filter(t => !t.description.includes(`#${inv.invoiceNo}`));

    if (type === 'SALE' && inv.partyId && inv.partyId !== 'WALKIN') {
      const pIdx = updatedCustomers.findIndex(p => p.id === inv.partyId);
      if (pIdx > -1) {
        const customerSales = updatedInvoices
          .filter(i => i.type === 'SALE' && i.partyId === inv.partyId)
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        const latestSale = customerSales[0];
        updatedCustomers[pIdx] = {
          ...updatedCustomers[pIdx],
          lastPurchaseDate: latestSale?.date,
          lastPurchasedItem: latestSale?.items?.[0]?.productName
        };
      }
    }

    updateData({ 
        invoices: updatedInvoices, 
        transactions: updatedTransactions, 
        products: updatedProducts, 
        customers: updatedCustomers,
        suppliers: updatedSuppliers
    });
  };

  const openPaymentUpdateModal = (inv: Invoice) => {
    setPaymentModalInvoice(inv);
    setQuickPayAmount(inv.amountPaid);
    setQuickPayMode(inv.paymentMode || 'CASH');
    setQuickPayRef(inv.paymentRef || '');
  };

  const handleUpdateInvoicePayment = (inv: Invoice, newAmountPaid: number, newPaymentMode: Invoice['paymentMode'], newPaymentRef: string) => {
    const normalizedRef = newPaymentRef.trim().toUpperCase() || undefined;
    const updatedInvoice: Invoice = {
      ...inv,
      amountPaid: newAmountPaid,
      paymentMode: newPaymentMode,
      paymentRef: normalizedRef
    };

    const updatedInvoices = data.invoices.map(i => i.id === inv.id ? updatedInvoice : i);
    let updatedCustomers = [...data.customers];
    let updatedSuppliers = [...data.suppliers];

    if (inv.partyId && inv.partyId !== 'WALKIN') {
      const oldDelta = getReceivableDeltaForInvoice(inv);
      const newDelta = getReceivableDeltaForInvoice(updatedInvoice);
      const deltaReceivable = newDelta - oldDelta;
      if (deltaReceivable !== 0) {
        const applied = applyUnifiedBalanceDelta({
          customers: updatedCustomers,
          suppliers: updatedSuppliers,
          partyId: inv.partyId,
          partyGstin: inv.partyGstin,
          deltaReceivable
        });
        updatedCustomers = applied.customers;
        updatedSuppliers = applied.suppliers;
      }
    }

    const txTag = inv.subType === 'DELIVERY_CHALLAN' ? '(Challan) ' : inv.subType === 'CREDIT_NOTE' ? '(Credit Note / Return) ' : inv.subType === 'DEBIT_NOTE' ? '(Debit Note / Return) ' : '';
    const txType = getPaymentTxTypeForInvoice(inv);
    const txDescription = `${inv.type} ${txTag}#${inv.invoiceNo} [${newPaymentMode}${normalizedRef ? ` • Ref: ${normalizedRef}` : ''}] — ${inv.partyName}`;
    let updatedTransactions = [...data.transactions];
    const txIdx = updatedTransactions.findIndex(t => t.description.includes(`#${inv.invoiceNo}`));
    if (txIdx > -1) {
      updatedTransactions[txIdx] = {
        ...updatedTransactions[txIdx],
        amount: newAmountPaid,
        description: txDescription,
        type: txType,
        paymentMode: newPaymentMode,
        paymentRef: normalizedRef
      };
    } else if (inv.subType !== 'PROFORMA_INVOICE') {
      updatedTransactions.push({
        id: Math.random().toString(36).substr(2, 9),
        date: inv.date,
        description: txDescription,
        amount: newAmountPaid,
        type: txType,
        category: inv.subType === 'CREDIT_NOTE' ? 'Sales Return' : inv.subType === 'DEBIT_NOTE' ? 'Purchase Return' : (inv.type === 'SALE' ? 'Sale' : 'Purchase'),
        paymentMode: newPaymentMode,
        paymentRef: normalizedRef,
        partyId: inv.partyId !== 'WALKIN' ? inv.partyId : undefined,
        partyName: inv.partyName
      });
    }

    updateData({
      invoices: updatedInvoices,
      transactions: updatedTransactions,
      customers: updatedCustomers,
      suppliers: updatedSuppliers
    });

    if (detailInvoice?.id === inv.id) {
      setDetailInvoice(updatedInvoice);
    }
    setPaymentModalInvoice(null);
  };

  const resetForm = () => {
    setItems([]); setSelectedPartyId(''); setAmountPaid(0); setPaymentMode('CASH'); setPaymentRef(''); setDiscount(0); setExtraCharges(0); setViewingInvoice(null); setEditingInvoice(null);
    setManualName(''); setManualPhone(''); setManualArea(''); setManualSubArea(''); setManualAddress(''); setManualGstin('');
    setInvoiceNo(generateVoucherNumber(type, 'TAX_INVOICE', data.companyProfile.invoicePrefixes));
    setSubType('TAX_INVOICE'); setAgainstInvoiceNo(''); setIsIgst(false);
    // Shipping reset
    setEnableShipping(false); setShipName(''); setShipAddress(''); setShipGstin('');
    // Reset to defaults from profile
    setBankDetails(data.companyProfile.bankDetails || { bankName: '', accNo: '', ifsc: '', branch: '', upiId: '' });
    setExtraFields({ ewayBill: '', vehicleNo: '', poNo: '', customerCare: data.companyProfile.phone });
  };

  const updateItem = (index: number, field: keyof InvoiceItem, value: any) => {
    const newItems = [...items];
    let normalizedValue = value;
    if ((field === 'productName' || field === 'remarks') && typeof value === 'string') {
      normalizedValue = toTitleCase(value);
    } else if (field === 'hsn' && typeof value === 'string') {
      normalizedValue = toUpperText(value);
    }
    const item = { ...newItems[index], [field]: normalizedValue };
    if (field === 'productName') {
      const matchedProd = data.products.find(p => p.name.toLowerCase() === String(value).trim().toLowerCase());
      if (matchedProd) {
        item.productId = matchedProd.id; item.productName = toTitleCase(matchedProd.name); item.hsn = (matchedProd.hsn || '').toUpperCase();
        item.gstRate = gstEnabled ? matchedProd.gstRate : 0; item.rate = type === 'SALE' ? matchedProd.salePrice : matchedProd.purchasePrice;
      }
    }
    const baseVal = Number(item.quantity) * Number(item.rate);
    const gstVal = baseVal * ((gstEnabled ? Number(item.gstRate) : 0) / 100);
    // IGST Logic
    if (isIgst) {
        item.igst = gstVal; item.cgst = 0; item.sgst = 0;
    } else {
        item.igst = 0; item.cgst = gstVal / 2; item.sgst = gstVal / 2;
    }
    item.amount = baseVal + gstVal;
    newItems[index] = item; setItems(newItems);
  };

  // Recalculate Taxes when IGST Toggle changes
  useEffect(() => {
    if (items.length > 0) {
        const updatedItems = items.map(item => {
            const baseVal = item.quantity * item.rate;
            const gstVal = baseVal * (item.gstRate / 100);
            return {
                ...item,
                igst: isIgst ? gstVal : 0,
                cgst: isIgst ? 0 : gstVal / 2,
                sgst: isIgst ? 0 : gstVal / 2,
                amount: baseVal + gstVal
            };
        });
        setItems(updatedItems);
    }
  }, [isIgst]);

  // Tally-style Ctrl+S quick save on New Voucher screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && activeTab === 'NEW') {
        e.preventDefault();
        handleSaveInvoice();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const saveBankAsDefault = () => {
    if(confirm("Set these bank details as the permanent default for future invoices?")) {
        const updatedProfile = { ...data.companyProfile, bankDetails };
        updateData({ companyProfile: updatedProfile });
    }
  };

  const copyBillingToShipping = () => {
      setShipName(!selectedPartyId ? manualName : (selectedParty?.name || ''));
      setShipAddress(!selectedPartyId ? manualAddress : (selectedParty?.address || ''));
      setShipGstin(!selectedPartyId ? manualGstin : (selectedParty?.gstin || ''));
  };

  const themeClasses = {
    bg: type === 'SALE' ? 'bg-blue-600' : 'bg-emerald-600',
    text: type === 'SALE' ? 'text-blue-600' : 'text-emerald-600',
    lightBg: type === 'SALE' ? 'bg-blue-50' : 'bg-emerald-50'
  };

  const handleDuplicateInvoice = (inv: Invoice) => {
    setEditingInvoice(null);
    setItems(inv.items.map(it => ({ ...it })));
    const nextSubType = inv.subType || 'TAX_INVOICE';
    setInvoiceNo(generateVoucherNumber(type, nextSubType, data.companyProfile.invoicePrefixes));
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setPaymentMode(inv.paymentMode || 'CASH');
    setPaymentRef('');
    setAmountPaid(0);
    setDiscount(inv.discount || 0);
    setExtraCharges(inv.extraCharges || 0);
    setSubType(nextSubType);
    setAgainstInvoiceNo('');
    setIsIgst(inv.isIgst || false);
    if (inv.bankDetails) setBankDetails({ ...inv.bankDetails });
    if (inv.terms) setTerms(inv.terms);
    if (inv.extraFields) setExtraFields({ ...inv.extraFields });

    if (inv.shippingDetails) {
      setEnableShipping(true);
      setShipName(inv.shippingDetails.name);
      setShipAddress(inv.shippingDetails.address);
      setShipGstin(inv.shippingDetails.gstin || '');
    } else {
      setEnableShipping(false);
      setShipName(''); setShipAddress(''); setShipGstin('');
    }

    if (inv.partyId === 'WALKIN') {
      setSelectedPartyId('');
      setManualName(inv.partyName || '');
      setManualPhone(inv.partyPhone || '');
      setManualAddress(inv.partyAddress || '');
      setManualArea(inv.partyArea || '');
      setManualSubArea(inv.partySubArea || '');
      setManualGstin(inv.partyGstin || '');
    } else {
      setSelectedPartyId(inv.partyId);
    }
    setDetailInvoice(null);
    setActiveTab('NEW');
  };

  const handleConvertToTaxInvoice = (inv: Invoice) => {
    setEditingInvoice(null);
    setItems(inv.items.map(it => ({ ...it })));
    setInvoiceNo(generateVoucherNumber(type, 'TAX_INVOICE', data.companyProfile.invoicePrefixes));
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setPaymentMode(inv.paymentMode || 'CASH');
    setPaymentRef('');
    setAmountPaid(0);
    setDiscount(inv.discount || 0);
    setExtraCharges(inv.extraCharges || 0);
    setSubType('TAX_INVOICE');
    setAgainstInvoiceNo(inv.invoiceNo);
    setIsIgst(inv.isIgst || false);
    if (inv.bankDetails) setBankDetails({ ...inv.bankDetails });
    if (inv.terms) setTerms(inv.terms);
    if (inv.extraFields) setExtraFields({ ...inv.extraFields });
    if (inv.shippingDetails) {
      setEnableShipping(true);
      setShipName(inv.shippingDetails.name);
      setShipAddress(inv.shippingDetails.address);
      setShipGstin(inv.shippingDetails.gstin || '');
    } else {
      setEnableShipping(false);
      setShipName(''); setShipAddress(''); setShipGstin('');
    }
    if (inv.partyId === 'WALKIN') {
      setSelectedPartyId('');
      setManualName(inv.partyName || '');
      setManualPhone(inv.partyPhone || '');
      setManualAddress(inv.partyAddress || '');
      setManualArea(inv.partyArea || '');
      setManualSubArea(inv.partySubArea || '');
      setManualGstin(inv.partyGstin || '');
    } else {
      setSelectedPartyId(inv.partyId);
    }
    setDetailInvoice(null);
    setActiveTab('NEW');
  };

  const getInvoiceWhatsAppUrl = (inv: Invoice): string => {
    const matchedParty = inv.partyId && inv.partyId !== 'WALKIN'
      ? (inv.type === 'SALE' ? data.customers : data.suppliers).find(p => p.id === inv.partyId)
      : undefined;
    const rawPhone = inv.partyPhone || matchedParty?.phone || '';
    const countryCode = data.marketingSettings?.defaultCountryCode || '91';
    const normalized = formatWhatsAppPhone(rawPhone, countryCode);
    if (normalized.length < 10) return '';

    const due = Math.max(0, inv.grandTotal - inv.amountPaid);
    const itemsPreview = inv.items.slice(0, 3).map(it => `${toTitleCase(it.productName)} x${it.quantity}`).join(', ');
    const moreCount = inv.items.length > 3 ? ` +${inv.items.length - 3} more` : '';
    const dateStr = new Date(inv.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    const company = data.companyProfile.name || 'USHA Sales Corp';
    const name = toTitleCase(inv.partyName || 'Customer');

    let message = '';
    if (inv.type === 'SALE' && due > 0) {
      message = `Namaste ${name},\n\nThis is a friendly reminder regarding your invoice *#${inv.invoiceNo}* dated ${dateStr} from *${company}*.\n\n• Total Amount: ₹${inv.grandTotal.toLocaleString()}\n• Received: ₹${inv.amountPaid.toLocaleString()}\n• *Balance Due: ₹${due.toLocaleString()}*\n\nPlease share the payment confirmation once settled. Thank you!`;
    } else {
      const refLine = inv.paymentRef ? `\n• Txn Ref: ${inv.paymentRef}` : '';
      message = `Namaste ${name},\n\nThank you for your business with *${company}*!\n\n*${inv.type === 'SALE' ? 'Invoice' : 'Bill'} #${inv.invoiceNo}* (${dateStr})\n• Items: ${itemsPreview}${moreCount}\n• Grand Total: ₹${inv.grandTotal.toLocaleString()}\n• ${inv.type === 'SALE' ? 'Received' : 'Paid'}: ₹${inv.amountPaid.toLocaleString()} (${inv.paymentMode || 'CASH'})${refLine}\n• Status: ${due > 0 ? `Due ₹${due.toLocaleString()}` : 'Fully Paid'}\n\nRegards, ${company}`;
    }

    return buildWaMeUrl(rawPhone, message, countryCode);
  };

  const filteredLogInvoices = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    const fromTime = logDateFrom ? new Date(`${logDateFrom}T00:00:00`).getTime() : null;
    const toTime = logDateTo ? new Date(`${logDateTo}T23:59:59.999`).getTime() : null;

    return data.invoices
      .filter(i => i.type === type)
      .filter(i => {
        if (fromTime !== null || toTime !== null) {
          const t = new Date(i.date).getTime();
          if (Number.isNaN(t)) return false;
          if (fromTime !== null && t < fromTime) return false;
          if (toTime !== null && t > toTime) return false;
        }
        if (logModeFilter !== 'ALL' && (i.paymentMode || 'CASH') !== logModeFilter) {
          return false;
        }
        if (logStatusFilter !== 'ALL') {
          const due = i.grandTotal - i.amountPaid;
          if (logStatusFilter === 'PAID' && due > 0) return false;
          if (logStatusFilter === 'PARTIAL' && !(i.amountPaid > 0 && due > 0)) return false;
          if (logStatusFilter === 'DUE' && due <= 0) return false;
        }
        if (q) {
          const hay = [
            i.invoiceNo,
            i.partyName,
            i.partyPhone || '',
            i.partyGstin || '',
            i.paymentRef || '',
            ...i.items.map(it => it.productName)
          ].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => {
        const tA = new Date(a.date).getTime() || 0;
        const tB = new Date(b.date).getTime() || 0;
        const diff = dateSortOrder === 'DESC' ? tB - tA : tA - tB;
        if (diff !== 0) return diff;
        const numDiff = a.invoiceNo.localeCompare(b.invoiceNo, undefined, { numeric: true });
        return dateSortOrder === 'DESC' ? -numDiff : numDiff;
      });
  }, [data.invoices, type, logSearch, logDateFrom, logDateTo, logStatusFilter, logModeFilter, dateSortOrder]);

  const logSummary = useMemo(() => {
    return filteredLogInvoices.reduce(
      (acc, inv) => {
        acc.total += inv.grandTotal || 0;
        acc.paid += inv.amountPaid || 0;
        acc.due += Math.max(0, (inv.grandTotal || 0) - (inv.amountPaid || 0));
        return acc;
      },
      { total: 0, paid: 0, due: 0 }
    );
  }, [filteredLogInvoices]);

  const handleExportLogsExcel = () => {
    const rows = filteredLogInvoices.map(inv => ({
      Date: new Date(inv.date).toLocaleDateString('en-IN'),
      'Voucher #': inv.invoiceNo,
      Type: (inv.subType || 'TAX_INVOICE').replace('_', ' '),
      'Party Name': toTitleCase(inv.partyName || ''),
      Phone: inv.partyPhone || '',
      GSTIN: (inv.partyGstin || '').toUpperCase(),
      'Sub Total': Number((inv.subTotal || 0).toFixed(2)),
      GST: Number((inv.totalGst || 0).toFixed(2)),
      Discount: Number((inv.discount || 0).toFixed(2)),
      'Extra Charges': Number((inv.extraCharges || 0).toFixed(2)),
      'Grand Total': Number((inv.grandTotal || 0).toFixed(2)),
      [type === 'SALE' ? 'Received' : 'Paid']: Number((inv.amountPaid || 0).toFixed(2)),
      Due: Number(Math.max(0, (inv.grandTotal || 0) - (inv.amountPaid || 0)).toFixed(2)),
      'Payment Mode': inv.paymentMode || 'CASH',
      'Txn ID / Ref #': inv.paymentRef || '',
      Items: inv.items.map(it => `${toTitleCase(it.productName)} (x${it.quantity})`).join('; ')
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, type === 'SALE' ? 'Sales Logs' : 'Purchase Logs');
    const dateStamp = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `${type === 'SALE' ? 'Sales' : 'Purchase'}_Logs_${dateStamp}.xlsx`);
  };

  const hasActiveLogFilters = Boolean(logSearch || logDateFrom || logDateTo || logStatusFilter !== 'ALL' || logModeFilter !== 'ALL');

  return (
    <div className="space-y-6 print:space-y-0">
      <style>{`
        @media print {
          header, footer, nav, aside, .no-print { display: none !important; }
          @page {
            size: ${printPaperSize === 'THERMAL' ? '80mm auto' : printPaperSize === 'A5' ? 'A5 portrait' : 'A4 portrait'};
            margin: 0;
          }
          html, body, #root, main {
            display: block !important;
            position: static !important;
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-invoice-portal {
            display: block !important;
            position: static !important;
            inset: auto !important;
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
            z-index: auto !important;
          }
          #printable-invoice-content {
            display: block !important;
            position: static !important;
            width: 100% !important;
            max-width: ${printPaperSize === 'THERMAL' ? '80mm' : printPaperSize === 'A5' ? '148mm' : '210mm'} !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 auto !important;
            padding: 0 !important;
            box-sizing: border-box !important;
            overflow: visible !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #printable-invoice-content * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #printable-invoice-content table {
            border-collapse: collapse;
            page-break-inside: auto;
          }
          #printable-invoice-content thead {
            display: table-header-group;
          }
          #printable-invoice-content tr,
          #printable-invoice-content .print-avoid-break {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>
      
      {/* Loading Overlay during PDF Generation */}
      {isGeneratingPdf && (
        <div className="fixed inset-0 bg-slate-900/90 z-[5000] flex flex-col items-center justify-center text-white no-print">
           <Loader2 className="w-12 h-12 animate-spin mb-4 text-blue-500" />
           <h3 className="text-xl font-black uppercase tracking-widest">Generating Invoice PDF</h3>
           <p className="text-sm text-slate-400 mt-2 font-bold">Please wait while the document is rendered...</p>
        </div>
      )}

      {/* Hidden Container for Print & PDF Capture */}
      {viewingInvoice && (
        <div className={`print-invoice-portal fixed top-0 left-0 bg-white z-[4000] overflow-hidden ${isGeneratingPdf ? (printPaperSize === 'THERMAL' ? 'w-[80mm] block' : printPaperSize === 'A5' ? 'w-[148mm] min-h-[210mm] block' : 'w-[210mm] min-h-[297mm] block') : 'hidden'}`}>
           <div id="printable-invoice-content" className="bg-white text-slate-900 w-full relative flex flex-col font-sans box-border">
             {printPaperSize === 'THERMAL' ? (
               <div className="w-full text-[10px] leading-snug font-mono text-black p-1 space-y-2">
                 <div className="text-center border-b border-dashed border-black pb-2">
                   <p className="font-black text-sm uppercase tracking-tight">{data.companyProfile.name}</p>
                   {data.companyProfile.tagline && <p className="text-[8px] uppercase">{data.companyProfile.tagline}</p>}
                   <p className="text-[9px]">{data.companyProfile.address}</p>
                   <p className="text-[9px] font-bold">Ph: {data.companyProfile.phone}</p>
                   {data.companyProfile.gstin && <p className="text-[9px] font-bold">GSTIN: {data.companyProfile.gstin}</p>}
                 </div>

                 <div className="text-center border-b border-dashed border-black pb-1.5">
                   <p className="font-black uppercase text-[10px]">{getSubTypeLabel(viewingInvoice.subType)}</p>
                   <p className="text-[8px] uppercase">
                     {printCopyPreset === 'ORIGINAL' ? 'Original for Recipient' : printCopyPreset === 'DUPLICATE' ? 'Duplicate Copy' : 'Triplicate Copy'}
                   </p>
                 </div>

                 <div className="text-[9px] space-y-0.5 border-b border-dashed border-black pb-1.5">
                   <div className="flex justify-between">
                     <span className="font-bold">No: {viewingInvoice.invoiceNo}</span>
                     <span>{new Date(viewingInvoice.date).toLocaleDateString('en-IN')}</span>
                   </div>
                   <p className="font-bold uppercase">Party: {viewingInvoice.partyName}</p>
                   {viewingInvoice.partyPhone && <p>Ph: {viewingInvoice.partyPhone}</p>}
                   {viewingInvoice.partyGstin && <p>GSTIN: {viewingInvoice.partyGstin}</p>}
                 </div>

                 <table className="w-full text-[9px] border-b border-dashed border-black">
                   <thead>
                     <tr className="border-b border-black">
                       <th className="text-left py-1">Item</th>
                       <th className="text-right py-1 w-8">Qty</th>
                       <th className="text-right py-1 w-12">Rate</th>
                       <th className="text-right py-1 w-14">Amt</th>
                     </tr>
                   </thead>
                   <tbody>
                     {viewingInvoice.items.map((it, idx) => (
                       <tr key={idx} className="align-top">
                         <td className="py-1 pr-1">
                           <div className="font-bold">{it.productName}</div>
                           {it.hsn && <div className="text-[7px]">HSN:{it.hsn} GST:{it.gstRate}%</div>}
                         </td>
                         <td className="text-right py-1">{it.quantity}</td>
                         <td className="text-right py-1">{it.rate}</td>
                         <td className="text-right py-1 font-bold">{(it.quantity * it.rate).toFixed(0)}</td>
                       </tr>
                     ))}
                   </tbody>
                 </table>

                 <div className="text-[9px] space-y-0.5 border-b border-dashed border-black pb-1.5">
                   <div className="flex justify-between"><span>Sub Total</span><span>₹{viewingInvoice.subTotal.toFixed(2)}</span></div>
                   <div className="flex justify-between"><span>Total GST</span><span>₹{viewingInvoice.totalGst.toFixed(2)}</span></div>
                   {viewingInvoice.discount ? <div className="flex justify-between"><span>Discount</span><span>-₹{viewingInvoice.discount.toFixed(2)}</span></div> : null}
                   {viewingInvoice.extraCharges ? <div className="flex justify-between"><span>Charges</span><span>+₹{viewingInvoice.extraCharges.toFixed(2)}</span></div> : null}
                   <div className="flex justify-between text-xs font-black border-t border-black pt-1 mt-1">
                     <span>TOTAL</span>
                     <span>₹{viewingInvoice.grandTotal.toLocaleString('en-IN')}</span>
                   </div>
                 </div>

                 <div className="text-[9px] space-y-0.5">
                   <div className="flex justify-between">
                     <span>Paid ({viewingInvoice.paymentMode})</span>
                     <span>₹{viewingInvoice.amountPaid.toLocaleString('en-IN')}</span>
                   </div>
                   {viewingInvoice.paymentRef && <p>Ref: {viewingInvoice.paymentRef}</p>}
                   {viewingInvoice.grandTotal - viewingInvoice.amountPaid > 0 && (
                     <div className="flex justify-between font-black">
                       <span>Balance Due</span>
                       <span>₹{(viewingInvoice.grandTotal - viewingInvoice.amountPaid).toLocaleString('en-IN')}</span>
                     </div>
                   )}
                 </div>

                 {upiQrUrl && (
                   <div className="text-center pt-2 border-t border-dashed border-black">
                     <img src={upiQrUrl} alt="UPI QR" className="w-24 h-24 mx-auto" />
                     <p className="text-[8px] font-bold mt-0.5">Scan to Pay via UPI</p>
                   </div>
                 )}

                 <p className="text-center text-[8px] pt-2 border-t border-dashed border-black">
                   Thank you for your business!
                 </p>
               </div>
             ) : (
                <div className={`${printPaperSize === 'A5' ? 'p-[6mm] text-[10px] min-h-[192mm]' : 'p-[10mm] min-h-[275mm]'} box-border w-full flex flex-col`}>
                    
                    {/* Header */}
                    <div className={`flex justify-between items-start gap-4 ${printPaperSize === 'A5' ? 'mb-4' : 'mb-7'}`}>
                        <div className={`flex items-center ${printPaperSize === 'A5' ? 'gap-2.5' : 'gap-4'} min-w-0`}>
                            {data.companyProfile.logo ? (
                                <img src={data.companyProfile.logo} className={`${printPaperSize === 'A5' ? 'w-11 h-11' : 'w-16 h-16'} object-contain shrink-0`} alt="Logo" />
                            ) : (
                                <div className={`${printPaperSize === 'A5' ? 'w-11 h-11 text-lg' : 'w-16 h-16 text-2xl'} bg-blue-600 rounded-full flex items-center justify-center text-white font-black shrink-0`}>
                                    {data.companyProfile.name.charAt(0)}
                                </div>
                            )}
                            <div className="min-w-0">
                                <h1 className={`${printPaperSize === 'A5' ? 'text-base' : 'text-2xl'} font-black uppercase text-slate-900 tracking-tight leading-none`}>{data.companyProfile.name}</h1>
                                <p className={`${printPaperSize === 'A5' ? 'text-[9px]' : 'text-xs'} font-bold text-slate-500 uppercase tracking-widest mt-1`}>{data.companyProfile.tagline || 'Business Management'}</p>
                                {data.companyProfile.gstin && <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">GSTIN: {data.companyProfile.gstin}</p>}
                            </div>
                        </div>
                        <div className="text-right shrink-0">
                            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">
                              {printCopyPreset === 'ORIGINAL' ? 'Original for Recipient' : printCopyPreset === 'DUPLICATE' ? 'Duplicate for Transporter' : 'Triplicate for Supplier'}
                            </p>
                            <h2 className={`${printPaperSize === 'A5' ? 'text-xl' : 'text-3xl'} font-black uppercase tracking-tight text-blue-600 leading-tight`}>{getSubTypeLabel(viewingInvoice.subType)}</h2>
                            {viewingInvoice.againstInvoiceNo && <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest mt-0.5">Ref Invoice: #{viewingInvoice.againstInvoiceNo}</p>}
                            <p className={`${printPaperSize === 'A5' ? 'text-[9px]' : 'text-xs'} font-bold text-slate-500 uppercase tracking-widest mt-1`}>{data.companyProfile.email}</p>
                            {viewingInvoice.extraFields?.customerCare && <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Care: {viewingInvoice.extraFields.customerCare}</p>}
                        </div>
                    </div>

                    <div className={`flex ${printPaperSize === 'A5' ? 'mb-4' : 'mb-7'}`}>
                        <div className="h-1.5 w-24 bg-blue-600"></div>
                        <div className="h-1.5 flex-1 bg-slate-200"></div>
                    </div>

                    {/* Info Section - Split for Shipping */}
                    <div className={`flex justify-between items-start ${printPaperSize === 'A5' ? 'mb-4 gap-4' : 'mb-7 gap-8'}`}>
                        {/* Billing Details */}
                        <div className="flex-1 min-w-0">
                            <p className="text-slate-500 text-[10px] font-black uppercase tracking-widest mb-1">Details of Receiver (Billed To)</p>
                            <h3 className={`${printPaperSize === 'A5' ? 'text-sm' : 'text-base'} font-black text-slate-900 mb-1`}>{toTitleCase(viewingInvoice.partyName || '')}</h3>
                            <div className={`${printPaperSize === 'A5' ? 'text-[10px]' : 'text-xs'} font-medium text-slate-500 space-y-0.5`}>
                                <p className="leading-tight">{viewingInvoice.partyAddress ? toTitleCase(viewingInvoice.partyAddress) : 'No Address Provided'}</p>
                                <p>Ph: {viewingInvoice.partyPhone}</p>
                                {viewingInvoice.partyArea && <p>Area: {toTitleCase(viewingInvoice.partyArea)} {viewingInvoice.partySubArea ? `, ${toTitleCase(viewingInvoice.partySubArea)}` : ''}</p>}
                                {(viewingInvoice.partyGstin || (viewingInvoice.partyId !== 'WALKIN' && (viewingInvoice.type === 'SALE' ? data.customers : data.suppliers).find(p => p.id === viewingInvoice.partyId)?.gstin)) && (
                                    <p className="font-bold">GSTIN: {(viewingInvoice.partyGstin || (viewingInvoice.type === 'SALE' ? data.customers : data.suppliers).find(p => p.id === viewingInvoice.partyId)?.gstin)?.toUpperCase()}</p>
                                )}
                            </div>
                        </div>

                        {/* Shipping Details */}
                        {viewingInvoice.shippingDetails && (
                            <div className={`flex-1 min-w-0 border-l border-slate-200 ${printPaperSize === 'A5' ? 'pl-4' : 'pl-8'}`}>
                                <p className="text-slate-500 text-[10px] font-black uppercase tracking-widest mb-1">Details of Consignee (Shipped To)</p>
                                <h3 className={`${printPaperSize === 'A5' ? 'text-sm' : 'text-base'} font-black text-slate-900 mb-1`}>{toTitleCase(viewingInvoice.shippingDetails.name || '')}</h3>
                                <div className={`${printPaperSize === 'A5' ? 'text-[10px]' : 'text-xs'} font-medium text-slate-500 space-y-0.5`}>
                                    <p className="leading-tight">{toTitleCase(viewingInvoice.shippingDetails.address || '')}</p>
                                    {viewingInvoice.shippingDetails.gstin && <p className="font-bold">GSTIN: {viewingInvoice.shippingDetails.gstin.toUpperCase()}</p>}
                                </div>
                            </div>
                        )}

                        <div className="text-right space-y-1 shrink-0">
                            <div className="mb-1">
                                <span className={`text-slate-900 font-bold ${printPaperSize === 'A5' ? 'text-xs' : 'text-lg'}`}>Invoice no : </span>
                                <span className={`text-slate-900 font-black ${printPaperSize === 'A5' ? 'text-xs' : 'text-lg'}`}>{viewingInvoice.invoiceNo}</span>
                            </div>
                            <p className={`text-slate-500 font-bold ${printPaperSize === 'A5' ? 'text-[10px]' : 'text-sm'}`}>{new Date(viewingInvoice.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
                            
                            {/* Extra Invoice Meta */}
                            {viewingInvoice.extraFields?.poNo && <p className="text-[10px] font-bold text-slate-600">PO No: {viewingInvoice.extraFields.poNo}</p>}
                            {viewingInvoice.extraFields?.vehicleNo && <p className="text-[10px] font-bold text-slate-600">Vehicle: {viewingInvoice.extraFields.vehicleNo}</p>}
                            {viewingInvoice.extraFields?.ewayBill && <p className="text-[10px] font-bold text-slate-600">E-Way: {viewingInvoice.extraFields.ewayBill}</p>}
                        </div>
                    </div>

                    {/* Table */}
                    <div className={printPaperSize === 'A5' ? 'mb-4' : 'mb-7'}>
                        <table className="w-full border-collapse">
                            <thead>
                                <tr className={`bg-blue-600 text-white ${printPaperSize === 'A5' ? 'text-[8px]' : 'text-[10px]'} font-black uppercase tracking-widest`}>
                                    <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-6' : 'py-3 px-2 w-10'} text-left`}>#</th>
                                    <th className={`${printPaperSize === 'A5' ? 'py-2 px-1' : 'py-3 px-2'} text-left`}>Description</th>
                                    <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-12' : 'py-3 px-2 w-16'} text-center`}>HSN</th>
                                    <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-9' : 'py-3 px-2 w-16'} text-center`}>Qty</th>
                                    <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-14' : 'py-3 px-2 w-24'} text-right`}>Rate</th>
                                    {viewingInvoice.isIgst ? (
                                        <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-14' : 'py-3 px-2 w-20'} text-right`}>IGST</th>
                                    ) : (
                                        <>
                                            <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-12' : 'py-3 px-2 w-16'} text-right`}>CGST</th>
                                            <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-12' : 'py-3 px-2 w-16'} text-right`}>SGST</th>
                                        </>
                                    )}
                                    <th className={`${printPaperSize === 'A5' ? 'py-2 px-1 w-16' : 'py-3 px-2 w-28'} text-right`}>Total</th>
                                </tr>
                            </thead>
                            <tbody className={`${printPaperSize === 'A5' ? 'text-[9px]' : 'text-xs'} font-bold text-slate-700`}>
                                {viewingInvoice.items.map((item, idx) => (
                                    <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-blue-50/50'}>
                                        <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-left border-b border-slate-100`}>{idx + 1}</td>
                                        <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-left border-b border-slate-100`}>
                                            <div className="font-bold">{toTitleCase(item.productName || '')}</div>
                                            {item.serialNumber && <div className="text-[9px] text-indigo-600 font-bold uppercase mt-0.5">S/N: {item.serialNumber}</div>}
                                            {item.remarks && <div className="text-[10px] text-slate-500 font-medium italic mt-0.5">{toTitleCase(item.remarks)}</div>}
                                         </td>
                                        <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-center border-b border-slate-100`}>{item.hsn}</td>
                                        <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-center border-b border-slate-100`}>{item.quantity}</td>
                                        <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-right border-b border-slate-100`}>₹{item.rate}</td>
                                        {viewingInvoice.isIgst ? (
                                            <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-right border-b border-slate-100 text-slate-500`}>
                                                <div>₹{item.igst.toFixed(2)}</div>
                                                {item.gstRate > 0 && <div className="text-[9px] text-slate-400">({formatTaxRate(item.gstRate)}%)</div>}
                                            </td>
                                        ) : (
                                            <>
                                                <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-right border-b border-slate-100 text-slate-500`}>
                                                    <div>₹{item.cgst.toFixed(2)}</div>
                                                    {item.gstRate > 0 && <div className="text-[9px] text-slate-400">({formatTaxRate(item.gstRate / 2)}%)</div>}
                                                </td>
                                                <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-right border-b border-slate-100 text-slate-500`}>
                                                    <div>₹{item.sgst.toFixed(2)}</div>
                                                    {item.gstRate > 0 && <div className="text-[9px] text-slate-400">({formatTaxRate(item.gstRate / 2)}%)</div>}
                                                </td>
                                            </>
                                        )}
                                        <td className={`${printPaperSize === 'A5' ? 'py-1.5 px-1' : 'py-3 px-2'} text-right border-b border-slate-100 text-slate-900`}>₹{item.amount.toFixed(2)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* HSN / SAC Tax Summary Table */}
                    {(() => {
                        const hsnRows = getHsnTaxSummary(viewingInvoice.items, viewingInvoice.isIgst);
                        if (hsnRows.length === 0) return null;
                        const totalTaxable = hsnRows.reduce((s, r) => s + r.taxableValue, 0);
                        const totalCgst = hsnRows.reduce((s, r) => s + r.cgstAmount, 0);
                        const totalSgst = hsnRows.reduce((s, r) => s + r.sgstAmount, 0);
                        const totalIgst = hsnRows.reduce((s, r) => s + r.igstAmount, 0);
                        const totalTax = hsnRows.reduce((s, r) => s + r.totalTax, 0);
                        return (
                            <div className={`${printPaperSize === 'A5' ? 'mb-4' : 'mb-6'} print-avoid-break`}>
                                <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1.5">HSN / SAC Tax Summary</p>
                                <table className="w-full text-[9px] border border-slate-200 border-collapse">
                                    <thead>
                                        <tr className="bg-slate-100 text-slate-700 font-black uppercase">
                                            <th className="py-1.5 px-2 text-left border border-slate-200">HSN / SAC</th>
                                            <th className="py-1.5 px-2 text-right border border-slate-200">Taxable Value</th>
                                            {viewingInvoice.isIgst ? (
                                                <>
                                                    <th className="py-1.5 px-2 text-center border border-slate-200">IGST Rate</th>
                                                    <th className="py-1.5 px-2 text-right border border-slate-200">IGST Amt</th>
                                                </>
                                            ) : (
                                                <>
                                                    <th className="py-1.5 px-2 text-center border border-slate-200">CGST Rate</th>
                                                    <th className="py-1.5 px-2 text-right border border-slate-200">CGST Amt</th>
                                                    <th className="py-1.5 px-2 text-center border border-slate-200">SGST Rate</th>
                                                    <th className="py-1.5 px-2 text-right border border-slate-200">SGST Amt</th>
                                                </>
                                            )}
                                            <th className="py-1.5 px-2 text-right border border-slate-200">Total Tax</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {hsnRows.map((row, i) => (
                                            <tr key={`${row.hsn}-${i}`} className="font-semibold text-slate-700">
                                                <td className="py-1 px-2 border border-slate-200 font-bold text-slate-900">{row.hsn}</td>
                                                <td className="py-1 px-2 text-right border border-slate-200 tabular-nums">₹{row.taxableValue.toFixed(2)}</td>
                                                {viewingInvoice.isIgst ? (
                                                    <>
                                                        <td className="py-1 px-2 text-center border border-slate-200">{formatTaxRate(row.igstRate)}%</td>
                                                        <td className="py-1 px-2 text-right border border-slate-200 tabular-nums">₹{row.igstAmount.toFixed(2)}</td>
                                                    </>
                                                ) : (
                                                    <>
                                                        <td className="py-1 px-2 text-center border border-slate-200">{formatTaxRate(row.cgstRate)}%</td>
                                                        <td className="py-1 px-2 text-right border border-slate-200 tabular-nums">₹{row.cgstAmount.toFixed(2)}</td>
                                                        <td className="py-1 px-2 text-center border border-slate-200">{formatTaxRate(row.sgstRate)}%</td>
                                                        <td className="py-1 px-2 text-right border border-slate-200 tabular-nums">₹{row.sgstAmount.toFixed(2)}</td>
                                                    </>
                                                )}
                                                <td className="py-1 px-2 text-right border border-slate-200 font-bold text-slate-900 tabular-nums">₹{row.totalTax.toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <tr className="bg-slate-50 font-black text-slate-900">
                                            <td className="py-1.5 px-2 border border-slate-200 uppercase">Total</td>
                                            <td className="py-1.5 px-2 text-right border border-slate-200 tabular-nums">₹{totalTaxable.toFixed(2)}</td>
                                            {viewingInvoice.isIgst ? (
                                                <>
                                                    <td className="py-1.5 px-2 border border-slate-200"></td>
                                                    <td className="py-1.5 px-2 text-right border border-slate-200 tabular-nums">₹{totalIgst.toFixed(2)}</td>
                                                </>
                                            ) : (
                                                <>
                                                    <td className="py-1.5 px-2 border border-slate-200"></td>
                                                    <td className="py-1.5 px-2 text-right border border-slate-200 tabular-nums">₹{totalCgst.toFixed(2)}</td>
                                                    <td className="py-1.5 px-2 border border-slate-200"></td>
                                                    <td className="py-1.5 px-2 text-right border border-slate-200 tabular-nums">₹{totalSgst.toFixed(2)}</td>
                                                </>
                                            )}
                                            <td className="py-1.5 px-2 text-right border border-slate-200 tabular-nums">₹{totalTax.toFixed(2)}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        );
                    })()}

                    <div className="flex-1"></div>

                    {/* Bottom Section */}
                    <div className={`flex justify-between items-end ${printPaperSize === 'A5' ? 'gap-5 mb-4' : 'gap-12 mb-7'} print-avoid-break`}>
                        
                        {/* Left Column: Bank & Terms */}
                        <div className="flex-1 space-y-4 min-w-0">
                            {(viewingInvoice.bankDetails || upiQrUrl) && (
                                <div className={`flex items-start ${printPaperSize === 'A5' ? 'gap-2.5' : 'gap-4'}`}>
                                    {viewingInvoice.bankDetails && (
                                        <div className="min-w-0">
                                            <div className="bg-blue-600 text-white font-black text-[10px] uppercase tracking-widest py-1 px-3 inline-block mb-2 rounded">
                                                Banking Details
                                            </div>
                                            <div className={`${printPaperSize === 'A5' ? 'text-[9px]' : 'text-xs'} font-medium text-slate-600 space-y-0.5`}>
                                                <p><span className="font-bold text-slate-800">Bank:</span> {viewingInvoice.bankDetails.bankName}</p>
                                                <p><span className="font-bold text-slate-800">A/C No:</span> {viewingInvoice.bankDetails.accNo}</p>
                                                <p><span className="font-bold text-slate-800">IFSC:</span> {viewingInvoice.bankDetails.ifsc}</p>
                                                <p><span className="font-bold text-slate-800">Branch:</span> {viewingInvoice.bankDetails.branch}</p>
                                                {(viewingInvoice.bankDetails.upiId || data.companyProfile.bankDetails?.upiId) && (
                                                    <p><span className="font-bold text-slate-800">UPI:</span> {viewingInvoice.bankDetails.upiId || data.companyProfile.bankDetails?.upiId}</p>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                    {upiQrUrl && (
                                        <div className="border border-slate-200 rounded-xl p-1.5 bg-white text-center shrink-0">
                                            <img src={upiQrUrl} alt="UPI Payment QR" className={`${printPaperSize === 'A5' ? 'w-16 h-16' : 'w-24 h-24'} object-contain mx-auto`} />
                                            <p className="text-[8px] font-black uppercase tracking-widest text-slate-600 mt-1">Scan to Pay (UPI)</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="pt-3 border-t border-slate-200">
                                {viewingInvoice.terms && (
                                    <>
                                        <p className="font-bold text-slate-800 text-[10px] mb-1 uppercase">Terms & Conditions :</p>
                                        <div className={`${printPaperSize === 'A5' ? 'text-[8px]' : 'text-[9px]'} text-slate-500 leading-relaxed max-w-sm whitespace-pre-line`}>
                                            {viewingInvoice.terms}
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Right Column: Totals & Signature */}
                        <div className={`${printPaperSize === 'A5' ? 'w-52' : 'w-72'} space-y-3 shrink-0`}>
                            <div className="space-y-1.5 pb-1">
                                <div className="flex justify-between text-xs font-bold text-slate-600">
                                    <span>Sub Total</span>
                                    <span className="text-slate-900">₹{viewingInvoice.subTotal.toLocaleString()}</span>
                                </div>
                                {(() => {
                                    const brackets = getTaxBreakdown(viewingInvoice.items, viewingInvoice.isIgst);
                                    if (brackets.length === 0) return null;
                                    return brackets.map(b =>
                                        viewingInvoice.isIgst ? (
                                            <div key={`igst-${b.rate}`} className="flex justify-between text-xs font-bold text-slate-500">
                                                <span>{formatTaxRate(b.rate)}% IGST</span>
                                                <span className="text-slate-700">₹{b.igst.toFixed(2)}</span>
                                            </div>
                                        ) : (
                                            <React.Fragment key={`gst-${b.rate}`}>
                                                <div className="flex justify-between text-xs font-bold text-slate-500">
                                                    <span>{formatTaxRate(b.rate / 2)}% CGST</span>
                                                    <span className="text-slate-700">₹{b.cgst.toFixed(2)}</span>
                                                </div>
                                                <div className="flex justify-between text-xs font-bold text-slate-500">
                                                    <span>{formatTaxRate(b.rate / 2)}% SGST</span>
                                                    <span className="text-slate-700">₹{b.sgst.toFixed(2)}</span>
                                                </div>
                                            </React.Fragment>
                                        )
                                    );
                                })()}
                                <div className="flex justify-between text-xs font-bold text-slate-600">
                                    <span>Total Tax</span>
                                    <span className="text-slate-900">₹{viewingInvoice.totalGst.toLocaleString()}</span>
                                </div>
                                {viewingInvoice.discount ? (
                                    <div className="flex justify-between text-xs font-bold text-rose-600">
                                        <span>Discount (-)</span>
                                        <span>₹{viewingInvoice.discount.toLocaleString()}</span>
                                    </div>
                                ) : null}
                                {viewingInvoice.extraCharges ? (
                                    <div className="flex justify-between text-xs font-bold text-blue-600">
                                        <span>Extra Charges (+)</span>
                                        <span>₹{viewingInvoice.extraCharges.toLocaleString()}</span>
                                    </div>
                                ) : null}
                                {viewingInvoice.roundOff !== 0 && (
                                    <div className="flex justify-between text-xs font-bold text-slate-500">
                                        <span>Round Off</span>
                                        <span>{viewingInvoice.roundOff > 0 ? '+' : ''}{viewingInvoice.roundOff?.toFixed(2)}</span>
                                    </div>
                                )}
                            </div>
                            
                            <div className="bg-blue-600 text-white p-3 flex justify-between items-center rounded">
                                <span className="font-black text-sm uppercase">Grand Total</span>
                                <span className="font-black text-xl">₹{viewingInvoice.grandTotal.toLocaleString()}</span>
                            </div>
                            <div className="text-[9px] font-bold text-slate-500 text-right italic">
                                ({numberToWords(viewingInvoice.grandTotal)})
                            </div>
                            {viewingInvoice.amountPaid > 0 && (
                                <div className="space-y-1 pt-2 border-t border-slate-200 text-[10px] font-bold">
                                    <div className="flex justify-between text-emerald-700">
                                        <span>{viewingInvoice.type === 'SALE' ? 'Received' : 'Paid'} ({viewingInvoice.paymentMode})</span>
                                        <span>₹{viewingInvoice.amountPaid.toLocaleString()}</span>
                                    </div>
                                    {viewingInvoice.paymentRef && (
                                        <div className="flex justify-between text-slate-600 text-[9px]">
                                            <span>Txn ID / Ref #</span>
                                            <span className="uppercase">{viewingInvoice.paymentRef}</span>
                                        </div>
                                    )}
                                    {viewingInvoice.grandTotal - viewingInvoice.amountPaid > 0 && (
                                        <div className="flex justify-between text-rose-600">
                                            <span>Balance Due</span>
                                            <span>₹{(viewingInvoice.grandTotal - viewingInvoice.amountPaid).toLocaleString()}</span>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="pt-10 text-right">
                                <p className="font-serif italic text-2xl text-slate-400 mb-1" style={{ fontFamily: 'cursive' }}>Authorized Signatory</p>
                                <p className="font-black text-slate-900 text-xs uppercase">{data.companyProfile.name}</p>
                            </div>
                        </div>
                    </div>

                    {/* Footer Strip */}
                    <div className="border-t-2 border-slate-200 pt-3 flex justify-between items-center text-slate-500 print-avoid-break">
                        <div className="flex items-center gap-2">
                            <Phone size={14} className="text-blue-600" />
                            <span className="text-[10px] font-bold">{data.companyProfile.phone}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <MapPin size={14} className="text-blue-600" />
                            <span className="text-[10px] font-bold">{data.companyProfile.address.split(',')[0]}</span>
                        </div>
                    </div>
                </div>
             )}
           </div>
        </div>
      )}

      {/* Main UI */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex bg-white p-1.5 rounded-[1.5rem] border border-slate-200 shadow-sm">
            <button onClick={() => { setActiveTab('NEW'); resetForm(); }} className={`px-8 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'NEW' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-700'}`}><Plus size={18} /> New Voucher</button>
            <button onClick={() => setActiveTab('HISTORY')} className={`px-8 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-3 ${activeTab === 'HISTORY' ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-500 hover:text-slate-700'}`}><History size={18} /> Logs</button>
          </div>
          {(editingInvoice || lastVoucherForType) && (
            <button
              type="button"
              onClick={() => handleDuplicateInvoice(editingInvoice || lastVoucherForType!)}
              className="px-4 py-3 bg-white border border-violet-200 text-violet-700 hover:bg-violet-600 hover:text-white rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all shadow-sm flex items-center gap-2"
              title={editingInvoice ? `Duplicate ${editingInvoice.invoiceNo}` : `Duplicate last voucher (${lastVoucherForType?.invoiceNo})`}
            >
              <Copy size={15} /> {editingInvoice ? 'Duplicate Voucher' : 'Duplicate Last'}
            </button>
          )}
          <button
            type="button"
            onClick={cyclePrintPreset}
            className="px-4 py-3 bg-white border border-slate-200 text-slate-700 hover:border-slate-400 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all shadow-sm flex items-center gap-2"
            title="Quick switch print copy label (Original / Duplicate / Triplicate)"
          >
            <Printer size={15} className={themeClasses.text} /> Print Copy: {printPresetShort}
          </button>
        </div>
        <div className="flex flex-col items-end">
           <span className="text-[9px] font-black uppercase text-slate-300 tracking-widest mb-1">Accounting Suite</span>
           <span className={`text-[10px] font-black uppercase ${themeClasses.text} ${themeClasses.lightBg} px-3 py-1 rounded-full border border-slate-200`}>{type} Cycle Active</span>
        </div>
      </div>

      {activeTab === 'NEW' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 xl:gap-6 no-print animate-in fade-in duration-300">
          <div className="lg:col-span-8 xl:col-span-9 space-y-5 xl:space-y-6 min-w-0">
            <div className={`bg-white p-5 xl:p-7 rounded-[2rem] xl:rounded-[2.5rem] border-t-[10px] shadow-sm ${editingInvoice ? 'border-amber-500 ring-4 ring-amber-50' : themeClasses.bg}`}>
              {/* Header Controls */}
              <div className="flex flex-wrap justify-between items-start mb-6 pb-5 border-b border-slate-100 gap-4">
                <div className="flex items-center gap-4">
                  <div className={`p-3.5 rounded-2xl shadow-lg ${editingInvoice ? 'bg-amber-100 text-amber-600' : themeClasses.lightBg + ' ' + themeClasses.text}`}>
                     {editingInvoice ? <Edit2 size={26}/> : <ShoppingBag size={26} />}
                  </div>
                  <div>
                     <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight leading-tight">{editingInvoice ? 'Modify Voucher' : (type === 'SALE' ? 'Sales Ledger' : 'Purchase Ledger')}</h2>
                     <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.3em]">{editingInvoice ? `Editing: ${editingInvoice.invoiceNo}` : 'Integrated Registry System'}</p>
                  </div>
                </div>
                
                <div className="flex flex-col gap-2 items-end">
                    <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/10 p-1 rounded-xl">
                        {(type === 'SALE'
                          ? (['TAX_INVOICE', 'CREDIT_NOTE', 'DELIVERY_CHALLAN', 'PROFORMA_INVOICE'] as const)
                          : (['TAX_INVOICE', 'DEBIT_NOTE', 'DELIVERY_CHALLAN', 'PROFORMA_INVOICE'] as const)
                        ).map(t => (
                            <button
                              key={t}
                              onClick={() => {
                                setSubType(t);
                                if (!editingInvoice) {
                                  setInvoiceNo(generateVoucherNumber(type, t, data.companyProfile.invoicePrefixes));
                                }
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${subType === t ? (t === 'CREDIT_NOTE' || t === 'DEBIT_NOTE' ? 'bg-rose-600 text-white shadow-md' : 'bg-slate-900 text-white shadow-md') : 'text-slate-600 hover:bg-white/50'}`}
                            >
                                {t === 'CREDIT_NOTE' ? 'Credit Note (Return)' : t === 'DEBIT_NOTE' ? 'Debit Note (Return)' : t.replace('_', ' ')}
                            </button>
                        ))}
                    </div>
                    {(subType === 'CREDIT_NOTE' || subType === 'DEBIT_NOTE' || againstInvoiceNo) && (
                      <div className="flex items-center gap-2">
                        <label className="text-[9px] font-black text-rose-600 uppercase tracking-widest">Against Inv #</label>
                        <input
                          type="text"
                          value={againstInvoiceNo}
                          onChange={e => setAgainstInvoiceNo(e.target.value.toUpperCase())}
                          placeholder="e.g. SL-123456"
                          className="border border-rose-200 bg-rose-50 rounded-lg px-2.5 py-1 text-[10px] font-black uppercase text-rose-700 outline-none w-32"
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2 cursor-pointer" onClick={() => setIsIgst(!isIgst)}>
                            <div className={`w-4 h-4 border-2 rounded flex items-center justify-center ${isIgst ? 'bg-blue-600 border-blue-600' : 'border-slate-300'}`}>
                                {isIgst && <CheckCircle size={12} className="text-white"/>}
                            </div>
                            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">IGST (Inter-state)</span>
                        </div>
                        <div className="flex items-center gap-2 cursor-pointer" onClick={() => setGstEnabled(!gstEnabled)}>
                            <div className={`w-9 h-5 rounded-full relative transition-colors ${gstEnabled ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                                <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${gstEnabled ? 'translate-x-4' : ''}`}></div>
                            </div>
                            <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Tax Enabled</span>
                        </div>
                    </div>
                </div>
              </div>
              
              <div className="grid grid-cols-1 xl:grid-cols-4 gap-5 xl:gap-6">
                <div className="xl:col-span-3 space-y-5">
                  {/* Identity Selection */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.25em] ml-1">Select Identity</label>
                    <div className="flex gap-3">
                        <div className="relative flex-1 min-w-0">
                           <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300" size={18} />
                           <select className="w-full border-2 border-slate-100 rounded-2xl p-3.5 pl-11 bg-slate-50 outline-none font-bold text-slate-800 text-xs focus:border-blue-500 transition-all appearance-none" value={selectedPartyId} onChange={e => setSelectedPartyId(e.target.value)}>
                             <option value="">— Walk-in / Manual Entry —</option>
                             {parties.map(p => {
                               const bal = Number(p.outstandingBalance) || 0;
                               const balLabel = p.isDual
                                 ? bal === 0
                                   ? 'Settled'
                                   : type === 'SALE'
                                     ? (bal > 0 ? `Dr ₹${bal.toLocaleString()}` : `Cr ₹${Math.abs(bal).toLocaleString()}`)
                                     : (bal > 0 ? `Cr ₹${bal.toLocaleString()}` : `Dr ₹${Math.abs(bal).toLocaleString()}`)
                                 : `Bal: ₹${bal.toLocaleString()}`;
                               return (
                                 <option key={`${p.id}-${p.isCrossSide ? 'x' : 'a'}`} value={p.id}>
                                   {toTitleCase(p.name)}{p.gstin ? ` [${p.gstin.toUpperCase()}]` : ''}{p.isDual ? ' • Dual A/C' : ''} — {balLabel}
                                 </option>
                               );
                             })}
                           </select>
                        </div>
                        <button onClick={() => setShowQuickPartyModal(true)} className={`px-5 py-3 ${themeClasses.bg} text-white rounded-2xl shadow-lg flex items-center gap-2 active:scale-95 transition-all shrink-0`} title="Register New Identity"><UserPlus size={18} /></button>
                    </div>
                  </div>

                  <div className={`p-5 rounded-3xl border transition-all shadow-sm space-y-4 ${!selectedPartyId ? 'bg-orange-50/20 border-orange-100 ring-2 ring-orange-50' : 'bg-slate-50 border-slate-100'}`}>
                    <h4 className="text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-2">
                      {!selectedPartyId ? <Zap size={14} className="text-orange-500" /> : <ShieldCheck size={14} className="text-blue-600" />}
                      {type === 'SALE' ? 'Customer Profile' : 'Supplier Profile'}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Designation Name</label>
                        <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm disabled:opacity-50" value={!selectedPartyId ? manualName : toTitleCase(selectedParty?.name || '')} onChange={e => setManualName(toTitleCase(e.target.value))} disabled={!!selectedPartyId} placeholder="Full Name" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Primary Contact</label>
                        <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm disabled:opacity-50" value={!selectedPartyId ? manualPhone : (selectedParty?.phone || '')} onChange={e => setManualPhone(e.target.value)} disabled={!!selectedPartyId} placeholder="Phone" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Locality (Area)</label>
                        <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm disabled:opacity-50" value={!selectedPartyId ? manualArea : toTitleCase(selectedParty?.area || '')} onChange={e => setManualArea(toTitleCase(e.target.value))} disabled={!!selectedPartyId} placeholder="City / Area" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Sub-Area / Landmark</label>
                        <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm disabled:opacity-50" value={!selectedPartyId ? manualSubArea : toTitleCase(selectedParty?.subArea || '')} onChange={e => setManualSubArea(toTitleCase(e.target.value))} disabled={!!selectedPartyId} placeholder="Specific Market / Street" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Tax ID (GSTIN)</label>
                        <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm disabled:opacity-50 uppercase" value={!selectedPartyId ? manualGstin : (selectedParty?.gstin || '').toUpperCase()} onChange={e => setManualGstin(toUpperText(e.target.value))} disabled={!!selectedPartyId} placeholder="GSTIN (Optional)" />
                        {manualGstinMatch && (
                          <button
                            type="button"
                            onClick={() => setSelectedPartyId(manualGstinMatch.id)}
                            className="text-[9px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2 py-1 mt-1 inline-flex items-center gap-1 hover:bg-indigo-100 transition-all"
                          >
                            Matches {toTitleCase(manualGstinMatch.name)} — Click to link same account
                          </button>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Full Address</label>
                        <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm disabled:opacity-50" value={!selectedPartyId ? manualAddress : toTitleCase(selectedParty?.address || '')} onChange={e => setManualAddress(toTitleCase(e.target.value))} disabled={!!selectedPartyId} placeholder="Full Billing Address" />
                      </div>
                    </div>
                  </div>

                  {/* Shipping Address Toggle */}
                  <div className={`p-5 rounded-3xl border transition-all shadow-sm space-y-4 ${enableShipping ? 'bg-blue-50/50 border-blue-100' : 'bg-slate-50 border-slate-100 opacity-80'}`}>
                     <div className="flex justify-between items-center gap-3 flex-wrap">
                        <h4 className="text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-2">
                           <TruckIcon size={15} className={enableShipping ? "text-blue-600" : "text-slate-400"} />
                           Shipping Details
                        </h4>
                        <div className="flex items-center gap-2 cursor-pointer" onClick={() => setEnableShipping(!enableShipping)}>
                            <div className={`w-9 h-5 rounded-full relative transition-colors ${enableShipping ? 'bg-blue-500' : 'bg-slate-300'}`}>
                                <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${enableShipping ? 'translate-x-4' : ''}`}></div>
                            </div>
                            <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Ship to different address?</span>
                        </div>
                     </div>
                     
                     {enableShipping && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 animate-in slide-in-from-top-2 fade-in">
                           <div className="md:col-span-2 flex justify-end">
                                <button onClick={copyBillingToShipping} className="text-[9px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-1 hover:underline"><Copy size={12}/> Copy from Billing</button>
                           </div>
                           <div className="space-y-1">
                              <label className="text-[9px] font-black uppercase text-slate-400">Consignee Name</label>
                              <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm" value={shipName} onChange={e => setShipName(toTitleCase(e.target.value))} placeholder="Receiving Party" />
                           </div>
                           <div className="space-y-1">
                              <label className="text-[9px] font-black uppercase text-slate-400">GSTIN (If different)</label>
                              <input type="text" className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm uppercase" value={shipGstin} onChange={e => setShipGstin(toUpperText(e.target.value))} placeholder="Consignee GSTIN" />
                           </div>
                           <div className="space-y-1 md:col-span-2">
                              <label className="text-[9px] font-black uppercase text-slate-400">Shipping Address</label>
                              <textarea className="w-full border-2 border-white rounded-xl p-3 text-xs font-bold bg-white outline-none shadow-sm resize-none" rows={2} value={shipAddress} onChange={e => setShipAddress(toTitleCase(e.target.value))} placeholder="Delivery Location" />
                           </div>
                        </div>
                     )}
                  </div>
                </div>

                <div className="grid grid-cols-2 xl:grid-cols-1 gap-3.5 xl:border-l xl:pl-5 border-slate-100 content-start">
                  <div className="space-y-1"><label className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">Voucher #</label><input type="text" className="w-full border-2 border-slate-100 rounded-xl p-3 text-xs font-black text-slate-700 bg-slate-50 outline-none uppercase" value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} /></div>
                  <div className="space-y-1"><label className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">Timeline</label><input type="date" className="w-full border-2 border-slate-100 rounded-xl p-3 text-xs font-black text-slate-700 bg-slate-50 outline-none" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} /></div>
                  
                  {/* Extra Fields */}
                  <div className="space-y-1"><label className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">P.O. Number</label><input type="text" className="w-full border-2 border-slate-100 rounded-xl p-3 font-bold text-slate-600 bg-slate-50 outline-none uppercase text-xs" placeholder="Optional" value={extraFields.poNo} onChange={e => setExtraFields({...extraFields, poNo: e.target.value})} /></div>
                  <div className="space-y-1"><label className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">Vehicle No</label><input type="text" className="w-full border-2 border-slate-100 rounded-xl p-3 font-bold text-slate-600 bg-slate-50 outline-none uppercase text-xs" placeholder="MH-04..." value={extraFields.vehicleNo} onChange={e => setExtraFields({...extraFields, vehicleNo: e.target.value})} /></div>
                  <div className="space-y-1 col-span-2 xl:col-span-1"><label className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">E-Way Bill</label><input type="text" className="w-full border-2 border-slate-100 rounded-xl p-3 font-bold text-slate-600 bg-slate-50 outline-none uppercase text-xs" placeholder="12 Digit..." value={extraFields.ewayBill} onChange={e => setExtraFields({...extraFields, ewayBill: e.target.value})} /></div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-[2rem] xl:rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 xl:px-7 py-5 border-b bg-slate-50/50 flex justify-between items-center gap-3">
                 <h3 className="font-black text-slate-800 uppercase text-xs tracking-[0.25em]">Voucher Items</h3>
                 <div className="flex gap-2.5">
                    <button onClick={() => setShowQuickProductModal(true)} className="px-4 py-2.5 text-[9px] font-black text-slate-600 bg-slate-100 rounded-xl flex items-center gap-2 hover:bg-slate-200 transition-all uppercase tracking-widest"><PackagePlus size={15} /> Quick SKU</button>
                    <button onClick={() => setItems([...items, { productId: '', productName: '', quantity: 1, rate: 0, hsn: '', gstRate: 0, cgst: 0, sgst: 0, igst: 0, amount: 0, remarks: '' }])} className="px-5 py-2.5 text-[9px] font-black text-white bg-blue-600 rounded-xl flex items-center gap-2 shadow-lg active:scale-95 transition-all uppercase tracking-widest"><Plus size={15} strokeWidth={3} /> Add Line</button>
                 </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50/30 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                    <tr>
                      <th className="px-4 py-3.5 min-w-[190px]">Description of Goods</th>
                      <th className="px-2 py-3.5 text-center w-24">HSN</th>
                      <th className="px-2 py-3.5 text-center w-16">GST %</th>
                      <th className="px-2 py-3.5 text-center w-16">Qty</th>
                      <th className="px-2 py-3.5 text-right w-24">Rate</th>
                      <th className="px-4 py-3.5 text-right w-28">Value</th>
                      <th className="px-2 py-3.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {items.map((item, index) => (
                      <tr key={index} className="hover:bg-slate-50/50 transition-all group">
                        <td className="px-4 py-3">
                           <input list="plist" className="w-full bg-transparent outline-none font-bold text-slate-800 text-sm" placeholder="Start typing product name..." value={item.productName} onChange={e => updateItem(index, 'productName', e.target.value)} />
                           <input type="text" className="w-full bg-transparent outline-none font-medium text-slate-400 text-[10px] mt-0.5" placeholder="Add remarks/specifications..." value={item.remarks || ''} onChange={e => updateItem(index, 'remarks', e.target.value)} />
                           <input type="text" className="w-full bg-transparent outline-none font-bold uppercase text-indigo-500 placeholder:text-slate-300 text-[9px] mt-0.5" placeholder="Serial / Warranty No (optional)" value={item.serialNumber || ''} onChange={e => updateItem(index, 'serialNumber', e.target.value.toUpperCase())} />
                         </td>
                        <td className="px-2 py-3 text-center">
                          <input type="text" className="w-20 text-center bg-slate-50 rounded-lg px-2 py-2 outline-none font-bold text-xs uppercase text-slate-700 border border-transparent focus:border-blue-300" placeholder="HSN" value={item.hsn || ''} onChange={e => updateItem(index, 'hsn', e.target.value)} />
                        </td>
                        <td className="px-2 py-3 text-center">
                          <input type="number" className="w-14 text-center bg-slate-50 rounded-lg px-1.5 py-2 outline-none font-bold text-xs text-emerald-700 border border-transparent focus:border-emerald-300" placeholder="0" value={item.gstRate} onChange={e => updateItem(index, 'gstRate', Number(e.target.value))} />
                        </td>
                        <td className="px-2 py-3 text-center"><input type="number" className="w-14 text-center bg-slate-50 rounded-lg px-1.5 py-2 outline-none font-bold text-xs" value={item.quantity} onChange={e => updateItem(index, 'quantity', Number(e.target.value))} /></td>
                        <td className="px-2 py-3 text-right"><input type="number" className="w-24 text-right bg-slate-50 rounded-lg px-2 py-2 outline-none font-bold text-xs" value={item.rate} onChange={e => updateItem(index, 'rate', Number(e.target.value))} /></td>
                        <td className="px-4 py-3 text-right font-black text-slate-900 tabular-nums text-sm whitespace-nowrap">₹{item.amount.toLocaleString()}</td>
                        <td className="px-2 py-3 text-right"><button onClick={() => setItems(items.filter((_, i) => i !== index))} className="p-1.5 text-slate-300 hover:text-rose-500 transition-colors"><Trash2 size={15} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Terms & Bank Details Inputs */}
            <div className="bg-white rounded-[2rem] xl:rounded-[2.5rem] border border-slate-200 shadow-sm p-5 xl:p-7 grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                    <div className="flex justify-between items-center">
                        <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2"><Landmark size={14}/> Bank Details (For Invoice)</h4>
                        <button onClick={saveBankAsDefault} className="text-[9px] font-black text-blue-600 uppercase tracking-widest hover:underline">Set as Default</button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <input className="border-2 border-slate-100 rounded-xl p-2.5 text-xs font-bold bg-slate-50 outline-none" placeholder="Bank Name" value={bankDetails.bankName} onChange={e => setBankDetails({...bankDetails, bankName: toTitleCase(e.target.value)})} />
                        <input className="border-2 border-slate-100 rounded-xl p-2.5 text-xs font-bold bg-slate-50 outline-none" placeholder="Account No" value={bankDetails.accNo} onChange={e => setBankDetails({...bankDetails, accNo: e.target.value})} />
                        <input className="border-2 border-slate-100 rounded-xl p-2.5 text-xs font-bold bg-slate-50 outline-none uppercase" placeholder="IFSC" value={bankDetails.ifsc} onChange={e => setBankDetails({...bankDetails, ifsc: toUpperText(e.target.value)})} />
                        <input className="border-2 border-slate-100 rounded-xl p-2.5 text-xs font-bold bg-slate-50 outline-none" placeholder="Branch" value={bankDetails.branch} onChange={e => setBankDetails({...bankDetails, branch: toTitleCase(e.target.value)})} />
                        <input className="col-span-2 border-2 border-slate-100 rounded-xl p-2.5 text-xs font-bold bg-slate-50 outline-none" placeholder="UPI ID for Payment QR (e.g. shop@okhdfcbank)" value={bankDetails.upiId || ''} onChange={e => setBankDetails({...bankDetails, upiId: e.target.value.trim()})} />
                    </div>
                </div>
                <div className="space-y-3">
                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2"><FileSignature size={14}/> Terms & Conditions</h4>
                    <textarea className="w-full h-24 border-2 border-slate-100 rounded-xl p-3 text-xs font-bold bg-slate-50 outline-none resize-none" value={terms} onChange={e => setTerms(e.target.value)} />
                </div>
            </div>
          </div>

          <div className="lg:col-span-4 xl:col-span-3 space-y-5 min-w-0">
             <div className="bg-white p-4 xl:p-5 rounded-[1.75rem] border border-slate-200 shadow-sm sticky top-3 space-y-3.5">
                <div className="flex items-center gap-2.5"><div className={`p-2 ${themeClasses.bg} text-white rounded-lg shadow`}><Calculator size={16} /></div><h3 className="font-black text-slate-800 text-[10px] uppercase tracking-widest">Financial Summary</h3></div>
                
                <div className="space-y-2 pb-3 border-b border-slate-100">
                  <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider"><span>Net Value</span><span className="tabular-nums">₹{totals.subTotal.toLocaleString()}</span></div>
                  {(() => {
                    const brackets = getTaxBreakdown(items, isIgst);
                    if (brackets.length === 0) return null;
                    return (
                      <div className="space-y-1 py-1.5 border-y border-slate-50">
                        {brackets.map(b =>
                          isIgst ? (
                            <div key={`draft-igst-${b.rate}`} className="flex justify-between text-[10px] font-bold text-emerald-600/80 uppercase tracking-wider">
                              <span>{formatTaxRate(b.rate)}% IGST</span>
                              <span className="tabular-nums">₹{b.igst.toFixed(2)}</span>
                            </div>
                          ) : (
                            <React.Fragment key={`draft-gst-${b.rate}`}>
                              <div className="flex justify-between text-[10px] font-bold text-emerald-600/80 uppercase tracking-wider">
                                <span>{formatTaxRate(b.rate / 2)}% CGST</span>
                                <span className="tabular-nums">₹{b.cgst.toFixed(2)}</span>
                              </div>
                              <div className="flex justify-between text-[10px] font-bold text-emerald-600/80 uppercase tracking-wider">
                                <span>{formatTaxRate(b.rate / 2)}% SGST</span>
                                <span className="tabular-nums">₹{b.sgst.toFixed(2)}</span>
                              </div>
                            </React.Fragment>
                          )
                        )}
                      </div>
                    );
                  })()}
                  <div className="flex justify-between text-[10px] font-bold text-emerald-600 uppercase tracking-wider"><span>Total Tax</span><span className="tabular-nums">+ ₹{totals.totalGst.toLocaleString()}</span></div>
                  <div className="flex items-center justify-between text-[10px] font-bold text-rose-600 uppercase tracking-wider">
                    <span>Discount (-)</span>
                    <input type="number" className="w-20 text-right bg-slate-50 rounded-lg px-2 py-1 outline-none border border-slate-200 focus:border-rose-300 tabular-nums font-black" value={discount || ''} onChange={e => setDiscount(Number(e.target.value))} placeholder="0" />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-bold text-blue-600 uppercase tracking-wider">
                    <span>Extra Chg (+)</span>
                    <input type="number" className="w-20 text-right bg-slate-50 rounded-lg px-2 py-1 outline-none border border-slate-200 focus:border-blue-300 tabular-nums font-black" value={extraCharges || ''} onChange={e => setExtraCharges(Number(e.target.value))} placeholder="0" />
                  </div>
                  {totals.roundOff !== 0 && <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider"><span>Round Off</span><span className="tabular-nums">{totals.roundOff > 0 ? '+' : ''}{totals.roundOff.toFixed(2)}</span></div>}
                  <div className="pt-2 flex items-baseline justify-between gap-2"><span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Grand Total</span><span className="text-2xl font-black text-slate-900 tracking-tighter tabular-nums leading-none">₹{totals.grandTotal.toLocaleString()}</span></div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{type === 'SALE' ? 'Received Amount' : 'Settled Amount'}</label>
                      {totals.grandTotal > 0 && (
                        <button type="button" onClick={() => setAmountPaid(totals.grandTotal)} className="text-[9px] font-black text-blue-600 uppercase tracking-wider hover:underline">Full Paid</button>
                      )}
                    </div>
                    <input type="number" className="w-full border-2 border-slate-100 rounded-xl px-3.5 py-2.5 text-xl font-black bg-slate-50 outline-none focus:border-blue-500 tabular-nums" placeholder="0.00" value={amountPaid} onChange={e => setAmountPaid(Number(e.target.value))} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Payment Mode</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([
                        { id: 'CASH', label: 'Cash', icon: WalletIcon },
                        { id: 'UPI', label: 'UPI', icon: Smartphone },
                        { id: 'BANK', label: 'Bank', icon: Landmark },
                        { id: 'CHEQUE', label: 'Cheque', icon: CreditCard }
                      ] as const).map(mode => {
                        const Icon = mode.icon;
                        const active = paymentMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setPaymentMode(mode.id)}
                            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all ${active ? `${themeClasses.bg} text-white border-transparent shadow` : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300'}`}
                          >
                            <Icon size={13} />
                            <span>{mode.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Txn ID / Ref #</label>
                    <input
                      type="text"
                      className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500 uppercase"
                      placeholder={
                        paymentMode === 'UPI' ? 'UPI Ref / UTR / Txn ID'
                        : paymentMode === 'CHEQUE' ? 'Cheque No / Bank'
                        : paymentMode === 'BANK' ? 'UTR / NEFT / IMPS Ref #'
                        : 'Receipt / Ref # (Optional)'
                      }
                      value={paymentRef}
                      onChange={e => setPaymentRef(toUpperText(e.target.value))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Print Copy &amp; Paper Size</label>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { id: 'ORIGINAL', label: 'Orig.' },
                        { id: 'DUPLICATE', label: 'Dup.' },
                        { id: 'TRIPLICATE', label: 'Trip.' }
                      ] as const).map(cp => (
                        <button
                          key={cp.id}
                          type="button"
                          onClick={() => setPrintCopyPreset(cp.id)}
                          className={`py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider border transition-all ${printCopyPreset === cp.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'}`}
                          title={cp.id === 'ORIGINAL' ? 'Original for Recipient' : cp.id === 'DUPLICATE' ? 'Duplicate for Transporter' : 'Triplicate for Supplier'}
                        >
                          {cp.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { id: 'A4', label: 'A4' },
                        { id: 'A5', label: 'A5' },
                        { id: 'THERMAL', label: '80mm' }
                      ] as const).map(sz => (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => setPrintPaperSize(sz.id)}
                          className={`py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider border transition-all ${printPaperSize === sz.id ? `${themeClasses.bg} text-white border-transparent` : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'}`}
                          title={sz.id === 'THERMAL' ? '3-inch Thermal Receipt (80mm)' : `${sz.id} Sheet`}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={`px-3.5 py-2.5 rounded-xl flex justify-between items-center ${remainingBalance > 0 ? 'bg-rose-50 text-rose-600 border border-rose-100' : 'bg-emerald-50 text-emerald-600 border border-emerald-100'}`}>
                    <div className="flex flex-col"><span className="text-[9px] font-black uppercase opacity-70">Balance Due</span><span className="font-black text-base tabular-nums">₹{remainingBalance.toLocaleString()}</span></div>
                    {remainingBalance === 0 ? <CheckCircle className="text-emerald-500" size={20} /> : <AlertCircle className="text-rose-500" size={20} />}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button onClick={() => handlePrint(null)} className="py-3 bg-slate-100 text-slate-700 font-black rounded-xl uppercase tracking-wider text-[10px] hover:bg-slate-200 transition-all flex items-center justify-center gap-1.5" title={`Print preview as ${printCopyPreset}`}><Printer size={14} /> Print ({printPresetShort})</button>
                    <button onClick={handleSaveInvoice} className={`py-3 text-white font-black rounded-xl shadow-lg uppercase tracking-wider text-[10px] active:scale-95 transition-all ${editingInvoice ? 'bg-amber-600' : themeClasses.bg}`}>{editingInvoice ? 'Update' : 'Post Ledger'}</button>
                  </div>
                  {editingInvoice && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button type="button" onClick={() => handleDuplicateInvoice(editingInvoice)} className="py-2.5 bg-violet-50 text-violet-700 border border-violet-200 font-black rounded-xl uppercase tracking-wider text-[10px] hover:bg-violet-600 hover:text-white transition-all flex items-center justify-center gap-1.5"><Copy size={13} /> Duplicate</button>
                      <button type="button" onClick={resetForm} className="py-2.5 bg-slate-100 text-slate-600 font-black rounded-xl uppercase tracking-wider text-[10px] hover:bg-slate-200 transition-all">Cancel Edit</button>
                    </div>
                  )}
                </div>
             </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4 no-print animate-in fade-in duration-500">
           {/* Filter Toolbar & Export */}
           <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm p-5 space-y-4">
             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3">
               <div className="lg:col-span-4 relative">
                 <SearchIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                 <input
                   type="text"
                   value={logSearch}
                   onChange={e => setLogSearch(e.target.value)}
                   placeholder="Search voucher #, party, phone, Txn ID, item..."
                   className="w-full border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                 />
               </div>
               <div className="lg:col-span-2">
                 <input
                   type="date"
                   value={logDateFrom}
                   onChange={e => setLogDateFrom(e.target.value)}
                   className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                   title="From date"
                 />
               </div>
               <div className="lg:col-span-2">
                 <input
                   type="date"
                   value={logDateTo}
                   onChange={e => setLogDateTo(e.target.value)}
                   className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                   title="To date"
                 />
               </div>
               <div className="lg:col-span-2">
                 <select
                   value={logStatusFilter}
                   onChange={e => setLogStatusFilter(e.target.value as any)}
                   className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                 >
                   <option value="ALL">All Status</option>
                   <option value="PAID">Fully Paid</option>
                   <option value="PARTIAL">Partial</option>
                   <option value="DUE">Unpaid / Due</option>
                 </select>
               </div>
               <div className="lg:col-span-2">
                 <select
                   value={logModeFilter}
                   onChange={e => setLogModeFilter(e.target.value as any)}
                   className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold bg-slate-50 outline-none focus:border-blue-500"
                 >
                   <option value="ALL">All Modes</option>
                   <option value="CASH">Cash</option>
                   <option value="UPI">UPI</option>
                   <option value="BANK">Bank</option>
                   <option value="CHEQUE">Cheque</option>
                 </select>
               </div>
             </div>

             <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
               <div className="flex flex-wrap items-center gap-4 text-[10px] font-black uppercase tracking-wider">
                 <span className="text-slate-500">{filteredLogInvoices.length} Vouchers</span>
                 <span className="text-blue-600">Total: ₹{logSummary.total.toLocaleString()}</span>
                 <span className="text-emerald-600">{type === 'SALE' ? 'Received' : 'Paid'}: ₹{logSummary.paid.toLocaleString()}</span>
                 <span className="text-rose-600">Due: ₹{logSummary.due.toLocaleString()}</span>
               </div>
               <div className="flex flex-wrap items-center gap-2">
                 <div className="flex items-center bg-slate-100 p-1 rounded-xl gap-1" title="Default print copy preset for voucher printing">
                   <span className="text-[9px] font-black uppercase text-slate-400 px-2 flex items-center gap-1"><Printer size={12} /> Copy</span>
                   {([
                     { id: 'ORIGINAL', label: 'Orig.' },
                     { id: 'DUPLICATE', label: 'Dup.' },
                     { id: 'TRIPLICATE', label: 'Trip.' }
                   ] as const).map(cp => (
                     <button
                       key={cp.id}
                       type="button"
                       onClick={() => setPrintCopyPreset(cp.id)}
                       className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${printCopyPreset === cp.id ? 'bg-slate-900 text-white shadow' : 'text-slate-500 hover:text-slate-900'}`}
                     >
                       {cp.label}
                     </button>
                   ))}
                 </div>
                 <div className="flex items-center bg-slate-100 p-1 rounded-xl gap-1" title="Print paper layout">
                   {([
                     { id: 'A4', label: 'A4' },
                     { id: 'A5', label: 'A5' },
                     { id: 'THERMAL', label: '80mm' }
                   ] as const).map(sz => (
                     <button
                       key={sz.id}
                       type="button"
                       onClick={() => setPrintPaperSize(sz.id)}
                       className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${printPaperSize === sz.id ? `${themeClasses.bg} text-white shadow` : 'text-slate-500 hover:text-slate-900'}`}
                     >
                       {sz.label}
                     </button>
                   ))}
                 </div>
                 {hasActiveLogFilters && (
                   <button
                     type="button"
                     onClick={() => {
                       setLogSearch('');
                       setLogDateFrom('');
                       setLogDateTo('');
                       setLogStatusFilter('ALL');
                       setLogModeFilter('ALL');
                     }}
                     className="px-3.5 py-2 bg-slate-100 text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-wider hover:bg-slate-200 transition-all flex items-center gap-1.5"
                   >
                     <X size={13} /> Clear
                   </button>
                 )}
                 <button
                   type="button"
                   onClick={handleExportLogsExcel}
                   disabled={filteredLogInvoices.length === 0}
                   className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider hover:bg-emerald-700 disabled:opacity-40 transition-all flex items-center gap-1.5 shadow-sm"
                 >
                   <FileSpreadsheet size={14} /> Export Excel
                 </button>
               </div>
             </div>
           </div>

           <div className="bg-white rounded-[2.5rem] border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-left">
               <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                  <tr>
                    <th className="px-6 py-5">
                      <button
                        type="button"
                        onClick={() => setDateSortOrder(prev => prev === 'DESC' ? 'ASC' : 'DESC')}
                        className="inline-flex items-center gap-1.5 hover:text-slate-700 transition-colors uppercase tracking-widest"
                        title={`Sorted by date (${dateSortOrder === 'DESC' ? 'Newest first' : 'Oldest first'}). Click to switch.`}
                      >
                        Date
                        <ChevronDown size={12} className={`transition-transform ${dateSortOrder === 'ASC' ? 'rotate-180' : ''}`} />
                      </button>
                    </th>
                    <th className="px-4 py-5">Voucher #</th><th className="px-4 py-5">Identity Profile</th><th className="px-4 py-5">Payment</th><th className="px-4 py-5">Txn ID</th><th className="text-right px-6 py-5">Grand Total</th><th className="px-6 py-5 text-center">Action</th>
                  </tr>
               </thead>
               <tbody className="divide-y divide-slate-50">
                  {filteredLogInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs font-bold text-slate-400">
                        No {type === 'SALE' ? 'sales invoices' : 'purchase bills'} match your current filters.
                      </td>
                    </tr>
                  ) : filteredLogInvoices.map(inv => {
                    const waUrl = getInvoiceWhatsAppUrl(inv);
                    const hasDue = inv.grandTotal - inv.amountPaid > 0;
                    return (
                    <tr key={inv.id} className="hover:bg-slate-50/50 transition-all group">
                       <td className="px-6 py-4 text-xs font-bold text-slate-500 whitespace-nowrap">{new Date(inv.date).toLocaleDateString()}</td>
                       <td className="px-4 py-4 font-black text-slate-900 whitespace-nowrap">
                           {inv.invoiceNo}
                           <span className={`block text-[8px] uppercase font-bold mt-0.5 ${inv.subType === 'CREDIT_NOTE' || inv.subType === 'DEBIT_NOTE' ? 'text-rose-600' : inv.subType === 'PROFORMA_INVOICE' || inv.subType === 'DELIVERY_CHALLAN' ? 'text-indigo-600' : 'text-slate-400'}`}>
                             {getSubTypeLabel(inv.subType)}
                           </span>
                           {inv.againstInvoiceNo && <span className="block text-[8px] text-amber-600 font-bold">Ref: #{inv.againstInvoiceNo}</span>}
                       </td>
                       <td className="px-4 py-4 font-bold text-slate-700">{toTitleCase(inv.partyName || '')}</td>
                       <td className="px-4 py-4">
                           <button onClick={() => openPaymentUpdateModal(inv)} className="text-left group/pay hover:bg-slate-100 px-2.5 py-1.5 rounded-xl transition-all" title="Click to update payment & mode">
                             <div className="flex items-center gap-2">
                               <span className={`text-xs font-black tabular-nums ${inv.amountPaid >= inv.grandTotal ? 'text-emerald-600' : inv.amountPaid > 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                                 ₹{inv.amountPaid.toLocaleString()}
                               </span>
                               <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600 group-hover/pay:bg-white">
                                 {inv.paymentMode || 'CASH'}
                               </span>
                             </div>
                             {hasDue && (
                               <span className="block text-[9px] font-bold text-rose-500 mt-0.5">Due: ₹{(inv.grandTotal - inv.amountPaid).toLocaleString()}</span>
                             )}
                           </button>
                       </td>
                       <td className="px-4 py-4 whitespace-nowrap">
                         <button onClick={() => openPaymentUpdateModal(inv)} className="text-left hover:bg-slate-100 px-2 py-1 rounded-lg transition-all" title="Click to add or edit Txn ID">
                           {inv.paymentRef ? (
                             <span className="inline-block px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px] font-black uppercase tracking-wider">{inv.paymentRef}</span>
                           ) : (
                             <span className="text-[10px] font-bold text-slate-300">— Add</span>
                           )}
                         </button>
                       </td>
                       <td className="px-6 py-4 text-right font-black text-blue-600 tabular-nums whitespace-nowrap">₹{inv.grandTotal.toLocaleString()}</td>
                       <td className="px-6 py-4">
                         <div className="flex justify-center gap-1.5 flex-wrap">
                           {waUrl ? (
                             <a
                               href={waUrl}
                               target="_blank"
                               rel="noopener noreferrer"
                               className={`p-2 bg-white rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all ${inv.type === 'SALE' && hasDue ? 'text-amber-500 hover:bg-amber-50' : 'text-emerald-500 hover:bg-emerald-50'}`}
                               title={inv.type === 'SALE' && hasDue ? 'Send WhatsApp Payment Reminder' : 'Send Invoice Summary via WhatsApp'}
                             >
                               <MessageCircle size={15}/>
                             </a>
                           ) : (
                             <span className="p-2 bg-slate-50 text-slate-200 rounded-xl border border-slate-100 cursor-not-allowed" title="No valid phone number saved">
                               <MessageCircle size={15}/>
                             </span>
                           )}
                           <button onClick={() => openPaymentUpdateModal(inv)} className="p-2 bg-white text-slate-400 hover:text-emerald-600 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title="Update Payment, Mode & Txn ID"><IndianRupee size={15}/></button>
                           {(inv.subType === 'PROFORMA_INVOICE' || inv.subType === 'DELIVERY_CHALLAN') && (
                             <button onClick={() => handleConvertToTaxInvoice(inv)} className="p-2 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-xl border border-indigo-100 shadow-sm active:scale-90 transition-all" title="Convert to Tax Invoice"><ArrowRight size={15}/></button>
                           )}
                           <button onClick={() => handleDuplicateInvoice(inv)} className="p-2 bg-white text-slate-400 hover:text-violet-600 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title="Duplicate Voucher"><Copy size={15}/></button>
                           <button onClick={() => setDetailInvoice(inv)} className="p-2 bg-white text-slate-400 hover:text-blue-600 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title="View Details"><Eye size={15}/></button>
                           <button onClick={() => handleEditInvoice(inv)} className="p-2 bg-white text-slate-400 hover:text-amber-600 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title="Edit Voucher"><Edit2 size={15}/></button>
                           <button onClick={() => handlePrint(inv)} className="p-2 bg-white text-slate-400 hover:text-slate-700 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title={`Print (${printCopyPreset})`}><Printer size={15}/></button>
                           <button onClick={() => handleDownloadPdf(inv)} className="p-2 bg-white text-slate-400 hover:text-indigo-600 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title="Download PDF">
                              {isGeneratingPdf && viewingInvoice?.id === inv.id ? <Loader2 size={15} className="animate-spin text-indigo-600"/> : <Download size={15}/>}
                           </button>
                           <button onClick={() => handleDeleteInvoice(inv)} className="p-2 bg-white text-slate-400 hover:text-rose-600 rounded-xl border border-slate-100 shadow-sm active:scale-90 transition-all" title="Delete"><Trash2 size={15}/></button>
                         </div>
                       </td>
                    </tr>
                  );})}
               </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail View Modal */}
      {detailInvoice && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4 no-print">
           <div className="bg-white rounded-[3.5rem] w-full max-w-2xl shadow-2xl overflow-hidden animate-in zoom-in border border-white/20 flex flex-col max-h-[85vh]">
              <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between">
                 <div className="flex items-center gap-4">
                    <div className="p-4 rounded-2xl shadow-xl bg-blue-600 text-white"><FileText size={24}/></div>
                    <div><h3 className="font-black text-slate-800 uppercase tracking-tighter text-xl">Voucher Details</h3><p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">#{detailInvoice.invoiceNo}</p></div>
                 </div>
                 <button onClick={() => setDetailInvoice(null)} className="p-3 text-slate-400 hover:bg-white rounded-full transition-all"><X size={24}/></button>
              </div>
              <div className="flex-1 overflow-y-auto p-8 space-y-6">
                 <div className="grid grid-cols-2 gap-6 bg-slate-50 p-6 rounded-3xl border border-slate-100">
                    <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Party Name</p><p className="text-sm font-black text-slate-800">{toTitleCase(detailInvoice.partyName || '')}</p></div>
                    <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Date</p><p className="text-sm font-bold text-slate-600">{new Date(detailInvoice.date).toLocaleDateString()}</p></div>
                    <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Type</p><p className="text-sm font-bold text-slate-600 uppercase">{detailInvoice.subType?.replace('_', ' ')}</p></div>
                    <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Status</p><p className={`text-sm font-bold uppercase ${detailInvoice.grandTotal === detailInvoice.amountPaid ? 'text-emerald-600' : 'text-rose-600'}`}>{detailInvoice.grandTotal === detailInvoice.amountPaid ? 'Fully Paid' : 'Partial/Due'}</p></div>
                    <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">{detailInvoice.type === 'SALE' ? 'Received Amount' : 'Paid Amount'}</p><p className="text-sm font-black text-emerald-600 tabular-nums">₹{detailInvoice.amountPaid.toLocaleString()}</p></div>
                    <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Payment Mode</p><p className="text-sm font-black text-slate-800 uppercase">{detailInvoice.paymentMode || 'CASH'}</p></div>
                    {detailInvoice.paymentRef && (
                        <div className="col-span-2 pt-2 border-t border-slate-200 flex items-center justify-between">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Transaction ID / Ref #</p>
                            <p className="text-xs font-black text-slate-800 uppercase">{detailInvoice.paymentRef}</p>
                        </div>
                    )}
                    {detailInvoice.shippingDetails && (
                        <div className="col-span-2 pt-2 border-t border-slate-200">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Shipped To</p>
                            <p className="text-xs font-bold text-slate-700">{toTitleCase(detailInvoice.shippingDetails.name || '')}, {toTitleCase(detailInvoice.shippingDetails.address || '')}</p>
                        </div>
                    )}
                 </div>
                 
                 <table className="w-full text-left">
                    <thead className="bg-white text-slate-400 font-black uppercase text-[9px] tracking-widest border-b border-slate-100">
                       <tr><th className="py-3">Item</th><th className="py-3 text-center">HSN</th><th className="py-3 text-center">Qty</th><th className="py-3 text-right">Rate</th><th className="py-3 text-right">Total</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                       {detailInvoice.items.map((item, idx) => (
                          <tr key={idx}>
                             <td className="py-3">
                                 <div className="text-xs font-bold text-slate-700">{toTitleCase(item.productName || '')}</div>
                                 {item.remarks && <div className="text-[9px] text-slate-400 font-medium mt-0.5">{toTitleCase(item.remarks)}</div>}
                              </td>
                             <td className="py-3 text-center text-[10px] font-bold text-slate-500">{item.hsn}</td>
                             <td className="py-3 text-center text-xs font-black text-slate-800">{item.quantity}</td>
                             <td className="py-3 text-right text-xs font-bold text-slate-600">₹{item.rate.toLocaleString()}</td>
                             <td className="py-3 text-right text-xs font-black text-slate-900">₹{item.amount.toLocaleString()}</td>
                          </tr>
                       ))}
                    </tbody>
                 </table>

                 {/* HSN / SAC Tax Summary in Detail Modal */}
                 {(() => {
                    const hsnRows = getHsnTaxSummary(detailInvoice.items, detailInvoice.isIgst);
                    if (hsnRows.length === 0) return null;
                    const totalTaxable = hsnRows.reduce((s, r) => s + r.taxableValue, 0);
                    const totalCgst = hsnRows.reduce((s, r) => s + r.cgstAmount, 0);
                    const totalSgst = hsnRows.reduce((s, r) => s + r.sgstAmount, 0);
                    const totalIgst = hsnRows.reduce((s, r) => s + r.igstAmount, 0);
                    const totalTax = hsnRows.reduce((s, r) => s + r.totalTax, 0);
                    return (
                        <div className="pt-2">
                            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-2">HSN / SAC Tax Summary</p>
                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                                <table className="w-full text-[10px] text-left">
                                    <thead className="bg-slate-50 text-slate-500 font-black uppercase">
                                        <tr>
                                            <th className="py-2 px-3">HSN</th>
                                            <th className="py-2 px-2 text-right">Taxable</th>
                                            {detailInvoice.isIgst ? (
                                                <th className="py-2 px-2 text-right">IGST</th>
                                            ) : (
                                                <>
                                                    <th className="py-2 px-2 text-right">CGST</th>
                                                    <th className="py-2 px-2 text-right">SGST</th>
                                                </>
                                            )}
                                            <th className="py-2 px-3 text-right">Total Tax</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {hsnRows.map((row, idx) => (
                                            <tr key={`${row.hsn}-${idx}`} className="font-semibold text-slate-700">
                                                <td className="py-1.5 px-3 font-bold text-slate-900">{row.hsn}</td>
                                                <td className="py-1.5 px-2 text-right tabular-nums">₹{row.taxableValue.toFixed(2)}</td>
                                                {detailInvoice.isIgst ? (
                                                    <td className="py-1.5 px-2 text-right tabular-nums">{formatTaxRate(row.igstRate)}% (₹{row.igstAmount.toFixed(2)})</td>
                                                ) : (
                                                    <>
                                                        <td className="py-1.5 px-2 text-right tabular-nums">{formatTaxRate(row.cgstRate)}% (₹{row.cgstAmount.toFixed(2)})</td>
                                                        <td className="py-1.5 px-2 text-right tabular-nums">{formatTaxRate(row.sgstRate)}% (₹{row.sgstAmount.toFixed(2)})</td>
                                                    </>
                                                )}
                                                <td className="py-1.5 px-3 text-right font-black text-slate-900 tabular-nums">₹{row.totalTax.toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="bg-slate-100 font-black text-slate-900">
                                        <tr>
                                            <td className="py-1.5 px-3 uppercase">Total</td>
                                            <td className="py-1.5 px-2 text-right tabular-nums">₹{totalTaxable.toFixed(2)}</td>
                                            {detailInvoice.isIgst ? (
                                                <td className="py-1.5 px-2 text-right tabular-nums">₹{totalIgst.toFixed(2)}</td>
                                            ) : (
                                                <>
                                                    <td className="py-1.5 px-2 text-right tabular-nums">₹{totalCgst.toFixed(2)}</td>
                                                    <td className="py-1.5 px-2 text-right tabular-nums">₹{totalSgst.toFixed(2)}</td>
                                                </>
                                            )}
                                            <td className="py-1.5 px-3 text-right tabular-nums">₹{totalTax.toFixed(2)}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </div>
                    );
                 })()}

                 <div className="flex justify-end pt-4 border-t border-slate-100">
                    <div className="text-right space-y-1">
                       <div className="flex justify-between w-48 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><span>Subtotal</span><span>₹{detailInvoice.subTotal.toLocaleString()}</span></div>
                       {getTaxBreakdown(detailInvoice.items, detailInvoice.isIgst).map(b =>
                         detailInvoice.isIgst ? (
                           <div key={`det-igst-${b.rate}`} className="flex justify-between w-48 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                             <span>{formatTaxRate(b.rate)}% IGST</span>
                             <span>₹{b.igst.toFixed(2)}</span>
                           </div>
                         ) : (
                           <React.Fragment key={`det-gst-${b.rate}`}>
                             <div className="flex justify-between w-48 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                               <span>{formatTaxRate(b.rate / 2)}% CGST</span>
                               <span>₹{b.cgst.toFixed(2)}</span>
                             </div>
                             <div className="flex justify-between w-48 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                               <span>{formatTaxRate(b.rate / 2)}% SGST</span>
                               <span>₹{b.sgst.toFixed(2)}</span>
                             </div>
                           </React.Fragment>
                         )
                       )}
                       <div className="flex justify-between w-48 text-[10px] font-bold text-emerald-600 uppercase tracking-widest"><span>GST</span><span>₹{detailInvoice.totalGst.toLocaleString()}</span></div>
                       {detailInvoice.discount ? (
                           <div className="flex justify-between w-48 text-[10px] font-bold text-rose-600 uppercase tracking-widest"><span>Discount</span><span>- ₹{detailInvoice.discount.toLocaleString()}</span></div>
                       ) : null}
                       {detailInvoice.extraCharges ? (
                           <div className="flex justify-between w-48 text-[10px] font-bold text-blue-600 uppercase tracking-widest"><span>Extra Charges</span><span>+ ₹{detailInvoice.extraCharges.toLocaleString()}</span></div>
                       ) : null}
                       {detailInvoice.roundOff !== 0 && (
                           <div className="flex justify-between w-48 text-[10px] font-bold text-slate-400 uppercase tracking-widest"><span>Round Off</span><span>{detailInvoice.roundOff > 0 ? '+' : ''}{detailInvoice.roundOff?.toFixed(2)}</span></div>
                       )}
                       <div className="flex justify-between w-48 text-xl font-black text-slate-900 uppercase tracking-tighter pt-2 border-t border-slate-200"><span>Total</span><span>₹{detailInvoice.grandTotal.toLocaleString()}</span></div>
                    </div>
                 </div>
              </div>
              <div className="p-6 bg-slate-50 border-t flex flex-wrap items-center justify-between gap-3">
                 <div className="flex flex-wrap items-center gap-2">
                   <div className="flex items-center bg-white border border-slate-200 p-1 rounded-xl gap-1">
                     {([
                       { id: 'ORIGINAL', label: 'Orig.' },
                       { id: 'DUPLICATE', label: 'Dup.' },
                       { id: 'TRIPLICATE', label: 'Trip.' }
                     ] as const).map(cp => (
                       <button
                         key={cp.id}
                         type="button"
                         onClick={() => setPrintCopyPreset(cp.id)}
                         className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${printCopyPreset === cp.id ? 'bg-slate-900 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}
                       >
                         {cp.label}
                       </button>
                     ))}
                   </div>
                   <div className="flex items-center bg-white border border-slate-200 p-1 rounded-xl gap-1">
                     {([
                       { id: 'A4', label: 'A4' },
                       { id: 'A5', label: 'A5' },
                       { id: 'THERMAL', label: '80mm' }
                     ] as const).map(sz => (
                       <button
                         key={sz.id}
                         type="button"
                         onClick={() => setPrintPaperSize(sz.id)}
                         className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${printPaperSize === sz.id ? `${themeClasses.bg} text-white shadow` : 'text-slate-500 hover:text-slate-800'}`}
                       >
                         {sz.label}
                       </button>
                     ))}
                   </div>
                   <button
                     type="button"
                     onClick={() => handlePrint(detailInvoice)}
                     className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5"
                   >
                     <Printer size={13} /> Print
                   </button>
                 </div>
                 <div className="flex flex-wrap justify-end gap-2.5">
                   {(detailInvoice.subType === 'PROFORMA_INVOICE' || detailInvoice.subType === 'DELIVERY_CHALLAN') && (
                     <button onClick={() => handleConvertToTaxInvoice(detailInvoice)} className="px-5 py-3 bg-indigo-600 text-white font-black text-[10px] uppercase tracking-widest rounded-xl hover:bg-indigo-700 transition-all flex items-center gap-2"><ArrowRight size={14}/> Convert to Tax Invoice</button>
                   )}
                   <button onClick={() => handleDuplicateInvoice(detailInvoice)} className="px-5 py-3 bg-violet-600 text-white font-black text-[10px] uppercase tracking-widest rounded-xl hover:bg-violet-700 transition-all flex items-center gap-2"><Copy size={14}/> Duplicate Voucher</button>
                   <button onClick={() => openPaymentUpdateModal(detailInvoice)} className="px-5 py-3 bg-emerald-600 text-white font-black text-[10px] uppercase tracking-widest rounded-xl hover:bg-emerald-700 transition-all flex items-center gap-2"><IndianRupee size={14}/> Update Payment</button>
                   <button onClick={() => { setDetailInvoice(null); handleEditInvoice(detailInvoice); }} className="px-5 py-3 bg-slate-900 text-white font-black text-[10px] uppercase tracking-widest rounded-xl hover:bg-slate-800 transition-all flex items-center gap-2"><Edit2 size={14}/> Modify</button>
                 </div>
              </div>
           </div>
        </div>
      )}

      {/* QUICK PAYMENT & MODE UPDATE MODAL */}
      {paymentModalInvoice && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[550] flex items-center justify-center p-4 no-print">
           <div className="bg-white rounded-[3.5rem] w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in border border-white/20">
              <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between">
                 <div className="flex items-center gap-4">
                   <div className="p-4 rounded-2xl shadow-xl bg-emerald-600 text-white"><IndianRupee size={24}/></div>
                   <div>
                     <h3 className="font-black text-slate-800 uppercase tracking-tighter text-xl">Update Payment</h3>
                     <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">#{paymentModalInvoice.invoiceNo} • {paymentModalInvoice.partyName}</p>
                   </div>
                 </div>
                 <button onClick={() => setPaymentModalInvoice(null)} className="p-3 text-slate-400 hover:bg-white rounded-full transition-all"><X size={24}/></button>
              </div>
              <div className="p-8 space-y-6">
                 <div className="flex justify-between items-center p-4 rounded-2xl bg-slate-50 border border-slate-100">
                   <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Invoice Total</span>
                   <span className="text-lg font-black text-slate-900 tabular-nums">₹{paymentModalInvoice.grandTotal.toLocaleString()}</span>
                 </div>
                 <div className="space-y-2">
                   <div className="flex justify-between items-center">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-1">{paymentModalInvoice.type === 'SALE' ? 'Received Amount (₹)' : 'Paid Amount (₹)'}</label>
                     <button type="button" onClick={() => setQuickPayAmount(paymentModalInvoice.grandTotal)} className="text-[9px] font-black text-blue-600 uppercase tracking-widest hover:underline">Mark Full Paid</button>
                   </div>
                   <input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-4 text-2xl font-black bg-slate-50 outline-none focus:border-emerald-500 tabular-nums" value={quickPayAmount} onChange={e => setQuickPayAmount(Number(e.target.value))} />
                 </div>
                 <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-1">Mode of Payment</label>
                   <div className="grid grid-cols-2 gap-2">
                     {([
                       { id: 'CASH', label: 'Cash', icon: WalletIcon },
                       { id: 'UPI', label: 'UPI', icon: Smartphone },
                       { id: 'BANK', label: 'Bank', icon: Landmark },
                       { id: 'CHEQUE', label: 'Cheque', icon: CreditCard }
                     ] as const).map(mode => {
                       const Icon = mode.icon;
                       const active = quickPayMode === mode.id;
                       return (
                         <button
                           key={mode.id}
                           type="button"
                           onClick={() => setQuickPayMode(mode.id)}
                           className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest border-2 transition-all ${active ? 'bg-emerald-600 text-white border-transparent shadow-lg' : 'bg-slate-50 text-slate-500 border-slate-100 hover:border-slate-300'}`}
                         >
                           <Icon size={14} />
                           <span>{mode.label}</span>
                         </button>
                       );
                     })}
                   </div>
                 </div>
                 <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-1">Transaction ID / Ref #</label>
                   <input
                     type="text"
                     className="w-full border-2 border-slate-100 rounded-2xl p-4 text-xs font-bold bg-slate-50 outline-none focus:border-emerald-500 uppercase"
                     placeholder={
                       quickPayMode === 'UPI' ? 'UPI Ref / UTR / Txn ID'
                       : quickPayMode === 'CHEQUE' ? 'Cheque No / Bank'
                       : quickPayMode === 'BANK' ? 'UTR / NEFT / IMPS Ref #'
                       : 'Receipt / Ref # (Optional)'
                     }
                     value={quickPayRef}
                     onChange={e => setQuickPayRef(toUpperText(e.target.value))}
                   />
                 </div>
                 <div className={`p-4 rounded-2xl flex justify-between items-center ${(paymentModalInvoice.grandTotal - quickPayAmount) > 0 ? 'bg-rose-50 text-rose-600 border border-rose-100' : 'bg-emerald-50 text-emerald-600 border border-emerald-100'}`}>
                   <span className="text-[10px] font-black uppercase tracking-widest">Remaining Due</span>
                   <span className="font-black text-base tabular-nums">₹{(paymentModalInvoice.grandTotal - quickPayAmount).toLocaleString()}</span>
                 </div>
                 <button onClick={() => handleUpdateInvoicePayment(paymentModalInvoice, quickPayAmount, quickPayMode, quickPayRef)} className="w-full py-5 bg-slate-900 text-white font-black rounded-2xl shadow-xl uppercase tracking-[0.2em] text-[11px] active:scale-95 transition-all">Save Payment Update</button>
              </div>
           </div>
        </div>
      )}

      {/* QUICK PARTY MODAL */}
      {showQuickPartyModal && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-[3.5rem] w-full max-w-lg shadow-2xl overflow-hidden animate-in zoom-in border border-white/20">
             <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className={`p-4 rounded-2xl shadow-xl ${themeClasses.bg} text-white`}><UserRoundPlus size={24}/></div>
                  <h3 className="font-black text-slate-800 uppercase tracking-tighter text-xl">Party Registry</h3>
                </div>
                <button onClick={() => setShowQuickPartyModal(false)} className="p-3 text-slate-400 hover:bg-white rounded-full transition-all"><X size={28}/></button>
             </div>
             <QuickPartyForm
                type={type === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'}
                customers={data.customers}
                suppliers={data.suppliers}
                onSave={(p) => {
                  const res = upsertUnifiedParty({
                    customers: data.customers,
                    suppliers: data.suppliers,
                    targetSide: type === 'SALE' ? 'CUSTOMER' : 'SUPPLIER',
                    party: p
                  });
                  updateData({ customers: res.customers, suppliers: res.suppliers });
                  setSelectedPartyId(res.savedParty.id);
                  setShowQuickPartyModal(false);
                }}
             />
          </div>
        </div>
      )}

      {/* QUICK PRODUCT MODAL */}
      {showQuickProductModal && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-[2.5rem] w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl animate-in zoom-in border border-white/20">
             <div className="px-7 py-5 border-b bg-slate-50/50 flex items-center justify-between sticky top-0 z-10">
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl shadow bg-slate-900 text-white"><PackagePlus size={20}/></div>
                  <h3 className="font-black text-slate-800 uppercase tracking-tight text-lg">Quick SKU Registry</h3>
                </div>
                <button onClick={() => setShowQuickProductModal(false)} className="p-2 text-slate-400 hover:bg-white rounded-full transition-all"><X size={22}/></button>
             </div>
             <div className="p-6 space-y-4">
                <div className="space-y-1.5"><label className="text-[10px] font-black text-slate-400 uppercase ml-1">SKU Name *</label><input id="q-prod-name" className="w-full border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500" placeholder="e.g. Copper Wire" onChange={e => { e.target.value = toTitleCase(e.target.value); }} /></div>
                <div className="grid grid-cols-3 gap-3">
                   <div className="space-y-1.5"><label className="text-[10px] font-black text-slate-400 uppercase ml-1">HSN Code</label><input id="q-prod-hsn" className="w-full border-2 border-slate-100 rounded-xl px-3 py-3 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500 uppercase" placeholder="e.g. 8544" onChange={e => { e.target.value = toUpperText(e.target.value); }} /></div>
                   <div className="space-y-1.5"><label className="text-[10px] font-black text-slate-400 uppercase ml-1">GST %</label><input id="q-prod-gst" type="number" className="w-full border-2 border-slate-100 rounded-xl px-3 py-3 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500" defaultValue={18} /></div>
                   <div className="space-y-1.5"><label className="text-[10px] font-black text-slate-400 uppercase ml-1">{type === 'SALE' ? 'Sale Rate (₹)' : 'Cost Rate (₹)'}</label><input id="q-prod-rate" type="number" className="w-full border-2 border-slate-100 rounded-xl px-3 py-3 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500" placeholder="0" /></div>
                </div>
                <div className="space-y-1.5">
                   <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Category *</label>
                   <input id="q-prod-cat" list="cat-list-quick" className="w-full border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500" placeholder="Select or Type..." onChange={e => { e.target.value = toTitleCase(e.target.value); }} />
                   <datalist id="cat-list-quick">{data.productCategories.map(c => <option key={c} value={toTitleCase(c)} />)}</datalist>
                </div>
                <button onClick={() => {
                  const nameInput = document.getElementById('q-prod-name') as HTMLInputElement;
                  const hsnInput = document.getElementById('q-prod-hsn') as HTMLInputElement;
                  const gstInput = document.getElementById('q-prod-gst') as HTMLInputElement;
                  const rateInput = document.getElementById('q-prod-rate') as HTMLInputElement;
                  const catInput = document.getElementById('q-prod-cat') as HTMLInputElement;
                  if (!nameInput.value.trim() || !catInput.value.trim()) return;
                  
                  const formattedName = toTitleCase(nameInput.value.trim());
                  const formattedCat = toTitleCase(catInput.value.trim());
                  const hsnCode = (hsnInput?.value || '').trim().toUpperCase();
                  const gstRate = Number(gstInput?.value) || 0;
                  const rateVal = Number(rateInput?.value) || 0;
                  const newCats = data.productCategories.some(c => c.toLowerCase() === formattedCat.toLowerCase()) ? data.productCategories : [...data.productCategories, formattedCat];
                  const newP: Product = {
                    id: Math.random().toString(36).substr(2, 9),
                    name: formattedName,
                    salePrice: type === 'SALE' ? rateVal : 0,
                    purchasePrice: type === 'PURCHASE' ? rateVal : 0,
                    category: formattedCat,
                    hsn: hsnCode,
                    gstRate,
                    stock: 0,
                    openingStock: 0,
                    minStockAlert: 5,
                    subCategory: '',
                    lastRestockedDate: new Date().toISOString()
                  };
                  
                  updateData({ products: [...data.products, newP], productCategories: newCats });

                  // Auto-add the newly created SKU directly into the current voucher
                  const effectiveGst = gstEnabled ? gstRate : 0;
                  const gstVal = rateVal * (effectiveGst / 100);
                  setItems(prev => [...prev, {
                    productId: newP.id,
                    productName: newP.name,
                    quantity: 1,
                    rate: rateVal,
                    hsn: hsnCode,
                    gstRate: effectiveGst,
                    igst: isIgst ? gstVal : 0,
                    cgst: isIgst ? 0 : gstVal / 2,
                    sgst: isIgst ? 0 : gstVal / 2,
                    amount: rateVal + gstVal,
                    remarks: ''
                  }]);
                  setShowQuickProductModal(false);
                }} className="w-full py-4 bg-slate-900 text-white font-black rounded-2xl shadow-xl uppercase tracking-widest text-[11px] active:scale-95 transition-all">Save &amp; Add to Voucher</button>
             </div>
          </div>
        </div>
      )}

      <datalist id="plist">{data.products.map(p => <option key={p.id} value={toTitleCase(p.name)}>{toTitleCase(p.name)} (Stock: {p.stock}) — ₹{type === 'SALE' ? p.salePrice : p.purchasePrice}</option>)}</datalist>
    </div>
  );
};

// Internal Quick Party Modal Form Component
const QuickPartyForm: React.FC<{
  type: 'CUSTOMER' | 'SUPPLIER';
  customers: Customer[];
  suppliers: Supplier[];
  onSave: (p: any) => void;
}> = ({ type, customers, suppliers, onSave }) => {
   const [form, setForm] = useState({ name: '', phone: '', area: '', address: '', gstin: '' });
   const gstMatch = useMemo(() => findPartyByGstin(form.gstin, customers, suppliers), [form.gstin, customers, suppliers]);
   return (
      <div className="p-10 space-y-8">
        <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] ml-1">Legal Name *</label><input autoFocus className="w-full border-2 border-slate-100 rounded-[1.5rem] p-5 text-base font-bold bg-slate-50 focus:bg-white outline-none transition-all shadow-inner" placeholder="Company Designation" value={form.name} onChange={e => setForm({...form, name: toTitleCase(e.target.value)})} /></div>
        <div className="grid grid-cols-2 gap-6">
          <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] ml-1">Mobile #</label><input className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none shadow-inner" placeholder="Contact" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} /></div>
          <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] ml-1">Area / Locality</label><input className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none shadow-inner" placeholder="Market" value={form.area} onChange={e => setForm({...form, area: toTitleCase(e.target.value)})} /></div>
        </div>
        <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] ml-1">Address / GSTIN</label>
            <div className="grid grid-cols-1 gap-4">
                <input className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none shadow-inner" placeholder="Full Address" value={form.address} onChange={e => setForm({...form, address: toTitleCase(e.target.value)})} />
                <input className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none uppercase shadow-inner" placeholder="GSTIN (Optional)" value={form.gstin} onChange={e => setForm({...form, gstin: toUpperText(e.target.value)})} />
                {gstMatch.primary && (
                  <p className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-2.5">
                    Matches existing account <span className="uppercase">{gstMatch.primary.name}</span> — saving will link to the same unified ledger &amp; net balance.
                  </p>
                )}
            </div>
        </div>
        <button onClick={() => { if(!form.name.trim()) return; onSave({...form, name: toTitleCase(form.name.trim()), area: toTitleCase(form.area.trim()), address: toTitleCase(form.address.trim()), gstin: normalizeGstin(form.gstin), id: Math.random().toString(36).substr(2, 9), outstandingBalance: 0}); }} className="w-full py-6 bg-slate-900 text-white font-black rounded-3xl shadow-xl uppercase tracking-[0.2em] text-[11px] active:scale-95 transition-all">{gstMatch.primary ? `Link to ${gstMatch.primary.name}` : `Commit ${type === 'CUSTOMER' ? 'Customer' : 'Supplier'} Entry`}</button>
      </div>
   );
};

export default Invoicing;
