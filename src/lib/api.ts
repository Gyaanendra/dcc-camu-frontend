// API Service Client for Club DCC Camu Backend
// All calls go to same-origin `/api/*` and are proxied to the backend by the
// Next.js rewrite in next.config.mjs. This makes every request first-party:
// no CORS preflights, no third-party cookie blocking between Vercel apps.
const API_BASE = '/api';

const TOKEN_STORAGE_KEY = 'dcc_token';

class ApiClient {
  // Bearer token persisted in localStorage so sessions survive page reloads
  // even when the browser blocks the cross-site httpOnly cookie. The cookie
  // (sent via `credentials: include`) remains a parallel credential.
  private token: string | null = null;
  private hydrated = false;
  private getCache = new Map<string, { data: any; expiry: number }>();
  private inflight = new Map<string, Promise<any>>();
  private static GET_TTL_MS = 45_000; // 45 seconds fresh
  private static CACHE_PREFIX = 'dcc_swr_';

  constructor() {}

  setToken(token: string | null) {
    this.token = token;
    if (typeof window !== 'undefined') {
      try {
        if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
        else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      } catch {
        // Storage unavailable (private mode / quota): in-memory token only.
      }
    }
  }

  getToken(): string | null {
    // Lazily hydrate from localStorage on first access (client-side only —
    // this module also executes during SSR/prerender, where storage is absent).
    if (!this.hydrated) {
      this.hydrated = true;
      if (typeof window !== 'undefined') {
        try {
          this.token = window.localStorage.getItem(TOKEN_STORAGE_KEY);
        } catch {
          // Storage unavailable: keep in-memory token only.
        }
      }
    }
    return this.token;
  }

  private readStorageCache(key: string): { data: any; expiry: number } | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem(ApiClient.CACHE_PREFIX + key);
      if (raw) return JSON.parse(raw);
    } catch {
      // Ignore storage read error
    }
    return null;
  }

  private writeStorageCache(key: string, value: { data: any; expiry: number }) {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(ApiClient.CACHE_PREFIX + key, JSON.stringify(value));
    } catch {
      // Ignore quota exceeded
    }
  }

  private clearStorageCache() {
    if (typeof window === 'undefined') return;
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k?.startsWith(ApiClient.CACHE_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach(k => window.sessionStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }

  private async request(endpoint: string, options: RequestInit = {}) {
    if (options.method !== undefined && options.method !== 'GET') {
      this.getCache.clear();
      this.clearStorageCache();
      this.inflight.clear();
    }
    const token = this.getToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const url = `${API_BASE}${endpoint}`;

    try {
      const response = await fetch(url, {
        ...options,
        credentials: 'include',
        headers,
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || data.message || `Request failed with status ${response.status}`);
      }

      return data;
    } catch (error: any) {
      const isExpectedAuthCheck =
        endpoint === '/auth/me' &&
        (error.message?.includes('No token provided') || error.message?.includes('Authentication required'));
      if (!isExpectedAuthCheck) {
        console.error(`[API Error] ${options.method || 'GET'} ${url}:`, error.message);
      }
      throw error;
    }
  }

  private cachedGet(endpoint: string) {
    const key = `GET ${endpoint}`;
    const now = Date.now();

    // 1. Check in-memory cache
    let cached = this.getCache.get(key);

    // 2. Check sessionStorage if memory cache missed
    if (!cached) {
      cached = this.readStorageCache(key) || undefined;
      if (cached) {
        this.getCache.set(key, cached);
      }
    }

    // If cache is fresh, return immediately (0ms response)
    if (cached && now < cached.expiry) {
      return Promise.resolve(cached.data);
    }

    // Deduplicate in-flight requests for the same endpoint
    const ongoing = this.inflight.get(key);
    if (ongoing) return ongoing;

    const promise = this.request(endpoint).then((data) => {
      const entry = { data, expiry: Date.now() + ApiClient.GET_TTL_MS };
      this.getCache.set(key, entry);
      this.writeStorageCache(key, entry);
      this.inflight.delete(key);
      return data;
    }).catch((err) => {
      this.inflight.delete(key);
      // Fallback to stale cached data if network times out
      if (cached?.data) return cached.data;
      throw err;
    });

    this.inflight.set(key, promise);

    // Stale-While-Revalidate: If we have cached data (even if slightly stale),
    // return it immediately to avoid UI loading skeletons while revalidating in background!
    if (cached?.data && (now - cached.expiry < 10 * 60 * 1000)) {
      return Promise.resolve(cached.data);
    }

    return promise;
  }

  // Auth Endpoints (cached GETs: 30s TTL + in-flight dedup; writes clear cache in request())
  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const data = await this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: normalizedEmail, password }),
    });
    if (data.token) this.setToken(data.token);
    return data;
  }

  async register(userData: {
    name: string;
    email: string;
    password: string;
    rollNumber: string;
    position?: string;
    teamId?: string;
  }) {
    const normalizedUserData = {
      ...userData,
      email: userData.email.trim().toLowerCase(),
    };
    const data = await this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(normalizedUserData),
    });
    if (data.token) this.setToken(data.token);
    return data;
  }

  async getMe() {
    return this.cachedGet('/auth/me');
  }

  async logout() {
    try {
      await this.request('/auth/logout', { method: 'POST' });
    } finally {
      this.setToken(null);
    }
  }

  async updateProfile(profileData: { position?: string; name?: string }) {
    // Disabled: backend returns 403 — self-editing is turned off. Kept for backwards compat.
    return this.request('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(profileData),
    });
  }

  // Attendance Endpoints
  async scanQrPayload(payload: {
    qrCodeToken?: string;
    memberRollNumber?: string;
    sessionId?: string;
  }) {
    return this.request('/attendance/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getMyStats() {
    return this.cachedGet('/attendance/my-stats');
  }

  // Admin: Manually mark a member present/late/absent/not in club/joined later for a session
  async manualAttendance(payload: {
    sessionId: string;
    userId: string;
    action: 'mark_present' | 'mark_late' | 'mark_absent' | 'mark_not_in_club' | 'mark_joined_later';
  }) {
    return this.request('/attendance/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Heads & Sub-Heads: Team-scoped attendance report
  async getMyTeamReport(teamId?: string) {
    const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
    return this.request(`/attendance/my-team-report${query}`);
  }

  async downloadMyTeamReportCsv(teamId?: string, defaultFilename = 'team_attendance_report.csv') {
    const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
    return this.downloadCsv(`/attendance/my-team-report/export/csv${query}`, defaultFilename);
  }

  async getAdminAnalytics() {
    return this.cachedGet('/attendance/admin-analytics');
  }

  // Admin: Full attendance matrix (members × sessions)
  async getAttendanceSheet() {
    return this.cachedGet('/attendance/sheet');
  }

  // Sessions Endpoints
  async getSessions() {
    return this.cachedGet('/sessions');
  }

  async getSession(id: string) {
    return this.cachedGet(`/sessions/${id}`);
  }

  async createSession(sessionData: {
    title: string;
    type?: string;
    description?: string;
    teamId?: string | null;
    targetAudience?: 'all' | 'heads_only' | 'teams_only';
    targetTeamIds?: string[];
    targetYears?: string[];
    location?: string;
    durationMinutes?: string;
  }) {
    return this.request('/sessions', {
      method: 'POST',
      body: JSON.stringify(sessionData),
    });
  }

  // Close or Re-activate Live Session QR
  async updateSessionStatus(sessionId: string, status: { isActive: boolean | string }) {
    return this.request(`/sessions/${sessionId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(status),
    });
  }

  // Teams & Users
  async getTeams() {
    return this.cachedGet('/teams');
  }

  async createTeam(teamData: { name: string; code: string; description?: string; color?: string }) {
    return this.request('/teams', {
      method: 'POST',
      body: JSON.stringify(teamData),
    });
  }

  async updateTeam(teamId: string, teamData: { name?: string; code?: string; description?: string; color?: string }) {
    return this.request(`/teams/${teamId}`, {
      method: 'PATCH',
      body: JSON.stringify(teamData),
    });
  }

  async deleteTeam(teamId: string) {
    return this.request(`/teams/${teamId}`, {
      method: 'DELETE',
    });
  }

  async getUsers() {
    return this.cachedGet('/users');
  }

  // Admin: Create a new member directly
  async createMember(memberData: {
    name: string;
    email: string;
    password: string;
    rollNumber: string;
    position?: string;
    teamId?: string | null;
    role?: string;
    avatarUrl?: string;
  }) {
    return this.request('/users', {
      method: 'POST',
      body: JSON.stringify(memberData),
    });
  }

  async updateUser(userId: string, userData: { role?: string; position?: string; teamId?: string | null; name?: string; email?: string; rollNumber?: string; password?: string; avatarUrl?: string }) {
    return this.request(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(userData),
    });
  }

  async updateUserRole(userId: string, roleData: { role: string; position?: string; teamId?: string | null; name?: string }) {
    return this.request(`/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify(roleData),
    });
  }

  // Admin: Re-roll a single member's Notionist avatar
  async rerollMemberAvatar(userId: string, gender?: 'male' | 'female') {
    return this.request(`/users/${userId}/reroll-avatar`, {
      method: 'POST',
      body: JSON.stringify({ gender }),
    });
  }

  // Admin: Bulk randomize Notionist avatars for all members
  async randomizeAllAvatars(forceAll = false) {
    return this.request('/users/randomize-avatars', {
      method: 'POST',
      body: JSON.stringify({ forceAll }),
    });
  }

  async deleteUser(userId: string) {
    return this.request(`/users/${userId}`, {
      method: 'DELETE',
    });
  }

  // On Duty (OD) Endpoints
  async submitOD(odData: {
    date: string;
    reason: string;
    sessionId?: string | null;
    lectures: Array<{
      timeSlot: string;
      subjectName: string;
      subjectCode: string;
      classType: 'lecture' | 'practical' | 'tutorial';
      facultyName: string;
      room?: string;
      remarks?: string;
    }>;
  }) {
    return this.request('/od', {
      method: 'POST',
      body: JSON.stringify(odData),
    });
  }

  async getMyODs() {
    return this.cachedGet('/od/my');
  }

  async getAdminODs() {
    return this.cachedGet('/od');
  }

  async updateODStatus(id: string, data: { status: 'approved' | 'rejected'; adminNotes?: string }) {
    return this.request(`/od/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteOD(id: string) {
    return this.request(`/od/${id}`, {
      method: 'DELETE',
    });
  }

  // Database Explorer (Admin Only)
  async getDatabaseTables() {
    return this.request('/database/tables');
  }

  async getTableRows(table: string, params?: { page?: number; limit?: number; search?: string; sort?: string; order?: 'asc' | 'desc' }) {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.search) qs.set('search', params.search);
    if (params?.sort) qs.set('sort', params.sort);
    if (params?.order) qs.set('order', params.order);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/database/tables/${table}${query}`);
  }

  async updateTableRow(table: string, id: string, data: Record<string, any>) {
    return this.request(`/database/tables/${table}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteTableRow(table: string, id: string) {
    return this.request(`/database/tables/${table}/${id}`, {
      method: 'DELETE',
    });
  }

  // CSV Export Download Helper
  async downloadCsv(path: string, defaultFilename: string) {
    const token = this.getToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Export failed' }));
      throw new Error(err.error || 'Failed to download CSV');
    }

    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition');
    let filename = defaultFilename;
    if (disposition && disposition.includes('filename=')) {
      const match = disposition.match(/filename="?([^"]+)"?/);
      if (match && match[1]) filename = match[1];
    }

    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  }

  // Micro Management & Summit Endpoints
  async getMicroEvents() {
    return this.request('/micro/events');
  }

  async getMicroEvent(eventId: string) {
    return this.request(`/micro/events/${eventId}`);
  }

  async createMicroEvent(data: { title: string; code: string; description?: string; startDate?: string; endDate?: string; status?: string }) {
    return this.request('/micro/events', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMicroEvent(eventId: string, data: Partial<{ title: string; code: string; description?: string; startDate?: string; endDate?: string; status?: string }>) {
    return this.request(`/micro/events/${eventId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteMicroEvent(eventId: string) {
    return this.request(`/micro/events/${eventId}`, {
      method: 'DELETE',
    });
  }

  async createMicroSession(eventId: string, data: { title: string; location?: string; startTime: string; endTime: string; isActive?: boolean }) {
    return this.request(`/micro/events/${eventId}/sessions`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMicroSession(sessionId: string, data: Partial<{ title: string; location?: string; startTime: string; endTime: string; isActive?: boolean }>) {
    return this.request(`/micro/sessions/${sessionId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteMicroSession(sessionId: string) {
    return this.request(`/micro/sessions/${sessionId}`, {
      method: 'DELETE',
    });
  }

  async getMicroTeams(eventId: string) {
    return this.request(`/micro/events/${eventId}/teams`);
  }

  async createMicroTeam(eventId: string, data: { name: string; code: string; leaderId?: string | null; isLeadershipManaged?: boolean; description?: string; memberIds?: string[]; sessionIds?: string[] }) {
    return this.request(`/micro/events/${eventId}/teams`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMicroTeam(teamId: string, data: Partial<{ name: string; code: string; leaderId?: string | null; isLeadershipManaged?: boolean; description?: string }>) {
    return this.request(`/micro/teams/${teamId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteMicroTeam(teamId: string) {
    return this.request(`/micro/teams/${teamId}`, {
      method: 'DELETE',
    });
  }

  async addMicroTeamMembers(teamId: string, members: Array<{ userId: string; roleInTeam?: 'leader' | 'member' | 'volunteer' }>) {
    return this.request(`/micro/teams/${teamId}/members`, {
      method: 'POST',
      body: JSON.stringify({ members }),
    });
  }

  async removeMicroTeamMember(teamId: string, userId: string) {
    return this.request(`/micro/teams/${teamId}/members/${userId}`, {
      method: 'DELETE',
    });
  }

  async assignMicroTeamSessions(teamId: string, sessionIds: string[]) {
    return this.request(`/micro/teams/${teamId}/sessions`, {
      method: 'POST',
      body: JSON.stringify({ sessionIds }),
    });
  }

  async autoDistributeMicroTeams(eventId: string, options?: { teamPrefix?: string; teamSize?: number; userIds?: string[] }) {
    return this.request(`/micro/events/${eventId}/auto-distribute`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    });
  }

  // POC & Leadership Check-in
  async getMyMicroTeams(params?: { eventId?: string; sessionId?: string }) {
    const qs = new URLSearchParams();
    if (params?.eventId) qs.set('eventId', params.eventId);
    if (params?.sessionId) qs.set('sessionId', params.sessionId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/micro/my-teams${query}`);
  }

  async submitMicroAttendanceBatch(data: {
    sessionId: string;
    microTeamId: string;
    records: Array<{ userId: string; status: 'present' | 'late' | 'absent' | 'excused'; notes?: string }>;
  }) {
    return this.request('/micro/attendance/batch', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Leadership Dashboard & Reports
  async getMicroDashboard(eventId: string) {
    return this.request(`/micro/events/${eventId}/dashboard`);
  }

  async downloadMicroAttendanceCsv(eventId: string, defaultFilename = 'micro_attendance.csv') {
    return this.downloadCsv(`/micro/events/${eventId}/export/csv`, defaultFilename);
  }
}

export const api = new ApiClient();
