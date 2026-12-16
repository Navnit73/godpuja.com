"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { TEMPLE_SECTION_LABEL, TEMPLE_SECTIONS, VERIFICATION_LABEL, VERIFICATION_STATUSES, type TempleSection, type VerificationStatus } from "@/lib/validation/temples";
import type { AdminTemple } from "@/server/services/temples";

/** GodPuja-only: verification record, publication and bookings (PRD v1.1 §6.8). */
export default function TempleControls({ temple, activeBookings }: { temple: AdminTemple; activeBookings: number }) {
  const router = useRouter();
  const toast = useToast();
  const v = temple.verification;
  const [f, setF] = useState({
    status: temple.status, vstatus: v.status as VerificationStatus, evidence: v.evidence, reviewer: v.reviewer, nextReviewAt: v.nextReviewAt?.slice(0, 10) ?? "",
    sections: v.verifiedSections as TempleSection[], bookingEnabled: temple.bookingEnabled, responsibility: temple.bookingResponsibility,
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function save() {
    setBusy(true); setError(null); setErrs({});
    try {
      await api.put(`/admin/temples/${temple.id}/controls`, {
        status: f.status, bookingEnabled: f.bookingEnabled, bookingResponsibility: f.responsibility,
        verification: { status: f.vstatus, evidence: f.evidence, reviewer: f.reviewer, nextReviewAt: f.nextReviewAt ? new Date(`${f.nextReviewAt}T00:00:00Z`).toISOString() : null, verifiedSections: f.sections },
      });
      toast("Verification and publishing saved"); router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) { setErrs(e.fields ?? {}); setError(e.fields ? "Please fix the highlighted fields." : e.message); } else setError("Something went wrong.");
    } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setError(null);
    try { await api.delete(`/admin/temples/${temple.id}`); toast("Temple deleted"); router.push("/admin/temples"); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Could not delete."); setDeleting(false); }
    finally { setBusy(false); }
  }

  const closing = (temple.bookingEnabled && !f.bookingEnabled) || (temple.status === "published" && f.status === "draft");
  return (
    <section aria-labelledby="ctl-h" className="card space-y-4 p-5">
      <h2 id="ctl-h" className="text-lg font-semibold">Verification and publishing</h2>
      <p className="text-sm text-muted">Only GodPuja staff see this. A temple is public only when verified and published; bookings open only when also switched on below.</p>
      {error && <p role="alert" className="alert-error">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Select label="Verification" value={f.vstatus} onChange={(e) => setF({ ...f, vstatus: e.target.value as VerificationStatus })}>{VERIFICATION_STATUSES.map((s) => <option key={s} value={s}>{VERIFICATION_LABEL[s]}</option>)}</Select>
        <Input label="Reviewer" value={f.reviewer} error={errs["verification.reviewer"]} onChange={(e) => setF({ ...f, reviewer: e.target.value })} />
        <Input label="Next review" type="date" value={f.nextReviewAt} onChange={(e) => setF({ ...f, nextReviewAt: e.target.value })} />
      </div>
      <Textarea label="Evidence reviewed" rows={3} value={f.evidence} error={errs["verification.evidence"]} hint="e.g. trust deed no., representative ID checked, site visit date, phone verified." onChange={(e) => setF({ ...f, evidence: e.target.value })} />
      <fieldset>
        <legend className="label">Sections GodPuja has checked (shown as “Verified” to visitors)</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {TEMPLE_SECTIONS.map((s) => (
            <label key={s} className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.sections.includes(s)} disabled={f.vstatus !== "verified"}
              onChange={(e) => setF({ ...f, sections: e.target.checked ? [...f.sections, s] : f.sections.filter((x) => x !== s) })} /> {TEMPLE_SECTION_LABEL[s]}</label>
          ))}
        </div>
      </fieldset>
      {v.reviewedAt && <p className="text-xs text-muted">Last reviewed {formatDateTime(v.reviewedAt)}{v.reviewer ? ` by ${v.reviewer}` : ""}.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Publication" value={f.status} error={errs.status} onChange={(e) => setF({ ...f, status: e.target.value as "draft" | "published" })}><option value="draft">Draft (hidden)</option><option value="published">Published</option></Select>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.bookingEnabled} onChange={(e) => setF({ ...f, bookingEnabled: e.target.checked })} /> Accept bookings</label>
      </div>
      {errs.bookingEnabled && <p className="field-error">{errs.bookingEnabled}</p>}
      <Textarea label="Who handles delivery, support, cancellations and disputes" rows={2} value={f.responsibility} error={errs.bookingResponsibility} hint="Required before bookings open (PRD §6.8)." onChange={(e) => setF({ ...f, responsibility: e.target.value })} />
      {closing && activeBookings > 0 && <p role="status" className="alert-error">{activeBookings} active booking(s) stay as they are. Contact those customers if they are affected.</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={() => setDeleting(true)}>Delete temple</Button>
        <Button onClick={save} loading={busy}>Save verification and publishing</Button>
      </div>
      <Modal open={deleting} onClose={() => setDeleting(false)} title={`Delete ${temple.name}?`}>
        <p className="text-sm text-muted">This removes the temple, its services and slots. A temple with bookings cannot be deleted; unpublish it instead.</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setDeleting(false)}>Keep</Button><Button variant="danger" onClick={remove} loading={busy}>Delete temple</Button></div>
      </Modal>
    </section>
  );
}
