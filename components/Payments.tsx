
import React, { useState, useMemo, useEffect } from 'react';
import { AppData, Transaction, Customer, Supplier, OtherParty, AttendanceStatus, AttendanceRecord } from '../types';
import { 
  HandCoins, Save, History, IndianRupee, User, Search, Calendar, Landmark, 
  ArrowRightLeft, UserPlus, X, Briefcase, Users as UsersIcon, Banknote, 
  Clock, AlertCircle, Plus, ChevronRight, ArrowRight, Tag, CreditCard, 
  Smartphone, Wallet as WalletIcon, ShieldCheck, UserCheck, CheckCircle2,
  CalendarCheck, UserCircle2, UserCheck2, UserMinus2, Fingerprint, CalendarDays,
  Activity, FileText, ChevronLeft, Download, Send, Zap, Calculator, Info,
  Edit2, Trash2, RotateCcw, BriefcaseBusiness, MessageCircle
} from 'lucide-react';
import { buildWaMeUrl, formatWhatsAppPhone } from '../services/marketingEngine';
import { applyUnifiedBalanceDelta, isDualGstinParty } from '../services/partyAccounts';

interface PaymentsProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
}

const Payments: React.FC<PaymentsProps> = ({ data, updateData }) => {
  const [activeTab, setActiveTab] = useState<'LEDGER' | 'STAFF_SUMMARY' | 'ATTENDANCE' | 'PAYROLL_GEN'>('LEDGER');
  const [partyCategory, setPartyCategory] = useState<'CUSTOMER' | 'SUPPLIER' | 'OTHER'>('CUSTOMER');
  const [payType, setPayType] = useState<'COLLECT' | 'PAY'>('COLLECT');
  const [payPartyId, setPayPartyId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'BANK' | 'UPI' | 'CHEQUE'>('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [toastMsg, setToastMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [isSalaryDisbursal, setIsSalaryDisbursal] = useState(false);
  const [expenseCategory, setExpenseCategory] = useState('Payment');
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  
  // Staff & Attendance State
  const [attendanceDate, setAttendanceDate] = useState(new Date().toISOString().split('T')[0]);
  const [payrollMonth, setPayrollMonth] = useState(new Date().getMonth());
  const [payrollYear, setPayrollYear] = useState(new Date().getFullYear());
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<OtherParty | null>(null);

  const expenseCategories = ['Payment', 'Rent', 'Salary', 'Electricity', 'Transport', 'Marketing', 'Maintenance', 'Others'];

  const parties = useMemo(() => {
    if (partyCategory === 'CUSTOMER') return data.customers;
    if (partyCategory === 'SUPPLIER') return data.suppliers;
    return data.others;
  }, [partyCategory, data.customers, data.suppliers, data.others]);

  const selectedParty = useMemo(() => parties.find(p => p.id === payPartyId), [parties, payPartyId]);
  const employees = useMemo(() => data.others.filter(o => o.type === 'EMPLOYEE'), [data.others]);

  // Attendance Logic
  const handleMarkAttendance = (empId: string, status: AttendanceStatus) => {
    const existingIdx = data.attendance.findIndex(r => r.employeeId === empId && r.date === attendanceDate);
    let updatedAttendance = [...data.attendance];
    
    if (existingIdx > -1) {
      updatedAttendance[existingIdx] = { ...updatedAttendance[existingIdx], status };
    } else {
      updatedAttendance.push({ id: Math.random().toString(36).substr(2, 9), employeeId: empId, date: attendanceDate, status });
    }
    updateData({ attendance: updatedAttendance });
  };

  const getAttendanceStatus = (empId: string): AttendanceStatus | null => {
    const record = data.attendance.find(r => r.employeeId === empId && r.date === attendanceDate);
    if (record) return record.status;
    
    // Auto-suggest Weekly Off
    const emp = employees.find(e => e.id === empId);
    if (emp && emp.weeklyOffDay) {
      const dayName = new Date(attendanceDate).toLocaleDateString('en-US', { weekday: 'long' });
      if (dayName === emp.weeklyOffDay) return 'WEEKLY_OFF';
    }
    return null;
  };

  const showToast = (text: string, tone: 'success' | 'error' = 'success') => {
    setToastMsg({ text, tone });
    setTimeout(() => setToastMsg(prev => (prev?.text === text ? null : prev)), 3500);
  };

  const resolveTxParty = (tx: Transaction) => {
    if (tx.partyId) {
      const c = data.customers.find(x => x.id === tx.partyId);
      if (c) return { party: c, category: 'CUSTOMER' as const };
      const s = data.suppliers.find(x => x.id === tx.partyId);
      if (s) return { party: s, category: 'SUPPLIER' as const };
      const o = data.others.find(x => x.id === tx.partyId);
      if (o) return { party: o, category: 'OTHER' as const };
    }
    const c = data.customers.find(x => tx.description.includes(x.name));
    if (c) return { party: c, category: 'CUSTOMER' as const };
    const s = data.suppliers.find(x => tx.description.includes(x.name));
    if (s) return { party: s, category: 'SUPPLIER' as const };
    const o = data.others.find(x => tx.description.includes(x.name));
    if (o) return { party: o, category: 'OTHER' as const };
    return null;
  };

  const getTxWhatsAppUrl = (tx: Transaction): string | null => {
    const resolved = resolveTxParty(tx);
    const rawPhone = resolved?.party?.phone || '';
    const formatted = formatWhatsAppPhone(rawPhone);
    if (!formatted) return null;

    const partyName = resolved?.party?.name || tx.partyName || 'Valued Partner';
    const company = data.companyProfile.name || 'USHA Sales Corp';
    const dateStr = new Date(tx.date).toLocaleDateString('en-IN');
    const mode = tx.paymentMode || (tx.description.match(/\[(CASH|UPI|BANK|CHEQUE)\]/)?.[1]) || 'CASH';
    const refVal = tx.paymentRef || (tx.description.match(/Txn(?:\s*Ref)?:\s*([A-Z0-9\-/]+)/i)?.[1]) || '';
    const refLine = refVal ? `\n• Txn ID / Ref #: ${refVal}` : '';
    const bal = resolved?.party ? Math.max(0, Number(resolved.party.outstandingBalance) || 0) : null;
    const balLine = bal !== null ? `\n• Updated Balance: ₹${bal.toLocaleString('en-IN')}` : '';

    const message = tx.type === 'CREDIT'
      ? `Namaste ${partyName},\n\nPayment received with thanks at *${company}*!\n\n*Receipt Summary*\n• Date: ${dateStr}\n• Amount Received: ₹${tx.amount.toLocaleString('en-IN')}\n• Mode: ${mode}${refLine}${balLine}\n\nThank you for your business!`
      : `Namaste ${partyName},\n\nPayment has been processed from *${company}*.\n\n*Payment Confirmation*\n• Date: ${dateStr}\n• Amount Paid: ₹${tx.amount.toLocaleString('en-IN')}\n• Mode: ${mode}${refLine}${balLine}\n\nRegards, ${company}`;

    return buildWaMeUrl(formatted, message);
  };

  // Ledger Logic
  const handlePostPayment = () => {
    if (!payPartyId || !payAmount || Number(payAmount) <= 0) {
      showToast('Choose an account and enter a valid positive amount.', 'error');
      return;
    }

    const amountNum = Number(payAmount);
    const party = selectedParty;
    if (!party) return;

    const normalizedRef = paymentRef.trim().toUpperCase();
    const cleanRemarks = payRemarks.trim();

    let updatedCustomers = [...data.customers];
    let updatedSuppliers = [...data.suppliers];
    let updatedOthers = [...data.others];
    let updatedTransactions = [...data.transactions];

    // Revert old transaction impact if editing
    if (editingTxId) {
      const oldTx = data.transactions.find(t => t.id === editingTxId);
      if (oldTx) {
        const resolved = resolveTxParty(oldTx);
        if (resolved) {
          if (resolved.category === 'CUSTOMER' || resolved.category === 'SUPPLIER') {
            const reverted = applyUnifiedBalanceDelta({
              customers: updatedCustomers,
              suppliers: updatedSuppliers,
              partyId: resolved.party.id,
              partyGstin: (resolved.party as Customer | Supplier).gstin,
              // CREDIT reduced net receivable -> revert by adding; DEBIT increased net receivable -> revert by subtracting
              deltaReceivable: oldTx.type === 'CREDIT' ? oldTx.amount : -oldTx.amount
            });
            updatedCustomers = reverted.customers;
            updatedSuppliers = reverted.suppliers;
          } else {
            const idx = updatedOthers.findIndex(o => o.id === resolved.party.id);
            if (idx > -1) updatedOthers[idx] = { ...updatedOthers[idx], outstandingBalance: updatedOthers[idx].outstandingBalance + (oldTx.type === 'DEBIT' ? oldTx.amount : -oldTx.amount) };
          }
        }
      }
    }

    // Apply new transaction impact
    if (partyCategory === 'CUSTOMER' || partyCategory === 'SUPPLIER') {
      const applied = applyUnifiedBalanceDelta({
        customers: updatedCustomers,
        suppliers: updatedSuppliers,
        partyId: payPartyId,
        partyGstin: (party as Customer | Supplier).gstin,
        // COLLECT (CREDIT) reduces net receivable; PAY (DEBIT) increases net receivable (reduces payable)
        deltaReceivable: payType === 'COLLECT' ? -amountNum : amountNum
      });
      updatedCustomers = applied.customers;
      updatedSuppliers = applied.suppliers;
    } else {
      const idx = updatedOthers.findIndex(o => o.id === payPartyId);
      if (idx > -1) updatedOthers[idx] = { ...updatedOthers[idx], outstandingBalance: updatedOthers[idx].outstandingBalance - (payType === 'PAY' ? amountNum : -amountNum) };
    }

    let finalCategory = 'Payment';
    if (payType === 'PAY') finalCategory = isSalaryDisbursal ? 'Salary' : expenseCategory;
    else finalCategory = 'Sale';

    const refSegment = normalizedRef ? ` Txn Ref: ${normalizedRef}.` : '';
    const noteSegment = cleanRemarks ? ` Note: ${cleanRemarks}` : '';
    const txDescription = isSalaryDisbursal
      ? `Payroll Settlement: ${party.name} [${paymentMode}].${refSegment}${noteSegment || ' Monthly Cycle'}`
      : `Ledger ${payType === 'COLLECT' ? 'Recovery' : 'Remittance'} [${paymentMode}] — ${party.name}.${refSegment}${noteSegment}`;

    const newTx: Transaction = {
      id: editingTxId || Math.random().toString(36).substr(2, 9),
      date: new Date(paymentDate).toISOString(),
      description: txDescription,
      amount: amountNum,
      type: payType === 'COLLECT' ? 'CREDIT' : 'DEBIT',
      category: finalCategory,
      paymentMode,
      paymentRef: normalizedRef || undefined,
      partyId: party.id,
      partyName: party.name
    };

    if (editingTxId) {
      const tIdx = updatedTransactions.findIndex(t => t.id === editingTxId);
      if (tIdx > -1) updatedTransactions[tIdx] = newTx;
    } else updatedTransactions.push(newTx);

    updateData({ transactions: updatedTransactions, customers: updatedCustomers, suppliers: updatedSuppliers, others: updatedOthers });
    resetForm();
    showToast(editingTxId ? 'Ledger entry updated.' : 'Payment posted & balance synced.');
  };

  const handleEditTransaction = (tx: Transaction) => {
    const resolved = resolveTxParty(tx);
    if (resolved) {
      setPartyCategory(resolved.category);
      setPayPartyId(resolved.party.id);
    }

    const modeMatch = tx.paymentMode || (tx.description.match(/\[(CASH|UPI|BANK|CHEQUE)\]/)?.[1] as 'CASH' | 'BANK' | 'UPI' | 'CHEQUE' | undefined);
    if (modeMatch) setPaymentMode(modeMatch);
    setPaymentRef(tx.paymentRef || tx.description.match(/Txn(?:\s*Ref)?:\s*([A-Z0-9\-/]+)/i)?.[1] || '');
    setPayAmount(tx.amount.toString());
    setPayType(tx.type === 'CREDIT' ? 'COLLECT' : 'PAY');
    const noteMatch = tx.description.match(/Note:\s*(.+)$/);
    setPayRemarks(noteMatch ? noteMatch[1].trim() : '');
    setPaymentDate(tx.date.split('T')[0]);
    setIsSalaryDisbursal(tx.category === 'Salary');
    setEditingTxId(tx.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteTransaction = (id: string) => {
    if (!confirm("Permanently delete this ledger entry? Linked balances will be automatically reconciled.")) return;
    const tx = data.transactions.find(t => t.id === id);
    if (!tx) return;

    let updatedCustomers = [...data.customers];
    let updatedSuppliers = [...data.suppliers];
    let updatedOthers = [...data.others];
    
    const resolved = resolveTxParty(tx);
    if (resolved) {
      if (resolved.category === 'CUSTOMER' || resolved.category === 'SUPPLIER') {
        const reverted = applyUnifiedBalanceDelta({
          customers: updatedCustomers,
          suppliers: updatedSuppliers,
          partyId: resolved.party.id,
          partyGstin: (resolved.party as Customer | Supplier).gstin,
          deltaReceivable: tx.type === 'CREDIT' ? tx.amount : -tx.amount
        });
        updatedCustomers = reverted.customers;
        updatedSuppliers = reverted.suppliers;
      } else {
        const idx = updatedOthers.findIndex(o => o.id === resolved.party.id);
        if (idx > -1) {
          const wasPay = tx.type === 'DEBIT';
          updatedOthers[idx] = { ...updatedOthers[idx], outstandingBalance: updatedOthers[idx].outstandingBalance + (wasPay ? tx.amount : -tx.amount) };
        }
      }
    }

    updateData({
      transactions: data.transactions.filter(t => t.id !== id),
      customers: updatedCustomers,
      suppliers: updatedSuppliers,
      others: updatedOthers
    });
  };

  const handleSaveStaff = (staff: OtherParty) => {
    let updatedOthers = [...data.others];
    if (editingStaff) {
      const idx = updatedOthers.findIndex(o => o.id === editingStaff.id);
      updatedOthers[idx] = { ...staff, id: editingStaff.id, outstandingBalance: editingStaff.outstandingBalance };
    } else {
      updatedOthers.push({ ...staff, id: Math.random().toString(36).substr(2, 9), outstandingBalance: 0, type: 'EMPLOYEE' });
    }
    updateData({ others: updatedOthers });
    setEditingStaff(null);
    setShowStaffModal(false);
  };

  const handleDeleteStaff = (id: string) => {
    if (confirm("Remove this staff member? This does not delete their transaction history.")) {
      updateData({ others: data.others.filter(o => o.id !== id) });
    }
  };

  const resetForm = () => {
    setPayAmount('');
    setPayRemarks('');
    setPayPartyId('');
    setIsSalaryDisbursal(false);
    setExpenseCategory('Payment');
    setPaymentMode('CASH');
    setPaymentRef('');
    setEditingTxId(null);
    setPaymentDate(new Date().toISOString().split('T')[0]);
  };

  const calculateMonthlyPayable = (employee: OtherParty, year: number, month: number) => {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthStart = new Date(year, month, 1).toISOString().split('T')[0];
    const monthEnd = new Date(year, month + 1, 0).toISOString().split('T')[0];
    const records = data.attendance.filter(r => r.employeeId === employee.id && r.date >= monthStart && r.date <= monthEnd);
    
    let presentDays = 0;
    let halfDays = 0;
    let holidays = 0;
    let weeklyOffs = 0;

    records.forEach(r => {
      if (r.status === 'PRESENT') presentDays++;
      if (r.status === 'HALF_DAY') halfDays++;
      if (r.status === 'HOLIDAY') holidays++;
      if (r.status === 'WEEKLY_OFF') weeklyOffs++;
    });

    // If explicit weekly off records are missing, we should theoretically add them, 
    // but for simplicity, we rely on the user to mark 'WO' or we assume 'Present' days include weekends if not marked otherwise.
    // However, the standard payroll formula is: (Basic / DaysInMonth) * PayDays
    // PayDays = Present + WO + Holidays + (HalfDays * 0.5)
    
    const payDays = presentDays + weeklyOffs + holidays + (halfDays * 0.5);
    const perDaySalary = (employee.monthlySalary || 0) / daysInMonth;
    const calculatedSalary = Math.round(perDaySalary * payDays);

    return { payDays, presentDays, weeklyOffs, halfDays, holidays, daysInMonth, calculatedSalary };
  };

  const handleBatchPayroll = () => {
    const monthName = new Date(payrollYear, payrollMonth).toLocaleString('default', { month: 'long' });
    if (!confirm(`Authorize Batch: Generate salary dues for ALL employees for ${monthName} ${payrollYear}? This adds to their 'Payable' balance.`)) return;
    
    let updatedOthers = [...data.others];
    
    employees.forEach(emp => {
      const { calculatedSalary } = calculateMonthlyPayable(emp, payrollYear, payrollMonth);
      if (calculatedSalary > 0) {
        const idx = updatedOthers.findIndex(o => o.id === emp.id);
        updatedOthers[idx] = { ...updatedOthers[idx], outstandingBalance: (updatedOthers[idx].outstandingBalance || 0) + calculatedSalary };
        // Optional: Add a ledger note?
      }
    });
    
    updateData({ others: updatedOthers });
    alert(`Payroll Accrued. Staff balances updated. Go to 'Ledger' to disperse cash payments.`);
    setActiveTab('STAFF_SUMMARY');
  };

  const paymentTransactions = useMemo(() => {
    const base = data.transactions
      .filter(t => t.category === 'Payment' || t.category === 'Salary' || t.category === 'Sale' || expenseCategories.includes(t.category))
      .slice()
      .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0));

    const q = txSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(tx => {
      const partyName = resolveTxParty(tx)?.party?.name || tx.partyName || '';
      const mode = tx.paymentMode || '';
      const ref = tx.paymentRef || '';
      return `${partyName} ${tx.description} ${mode} ${ref} ${tx.category}`.toLowerCase().includes(q);
    });
  }, [data.transactions, data.customers, data.suppliers, data.others, txSearch]);

  const payrollYearOptions = useMemo(() => {
    const maxYear = Math.max(2027, new Date().getFullYear() + 1);
    return Array.from({ length: maxYear - 2023 + 1 }, (_, i) => 2023 + i);
  }, []);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 animate-in fade-in duration-500 pb-20 no-print">
      <div className="xl:col-span-1">
        <div className={`bg-white rounded-[2rem] border shadow-sm overflow-hidden sticky top-5 transition-all ${editingTxId ? 'border-amber-400 ring-4 ring-amber-50' : 'border-slate-200'}`}>
          <div className={`px-6 py-4 border-b transition-colors ${editingTxId ? 'bg-amber-600' : 'bg-slate-900'} text-white`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-xl shadow-lg ${editingTxId ? 'bg-white text-amber-600' : 'bg-blue-600 text-white'}`}>{editingTxId ? <Edit2 size={18} /> : <HandCoins size={18} />}</div>
                <div><h3 className="font-black text-xs uppercase tracking-widest">{editingTxId ? 'Modify Entry' : 'Vault Posting'}</h3><p className="text-[9px] text-white/60 font-black uppercase mt-0.5 tracking-widest">Master Payment Console</p></div>
              </div>
              {editingTxId && <button onClick={resetForm} className="p-1.5 bg-white/20 hover:bg-white/30 rounded-lg transition-all"><X size={16} /></button>}
            </div>
          </div>
          <div className="p-5 space-y-4">
            {toastMsg && (
              <div className={`px-3.5 py-2.5 rounded-xl text-[11px] font-bold flex items-center justify-between border ${toastMsg.tone === 'error' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                <span>{toastMsg.text}</span>
                <button onClick={() => setToastMsg(null)} className="opacity-60 hover:opacity-100"><X size={14} /></button>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Account Cluster</label>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(['CUSTOMER', 'SUPPLIER', 'OTHER'] as const).map(cat => (
                  <button key={cat} disabled={!!editingTxId} onClick={() => {setPartyCategory(cat); setPayPartyId(''); setIsSalaryDisbursal(false);}} className={`py-2 text-[9px] font-black rounded-lg transition-all uppercase tracking-widest ${partyCategory === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'} disabled:opacity-50`}>{cat === 'OTHER' ? 'STAFF' : cat}</button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Vector Type</label>
              <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button onClick={() => {setPayType('COLLECT'); setIsSalaryDisbursal(false);}} className={`flex-1 py-2.5 text-[10px] font-black rounded-lg transition-all uppercase tracking-widest ${payType === 'COLLECT' ? 'bg-blue-600 text-white shadow' : 'text-slate-500 hover:bg-slate-200'}`}>Recovery</button>
                <button onClick={() => setPayType('PAY')} className={`flex-1 py-2.5 text-[10px] font-black rounded-lg transition-all uppercase tracking-widest ${payType === 'PAY' ? 'bg-rose-600 text-white shadow' : 'text-slate-500 hover:bg-slate-200'}`}>Settlement</button>
              </div>
            </div>

            <div className="space-y-3.5 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Date</label>
                  <input type="date" className="w-full border-2 border-slate-100 rounded-xl px-3 py-2.5 text-xs font-bold outline-none focus:border-blue-500 bg-slate-50" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Mode</label>
                  <div className="grid grid-cols-2 gap-1">
                    {(['CASH', 'UPI', 'BANK', 'CHEQUE'] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setPaymentMode(mode)}
                        className={`py-1 rounded-lg text-[9px] font-black uppercase tracking-wider border transition-all ${paymentMode === mode ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300'}`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Target Account</label>
                <select disabled={!!editingTxId} className="w-full border-2 border-slate-100 rounded-xl px-3 py-2.5 text-xs font-bold outline-none focus:border-blue-500 bg-slate-50 disabled:opacity-50" value={payPartyId} onChange={e => setPayPartyId(e.target.value)}>
                  <option value="">Choose Identity...</option>
                  {parties.map(p => {
                    const isDual = partyCategory !== 'OTHER' && isDualGstinParty(p as Customer | Supplier, data.customers, data.suppliers);
                    const bal = Number(p.outstandingBalance) || 0;
                    const balText = bal === 0
                      ? 'Settled'
                      : partyCategory === 'CUSTOMER'
                        ? `₹${Math.abs(bal).toLocaleString('en-IN')} ${bal > 0 ? 'Dr' : 'Cr'}`
                        : `₹${Math.abs(bal).toLocaleString('en-IN')} ${bal > 0 ? 'Cr' : 'Dr'}`;
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name}{isDual ? ' • Dual A/C' : ''} [{balText}]
                      </option>
                    );
                  })}
                </select>
              </div>

              {partyCategory === 'OTHER' && payType === 'PAY' && (
                 <div onClick={() => setIsSalaryDisbursal(!isSalaryDisbursal)} className={`px-3 py-2 rounded-xl border-2 cursor-pointer flex items-center gap-2.5 transition-all ${isSalaryDisbursal ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-100'}`}>
                    <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${isSalaryDisbursal ? 'border-blue-600 bg-blue-600' : 'border-slate-300'}`}>
                       {isSalaryDisbursal && <CheckCircle2 size={10} className="text-white"/>}
                    </div>
                    <span className="text-[10px] font-black uppercase tracking-widest">Mark as Salary Disbursal</span>
                 </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between items-center px-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Amount (INR)</label>
                  {selectedParty && selectedParty.outstandingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(selectedParty.outstandingBalance))}
                      className="text-[9px] font-black uppercase tracking-wider text-blue-600 hover:underline"
                    >
                      Fill Due: ₹{selectedParty.outstandingBalance.toLocaleString('en-IN')}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input type="number" className="w-full border-2 border-slate-100 rounded-xl py-3 pr-4 pl-10 text-2xl font-black outline-none focus:border-blue-500 bg-slate-50 tabular-nums" placeholder="0.00" value={payAmount} onChange={e => setPayAmount(e.target.value)} />
                  <IndianRupee className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-300" size={20} />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Txn ID / Ref # <span className="text-slate-300 normal-case font-semibold">(Optional)</span></label>
                <input
                  type="text"
                  className="w-full border-2 border-slate-100 rounded-xl px-3 py-2.5 text-xs font-bold uppercase outline-none focus:border-blue-500 bg-slate-50"
                  placeholder={paymentMode === 'UPI' ? 'UPI UTR / Ref No.' : paymentMode === 'BANK' ? 'NEFT / RTGS / IMPS UTR' : paymentMode === 'CHEQUE' ? 'Cheque Number' : 'Receipt / Slip Ref #'}
                  value={paymentRef}
                  onChange={e => setPaymentRef(e.target.value.toUpperCase())}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Remarks <span className="text-slate-300 normal-case font-semibold">(Optional)</span></label>
                <input
                  type="text"
                  className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-blue-500 bg-slate-50"
                  placeholder="Invoice #, settlement note..."
                  value={payRemarks}
                  onChange={e => setPayRemarks(e.target.value)}
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                {editingTxId && <button onClick={resetForm} className="flex-1 py-3.5 rounded-xl font-black text-[10px] bg-slate-100 text-slate-500 uppercase tracking-widest transition-all">Discard</button>}
                <button onClick={handlePostPayment} className={`flex-[2] py-3.5 rounded-xl font-black text-[10px] transition-all active:scale-95 shadow-lg uppercase tracking-widest text-white ${editingTxId ? 'bg-amber-600' : payType === 'COLLECT' ? 'bg-slate-900 hover:bg-slate-800' : 'bg-rose-600 hover:bg-rose-700'}`}>{editingTxId ? 'Update Posting' : 'Confirm Entry'}</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="xl:col-span-2 space-y-6">
        <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-[680px]">
          <div className="p-1 border-b border-slate-100 bg-slate-50/50 flex items-center justify-start overflow-x-auto custom-scrollbar">
            <button onClick={() => setActiveTab('LEDGER')} className={`px-6 py-4 text-[10px] font-black uppercase tracking-[0.15em] flex items-center gap-2 transition-all shrink-0 ${activeTab === 'LEDGER' ? 'bg-white text-slate-900 border-r border-slate-200 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}><History size={15} /> Transaction Audit</button>
            <button onClick={() => setActiveTab('STAFF_SUMMARY')} className={`px-6 py-4 text-[10px] font-black uppercase tracking-[0.15em] flex items-center gap-2 transition-all shrink-0 ${activeTab === 'STAFF_SUMMARY' ? 'bg-white text-slate-600 border-l border-slate-200 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}><UsersIcon size={15} /> Staff Directory</button>
            <button onClick={() => setActiveTab('ATTENDANCE')} className={`px-6 py-4 text-[10px] font-black uppercase tracking-[0.15em] flex items-center gap-2 transition-all shrink-0 ${activeTab === 'ATTENDANCE' ? 'bg-white text-indigo-600 border-x border-slate-200 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}><CalendarCheck size={15} /> Attendance</button>
            <button onClick={() => setActiveTab('PAYROLL_GEN')} className={`px-6 py-4 text-[10px] font-black uppercase tracking-[0.15em] flex items-center gap-2 transition-all shrink-0 ${activeTab === 'PAYROLL_GEN' ? 'bg-white text-blue-600 border-x border-slate-200 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}><Calculator size={15} /> Process Payroll</button>
          </div>

          <div className="overflow-x-auto flex-1">
            {activeTab === 'LEDGER' && (
              <div>
                <div className="px-6 py-3.5 border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={txSearch}
                      onChange={e => setTxSearch(e.target.value)}
                      placeholder="Search party, Txn ID, mode, remarks..."
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                    />
                  </div>
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    {paymentTransactions.length} {paymentTransactions.length === 1 ? 'Entry' : 'Entries'}
                  </span>
                </div>
                <table className="w-full text-left">
                  <thead className="bg-slate-50/50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b border-slate-100">
                    <tr><th className="px-5 py-4">Date</th><th className="px-4 py-4">Entity &amp; Mode</th><th className="px-4 py-4">Narration / Txn ID</th><th className="px-4 py-4 text-right">Inflow (+)</th><th className="px-4 py-4 text-right">Outflow (-)</th><th className="px-5 py-4 text-center">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {paymentTransactions.map(tx => {
                      const resolved = resolveTxParty(tx);
                      const mode = tx.paymentMode || tx.description.match(/\[(CASH|UPI|BANK|CHEQUE)\]/)?.[1];
                      const refVal = tx.paymentRef || tx.description.match(/Txn(?:\s*Ref)?:\s*([A-Z0-9\-/]+)/i)?.[1];
                      const waUrl = getTxWhatsAppUrl(tx);
                      return (
                        <tr key={tx.id} className={`hover:bg-slate-50/50 transition-all group ${editingTxId === tx.id ? 'bg-amber-50/50' : ''}`}>
                          <td className="px-5 py-4 whitespace-nowrap"><span className="font-black text-slate-700 text-xs tabular-nums">{new Date(tx.date).toLocaleDateString('en-IN')}</span></td>
                          <td className="px-4 py-4">
                            <span className="font-black text-slate-800 text-[11px] uppercase tracking-tight block truncate max-w-[160px]">{resolved?.party?.name || tx.partyName || 'Direct Entry'}</span>
                            {mode && <span className="inline-block mt-1 px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[9px] font-black uppercase tracking-wider">{mode}</span>}
                          </td>
                          <td className="px-4 py-4">
                            {refVal && <span className="inline-block mb-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[9px] font-black uppercase tracking-wider">Txn: {refVal}</span>}
                            <p className="font-semibold text-slate-500 text-[11px] leading-snug line-clamp-2 max-w-[260px]">{tx.description}</p>
                          </td>
                          <td className="px-4 py-4 text-right whitespace-nowrap">{tx.type === 'CREDIT' ? <span className="font-black text-emerald-600 text-sm tabular-nums">₹{tx.amount.toLocaleString('en-IN')}</span> : '—'}</td>
                          <td className="px-4 py-4 text-right whitespace-nowrap">{tx.type === 'DEBIT' ? <span className="font-black text-rose-600 text-sm tabular-nums">₹{tx.amount.toLocaleString('en-IN')}</span> : '—'}</td>
                          <td className="px-5 py-4">
                            <div className="flex justify-center gap-1.5">
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Send WhatsApp Payment Receipt"
                                  className="p-2 bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white rounded-lg transition-all border border-emerald-100"
                                >
                                  <MessageCircle size={13} />
                                </a>
                              )}
                              <button onClick={() => handleEditTransaction(tx)} title="Edit Entry" className="p-2 bg-white text-slate-400 hover:text-blue-600 rounded-lg transition-all border border-slate-100 shadow-sm"><Edit2 size={13}/></button>
                              <button onClick={() => handleDeleteTransaction(tx.id)} title="Delete Entry" className="p-2 bg-white text-slate-400 hover:text-rose-600 rounded-lg transition-all border border-slate-100 shadow-sm"><Trash2 size={13}/></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {paymentTransactions.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-16 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">No matching payment entries found</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'STAFF_SUMMARY' && (
              <div className="p-8 space-y-6">
                 <div className="flex justify-between items-center mb-6">
                    <h3 className="font-black text-slate-800 uppercase tracking-widest text-sm">Active Personnel</h3>
                    <button onClick={() => {setEditingStaff(null); setShowStaffModal(true);}} className="px-6 py-3 bg-slate-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow-lg hover:bg-slate-800 transition-all"><UserPlus size={16}/> Add Staff</button>
                 </div>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {employees.map(emp => (
                       <div key={emp.id} className="p-6 rounded-[2rem] border border-slate-200 bg-white shadow-sm flex flex-col gap-4 group hover:border-blue-200 transition-all">
                          <div className="flex justify-between items-start">
                             <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-black">{emp.name.charAt(0)}</div>
                                <div>
                                   <h4 className="font-black text-slate-900 uppercase text-sm">{emp.name}</h4>
                                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{emp.designation || 'Staff Member'}</p>
                                </div>
                             </div>
                             <div className="flex gap-1">
                                <button onClick={() => {setEditingStaff(emp); setShowStaffModal(true);}} className="p-2 text-slate-300 hover:text-blue-600 hover:bg-slate-50 rounded-lg transition-all"><Edit2 size={16}/></button>
                                <button onClick={() => handleDeleteStaff(emp.id)} className="p-2 text-slate-300 hover:text-rose-600 hover:bg-slate-50 rounded-lg transition-all"><Trash2 size={16}/></button>
                             </div>
                          </div>
                          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-50">
                             <div><p className="text-[9px] font-black text-slate-400 uppercase">Monthly Pay</p><p className="text-sm font-black text-slate-800 tabular-nums">₹{(emp.monthlySalary || 0).toLocaleString()}</p></div>
                             <div className="text-right"><p className="text-[9px] font-black text-slate-400 uppercase">Balance Payable</p><p className="text-sm font-black text-rose-600 tabular-nums">₹{emp.outstandingBalance.toLocaleString()}</p></div>
                          </div>
                          <div className="flex items-center gap-2 pt-2 flex-wrap">
                             <span className="px-3 py-1 bg-slate-100 rounded-lg text-[9px] font-black text-slate-500 uppercase tracking-widest">Off: {emp.weeklyOffDay || 'None'}</span>
                             {emp.salaryCycleDate && (
                                <span className="px-3 py-1 bg-blue-50 text-blue-600 rounded-lg text-[9px] font-black uppercase tracking-widest">Cycle: {emp.salaryCycleDate}th</span>
                             )}
                             <span className="px-3 py-1 bg-slate-100 rounded-lg text-[9px] font-black text-slate-500 uppercase tracking-widest">{emp.phone}</span>
                          </div>
                       </div>
                    ))}
                    {employees.length === 0 && <div className="col-span-2 py-10 text-center text-slate-400 text-xs font-black uppercase tracking-widest opacity-50">No staff registered in vault</div>}
                 </div>
              </div>
            )}

            {activeTab === 'ATTENDANCE' && (
               <div className="p-8 space-y-8">
                  <div className="flex items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-100">
                     <div className="flex items-center gap-4">
                        <CalendarDays className="text-indigo-600" />
                        <div><p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Attendance Registry</p><p className="text-lg font-black text-slate-900">{new Date(attendanceDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
                     </div>
                     <input type="date" className="bg-white border-2 border-slate-200 rounded-xl p-3 font-bold text-slate-700 outline-none focus:border-indigo-500" value={attendanceDate} onChange={e => setAttendanceDate(e.target.value)} />
                  </div>
                  
                  <div className="overflow-hidden rounded-[2rem] border border-slate-200">
                     <table className="w-full text-left">
                        <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                           <tr><th className="px-8 py-5">Employee</th><th className="px-8 py-5">Role</th><th className="px-8 py-5 text-center">Status</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                           {employees.map(emp => {
                              const status = getAttendanceStatus(emp.id);
                              return (
                                 <tr key={emp.id} className="hover:bg-slate-50/50 transition-colors">
                                    <td className="px-8 py-5"><span className="font-black text-slate-800 text-xs uppercase">{emp.name}</span></td>
                                    <td className="px-8 py-5"><span className="font-bold text-slate-400 text-[10px] uppercase tracking-widest">{emp.designation}</span></td>
                                    <td className="px-8 py-5">
                                       <div className="flex justify-center gap-2">
                                          {(['PRESENT', 'ABSENT', 'HALF_DAY', 'WEEKLY_OFF', 'HOLIDAY'] as AttendanceStatus[]).map(s => (
                                             <button 
                                                key={s}
                                                onClick={() => handleMarkAttendance(emp.id, s)}
                                                className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all border ${
                                                   status === s 
                                                   ? s === 'PRESENT' ? 'bg-emerald-600 text-white border-emerald-600' 
                                                   : s === 'ABSENT' ? 'bg-rose-600 text-white border-rose-600'
                                                   : s === 'HALF_DAY' ? 'bg-amber-500 text-white border-amber-500'
                                                   : 'bg-slate-600 text-white border-slate-600'
                                                   : 'bg-white text-slate-400 border-slate-200 hover:border-slate-400'
                                                }`}
                                             >
                                                {s === 'PRESENT' ? 'P' : s === 'ABSENT' ? 'A' : s === 'HALF_DAY' ? 'HD' : s === 'WEEKLY_OFF' ? 'WO' : 'H'}
                                             </button>
                                          ))}
                                       </div>
                                    </td>
                                 </tr>
                              );
                           })}
                        </tbody>
                     </table>
                  </div>
               </div>
            )}

            {activeTab === 'PAYROLL_GEN' && (
               <div className="p-8 space-y-8">
                  <div className="flex items-center gap-4 mb-6">
                     <select className="bg-slate-50 border-2 border-slate-200 rounded-xl p-3 font-bold text-slate-700 outline-none" value={payrollMonth} onChange={e => setPayrollMonth(Number(e.target.value))}>
                        {Array.from({length: 12}, (_, i) => <option key={i} value={i}>{new Date(2000, i).toLocaleString('default', {month: 'long'})}</option>)}
                     </select>
                     <select className="bg-slate-50 border-2 border-slate-200 rounded-xl p-3 font-bold text-slate-700 outline-none" value={payrollYear} onChange={e => setPayrollYear(Number(e.target.value))}>
                        {payrollYearOptions.map(y => <option key={y} value={y}>{y}</option>)}
                     </select>
                     <button onClick={handleBatchPayroll} className="ml-auto px-6 py-3 bg-blue-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-xl hover:bg-blue-700 transition-all flex items-center gap-2"><Calculator size={16}/> Calculate & Accrue</button>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                     {employees.map(emp => {
                        const stats = calculateMonthlyPayable(emp, payrollYear, payrollMonth);
                        return (
                           <div key={emp.id} className="p-6 bg-white border border-slate-200 rounded-[2rem] flex justify-between items-center shadow-sm">
                              <div>
                                 <h4 className="font-black text-slate-900 uppercase text-sm">{emp.name}</h4>
                                 <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Base: ₹{emp.monthlySalary?.toLocaleString()}</p>
                              </div>
                              <div className="flex gap-8 text-center">
                                 <div><p className="text-xl font-black text-emerald-600">{stats.presentDays}</p><p className="text-[8px] font-bold text-slate-400 uppercase">Present</p></div>
                                 <div><p className="text-xl font-black text-slate-600">{stats.weeklyOffs}</p><p className="text-[8px] font-bold text-slate-400 uppercase">W-Off</p></div>
                                 <div><p className="text-xl font-black text-amber-500">{stats.halfDays}</p><p className="text-[8px] font-bold text-slate-400 uppercase">Half Day</p></div>
                                 <div><p className="text-xl font-black text-blue-600 tabular-nums">{stats.payDays}</p><p className="text-[8px] font-bold text-slate-400 uppercase">Payable Days</p></div>
                              </div>
                              <div className="text-right">
                                 <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Net Salary</p>
                                 <p className="text-2xl font-black text-slate-900 tabular-nums">₹{stats.calculatedSalary.toLocaleString()}</p>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               </div>
            )}
          </div>
        </div>
      </div>

      {/* STAFF MODAL */}
      {showStaffModal && (
         <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[300] flex items-center justify-center p-4 no-print">
            <div className="bg-white rounded-[3.5rem] w-full max-w-lg shadow-2xl overflow-hidden animate-in zoom-in border border-white/20">
               <StaffForm staff={editingStaff} onSave={handleSaveStaff} onClose={() => setShowStaffModal(false)} />
            </div>
         </div>
      )}
    </div>
  );
};

const StaffForm: React.FC<{staff: OtherParty | null, onSave: (s: OtherParty) => void, onClose: () => void}> = ({ staff, onSave, onClose }) => {
   const [form, setForm] = useState<any>(staff || { name: '', phone: '', designation: '', monthlySalary: '', salaryCycleDate: 1, weeklyOffDay: 'Sunday', joiningDate: '' });
   
   return (
      <div className="flex flex-col h-full">
         <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between">
            <div className="flex items-center gap-4">
               <div className="p-3 bg-slate-900 text-white rounded-2xl shadow-xl"><BriefcaseBusiness size={24}/></div>
               <h3 className="font-black text-slate-800 uppercase tracking-tighter text-xl">{staff ? 'Edit Profile' : 'New Staff'}</h3>
            </div>
            <button onClick={onClose} className="p-3 text-slate-400 hover:bg-white rounded-full transition-all"><X size={24}/></button>
         </div>
         <div className="p-10 space-y-6">
            <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Full Name</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-white outline-none focus:border-slate-900" value={form.name} onChange={e => setForm({...form, name: e.target.value})} /></div>
            <div className="grid grid-cols-2 gap-6">
               <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Role / Title</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-white outline-none focus:border-slate-900" value={form.designation} onChange={e => setForm({...form, designation: e.target.value})} placeholder="e.g. Manager" /></div>
               <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Phone</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-white outline-none focus:border-slate-900" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} /></div>
            </div>
            <div className="grid grid-cols-2 gap-6">
               <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Monthly Salary (₹)</label><input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-4 font-black bg-white outline-none focus:border-slate-900" value={form.monthlySalary} onChange={e => setForm({...form, monthlySalary: Number(e.target.value)})} /></div>
               <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Cycle Start (Day)</label>
                  <input type="number" min="1" max="31" className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-white outline-none focus:border-slate-900" placeholder="1" value={form.salaryCycleDate || ''} onChange={e => setForm({...form, salaryCycleDate: Number(e.target.value)})} />
               </div>
            </div>
            <div className="space-y-2">
               <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Weekly Off</label>
               <select className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-white outline-none" value={form.weeklyOffDay} onChange={e => setForm({...form, weeklyOffDay: e.target.value})}>
                  {['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(d => <option key={d} value={d}>{d}</option>)}
               </select>
            </div>
            <button onClick={() => { if(!form.name) return; onSave(form); }} className="w-full py-5 bg-slate-900 text-white font-black rounded-3xl shadow-xl uppercase tracking-[0.2em] text-xs active:scale-95 transition-all">Save Personnel Record</button>
         </div>
      </div>
   );
};

export default Payments;
