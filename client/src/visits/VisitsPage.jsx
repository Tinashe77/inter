import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Clock3, Filter, History, Loader2, MapPin, MessageCircle, RefreshCw, RotateCcw, Search, Send, ShieldCheck, X, XCircle } from 'lucide-react';
import { http } from '../api/http.js';
import { useAuthStore } from '../auth/authStore.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function VisitsPage() {
  const user = useAuthStore((state) => state.user);
  const employeeBranch = useAuthStore((state) => state.employeeBranch);
  const [visits, setVisits] = useState([]);
  const [query, setQuery] = useState('');
  const [doctorQuery, setDoctorQuery] = useState('');
  const [dateFrom, setDateFrom] = useState(() => defaultDateFrom(user?.usertype));
  const [dateTo, setDateTo] = useState(() => todayIso());
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [activeView, setActiveView] = useState('results');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [sending, setSending] = useState(false);
  const [processingCount, setProcessingCount] = useState(0);
  const [reviewVisits, setReviewVisits] = useState([]);
  const [sendSummary, setSendSummary] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [retryingId, setRetryingId] = useState('');
  const [pagination, setPagination] = useState({ page: 1, hasMore: false, totalRecords: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [prefetchError, setPrefetchError] = useState('');
  const loadGeneration = useRef(0);

  async function loadVisits(range = {}) {
    const requestedPage = range.page || 1;
    const append = requestedPage > 1;
    const generation = append ? loadGeneration.current : ++loadGeneration.current;
    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setHasLoaded(false);
      setPrefetchError('');
    }
    setError('');
    setMessage('');
    try {
      const from = range.dateFrom || dateFrom;
      const to = range.dateTo || dateTo;
      const isEmployeeRange = user.usertype === 'Employee' && from !== to;
      const endpoint = user.usertype === 'Patient'
        ? '/visits/mine'
        : user.usertype === 'Employee'
          ? isEmployeeRange
            ? `/visits?dateFrom=${from}&dateTo=${to}&branch=${encodeURIComponent(employeeBranch || 'ALL')}`
            : `/visits?date=${formatSlisDate(to)}&branch=${encodeURIComponent(employeeBranch || 'ALL')}&page=${requestedPage}`
          : `/visits?dateFrom=${from}&dateTo=${to}`;
      const { data } = await http.get(endpoint);
      if (generation !== loadGeneration.current) return;
      // Employee pages are already scoped by the backend through SLIS's Branch
      // header. Clinic is the referring facility and must not be treated as the
      // Interpath branch, otherwise valid visits disappear from the result set.
      const nextVisits = Array.isArray(data.visits) ? data.visits : [];
      setVisits((current) => append ? mergeVisits(current, nextVisits) : nextVisits);
      setPagination(data.pagination || { page: 1, hasMore: false, totalRecords: nextVisits.length });
      if (!append) setSelected(new Set());
      setMessage(data.message || '');
    } catch (err) {
      if (generation !== loadGeneration.current) return;
      if (!append) setVisits([]);
      if (append) setPrefetchError(err.message);
      else setError(err.message);
    } finally {
      if (generation !== loadGeneration.current) return;
      setHasLoaded(true);
      setLoading(false);
      setLoadingMore(false);
    }
  }

  async function loadAttempts() {
    if (user.usertype !== 'Employee') return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data } = await http.get('/results/whatsapp-attempts');
      setAttempts(data.attempts || []);
    } catch (err) {
      setHistoryError(err.message);
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    const nextDateFrom = defaultDateFrom(user?.usertype);
    const nextDateTo = todayIso();
    setDateFrom(nextDateFrom);
    setDateTo(nextDateTo);
    loadVisits({ dateFrom: nextDateFrom, dateTo: nextDateTo });
  }, [employeeBranch, user?.usertype]);

  useEffect(() => {
    if (user.usertype === 'Employee') loadAttempts();
  }, [user.usertype]);

  useEffect(() => {
    if (user.usertype !== 'Employee' || !hasLoaded || loading || loadingMore || !pagination.hasMore || prefetchError) return undefined;
    const timer = window.setTimeout(() => loadVisits({ page: pagination.page + 1 }), 250);
    return () => window.clearTimeout(timer);
  }, [hasLoaded, loading, loadingMore, pagination.page, pagination.hasMore, prefetchError, user.usertype]);

  const filtered = useMemo(() => filterByDoctor(filterVisits(visits, query), doctorQuery), [query, doctorQuery, visits]);
  const bulkEligible = useMemo(
    () => filtered.filter((visit) => isCompleted(visit.Status) && visit.CanSendToDoctor === true),
    [filtered]
  );
  const selectedEligible = bulkEligible.filter((visit) => selected.has(visit.LabNumber));
  const allSelected = bulkEligible.length > 0 && bulkEligible.every((visit) => selected.has(visit.LabNumber));

  function toggleSelected(labNumber) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(labNumber)) next.delete(labNumber);
      else next.add(labNumber);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) bulkEligible.forEach((visit) => next.delete(visit.LabNumber));
      else bulkEligible.forEach((visit) => next.add(visit.LabNumber));
      return next;
    });
  }

  function openBulkReview() {
    const chosen = selectedEligible;
    if (!chosen.length) return;
    setReviewVisits(chosen);
  }

  async function sendBulk(chosen) {
    if (!chosen.length || sending) return;
    setReviewVisits([]);
    setSending(true);
    setProcessingCount(chosen.length);
    setSendSummary(null);
    try {
      const { data } = await http.post('/results/bulk-whatsapp/send', {
        date: dateFrom === dateTo ? dateTo : undefined,
        dateFrom,
        dateTo,
        branch: employeeBranch || 'ALL',
        labNumbers: chosen.map((visit) => visit.LabNumber)
      });
      const sentLabs = new Set((data.results || []).filter((item) => item.status === 'sent').map((item) => item.labNumber));
      setSelected((current) => new Set([...current].filter((lab) => !sentLabs.has(lab))));
      setSendSummary(data);
      await loadAttempts();
    } catch (err) {
      setSendSummary({ status: 'failed', sent: 0, failed: chosen.length, results: [], message: err.message });
    } finally {
      setSending(false);
      setProcessingCount(0);
    }
  }

  async function retryAttempt(attempt) {
    if (!window.confirm(`Retry ${attempt.labNumber} to ${attempt.recipientName} (${attempt.destination})? A new secure link will be created.`)) return;
    setRetryingId(attempt.id);
    setHistoryError('');
    try {
      await http.post(`/results/whatsapp-attempts/${encodeURIComponent(attempt.id)}/retry`);
      await loadAttempts();
    } catch (err) {
      setHistoryError(err.message);
    } finally {
      setRetryingId('');
    }
  }

  const showVisitControls = activeView === 'results';
  const visibleVisits = filtered;
  const showBulkDock = showVisitControls && selectedEligible.length > 0 && !sending;
  const latestAttemptByLab = latestAttemptsByLab(attempts);

  return (
    <main className={`space-y-4 ${showBulkDock ? 'pb-28 md:pb-24' : ''}`}>
      {user.usertype === 'Employee' && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Laboratory results</h2>
            <p className="mt-1 text-sm text-slate-500">Review, select and send results from one workspace.</p>
          </div>
          <nav className="inline-flex rounded-xl border border-blue-100 bg-white p-1 shadow-sm" aria-label="Result sections">
            <button type="button" className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${activeView === 'results' ? 'bg-interpath-blue text-white' : 'text-slate-600 hover:bg-blue-50'}`} onClick={() => setActiveView('results')}>Results</button>
            <button type="button" className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${activeView === 'history' ? 'bg-interpath-blue text-white' : 'text-slate-600 hover:bg-blue-50'}`} onClick={() => { setActiveView('history'); loadAttempts(); }}><History className="mr-1.5 inline" size={15} />Send activity</button>
          </nav>
        </div>
      )}

      {showVisitControls && <ResultsToolbar user={user} branch={employeeBranch} dateFrom={dateFrom} dateTo={dateTo} setDateFrom={setDateFrom} setDateTo={setDateTo} query={query} setQuery={setQuery} doctorQuery={doctorQuery} setDoctorQuery={setDoctorQuery} showAdvanced={showAdvancedFilters} setShowAdvanced={setShowAdvancedFilters} loading={loading} onRefresh={() => loadVisits()} />}

      {sendSummary && showVisitControls && <SendSummary summary={sendSummary} onHistory={() => { setActiveView('history'); loadAttempts(); }} />}
      {loading && showVisitControls && <LoadingState label="Pulling visit data from SLIS..." />}
      {!loading && showVisitControls && error && <Notice tone="error">{error}</Notice>}
      {!loading && showVisitControls && !error && message && <Notice>{message}</Notice>}
      {!loading && showVisitControls && hasLoaded && visibleVisits.length === 0 && <p className="panel text-sm text-slate-600">No results matched the selected dates and filters.</p>}

      {!loading && showVisitControls && visibleVisits.length > 0 && <ResultsSelectionHeader employee={user.usertype === 'Employee'} count={visibleVisits.length} eligibleCount={bulkEligible.length} selectedCount={selectedEligible.length} allSelected={allSelected} onToggleAll={toggleAll} loadingMore={loadingMore || pagination.hasMore} />}

      {!loading && showVisitControls && (
        <ResultsWorkspace visits={visibleVisits} employee={user.usertype === 'Employee'} selected={selected} attempts={latestAttemptByLab} date={dateTo} branch={employeeBranch || 'ALL'} onToggle={toggleSelected} />
      )}

      {!loading && showVisitControls && user.usertype === 'Employee' && pagination.hasMore && (
        <button className="btn-secondary mx-auto" disabled={loadingMore} onClick={() => { setPrefetchError(''); loadVisits({ page: pagination.page + 1 }); }}>
          {loadingMore ? <Loader2 className="animate-spin" size={17} /> : null}
          {loadingMore ? `Loading remaining results… ${visits.length} ready` : prefetchError ? 'Retry loading remaining results' : 'Load next 50 results'}
        </button>
      )}

      {activeView === 'history' && <><div className="flex justify-end"><button className="btn-secondary" onClick={loadAttempts} disabled={historyLoading}><RefreshCw className={historyLoading ? 'animate-spin' : ''} size={16} />Refresh statuses</button></div><SendHistory attempts={attempts} loading={historyLoading} error={historyError} retryingId={retryingId} onRetry={retryAttempt} /></>}
      {showBulkDock && <BulkSelectionDock count={selectedEligible.length} loadingMore={loadingMore || pagination.hasMore} onReview={openBulkReview} />}
      {reviewVisits.length > 0 && <BulkSendReviewModal visits={reviewVisits} onClose={() => setReviewVisits([])} onApprove={() => sendBulk(reviewVisits)} />}
      {sending && <SendingProgress count={processingCount} />}
    </main>
  );
}

function BulkSelectionDock({ count, loadingMore, onReview }) {
  return (
    <aside className="fixed bottom-4 left-3 right-3 z-40 md:left-1/2 md:right-auto md:w-[620px] md:-translate-x-1/2" aria-label="Bulk send selection">
      <div className="flex items-center gap-3 rounded-2xl border border-blue-100 bg-white/95 p-3 shadow-2xl shadow-blue-950/20 backdrop-blur-xl">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 font-semibold text-interpath-blue">{count}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-900">Ready to review</p>
          <p className="truncate text-xs text-slate-500">{loadingMore ? 'More results are still loading' : 'Confirm recipients before sending'}</p>
        </div>
        <button type="button" className="btn-primary shrink-0 px-3" onClick={onReview}><ShieldCheck size={16} />Review &amp; send</button>
      </div>
    </aside>
  );
}

function mergeVisits(current, incoming) {
  const merged = new Map(current.map((visit) => [visit.LabNumber, visit]));
  incoming.forEach((visit) => merged.set(visit.LabNumber, visit));
  return [...merged.values()];
}

function BulkSendReviewModal({ visits, onClose, onApprove }) {
  const recipientGroups = groupVisitsByRecipient(visits);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-3 backdrop-blur-sm sm:items-center sm:p-6" role="presentation" onMouseDown={onClose}>
      <section className="w-full max-w-xl overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-2xl shadow-blue-950/25" role="dialog" aria-modal="true" aria-labelledby="bulk-review-title" onMouseDown={(event) => event.stopPropagation()}>
        <header className="relative overflow-hidden border-b border-blue-100 px-5 py-5 sm:px-6">
          <div className="absolute inset-0 bg-gradient-to-br from-blue-50 via-white to-cyan-50" />
          <div className="relative flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-interpath-blue to-blue-500 text-white shadow-lg shadow-blue-500/25"><ShieldCheck size={24} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-interpath-blue">Secure approval</p>
              <h3 id="bulk-review-title" className="mt-1 text-xl font-medium text-slate-900">Review {visits.length} WhatsApp result{visits.length === 1 ? '' : 's'}</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">Confirm each result is paired with the correct doctor before sending.</p>
            </div>
            <button type="button" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/80 text-slate-500 shadow-sm transition hover:bg-white hover:text-slate-900" aria-label="Close approval"><X size={19} /></button>
          </div>
        </header>

        <div className="max-h-[52vh] space-y-3 overflow-y-auto px-5 py-4 sm:px-6">
          {recipientGroups.map((group) => (
            <section key={group.key} className="overflow-hidden rounded-2xl border border-blue-100 bg-white">
              <div className="flex items-center justify-between gap-3 bg-blue-50/70 px-4 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{group.name}</p><p className="mt-0.5 text-xs text-slate-500">WhatsApp {maskPhone(group.phone)}</p></div><span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-interpath-blue shadow-sm">{group.visits.length} result{group.visits.length === 1 ? '' : 's'}</span></div>
              <div className="divide-y divide-slate-100">{group.visits.map((visit) => <div key={visit.LabNumber} className="flex items-center gap-3 px-4 py-3"><CheckCircle2 className="shrink-0 text-emerald-600" size={17} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-900">{visit.PatientName || 'Unnamed patient'}</p><p className="truncate text-xs text-slate-500">{visit.OLBNumber || visit.LabNumber}</p></div></div>)}</div>
            </section>
          ))}
        </div>

        <footer className="border-t border-blue-100 bg-slate-50/80 px-5 py-4 sm:px-6">
          <p className="mb-4 text-xs leading-5 text-slate-500">The server will verify every pairing again and create a separate secure report link for each recipient.</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1.5fr]">
            <button type="button" className="btn-secondary rounded-2xl" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary rounded-2xl" onClick={onApprove}><Send size={17} />Approve and send</button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function SendingProgress({ count }) {
  return (
    <aside className="pointer-events-none fixed bottom-5 left-3 right-3 z-40 sm:left-auto sm:right-6 sm:w-[380px]" role="status" aria-live="polite">
      <div className="overflow-hidden rounded-2xl border border-white/70 bg-slate-950/90 p-4 text-white shadow-2xl shadow-blue-950/30 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-cyan-300"><Loader2 className="animate-spin" size={22} /><span className="absolute inset-0 animate-ping rounded-xl border border-cyan-300/20" /></span>
          <div className="min-w-0 flex-1"><p className="font-medium">Processing {count} result{count === 1 ? '' : 's'}</p><p className="mt-1 text-xs leading-5 text-slate-300">Secure links are being prepared and submitted to WhatsApp. You can keep scrolling and using the app.</p></div>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><span className="block h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-400" /></div>
      </div>
    </aside>
  );
}

function ResultsToolbar({ user, branch, dateFrom, dateTo, setDateFrom, setDateTo, query, setQuery, doctorQuery, setDoctorQuery, showAdvanced, setShowAdvanced, loading, onRefresh }) {
  return (
    <section className="rounded-2xl border border-blue-100 bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        {user.usertype === 'Employee' && <Link to="/branch-selection" className="flex min-h-11 items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 text-sm font-semibold text-interpath-blue lg:max-w-[190px]"><MapPin size={16} /><span className="truncate">{branch || 'ALL'}</span><span className="ml-auto text-[10px] text-slate-500">Change</span></Link>}
        <div className="grid grid-cols-2 gap-2 lg:w-[300px]">
          <label className="text-[10px] font-medium text-slate-500">From<input className="field mt-1 !rounded-xl !px-3 !py-2" type="date" value={dateFrom} max={dateTo} onChange={(event) => setDateFrom(event.target.value)} /></label>
          <label className="text-[10px] font-medium text-slate-500">To<input className="field mt-1 !rounded-xl !px-3 !py-2" type="date" value={dateTo} min={dateFrom} onChange={(event) => setDateTo(event.target.value)} /></label>
        </div>
        <label className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-3.5 text-slate-400" size={17} /><input className="field !rounded-xl !py-2.5 !pl-10" placeholder="Search patient, IOH number, clinic or test" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {user.usertype === 'Employee' && <button type="button" className={`btn-secondary !min-h-11 !rounded-xl !px-3 ${showAdvanced ? 'border-interpath-blue bg-blue-50 text-interpath-blue' : ''}`} onClick={() => setShowAdvanced((value) => !value)}><Filter size={16} />Filters{doctorQuery && <span className="h-2 w-2 rounded-full bg-interpath-red" />}</button>}
        <button type="button" className="btn-primary !min-h-11 !rounded-xl !px-4" onClick={onRefresh} disabled={loading}><RefreshCw className={loading ? 'animate-spin' : ''} size={16} /><span className="lg:hidden xl:inline">{loading ? 'Loading…' : 'Refresh'}</span></button>
      </div>
      {showAdvanced && user.usertype === 'Employee' && <div className="mt-3 border-t border-blue-50 pt-3"><label className="block max-w-xl text-[11px] font-medium text-slate-500">Referring doctor or clinic<input className="field mt-1 !rounded-xl !py-2.5" placeholder="Filter by referring doctor or clinic" value={doctorQuery} onChange={(event) => setDoctorQuery(event.target.value)} /></label></div>}
    </section>
  );
}

function ResultsSelectionHeader({ employee, count, eligibleCount, selectedCount, allSelected, onToggleAll, loadingMore }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-blue-100 bg-white px-3 py-2.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      {employee && <div className="flex items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800"><input className="h-4 w-4 accent-interpath-blue" type="checkbox" checked={allSelected} onChange={onToggleAll} disabled={!eligibleCount} />Select all valid</label>
        <span className="text-xs text-slate-500">{eligibleCount} ready to send</span>
      </div>}
      <div className="flex items-center gap-2 text-xs"><strong className="text-slate-700">{count} result{count === 1 ? '' : 's'}</strong>{selectedCount > 0 && <span className="rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-interpath-blue">{selectedCount} selected</span>}{loadingMore && <span className="inline-flex items-center gap-1.5 text-interpath-blue"><Loader2 className="animate-spin" size={12} />Loading more from SLIS</span>}</div>
    </div>
  );
}

function ResultsWorkspace({ visits, employee, selected, attempts, date, branch, onToggle }) {
  if (!visits.length) return null;
  return (
    <>
      <section className="space-y-2 lg:hidden">
        {visits.map((visit) => <ResultMobileCard key={visit.LabNumber} visit={visit} employee={employee} selected={selected.has(visit.LabNumber)} attempt={attempts.get(visit.LabNumber)} date={date} branch={branch} onToggle={onToggle} />)}
      </section>
      <section className="hidden overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm lg:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] table-fixed text-left">
            <thead className="border-b border-blue-100 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="w-12 px-4 py-3">Select</th><th className="w-[18%] px-3 py-3">Patient</th><th className="w-[15%] px-3 py-3">Laboratory number</th><th className="w-[21%] px-3 py-3">Tests</th><th className="w-[18%] px-3 py-3">Clinic / recipient</th><th className="w-[12%] px-3 py-3">Result</th><th className="w-[12%] px-3 py-3">Delivery</th><th className="w-10 px-3 py-3" /></tr></thead>
            <tbody className="divide-y divide-slate-100">{visits.map((visit) => <ResultTableRow key={visit.LabNumber} visit={visit} employee={employee} selected={selected.has(visit.LabNumber)} attempt={attempts.get(visit.LabNumber)} date={date} branch={branch} onToggle={onToggle} />)}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function ResultMobileCard({ visit, employee, selected, attempt, date, branch, onToggle }) {
  const eligible = employee && isCompleted(visit.Status) && visit.CanSendToDoctor === true;
  return <article className={`panel !rounded-xl !p-3 transition ${selected ? 'border-interpath-blue ring-2 ring-interpath-blue/15' : ''}`}><div className="flex items-start gap-3">{employee && <input className="mt-1 h-4 w-4 shrink-0 accent-interpath-blue" type="checkbox" checked={selected} disabled={!eligible} onChange={() => onToggle(visit.LabNumber)} aria-label={`Select ${visit.LabNumber}`} />}<Link className="min-w-0 flex-1" to={`/visits/${visit.LabNumber}`} state={{ visit, date, branch }}><VisitCardHeader visit={visit} /><p className="mt-2 truncate text-xs text-slate-600">{visit.Tests || 'Tests unavailable'}</p><div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500"><span className="truncate">{visit.Clinic || 'Clinic unavailable'}</span>{attempt && <DeliveryPill status={attempt.status} />}</div>{employee && <p className={`mt-2 truncate text-xs ${eligible ? 'text-emerald-700' : 'text-slate-400'}`}><MessageCircle className="mr-1 inline" size={12} />{eligible ? `To ${visit.Doctor || visit.RecipientClinicName || 'verified recipient'} · ${maskPhone(visit.DoctorPhoneNumber)}` : sendUnavailableReason(visit)}</p>}</Link><ChevronRight className="mt-1 shrink-0 text-slate-400" size={18} /></div></article>;
}

function ResultTableRow({ visit, employee, selected, attempt, date, branch, onToggle }) {
  const eligible = employee && isCompleted(visit.Status) && visit.CanSendToDoctor === true;
  return <tr className={`${selected ? 'bg-blue-50/60' : 'hover:bg-slate-50/70'} transition`}><td className="px-4 py-3"><input className="h-4 w-4 accent-interpath-blue" type="checkbox" checked={selected} disabled={!eligible} onChange={() => onToggle(visit.LabNumber)} aria-label={`Select ${visit.LabNumber}`} /></td><td className="px-3 py-3"><Link className="block truncate text-sm font-semibold text-slate-900 hover:text-interpath-blue" to={`/visits/${visit.LabNumber}`} state={{ visit, date, branch }}>{visit.PatientName || 'Unnamed patient'}</Link><span className="mt-0.5 block truncate text-[11px] text-slate-500">{visit.VisitDate}</span></td><td className="px-3 py-3"><span className="block truncate text-sm text-slate-800">{visit.OLBNumber || 'IOH unavailable'}</span><span className="block truncate text-[11px] text-slate-500">{visit.LabNumber}</span></td><td className="px-3 py-3"><span className="block truncate text-xs text-slate-600" title={visit.Tests}>{visit.Tests || '—'}</span></td><td className="px-3 py-3"><span className="block truncate text-xs text-slate-700">{visit.Clinic || '—'}</span><span className={`mt-0.5 block truncate text-[11px] ${eligible ? 'text-emerald-700' : 'text-slate-400'}`}>{eligible ? visit.Doctor || visit.RecipientClinicName || 'Verified recipient' : sendUnavailableReason(visit)}</span></td><td className="px-3 py-3"><StatusBadge status={visit.Status} /></td><td className="px-3 py-3">{attempt ? <DeliveryPill status={attempt.status} /> : <span className="text-[11px] text-slate-400">Not sent</span>}</td><td className="px-3 py-3"><Link className="text-slate-400 hover:text-interpath-blue" to={`/visits/${visit.LabNumber}`} state={{ visit, date, branch }} aria-label={`Open ${visit.LabNumber}`}><ChevronRight size={18} /></Link></td></tr>;
}

function VisitCardHeader({ visit }) {
  return <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-normal">{visit.PatientName || 'Unnamed patient'}</p><p className="truncate text-sm font-normal text-slate-600">{visit.LabNumber} · {visit.OLBNumber || visit.VisitDate}</p></div><StatusBadge status={visit.Status} /></div>;
}

function DeliveryPill({ status }) {
  const value = String(status || 'accepted').toLowerCase();
  const classes = ['delivered', 'read'].includes(value)
    ? 'bg-emerald-50 text-emerald-700'
    : value === 'failed'
      ? 'bg-red-50 text-red-600'
      : 'bg-blue-50 text-interpath-blue';
  const label = value === 'accepted' ? 'Submitted' : value.charAt(0).toUpperCase() + value.slice(1);
  return <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${classes}`}>{label}</span>;
}

function SendSummary({ summary, onHistory }) {
  return <section className={`panel border-l-4 ${summary.failed ? 'border-l-amber-500' : 'border-l-emerald-500'}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-medium">{summary.sent || 0} accepted by WhatsApp · {summary.failed || 0} failed</p><p className="mt-1 text-sm text-slate-600">Accepted means the configured provider received the request. Open Send history for available delivery updates.</p>{summary.message && <p className="mt-2 text-sm text-red-600">{summary.message}</p>}</div><button className="btn-secondary" onClick={onHistory}><History size={16} />View send history</button></div>{summary.results?.some((item) => item.status !== 'sent') && <ul className="mt-3 space-y-1 text-sm text-red-600">{summary.results.filter((item) => item.status !== 'sent').map((item) => <li key={item.labNumber}>{item.labNumber}: {item.message || 'Not sent'}</li>)}</ul>}</section>;
}

function SendHistory({ attempts, loading, error, retryingId, onRetry }) {
  if (loading) return <LoadingState label="Loading WhatsApp delivery statuses..." />;
  const delivered = attempts.filter((item) => ['delivered', 'read'].includes(item.status)).length;
  const failed = attempts.filter((item) => item.status === 'failed').length;
  const pending = attempts.filter((item) => ['accepted', 'sent'].includes(item.status)).length;
  return <section className="space-y-3">{error && <Notice tone="error">{error}</Notice>}<div className="panel"><h3 className="font-medium">WhatsApp delivery tracking</h3><p className="mt-1 text-sm text-slate-600">Delivered and read appear when the configured provider sends status updates.</p><div className="mt-4 grid grid-cols-3 gap-2"><HistoryMetric label="Successful" count={delivered} icon={CheckCircle2} tone="emerald" /><HistoryMetric label="Pending" count={pending} icon={Clock3} tone="blue" /><HistoryMetric label="Failed" count={failed} icon={XCircle} tone="red" /></div></div>{!attempts.length ? <p className="panel text-sm text-slate-600">No WhatsApp send attempts have been recorded yet.</p> : <div className="grid gap-3 sm:grid-cols-2">{attempts.map((attempt) => <AttemptCard key={attempt.id} attempt={attempt} retrying={retryingId === attempt.id} onRetry={() => onRetry(attempt)} />)}</div>}</section>;
}

function HistoryMetric({ label, count, icon: Icon, tone }) {
  const tones = { emerald: 'bg-emerald-50 text-emerald-700', blue: 'bg-blue-50 text-interpath-blue', red: 'bg-red-50 text-red-600' };
  return <div className={`rounded-lg p-3 ${tones[tone]}`}><Icon size={17} /><strong className="mt-2 block text-xl font-medium">{count}</strong><span className="text-xs">{label}</span></div>;
}

function AttemptCard({ attempt, retrying, onRetry }) {
  const status = String(attempt.status || 'accepted').toLowerCase();
  const delivered = ['delivered', 'read'].includes(status);
  const failed = status === 'failed';
  const pending = ['accepted', 'sent'].includes(status);
  const age = Date.now() - new Date(attempt.createdAt).getTime();
  const canRetry = attempt.recipientVerified === true && (failed || (pending && age >= 2 * 60 * 1000));
  return <article className="panel"><div className="flex items-start justify-between gap-3"><div><p className="font-medium">{attempt.patientName || attempt.labNumber}</p><p className="mt-1 text-sm text-slate-600">{attempt.iohNumber || attempt.labNumber}</p><p className="mt-1 text-sm text-slate-600">{attempt.recipientName} · {attempt.destination}</p></div><span className={`rounded-full px-2.5 py-1 text-xs ${delivered ? 'bg-emerald-50 text-emerald-700' : failed ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-interpath-blue'}`}>{status}</span></div><p className="mt-3 text-xs text-slate-500">Updated {formatTimestamp(attempt.statusTimestamp || attempt.createdAt)}</p>{attempt.errorMessage && <p className="mt-2 text-sm text-red-600">{attempt.errorMessage}</p>}{canRetry && <button className="btn-secondary mt-3 w-full" onClick={onRetry} disabled={retrying}><RotateCcw className={retrying ? 'animate-spin' : ''} size={15} />{retrying ? 'Retrying…' : 'Retry'}</button>}</article>;
}

function Notice({ children, tone = 'info' }) { return <p className={`rounded-lg p-3 text-sm ring-1 ${tone === 'error' ? 'bg-red-50 text-red-700 ring-red-100' : 'bg-blue-50 text-interpath-blue ring-blue-100'}`}>{children}</p>; }
function LoadingState({ label }) { return <section className="panel flex items-center gap-3 text-sm text-slate-600"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-interpath-blue"><RefreshCw className="animate-spin" size={18} /></span><span>{label}</span></section>; }
function latestAttemptsByLab(attempts) { const latest = new Map(); attempts.forEach((attempt) => { if (attempt.labNumber && !latest.has(attempt.labNumber)) latest.set(attempt.labNumber, attempt); }); return latest; }
function sendUnavailableReason(visit) { if (!isCompleted(visit.Status)) return 'Result not completed'; if (visit.RecipientValidation === 'walk_in') return 'Walk-in result — WhatsApp disabled'; return 'No verified recipient number'; }
function groupVisitsByRecipient(visits) { const groups = new Map(); visits.forEach((visit) => { const phone = String(visit.DoctorPhoneNumber || ''); const name = visit.Doctor || visit.RecipientClinicName || 'Verified recipient'; const key = `${phone}|${name}`; if (!groups.has(key)) groups.set(key, { key, phone, name, visits: [] }); groups.get(key).visits.push(visit); }); return [...groups.values()]; }
function filterVisits(visits, query) { const term = query.trim().toLowerCase(); if (!term) return visits; return visits.filter((visit) => [visit.PatientName, visit.LabNumber, visit.OLBNumber, visit.PhoneNumber, visit.VisitDate, visit.Tests, visit.Clinic, visit.Doctor, visit.RecipientClinicName].some((value) => String(value || '').toLowerCase().includes(term))); }
function filterByDoctor(visits, query) { const term = query.trim().toLowerCase(); if (!term) return visits; return visits.filter((visit) => [visit.Doctor, visit.Clinic, visit.RecipientClinicName].some((value) => String(value || '').toLowerCase().includes(term))); }
function isCompleted(status) { const value = String(status || '').trim().toLowerCase(); if (value.includes('partial') || value.includes('pending') || value.includes('incomplete')) return false; return value.includes('complete') || value.includes('authorised') || value.includes('authorized') || value.includes('reported') || value.includes('result ready') || value === 'success' || value === 'final'; }
function maskPhone(value) { const digits = String(value || '').replace(/\D/g, ''); return digits.length < 7 ? digits : `+${digits.slice(0, 5)}•••${digits.slice(-3)}`; }
function formatTimestamp(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? 'recently' : date.toLocaleString(); }
function todayIso() { return new Date().toISOString().slice(0, 10); }
function defaultDateFrom(role) { const daysBack = role === 'Clinic_Doctor' ? 30 : 0; const date = new Date(); date.setDate(date.getDate() - daysBack); return date.toISOString().slice(0, 10); }
function formatSlisDate(value) { if (/^\d{8}$/.test(value)) return value; const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); if (!match) return value; const [, yyyy, mm, dd] = match; return `${dd}${mm}${yyyy}`; }
