import { Camera, Trash2, X } from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { Employee, Shift, WorkGroup } from '../lib/types';
import { Avatar } from './Avatar';

interface EmployeeModalProps {
  open: boolean;
  editingEmployee: Employee | null;
  groups: WorkGroup[];
  shifts: Shift[];
  onClose: () => void;
  onSave: (payload: Partial<Employee> & { emp_id: string; name: string }) => Promise<void>;
}

/**
 * Resizes uploaded images to max 320px square JPEG data URL for fast storage & crisp avatars.
 */
function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('فرمت تصویر نامعتبر است'));
      img.onload = () => {
        const size = 320;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const x = (size - w) / 2;
        const y = (size - h) / 2;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, x, y, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function EmployeeModal({
  open,
  editingEmployee,
  groups,
  shifts,
  onClose,
  onSave,
}: EmployeeModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [empId, setEmpId] = useState('');
  const [name, setName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('');
  const [groupId, setGroupId] = useState<number>(groups[0]?.id || 0);
  const [shiftId, setShiftId] = useState<number>(shifts[0]?.id || 0);
  const [photoUrl, setPhotoUrl] = useState('');
  const [messengerChatId, setMessengerChatId] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingEmployee) {
      setEmpId(editingEmployee.emp_id);
      setName(editingEmployee.name);
      setRoleTitle(editingEmployee.role_title || '');
      setPhone(editingEmployee.phone || '');
      setDepartment(editingEmployee.department || '');
      setGroupId(editingEmployee.group_id);
      setShiftId(editingEmployee.shift_id);
      setPhotoUrl(editingEmployee.photo_url || '');
      setMessengerChatId(editingEmployee.messenger_chat_id || '');
      setActive(editingEmployee.active);
    } else {
      const defGroup = groups[0];
      setEmpId('');
      setName('');
      setRoleTitle('');
      setPhone('');
      setDepartment(defGroup?.name || 'عمومی');
      setGroupId(defGroup?.id || 0);
      setShiftId(defGroup?.default_shift_id || shifts[0]?.id || 0);
      setPhotoUrl('');
      setMessengerChatId('');
      setActive(true);
    }
  }, [open, editingEmployee, groups, shifts]);

  if (!open) return null;

  const handleGroupChange = (newGroupId: number) => {
    setGroupId(newGroupId);
    const grp = groups.find((g) => g.id === newGroupId);
    if (grp) {
      if (!editingEmployee) {
        setShiftId(grp.default_shift_id);
        setDepartment(grp.name);
      }
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('لطفاً یک فایل تصویری معتبر (JPG، PNG، WebP) انتخاب کنید.');
      return;
    }
    try {
      setError('');
      const dataUrl = await resizeImageToDataUrl(file);
      setPhotoUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری تصویر');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!empId.trim() || !name.trim()) {
      setError('کد پرسنلی و نام و نام خانوادگی الزامی هستند.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        emp_id: empId.trim(),
        name: name.trim(),
        role_title: roleTitle.trim() || 'پرسنل',
        phone: phone.trim(),
        department: department.trim() || groups.find((g) => g.id === groupId)?.name || 'عمومی',
        group_id: groupId,
        shift_id: shiftId,
        photo_url: photoUrl,
        messenger_chat_id: messengerChatId.trim(),
        active,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات پرسنل');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="employee-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="employee-modal-title" className="text-base font-bold text-slate-900">
            {editingEmployee ? `ویرایش اطلاعات ${editingEmployee.name}` : 'ثبت پرسنل جدید'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Photo upload row */}
          <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
            <Avatar name={name || 'پ'} src={photoUrl} size="xl" />
            <div className="space-y-2">
              <div className="text-sm font-semibold text-slate-900">تصویر پرسنلی</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                  id="employee-photo-input"
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {photoUrl ? 'تغییر عکس' : 'انتخاب عکس'}
                </button>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 rounded-lg hover:bg-rose-100 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف عکس
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500">تصویر به‌صورت خودکار برای نمایش سریع بهینه می‌شود.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="emp-id-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                کد پرسنلی (مطابق دستگاه) *
              </label>
              <input
                id="emp-id-input"
                type="text"
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                disabled={Boolean(editingEmployee)}
                placeholder="مثلاً 107"
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="emp-name-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                نام و نام خانوادگی *
              </label>
              <input
                id="emp-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً امیر حسینی"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="emp-role-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                سمت شغلی
              </label>
              <input
                id="emp-role-input"
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="مثلاً کارشناس فروش"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="emp-phone-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                شماره تماس
              </label>
              <input
                id="emp-phone-input"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09120000000"
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="emp-group-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                گروه کاری
              </label>
              <select
                id="emp-group-select"
                value={groupId}
                onChange={(e) => handleGroupChange(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value={0}>بدون گروه کاری</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="emp-shift-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                شیفت و ساعات کاری
              </label>
              <select
                id="emp-shift-select"
                value={shiftId}
                onChange={(e) => setShiftId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value={0}>شیفت پیش‌فرض (۰۸:۰۰ تا ۱۷:۰۰)</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.start_time} تا {s.end_time})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="emp-dept-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                واحد سازمانی
              </label>
              <input
                id="emp-dept-input"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="مثلاً بازرگانی"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="emp-chatid-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                آیدی شاد (برای اطلاع‌رسانی خودکار)
              </label>
              <input
                id="emp-chatid-input"
                type="text"
                dir="ltr"
                value={messengerChatId}
                onChange={(e) => setMessengerChatId(e.target.value)}
                placeholder="@ali_rezaei"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 text-left"
              />
            </div>

            <div className="sm:col-span-2 flex items-center pt-1">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="text-sm font-medium text-slate-700">پرسنل فعال در محاسبه حضور</span>
              </label>
            </div>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
            >
              {saving ? 'در حال ذخیره...' : editingEmployee ? 'ذخیره تغییرات' : 'ثبت پرسنل'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
