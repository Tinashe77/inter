import { useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { Download, Loader2, Mail, MessageCircle, Printer } from 'lucide-react';
import { apiPath, http } from '../api/http.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function VisitDetailPage() {
  const { labNumber } = useParams();
  const { state } = useLocation();
  const visit = state?.visit;
  const visitDate = visitDateForRequest(visit?.VisitDate) || state?.date || '';
  const visitBranch = state?.branch || visit?.Branch || 'ALL';
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareError, setShareError] = useState('');
  const [shareDraft, setShareDraft] = useState(() => createEmptyShareDraft());
  const [whatsappMessage, setWhatsappMessage] = useState('');
  const [covidMessage, setCovidMessage] = useState('');
  const [pdfActionError, setPdfActionError] = useState('');
  const [openingPdf, setOpeningPdf] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadResults() {
      setLoading(true);
      setError('');
      setPayload(null);
      try {
        const { data } = await http.get(`/results/${labNumber}`);
        if (!active) return;
        setPayload(data);
      } catch (err) {
        if (!active) return;
        setError(err.message);
        setPayload({ results: [], message: err.message, metadata: null, pdfGenerated: false });
      } finally {
        if (active) setLoading(false);
      }
    }
    loadResults();
    return () => {
      active = false;
    };
  }, [labNumber]);

  const patientDetails = payload?.metadata?.patientDetails || {};
  const credentials = payload?.metadata?.credentials?.[0] || {};
  const displayVisit = mergeNonEmpty(visit || {}, patientDetails);
  const grouped = useMemo(() => groupResults(payload?.results || []), [payload]);
  const resultCount = payload?.results?.filter((row) => hasResultValue(row)).length || 0;

  async function openShareDialog(channel) {
    setShareOpen(true);
    setShareLoading(true);
    setShareError('');
    setShareDraft(createEmptyShareDraft(channel));

    if (channel === 'whatsapp') {
      const canSend = visit?.CanSendToDoctor === true && Boolean(visit?.DoctorPhoneNumber);
      setShareDraft({
        ...createEmptyShareDraft(channel),
        clinicName: visit?.Clinic || '',
        matchedClinic: visit?.RecipientClinicName ? { ClinicName: visit.RecipientClinicName } : null,
        doctorName: visit?.Doctor || visit?.RecipientClinicName || 'Doctor',
        phoneNumbers: visit?.DoctorPhoneNumber ? [visit.DoctorPhoneNumber] : [],
        isEditing: false,
        lockedRecipient: true
      });
      if (!canSend) {
        setShareError(visit?.RecipientValidation === 'walk_in'
          ? 'Walk-in and patient results cannot be sent through WhatsApp.'
          : 'A verified doctor, clinic or hospital WhatsApp number is not available for this result.');
      }
      setShareLoading(false);
      return;
    }

    try {
      const clinicName = String(displayVisit?.Clinic || '').trim();
      const { data } = await http.get('/clinics');
      const clinics = data.clinics || [];
      const clinic = findClinicByName(clinics, clinicName);
      const nextDraft = {
        ...createEmptyShareDraft(channel),
        clinicName,
        matchedClinic: clinic,
        doctorName: clinic?.Doctor || displayVisit?.Doctor || '',
        phone: normalizeZimbabwePhone(clinic?.phone || ''),
        phoneNumbers: [normalizeZimbabwePhone(clinic?.phone || '')],
        email: clinic?.email || '',
        isEditing: !clinic
      };

      setShareDraft(nextDraft);
      if (!clinic) {
        setShareError(`No clinic match was found for "${clinicName || 'this visit'}". Please enter the doctor's details.`);
      }
    } catch (err) {
      setShareDraft((current) => ({
        ...current,
        clinicName: String(displayVisit?.Clinic || '').trim(),
        doctorName: displayVisit?.Doctor || '',
        isEditing: true
      }));
      setShareError(err.message);
    } finally {
      setShareLoading(false);
    }
  }

  async function completeShare() {
    setShareError('');
    const doctorName = shareDraft.doctorName.trim();
    const phoneNumbers = uniqueValues(shareDraft.phoneNumbers.map(normalizeZimbabwePhone)).slice(0, 3);
    const email = shareDraft.email.trim();

    if (shareDraft.channel === 'whatsapp' && phoneNumbers.length === 0) {
      setShareError('Enter at least one doctor phone number before sharing.');
      return;
    }
    if (shareDraft.channel === 'email' && !email) {
      setShareError('Enter the doctor email address before sharing.');
      return;
    }

    try {
      setShareLoading(true);
      if (shareDraft.channel === 'whatsapp') {
        await http.post(`/results/${labNumber}/send-whatsapp`, {
          date: visitDate,
          branch: visitBranch
        });
        setShareOpen(false);
        setShareLoading(false);
        setWhatsappMessage('The notification was submitted to the WhatsApp provider. This does not confirm delivery; check Send history and the provider workflow report for the final status.');
        return;
      }

      const { data } = await http.post(`/results/${labNumber}/share-link`, { channel: shareDraft.channel, recipientCount: shareDraft.channel === 'whatsapp' ? phoneNumbers.length : 1 });
      const pdfLink = data.shareUrl;
      const greeting = doctorName ? `Good day ${doctorName}` : 'Good day Doctor';
      const patientName = displayVisit?.PatientName || 'Patient name unavailable';
      const iohNumber = displayVisit?.OLBNumber || 'Not provided';
      const text = `${greeting},\n\nThe following Interpath laboratory report is available:\n\nPatient: ${patientName}\nInterpath lab number: ${labNumber}\nIOH number: ${iohNumber}\n\nOpen secure report: ${pdfLink}\n\nThis secure link expires after 24 hours.`;

      setShareOpen(false);
      setShareLoading(false);

      const subject = `Interpath result - ${patientName} - ${iohNumber}`;
      window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    } catch (err) {
      setShareError(err.message);
      setShareLoading(false);
    }
  }

  function addSharePhoneNumber() {
    setShareDraft((current) => {
      if (current.phoneNumbers.length >= 3) return current;
      return { ...current, phoneNumbers: [...current.phoneNumbers, ''] };
    });
  }

  function removeSharePhoneNumber(index) {
    setShareDraft((current) => ({
      ...current,
      phoneNumbers: current.phoneNumbers.filter((_, phoneIndex) => phoneIndex !== index)
    }));
  }

  function updateSharePhoneNumber(index, value) {
    setShareDraft((current) => ({
      ...current,
      phoneNumbers: current.phoneNumbers.map((phone, phoneIndex) => phoneIndex === index ? value : phone)
    }));
  }

  async function requestCovidCertificate() {
    try {
      const { data } = await http.get(`/results/${labNumber}/covid-certificate`);
      if (data.url) {
        window.open(data.url, '_blank', 'noopener,noreferrer');
      }
      setCovidMessage(data.response || data.message || data.status || 'Certificate request completed.');
    } catch (err) {
      setCovidMessage(err.message);
    }
  }

  async function previewPdf() {
    setPdfActionError('');
    setOpeningPdf(true);
    try {
      const response = await http.get(`/results/${labNumber}/pdf`, { responseType: 'blob' });
      const contentType = String(response.headers['content-type'] || response.data?.type || '');
      if (!contentType.includes('application/pdf')) throw new Error('The laboratory report is not available yet. Please try again shortly.');
      const url = URL.createObjectURL(response.data);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setPdfActionError(err.message || 'The laboratory report is not available yet. Please try again shortly.');
    } finally {
      setOpeningPdf(false);
    }
  }

  return (
    <main className="space-y-3 sm:space-y-4">
      <section className="panel">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-xl font-normal">{displayVisit?.PatientName || labNumber}</h2>
            <p className="break-words text-sm text-slate-600">{labNumber} · {displayVisit?.VisitDate}</p>
          </div>
          {displayVisit?.Status && <StatusBadge status={displayVisit.Status} />}
        </div>
        {(visit || payload?.metadata?.patientDetails) && (
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <Detail label="Clinic" value={displayVisit.Clinic} />
            <Detail label="Doctor" value={displayVisit.Doctor} />
            <Detail label="Payment" value={displayVisit.PaymentMode} />
            <Detail label="OLB number" value={displayVisit.OLBNumber} />
            <Detail label="Phone" value={displayVisit.PhoneNumber} />
            <Detail label="Date of birth" value={displayVisit.DateOfBirth} />
            <Detail label="Sex" value={displayVisit.Sex} />
            <Detail label="Critical" value={displayVisit.Critical} />
            <Detail label="Clinical data" value={displayVisit.ClinicalData} />
            <Detail label="Tests" value={displayVisit.Tests} />
          </dl>
        )}
      </section>
      {loading && (
        <section className="panel flex items-center gap-3 text-sm text-slate-600">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-interpath-blue">
            <Loader2 className="animate-spin" size={18} />
          </span>
          <span>Pulling result details from SLIS...</span>
        </section>
      )}
      {!loading && (error || payload?.message) && <p className="rounded-lg bg-blue-50 p-3 text-sm text-interpath-blue ring-1 ring-blue-100">{payload?.message || error}</p>}
      {!loading && (payload?.pdfGenerated || payload) && (
        <section className="panel grid gap-2 sm:flex sm:flex-wrap">
          {payload?.pdfGenerated && (
            <>
              <a className="btn-primary w-full sm:w-auto" href={apiPath(`/api/results/${encodeURIComponent(labNumber)}/pdf?download=1`)} target="_blank" rel="noreferrer">
                <Download size={16} />
                Download PDF
              </a>
              <button className="btn-primary w-full sm:w-auto" type="button" onClick={previewPdf} disabled={openingPdf}>
                {openingPdf ? <Loader2 className="animate-spin" size={16} /> : <Printer size={16} />}
                {openingPdf ? 'Preparing PDF…' : 'Preview / print PDF'}
              </button>
            </>
          )}
          <button className="btn-secondary w-full sm:w-auto" onClick={() => openShareDialog('whatsapp')} disabled={!payload?.pdfGenerated || visit?.CanSendToDoctor !== true}>
            <MessageCircle size={16} />
            Send via official WhatsApp API
          </button>
          <button className="btn-secondary w-full sm:w-auto" onClick={() => openShareDialog('email')} disabled={!payload?.pdfGenerated}>
            <Mail size={16} />
            Share via Email
          </button>
          <button className="btn-secondary w-full sm:w-auto" onClick={requestCovidCertificate}>Covid Certificate</button>
          {visit?.RecipientValidation === 'walk_in' && (
            <p className="w-full text-sm text-amber-700">
              Walk-in and patient results cannot be sent through WhatsApp. Only verified doctor, clinic, or hospital recipients are allowed.
            </p>
          )}
          {pdfActionError && <p className="w-full rounded-lg bg-red-50 p-3 text-sm text-interpath-red">{pdfActionError}</p>}
          {!payload?.pdfGenerated && <p className="w-full rounded-lg bg-amber-50 p-3 text-sm text-amber-700">The PDF is not available yet. Please wait briefly and refresh this result.</p>}
        </section>
      )}
      {!loading && payload?.metadata && (
        <section className="panel grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-5">
          <Detail label="PDF status" value={payload.metadata.pdfStatus || 'Not generated'} />
          <Detail label="Reported by" value={payload.metadata.reportedBy} />
          <Detail label="Authorized by" value={payload.metadata.authorizedBy} />
          <Detail label="Report date" value={credentials.ReportDate} />
          <Detail label="Result values" value={resultCount || '-'} />
          {payload.metadata.resultsToFollow && <p className="rounded-lg bg-amber-50 p-3 font-normal text-interpath-amber sm:col-span-3">Some results are still pending.</p>}
        </section>
      )}
      {covidMessage && <p className="rounded-lg bg-white p-3 text-sm text-slate-700 shadow-sm">{covidMessage}</p>}
      {whatsappMessage && <p className="rounded-lg bg-white p-3 text-sm text-slate-700 shadow-sm">{whatsappMessage}</p>}
      {shareOpen && (
        <section className="fixed inset-0 z-30 flex items-end justify-center bg-slate-950/50 px-3 pb-3 sm:items-center sm:px-4 sm:pb-0">
          <div className="w-full max-w-lg rounded-lg bg-white p-4 shadow-xl">
            <h3 className="text-lg font-normal">{shareDraft.channel === 'email' ? 'Confirm email sharing' : 'Confirm WhatsApp sharing'}</h3>
            <p className="mt-2 text-sm text-slate-600">The system matched the visit clinic against the SLIS clinic list using the visit Clinic value and clinic ClinicName.</p>
            {shareLoading && (
              <p className="mt-4 flex items-center gap-2 rounded-lg bg-blue-50 p-3 text-sm text-interpath-blue">
                <Loader2 className="animate-spin" size={16} />
                Preparing doctor details...
              </p>
            )}
            {shareError && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-interpath-red">{shareError}</p>}
            <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
              <Detail label="Visit clinic" value={shareDraft.clinicName} />
              <Detail label="Matched clinic" value={shareDraft.matchedClinic?.ClinicName} />
              <Detail label="Doctor" value={shareDraft.doctorName} />
              <Detail label={shareDraft.channel === 'email' ? 'Doctor email' : 'Doctor phones'} value={shareDraft.channel === 'email' ? shareDraft.email : compactPhoneNumbers(shareDraft.phoneNumbers).join(', ')} />
            </div>
            {!shareLoading && !shareDraft.isEditing && !shareError && (
              <div className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-slate-700">
                Are these doctor details correct?
              </div>
            )}
            {!shareLoading && shareDraft.isEditing && !shareDraft.lockedRecipient && (
              <div className="mt-4 grid gap-3">
                <label className="block text-sm font-normal">
                  Doctor name
                  <input className="field mt-1" value={shareDraft.doctorName} onChange={(event) => setShareDraft((current) => ({ ...current, doctorName: event.target.value }))} />
                </label>
                {shareDraft.channel === 'email' ? (
                  <label className="block text-sm font-normal">
                    Doctor email
                    <input className="field mt-1" type="email" value={shareDraft.email} onChange={(event) => setShareDraft((current) => ({ ...current, email: event.target.value }))} />
                  </label>
                ) : (
                  <div className="grid gap-2">
                    <p className="text-sm font-normal">Doctor phone numbers</p>
                    {shareDraft.phoneNumbers.map((phone, index) => (
                      <div className="grid gap-2 sm:grid-cols-[1fr_auto]" key={index}>
                        <input
                          className="field"
                          value={phone}
                          onChange={(event) => updateSharePhoneNumber(index, event.target.value)}
                          placeholder={`Phone number ${index + 1}`}
                        />
                        {shareDraft.phoneNumbers.length > 1 && (
                          <button className="btn-secondary px-3" type="button" onClick={() => removeSharePhoneNumber(index)}>Remove</button>
                        )}
                      </div>
                    ))}
                    {shareDraft.phoneNumbers.length < 3 && (
                      <button className="btn-secondary w-full sm:w-auto" type="button" onClick={addSharePhoneNumber}>Add another number</button>
                    )}
                    <p className="text-xs text-slate-500">You can send this result to up to 3 WhatsApp numbers.</p>
                  </div>
                )}
              </div>
            )}
            <div className="mt-4 grid gap-2 sm:flex sm:justify-end">
              <button className="btn-secondary" onClick={() => setShareOpen(false)}>Cancel</button>
              {!shareDraft.isEditing && !shareDraft.lockedRecipient && <button className="btn-secondary" onClick={() => setShareDraft((current) => ({ ...current, isEditing: true }))}>No, edit details</button>}
              <button className="btn-primary" onClick={completeShare} disabled={shareLoading || Boolean(shareError)}>
                {shareDraft.channel === 'email' ? 'Open Email' : 'Approve and send'}
              </button>
            </div>
          </div>
        </section>
      )}
      {!loading && payload && grouped.length === 0 && (
        <section className="panel text-sm text-slate-600">
          {displayVisit?.Status?.toLowerCase().includes('pending')
            ? 'This visit is still pending. Result values will appear here once SLIS has completed them.'
            : 'No result values are available for this visit yet. The visit information above is still available for review.'}
        </section>
      )}
      {!loading && grouped.map((departmentGroup) => (
        <section className="panel" key={departmentGroup.department}>
          <h3 className="font-normal text-interpath-blue">{departmentGroup.department}</h3>
          {departmentGroup.profiles.map((profileGroup) => (
            <div className="mt-4" key={profileGroup.profile}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-normal">{profileGroup.profile}</h4>
                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs text-interpath-blue">{profileGroup.resultCount} values</span>
              </div>
              <div className="grid gap-2 sm:hidden">
                {profileGroup.rows.map((row, index) => (
                  isCommentOnly(row) ? (
                    <p className="rounded-lg bg-blue-50 p-3 text-sm text-slate-700 ring-1 ring-blue-100" key={`${row.Test || 'comment'}-${index}`}>
                      {row.Comment || row.Fcomment}
                    </p>
                  ) : (
                    <article className="result-card" key={`${row.Test}-${index}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-normal text-slate-900">{row.Test || 'Result item'}</p>
                          <p className="mt-1 text-xs text-slate-500">{row.Range || 'No reference range'}</p>
                        </div>
                        {row.Flag ? <span className={flagClass(row.Flag)}>{row.Flag}</span> : null}
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-3">
                        <div>
                          <p className="result-label">Result</p>
                          <p className="result-value">{row.Result || '-'}</p>
                        </div>
                        <div>
                          <p className="result-label">Units</p>
                          <p className="result-value">{row.Units || '-'}</p>
                        </div>
                      </div>
                      {(row.Comment || row.Fcomment) && (
                        <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-slate-700">{row.Comment || row.Fcomment}</p>
                      )}
                    </article>
                  )
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2">Test</th>
                    <th>Result</th>
                    <th>Units</th>
                    <th>Flag</th>
                    <th>Range</th>
                    <th>Comments</th>
                  </tr>
                </thead>
                <tbody>
                  {profileGroup.rows.map((row, index) => (
                    isCommentOnly(row) ? (
                      <tr className="border-b border-slate-100 bg-blue-50/50" key={`${row.Test || 'comment'}-${index}`}>
                        <td className="py-3 text-slate-600" colSpan={6}>{row.Comment || row.Fcomment}</td>
                      </tr>
                    ) : (
                      <tr className="border-b border-slate-100" key={`${row.Test}-${index}`}>
                        <td className="py-2">{row.Test}</td>
                        <td className="font-normal">{row.Result || '-'}</td>
                        <td>{row.Units || '-'}</td>
                        <td>
                          {row.Flag ? <span className={flagClass(row.Flag)}>{row.Flag}</span> : '-'}
                        </td>
                        <td>{row.Range || '-'}</td>
                        <td>{row.Comment || row.Fcomment || '-'}</td>
                      </tr>
                    )
                  ))}
                </tbody>
              </table>
              </div>
              {profileGroup.comments.length > 0 && (
                <div className="mt-3 space-y-2">
                  {profileGroup.comments.map((comment, index) => (
                    <p className="rounded-lg bg-blue-50 p-3 text-sm text-slate-700 ring-1 ring-blue-100" key={`${profileGroup.profile}-comment-${index}`}>
                      {comment}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}

function Detail({ label, value }) {
  return (
    <div>
      <dt className="text-xs uppercase text-slate-500">{label}</dt>
      <dd className="font-normal">{value || '-'}</dd>
    </div>
  );
}

function groupResults(rows) {
  const grouped = rows.reduce((acc, row) => {
    const department = row.Department || 'Other';
    const profile = row.Profile || 'General';
    acc[department] ||= {};
    acc[department][profile] ||= [];
    acc[department][profile].push(row);
    return acc;
  }, {});

  return Object.entries(grouped)
    .map(([department, profiles]) => ({
      department,
      order: Math.min(...Object.values(profiles).flat().map((row) => Number(row.ProfileOrder ?? 9999))),
      profiles: Object.entries(profiles)
        .map(([profile, profileRows]) => {
          const sortedRows = [...profileRows].sort((a, b) => Number(a.ResultOrder ?? 9999) - Number(b.ResultOrder ?? 9999));
          const comments = uniqueValues(sortedRows.flatMap((row) => [row.autoComment, row.additionalComment, row.profileComment]).filter(Boolean));
          return {
            profile,
            order: Math.min(...sortedRows.map((row) => Number(row.ProfileOrder ?? 9999))),
            resultCount: sortedRows.filter((row) => hasResultValue(row)).length,
            rows: sortedRows,
            comments
          };
        })
        .sort((a, b) => a.order - b.order || a.profile.localeCompare(b.profile))
    }))
    .sort((a, b) => a.order - b.order || a.department.localeCompare(b.department));
}

function hasResultValue(row) {
  const value = String(row?.Result || '').trim();
  return Boolean(value && value !== '-');
}

function isCommentOnly(row) {
  return !String(row?.Test || '').trim() && !String(row?.Result || '').trim() && Boolean(String(row?.Comment || row?.Fcomment || '').trim());
}

function uniqueValues(values) {
  return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
}

function mergeNonEmpty(base, overlay) {
  return Object.entries(overlay || {}).reduce((acc, [key, value]) => {
    if (String(value ?? '').trim()) {
      acc[key] = value;
    }
    return acc;
  }, { ...(base || {}) });
}

function createEmptyShareDraft(channel = 'whatsapp') {
  return {
    channel,
    clinicName: '',
    matchedClinic: null,
    doctorName: '',
    phone: '',
    phoneNumbers: [''],
    email: '',
    isEditing: false,
    lockedRecipient: false
  };
}

function visitDateForRequest(value) {
  const text = String(value || '').trim();
  if (/^\d{8}$/.test(text) || /^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(text);
  return match ? `${match[1]}${match[2]}${match[3]}` : '';
}

function compactPhoneNumbers(phoneNumbers = []) {
  return uniqueValues(phoneNumbers.map(normalizeZimbabwePhone)).slice(0, 3);
}

function findClinicByName(clinics, clinicName) {
  const normalizedClinicName = normalizeLookupValue(clinicName);
  if (!normalizedClinicName) return null;

  return clinics.find((clinic) => normalizeLookupValue(clinic.ClinicName) === normalizedClinicName)
    || clinics.find((clinic) => {
      const normalizedCandidate = normalizeLookupValue(clinic.ClinicName);
      return normalizedCandidate.includes(normalizedClinicName) || normalizedClinicName.includes(normalizedCandidate);
    })
    || null;
}

function normalizeLookupValue(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function flagClass(flag) {
  const abnormal = ['H', 'L'].includes(String(flag).toUpperCase());
  return abnormal
    ? 'rounded-full bg-red-50 px-2 py-1 text-xs font-normal text-interpath-red ring-1 ring-red-100'
    : 'text-slate-600';
}

function normalizeZimbabwePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('263')) return `+${digits}`;
  if (digits.startsWith('0')) return `+263${digits.slice(1)}`;
  if (digits.startsWith('7')) return `+263${digits}`;
  return `+${digits}`;
}
