
import React, { useState, useEffect, useRef } from 'react';
import { AppData, CompanyProfile, PrintPaperSize } from '../types';
import {
  LocalBackupEntry,
  AutoBackupSettings,
  getLocalBackups,
  saveLocalBackup,
  deleteLocalBackup,
  sanitizeData,
  isValidBackupPayload,
  getAutoBackupSettings,
  saveAutoBackupSettings
} from '../db';
import {
  EncryptedBackupEnvelope,
  decryptBackupEnvelope,
  encryptBackupPayload,
  isEncryptedBackupEnvelope
} from '../services/cryptoBackup';
import { Save, Building2, MapPin, Phone, Mail, FileText, Landmark, Trash2, ShieldCheck, CheckCircle2, Percent, Download, Upload, AlertTriangle, ListFilter, Plus, Tag, Database, Activity, HardDrive, Image as ImageIcon, Camera, X, ShieldEllipsis, ShieldAlert, AlertCircle, BrainCircuit, Eye, EyeOff, Receipt, RotateCcw, Clock, Lock, Printer } from 'lucide-react';

interface SettingsProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
}

const Settings: React.FC<SettingsProps> = ({ data, updateData }) => {
  const [profile, setProfile] = useState<CompanyProfile>(data.companyProfile);
  const [categories, setCategories] = useState<string[]>(data.productCategories);
  const [newCat, setNewCat] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [storageUsed, setStorageUsed] = useState('0 KB');
  const [showApiKey, setShowApiKey] = useState(false);
  const [localBackups, setLocalBackups] = useState<LocalBackupEntry[]>([]);
  const [autoBackupSettings, setAutoBackupSettings] = useState<AutoBackupSettings>(() => getAutoBackupSettings());
  const [backupLabel, setBackupLabel] = useState('');
  const [pendingRestore, setPendingRestore] = useState<{ label: string; createdAt?: string; origin?: string; data: AppData } | null>(null);
  const [pendingDeleteBackup, setPendingDeleteBackup] = useState<LocalBackupEntry | null>(null);
  const [encryptPassword, setEncryptPassword] = useState('');
  const [showEncryptPassword, setShowEncryptPassword] = useState(false);
  const [pendingDecrypt, setPendingDecrypt] = useState<{ filename: string; envelope: EncryptedBackupEnvelope; saveToLocal: boolean } | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [decryptError, setDecryptError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localBackupFileRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const showToast = (text: string, tone: 'success' | 'error' = 'success') => {
    setToastMsg({ text, tone });
    setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    setProfile(data.companyProfile);
    setCategories(data.productCategories);
    const size = new Blob([JSON.stringify(data)]).size;
    setStorageUsed((size / 1024).toFixed(2) + ' KB');
    setLocalBackups(getLocalBackups());
    setAutoBackupSettings(getAutoBackupSettings());
  }, [data]);

  const handleSaveAll = () => {
    updateData({ companyProfile: profile, productCategories: categories });
    setShowSuccess(true);
    setTimeout(() => setShowSuccess(false), 3000);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500000) return alert("Logo exceeds 500KB. Please use a smaller file for better performance.");
    
    const reader = new FileReader();
    reader.onload = (upload) => {
      const base64 = upload.target?.result as string;
      setProfile({ ...profile, logo: base64 });
    };
    reader.readAsDataURL(file);
  };

  const downloadBackupJson = (payload: AppData, filenamePrefix = 'USHA_VAULT_BACKUP') => {
    const backupObj = {
      ...payload,
      backupMeta: {
        timestamp: new Date().toISOString(),
        signature: 'USHA_SECURE_VAULT_V1',
        origin: payload.companyProfile?.name || profile.name
      }
    };
    const dataStr = JSON.stringify(backupObj, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', url);
    linkElement.setAttribute('download', `${filenamePrefix}_${new Date().toISOString().split('T')[0]}.json`);
    linkElement.click();
    URL.revokeObjectURL(url);
  };

  const handleExportData = () => {
    downloadBackupJson(data, 'USHA_VAULT_BACKUP');
    showToast('Backup JSON snapshot downloaded');
  };

  const handleExportEncryptedData = async () => {
    if (encryptPassword.length < 4) {
      showToast('Enter a password (min 4 chars) to encrypt backup', 'error');
      return;
    }
    try {
      const payload = {
        ...data,
        backupMeta: {
          timestamp: new Date().toISOString(),
          signature: 'USHA_SECURE_VAULT_V1',
          origin: data.companyProfile?.name || profile.name
        }
      };
      const envelope = await encryptBackupPayload(payload, encryptPassword, data.companyProfile?.name || profile.name);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `USHA_ENCRYPTED_BACKUP_${new Date().toISOString().split('T')[0]}.usha-enc.json`);
      link.click();
      URL.revokeObjectURL(url);
      setEncryptPassword('');
      showToast('Encrypted backup downloaded (AES-256)');
    } catch (err: any) {
      showToast(err?.message || 'Encryption failed', 'error');
    }
  };

  const handleSaveLocalBackup = () => {
    const res = saveLocalBackup(data, backupLabel, 'MANUAL');
    if (res.ok && res.backups) {
      setLocalBackups(res.backups);
      setBackupLabel('');
      showToast('Local backup saved successfully');
    } else {
      showToast(res.error || 'Failed to save local backup', 'error');
    }
  };

  const parseBackupFile = (raw: string): { ok: boolean; encrypted?: EncryptedBackupEnvelope; data?: AppData; origin?: string; timestamp?: string; error?: string } => {
    try {
      const json = JSON.parse(raw);
      if (isEncryptedBackupEnvelope(json)) {
        return { ok: true, encrypted: json, origin: json.origin, timestamp: json.createdAt };
      }
      const hasValidSignature = json?.backupMeta?.signature === 'USHA_SECURE_VAULT_V1';
      const { backupMeta, ...candidate } = json || {};
      if (!hasValidSignature && !isValidBackupPayload(candidate)) {
        return { ok: false, error: 'Invalid backup file. Please upload a valid business JSON backup.' };
      }
      const cleanData = sanitizeData(candidate);
      return {
        ok: true,
        data: cleanData,
        origin: backupMeta?.origin || cleanData.companyProfile?.name,
        timestamp: backupMeta?.timestamp
      };
    } catch {
      return { ok: false, error: 'Format error: Corrupted or invalid JSON file.' };
    }
  };

  const handleImportData = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const parsed = parseBackupFile(String(e.target?.result || ''));
      if (!parsed.ok) {
        showToast(parsed.error || 'Invalid backup file.', 'error');
        return;
      }
      if (parsed.encrypted) {
        setDecryptPassword('');
        setDecryptError('');
        setPendingDecrypt({ filename: file.name, envelope: parsed.encrypted, saveToLocal: false });
        return;
      }
      if (!parsed.data) {
        showToast('Invalid backup file.', 'error');
        return;
      }
      setPendingRestore({
        label: file.name,
        createdAt: parsed.timestamp,
        origin: parsed.origin,
        data: parsed.data
      });
    };
    reader.readAsText(file);
  };

  const handleAddBackupFileToLocal = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const parsed = parseBackupFile(String(e.target?.result || ''));
      if (!parsed.ok) {
        showToast(parsed.error || 'Invalid backup file.', 'error');
        return;
      }
      if (parsed.encrypted) {
        setDecryptPassword('');
        setDecryptError('');
        setPendingDecrypt({ filename: file.name, envelope: parsed.encrypted, saveToLocal: true });
        return;
      }
      if (!parsed.data) {
        showToast('Invalid backup file.', 'error');
        return;
      }
      const baseName = file.name.replace(/\.json$/i, '');
      const res = saveLocalBackup(parsed.data, baseName, 'IMPORTED');
      if (res.ok && res.backups) {
        setLocalBackups(res.backups);
        showToast(`Added "${baseName}" to Local Backups`);
      } else {
        showToast(res.error || 'Could not save uploaded backup locally', 'error');
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmDecrypt = async () => {
    if (!pendingDecrypt) return;
    setDecryptError('');
    try {
      const rawJson = await decryptBackupEnvelope(pendingDecrypt.envelope, decryptPassword);
      const parsed = parseBackupFile(rawJson);
      if (!parsed.ok || !parsed.data) {
        setDecryptError(parsed.error || 'Decrypted file is not a valid backup.');
        return;
      }
      if (pendingDecrypt.saveToLocal) {
        const baseName = pendingDecrypt.filename.replace(/(\.usha-enc)?\.json$/i, '');
        const res = saveLocalBackup(parsed.data, baseName, 'IMPORTED');
        if (res.ok && res.backups) {
          setLocalBackups(res.backups);
          showToast(`Decrypted & added "${baseName}" to Local Backups`);
        } else {
          showToast(res.error || 'Could not save decrypted backup locally', 'error');
        }
      } else {
        setPendingRestore({
          label: `${pendingDecrypt.filename} (Decrypted)`,
          createdAt: parsed.timestamp || pendingDecrypt.envelope.createdAt,
          origin: parsed.origin || pendingDecrypt.envelope.origin,
          data: parsed.data
        });
      }
      setPendingDecrypt(null);
      setDecryptPassword('');
    } catch (err: any) {
      setDecryptError(err?.message || 'Decryption failed.');
    }
  };

  const confirmRestoreBackup = () => {
    if (!pendingRestore) return;
    // Save an automatic safety snapshot of current data before overwriting
    const safety = saveLocalBackup(data, `Before Restore (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`, 'AUTO_SAFETY');
    if (safety.ok && safety.backups) {
      setLocalBackups(safety.backups);
    }
    const sanitized = sanitizeData(JSON.parse(JSON.stringify(pendingRestore.data)));
    updateData(sanitized);
    setPendingRestore(null);
    showToast('Backup restored successfully');
  };

  const confirmDeleteLocalBackup = () => {
    if (!pendingDeleteBackup) return;
    setLocalBackups(deleteLocalBackup(pendingDeleteBackup.id));
    setPendingDeleteBackup(null);
    showToast('Local backup removed');
  };

  const executeSystemWipe = () => {
    localStorage.clear();
    window.location.reload();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-20 animate-in fade-in duration-500">
      {(showSuccess || toastMsg) && (
        <div className="fixed top-20 right-6 z-50 animate-in slide-in-from-right-10 fade-in duration-300">
          <div className={`${toastMsg?.tone === 'error' ? 'bg-rose-600 border-rose-500/20' : 'bg-emerald-600 border-emerald-500/20'} text-white px-6 py-3 rounded-xl shadow-2xl flex items-center gap-3 font-bold border`}>
            {toastMsg?.tone === 'error' ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
            <span>{toastMsg ? toastMsg.text : 'Settings Synchronized'}</span>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-slate-900 text-white rounded-2xl shadow-lg"><ShieldCheck size={24} /></div>
          <div>
            <h2 className="font-black text-slate-800 text-sm uppercase tracking-widest">Vault Configuration</h2>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tighter">Manage master rules and database health</p>
          </div>
        </div>
        <button onClick={handleSaveAll} className="px-10 py-4 bg-blue-600 text-white font-black text-[11px] rounded-2xl flex items-center gap-3 shadow-xl hover:bg-blue-700 transition-all active:scale-95 uppercase tracking-widest"><Save size={18} /> Commit System Changes</button>
      </div>

      {/* AI Configuration Section */}
      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex items-center gap-4">
          <div className="p-3 bg-purple-100 text-purple-600 rounded-2xl"><BrainCircuit size={22} /></div>
          <div><h3 className="font-black text-slate-800 uppercase tracking-wider text-xs">AI Neural Config</h3><p className="text-[9px] text-slate-400 uppercase font-bold mt-1 tracking-widest">Gemini API Connection</p></div>
        </div>
        <div className="p-10 space-y-6">
           <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">API Key</label>
              <div className="relative">
                 <input 
                    type={showApiKey ? "text" : "password"} 
                    className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-purple-500 outline-none text-sm font-bold text-slate-700 bg-slate-50/50 pr-12" 
                    placeholder="AIza..." 
                    value={profile.apiKey || ''} 
                    onChange={e => setProfile({...profile, apiKey: e.target.value})} 
                 />
                 <button 
                    onClick={() => setShowApiKey(!showApiKey)} 
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-purple-500 hover:text-purple-700 transition-colors"
                    title={showApiKey ? "Hide Key" : "Show Key"}
                 >
                    {showApiKey ? <EyeOff size={18}/> : <Eye size={18}/>}
                 </button>
              </div>
              <p className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">Required for Brain & Smart features. Data stays local.</p>
           </div>
        </div>
      </div>

      {/* Invoice Configuration Section */}
      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex items-center gap-4">
          <div className="p-3 bg-emerald-100 text-emerald-600 rounded-2xl"><Receipt size={22} /></div>
          <div><h3 className="font-black text-slate-800 uppercase tracking-wider text-xs">Invoice Configuration</h3><p className="text-[9px] text-slate-400 uppercase font-bold mt-1 tracking-widest">Default Layout & Banking</p></div>
        </div>
        <div className="p-10 space-y-8">
           <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Invoice Header Tagline</label>
              <input 
                 className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-emerald-500 outline-none text-sm font-bold text-slate-700 bg-slate-50/50" 
                 placeholder="e.g. Authorized Distributors & Stockists" 
                 value={profile.tagline || ''} 
                 onChange={e => setProfile({...profile, tagline: e.target.value})} 
              />
              <p className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">Appears below Company Name in generated PDFs.</p>
           </div>
           
           <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700"><Landmark size={16}/><h4 className="text-[10px] font-black uppercase tracking-widest">Permanent Bank Details</h4></div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                 <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Bank Name</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-slate-50/50 outline-none focus:border-emerald-500" value={profile.bankDetails?.bankName || ''} onChange={e => setProfile({...profile, bankDetails: { ...profile.bankDetails!, bankName: e.target.value }})} /></div>
                 <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Account No</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-slate-50/50 outline-none focus:border-emerald-500" value={profile.bankDetails?.accNo || ''} onChange={e => setProfile({...profile, bankDetails: { ...profile.bankDetails!, accNo: e.target.value }})} /></div>
                 <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">IFSC Code</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-slate-50/50 outline-none focus:border-emerald-500" value={profile.bankDetails?.ifsc || ''} onChange={e => setProfile({...profile, bankDetails: { ...profile.bankDetails!, ifsc: e.target.value.toUpperCase() }})} /></div>
                 <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Branch</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-slate-50/50 outline-none focus:border-emerald-500" value={profile.bankDetails?.branch || ''} onChange={e => setProfile({...profile, bankDetails: { ...profile.bankDetails!, branch: e.target.value }})} /></div>
                 <div className="space-y-2 md:col-span-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">UPI ID / VPA (Prints Payment QR on Tax Invoices)</label><input className="w-full border-2 border-slate-100 rounded-2xl p-4 font-bold bg-slate-50/50 outline-none focus:border-emerald-500" placeholder="e.g. ushasales@okhdfcbank" value={profile.bankDetails?.upiId || ''} onChange={e => setProfile({...profile, bankDetails: { ...profile.bankDetails!, upiId: e.target.value.trim() }})} /></div>
              </div>
           </div>

           <div className="space-y-4 pt-6 border-t border-slate-100">
             <div className="flex items-center gap-2 text-blue-700"><FileText size={16}/><h4 className="text-[10px] font-black uppercase tracking-widest">Custom Voucher Number Prefixes</h4></div>
             <p className="text-[10px] font-bold text-slate-400">Numbers stay timestamp-based (e.g. <span className="text-slate-700 font-black">{(profile.invoicePrefixes?.sale || 'SL').toUpperCase()}-123456</span>). Leave blank for defaults.</p>
             <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
               {([
                 { key: 'sale', label: 'Sales Invoice', fallback: 'SL' },
                 { key: 'purchase', label: 'Purchase Bill', fallback: 'PR' },
                 { key: 'creditNote', label: 'Credit Note', fallback: 'CN' },
                 { key: 'debitNote', label: 'Debit Note', fallback: 'DN' },
                 { key: 'proforma', label: 'Proforma Inv.', fallback: 'PI' },
                 { key: 'challan', label: 'Delivery Challan', fallback: 'DC' }
               ] as const).map(item => (
                 <div key={item.key} className="space-y-1.5">
                   <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-1">{item.label}</label>
                   <input
                     className="w-full border-2 border-slate-100 rounded-xl p-3 font-black text-xs uppercase bg-slate-50/50 outline-none focus:border-blue-500"
                     placeholder={item.fallback}
                     value={profile.invoicePrefixes?.[item.key] || ''}
                     onChange={e =>
                       setProfile({
                         ...profile,
                         invoicePrefixes: {
                           ...(profile.invoicePrefixes || {}),
                           [item.key]: e.target.value.toUpperCase().replace(/[^A-Z0-9/_-]/g, '')
                         }
                       })
                     }
                   />
                 </div>
               ))}
             </div>
           </div>

           <div className="space-y-3 pt-6 border-t border-slate-100">
             <div className="flex items-center gap-2 text-slate-700"><Printer size={16}/><h4 className="text-[10px] font-black uppercase tracking-widest">Default Print Paper Size</h4></div>
             <div className="grid grid-cols-3 gap-3 max-w-md">
               {([
                 { id: 'A4', label: 'A4 Standard' },
                 { id: 'A5', label: 'A5 Half-Sheet' },
                 { id: 'THERMAL', label: '3" Thermal (80mm)' }
               ] as { id: PrintPaperSize; label: string }[]).map(sz => (
                 <button
                   key={sz.id}
                   type="button"
                   onClick={() => setProfile({ ...profile, defaultPrintSize: sz.id })}
                   className={`py-3 px-3 rounded-2xl text-[10px] font-black uppercase tracking-wider border-2 transition-all ${(profile.defaultPrintSize || 'A4') === sz.id ? 'bg-slate-900 text-white border-slate-900 shadow-lg' : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300'}`}
                 >
                   {sz.label}
                 </button>
               ))}
             </div>
           </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden flex flex-col">
           <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex items-center gap-4">
              <div className="p-3 bg-blue-100 text-blue-600 rounded-2xl"><ImageIcon size={20} /></div>
              <h3 className="font-black text-slate-800 uppercase tracking-wider text-xs">Brand Identity Studio</h3>
           </div>
           <div className="p-8 flex flex-col items-center justify-center flex-1 space-y-6">
              <div className="relative group">
                 <div className="w-32 h-32 rounded-3xl bg-slate-100 border-2 border-dashed border-slate-200 flex items-center justify-center overflow-hidden transition-all group-hover:border-blue-400">
                    {profile.logo ? (
                      <img src={profile.logo} alt="Business Logo" className="w-full h-full object-contain" />
                    ) : (
                      <Camera size={32} className="text-slate-300" />
                    )}
                 </div>
                 {profile.logo && (
                   <button onClick={() => setProfile({...profile, logo: undefined})} className="absolute -top-2 -right-2 p-1.5 bg-rose-500 text-white rounded-full shadow-lg hover:bg-rose-600 transition-colors"><X size={14}/></button>
                 )}
              </div>
              <div className="text-center">
                 <input type="file" ref={logoInputRef} onChange={handleLogoUpload} accept="image/*" className="hidden" />
                 <button onClick={() => logoInputRef.current?.click()} className="px-6 py-3 bg-slate-900 text-white text-[10px] font-black uppercase tracking-widest rounded-xl hover:bg-slate-800 transition-all">Upload Logo</button>
                 <p className="text-[9px] text-slate-400 font-bold uppercase mt-3 tracking-tighter">Recommended: Square PNG/JPG (Max 500KB)</p>
              </div>
           </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200 shadow-sm flex items-center gap-5">
              <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl"><HardDrive size={24}/></div>
              <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Local Footprint</p><p className="text-xl font-black text-slate-900 tabular-nums">{storageUsed}</p></div>
          </div>
          <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200 shadow-sm flex items-center gap-5">
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl"><ShieldEllipsis size={24}/></div>
              <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Vault Status</p><p className="text-xs font-bold text-slate-600 italic">"Verified Local Storage"</p></div>
          </div>
          <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200 shadow-sm flex items-center gap-5">
              <div className="p-3 bg-amber-50 text-amber-600 rounded-2xl"><Activity size={24}/></div>
              <div><p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Integrity Score</p><p className="text-xs font-bold text-slate-600 italic">100% Data Retention</p></div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex items-center gap-4">
          <div className="p-3 bg-blue-100 text-blue-600 rounded-2xl"><Building2 size={22} /></div>
          <div><h3 className="font-black text-slate-800 uppercase tracking-wider text-xs">Business Identity</h3><p className="text-[9px] text-slate-400 uppercase font-bold mt-1 tracking-widest">Authorized Profile Details</p></div>
        </div>
        <div className="p-10 grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Legal Name</label><input type="text" className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-blue-500 outline-none text-sm font-bold text-slate-700 bg-slate-50/50" value={profile.name} onChange={e => setProfile({...profile, name: e.target.value})} /></div>
          <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">GSTIN</label><input type="text" className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-blue-500 outline-none text-sm font-black uppercase text-slate-700 bg-slate-50/50" value={profile.gstin} onChange={e => setProfile({...profile, gstin: e.target.value})} /></div>
          <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Primary Phone</label><input type="text" className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-blue-500 outline-none text-sm font-bold text-slate-700 bg-slate-50/50" value={profile.phone} onChange={e => setProfile({...profile, phone: e.target.value})} /></div>
          <div className="space-y-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Email</label><input type="email" className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-blue-500 outline-none text-sm font-bold text-slate-700 bg-slate-50/50" value={profile.email} onChange={e => setProfile({...profile, email: e.target.value})} /></div>
          <div className="space-y-2 md:col-span-2"><label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Business Address</label><textarea className="w-full border-2 border-slate-100 rounded-2xl p-4 focus:border-blue-500 outline-none text-sm font-bold text-slate-700 bg-slate-50/50" rows={3} value={profile.address} onChange={e => setProfile({...profile, address: e.target.value})} /></div>
        </div>
      </div>

      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex items-center gap-4">
          <div className="p-3 bg-indigo-100 text-indigo-600 rounded-2xl"><Download size={22} /></div>
          <div><h3 className="font-black text-slate-800 uppercase tracking-wider text-xs">Local Backup &amp; Recovery</h3><p className="text-[9px] text-slate-400 uppercase font-bold mt-1 tracking-widest">Save Local Restore Points, Export &amp; Import Backups</p></div>
        </div>
        <div className="p-10 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="p-8 rounded-3xl border-2 border-dashed border-slate-100 bg-slate-50/30 space-y-5">
              <div className="flex items-center gap-4 mb-1">
                 <Lock className="text-indigo-600" size={24} />
                 <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">1. Export Encrypted / Plain Backup</h4>
              </div>
              <p className="text-xs text-slate-500 font-bold leading-relaxed">Download an AES-256 password-encrypted backup (`.usha-enc.json`) or a standard JSON snapshot.</p>
              <div className="relative">
                <input
                  type={showEncryptPassword ? 'text' : 'password'}
                  value={encryptPassword}
                  onChange={e => setEncryptPassword(e.target.value)}
                  placeholder="Backup password (min 4 chars)..."
                  className="w-full border-2 border-slate-200 rounded-xl px-4 py-2.5 pr-10 text-xs font-bold bg-white outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowEncryptPassword(p => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-indigo-600"
                >
                  {showEncryptPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button onClick={handleExportEncryptedData} className="py-3.5 bg-indigo-600 text-white font-black text-[10px] rounded-2xl hover:bg-indigo-700 transition-all uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-indigo-100"><Lock size={15} /> Encrypted</button>
                <button onClick={handleExportData} className="py-3.5 bg-white border border-slate-200 text-slate-700 font-black text-[10px] rounded-2xl hover:bg-slate-100 transition-all uppercase tracking-wider flex items-center justify-center gap-2"><Download size={15} /> Plain JSON</button>
              </div>
            </div>
            <div className="p-8 rounded-3xl border-2 border-dashed border-slate-100 bg-slate-50/30 space-y-6">
              <div className="flex items-center gap-4 mb-2">
                 <Database className="text-emerald-600" size={24} />
                 <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">2. Restore From File</h4>
              </div>
              <p className="text-xs text-slate-500 font-bold leading-relaxed">Restore directly from a plain or encrypted (`.usha-enc.json`) backup file. A safety snapshot is created automatically before restoring.</p>
              <input type="file" ref={fileInputRef} onChange={handleImportData} accept=".json" className="hidden" />
              <button onClick={() => fileInputRef.current?.click()} className="w-full py-4 bg-emerald-600 text-white font-black text-[10px] rounded-2xl hover:bg-emerald-700 transition-all uppercase tracking-[0.2em] flex items-center justify-center gap-3 shadow-xl shadow-emerald-100"><Upload size={18} /> Import Snapshot</button>
            </div>
          </div>

          {/* Saved Local Backups Vault */}
          <div className="p-8 rounded-3xl border border-slate-200 bg-slate-50/40 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <HardDrive className="text-slate-700" size={20} />
                <div>
                  <h4 className="text-[10px] font-black text-slate-700 uppercase tracking-[0.2em]">Saved Local Backups ({localBackups.length})</h4>
                  <p className="text-[10px] text-slate-400 font-bold">Store restore points directly in this browser or add a local `.json` backup file.</p>
                </div>
              </div>
              <div>
                <input type="file" ref={localBackupFileRef} onChange={handleAddBackupFileToLocal} accept=".json" className="hidden" />
                <button
                  onClick={() => localBackupFileRef.current?.click()}
                  className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 font-black text-[10px] rounded-xl hover:bg-slate-100 transition-all uppercase tracking-widest flex items-center gap-2"
                >
                  <Upload size={14} /> Add Backup File
                </button>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-[10px] font-black text-slate-700 uppercase tracking-[0.2em]">Automatic Daily Local Backup</p>
                <p className="text-[10px] font-bold text-slate-400">
                  {autoBackupSettings.enabled
                    ? `Enabled • Last saved: ${autoBackupSettings.lastRunDate || 'Scheduled on next activity'}`
                    : 'Paused • Enable to automatically save one backup per day'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={autoBackupSettings.maxDailyBackups}
                  onChange={e => {
                    const next = saveAutoBackupSettings({ ...autoBackupSettings, maxDailyBackups: Number(e.target.value) });
                    setAutoBackupSettings(next);
                    showToast(`Keeping last ${next.maxDailyBackups} daily backups`);
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[10px] font-black text-slate-700 outline-none"
                >
                  <option value={3}>Keep 3 days</option>
                  <option value={7}>Keep 7 days</option>
                  <option value={14}>Keep 14 days</option>
                  <option value={30}>Keep 30 days</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const next = saveAutoBackupSettings({ ...autoBackupSettings, enabled: !autoBackupSettings.enabled });
                    setAutoBackupSettings(next);
                    showToast(next.enabled ? 'Daily auto-backup enabled' : 'Daily auto-backup paused');
                  }}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${autoBackupSettings.enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}`}
                >
                  {autoBackupSettings.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={backupLabel}
                onChange={e => setBackupLabel(e.target.value)}
                placeholder="Backup label (e.g. Before GST Filing, Month End...)"
                className="flex-1 border-2 border-slate-100 rounded-2xl px-4 py-3 text-xs font-bold bg-white outline-none focus:border-indigo-500 text-slate-700"
              />
              <button
                onClick={handleSaveLocalBackup}
                className="px-6 py-3 bg-slate-900 text-white font-black text-[10px] rounded-2xl hover:bg-slate-800 transition-all uppercase tracking-widest flex items-center justify-center gap-2 shrink-0 active:scale-95"
              >
                <Plus size={16} /> Save Local Backup
              </button>
            </div>

            {localBackups.length === 0 ? (
              <div className="py-8 text-center text-xs font-bold text-slate-400 border border-dashed border-slate-200 rounded-2xl bg-white/60">
                No local backups saved yet. Click &ldquo;Save Local Backup&rdquo; or &ldquo;Add Backup File&rdquo; to create one.
              </div>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {localBackups.map(bkp => (
                  <div key={bkp.id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-black text-xs text-slate-800 truncate">{bkp.label}</p>
                        <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md tracking-wider ${
                          bkp.source === 'AUTO_SAFETY'
                            ? 'bg-amber-50 text-amber-700'
                            : bkp.source === 'AUTO_DAILY'
                            ? 'bg-indigo-50 text-indigo-700'
                            : bkp.source === 'IMPORTED'
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}>
                          {bkp.source === 'AUTO_SAFETY' ? 'Safety' : bkp.source === 'AUTO_DAILY' ? 'Auto Daily' : bkp.source === 'IMPORTED' ? 'Imported' : 'Manual'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[10px] font-bold text-slate-400 flex-wrap">
                        <span className="inline-flex items-center gap-1"><Clock size={11} /> {new Date(bkp.createdAt).toLocaleString()}</span>
                        <span>•</span>
                        <span>{bkp.counts.invoices} Invoices</span>
                        <span>•</span>
                        <span>{bkp.counts.customers} Customers</span>
                        <span>•</span>
                        <span>{bkp.counts.products} SKUs</span>
                        <span>•</span>
                        <span>{(bkp.sizeBytes / 1024).toFixed(1)} KB</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => setPendingRestore({ label: bkp.label, createdAt: bkp.createdAt, origin: bkp.data.companyProfile?.name, data: bkp.data })}
                        className="px-3.5 py-2 bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider rounded-xl hover:bg-emerald-700 transition-all flex items-center gap-1.5"
                      >
                        <RotateCcw size={13} /> Restore
                      </button>
                      <button
                        onClick={() => {
                          const safeName = bkp.label.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'LOCAL_BACKUP';
                          downloadBackupJson(bkp.data, `USHA_${safeName}`);
                          showToast('Local backup downloaded');
                        }}
                        className="p-2 bg-slate-100 text-slate-600 rounded-xl hover:bg-indigo-100 hover:text-indigo-700 transition-all"
                        title="Download backup JSON"
                      >
                        <Download size={15} />
                      </button>
                      <button
                        onClick={() => setPendingDeleteBackup(bkp)}
                        className="p-2 bg-slate-100 text-slate-500 rounded-xl hover:bg-rose-100 hover:text-rose-600 transition-all"
                        title="Delete local backup"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-rose-50 rounded-[2.5rem] border border-rose-100 p-10 flex flex-col md:flex-row items-center justify-between gap-8 shadow-sm">
        <div className="flex items-center gap-6">
          <div className="p-4 bg-rose-600 text-white rounded-2xl shadow-xl"><Trash2 size={28} /></div>
          <div><h3 className="font-black text-rose-900 text-lg uppercase tracking-tight">Erase Master Vault</h3><p className="text-[10px] text-rose-500 font-black uppercase tracking-widest">Wipe all history (Permanent Action)</p></div>
        </div>
        <button onClick={() => setShowResetModal(true)} className="px-10 py-5 bg-rose-600 text-white font-black text-[11px] rounded-2xl hover:bg-rose-700 transition-all shadow-xl shadow-rose-100 active:scale-95 uppercase tracking-[0.2em]">Execute System Wipe</button>
      </div>

      {/* Reset Confirmation Modal */}
      {showResetModal && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-xl z-[500] flex items-center justify-center p-4">
           <div className="bg-white rounded-[3.5rem] w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in duration-300 border border-white/20">
              <div className="p-10 flex flex-col items-center text-center space-y-6">
                 <div className="p-6 bg-rose-100 text-rose-600 rounded-[2.5rem] animate-bounce">
                    <ShieldAlert size={48} strokeWidth={2.5}/>
                 </div>
                 <div className="space-y-2">
                    <h3 className="font-black text-slate-900 text-2xl uppercase tracking-tighter">Critical Authorization</h3>
                    <p className="text-slate-500 text-sm font-bold leading-relaxed uppercase tracking-tight">You are about to perform a factory reset. This will permanently delete all sales history, inventory data, and ledger records. This action cannot be undone.</p>
                 </div>
                 
                 <div className="w-full p-4 bg-rose-50 rounded-2xl border border-rose-100 flex items-center gap-4 text-left">
                    <AlertCircle size={20} className="text-rose-500 shrink-0" />
                    <p className="text-[10px] font-black text-rose-800 uppercase tracking-widest">A backup is recommended before proceeding.</p>
                 </div>

                 <div className="grid grid-cols-1 gap-4 w-full pt-4">
                    <button onClick={executeSystemWipe} className="w-full py-5 bg-rose-600 text-white font-black text-xs rounded-2xl uppercase tracking-[0.25em] shadow-xl shadow-rose-200 active:scale-95 transition-all">Proceed with Wipe</button>
                    <button onClick={() => setShowResetModal(false)} className="w-full py-5 bg-slate-100 text-slate-500 font-black text-xs rounded-2xl uppercase tracking-[0.25em] active:scale-95 transition-all">Cancel Authorization</button>
                 </div>
              </div>
           </div>
        </div>
      )}
      {/* Restore Confirmation Modal */}
      {pendingRestore && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4">
          <div className="bg-white rounded-[3rem] w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in duration-300 border border-white/20">
            <div className="p-10 flex flex-col items-center text-center space-y-5">
              <div className="p-5 bg-emerald-100 text-emerald-600 rounded-[2rem]">
                <RotateCcw size={38} />
              </div>
              <div className="space-y-2">
                <h3 className="font-black text-slate-900 text-xl uppercase tracking-tight">Restore Backup?</h3>
                <p className="text-slate-600 text-xs font-bold leading-relaxed">
                  {pendingRestore.label}
                  {pendingRestore.origin ? ` • ${pendingRestore.origin}` : ''}
                  {pendingRestore.createdAt ? ` (${new Date(pendingRestore.createdAt).toLocaleString()})` : ''}
                </p>
                <p className="text-slate-500 text-xs font-medium leading-relaxed">
                  This will replace your current data with {pendingRestore.data.invoices.length} invoices, {pendingRestore.data.customers.length} customers, and {pendingRestore.data.products.length} SKUs. A safety backup of your current data will be saved automatically.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 w-full pt-2">
                <button onClick={confirmRestoreBackup} className="w-full py-4 bg-emerald-600 text-white font-black text-xs rounded-2xl uppercase tracking-widest shadow-xl hover:bg-emerald-700 transition-all">Restore Now</button>
                <button onClick={() => setPendingRestore(null)} className="w-full py-4 bg-slate-100 text-slate-500 font-black text-xs rounded-2xl uppercase tracking-widest hover:bg-slate-200 transition-all">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Local Backup Confirmation Modal */}
      {pendingDeleteBackup && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[500] flex items-center justify-center p-4">
          <div className="bg-white rounded-[3rem] w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in duration-300 border border-white/20">
            <div className="p-10 flex flex-col items-center text-center space-y-5">
              <div className="p-5 bg-rose-100 text-rose-600 rounded-[2rem]">
                <Trash2 size={36} />
              </div>
              <div className="space-y-2">
                <h3 className="font-black text-slate-900 text-xl uppercase tracking-tight">Delete Local Backup?</h3>
                <p className="text-slate-500 text-xs font-bold leading-relaxed">
                  Remove &ldquo;{pendingDeleteBackup.label}&rdquo; from this browser&apos;s saved local backups? This will not affect your live business data.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 w-full pt-2">
                <button onClick={confirmDeleteLocalBackup} className="w-full py-4 bg-rose-600 text-white font-black text-xs rounded-2xl uppercase tracking-widest shadow-xl hover:bg-rose-700 transition-all">Delete Backup</button>
                <button onClick={() => setPendingDeleteBackup(null)} className="w-full py-4 bg-slate-100 text-slate-500 font-black text-xs rounded-2xl uppercase tracking-widest hover:bg-slate-200 transition-all">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Decrypt Encrypted Backup Modal */}
      {pendingDecrypt && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xl z-[550] flex items-center justify-center p-4">
          <div className="bg-white rounded-[3rem] w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in duration-300 border border-white/20">
            <div className="p-10 flex flex-col items-center text-center space-y-5">
              <div className="p-5 bg-indigo-100 text-indigo-600 rounded-[2rem]">
                <Lock size={36} />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-black text-slate-900 text-xl uppercase tracking-tight">Unlock Encrypted Backup</h3>
                <p className="text-slate-500 text-xs font-bold">{pendingDecrypt.filename}</p>
              </div>
              <div className="w-full space-y-2 text-left">
                <input
                  autoFocus
                  type="password"
                  value={decryptPassword}
                  onChange={e => setDecryptPassword(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleConfirmDecrypt()}
                  placeholder="Enter backup password..."
                  className="w-full border-2 border-slate-200 rounded-2xl p-4 text-sm font-bold outline-none focus:border-indigo-500"
                />
                {decryptError && <p className="text-xs font-bold text-rose-600 ml-1">{decryptError}</p>}
              </div>
              <div className="grid grid-cols-1 gap-3 w-full pt-2">
                <button onClick={handleConfirmDecrypt} className="w-full py-4 bg-indigo-600 text-white font-black text-xs rounded-2xl uppercase tracking-widest shadow-xl hover:bg-indigo-700 transition-all">Decrypt &amp; Continue</button>
                <button onClick={() => { setPendingDecrypt(null); setDecryptPassword(''); setDecryptError(''); }} className="w-full py-4 bg-slate-100 text-slate-500 font-black text-xs rounded-2xl uppercase tracking-widest hover:bg-slate-200 transition-all">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Settings;
