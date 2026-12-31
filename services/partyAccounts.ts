import { Customer, Invoice, Supplier, Transaction } from '../types';

export type UnifiedParty = Customer | Supplier;

export function normalizeGstin(gstin?: string | null): string {
  if (!gstin) return '';
  return gstin.replace(/\s+/g, '').trim().toUpperCase();
}

export function isValidMatchingGstin(gstin?: string | null): boolean {
  const norm = normalizeGstin(gstin);
  return norm.length >= 10;
}

export function sameGstin(a?: string | null, b?: string | null): boolean {
  const na = normalizeGstin(a);
  const nb = normalizeGstin(b);
  return na.length >= 10 && na === nb;
}

/**
 * Find any existing Customer or Supplier sharing the exact same normalized GSTIN.
 */
export function findPartyByGstin(
  gstin: string | undefined | null,
  customers: Customer[],
  suppliers: Supplier[]
): { customer?: Customer; supplier?: Supplier; primary?: UnifiedParty } {
  const norm = normalizeGstin(gstin);
  if (norm.length < 10) return {};
  const customer = customers.find(c => normalizeGstin(c.gstin) === norm);
  const supplier = suppliers.find(s => normalizeGstin(s.gstin) === norm);
  return { customer, supplier, primary: customer || supplier };
}

/**
 * Returns true if the given party is linked across BOTH Sales (customers) and Purchases (suppliers)
 * either by shared ID or matching GSTIN.
 */
export function isDualGstinParty(
  party: UnifiedParty,
  customers: Customer[],
  suppliers: Supplier[]
): boolean {
  const norm = normalizeGstin(party.gstin);
  const inCustomers = customers.some(c => c.id === party.id || (norm.length >= 10 && normalizeGstin(c.gstin) === norm));
  const inSuppliers = suppliers.some(s => s.id === party.id || (norm.length >= 10 && normalizeGstin(s.gstin) === norm));
  return inCustomers && inSuppliers;
}

/**
 * Build merged dropdown list for Sales or Purchases:
 * - Always includes all parties from the active side.
 * - Also includes any party with a GSTIN from the opposite side (so the same GSTIN account
 *   can be selected directly in both Sales and Purchases without creating duplicates).
 */
export function getSelectableParties(
  type: 'SALE' | 'PURCHASE',
  customers: Customer[],
  suppliers: Supplier[]
): Array<UnifiedParty & { isDual: boolean; isCrossSide: boolean }> {
  const activeList = type === 'SALE' ? customers : suppliers;
  const otherList = type === 'SALE' ? suppliers : customers;

  const activeIds = new Set(activeList.map(p => p.id));
  const activeGstins = new Set(activeList.map(p => normalizeGstin(p.gstin)).filter(g => g.length >= 10));

  const otherIds = new Set(otherList.map(p => p.id));
  const otherGstins = new Set(otherList.map(p => normalizeGstin(p.gstin)).filter(g => g.length >= 10));

  const result: Array<UnifiedParty & { isDual: boolean; isCrossSide: boolean }> = activeList.map(p => {
    const g = normalizeGstin(p.gstin);
    const isDual = otherIds.has(p.id) || (g.length >= 10 && otherGstins.has(g));
    return { ...p, isDual, isCrossSide: false };
  });

  otherList.forEach(p => {
    const g = normalizeGstin(p.gstin);
    if (g.length < 10) return; // Only auto-share GSTIN parties across Sales & Purchases
    if (activeIds.has(p.id) || activeGstins.has(g)) return;
    // Flip balance sign to match the active side convention:
    // Customer convention: + = Receivable, - = Payable
    // Supplier convention: + = Payable, - = Receivable
    result.push({
      ...p,
      outstandingBalance: -(Number(p.outstandingBalance) || 0),
      isDual: true,
      isCrossSide: true
    });
  });

  return result;
}

/**
 * Apply a delta in terms of NET RECEIVABLE (positive = party owes us more; negative = we owe party more)
 * to BOTH customers[] and suppliers[] so any GSTIN-linked party shares a single net balance:
 *   - customer.outstandingBalance = +netReceivable
 *   - supplier.outstandingBalance = -netReceivable
 *
 * When a party exists on only one side and has a GSTIN and is used on the opposite side,
 * ensureCrossSideSide mirrors the record with the exact same ID and opposite balance sign.
 */
export function applyUnifiedBalanceDelta(params: {
  customers: Customer[];
  suppliers: Supplier[];
  partyId: string;
  partyGstin?: string;
  deltaReceivable: number;
  ensureSide?: 'CUSTOMER' | 'SUPPLIER';
  fallbackProfile?: Partial<Customer & Supplier>;
}): { customers: Customer[]; suppliers: Supplier[]; canonicalPartyId: string } {
  const { deltaReceivable, ensureSide, fallbackProfile } = params;
  const customers = params.customers.map(c => ({ ...c }));
  const suppliers = params.suppliers.map(s => ({ ...s }));

  const normGstin = normalizeGstin(
    params.partyGstin ||
    customers.find(c => c.id === params.partyId)?.gstin ||
    suppliers.find(s => s.id === params.partyId)?.gstin ||
    fallbackProfile?.gstin
  );

  const cIdx = customers.findIndex(c => c.id === params.partyId || (normGstin.length >= 10 && normalizeGstin(c.gstin) === normGstin));
  const sIdx = suppliers.findIndex(s => s.id === params.partyId || (normGstin.length >= 10 && normalizeGstin(s.gstin) === normGstin));

  const canonicalPartyId =
    (cIdx > -1 ? customers[cIdx].id : '') ||
    (sIdx > -1 ? suppliers[sIdx].id : '') ||
    params.partyId;

  const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

  if (cIdx > -1 && sIdx > -1) {
    // Both records exist -> compute shared net receivable from customer side if already linked,
    // otherwise combine both sides safely.
    const currentNet =
      customers[cIdx].id === suppliers[sIdx].id &&
      Math.abs((Number(customers[cIdx].outstandingBalance) || 0) + (Number(suppliers[sIdx].outstandingBalance) || 0)) < 0.01
        ? Number(customers[cIdx].outstandingBalance) || 0
        : (Number(customers[cIdx].outstandingBalance) || 0) - (Number(suppliers[sIdx].outstandingBalance) || 0);

    const nextNet = round2(currentNet + deltaReceivable);
    customers[cIdx] = {
      ...customers[cIdx],
      id: canonicalPartyId,
      gstin: normGstin || customers[cIdx].gstin,
      outstandingBalance: nextNet
    };
    suppliers[sIdx] = {
      ...suppliers[sIdx],
      id: canonicalPartyId,
      gstin: normGstin || suppliers[sIdx].gstin,
      outstandingBalance: nextNet === 0 ? 0 : round2(-nextNet)
    };
  } else if (cIdx > -1) {
    const nextNet = round2((Number(customers[cIdx].outstandingBalance) || 0) + deltaReceivable);
    customers[cIdx] = {
      ...customers[cIdx],
      id: canonicalPartyId,
      gstin: normGstin || customers[cIdx].gstin,
      outstandingBalance: nextNet
    };
    // If used on Supplier (Purchase) side and has a GSTIN, create mirrored Supplier account with same ID
    if (ensureSide === 'SUPPLIER' && normGstin.length >= 10) {
      const base = customers[cIdx];
      suppliers.push({
        id: canonicalPartyId,
        name: base.name,
        contactPerson: base.contactPerson,
        phone: base.phone || fallbackProfile?.phone || '',
        address: base.address || fallbackProfile?.address || '',
        gstin: normGstin,
        area: base.area || fallbackProfile?.area || '',
        subArea: base.subArea || fallbackProfile?.subArea || '',
        email: base.email || fallbackProfile?.email || '',
        remarks: base.remarks || fallbackProfile?.remarks || '',
        outstandingBalance: nextNet === 0 ? 0 : round2(-nextNet),
        paymentReminderDate: base.paymentReminderDate
      });
    }
  } else if (sIdx > -1) {
    // Supplier convention: positive = we owe them = -netReceivable
    const nextPayable = round2((Number(suppliers[sIdx].outstandingBalance) || 0) - deltaReceivable);
    suppliers[sIdx] = {
      ...suppliers[sIdx],
      id: canonicalPartyId,
      gstin: normGstin || suppliers[sIdx].gstin,
      outstandingBalance: nextPayable
    };
    // If used on Customer (Sale) side and has a GSTIN, create mirrored Customer account with same ID
    if (ensureSide === 'CUSTOMER' && normGstin.length >= 10) {
      const base = suppliers[sIdx];
      customers.push({
        id: canonicalPartyId,
        name: base.name,
        contactPerson: base.contactPerson,
        phone: base.phone || fallbackProfile?.phone || '',
        address: base.address || fallbackProfile?.address || '',
        gstin: normGstin,
        area: base.area || fallbackProfile?.area || '',
        subArea: base.subArea || fallbackProfile?.subArea || '',
        email: base.email || fallbackProfile?.email || '',
        remarks: base.remarks || fallbackProfile?.remarks || '',
        outstandingBalance: nextPayable === 0 ? 0 : round2(-nextPayable),
        paymentReminderDate: base.paymentReminderDate
      });
    }
  }

  return { customers, suppliers, canonicalPartyId };
}

/**
 * Sync profile fields (name, phone, address, area, subArea, gstin, email, remarks, reminder date)
 * across Customer & Supplier records sharing the same ID or normalized GSTIN.
 */
export function upsertUnifiedParty(params: {
  customers: Customer[];
  suppliers: Supplier[];
  targetSide: 'CUSTOMER' | 'SUPPLIER';
  party: Customer | Supplier;
  editingPartyId?: string | null;
}): { customers: Customer[]; suppliers: Supplier[]; savedParty: UnifiedParty; mergedWithExisting: boolean } {
  const { targetSide, editingPartyId } = params;
  const customers = params.customers.map(c => ({ ...c }));
  const suppliers = params.suppliers.map(s => ({ ...s }));
  const normGstin = normalizeGstin(params.party.gstin);
  const cleanParty = { ...params.party, gstin: normGstin || undefined };

  // Find existing record being edited
  const editCustIdx = editingPartyId ? customers.findIndex(c => c.id === editingPartyId) : -1;
  const editSuppIdx = editingPartyId ? suppliers.findIndex(s => s.id === editingPartyId) : -1;

  // Find any GSTIN match across both lists (excluding the exact record currently being edited)
  const gstCustIdx = normGstin.length >= 10 ? customers.findIndex(c => normalizeGstin(c.gstin) === normGstin) : -1;
  const gstSuppIdx = normGstin.length >= 10 ? suppliers.findIndex(s => normalizeGstin(s.gstin) === normGstin) : -1;

  const isEditingExisting = Boolean(editingPartyId && (editCustIdx > -1 || editSuppIdx > -1));
  const hasGstinMatch = normGstin.length >= 10 && (gstCustIdx > -1 || gstSuppIdx > -1);

  let mergedWithExisting = false;
  let canonicalId = editingPartyId || Math.random().toString(36).substr(2, 9);

  if (hasGstinMatch) {
    // Check if matching an account other than the one being edited
    const matchedCust = gstCustIdx > -1 ? customers[gstCustIdx] : undefined;
    const matchedSupp = gstSuppIdx > -1 ? suppliers[gstSuppIdx] : undefined;
    canonicalId = matchedCust?.id || matchedSupp?.id || canonicalId;
    if (!isEditingExisting || (editingPartyId !== canonicalId)) {
      mergedWithExisting = true;
    }
  }

  // Compute net receivable preserving existing balances cleanly
  let netReceivable = 0;
  const involvedCustIds = new Set<string>();
  const involvedSuppIds = new Set<string>();
  if (editCustIdx > -1) involvedCustIds.add(customers[editCustIdx].id);
  if (gstCustIdx > -1) involvedCustIds.add(customers[gstCustIdx].id);
  if (editSuppIdx > -1) involvedSuppIds.add(suppliers[editSuppIdx].id);
  if (gstSuppIdx > -1) involvedSuppIds.add(suppliers[gstSuppIdx].id);

  // If already a single synced dual pair (same id & opposite signs), keep exact net balance
  const involvedCustList = customers.filter(c => involvedCustIds.has(c.id));
  const involvedSuppList = suppliers.filter(s => involvedSuppIds.has(s.id));

  if (
    involvedCustList.length === 1 &&
    involvedSuppList.length === 1 &&
    involvedCustList[0].id === involvedSuppList[0].id &&
    Math.abs((Number(involvedCustList[0].outstandingBalance) || 0) + (Number(involvedSuppList[0].outstandingBalance) || 0)) < 0.01
  ) {
    netReceivable = Number(involvedCustList[0].outstandingBalance) || 0;
  } else {
    const custSum = involvedCustList.reduce((acc, c) => acc + (Number(c.outstandingBalance) || 0), 0);
    const suppSum = involvedSuppList.reduce((acc, s) => acc + (Number(s.outstandingBalance) || 0), 0);
    netReceivable = Math.round((custSum - suppSum) * 100) / 100;
  }

  const sharedProfile = {
    id: canonicalId,
    name: cleanParty.name,
    contactPerson: cleanParty.contactPerson,
    phone: cleanParty.phone || '',
    address: cleanParty.address || '',
    gstin: normGstin || undefined,
    area: cleanParty.area || '',
    subArea: cleanParty.subArea || '',
    email: cleanParty.email || '',
    remarks: cleanParty.remarks || '',
    paymentReminderDate: cleanParty.paymentReminderDate
  };

  // Remove old duplicate entries being merged
  const nextCustomers = customers.filter(c => !involvedCustIds.has(c.id));
  const nextSuppliers = suppliers.filter(s => !involvedSuppIds.has(s.id));

  const shouldExistInCustomers = targetSide === 'CUSTOMER' || involvedCustList.length > 0;
  const shouldExistInSuppliers = targetSide === 'SUPPLIER' || involvedSuppList.length > 0;

  let savedCustomer: Customer | undefined;
  let savedSupplier: Supplier | undefined;

  if (shouldExistInCustomers) {
    const existingCust = involvedCustList[0];
    savedCustomer = {
      ...existingCust,
      ...sharedProfile,
      outstandingBalance: shouldExistInSuppliers ? netReceivable : (involvedCustList.reduce((a, c) => a + (Number(c.outstandingBalance) || 0), 0) || netReceivable)
    };
    nextCustomers.push(savedCustomer);
  }

  if (shouldExistInSuppliers) {
    const existingSupp = involvedSuppList[0];
    savedSupplier = {
      ...existingSupp,
      ...sharedProfile,
      outstandingBalance: shouldExistInCustomers ? (netReceivable === 0 ? 0 : Math.round(-netReceivable * 100) / 100) : (involvedSuppList.reduce((a, s) => a + (Number(s.outstandingBalance) || 0), 0) || (netReceivable === 0 ? 0 : Math.round(-netReceivable * 100) / 100))
    };
    nextSuppliers.push(savedSupplier);
  }

  const savedParty = (targetSide === 'CUSTOMER' ? savedCustomer : savedSupplier) || savedCustomer || savedSupplier!;
  return { customers: nextCustomers, suppliers: nextSuppliers, savedParty, mergedWithExisting };
}

/**
 * Idempotent one-time migration/reconciliation:
 * If the stored data contains separate Customer/Supplier records sharing the exact same GSTIN,
 * merge them into a single unified account (same ID, combined net balance, opposite signs on each side)
 * and repoint any invoices/transactions to the canonical ID.
 */
export function reconcileDuplicateGstinAccounts(params: {
  customers: Customer[];
  suppliers: Supplier[];
  invoices: Invoice[];
  transactions: Transaction[];
}): {
  changed: boolean;
  customers: Customer[];
  suppliers: Supplier[];
  invoices: Invoice[];
  transactions: Transaction[];
} {
  const { customers, suppliers, invoices, transactions } = params;

  // Group parties by normalized GSTIN
  const groups = new Map<string, { custs: Customer[]; supps: Supplier[] }>();
  customers.forEach(c => {
    const g = normalizeGstin(c.gstin);
    if (g.length < 10) return;
    const grp = groups.get(g) || { custs: [], supps: [] };
    grp.custs.push(c);
    groups.set(g, grp);
  });
  suppliers.forEach(s => {
    const g = normalizeGstin(s.gstin);
    if (g.length < 10) return;
    const grp = groups.get(g) || { custs: [], supps: [] };
    grp.supps.push(s);
    groups.set(g, grp);
  });

  const idRemap = new Map<string, string>();
  let changed = false;

  const custById = new Map<string, Customer>(customers.map(c => [c.id, { ...c }]));
  const suppById = new Map<string, Supplier>(suppliers.map(s => [s.id, { ...s }]));
  const removeCustIds = new Set<string>();
  const removeSuppIds = new Set<string>();
  const upsertCusts: Customer[] = [];
  const upsertSupps: Supplier[] = [];

  groups.forEach((grp, gstin) => {
    const totalCount = grp.custs.length + grp.supps.length;
    if (totalCount <= 1) return;

    // Check if already cleanly unified (1 cust + 1 supp with same ID and exact opposite balance)
    if (
      grp.custs.length === 1 &&
      grp.supps.length === 1 &&
      grp.custs[0].id === grp.supps[0].id &&
      Math.abs((Number(grp.custs[0].outstandingBalance) || 0) + (Number(grp.supps[0].outstandingBalance) || 0)) < 0.01
    ) {
      return;
    }

    changed = true;
    const primaryCust = grp.custs[0];
    const primarySupp = grp.supps[0];
    const canonicalId = primaryCust?.id || primarySupp.id;

    grp.custs.forEach(c => {
      if (c.id !== canonicalId) idRemap.set(c.id, canonicalId);
      removeCustIds.add(c.id);
    });
    grp.supps.forEach(s => {
      if (s.id !== canonicalId) idRemap.set(s.id, canonicalId);
      removeSuppIds.add(s.id);
    });

    const custSum = grp.custs.reduce((acc, c) => acc + (Number(c.outstandingBalance) || 0), 0);
    const suppSum = grp.supps.reduce((acc, s) => acc + (Number(s.outstandingBalance) || 0), 0);
    const netReceivable = Math.round((custSum - suppSum) * 100) / 100;

    const base = primaryCust || primarySupp;
    const mergedProfile = {
      id: canonicalId,
      name: base.name || primarySupp?.name || '',
      contactPerson: primaryCust?.contactPerson || primarySupp?.contactPerson,
      phone: primaryCust?.phone || primarySupp?.phone || '',
      address: primaryCust?.address || primarySupp?.address || '',
      gstin,
      area: primaryCust?.area || primarySupp?.area || '',
      subArea: primaryCust?.subArea || primarySupp?.subArea || '',
      email: primaryCust?.email || primarySupp?.email || '',
      remarks: primaryCust?.remarks || primarySupp?.remarks || '',
      paymentReminderDate: primaryCust?.paymentReminderDate || primarySupp?.paymentReminderDate
    };

    // Keep unified party on whichever sides already had entries (so CRM Accounts & Vendors stay accurate)
    if (grp.custs.length > 0) {
      upsertCusts.push({
        ...primaryCust,
        ...mergedProfile,
        outstandingBalance: netReceivable
      });
    }
    if (grp.supps.length > 0) {
      upsertSupps.push({
        ...primarySupp,
        ...mergedProfile,
        outstandingBalance: netReceivable === 0 ? 0 : Math.round(-netReceivable * 100) / 100
      });
    }
  });

  if (!changed) {
    return { changed: false, customers, suppliers, invoices, transactions };
  }

  const nextCustomers = [
    ...Array.from(custById.values()).filter(c => !removeCustIds.has(c.id)),
    ...upsertCusts
  ];
  const nextSuppliers = [
    ...Array.from(suppById.values()).filter(s => !removeSuppIds.has(s.id)),
    ...upsertSupps
  ];

  const nextInvoices = idRemap.size > 0
    ? invoices.map(inv => (idRemap.has(inv.partyId) ? { ...inv, partyId: idRemap.get(inv.partyId)! } : inv))
    : invoices;

  const nextTransactions = idRemap.size > 0
    ? transactions.map(tx => (tx.partyId && idRemap.has(tx.partyId) ? { ...tx, partyId: idRemap.get(tx.partyId)! } : tx))
    : transactions;

  return {
    changed: true,
    customers: nextCustomers,
    suppliers: nextSuppliers,
    invoices: nextInvoices,
    transactions: nextTransactions
  };
}
