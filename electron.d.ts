export interface ShadLoginState {
  ready: boolean;
  loggedIn: boolean;
  looksLikeLogin?: boolean;
  hasSearch?: boolean;
  url?: string;
  title?: string;
  mode?: 'hidden' | 'docked' | 'popout';
  queueRunning?: boolean;
}

export interface ShadQueueItem {
  emp_id: string;
  emp_name: string;
  phone?: string;
  chat_id?: string;
  target_type?: 'user' | 'group';
  group_name?: string;
  date: string;
  status: string;
  message: string;
  send_mode?: 'message' | 'excel' | 'both';
  file_base64?: string;
  file_name?: string;
  file_caption?: string;
}

export interface ShadQueueResultItem {
  emp_id: string;
  emp_name: string;
  date: string;
  status: string;
  chat_id: string;
  message: string;
  ok: boolean;
  detail: string;
  stage?: string;
}

export interface ShadProgressEvent {
  phase: 'searching' | 'item_done' | 'stopped' | 'finished';
  index?: number;
  total: number;
  emp_id?: string;
  emp_name?: string;
  chat_id?: string;
  message?: string;
  result?: ShadQueueResultItem;
  results?: ShadQueueResultItem[];
}

export interface ElectronAPI {
  isElectron: boolean;
  setShadViewBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<{ ok: boolean; mode?: string }>;
  hideShadView: () => Promise<{ ok: boolean }>;
  reloadShadView: () => Promise<{ ok: boolean }>;
  openShadHome: () => Promise<{ ok: boolean }>;
  toggleShadPopout: () => Promise<{ ok: boolean; mode: string }>;
  checkShadLogin: () => Promise<ShadLoginState>;
  clearShadSession: () => Promise<{ ok: boolean }>;
  startShadQueue: (payload: { items: ShadQueueItem[]; dryRun?: boolean; delayMs?: number }) => Promise<{ ok: boolean; error?: string; results?: ShadQueueResultItem[] }>;
  stopShadQueue: () => Promise<{ ok: boolean }>;
  sendInOpenChat: (payload: { message: string; dryRun?: boolean }) => Promise<{ ok: boolean; detail: string }>;
  sendFileInOpenChat: (payload: {
    message?: string;
    file_base64?: string;
    file_name?: string;
    file_caption?: string;
    send_mode?: 'message' | 'excel' | 'both';
    dryRun?: boolean;
  }) => Promise<{ ok: boolean; detail: string }>;
  onShadProgress: (callback: (data: ShadProgressEvent) => void) => () => void;
  onShadState: (callback: (data: ShadLoginState) => void) => () => void;
  getAppInfo: () => Promise<{
    isElectron: boolean;
    version: string;
    platform: string;
    isPackaged: boolean;
    autoStart: boolean;
    userDataDir: string;
  }>;
  setAutoStart: (enabled: boolean) => Promise<{ ok: boolean; autoStart: boolean; detail: string }>;
  saveAndExit: () => Promise<{ ok: boolean }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
