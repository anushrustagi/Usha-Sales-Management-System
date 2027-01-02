
import React, { useState, useEffect, useCallback } from 'react';
import { ViewType, AppData } from './types';
import { loadData, saveData, ensureDailyAutoBackup } from './db';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import Inventory from './components/Inventory';
import Invoicing from './components/Invoicing';
import CRM from './components/CRM';
import Accounting from './components/Accounting';
import Expenses from './components/Expenses';
import Settings from './components/Settings';
import Payments from './components/Payments';
import WalkinReports from './components/WalkinReports';
import Budgeting from './components/Budgeting';
import Planner from './components/Planner';
import Brain from './components/Brain';
import Forecasting from './components/Forecasting';
import MarketingAutomation from './components/MarketingAutomation';
import Login from './components/Login';
import { toLocalDateKey } from './services/marketingEngine';
import { reconcileDuplicateGstinAccounts } from './services/partyAccounts';
import { fetchServerMarketingLogs, syncMarketingStateToServer, triggerServerDailyScheduler } from './services/marketingClientApi';
import { Search, Command, X, ArrowRight, User, Package, Calculator } from 'lucide-react';

const App: React.FC = () => {
  const [activeView, setActiveView] = useState<ViewType>(ViewType.DASHBOARD);
  const [data, setData] = useState<AppData>(() => {
    const initial = loadData();
    const rec = reconcileDuplicateGstinAccounts({
      customers: initial.customers,
      suppliers: initial.suppliers,
      invoices: initial.invoices,
      transactions: initial.transactions
    });
    if (rec.changed) {
      const merged = {
        ...initial,
        customers: rec.customers,
        suppliers: rec.suppliers,
        invoices: rec.invoices,
        transactions: rec.transactions
      };
      saveData(merged);
      return merged;
    }
    return initial;
  });
  const [isSidebarOpen, setSidebarOpen] = useState(true);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  
  // Cross-component connectivity state
  const [globalFilter, setGlobalFilter] = useState<string | null>(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');

  // Desktop SQLite Initialization
  useEffect(() => {
    const initDesktopData = async () => {
      const bridge = (window as any).pywebview?.api;
      if (bridge) {
        try {
          const desktopData = await bridge.load_data();
          if (desktopData) {
            const rec = reconcileDuplicateGstinAccounts({
              customers: desktopData.customers || [],
              suppliers: desktopData.suppliers || [],
              invoices: desktopData.invoices || [],
              transactions: desktopData.transactions || []
            });
            setData(rec.changed ? { ...desktopData, pdcEntries: desktopData.pdcEntries || [], customers: rec.customers, suppliers: rec.suppliers, invoices: rec.invoices, transactions: rec.transactions } : { ...desktopData, pdcEntries: desktopData.pdcEntries || [] });
          }
        } catch (e) {
          console.error("Desktop Load Error:", e);
        }
      }
      setIsInitialLoad(false);
    };

    if ((window as any).pywebview) {
        initDesktopData();
    } else {
        window.addEventListener('pywebviewready', initDesktopData);
    }

    return () => window.removeEventListener('pywebviewready', initDesktopData);
  }, []);

  // Hotkeys & Tally-Style Global Actions
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette(prev => !prev);
        return;
      }
      if (e.key === 'Escape') {
        setShowCommandPalette(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Tally Function Keys (skip when typing inside inputs)
      if (!isEditing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'F5' || e.key === 'F6') {
          e.preventDefault();
          navigateTo(ViewType.PAYMENTS);
          return;
        }
        if (e.key === 'F8') {
          e.preventDefault();
          navigateTo(ViewType.SALES);
          return;
        }
        if (e.key === 'F9') {
          e.preventDefault();
          navigateTo(ViewType.PURCHASES);
          return;
        }
      }

      if (e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'c') { e.preventDefault(); setShowCommandPalette(true); }
        else if (k === 'a') { e.preventDefault(); navigateTo(ViewType.ACCOUNTING); }
        else if (k === 'i') { e.preventDefault(); navigateTo(ViewType.INVENTORY); }
        else if (k === 'n') { e.preventDefault(); navigateTo(ViewType.SALES); }
        else if (k === 'd') { e.preventDefault(); navigateTo(ViewType.DASHBOARD); }
        else if (k === 'p') { e.preventDefault(); navigateTo(ViewType.PLANNER); }
        else if (k === 'b') { e.preventDefault(); navigateTo(ViewType.BRAIN); }
        else if (k === 'l') { e.preventDefault(); setIsAuthenticated(false); }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const updateData = (newData: Partial<AppData>) => {
    const updated = { ...data, ...newData };
    setData(updated);
    saveData(updated);
  };

  // Daily automated follow-up & seasonal campaign background check
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;

    const syncAndCheckDaily = async () => {
      const serverLogsRes = await fetchServerMarketingLogs();
      if (cancelled) return;

      let mergedLogs = data.marketingLogs;
      if (serverLogsRes?.marketingLogs?.length) {
        const existingIds = new Set(data.marketingLogs.map(l => l.id));
        const fresh = serverLogsRes.marketingLogs.filter(l => !existingIds.has(l.id));
        if (fresh.length > 0) {
          mergedLogs = [...data.marketingLogs, ...fresh];
          updateData({ marketingLogs: mergedLogs });
        }
      }

      const todayKey = toLocalDateKey(new Date());
      if (data.marketingSettings?.autoRunDaily && data.marketingSettings?.lastAutoRunDate !== todayKey) {
        await syncMarketingStateToServer({ ...data, marketingLogs: mergedLogs });
        const runRes = await triggerServerDailyScheduler();
        if (!cancelled && runRes?.ok && runRes.configured) {
          const existingIds = new Set(mergedLogs.map(l => l.id));
          const newRunLogs = runRes.newLogs.filter(l => !existingIds.has(l.id));
          updateData({
            marketingLogs: [...mergedLogs, ...newRunLogs],
            seasonalCampaigns: data.seasonalCampaigns.map(c =>
              runRes.completedCampaignIds.includes(c.id)
                ? { ...c, status: 'COMPLETED', lastBroadcastAt: new Date().toISOString() }
                : c
            ),
            marketingSettings: {
              ...data.marketingSettings,
              lastAutoRunDate: todayKey
            }
          });
        }
      }
    };

    syncAndCheckDaily();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Automatic daily local backup snapshot (kept cleanly in localStorage)
  useEffect(() => {
    if (!isAuthenticated) return;
    ensureDailyAutoBackup(data);
  }, [isAuthenticated, data.invoices.length, data.customers.length, data.products.length]);

  const navigateTo = useCallback((view: ViewType, filter: string | null = null) => {
    setGlobalFilter(filter);
    setActiveView(view);
    setShowCommandPalette(false);
  }, []);

  if (isInitialLoad && (window as any).pywebview) {
      return (
          <div className="h-full w-full flex flex-col items-center justify-center bg-slate-900 text-white">
              <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4"></div>
              <p className="font-black uppercase tracking-widest text-[10px]">Initializing Local Vault...</p>
          </div>
      );
  }

  if (!isAuthenticated) {
    return <Login data={data} onLogin={() => setIsAuthenticated(true)} updateData={updateData} />;
  }

  const renderContent = () => {
    switch (activeView) {
      case ViewType.DASHBOARD:
        return <Dashboard data={data} setActiveView={navigateTo} updateData={updateData} />;
      case ViewType.INVENTORY:
        return <Inventory data={data} updateData={updateData} initialFilter={globalFilter} />;
      case ViewType.SALES:
        return <Invoicing data={data} updateData={updateData} type="SALE" />;
      case ViewType.PURCHASES:
        return <Invoicing data={data} updateData={updateData} type="PURCHASE" />;
      case ViewType.CRM:
        return <CRM data={data} updateData={updateData} initialFilter={globalFilter} />;
      case ViewType.PAYMENTS:
        return <Payments data={data} updateData={updateData} />;
      case ViewType.ACCOUNTING:
        return <Accounting data={data} initialFilter={globalFilter} />;
      case ViewType.EXPENSES:
        return <Expenses data={data} updateData={updateData} />;
      case ViewType.SETTINGS:
        return <Settings data={data} updateData={updateData} />;
      case ViewType.WALKIN_REPORTS:
        return <WalkinReports data={data} updateData={updateData} />;
      case ViewType.BUDGETING:
        return <Budgeting data={data} updateData={updateData} />;
      case ViewType.PLANNER:
        return <Planner data={data} updateData={updateData} />;
      case ViewType.BRAIN:
        return <Brain data={data} updateData={updateData} />;
      case ViewType.ANALYZER:
        return <Forecasting data={data} />;
      case ViewType.MARKETING:
        return <MarketingAutomation data={data} updateData={updateData} />;
      default:
        return <Dashboard data={data} setActiveView={navigateTo} updateData={updateData} />;
    }
  };

  const commandResults = cmdQuery.length > 1 ? {
    customers: data.customers.filter(c => c.name.toLowerCase().includes(cmdQuery.toLowerCase())).slice(0, 3),
    products: data.products.filter(p => p.name.toLowerCase().includes(cmdQuery.toLowerCase())).slice(0, 3)
  } : { customers: [], products: [] };

  return (
    <div className="flex h-full w-full bg-slate-50 overflow-hidden fixed inset-0 font-sans print:static print:block print:h-auto print:w-full print:overflow-visible print:bg-white">
      <Sidebar 
        activeView={activeView} 
        setActiveView={(v) => navigateTo(v, null)} 
        isOpen={isSidebarOpen} 
        setIsOpen={setSidebarOpen} 
        companyName={data.companyProfile.name}
        logo={data.companyProfile.logo}
        logout={() => setIsAuthenticated(false)}
      />
      
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative print:block print:overflow-visible print:static print:w-full">
        <Header 
          activeView={activeView} 
          setActiveView={(v) => navigateTo(v, null)} 
          isSidebarOpen={isSidebarOpen} 
          businessName={data.companyProfile.name}
          data={data}
          onSearchClick={() => setShowCommandPalette(true)}
        />
        <main className="flex-1 overflow-y-auto p-4 md:p-8 print:block print:overflow-visible print:p-0 print:m-0">
          <div className="max-w-[1600px] mx-auto print:max-w-none print:m-0 print:p-0">
            {renderContent()}
          </div>
        </main>

        {/* Smart Command Palette */}
        {showCommandPalette && (
          <div className="fixed inset-0 z-[1000] flex items-start justify-center pt-20 px-4 no-print print:hidden">
             <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowCommandPalette(false)}></div>
             <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-4 duration-300 relative z-10 border border-slate-200">
                <div className="p-6 border-b border-slate-100 flex items-center gap-4">
                   <Search className="text-slate-400" size={24} />
                   <input 
                     autoFocus
                     type="text" 
                     placeholder="Type to find anything (Customer, SKU, Action)..." 
                     className="flex-1 bg-transparent outline-none text-lg font-bold text-slate-700"
                     value={cmdQuery}
                     onChange={e => setCmdQuery(e.target.value)}
                   />
                   <div className="flex items-center gap-2 px-2 py-1 bg-slate-100 rounded text-[10px] font-black text-slate-400 uppercase">ESC</div>
                </div>
                
                <div className="max-h-[400px] overflow-y-auto p-2">
                   {cmdQuery.length <= 1 ? (
                     <div className="p-4 space-y-4">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Tally Navigation Shortcuts</p>
                        <div className="grid grid-cols-2 gap-2">
                           <CommandBtn icon={<Calculator size={18}/>} label="Sales Voucher" kbd="F8" onClick={() => navigateTo(ViewType.SALES)} />
                           <CommandBtn icon={<Calculator size={18}/>} label="Purchase Voucher" kbd="F9" onClick={() => navigateTo(ViewType.PURCHASES)} />
                           <CommandBtn icon={<Command size={18}/>} label="Payments / Receipt / Contra" kbd="F5/F6" onClick={() => navigateTo(ViewType.PAYMENTS)} />
                           <CommandBtn icon={<Calculator size={18}/>} label="Accounts & GST Reports" kbd="Alt+A" onClick={() => navigateTo(ViewType.ACCOUNTING)} />
                           <CommandBtn icon={<Package size={18}/>} label="Inventory & Stock Summary" kbd="Alt+I" onClick={() => navigateTo(ViewType.INVENTORY)} />
                           <CommandBtn icon={<User size={18}/>} label="Party Directory" kbd="Alt+C" onClick={() => navigateTo(ViewType.CRM)} />
                        </div>
                     </div>
                   ) : (
                     <div className="space-y-4 p-2">
                        {commandResults.customers.length > 0 && (
                          <div className="space-y-1">
                             <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-4 mb-2">Matching Customers</p>
                             {commandResults.customers.map(c => (
                               <button 
                                 key={c.id} 
                                 onClick={() => navigateTo(ViewType.CRM, c.name)}
                                 className="w-full flex items-center justify-between p-4 hover:bg-slate-50 rounded-2xl transition-all group"
                               >
                                 <div className="flex items-center gap-4">
                                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-black">{c.name.charAt(0)}</div>
                                    <div className="text-left">
                                       <p className="font-bold text-slate-800 uppercase text-sm">{c.name}</p>
                                       <p className="text-xs text-slate-400">Balance: ₹{c.outstandingBalance.toLocaleString()}</p>
                                    </div>
                                 </div>
                                 <ArrowRight size={18} className="text-slate-300 opacity-0 group-hover:opacity-100 transition-all" />
                               </button>
                             ))}
                          </div>
                        )}
                        {commandResults.products.length > 0 && (
                          <div className="space-y-1">
                             <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-4 mb-2">Matching Inventory</p>
                             {commandResults.products.map(p => (
                               <button 
                                 key={p.id} 
                                 onClick={() => navigateTo(ViewType.INVENTORY, p.name)}
                                 className="w-full flex items-center justify-between p-4 hover:bg-slate-50 rounded-2xl transition-all group"
                               >
                                 <div className="flex items-center gap-4">
                                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-black"><Package size={20}/></div>
                                    <div className="text-left">
                                       <p className="font-bold text-slate-800 uppercase text-sm">{p.name}</p>
                                       <p className="text-xs text-slate-400">Stock: {p.stock} | HSN: {p.hsn}</p>
                                    </div>
                                 </div>
                                 <ArrowRight size={18} className="text-slate-300 opacity-0 group-hover:opacity-100 transition-all" />
                               </button>
                             ))}
                          </div>
                        )}
                        {commandResults.customers.length === 0 && commandResults.products.length === 0 && (
                          <div className="p-12 text-center text-slate-400 italic">No specific records found for "{cmdQuery}"</div>
                        )}
                     </div>
                   )}
                </div>
                <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-between items-center text-[9px] font-black text-slate-400 uppercase tracking-widest">
                   <span>Smart Vault Search Engine v2.0</span>
                   <div className="flex items-center gap-3">
                      <span>↑↓ to navigate</span>
                      <span>↵ to select</span>
                   </div>
                </div>
             </div>
          </div>
        )}
      </div>
    </div>
  );
};

const CommandBtn = ({ icon, label, kbd, onClick }: { icon: React.ReactNode, label: string, kbd?: string, onClick: () => void }) => (
  <button onClick={onClick} className="flex items-center justify-between gap-2 p-3.5 hover:bg-slate-50 rounded-2xl border border-slate-100 transition-all text-left group">
     <div className="flex items-center gap-3 min-w-0">
       <div className="p-2 bg-slate-100 rounded-xl text-slate-500 group-hover:bg-blue-600 group-hover:text-white transition-all shrink-0">{icon}</div>
       <span className="text-xs font-black text-slate-600 uppercase tracking-tight truncate">{label}</span>
     </div>
     {kbd && <span className="px-2 py-0.5 bg-slate-100 text-slate-400 rounded text-[9px] font-black shrink-0">{kbd}</span>}
  </button>
);

export default App;
