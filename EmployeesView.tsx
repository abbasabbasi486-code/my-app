import { Edit3, FileText, Plus, Power, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toPersianDigits } from '../lib/jalali';
import { Employee, Shift, WorkGroup } from '../lib/types';
import { Avatar } from './Avatar';

interface EmployeesViewProps {
  employees: Employee[];
  groups: WorkGroup[];
  shifts: Shift[];
  onAddEmployee: () => void;
  onEditEmployee: (emp: Employee) => void;
  onToggleActive: (emp: Employee) => void;
  onDeleteEmployee: (emp: Employee) => void;
  onViewReport: (empId: string) => void;
}

export function EmployeesView({
  employees,
  groups,
  shifts,
  onAddEmployee,
  onEditEmployee,
  onToggleActive,
  onDeleteEmployee,
  onViewReport,
}: EmployeesViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const shiftMap = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);

  const counts = useMemo(
    () => ({
      all: employees.length,
      active: employees.filter((e) => e.active).length,
      inactive: employees.filter((e) => !e.active).length,
    }),
    [employees]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => {
        if (statusFilter === 'active' && !e.active) return false;
        if (statusFilter === 'inactive' && e.active) return false;
        if (groupFilter !== 'all' && String(e.group_id) !== groupFilter) return false;
        if (q) {
          return (
            e.name.toLowerCase().includes(q) ||
            e.emp_id.toLowerCase().includes(q) ||
            (e.role_title || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.emp_id.localeCompare(b.emp_id, 'en', { numeric: true }));
  }, [employees, statusFilter, groupFilter, search]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              همه ({toPersianDigits(counts.all)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'active'}
              onClick={() => setStatusFilter('active')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === 'active'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              فعال ({toPersianDigits(counts.active)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'inactive'}
              onClick={() => setStatusFilter('inactive')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === 'inactive'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              غیرفعال ({toPersianDigits(counts.inactive)})
            </button>
          </div>

          <select
            aria-label="فیلتر گروه کاری"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">همه گروه‌های کاری</option>
            {groups.map((g) => (
              <option key={g.id} value={String(g.id)}>
                {g.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجوی نام، سمت یا کد..."
              aria-label="جستجوی پرسنل"
              className="pr-8 pl-3 py-1.5 text-xs w-52 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onAddEmployee}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          ثبت پرسنل جدید
        </button>
      </div>

      {/* Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl">
        <div className="overflow-auto max-h-[75vh] table-scroll rounded-xl">
          <table className="w-full min-w-[880px] text-xs border-separate border-spacing-0 table-grid">
            <thead className="sticky-inner-thead">
              <tr className="text-slate-600">
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">پرسنل و عکس</th>
                <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">کد پرسنلی</th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">گروه کاری</th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">شیفت و ساعات کار</th>
                <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">تماس</th>
                <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">وضعیت</th>
                <th className="px-4 py-3 text-center font-semibold whitespace-nowrap">عملیات</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <p className="text-sm text-slate-600 mb-3">پرسنلی با این مشخصات یافت نشد.</p>
                    <button
                      type="button"
                      onClick={onAddEmployee}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      ثبت اولین پرسنل
                    </button>
                  </td>
                </tr>
              ) : (
                filtered.map((emp) => {
                  const grp = groupMap.get(emp.group_id);
                  const sh = shiftMap.get(emp.shift_id);
                  return (
                    <tr key={emp.emp_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <Avatar name={emp.name} src={emp.photo_url} size="md" dimmed={!emp.active} />
                          <div>
                            <div className="font-semibold text-slate-900">{toPersianDigits(emp.name)}</div>
                            <div className="text-[11px] text-slate-500">
                              {emp.role_title || 'پرسنل'} · {emp.department}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center tabular-nums font-medium text-slate-800">
                        {toPersianDigits(emp.emp_id)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-medium text-slate-800">
                        {toPersianDigits(grp?.name || 'بدون گروه')}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-slate-800">{toPersianDigits(sh?.name || '—')}</div>
                        {sh && (
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {toPersianDigits(sh.start_time)} تا {toPersianDigits(sh.end_time)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center tabular-nums text-slate-600">
                        {emp.phone ? toPersianDigits(emp.phone) : '—'}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 border rounded text-[11px] font-medium ${
                            emp.active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-300'
                          }`}
                        >
                          {emp.active ? 'فعال' : 'غیرفعال'}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewReport(emp.emp_id)}
                            aria-label={`گزارش ${emp.name}`}
                            title="گزارش کامل فردی"
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700 transition-colors"
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditEmployee(emp)}
                            aria-label={`ویرایش ${emp.name}`}
                            title="ویرایش و تغییر عکس"
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700 transition-colors"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleActive(emp)}
                            aria-label={`${emp.active ? 'غیرفعال کردن' : 'فعال کردن'} ${emp.name}`}
                            title={emp.active ? 'غیرفعال کردن' : 'فعال‌سازی مجدد'}
                            className={`px-2 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                              emp.active
                                ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                                : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                            {emp.active ? 'غیرفعال' : 'فعال'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEmployee(emp)}
                            aria-label={`حذف ${emp.name}`}
                            title="حذف کامل"
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
