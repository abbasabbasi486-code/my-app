import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  PenTool,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toPersianDigits, gregorianToJalali } from '../lib/jalali';
import {
  resizePhotoFile,
  resizeSignatureFile,
  makeTypedSignaturePng,
} from '../lib/image-resize';
import {
  MinuteDirectoryEmployee,
  minutesApi,
} from '../lib/minutes-api';
import type {
  MinuteActionItem,
  MinuteMember,
  MinutePhoto,
  MinuteRecord,
  PublicUser,
} from '../lib/types';
import { A4PrintPreviewModal } from './A4PrintPreviewModal';
import { JalaliDatePicker } from './JalaliDatePicker';
import { SignaturePad } from './SignaturePad';

interface MinutesViewProps {
  currentUser: PublicUser;
  companyName?: string;
  mode?: 'staff' | 'portal';
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onChanged?: () => Promise<void> | void;
}

const STATUS_LABELS: Record<MinuteRecord['status'], string> = {
  draft: 'پیش‌نویس',
  pending_signatures: 'در انتظار تأیید و امضای اعضا',
  approved: 'تأیید و امضا شده',
  rejected: 'نیازمند اصلاح',
};

const STATUS_CLASS: Record<MinuteRecord['status'], string> = {
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  pending_signatures: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

const ACTION_LABELS: Record<string, string> = {
  open: 'در انتظار اقدام',
  in_progress: 'در حال انجام',
  done: 'انجام شده',
};

const todayIsoLocal = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};

const jalaliOf = (iso?: string) =>
  iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? toPersianDigits(gregorianToJalali(iso)) : '—';

export function MinutesView({
  currentUser,
  companyName = '',
  mode = 'staff',
  onNotify,
  onChanged,
}: MinutesViewProps) {
  const [subTab, setSubTab] = useState<'list' | 'inbox' | 'actions' | 'settings'>('list');
  const [minutes, setMinutes] = useState<MinuteRecord[]>([]);
  const [directory, setDirectory] = useState<MinuteDirectoryEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [mySignature, setMySignature] = useState('');
  const [exportFolder, setExportFolder] = useState('');
  const [exportFolderResolved, setExportFolderResolved] = useState('');
  const [folderInput, setFolderInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printOrientation, setPrintOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Action report filters
  const [actStatus, setActStatus] = useState('all');
  const [actWho, setActWho] = useState('all');

  // Form modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fTitle, setFTitle] = useState('');
  const [fDate, setFDate] = useState(todayIsoLocal());
  const [fTime, setFTime] = useState('10:00');
  const [fLocation, setFLocation] = useState('');
  const [fAgenda, setFAgenda] = useState('');
  const [fSummary, setFSummary] = useState('');
  const [fMembers, setFMembers] = useState<Array<{ emp_id: string; name: string; role_title: string }>>([]);
  const [fActions, setFActions] = useState<MinuteActionItem[]>([]);
  const [fPhotos, setFPhotos] = useState<MinutePhoto[]>([]);
  const [fBusy, setFBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  // Sign modal state
  const [signModal, setSignModal] = useState<{ id: string; decision: 'approve' | 'reject' } | null>(null);
  const [sComment, setSComment] = useState('');
  const [sUseDraw, setSUseDraw] = useState(false);
  const [sDrawnSig, setSDrawnSig] = useState<string | null>(null);
  const [sUploadedSig, setSUploadedSig] = useState<string>('');
  const [sSaveMaster, setSSaveMaster] = useState(true);
  const [sBusy, setSBusy] = useState(false);

  // Master signature settings panel state
  const [drawMasterMode, setDrawMasterMode] = useState(false);
  const [drawnMasterSig, setDrawnMasterSig] = useState<string | null>(null);

  const loadAll = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [listRes, dirRes, sigRes] = await Promise.all([
        minutesApi.list(),
        minutesApi.directory().catch(() => ({ employees: [] as MinuteDirectoryEmployee[] })),
        minutesApi.getMySignature().catch(() => ({ signature_data_url: '' })),
      ]);
      setMinutes(listRes.minutes || []);
      setExportFolder(listRes.export_folder || '');
      setExportFolderResolved(listRes.export_folder_resolved || '');
      setDirectory(dirRes.employees || []);
      setMySignature(sigRes.signature_data_url || '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'دریافت فهرست صورتجلسات ناموفق بود.', 'err');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const isMeMember = useCallback(
    (mb: MinuteMember) =>
      Boolean(currentUser.emp_id && mb.emp_id === currentUser.emp_id) ||
      (!currentUser.emp_id && mb.name === currentUser.display_name),
    [currentUser.emp_id, currentUser.display_name]
  );

  const pendingForMe = useMemo(
    () =>
      minutes.filter(
        (m) =>
          m.status === 'pending_signatures' &&
          m.members.some((mb) => mb.status === 'pending' && isMeMember(mb))
      ),
    [minutes, isMeMember]
  );

  const detailMinute = useMemo(
    () => (detailId ? minutes.find((m) => m.id === detailId) || null : null),
    [minutes, detailId]
  );

  const filteredList = useMemo(() => {
    const q = search.trim();
    return minutes.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (q && !`${m.title} ${m.doc_number} ${m.created_by_name} ${m.summary}`.includes(q)) return false;
      return true;
    });
  }, [minutes, search, statusFilter]);

  const allActionRows = useMemo(() => {
    const out: Array<{ minute: MinuteRecord; item: MinuteActionItem }> = [];
    for (const m of minutes) {
      for (const it of m.action_items) out.push({ minute: m, item: it });
    }
    return out.filter(({ item }) => {
      if (actStatus !== 'all' && item.status !== actStatus) return false;
      if (actWho === 'mine') {
        if (!currentUser.emp_id || item.assignee_emp_id !== currentUser.emp_id) return false;
      } else if (actWho !== 'all' && item.assignee_emp_id !== actWho) {
        return false;
      }
      return true;
    });
  }, [minutes, actStatus, actWho, currentUser.emp_id]);

  const openCreateForm = () => {
    setEditingId(null);
    setFTitle('');
    setFDate(todayIsoLocal());
    setFTime('10:00');
    setFLocation('');
    setFAgenda('');
    setFSummary('');
    const selfEmp = currentUser.emp_id
      ? directory.find((e) => e.emp_id === currentUser.emp_id)
      : undefined;
    setFMembers(selfEmp ? [{ emp_id: selfEmp.emp_id, name: selfEmp.name, role_title: selfEmp.role_title }] : []);
    setFActions([]);
    setFPhotos([]);
    setFormOpen(true);
  };

  const openEditForm = (m: MinuteRecord) => {
    setEditingId(m.id);
    setFTitle(m.title);
    setFDate(m.meeting_date);
    setFTime(m.meeting_time || '10:00');
    setFLocation(m.location);
    setFAgenda(m.agenda);
    setFSummary(m.summary);
    setFMembers(m.members.map((mb) => ({ emp_id: mb.emp_id, name: mb.name, role_title: mb.role_title })));
    setFActions(m.action_items.map((a) => ({ ...a })));
    setFPhotos(m.photos.map((p) => ({ ...p })));
    setFormOpen(true);
  };

  const addMemberFromDropdown = (empId: string) => {
    if (!empId) return;
    if (fMembers.some((m) => m.emp_id === empId)) {
      onNotify('این عضو قبلاً به فهرست اضافه شده است.', 'err');
      return;
    }
    const emp = directory.find((e) => e.emp_id === empId);
    if (!emp) return;
    // سمت از لیست پرسنل (role_title) گرفته می‌شود
    setFMembers((prev) => [...prev, { emp_id: emp.emp_id, name: emp.name, role_title: emp.role_title || '' }]);
  };

  const addActionRow = () => {
    setFActions((prev) => [
      ...prev,
      {
        id: `tmp-${Date.now()}-${prev.length}`,
        title: '',
        assignee_emp_id: '',
        assignee_name: '',
        due_date: todayIsoLocal(),
        status: 'open',
      },
    ]);
  };

  const handlePhotosSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = Math.max(0, 10 - fPhotos.length);
    if (remaining === 0) {
      onNotify('حداکثر ۱۰ عکس برای هر صورتجلسه مجاز است.', 'err');
      return;
    }
    setPhotoBusy(true);
    try {
      const added: MinutePhoto[] = [];
      for (const f of Array.from(files).slice(0, remaining)) {
        try {
          const dataUrl = await resizePhotoFile(f, 1100, 0.78);
          added.push({ id: `p-${Date.now()}-${added.length}-${Math.random().toString(36).slice(2, 5)}`, name: f.name, data_url: dataUrl });
        } catch (e) {
          onNotify(e instanceof Error ? e.message : 'یکی از عکس‌ها قابل پردازش نبود.', 'err');
        }
      }
      setFPhotos((prev) => [...prev, ...added]);
    } finally {
      setPhotoBusy(false);
    }
  };

  const submitForm = async (submitForSign: boolean) => {
    if (!fTitle.trim()) {
      onNotify('عنوان صورتجلسه را وارد کنید.', 'err');
      return;
    }
    if (fMembers.length === 0) {
      onNotify('حداقل یک عضو از لیست پرسنل برای امضا انتخاب کنید.', 'err');
      return;
    }
    setFBusy(true);
    try {
      const payload = {
        title: fTitle.trim(),
        meeting_date: fDate,
        meeting_time: fTime,
        location: fLocation,
        agenda: fAgenda,
        summary: fSummary,
        members: fMembers,
        action_items: fActions.filter((a) => a.title.trim()).map((a) => ({
          ...a,
          assignee_name:
            a.assignee_name || directory.find((e) => e.emp_id === a.assignee_emp_id)?.name || 'نامشخص',
        })),
        photos: fPhotos,
        status: submitForSign ? ('pending_signatures' as const) : ('draft' as const),
      };
      const res = editingId
        ? await minutesApi.update(editingId, { ...payload, submit: submitForSign })
        : await minutesApi.create(payload);
      onNotify(res.message || 'صورتجلسه ذخیره شد.');
      setFormOpen(false);
      setSubTab('list');
      await loadAll(true);
      await onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ذخیره صورتجلسه ناموفق بود.', 'err');
    } finally {
      setFBusy(false);
    }
  };

  const openSignModal = (minuteId: string, decision: 'approve' | 'reject') => {
    setSComment('');
    setSUseDraw(false);
    setSDrawnSig(null);
    setSUploadedSig('');
    setSSaveMaster(true);
    setSignModal({ id: minuteId, decision });
  };

  const submitSign = async () => {
    if (!signModal) return;
    const targetMinute = minutes.find((m) => m.id === signModal.id);
    setSBusy(true);
    try {
      let sigUrl =
        sUploadedSig ||
        (sUseDraw && sDrawnSig ? sDrawnSig : '') ||
        mySignature ||
        makeTypedSignaturePng(currentUser.display_name);
      const res = await minutesApi.sign(signModal.id, {
        decision: signModal.decision,
        signature_data_url: sigUrl,
        comment: sComment,
        save_master_signature: sSaveMaster && Boolean(sUploadedSig || sDrawnSig),
      });
      if (sSaveMaster && (sUploadedSig || sDrawnSig)) setMySignature(sigUrl);
      onNotify(res.message);
      setSignModal(null);
      await loadAll(true);
      await onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ثبت امضا ناموفق بود.', 'err');
    } finally {
      setSBusy(false);
      void targetMinute;
    }
  };

  const runSimpleAction = async (fn: () => Promise<{ message?: string }>) => {
    try {
      const res = await fn();
      if (res?.message) onNotify(res.message);
      await loadAll(true);
      await onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'عملیات ناموفق بود.', 'err');
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FileText className="h-5 w-5 text-blue-700" />
            سامانه صورتجلسات، تأیید و امضای اعضا
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            ایجاد صورتجلسه همراه عکس و اقدامات، ارسال به کارتابل اعضا برای امضا، و ذخیره نسخه روی پوشه انتخابی سیستم
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            به‌روزرسانی
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 shadow-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            ایجاد صورتجلسه جدید
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div role="tablist" className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'list', label: 'فهرست صورتجلسات' },
            { id: 'inbox', label: `کارتابل تأیید و امضای من${pendingForMe.length ? ` (${toPersianDigits(pendingForMe.length)})` : ''}` },
            { id: 'actions', label: 'گزارش اقدامات' },
            { id: 'settings', label: 'امضای من و پوشه ذخیره' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              subTab === t.id ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* LIST TAB */}
      {subTab === 'list' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجوی عنوان، شماره یا نام سازنده..."
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg flex-1 min-w-[200px]"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="draft">پیش‌نویس</option>
              <option value="pending_signatures">در انتظار امضا</option>
              <option value="approved">تأیید و امضا شده</option>
              <option value="rejected">نیازمند اصلاح</option>
            </select>
          </div>
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">در حال بارگذاری صورتجلسات...</div>
          ) : filteredList.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              هنوز صورتجلسه‌ای ثبت نشده است. با دکمه «ایجاد صورتجلسه جدید» اولین صورتجلسه را بسازید.
            </div>
          ) : (
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="px-3 py-3 text-right">شماره / عنوان</th>
                    <th className="px-3 py-3 text-center">تاریخ جلسه</th>
                    <th className="px-3 py-3 text-center">اعضا</th>
                    <th className="px-3 py-3 text-center">تأیید شده</th>
                    <th className="px-3 py-3 text-center">وضعیت</th>
                    <th className="px-3 py-3 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredList.map((m) => {
                    const approvedCount = m.members.filter((x) => x.status === 'approved').length;
                    const isOwner = m.created_by_user_id === currentUser.id || currentUser.role === 'admin';
                    const canEdit = isOwner && (m.status === 'draft' || m.status === 'rejected');
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-900">{m.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            شماره {toPersianDigits(m.doc_number)} · تهیه: {m.created_by_name}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">{jalaliOf(m.meeting_date)}</td>
                        <td className="px-3 py-3 text-center">{toPersianDigits(m.members.length)} نفر</td>
                        <td className="px-3 py-3 text-center">
                          <span className="font-bold text-emerald-700">{toPersianDigits(approvedCount)}</span>
                          <span className="text-slate-400"> / {toPersianDigits(m.members.length)}</span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${STATUS_CLASS[m.status]}`}>
                            {STATUS_LABELS[m.status]}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailId(m.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-semibold hover:bg-blue-100 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              مشاهده
                            </button>
                            {m.status === 'pending_signatures' &&
                              m.members.some((mb) => mb.status === 'pending' && isMeMember(mb)) && (
                                <button
                                  type="button"
                                  onClick={() => openSignModal(m.id, 'approve')}
                                  className="px-2.5 py-1.5 rounded-md bg-emerald-700 text-white text-[11px] font-bold hover:bg-emerald-800 cursor-pointer"
                                >
                                  امضا
                                </button>
                              )}
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(m)}
                                  aria-label="ویرایش صورتجلسه"
                                  className="p-1.5 rounded-md text-slate-600 hover:bg-slate-200 cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => runSimpleAction(() => minutesApi.submit(m.id))}
                                  className="p-1.5 rounded-md text-blue-700 hover:bg-blue-50 cursor-pointer"
                                  title="ارسال برای تأیید و امضای اعضا"
                                >
                                  <Send className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {isOwner && (m.status === 'draft' || m.status === 'rejected') && (
                              confirmDeleteId === m.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    void runSimpleAction(() => minutesApi.remove(m.id));
                                  }}
                                  className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  تأیید حذف؟
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(m.id)}
                                  aria-label="حذف صورتجلسه"
                                  className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* INBOX SIGNATURE CARTABLE */}
      {subTab === 'inbox' && (
        <div className="space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-900 leading-6">
            <span className="font-bold">صورتجلساتی که منتظر تأیید و امضای شما هستند:</span> {toPersianDigits(pendingForMe.length)} مورد.
            پس از کلیک روی «تأیید و امضا» امضای شما در بخش امضای اعضا درج خواهد شد و وقتی همه اعضا امضا کنند، صورتجلسه به وضعیت نهایی می‌رود.
          </div>
          {pendingForMe.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              صورتجلسه‌ای در انتظار امضای شما نیست. همه امضاهای شما انجام شده است.
            </div>
          ) : (
            pendingForMe.map((m) => (
              <div key={m.id} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{m.title}</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      شماره {toPersianDigits(m.doc_number)} · تاریخ جلسه: {jalaliOf(m.meeting_date)} ساعت {toPersianDigits(m.meeting_time)} · تهیه‌کننده: {m.created_by_name}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailId(m.id)}
                      className="px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      خواندن متن کامل
                    </button>
                    <button
                      type="button"
                      onClick={() => openSignModal(m.id, 'reject')}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      رد / درخواست اصلاح
                    </button>
                    <button
                      type="button"
                      onClick={() => openSignModal(m.id, 'approve')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      تأیید و امضا
                    </button>
                  </div>
                </div>
                {m.summary && (
                  <div className="text-xs text-slate-700 bg-slate-50 rounded-lg p-3 whitespace-pre-wrap leading-6 max-h-32 overflow-y-auto">
                    {m.summary}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ACTION ITEMS REPORT */}
      {subTab === 'actions' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden space-y-0">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={actStatus}
                onChange={(e) => setActStatus(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="all">همه وضعیت‌های اقدام</option>
                <option value="open">در انتظار اقدام</option>
                <option value="in_progress">در حال انجام</option>
                <option value="done">انجام شده</option>
              </select>
              <select
                value={actWho}
                onChange={(e) => setActWho(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="all">همه مسئولان اقدام</option>
                <option value="mine">اقدامات من</option>
                {directory.map((e) => (
                  <option key={e.emp_id} value={e.emp_id}>{e.name}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await minutesApi.downloadActionReportExcel(
                    allActionRows.map(({ minute, item }) => ({
                      minute_doc: toPersianDigits(minute.doc_number),
                      minute_title: minute.title,
                      title: item.title,
                      assignee_name: item.assignee_name,
                      due_date: item.due_date ? gregorianToJalali(item.due_date) : '',
                      status_label: ACTION_LABELS[item.status] || item.status,
                      note: item.note,
                    }))
                  );
                } catch (e) {
                  onNotify(e instanceof Error ? e.message : 'خروجی اکسل اقدامات ناموفق بود.', 'err');
                }
              }}
              disabled={allActionRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4" />
              خروجی اکسل گزارش اقدامات (.xlsx)
            </button>
          </div>
          {allActionRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">مورد اقدامی مطابق فیلترها یافت نشد.</div>
          ) : (
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="px-3 py-3 text-right">شرح اقدام</th>
                    <th className="px-3 py-3 text-right">صورتجلسه مربوطه</th>
                    <th className="px-3 py-3 text-center">مسئول اقدام</th>
                    <th className="px-3 py-3 text-center">مهلت</th>
                    <th className="px-3 py-3 text-center">وضعیت (قابل تغییر)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allActionRows.map(({ minute, item }) => {
                    const canChange =
                      item.assignee_emp_id === currentUser.emp_id ||
                      minute.created_by_user_id === currentUser.id ||
                      currentUser.role === 'admin';
                    return (
                      <tr key={`${minute.id}-${item.id}`} className="hover:bg-slate-50">
                        <td className="px-3 py-3 font-medium text-slate-900">
                          {item.title}
                          {item.note && <div className="text-[11px] text-slate-500 mt-1">یادداشت: {item.note}</div>}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          <button
                            type="button"
                            onClick={() => setDetailId(minute.id)}
                            className="text-blue-700 hover:underline text-right cursor-pointer"
                          >
                            {minute.title}
                          </button>
                        </td>
                        <td className="px-3 py-3 text-center">{item.assignee_name}</td>
                        <td className="px-3 py-3 text-center tabular-nums">{jalaliOf(item.due_date)}</td>
                        <td className="px-3 py-3 text-center">
                          <select
                            disabled={!canChange}
                            value={item.status}
                            onChange={(e) =>
                              runSimpleAction(() =>
                                minutesApi.updateActionStatus(minute.id, {
                                  action_id: item.id,
                                  status: e.target.value,
                                })
                              )
                            }
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border ${
                              item.status === 'done'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : item.status === 'in_progress'
                                ? 'bg-blue-50 border-blue-200 text-blue-800'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            } ${canChange ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'}`}
                          >
                            <option value="open">در انتظار اقدام</option>
                            <option value="in_progress">در حال انجام</option>
                            <option value="done">انجام شده</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SIGNATURE & FOLDER SETTINGS */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PenTool className="h-4 w-4 text-blue-700" />
              تصویر امضای من (بارگذاری در پروفایل کاربری)
            </h3>
            <p className="text-xs text-slate-500 leading-6">
              این تصویر امضا به‌صورت خودکار روی صورتجلساتی که تأیید می‌کنید قرار می‌گیرد. در صورت آپلود، اندازه آن به‌صورت خودکار برای ذخیره بهینه ریسایز می‌شود.
            </p>
            <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center min-h-[90px]">
              {mySignature ? (
                <img src={mySignature} alt="امضای من" className="max-h-16 max-w-[240px] object-contain" />
              ) : (
                <span className="text-xs text-slate-400">هنوز امضایی بارگذاری نکرده‌اید (در صورت نبود امضا، امضای تایپی خودکار ثبت می‌شود)</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                آپلود تصویر امضا (PNG/JPG)
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      const dataUrl = await resizeSignatureFile(f, 360);
                      const res = await minutesApi.saveMySignature(dataUrl);
                      setMySignature(dataUrl);
                      onNotify(res.message);
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'بارگذاری امضا ناموفق بود.', 'err');
                    }
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setDrawnMasterSig(null);
                  setDrawMasterMode((v) => !v);
                }}
                className="px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
              >
                {drawMasterMode ? 'بستن بوم امضا' : 'امضا با موس (کشیدن دستی)'}
              </button>
              {mySignature && (
                <button
                  type="button"
                  onClick={() =>
                    runSimpleAction(async () => {
                      const r = await minutesApi.saveMySignature('');
                      setMySignature('');
                      return r;
                    })
                  }
                  className="px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 rounded-lg hover:bg-rose-100 cursor-pointer"
                >
                  حذف امضا
                </button>
              )}
            </div>
            {drawMasterMode && (
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <SignaturePad nameHint={currentUser.display_name} onReady={setDrawnMasterSig} />
                <button
                  type="button"
                  disabled={!drawnMasterSig}
                  onClick={async () => {
                    if (!drawnMasterSig) return;
                    try {
                      const r = await minutesApi.saveMySignature(drawnMasterSig);
                      setMySignature(drawnMasterSig);
                      setDrawMasterMode(false);
                      onNotify(r.message);
                    } catch (e) {
                      onNotify(e instanceof Error ? e.message : 'ذخیره امضا ناموفق بود.', 'err');
                    }
                  }}
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  ذخیره این امضا در پروفایل من
                </button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-emerald-700" />
              پوشه ذخیره فایل‌های صورتجلسات روی سیستم
            </h3>
            <p className="text-xs text-slate-500 leading-6">
              هر صورتجلسه به‌صورت خودکار هنگام ذخیره یا امضا به فرمت فایل مستقل HTML (حاوی تمام عکس‌ها و تصاویر امضا که بدون اینترنت هم باز می‌شود) در پوشه‌ای که تعیین می‌کنید ذخیره می‌شود. مسیر می‌تواند در همان رایانه (مثل <span dir="ltr">D:\صورتجلسات</span>) باشد.
            </p>
            <div className="text-[11px] bg-blue-50 border border-blue-200 text-blue-900 rounded-lg p-3 break-all" dir="ltr">
              {exportFolderResolved || exportFolder || 'data/minutes-files'}
            </div>
            <input
              type="text"
              value={folderInput}
              onChange={(e) => setFolderInput(e.target.value)}
              placeholder="مسیر دلخواه پوشه روی سیستم — مثلاً C:\\Users\\roger\\Documents\\صورتجلسات"
              className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-lg"
              dir="ltr"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={savingSettings || !folderInput.trim()}
                onClick={async () => {
                  setSavingSettings(true);
                  try {
                    const r = await minutesApi.saveFolder(folderInput.trim());
                    onNotify(r.message);
                    setFolderInput('');
                    await loadAll(true);
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : 'تنظیم پوشه ناموفق بود.', 'err');
                  } finally {
                    setSavingSettings(false);
                  }
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                ذخیره این مسیر پوشه
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL */}
      {detailMinute && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900">مشاهده صورتجلسه — شماره {toPersianDigits(detailMinute.doc_number)}</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPrintOpen(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  چاپ / PDF روی A4
                </button>
                <button
                  type="button"
                  onClick={() => runSimpleAction(() => minutesApi.exportToFolder(detailMinute.id))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  ذخیره روی پوشه سیستم
                </button>
                <button
                  type="button"
                  onClick={() =>
                    minutesApi.downloadHtml(detailMinute.id).catch((e) => onNotify(e.message || 'دانلود ناموفق بود.', 'err'))
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  دانلود فایل کامل
                </button>
                <button
                  type="button"
                  onClick={() => setDetailId(null)}
                  aria-label="بستن جزئیات صورتجلسه"
                  className="p-1.5 text-slate-500 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{detailMinute.title}</h2>
                  <p className="text-slate-500 mt-1">
                    تاریخ {jalaliOf(detailMinute.meeting_date)} ساعت {toPersianDigits(detailMinute.meeting_time || '—')}
                    {detailMinute.location ? ` · محل: ${detailMinute.location}` : ''} · تهیه‌کننده: {detailMinute.created_by_name}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded border font-bold ${STATUS_CLASS[detailMinute.status]}`}>
                  {STATUS_LABELS[detailMinute.status]}
                </span>
              </div>

              {detailMinute.agenda && (
                <div>
                  <div className="font-bold text-blue-900 mb-1">دستور جلسه / محورهای اصلی</div>
                  <div className="bg-slate-50 p-3 rounded-lg whitespace-pre-wrap leading-6 text-slate-800">{detailMinute.agenda}</div>
                </div>
              )}
              <div>
                <div className="font-bold text-blue-900 mb-1">خلاصه مباحث و مصوبات</div>
                <div className="bg-slate-50 p-3 rounded-lg whitespace-pre-wrap leading-6 text-slate-900 min-h-[60px]">{detailMinute.summary || '—'}</div>
              </div>

              {detailMinute.action_items.length > 0 && (
                <div>
                  <div className="font-bold text-blue-900 mb-2">اقدامات لازم‌الاجرا</div>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-200 p-2 text-right">شرح اقدام</th>
                        <th className="border border-slate-200 p-2 text-center">مسئول</th>
                        <th className="border border-slate-200 p-2 text-center">مهلت</th>
                        <th className="border border-slate-200 p-2 text-center">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailMinute.action_items.map((a) => (
                        <tr key={a.id}>
                          <td className="border border-slate-200 p-2">{a.title}{a.note ? <div className="text-[11px] text-slate-500">{a.note}</div> : null}</td>
                          <td className="border border-slate-200 p-2 text-center">{a.assignee_name}</td>
                          <td className="border border-slate-200 p-2 text-center">{jalaliOf(a.due_date)}</td>
                          <td className="border border-slate-200 p-2 text-center">{ACTION_LABELS[a.status]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <div className="font-bold text-blue-900 mb-2">اعضا و امضاها</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {detailMinute.members.map((mb) => (
                    <div key={mb.id} className="border border-slate-200 rounded-xl p-3 text-center space-y-2 bg-white">
                      <div className="font-bold text-slate-900">{mb.name}</div>
                      <div className="text-[11px] text-slate-500">سمت: {mb.role_title || '—'}</div>
                      <div className="h-14 flex items-center justify-center bg-slate-50 rounded-lg overflow-hidden">
                        {mb.signature_data_url ? (
                          <img src={mb.signature_data_url} alt={`امضای ${mb.name}`} className="max-h-12 max-w-[130px] object-contain" />
                        ) : mb.status === 'approved' ? (
                          <span className="text-blue-700 italic font-semibold text-xs">{mb.name}</span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">منتظر امضا</span>
                        )}
                      </div>
                      <div className={`text-[11px] font-semibold ${mb.status === 'approved' ? 'text-emerald-700' : mb.status === 'rejected' ? 'text-rose-700' : 'text-amber-700'}`}>
                        {mb.status === 'approved' ? 'تأیید و امضا شد' : mb.status === 'rejected' ? 'رد / نیازمند اصلاح' : 'در انتظار امضا'}
                      </div>
                      {mb.comment && <div className="text-[10px] text-slate-600">{mb.comment}</div>}
                      {mb.status === 'pending' && detailMinute.status === 'pending_signatures' && isMeMember(mb) && (
                        <div className="flex gap-1.5 justify-center pt-1">
                          <button
                            type="button"
                            onClick={() => openSignModal(detailMinute.id, 'approve')}
                            className="px-3 py-1.5 rounded bg-emerald-700 text-white font-bold cursor-pointer"
                          >
                            تأیید و امضا
                          </button>
                          <button
                            type="button"
                            onClick={() => openSignModal(detailMinute.id, 'reject')}
                            className="px-3 py-1.5 rounded bg-rose-100 text-rose-800 font-semibold cursor-pointer"
                          >
                            رد
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {detailMinute.photos.length > 0 && (
                <div>
                  <div className="font-bold text-blue-900 mb-2">تصاویر و عکس‌های جلسه ({toPersianDigits(detailMinute.photos.length)})</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {detailMinute.photos.map((p) => (
                      <a key={p.id} href={p.data_url} target="_blank" rel="noreferrer" className="block border border-slate-200 rounded-lg overflow-hidden hover:opacity-90">
                        <img src={p.data_url} alt={p.name} className="w-full h-36 object-cover" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT FORM MODAL */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">
                {editingId ? 'ویرایش صورتجلسه' : 'ایجاد صورتجلسه جدید'}
              </span>
              <button type="button" onClick={() => setFormOpen(false)} className="p-1 text-slate-500 hover:bg-slate-200 rounded-lg cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-6">
                  <label className="block font-semibold text-slate-700 mb-1">عنوان صورتجلسه *</label>
                  <input
                    type="text"
                    value={fTitle}
                    onChange={(e) => setFTitle(e.target.value)}
                    placeholder="مثلاً صورتجلسه شورای مدیریت — اردیبهشت"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-3">
                  <JalaliDatePicker label="تاریخ جلسه" value={fDate} onChange={setFDate} />
                </div>
                <div className="md:col-span-3">
                  <label className="block font-semibold text-slate-700 mb-1">ساعت جلسه</label>
                  <input
                    type="time"
                    value={fTime}
                    onChange={(e) => setFTime(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-6">
                  <label className="block font-semibold text-slate-700 mb-1">محل برگزاری</label>
                  <input
                    type="text"
                    value={fLocation}
                    onChange={(e) => setFLocation(e.target.value)}
                    placeholder="سالن جلسات، دفتر مدیریت..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-6">
                  <label className="block font-semibold text-slate-700 mb-1">تهیه‌کننده</label>
                  <input
                    type="text"
                    value={currentUser.display_name}
                    disabled
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">دستور جلسه / محورهای اصلی</label>
                <textarea
                  rows={2}
                  value={fAgenda}
                  onChange={(e) => setFAgenda(e.target.value)}
                  placeholder="محورهایی که در جلسه بررسی شد..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">خلاصه مباحث و مصوبات جلسه</label>
                <textarea
                  rows={5}
                  value={fSummary}
                  onChange={(e) => setFSummary(e.target.value)}
                  placeholder="شرح کامل مباحث مطرح‌شده، تصمیمات و مصوبات متخذه را بنویسید..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg leading-6"
                />
              </div>

              {/* Members */}
              <div className="p-4 rounded-xl bg-blue-50/40 border border-blue-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-blue-950 flex items-center gap-1.5">
                    <Users className="h-4 w-4" />
                    اعضای حاضر / امضاکنندگان صورتجلسه (سمت‌ها خودکار از پرونده پرسنلی گرفته می‌شوند)
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      addMemberFromDropdown(e.target.value);
                      e.target.value = '';
                    }}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white min-w-[240px]"
                  >
                    <option value="">-- انتخاب عضو از لیست پرسنل برای افزودن --</option>
                    {directory.map((e) => (
                      <option key={e.emp_id} value={e.emp_id}>
                        {e.name} — {e.role_title || 'بدون سمت'} ({toPersianDigits(e.emp_id)})
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-slate-500">اعضای انتخاب‌شده پس از ارسال، صورتجلسه را در «کارتابل امضای من» دریافت می‌کنند.</span>
                </div>
                {fMembers.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50">
                          <th className="px-3 py-2 text-right">نام عضو</th>
                          <th className="px-3 py-2 text-right">سمت (از پرسنل / قابل ویرایش)</th>
                          <th className="px-3 py-2 text-center">حذف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {fMembers.map((m) => (
                          <tr key={m.emp_id}>
                            <td className="px-3 py-2 font-semibold">{m.name}</td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={m.role_title}
                                onChange={(e) =>
                                  setFMembers((prev) =>
                                    prev.map((x) => (x.emp_id === m.emp_id ? { ...x, role_title: e.target.value } : x))
                                  )
                                }
                                className="w-full max-w-xs px-2 py-1 border border-slate-200 rounded"
                              />
                            </td>
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => setFMembers((prev) => prev.filter((x) => x.emp_id !== m.emp_id))}
                                className="text-rose-600 hover:bg-rose-50 p-1 rounded cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Action items */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">گزارش اقدامات و مأموریت‌های ناشی از جلسه</span>
                  <button
                    type="button"
                    onClick={addActionRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-blue-800 bg-blue-100 rounded-lg hover:bg-blue-200 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن اقدام
                  </button>
                </div>
                {fActions.length === 0 ? (
                  <div className="text-[11px] text-slate-500">در صورت تمایل اقدام‌های خاص جلسه و مسئول هر اقدام را اضافه کنید تا در گزارش اقدامات قابل پیگیری باشند.</div>
                ) : (
                  fActions.map((a, idx) => (
                    <div key={a.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="md:col-span-5">
                        <input
                          type="text"
                          value={a.title}
                          onChange={(e) =>
                            setFActions((prev) => prev.map((x) => (x.id === a.id ? { ...x, title: e.target.value } : x)))
                          }
                          placeholder={`شرح اقدام ${idx + 1}...`}
                          className="w-full px-2.5 py-2 border border-slate-200 rounded"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <select
                          value={a.assignee_emp_id || ''}
                          onChange={(e) => {
                            const emp = directory.find((x) => x.emp_id === e.target.value);
                            setFActions((prev) =>
                              prev.map((x) =>
                                x.id === a.id
                                  ? { ...x, assignee_emp_id: emp?.emp_id || '', assignee_name: emp?.name || '' }
                                  : x
                              )
                            );
                          }}
                          className="w-full px-2.5 py-2 border border-slate-200 rounded bg-white"
                        >
                          <option value="">مسئول اقدام...</option>
                          {directory.map((emp) => (
                            <option key={emp.emp_id} value={emp.emp_id}>{emp.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <input
                          type="date"
                          value={a.due_date || ''}
                          onChange={(e) =>
                            setFActions((prev) => prev.map((x) => (x.id === a.id ? { ...x, due_date: e.target.value } : x)))
                          }
                          className="w-full px-2 py-2 border border-slate-200 rounded text-[11px]"
                        />
                      </div>
                      <div className="md:col-span-1 text-center">
                        <button
                          type="button"
                          onClick={() => setFActions((prev) => prev.filter((x) => x.id !== a.id))}
                          className="text-rose-600 p-1 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Photos */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <ImageIcon className="h-4 w-4 text-purple-700" />
                    عکس و تصویر جلسات (ریسایز و بهینه‌سازی خودکار)
                  </span>
                  <label className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg cursor-pointer ${photoBusy ? 'bg-slate-200 text-slate-500' : 'bg-purple-700 text-white hover:bg-purple-800'}`}>
                    <Upload className="h-3.5 w-3.5" />
                    {photoBusy ? 'در حال ریسایز و پردازش...' : 'انتخاب عکس از دستگاه'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={photoBusy}
                      className="hidden"
                      onChange={(e) => {
                        void handlePhotosSelected(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                {fPhotos.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                    {fPhotos.map((p) => (
                      <div key={p.id} className="relative border border-slate-200 rounded-lg overflow-hidden group">
                        <img src={p.data_url} alt={p.name} className="w-full h-24 object-cover" />
                        <button
                          type="button"
                          onClick={() => setFPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                          aria-label="حذف عکس"
                          className="absolute top-1 left-1 p-1 rounded bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">یک نسخه از صورتجلسه همچنین در پوشه ذخیره تعیین‌شده روی سیستم ذخیره می‌شود.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={fBusy}
                  onClick={() => submitForm(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                >
                  ذخیره پیش‌نویس
                </button>
                <button
                  type="button"
                  disabled={fBusy}
                  onClick={() => submitForm(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {fBusy ? 'در حال ذخیره...' : 'ذخیره و ارسال برای امضای اعضا'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SIGN CONFIRM MODAL */}
      {signModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className={`text-sm font-bold ${signModal.decision === 'approve' ? 'text-emerald-800' : 'text-rose-800'}`}>
                {signModal.decision === 'approve' ? 'تأیید و درج امضای شما روی صورتجلسه' : 'رد صورتجلسه و ارسال برای اصلاح'}
              </span>
              <button type="button" onClick={() => setSignModal(null)} className="p-1 text-slate-500 hover:bg-slate-200 rounded cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              {signModal.decision === 'approve' && (
                <>
                  <div className="text-slate-600">امضای شما به شرح زیر درج خواهد شد:</div>
                  <div className="flex items-center justify-center h-24 border border-dashed border-slate-300 rounded-xl bg-slate-50">
                    {sUploadedSig || (sUseDraw && sDrawnSig) || mySignature ? (
                      <img
                        src={sUploadedSig || sDrawnSig || mySignature}
                        alt="پیش‌نمایش امضا"
                        className="max-h-20 max-w-[220px] object-contain"
                      />
                    ) : (
                      <img
                        src={makeTypedSignaturePng(currentUser.display_name)}
                        alt="امضای تایپی"
                        className="max-h-20 max-w-[220px] object-contain"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      انتخاب تصویر امضا
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          try {
                            setSUploadedSig(await resizeSignatureFile(f, 360));
                            setSUseDraw(false);
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : 'خواندن تصویر ناموفق بود.', 'err');
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setSUseDraw((v) => !v)}
                      className="px-3 py-2 font-semibold text-purple-800 bg-purple-50 border border-purple-200 rounded-lg cursor-pointer"
                    >
                      {sUseDraw ? 'بستن امضای دستی' : 'امضا با موس'}
                    </button>
                    {mySignature && !sUploadedSig && !sDrawnSig && (
                      <span className="self-center text-[11px] text-slate-500">(از امضای پیش‌فرض پروفایل شما استفاده می‌شود)</span>
                    )}
                  </div>
                  {sUseDraw && <SignaturePad nameHint={currentUser.display_name} onReady={setSDrawnSig} />}
                  <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sSaveMaster}
                      onChange={(e) => setSSaveMaster(e.target.checked)}
                    />
                    این تصویر امضا در پروفایل من هم ذخیره شود تا دفعات بعد نیازی به انتخاب مجدد نباشد
                  </label>
                </>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">یادداشت / دلیل (اختیاری)</label>
                <textarea
                  rows={2}
                  value={sComment}
                  onChange={(e) => setSComment(e.target.value)}
                  placeholder={signModal.decision === 'reject' ? 'دلیل رد یا موارد نیازمند اصلاح را بنویسید...' : 'نظر خود را در صورت تمایل بنویسید...'}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button type="button" onClick={() => setSignModal(null)} className="px-4 py-2 font-semibold text-slate-600 bg-slate-100 rounded-lg cursor-pointer">
                انصراف
              </button>
              <button
                type="button"
                disabled={sBusy}
                onClick={submitSign}
                className={`px-4 py-2 font-bold text-white rounded-lg disabled:opacity-60 cursor-pointer ${signModal.decision === 'approve' ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-600 hover:bg-rose-700'}`}
              >
                {sBusy ? 'در حال ثبت...' : signModal.decision === 'approve' ? 'ثبت تأیید و امضا' : 'ثبت رد صورتجلسه'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* A4 Print Preview of a Minute */}
      {detailMinute && (
        <A4PrintPreviewModal
          open={printOpen}
          onClose={() => setPrintOpen(false)}
          title={`پیش‌نمایش چاپ صورتجلسه ${toPersianDigits(detailMinute.doc_number)}`}
          orientation={printOrientation}
          onOrientationChange={setPrintOrientation}
        >
          <div dir="rtl" className="space-y-3 text-slate-900">
            <div className="flex items-start justify-between border-b-2 border-slate-800 pb-2">
              <div>
                <div className="text-xs text-slate-600">{companyName}</div>
                <h2 className="text-lg font-bold mt-1">صورتجلسه — {detailMinute.title}</h2>
              </div>
              <div className="text-xs text-left">
                <div>شماره: {toPersianDigits(detailMinute.doc_number)}</div>
                <div>وضعیت: {STATUS_LABELS[detailMinute.status]}</div>
              </div>
            </div>
            <table>
              <tbody>
                <tr>
                  <td className="font-bold bg-slate-100">تاریخ جلسه</td>
                  <td>{jalaliOf(detailMinute.meeting_date)}</td>
                  <td className="font-bold bg-slate-100">ساعت</td>
                  <td>{toPersianDigits(detailMinute.meeting_time || '—')}</td>
                  <td className="font-bold bg-slate-100">محل</td>
                  <td>{detailMinute.location || '—'}</td>
                </tr>
              </tbody>
            </table>
            {detailMinute.agenda && (
              <div>
                <div className="font-bold mb-1">دستور جلسه:</div>
                <div className="whitespace-pre-wrap leading-5">{detailMinute.agenda}</div>
              </div>
            )}
            <div>
              <div className="font-bold mb-1">خلاصه مباحث و مصوبات:</div>
              <div className="border border-slate-300 rounded p-2 whitespace-pre-wrap leading-5 min-h-[50px]">{detailMinute.summary || '—'}</div>
            </div>
            {detailMinute.action_items.length > 0 && (
              <div>
                <div className="font-bold mb-1">اقدامات لازم‌الاجرا:</div>
                <table>
                  <thead>
                    <tr><th>شرح اقدام</th><th>مسئول</th><th>مهلت</th><th>وضعیت</th></tr>
                  </thead>
                  <tbody>
                    {detailMinute.action_items.map((a) => (
                      <tr key={a.id}>
                        <td>{a.title}</td>
                        <td className="text-center">{a.assignee_name}</td>
                        <td className="text-center">{jalaliOf(a.due_date)}</td>
                        <td className="text-center">{ACTION_LABELS[a.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div>
              <div className="font-bold mb-1">اعضا و امضاها:</div>
              <table>
                <thead>
                  <tr><th>نام و نام خانوادگی</th><th>سمت</th><th>وضعیت</th><th>امضا</th></tr>
                </thead>
                <tbody>
                  {detailMinute.members.map((mb) => (
                    <tr key={mb.id}>
                      <td className="font-semibold">{mb.name}</td>
                      <td>{mb.role_title}</td>
                      <td className="text-center">{mb.status === 'approved' ? 'تأیید و امضا' : mb.status === 'rejected' ? 'رد' : 'در انتظار'}</td>
                      <td className="text-center" style={{ height: 44 }}>
                        {mb.signature_data_url ? (
                          <img src={mb.signature_data_url} alt="" style={{ maxHeight: 38, maxWidth: 100, margin: '0 auto', display: 'block' }} />
                        ) : mb.status === 'approved' ? (
                          <span>{mb.name}</span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detailMinute.photos.length > 0 && (
              <div style={{ breakInside: 'avoid' }}>
                <div className="font-bold mb-1">عکس‌های جلسه:</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {detailMinute.photos.map((p) => (
                    <img key={p.id} src={p.data_url} alt={p.name} style={{ width: '31%', maxHeight: 120, objectFit: 'cover', border: '1px solid #cbd5e1' }} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </A4PrintPreviewModal>
      )}

      {mode === 'staff' && null}
    </div>
  );
}
