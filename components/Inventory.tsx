
import React, { useState, useMemo, useEffect } from 'react';
import { AppData, Product, Invoice } from '../types';
import { Plus, Search, Filter, Edit2, Trash2, Package, Tag, X, ListFilter, Settings2, BarChart3, Activity, Info, Layers, ChevronRight, AlertCircle, CheckCircle2, Hash, FileSpreadsheet, Clock, Calendar, Eye, History, MapPin, ShieldCheck, Zap, Sparkles, ChevronDown, Tags, Save, LocateFixed } from 'lucide-react';
import * as XLSX from 'xlsx';

import { buildStockSummary } from '../services/tallyEngine';

interface InventoryProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
  initialFilter?: string | null;
}

type InventoryTab = 'CATALOG' | 'SUMMARY' | 'SERIALS';
type StockFilter = 'ALL' | 'LOW' | 'OUT' | 'SLOW';

const Inventory: React.FC<InventoryProps> = ({ data, updateData, initialFilter }) => {
  const [activeTab, setActiveTab] = useState<InventoryTab>('CATALOG');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');
  const [serialSearch, setSerialSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  
  // Stock History State
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  useEffect(() => {
    if (initialFilter === "LOW_STOCK") {
      setStockFilter('LOW');
      setSearchTerm('');
    } else if (initialFilter) {
      setSearchTerm(initialFilter);
    }
  }, [initialFilter]);

  const locationOptions = useMemo(() => {
    const locs = new Set<string>();
    data.products.forEach(p => {
      if (p.location && p.location.trim()) locs.add(p.location.trim());
    });
    return Array.from(locs).sort();
  }, [data.products]);

  const categoryOptions = useMemo(() => {
    const cats = new Set<string>(data.productCategories || []);
    data.products.forEach(p => {
      if (p.category && p.category.trim()) cats.add(p.category.trim());
    });
    return Array.from(cats).sort();
  }, [data.products, data.productCategories]);

  const filteredProducts = useMemo(() => {
    let list = data.products;
    if (categoryFilter !== 'ALL') list = list.filter(p => p.category === categoryFilter);
    if (locationFilter !== 'ALL') list = list.filter(p => (p.location || '').trim() === locationFilter);
    if (stockFilter === 'LOW') list = list.filter(p => p.stock > 0 && p.stock <= p.minStockAlert);
    if (stockFilter === 'OUT') list = list.filter(p => p.stock <= 0);
    if (stockFilter === 'SLOW') {
      const now = Date.now();
      list = list.filter(p => Math.floor((now - new Date(p.lastRestockedDate).getTime()) / 86400000) > 90);
    }
    if (searchTerm) {
      const s = searchTerm.toLowerCase();
      list = list.filter(p => 
        p.name.toLowerCase().includes(s) || 
        p.category.toLowerCase().includes(s) ||
        (p.hsn || '').toLowerCase().includes(s) ||
        (p.location || '').toLowerCase().includes(s)
      );
    }
    return list;
  }, [data.products, searchTerm, categoryFilter, locationFilter, stockFilter]);

  const stockSummary = useMemo(
    () => buildStockSummary(data.products, data.invoices),
    [data.products, data.invoices]
  );

  const filteredSummary = useMemo(() => {
    const s = searchTerm.trim().toLowerCase();
    return stockSummary.filter(row => {
      if (categoryFilter !== 'ALL' && row.category !== categoryFilter) return false;
      if (locationFilter !== 'ALL' && row.location !== locationFilter) return false;
      if (s && !row.name.toLowerCase().includes(s) && !row.hsn.toLowerCase().includes(s) && !row.category.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [stockSummary, searchTerm, categoryFilter, locationFilter]);

  const serialRecords = useMemo(() => {
    const list: { date: string; invNo: string; type: string; party: string; productName: string; serialNumber: string; qty: number; rate: number }[] = [];
    data.invoices.forEach(inv => {
      inv.items.forEach(item => {
        if (!item.serialNumber || !item.serialNumber.trim()) return;
        list.push({
          date: inv.date,
          invNo: inv.invoiceNo,
          type: inv.subType === 'CREDIT_NOTE' ? 'SALE RETURN' : inv.subType === 'DEBIT_NOTE' ? 'PUR. RETURN' : inv.type,
          party: inv.partyName,
          productName: item.productName,
          serialNumber: item.serialNumber.trim(),
          qty: item.quantity,
          rate: item.rate
        });
      });
    });
    const q = serialSearch.trim().toLowerCase();
    return list
      .filter(r => !q || r.serialNumber.toLowerCase().includes(q) || r.productName.toLowerCase().includes(q) || r.party.toLowerCase().includes(q) || r.invNo.toLowerCase().includes(q))
      .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0));
  }, [data.invoices, serialSearch]);

  const getAgeingStatus = (lastRestocked: string) => {
    const days = Math.floor((new Date().getTime() - new Date(lastRestocked).getTime()) / (1000 * 3600 * 24));
    if (days <= 30) return { label: 'Fresh', desc: `${days} days ago`, color: 'text-emerald-600 bg-emerald-50 border-emerald-100', icon: <Zap size={10} className="fill-emerald-600" /> };
    if (days <= 90) return { label: 'Active', desc: `${days} days ago`, color: 'text-blue-600 bg-blue-50 border-blue-100', icon: <Activity size={10} /> };
    return { label: 'Stagnant', desc: `Over ${days} days`, color: 'text-rose-600 bg-rose-50 border-rose-100', icon: <Clock size={10} /> };
  };

  const getProductHistory = (prodId: string) => {
    const history: any[] = [];
    data.invoices.forEach(inv => {
      if (inv.subType === 'PROFORMA_INVOICE') return;
      const item = inv.items.find(i => i.productId === prodId);
      if (item) {
        const label =
          inv.subType === 'CREDIT_NOTE' ? 'SALE_RETURN' :
          inv.subType === 'DEBIT_NOTE' ? 'PURCHASE_RETURN' :
          inv.type;
        history.push({
          date: inv.date,
          type: label,
          party: inv.partyName,
          qty: item.quantity,
          rate: item.rate,
          invNo: inv.invoiceNo
        });
      }
    });
    return history.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  };

  const handleQuickAdjust = (productId: string, delta: number) => {
    const products = data.products.map(p => {
      if (p.id !== productId) return p;
      const nextStock = Math.max(0, Math.round((p.stock + delta) * 100) / 100);
      return {
        ...p,
        stock: nextStock,
        lastRestockedDate: delta > 0 ? new Date().toISOString() : p.lastRestockedDate
      };
    });
    updateData({ products });
  };

  const createBlankProduct = (): Product => ({
    id: '',
    name: '',
    hsn: '',
    gstRate: 18,
    purchasePrice: 0,
    salePrice: 0,
    stock: 0,
    openingStock: 0,
    minStockAlert: 5,
    category: data.productCategories[0] || 'General',
    subCategory: '',
    location: '',
    lastRestockedDate: new Date().toISOString()
  });

  const exportInventoryExcel = () => {
    const wb = XLSX.utils.book_new();
    if (activeTab === 'SUMMARY') {
      const rows = filteredSummary.map(r => ({
        SKU: r.name,
        HSN: r.hsn,
        Category: r.category,
        Location: r.location,
        'Opening Qty': r.openingQty,
        'Inward (Purchase)': r.inwardQty,
        'Sale Return': r.saleReturnQty,
        'Outward (Sale)': r.outwardQty,
        'Purchase Return': r.purchaseReturnQty,
        'Closing Qty': r.closingQty,
        'Cost Rate (₹)': r.costRate,
        'Closing Value (₹)': r.closingValue
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Stock Summary');
      XLSX.writeFile(wb, `Stock_Summary_${new Date().toISOString().split('T')[0]}.xlsx`);
      return;
    }
    const rows = filteredProducts.map(p => ({
      SKU: p.name,
      HSN: p.hsn || '',
      Category: p.category,
      Location: p.location || '',
      Stock: p.stock,
      'Alert Level': p.minStockAlert,
      'Cost Rate (₹)': p.purchasePrice || 0,
      'Sale Rate (₹)': p.salePrice || 0,
      'GST %': p.gstRate,
      'Stock Value (₹)': Math.round(Math.max(0, p.stock) * (p.purchasePrice || p.salePrice || 0) * 100) / 100
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Catalog Valuation');
    XLSX.writeFile(wb, `Inventory_Catalog_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const handleSaveProduct = (newProd: Product) => {
    const products = [...data.products];
    // Auto-add category if it doesn't exist
    const categories = data.productCategories.includes(newProd.category) 
        ? data.productCategories 
        : [...data.productCategories, newProd.category];

    const idx = products.findIndex(p => p.id === newProd.id);

    if (idx > -1) {
      products[idx] = { 
          ...newProd, 
          lastRestockedDate: products[idx].lastRestockedDate 
      };
    } else {
      products.push({ ...newProd, id: Math.random().toString(36).substr(2, 9), lastRestockedDate: new Date().toISOString() });
    }
    
    updateData({ products, productCategories: categories });
    setShowAddModal(false);
    setEditingProduct(null);
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-12">
      <div className="flex flex-col lg:flex-row justify-between lg:items-end gap-6 no-print">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tight flex items-center gap-3">
            <div className="p-3 bg-blue-600 text-white rounded-[1.2rem] shadow-xl"><Package size={24}/></div>
            Inventory Intelligence
          </h2>
          <p className="text-slate-400 text-[11px] mt-1 font-black uppercase tracking-[0.2em]">Master Stock Registry, Summary &amp; Serial Lookup</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button onClick={exportInventoryExcel} className="px-5 py-3.5 bg-emerald-50 text-emerald-600 text-[10px] font-black rounded-2xl uppercase tracking-widest border border-emerald-100 hover:bg-emerald-600 hover:text-white transition-all flex items-center gap-2">
            <FileSpreadsheet size={16} /> Export .xlsx
          </button>
          <button onClick={() => setShowCategoryManager(true)} className="px-5 py-3.5 bg-white text-slate-600 text-[10px] font-black rounded-2xl uppercase tracking-widest shadow-sm hover:bg-slate-50 transition-all flex items-center gap-2 border border-slate-200">
            <Tags size={16} /> Segments
          </button>
          <button onClick={() => { setEditingProduct(createBlankProduct()); setShowAddModal(true); }} className="px-6 py-3.5 bg-slate-900 text-white text-[10px] font-black rounded-2xl uppercase tracking-widest shadow-xl hover:bg-slate-800 transition-all flex items-center gap-2">
            <Plus size={18} strokeWidth={3} /> Register SKU
          </button>
        </div>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm gap-1">
          <button onClick={() => setActiveTab('CATALOG')} className={`px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'CATALOG' ? 'bg-slate-900 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}>Master Catalog</button>
          <button onClick={() => setActiveTab('SUMMARY')} className={`px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'SUMMARY' ? 'bg-blue-600 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}>Stock Summary</button>
          <button onClick={() => setActiveTab('SERIALS')} className={`px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'SERIALS' ? 'bg-indigo-600 text-white shadow' : 'text-slate-500 hover:text-slate-800'}`}>Serial / Warranty ({serialRecords.length})</button>
        </div>
        {activeTab === 'SUMMARY' && (
          <div className="bg-white border border-slate-200 rounded-2xl px-5 py-2.5 text-right shadow-sm">
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 mr-3">Total Closing Valuation</span>
            <span className="text-lg font-black text-emerald-600 tabular-nums">
              ₹{filteredSummary.reduce((s, r) => s + r.closingValue, 0).toLocaleString('en-IN')}
            </span>
          </div>
        )}
      </div>

      {activeTab !== 'SERIALS' && (
        <div className="bg-white p-5 rounded-[2rem] border border-slate-200 shadow-sm flex flex-wrap items-center gap-4 no-print">
          <div className="relative flex-1 min-w-[220px] group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-blue-500 transition-colors w-4 h-4" />
            <input type="text" placeholder="Search SKU, HSN, Category or Godown..." className="pl-11 pr-4 py-3 w-full bg-slate-50 border border-slate-200 focus:border-blue-400 focus:bg-white rounded-xl text-xs font-bold outline-none transition-all uppercase" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
          <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-black uppercase text-slate-700 outline-none">
            <option value="ALL">All Categories</option>
            {categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={locationFilter} onChange={e => setLocationFilter(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-black uppercase text-slate-700 outline-none">
            <option value="ALL">All Godowns</option>
            {locationOptions.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
          {activeTab === 'CATALOG' && (
            <div className="flex bg-slate-100 p-1 rounded-xl gap-1">
              {(['ALL', 'LOW', 'OUT', 'SLOW'] as StockFilter[]).map(sf => (
                <button key={sf} onClick={() => setStockFilter(sf)} className={`px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${stockFilter === sf ? 'bg-slate-900 text-white shadow' : 'text-slate-500 hover:text-slate-900'}`}>
                  {sf}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'CATALOG' && (
        <div className="bg-white rounded-[3rem] border border-slate-200 shadow-sm overflow-hidden overflow-x-auto">
          <table className="w-full text-left min-w-[1200px]">
            <thead className="bg-slate-50/50 text-slate-400 uppercase text-[9px] font-black tracking-widest border-b border-slate-100">
              <tr>
                <th className="px-10 py-8">SKU Detail</th>
                <th className="px-6 py-8">Location &amp; Segment</th>
                <th className="px-6 py-8">Stock Volume</th>
                <th className="px-6 py-8">Ageing Profile</th>
                <th className="px-6 py-8 text-right">Unit Rate</th>
                <th className="px-10 py-8 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {filteredProducts.map(p => {
                const ageing = getAgeingStatus(p.lastRestockedDate);
                const healthPct = Math.min(100, (p.stock / Math.max(1, p.minStockAlert * 3)) * 100);
                return (
                  <tr key={p.id} className="hover:bg-slate-50/50 transition-colors group">
                    <td className="px-10 py-6">
                      <div className="flex items-center gap-4">
                        <div className={`p-3 rounded-xl transition-all ${p.stock <= p.minStockAlert ? 'bg-rose-50 text-rose-500' : 'bg-slate-100 text-slate-400 group-hover:bg-blue-600 group-hover:text-white shadow-inner'}`}><Package size={20}/></div>
                        <div><p className="font-black text-sm text-slate-800 uppercase tracking-tight">{p.name}</p><p className="text-[9px] font-black text-slate-300 uppercase mt-1">HSN Code: {p.hsn || 'N/A'}</p></div>
                      </div>
                    </td>
                    <td className="px-6 py-6">
                       <div className="flex flex-col gap-1.5 items-start">
                          <span className="px-3 py-1 bg-white border border-slate-100 text-slate-600 rounded-lg text-[8px] font-black uppercase tracking-widest">{p.category}</span>
                          {p.location && (
                             <div className="flex items-center gap-1.5 text-[9px] font-bold text-slate-500 uppercase bg-slate-100 px-2 py-0.5 rounded">
                                <MapPin size={10} /> {p.location}
                             </div>
                          )}
                       </div>
                    </td>
                    <td className="px-6 py-6">
                      <div className="w-48 space-y-2">
                         <div className="flex justify-between items-center text-[10px] font-black uppercase">
                           <span className={p.stock <= p.minStockAlert ? 'text-rose-600' : 'text-slate-600'}>{p.stock} Units</span>
                           <div className="flex items-center gap-1">
                             <button onClick={() => handleQuickAdjust(p.id, -1)} className="w-5 h-5 rounded bg-slate-100 hover:bg-rose-100 hover:text-rose-700 text-slate-600 font-black leading-none" title="Decrease stock by 1">-</button>
                             <button onClick={() => handleQuickAdjust(p.id, 1)} className="w-5 h-5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-slate-600 font-black leading-none" title="Increase stock by 1">+</button>
                           </div>
                         </div>
                         <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden flex shadow-inner"><div className={`h-full transition-all duration-1000 ${p.stock <= p.minStockAlert ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.4)]' : p.stock <= p.minStockAlert * 1.5 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${healthPct}%` }}></div></div>
                         <p className="text-[8px] font-bold text-slate-300 uppercase">Alert at {p.minStockAlert}</p>
                      </div>
                    </td>
                    <td className="px-6 py-6"><div className="flex flex-col gap-1"><span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase border flex items-center gap-2 w-fit ${ageing.color}`}>{ageing.icon} {ageing.label}</span><p className="text-[8px] font-bold text-slate-400 uppercase tracking-tighter ml-1">{ageing.desc}</p></div></td>
                    <td className="px-6 py-6 text-right">
                       <div className="font-black text-slate-900 tabular-nums">₹{p.salePrice.toLocaleString()}</div>
                       <div className="text-[9px] font-bold text-slate-400 uppercase mt-0.5">Cost: ₹{(p.purchasePrice || 0).toLocaleString()} • {p.gstRate}%</div>
                    </td>
                    <td className="px-10 py-6">
                       <div className="flex justify-center gap-2">
                          <button onClick={() => { setHistoryProduct(p); setShowHistoryModal(true); }} className="p-2.5 bg-white text-slate-300 hover:text-indigo-600 rounded-xl border border-slate-100 shadow-sm transition-all active:scale-90" title="View History"><History size={16}/></button>
                          <button onClick={() => { setEditingProduct(p); setShowAddModal(true); }} className="p-2.5 bg-white text-slate-300 hover:text-blue-600 rounded-xl border border-slate-100 shadow-sm transition-all active:scale-90" title="Edit"><Edit2 size={16}/></button>
                          <button onClick={() => { if(confirm('Authorized Wipe: Erase this SKU from master catalog permanently?')) updateData({ products: data.products.filter(item => item.id !== p.id) }) }} className="p-2.5 bg-white text-slate-300 hover:text-rose-600 rounded-xl border border-slate-100 shadow-sm transition-all active:scale-90" title="Delete"><Trash2 size={16}/></button>
                       </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'SUMMARY' && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden overflow-x-auto">
          <table className="w-full text-left min-w-[1100px]">
            <thead className="bg-slate-50 text-slate-400 uppercase text-[9px] font-black tracking-widest border-b">
              <tr>
                <th className="px-6 py-5">SKU</th>
                <th className="px-4 py-5">HSN</th>
                <th className="px-4 py-5">Category / Godown</th>
                <th className="px-3 py-5 text-right">Opening</th>
                <th className="px-3 py-5 text-right text-emerald-600">Inward</th>
                <th className="px-3 py-5 text-right text-indigo-600">Sale Ret.</th>
                <th className="px-3 py-5 text-right text-rose-600">Outward</th>
                <th className="px-3 py-5 text-right text-amber-600">Pur. Ret.</th>
                <th className="px-3 py-5 text-right">Closing</th>
                <th className="px-4 py-5 text-right">Cost Rate (₹)</th>
                <th className="px-6 py-5 text-right">Value (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-xs">
              {filteredSummary.map(row => (
                <tr key={row.productId} className="hover:bg-slate-50/70">
                  <td className="px-6 py-4 font-black text-slate-800 uppercase">{row.name}</td>
                  <td className="px-4 py-4 text-[10px] font-bold text-slate-500">{row.hsn || '—'}</td>
                  <td className="px-4 py-4 text-[10px] font-bold text-slate-500 uppercase">{row.category} • {row.location}</td>
                  <td className="px-3 py-4 text-right tabular-nums text-slate-600">{row.openingQty}</td>
                  <td className="px-3 py-4 text-right tabular-nums font-bold text-emerald-600">{row.inwardQty}</td>
                  <td className="px-3 py-4 text-right tabular-nums font-bold text-indigo-600">{row.saleReturnQty}</td>
                  <td className="px-3 py-4 text-right tabular-nums font-bold text-rose-600">{row.outwardQty}</td>
                  <td className="px-3 py-4 text-right tabular-nums font-bold text-amber-600">{row.purchaseReturnQty}</td>
                  <td className="px-3 py-4 text-right tabular-nums font-black text-slate-900">{row.closingQty}</td>
                  <td className="px-4 py-4 text-right tabular-nums text-slate-600">₹{row.costRate.toLocaleString('en-IN')}</td>
                  <td className="px-6 py-4 text-right tabular-nums font-black text-emerald-700">₹{row.closingValue.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-900 text-white text-xs font-black">
                <td colSpan={8} className="px-6 py-4 uppercase tracking-widest">Total Closing Stock</td>
                <td className="px-3 py-4 text-right tabular-nums">{filteredSummary.reduce((s, r) => s + r.closingQty, 0)}</td>
                <td className="px-4 py-4"></td>
                <td className="px-6 py-4 text-right tabular-nums text-emerald-300">₹{filteredSummary.reduce((s, r) => s + r.closingValue, 0).toLocaleString('en-IN')}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {activeTab === 'SERIALS' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-[2rem] border border-slate-200 shadow-sm flex items-center gap-4">
            <Search className="text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Search Serial / Warranty No., Product, Party, or Invoice #..."
              value={serialSearch}
              onChange={e => setSerialSearch(e.target.value)}
              className="flex-1 bg-transparent outline-none text-sm font-bold text-slate-700"
            />
          </div>
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-slate-400 uppercase text-[9px] font-black tracking-widest border-b">
                <tr>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-4 py-4">Type</th>
                  <th className="px-4 py-4">Invoice #</th>
                  <th className="px-4 py-4">Serial / Warranty #</th>
                  <th className="px-4 py-4">Product</th>
                  <th className="px-4 py-4">Party</th>
                  <th className="px-6 py-4 text-right">Rate (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-xs">
                {serialRecords.map((r, i) => (
                  <tr key={`${r.invNo}-${r.serialNumber}-${i}`} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4 font-bold text-slate-500 tabular-nums">{new Date(r.date).toLocaleDateString('en-IN')}</td>
                    <td className="px-4 py-4"><span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${r.type === 'SALE' ? 'bg-rose-50 text-rose-600' : r.type === 'PURCHASE' ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600'}`}>{r.type}</span></td>
                    <td className="px-4 py-4 font-black text-slate-800">{r.invNo}</td>
                    <td className="px-4 py-4 font-mono font-black text-indigo-700">{r.serialNumber}</td>
                    <td className="px-4 py-4 font-bold text-slate-700 uppercase">{r.productName}</td>
                    <td className="px-4 py-4 font-semibold text-slate-600 uppercase">{r.party}</td>
                    <td className="px-6 py-4 text-right font-bold text-slate-700 tabular-nums">₹{r.rate.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
                {serialRecords.length === 0 && (
                  <tr><td colSpan={7} className="py-16 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">No serial or warranty numbers recorded yet. Add S/N inside Sales/Purchase line items.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCategoryManager && (
        <CategoryManager 
          categories={data.productCategories} 
          products={data.products}
          onUpdate={(newCategories, newProducts) => updateData({ productCategories: newCategories, products: newProducts })}
          onClose={() => setShowCategoryManager(false)}
        />
      )}

      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-[3rem] w-full max-w-xl p-12 space-y-10 shadow-2xl animate-in zoom-in duration-300 border border-white/10">
             <div className="flex justify-between items-center border-b border-slate-100 pb-6"><h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">{editingProduct ? 'Modify SKU' : 'Register New SKU'}</h3><button onClick={() => setShowAddModal(false)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 transition-colors"><X size={24}/></button></div>
             <div className="grid grid-cols-1 gap-8">
                <div className="space-y-3"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">SKU Designation</label><input autoFocus type="text" className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500 transition-all uppercase shadow-inner" placeholder="Product Name" value={editingProduct?.name || ''} onChange={e => setEditingProduct(prev => prev ? {...prev, name: e.target.value} : { id: '', name: e.target.value, hsn: '', gstRate: 0, purchasePrice: 0, salePrice: 0, stock: 0, openingStock: 0, minStockAlert: 5, category: '', subCategory: '', lastRestockedDate: new Date().toISOString() })} /></div>
                
                {/* Stock Locator Field */}
                <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-3">
                       <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-2"><MapPin size={12}/> Stock Locator</label>
                       <input type="text" className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500 shadow-inner uppercase" placeholder="Shelf A1" value={editingProduct?.location || ''} onChange={e => setEditingProduct(prev => prev ? {...prev, location: e.target.value} : null)} />
                    </div>
                    <div className="space-y-3">
                       <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-2"><Hash size={12}/> HSN Code</label>
                       <input type="text" className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500 shadow-inner" placeholder="HSN" value={editingProduct?.hsn || ''} onChange={e => setEditingProduct(prev => prev ? {...prev, hsn: e.target.value} : null)} />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-8">
                   <div className="space-y-3"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Current Stock</label><input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none focus:border-blue-500 shadow-inner" value={editingProduct?.stock || 0} onChange={e => setEditingProduct(prev => prev ? {...prev, stock: Number(e.target.value)} : null)} /></div>
                   <div className="space-y-3"><label className="text-[10px] font-black text-rose-400 uppercase tracking-widest ml-1">Low-stock Alert</label><input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-5 text-sm font-bold bg-slate-50 outline-none focus:border-rose-500 shadow-inner" value={editingProduct?.minStockAlert || 5} onChange={e => setEditingProduct(prev => prev ? {...prev, minStockAlert: Number(e.target.value)} : null)} /></div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-5">
                   <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Purchase Cost (₹)</label><input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-black bg-slate-50 outline-none focus:border-indigo-500 shadow-inner" value={editingProduct?.purchasePrice || 0} onChange={e => setEditingProduct(prev => ({ ...(prev || createBlankProduct()), purchasePrice: Number(e.target.value) }))} /></div>
                   <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Selling Rate (₹)</label><input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-black bg-slate-50 outline-none focus:border-emerald-500 shadow-inner" value={editingProduct?.salePrice || 0} onChange={e => setEditingProduct(prev => ({ ...(prev || createBlankProduct()), salePrice: Number(e.target.value) }))} /></div>
                   <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Tax Rate (%)</label><input type="number" className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-black bg-slate-50 outline-none focus:border-blue-500 shadow-inner" value={editingProduct?.gstRate || 0} onChange={e => setEditingProduct(prev => ({ ...(prev || createBlankProduct()), gstRate: Number(e.target.value) }))} /></div>
                   <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Category</label>
                      <div className="relative">
                        <input list="cat-list" className="w-full border-2 border-slate-100 rounded-2xl p-4 text-sm font-black bg-white outline-none focus:border-blue-500 shadow-sm uppercase pr-8" value={editingProduct?.category || ''} onChange={e => setEditingProduct(prev => ({ ...(prev || createBlankProduct()), category: e.target.value }))} placeholder="Select..." />
                        <datalist id="cat-list">{data.productCategories.map(c => <option key={c} value={c} />)}</datalist>
                        <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 pointer-events-none" />
                      </div>
                   </div>
                </div>
             </div>
             <button onClick={() => editingProduct && editingProduct.name.trim() && handleSaveProduct(editingProduct)} className="w-full py-6 bg-blue-600 text-white font-black rounded-3xl shadow-2xl uppercase tracking-[0.2em] text-[11px] active:scale-95 transition-all flex items-center justify-center gap-3"><ShieldCheck size={20} /> Authorize Ledger Record</button>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && historyProduct && (
         <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[200] flex items-center justify-center p-4">
            <div className="bg-white rounded-[3rem] w-full max-w-4xl shadow-2xl animate-in zoom-in duration-300 border border-white/10 flex flex-col max-h-[80vh]">
               <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-4">
                     <div className="p-4 bg-indigo-600 text-white rounded-2xl shadow-xl"><History size={24}/></div>
                     <div>
                        <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Movement History</h3>
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{historyProduct.name}</p>
                     </div>
                  </div>
                  <button onClick={() => setShowHistoryModal(false)} className="p-3 text-slate-400 hover:bg-white rounded-full transition-all"><X size={24}/></button>
               </div>
               
               <div className="flex-1 overflow-y-auto p-8 bg-white">
                  <table className="w-full text-left">
                     <thead className="bg-slate-50 text-slate-400 font-black uppercase text-[10px] tracking-widest border-b">
                        <tr><th className="px-6 py-4">Date</th><th className="px-6 py-4">Type</th><th className="px-6 py-4">Ref/Inv</th><th className="px-6 py-4">Party</th><th className="px-6 py-4 text-center">Qty</th><th className="px-6 py-4 text-right">Rate</th></tr>
                     </thead>
                     <tbody className="divide-y divide-slate-100">
                        {getProductHistory(historyProduct.id).map((h, i) => (
                           <tr key={i} className="hover:bg-slate-50 transition-colors">
                              <td className="px-6 py-4 text-xs font-bold text-slate-500 tabular-nums">{new Date(h.date).toLocaleDateString()}</td>
                              <td className="px-6 py-4">
                                 <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase border ${h.type === 'SALE' || h.type === 'PURCHASE_RETURN' ? 'bg-rose-50 text-rose-600 border-rose-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                                    {h.type === 'SALE' ? 'Outward (Sale)' : h.type === 'SALE_RETURN' ? 'Sale Return (+)' : h.type === 'PURCHASE_RETURN' ? 'Pur. Return (-)' : 'Inward (Purchase)'}
                                 </span>
                              </td>
                              <td className="px-6 py-4 text-xs font-black text-slate-700 uppercase">{h.invNo}</td>
                              <td className="px-6 py-4 text-xs font-bold text-slate-600 uppercase">{h.party}</td>
                              <td className="px-6 py-4 text-center text-sm font-black text-slate-900">{h.qty}</td>
                              <td className="px-6 py-4 text-right text-xs font-bold text-slate-500 tabular-nums">₹{h.rate}</td>
                           </tr>
                        ))}
                        {getProductHistory(historyProduct.id).length === 0 && (
                           <tr><td colSpan={6} className="py-10 text-center text-slate-400 text-xs font-bold uppercase tracking-widest">No movement recorded for this item</td></tr>
                        )}
                     </tbody>
                  </table>
               </div>
            </div>
         </div>
      )}
    </div>
  );
};

const CategoryManager: React.FC<{categories: string[], products: Product[], onUpdate: (cats: string[], prods: Product[]) => void, onClose: () => void}> = ({ categories, products, onUpdate, onClose }) => {
  const [newCat, setNewCat] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');

  const handleAdd = () => {
    if (!newCat.trim()) return;
    if (categories.includes(newCat.trim())) return alert("Category already exists");
    onUpdate([...categories, newCat.trim()], products);
    setNewCat('');
  };

  const handleUpdate = (index: number) => {
    if (!editValue.trim()) return;
    const oldName = categories[index];
    const newName = editValue.trim();
    
    // Update category list
    const updatedCats = [...categories];
    updatedCats[index] = newName;

    // Update products belonging to old category
    const updatedProducts = products.map(p => 
      p.category === oldName ? { ...p, category: newName } : p
    );

    onUpdate(updatedCats, updatedProducts);
    setEditingIndex(null);
  };

  const handleDelete = (index: number) => {
    if (!confirm("Remove this category? Products will keep their current category name but it will be removed from the master list.")) return;
    const updatedCats = categories.filter((_, i) => i !== index);
    onUpdate(updatedCats, products);
  };

  return (
    <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[300] flex items-center justify-center p-4">
      <div className="bg-white rounded-[3rem] w-full max-w-lg shadow-2xl animate-in zoom-in border border-white/20 overflow-hidden flex flex-col max-h-[80vh]">
        <div className="p-8 border-b bg-slate-50/50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-xl"><Tags size={24}/></div>
            <div><h3 className="font-black text-slate-800 uppercase tracking-tighter text-xl">Segment Manager</h3><p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Master Category List</p></div>
          </div>
          <button onClick={onClose} className="p-3 text-slate-400 hover:bg-white rounded-full transition-all"><X size={24}/></button>
        </div>
        
        <div className="p-8 bg-slate-50 border-b border-slate-100 shrink-0">
           <div className="flex gap-3">
              <input 
                className="flex-1 border-2 border-slate-200 rounded-2xl px-5 py-4 font-bold text-sm bg-white outline-none focus:border-indigo-500 uppercase"
                placeholder="New Category Name..."
                value={newCat}
                onChange={e => setNewCat(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
              />
              <button onClick={handleAdd} className="px-6 bg-indigo-600 text-white rounded-2xl font-black shadow-lg hover:bg-indigo-700 transition-all"><Plus size={20}/></button>
           </div>
        </div>

        <div className="overflow-y-auto p-8 space-y-3 custom-scrollbar">
           {categories.map((cat, idx) => (
             <div key={idx} className="flex items-center justify-between p-4 bg-white border border-slate-100 rounded-2xl group hover:border-indigo-200 transition-all shadow-sm">
                {editingIndex === idx ? (
                  <div className="flex gap-2 w-full">
                     <input 
                       autoFocus
                       className="flex-1 bg-slate-50 border-2 border-indigo-100 rounded-xl px-3 py-2 font-bold text-sm outline-none uppercase text-indigo-700"
                       value={editValue}
                       onChange={e => setEditValue(e.target.value)}
                       onKeyDown={e => e.key === 'Enter' && handleUpdate(idx)}
                     />
                     <button onClick={() => handleUpdate(idx)} className="p-2 bg-indigo-100 text-indigo-600 rounded-xl hover:bg-indigo-600 hover:text-white transition-all"><Save size={16}/></button>
                     <button onClick={() => setEditingIndex(null)} className="p-2 bg-slate-100 text-slate-400 rounded-xl hover:bg-slate-200 transition-all"><X size={16}/></button>
                  </div>
                ) : (
                  <>
                    <span className="font-black text-slate-700 text-xs uppercase tracking-tight">{cat}</span>
                    <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                       <button onClick={() => { setEditingIndex(idx); setEditValue(cat); }} className="p-2 text-slate-300 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"><Edit2 size={14}/></button>
                       <button onClick={() => handleDelete(idx)} className="p-2 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"><Trash2 size={14}/></button>
                    </div>
                  </>
                )}
             </div>
           ))}
           {categories.length === 0 && <div className="text-center text-slate-400 font-bold text-xs uppercase py-10">No categories defined</div>}
        </div>
      </div>
    </div>
  );
};

export default Inventory;
