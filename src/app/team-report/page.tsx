'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Navbar } from '@/components/layout/Navbar';
import { Sidebar } from '@/components/layout/Sidebar';
import { PageHeader } from '@/components/layout/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { MemberAvatar } from '@/components/ui/member-avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  BarChart3,
  Users,
  CalendarCheck,
  Clock,
  AlertTriangle,
  Download,
  RefreshCw,
  Search,
  ShieldAlert,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Award,
  MapPin,
} from 'lucide-react';

interface TeamOption {
  id: string;
  name: string;
  code: string;
  color?: string | null;
}

interface TeamReportMember {
  id: string;
  name: string;
  email: string;
  rollNumber: string;
  academicYear: string;
  position: string;
  role: string;
  isHead: boolean;
  isExempt: boolean;
  avatarUrl?: string | null;
  attended: number;
  onTimeCount: number;
  lateCount: number;
  absentCount: number;
  eligibleSessions: number;
  attendancePercentage: number;
  punctualityRate: number;
  isAtRisk: boolean;
}

interface TeamReportSession {
  id: string;
  title: string;
  type: string;
  location?: string | null;
  startTime: string;
  targetAudience: string;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  eligibleCount: number;
  attendanceRate: number;
}

interface TeamReportResponse {
  team: {
    id: string;
    name: string;
    code: string;
    color?: string | null;
    description?: string | null;
  } | null;
  summary: {
    totalMembers: number;
    headsCount: number;
    totalSessions: number;
    overallAttendanceRate: number;
    punctualityRate: number;
    totalAttended: number;
    totalPossible: number;
    totalOnTime: number;
    totalLate: number;
    totalAbsent: number;
    atRiskCount: number;
  } | null;
  sessions: TeamReportSession[];
  members: TeamReportMember[];
  availableTeams?: TeamOption[];
}

export default function TeamReportPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canView = Boolean(user?.isHead || isAdmin);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [data, setData] = useState<TeamReportResponse | null>(null);

  const [activeTab, setActiveTab] = useState<'members' | 'sessions'>('members');
  const [searchQuery, setSearchQuery] = useState('');
  const [standingFilter, setStandingFilter] = useState<'ALL' | 'at_risk' | 'excellent' | 'heads'>('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');

  const loadReport = async (teamIdOverride?: string) => {
    if (!canView) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res: TeamReportResponse = await api.getMyTeamReport(teamIdOverride || selectedTeamId || undefined);
      setData(res);
      if (!selectedTeamId && res.team?.id) {
        setSelectedTeamId(res.team.id);
      }
    } catch (err: any) {
      console.error('Failed to load team report:', err);
      toast.error(err.message || 'Failed to load team attendance report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadReport();
    }
  }, [user?.id, user?.isHead, user?.role]);

  const handleTeamChange = (nextTeamId: string) => {
    setSelectedTeamId(nextTeamId);
    loadReport(nextTeamId);
  };

  const handleExportCsv = async () => {
    if (!data?.team) return;
    try {
      setExporting(true);
      await api.downloadMyTeamReportCsv(
        data.team.id,
        `${data.team.code.toLowerCase()}_attendance_report.csv`
      );
      toast.success('Team attendance report downloaded');
    } catch (err: any) {
      toast.error(err.message || 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    data?.members?.forEach((m) => {
      if (m.academicYear) years.add(m.academicYear);
    });
    return Array.from(years).sort();
  }, [data?.members]);

  const filteredMembers = useMemo(() => {
    if (!data?.members) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.members.filter((m) => {
      if (yearFilter !== 'ALL' && m.academicYear !== yearFilter) return false;
      if (standingFilter === 'at_risk' && !m.isAtRisk) return false;
      if (standingFilter === 'excellent' && (m.isExempt || m.attendancePercentage < 90)) return false;
      if (standingFilter === 'heads' && !m.isHead) return false;
      if (q) {
        const hay = `${m.name} ${m.rollNumber} ${m.position} ${m.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.members, searchQuery, standingFilter, yearFilter]);

  const getRateColor = (rate: number) => {
    if (rate >= 75) return 'text-emerald-600 dark:text-emerald-400';
    if (rate >= 50) return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
  };

  const getRateBadge = (rate: number) => {
    if (rate >= 75) return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    if (rate >= 50) return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
    return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
  };

  return (
    <ProtectedRoute>
      <div className="min-h-screen flex flex-col bg-background text-foreground transition-colors">
        <Navbar crumbs={[{ label: 'Team Report' }]} />
        <div className="flex flex-1 items-start">
          <Sidebar />

          <main className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 w-full max-w-[99%] 2xl:max-w-7xl mx-auto space-y-6">
            {!canView ? (
              <Card className="max-w-md mx-auto mt-12 p-8 text-center space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive border border-destructive/30">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-bold text-foreground">Heads & Sub-Heads Only</h2>
                <p className="text-sm text-muted-foreground">
                  Team attendance reports are restricted to Team Heads, Sub-Heads, Leads, and Club Admins.
                </p>
                <Button asChild>
                  <Link href="/dashboard">
                    <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                    Back to Dashboard
                  </Link>
                </Button>
              </Card>
            ) : (
              <>
                <PageHeader
                  icon={BarChart3}
                  crumbs={[{ label: 'Leadership' }, { label: 'Team Attendance Report' }]}
                  title={data?.team ? `${data.team.name} — Attendance Report` : 'Team Attendance Report'}
                  description="Overall team attendance percentage, member-by-member breakdown, and session history for your wing."
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      {isAdmin && data?.availableTeams && data.availableTeams.length > 0 && (
                        <select
                          value={selectedTeamId}
                          onChange={(e) => handleTeamChange(e.target.value)}
                          className="h-9 bg-card border border-border rounded-lg px-3 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent"
                        >
                          {data.availableTeams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.code})
                            </option>
                          ))}
                        </select>
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => loadReport()}
                        disabled={loading}
                        className="h-9 gap-1.5 text-xs"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        Refresh
                      </Button>

                      <Button
                        size="sm"
                        onClick={handleExportCsv}
                        disabled={exporting || !data?.team}
                        className="h-9 gap-1.5 text-xs font-semibold bg-accent hover:bg-accent/90 text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {exporting ? 'Exporting...' : 'Export CSV'}
                      </Button>
                    </div>
                  }
                />

                {loading && !data ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center">
                    <RefreshCw className="w-8 h-8 animate-spin text-accent mb-3" />
                    <p className="text-sm text-muted-foreground">Calculating team attendance metrics...</p>
                  </div>
                ) : !data?.team || !data?.summary ? (
                  <Card className="p-8 text-center space-y-2">
                    <Users className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
                    <h3 className="text-base font-semibold">No Team Assigned</h3>
                    <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
                      Your account is not currently assigned to a specific wing/team. Contact a DCC Admin to link your profile to your team.
                    </p>
                  </Card>
                ) : (
                  <div className="space-y-6">
                    {/* Summary KPI Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <Card className="p-4 sm:p-5 border-border/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Overall Team Attendance
                          </span>
                          <Award className="w-4 h-4 text-accent" />
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className={`text-3xl font-bold tabular-nums ${getRateColor(data.summary.overallAttendanceRate)}`}>
                            {data.summary.overallAttendanceRate}%
                          </span>
                          <span className="text-xs text-muted-foreground font-mono">
                            ({data.summary.totalAttended}/{data.summary.totalPossible})
                          </span>
                        </div>
                        <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              data.summary.overallAttendanceRate >= 75
                                ? 'bg-emerald-500'
                                : data.summary.overallAttendanceRate >= 50
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${data.summary.overallAttendanceRate}%` }}
                          />
                        </div>
                      </Card>

                      <Card className="p-4 sm:p-5 border-border/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Team Members
                          </span>
                          <Users className="w-4 h-4 text-primary" />
                        </div>
                        <div className="text-3xl font-bold tabular-nums text-foreground">
                          {data.summary.totalMembers}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {data.summary.headsCount} Heads/Sub-Heads · {data.summary.totalSessions} tracked sessions
                        </p>
                      </Card>

                      <Card className="p-4 sm:p-5 border-border/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Punctuality Rate
                          </span>
                          <Clock className="w-4 h-4 text-amber-500" />
                        </div>
                        <div className="text-3xl font-bold tabular-nums text-foreground">
                          {data.summary.punctualityRate}%
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {data.summary.totalOnTime} on-time · {data.summary.totalLate} late check-ins
                        </p>
                      </Card>

                      <Card className="p-4 sm:p-5 border-border/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            At-Risk (&lt;75%)
                          </span>
                          <AlertTriangle className="w-4 h-4 text-rose-500" />
                        </div>
                        <div className={`text-3xl font-bold tabular-nums ${data.summary.atRiskCount > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                          {data.summary.atRiskCount}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {data.summary.totalAbsent} total unexcused absences
                        </p>
                      </Card>
                    </div>

                    {/* Tab Switcher + Filters */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="inline-flex rounded-xl border border-border bg-card p-1 gap-1 self-start">
                        <button
                          type="button"
                          onClick={() => setActiveTab('members')}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                            activeTab === 'members'
                              ? 'bg-accent text-white shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5" />
                          Members ({data.members.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('sessions')}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                            activeTab === 'sessions'
                              ? 'bg-accent text-white shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <CalendarCheck className="w-3.5 h-3.5" />
                          Sessions ({data.sessions.length})
                        </button>
                      </div>

                      {activeTab === 'members' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              placeholder="Search member or roll no..."
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              className="h-8 bg-card border border-border rounded-lg pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-accent w-48 sm:w-56"
                            />
                          </div>

                          <select
                            value={yearFilter}
                            onChange={(e) => setYearFilter(e.target.value)}
                            className="h-8 bg-card border border-border rounded-lg px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-accent"
                          >
                            <option value="ALL">All Years</option>
                            {availableYears.map((y) => (
                              <option key={y} value={y}>
                                {y}
                              </option>
                            ))}
                          </select>

                          <select
                            value={standingFilter}
                            onChange={(e) => setStandingFilter(e.target.value as any)}
                            className="h-8 bg-card border border-border rounded-lg px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-accent"
                          >
                            <option value="ALL">All Standing</option>
                            <option value="at_risk">At Risk (&lt;75%)</option>
                            <option value="excellent">Excellent (&ge;90%)</option>
                            <option value="heads">Heads &amp; Sub-Heads</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {/* Tab 1: Member-wise Report */}
                    {activeTab === 'members' && (
                      <Card className="border-border/80 overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-muted/50 text-muted-foreground uppercase tracking-wider text-[10px] border-b border-border">
                              <tr>
                                <th className="px-4 py-3">Member</th>
                                <th className="px-3 py-3">Year</th>
                                <th className="px-3 py-3">Position</th>
                                <th className="px-3 py-3 text-center">Attended / Eligible</th>
                                <th className="px-3 py-3 text-center">On Time / Late / Absent</th>
                                <th className="px-3 py-3 text-center">Punctuality</th>
                                <th className="px-4 py-3 text-right">Attendance %</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                              {filteredMembers.map((m) => (
                                <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                                  <td className="px-4 py-3">
                                    <div className="flex items-center gap-2.5">
                                      <MemberAvatar src={m.avatarUrl} name={m.name} className="w-8 h-8 border border-border" />
                                      <div>
                                        <div className="font-semibold text-foreground flex items-center gap-1.5">
                                          <span>{m.name}</span>
                                          {m.isHead && (
                                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-accent/40 text-accent bg-accent/5">
                                              Head
                                            </Badge>
                                          )}
                                          {m.isAtRisk && (
                                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-rose-500/40 text-rose-500 bg-rose-500/10">
                                              At Risk
                                            </Badge>
                                          )}
                                        </div>
                                        <div className="text-[11px] font-mono text-muted-foreground">{m.rollNumber}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-3 py-3 font-mono text-muted-foreground">{m.academicYear}</td>
                                  <td className="px-3 py-3 text-foreground">{m.position}</td>
                                  <td className="px-3 py-3 text-center font-mono">
                                    {m.isExempt ? (
                                      <span className="text-amber-500">Exempt</span>
                                    ) : (
                                      <span>
                                        <strong className="text-foreground">{m.attended}</strong> / {m.eligibleSessions}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-3 text-center font-mono">
                                    <span className="text-emerald-500">{m.onTimeCount}</span>
                                    {' / '}
                                    <span className="text-amber-500">{m.lateCount}</span>
                                    {' / '}
                                    <span className="text-rose-500">{m.absentCount}</span>
                                  </td>
                                  <td className="px-3 py-3 text-center font-mono text-muted-foreground">
                                    {m.punctualityRate}%
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    {m.isExempt ? (
                                      <Badge variant="outline" className="text-[11px] font-mono bg-amber-500/10 text-amber-500 border-amber-500/20">
                                        Exempt
                                      </Badge>
                                    ) : (
                                      <Badge variant="outline" className={`text-xs font-bold font-mono ${getRateBadge(m.attendancePercentage)}`}>
                                        {m.attendancePercentage}%
                                      </Badge>
                                    )}
                                  </td>
                                </tr>
                              ))}

                              {filteredMembers.length === 0 && (
                                <tr>
                                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                                    No team members match the current filters.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </Card>
                    )}

                    {/* Tab 2: Session-wise Breakdown */}
                    {activeTab === 'sessions' && (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {data.sessions.map((s) => (
                          <Card key={s.id} className="p-4 border-border/80 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h4 className="text-sm font-bold text-foreground">{s.title}</h4>
                                <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-1">
                                  <span>{new Date(s.startTime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                                  {s.location && (
                                    <>
                                      <span>·</span>
                                      <span className="flex items-center gap-1">
                                        <MapPin className="w-3 h-3" /> {s.location}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <Badge variant="outline" className={`text-xs font-bold font-mono shrink-0 ${getRateBadge(s.attendanceRate)}`}>
                                {s.attendanceRate}%
                              </Badge>
                            </div>

                            <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                              <div
                                className={`h-full ${
                                  s.attendanceRate >= 75
                                    ? 'bg-emerald-500'
                                    : s.attendanceRate >= 50
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                                }`}
                                style={{ width: `${s.attendanceRate}%` }}
                              />
                            </div>

                            <div className="flex items-center justify-between text-[11px] font-mono pt-1 border-t border-border/50">
                              <span className="flex items-center gap-1 text-emerald-500">
                                <CheckCircle2 className="w-3 h-3" /> {s.presentCount} Present
                              </span>
                              <span className="flex items-center gap-1 text-amber-500">
                                <Clock className="w-3 h-3" /> {s.lateCount} Late
                              </span>
                              <span className="flex items-center gap-1 text-rose-500">
                                <XCircle className="w-3 h-3" /> {s.absentCount} Absent
                              </span>
                            </div>
                          </Card>
                        ))}

                        {data.sessions.length === 0 && (
                          <Card className="col-span-full p-8 text-center text-xs text-muted-foreground">
                            No sessions recorded for this team yet.
                          </Card>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
