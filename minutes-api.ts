import { downloadAuthenticated, getAuthToken } from './api';
import type { MinuteRecord } from './types';

export interface MinuteDirectoryEmployee {
  emp_id: string;
  name: string;
  role_title: string;
}

export interface MinuteWritePayload {
  title?: string;
  meeting_date?: string;
  meeting_time?: string;
  location?: string;
  agenda?: string;
  summary?: string;
  members?: Array<{ emp_id: string; name?: string; role_title?: string }>;
  action_items?: MinuteRecord['action_items'];
  photos?: MinuteRecord['photos'];
  status?: MinuteRecord['status'];
  submit?: boolean;
}

export interface MinutesListResponse {
  minutes: MinuteRecord[];
  export_folder: string;
  export_folder_resolved: string;
}

async function reqJson<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'خطای ارتباط با سرور');
  }
  return data as T;
}

export const minutesApi = {
  list: () => reqJson<MinutesListResponse>('/api/minutes'),
  directory: () => reqJson<{ employees: MinuteDirectoryEmployee[] }>('/api/minutes/directory'),
  getMySignature: () => reqJson<{ signature_data_url: string }>('/api/my-signature'),
  saveMySignature: (signature_data_url: string) =>
    reqJson<{ ok: boolean; message: string }>('/api/my-signature', 'POST', { signature_data_url }),
  saveFolder: (folder: string) =>
    reqJson<{ ok: boolean; resolved: string; message: string }>('/api/minutes/settings/folder', 'POST', { folder }),
  create: (payload: MinuteWritePayload) =>
    reqJson<{ ok: boolean; minute: MinuteRecord; message: string }>('/api/minutes', 'POST', payload),
  update: (id: string, payload: MinuteWritePayload) =>
    reqJson<{ ok: boolean; minute: MinuteRecord; message: string }>(`/api/minutes/${encodeURIComponent(id)}`, 'PUT', payload),
  submit: (id: string) =>
    reqJson<{ ok: boolean; message: string }>(`/api/minutes/${encodeURIComponent(id)}/submit`, 'POST', {}),
  sign: (id: string, payload: { decision: 'approve' | 'reject'; signature_data_url?: string; comment?: string; save_master_signature?: boolean }) =>
    reqJson<{ ok: boolean; minute: MinuteRecord; message: string }>(`/api/minutes/${encodeURIComponent(id)}/sign`, 'POST', payload),
  updateActionStatus: (id: string, payload: { action_id: string; status: string; note?: string }) =>
    reqJson<{ ok: boolean; minute: MinuteRecord; message: string }>(`/api/minutes/${encodeURIComponent(id)}/action-status`, 'POST', payload),
  remove: (id: string) => reqJson<{ ok: boolean; message: string }>(`/api/minutes/${encodeURIComponent(id)}`, 'DELETE'),
  exportToFolder: (id: string, folder?: string) =>
    reqJson<{ ok: boolean; file_path: string; message: string }>(`/api/minutes/${encodeURIComponent(id)}/export-file`, 'POST', { folder }),
  downloadHtml: (id: string) =>
    downloadAuthenticated(`/api/minutes/${encodeURIComponent(id)}/download`, `Minutes-${id}.html`),
  downloadActionReportExcel: async (rows: Array<{
    minute_doc: string;
    minute_title: string;
    title: string;
    assignee_name: string;
    due_date?: string;
    status_label: string;
    note?: string;
  }>) => {
    // Build real .xlsx on client via dynamically loaded xlsx library
    const mod: any = await import('xlsx');
    const XLSX: any = mod.default && mod.default.utils ? mod.default : mod;
    const data = rows.map((r, i) => ({
      ردیف: i + 1,
      'شماره صورتجلسه': r.minute_doc,
      'عنوان صورتجلسه': r.minute_title,
      'شرح اقدام': r.title,
      'مسئول اقدام': r.assignee_name,
      'مهلت انجام': r.due_date || '—',
      'وضعیت اقدام': r.status_label,
      'یادداشت': r.note || '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 30 }, { wch: 42 }, { wch: 22 }, { wch: 16 }, { wch: 16 }, { wch: 28 }];
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(wb, ws, 'گزارش اقدامات صورتجلسات');
    XLSX.writeFile(wb, `minutes-action-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
  },
};
