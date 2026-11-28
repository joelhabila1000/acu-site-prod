import { useMemo, useState } from "react";
import PageHeader from "../components/PageHeader.jsx";
import Reveal from "../components/Reveal.jsx";
import { useFaculties, usePages } from "../data/cms.js";
import { apiGet, apiSend, apiUpload } from "../lib/api.js";
import {
  FEE_SESSION,
  LATE_COLLECTION_FEE,
  PAYMENT,
  RECORDS_EMAIL,
  STATUS_FLOW,
  TRANSCRIPT_SERVICES,
  WES_URL,
  serviceById,
  statusLabel,
} from "../data/transcriptServices.js";
import "./TranscriptRequest.css";

const PAGE_PATH = "/student-services/transcript-request";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The API accepts images and PDFs up to 20 MB for these supporting documents.
const MAX_UPLOAD_MB = 20;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

const CATEGORIES = [
  { value: "graduate", label: "Graduate — I have completed my programme" },
  { value: "current-student", label: "Current student" },
  { value: "representative", label: "Applying on someone else's behalf" },
];

const GENDERS = ["Female", "Male"];

const NAIRA = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});

function money(value) {
  return NAIRA.format(Number(value) || 0);
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const EMPTY_FORM = {
  service: "",
  category: "graduate",
  fullName: "",
  matricNumber: "",
  email: "",
  phone: "",
  gender: "",
  faculty: "",
  department: "",
  programme: "",
  graduationYear: "",
  institutionName: "",
  institutionAddress: "",
  destinationCountry: "",
  institutionEmail: "",
  wesReference: "",
  ddrCode: "",
  notes: "",
  certificateUrl: "",
  paymentProofUrl: "",
};

export default function TranscriptRequest() {
  const pages = usePages();
  const faculties = useFaculties();
  const info = pages[PAGE_PATH];

  const [tab, setTab] = useState("apply");

  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle");
  const [serverError, setServerError] = useState("");
  const [receipt, setReceipt] = useState(null);

  const [uploads, setUploads] = useState({
    certificateUrl: { state: "idle", name: "", error: "" },
    paymentProofUrl: { state: "idle", name: "", error: "" },
  });

  const [track, setTrack] = useState({
    reference: "",
    matricNumber: "",
    state: "idle",
    error: "",
    result: null,
  });

  const selected = serviceById(form.service);
  const needsInstitution = Boolean(selected && selected.needsInstitution);
  // WES and DDR codes only apply to a transcript being sent abroad, not to a
  // verification request that also happens to be outside Nigeria.
  const isInternationalTranscript =
    form.service === "official-transcript-international";

  const facultyNames = useMemo(
    () => (faculties || []).map((faculty) => faculty.name).filter(Boolean),
    [faculties],
  );

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  function chooseService(id) {
    update("service", id);
  }

  function validate() {
    const next = {};
    if (!form.service) next.service = "Choose the document you need.";
    if (!form.fullName.trim()) next.fullName = "Please enter your full name.";
    if (!form.matricNumber.trim())
      next.matricNumber = "Please enter your matriculation number.";
    if (!EMAIL_RE.test(form.email.trim()))
      next.email = "Please enter a valid email address.";
    if (!form.phone.trim()) next.phone = "Please enter a phone number.";
    if (!form.category) next.category = "Please select who is applying.";
    if (needsInstitution) {
      if (!form.institutionName.trim())
        next.institutionName = "Name of the receiving institution is required.";
      if (!form.institutionAddress.trim())
        next.institutionAddress =
          "Postal address of the receiving institution is required.";
    }
    return next;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const next = validate();
    setErrors(next);
    setServerError("");
    if (Object.keys(next).length) {
      setStatus("error");
      setServerError("Please correct the highlighted fields and try again.");
      return;
    }

    setStatus("sending");
    try {
      const created = await apiSend("/api/transcript-applications", "POST", form);
      setReceipt(created);
      setStatus("sent");
      setTrack((prev) => ({
        ...prev,
        reference: created.reference,
        matricNumber: form.matricNumber,
      }));
    } catch (error) {
      setServerError(
        error.message || "Could not submit your request. Please try again.",
      );
      setStatus("error");
    }
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setErrors({});
    setServerError("");
    setStatus("idle");
    setReceipt(null);
    setUploads({
      certificateUrl: { state: "idle", name: "", error: "" },
      paymentProofUrl: { state: "idle", name: "", error: "" },
    });
  }

  async function handleUpload(field, event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      setUploads((prev) => ({
        ...prev,
        [field]: {
          state: "error",
          name: "",
          error: `That file is larger than ${MAX_UPLOAD_MB} MB.`,
        },
      }));
      return;
    }

    setUploads((prev) => ({
      ...prev,
      [field]: { state: "uploading", name: file.name, error: "" },
    }));

    try {
      const stored = await apiUpload(
        "/api/transcript-applications/uploads",
        file,
      );
      // Store the stable `private:` ref, never `stored.url` — the URL carries a
      // signed token that expires, and the application outlives it. The ref is
      // what the office resolves when reviewing the request.
      update(field, stored.ref || stored.url);
      setUploads((prev) => ({
        ...prev,
        [field]: { state: "done", name: stored.name || file.name, error: "" },
      }));
    } catch (error) {
      setUploads((prev) => ({
        ...prev,
        [field]: {
          state: "error",
          name: "",
          error: error.message || "Upload failed. Please try again.",
        },
      }));
    }
  }

  function clearUpload(field) {
    update(field, "");
    setUploads((prev) => ({
      ...prev,
      [field]: { state: "idle", name: "", error: "" },
    }));
  }

  async function handleTrack(event) {
    event.preventDefault();
    setTrack((prev) => ({ ...prev, error: "", result: null }));

    const reference = track.reference.trim();
    const matricNumber = track.matricNumber.trim();
    if (!reference || !matricNumber) {
      setTrack((prev) => ({
        ...prev,
        state: "error",
        error: "Enter both your reference number and matriculation number.",
      }));
      return;
    }

    setTrack((prev) => ({ ...prev, state: "loading" }));
    try {
      const query = new URLSearchParams({ reference, matricNumber });
      const result = await apiGet(
        `/api/transcript-applications/track?${query.toString()}`,
      );
      setTrack((prev) => ({ ...prev, state: "done", result }));
    } catch (error) {
      setTrack((prev) => ({
        ...prev,
        state: "error",
        error: error.message || "Could not look up that reference.",
      }));
    }
  }

  const uploaded = Boolean(form.certificateUrl && form.paymentProofUrl);

  return (
    <>
      <PageHeader
        crumb={info?.crumb || "Student Services"}
        title={info?.title || "Transcript Request"}
        lede={
          info?.lede ||
          "Request an official transcript, recommendation letter, English proficiency certificate or verification of your ACU record."
        }
      />

      <section className="section">
        <div className="container tr-shell">
          <div className="tr-tabs" role="tablist" aria-label="Transcript services">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "apply"}
              className={`tr-tab${tab === "apply" ? " is-active" : ""}`}
              onClick={() => setTab("apply")}
            >
              Start a request
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "track"}
              className={`tr-tab${tab === "track" ? " is-active" : ""}`}
              onClick={() => setTab("track")}
            >
              Track a request
            </button>
          </div>

          {tab === "apply" ? (
            <div role="tabpanel" aria-label="Start a request">
              {status === "sent" && receipt ? (
                <div className="tr-receipt" role="status">
                  <p className="eyebrow">Application received</p>
                  <h2>Your reference number</h2>
                  <p className="tr-reference">{receipt.reference}</p>
                  <p>
                    Keep this reference. You will need it, together with your
                    matriculation number, to track the request. A copy has been
                    sent to {form.email}.
                  </p>
                  <dl className="tr-receipt-facts">
                    <div>
                      <dt>Document</dt>
                      <dd>{receipt.serviceLabel}</dd>
                    </div>
                    <div>
                      <dt>Fee</dt>
                      <dd>{money(receipt.fee)}</dd>
                    </div>
                    <div>
                      <dt>Status</dt>
                      <dd>{statusLabel(receipt.status)}</dd>
                    </div>
                  </dl>
                  <div className="tr-actions">
                    <button
                      type="button"
                      className="btn btn-gold"
                      onClick={() => setTab("track")}
                    >
                      Track this request
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={resetForm}
                    >
                      Start another request
                    </button>
                  </div>
                </div>
              ) : (
                <form className="tr-form" onSubmit={handleSubmit} noValidate>
                  <p className="eyebrow">Step 1 — Choose your document</p>
                  <h2 className="tr-step-title">
                    Fees for the {FEE_SESSION} session
                  </h2>
                  <div className="tr-services">
                    {TRANSCRIPT_SERVICES.map((service) => {
                      const active = form.service === service.id;
                      return (
                        <button
                          key={service.id}
                          type="button"
                          className={`tr-service${active ? " is-active" : ""}`}
                          aria-pressed={active}
                          onClick={() => chooseService(service.id)}
                        >
                          <span className="tr-service-top">
                            <span className="tr-service-title">
                              {service.title}
                            </span>
                            <span className="tr-service-fee">
                              {money(service.fee)}
                            </span>
                          </span>
                          <span className="tr-service-desc">
                            {service.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {errors.service && (
                    <span className="form-error" role="alert">
                      {errors.service}
                    </span>
                  )}

                  <div className="tr-block">
                    <p className="eyebrow">Step 2 — Your details</p>
                    <h2 className="tr-step-title">Who is applying</h2>

                    <div className="form-row">
                      <label htmlFor="tr-category">I am</label>
                      <select
                        id="tr-category"
                        value={form.category}
                        onChange={(e) => update("category", e.target.value)}
                      >
                        {CATEGORIES.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-row">
                      <label htmlFor="tr-name">Full name (as on your record)</label>
                      <input
                        id="tr-name"
                        type="text"
                        autoComplete="name"
                        maxLength={120}
                        value={form.fullName}
                        onChange={(e) => update("fullName", e.target.value)}
                        aria-invalid={Boolean(errors.fullName)}
                        aria-describedby={
                          errors.fullName ? "tr-name-error" : undefined
                        }
                      />
                      {errors.fullName && (
                        <span id="tr-name-error" className="form-error">
                          {errors.fullName}
                        </span>
                      )}
                    </div>

                    <div className="form-row-split">
                      <div className="form-row">
                        <label htmlFor="tr-matric">Matriculation number</label>
                        <input
                          id="tr-matric"
                          type="text"
                          maxLength={40}
                          value={form.matricNumber}
                          onChange={(e) =>
                            update("matricNumber", e.target.value)
                          }
                          aria-invalid={Boolean(errors.matricNumber)}
                          aria-describedby={
                            errors.matricNumber
                              ? "tr-matric-error"
                              : undefined
                          }
                        />
                        {errors.matricNumber && (
                          <span id="tr-matric-error" className="form-error">
                            {errors.matricNumber}
                          </span>
                        )}
                      </div>
                      <div className="form-row">
                        <label htmlFor="tr-year">Year of graduation</label>
                        <input
                          id="tr-year"
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="e.g. 2021"
                          value={form.graduationYear}
                          onChange={(e) =>
                            update("graduationYear", e.target.value)
                          }
                        />
                      </div>
                    </div>

                    <div className="form-row-split">
                      <div className="form-row">
                        <label htmlFor="tr-email">Email address</label>
                        <input
                          id="tr-email"
                          type="email"
                          autoComplete="email"
                          maxLength={160}
                          value={form.email}
                          onChange={(e) => update("email", e.target.value)}
                          aria-invalid={Boolean(errors.email)}
                          aria-describedby={
                            errors.email ? "tr-email-error" : undefined
                          }
                        />
                        {errors.email && (
                          <span id="tr-email-error" className="form-error">
                            {errors.email}
                          </span>
                        )}
                      </div>
                      <div className="form-row">
                        <label htmlFor="tr-phone">Phone number</label>
                        <input
                          id="tr-phone"
                          type="tel"
                          autoComplete="tel"
                          maxLength={30}
                          value={form.phone}
                          onChange={(e) => update("phone", e.target.value)}
                          aria-invalid={Boolean(errors.phone)}
                          aria-describedby={
                            errors.phone ? "tr-phone-error" : undefined
                          }
                        />
                        {errors.phone && (
                          <span id="tr-phone-error" className="form-error">
                            {errors.phone}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="form-row-split">
                      <div className="form-row">
                        <label htmlFor="tr-faculty">Faculty</label>
                        <select
                          id="tr-faculty"
                          value={form.faculty}
                          onChange={(e) => update("faculty", e.target.value)}
                        >
                          <option value="">Select your faculty</option>
                          {facultyNames.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="form-row">
                        <label htmlFor="tr-gender">Gender (optional)</label>
                        <select
                          id="tr-gender"
                          value={form.gender}
                          onChange={(e) => update("gender", e.target.value)}
                        >
                          <option value="">Prefer not to say</option>
                          {GENDERS.map((gender) => (
                            <option key={gender} value={gender}>
                              {gender}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="form-row-split">
                      <div className="form-row">
                        <label htmlFor="tr-dept">Department</label>
                        <input
                          id="tr-dept"
                          type="text"
                          maxLength={120}
                          value={form.department}
                          onChange={(e) =>
                            update("department", e.target.value)
                          }
                        />
                      </div>
                      <div className="form-row">
                        <label htmlFor="tr-programme">Programme</label>
                        <input
                          id="tr-programme"
                          type="text"
                          maxLength={120}
                          value={form.programme}
                          onChange={(e) => update("programme", e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  {needsInstitution && (
                    <div className="tr-block">
                      <p className="eyebrow">Step 3 — The recipient</p>
                      <h2 className="tr-step-title">
                        Where should it be sent?
                      </h2>

                      <div className="form-row">
                        <label htmlFor="tr-inst">
                          Institution or employer name
                        </label>
                        <input
                          id="tr-inst"
                          type="text"
                          maxLength={160}
                          value={form.institutionName}
                          onChange={(e) =>
                            update("institutionName", e.target.value)
                          }
                          aria-invalid={Boolean(errors.institutionName)}
                          aria-describedby={
                            errors.institutionName
                              ? "tr-inst-error"
                              : undefined
                          }
                        />
                        {errors.institutionName && (
                          <span id="tr-inst-error" className="form-error">
                            {errors.institutionName}
                          </span>
                        )}
                      </div>

                      <div className="form-row">
                        <label htmlFor="tr-inst-address">
                          Full postal address
                        </label>
                        <textarea
                          id="tr-inst-address"
                          rows={3}
                          maxLength={400}
                          value={form.institutionAddress}
                          onChange={(e) =>
                            update("institutionAddress", e.target.value)
                          }
                          aria-invalid={Boolean(errors.institutionAddress)}
                          aria-describedby={
                            errors.institutionAddress
                              ? "tr-inst-address-error"
                              : undefined
                          }
                        />
                        {errors.institutionAddress && (
                          <span
                            id="tr-inst-address-error"
                            className="form-error"
                          >
                            {errors.institutionAddress}
                          </span>
                        )}
                      </div>

                      <div className="form-row-split">
                        <div className="form-row">
                          <label htmlFor="tr-inst-email">
                            Recipient email (optional)
                          </label>
                          <input
                            id="tr-inst-email"
                            type="email"
                            maxLength={160}
                            value={form.institutionEmail}
                            onChange={(e) =>
                              update("institutionEmail", e.target.value)
                            }
                          />
                        </div>
                        <div className="form-row">
                          <label htmlFor="tr-country">
                            Destination country
                          </label>
                          <input
                            id="tr-country"
                            type="text"
                            maxLength={80}
                            placeholder={isInternationalTranscript ? "e.g. Canada" : "Nigeria"}
                            value={form.destinationCountry}
                            onChange={(e) =>
                              update("destinationCountry", e.target.value)
                            }
                          />
                        </div>
                      </div>

                      {isInternationalTranscript && (
                        <div className="form-row-split">
                          <div className="form-row">
                            <label htmlFor="tr-wes">
                              WES reference (if applicable)
                            </label>
                            <input
                              id="tr-wes"
                              type="text"
                              maxLength={60}
                              value={form.wesReference}
                              onChange={(e) =>
                                update("wesReference", e.target.value)
                              }
                            />
                          </div>
                          <div className="form-row">
                            <label htmlFor="tr-ddr">DDR code (if applicable)</label>
                            <input
                              id="tr-ddr"
                              type="text"
                              maxLength={60}
                              value={form.ddrCode}
                              onChange={(e) =>
                                update("ddrCode", e.target.value)
                              }
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="tr-block">
                    <p className="eyebrow">
                      Step {needsInstitution ? "4" : "3"} — Payment
                    </p>
                    <h2 className="tr-step-title">Pay the fee</h2>
                    <p className="tr-block-note">
                      {selected ? (
                        <>
                          Pay {money(selected.fee)} into the account below, then
                          upload your evidence of payment. Your request is only
                          processed once the Bursary has confirmed the payment. A
                          late-collection fee of {money(LATE_COLLECTION_FEE)}{" "}
                          applies to documents left uncollected beyond one year.
                        </>
                      ) : (
                        <>
                          Choose a document above to see its fee. A
                          late-collection fee of {money(LATE_COLLECTION_FEE)}{" "}
                          applies to documents left uncollected beyond one year.
                        </>
                      )}
                    </p>

                    <dl className="tr-payment">
                      <div>
                        <dt>Account name</dt>
                        <dd>{PAYMENT.accountName}</dd>
                      </div>
                      <div>
                        <dt>Bank</dt>
                        <dd>{PAYMENT.bankName}</dd>
                      </div>
                      <div>
                        <dt>Account number</dt>
                        <dd>{PAYMENT.accountNumber}</dd>
                      </div>
                      <div>
                        <dt>Amount</dt>
                        <dd>{selected ? money(selected.fee) : "—"}</dd>
                      </div>
                    </dl>

                    <div className="tr-uploads">
                      <UploadSlot
                        id="tr-certificate"
                        label="Certificate or supporting document"
                        help={`PDF or image, up to ${MAX_UPLOAD_MB} MB.`}
                        slot={uploads.certificateUrl}
                        onChange={(e) => handleUpload("certificateUrl", e)}
                        onClear={() => clearUpload("certificateUrl")}
                      />
                      <UploadSlot
                        id="tr-payment"
                        label="Proof of payment"
                        help={`A receipt or bank transfer screenshot. PDF or image, up to ${MAX_UPLOAD_MB} MB.`}
                        slot={uploads.paymentProofUrl}
                        onChange={(e) => handleUpload("paymentProofUrl", e)}
                        onClear={() => clearUpload("paymentProofUrl")}
                      />
                    </div>

                    <div className="form-row">
                      <label htmlFor="tr-notes">
                        Anything else we should know? (optional)
                      </label>
                      <textarea
                        id="tr-notes"
                        rows={3}
                        maxLength={800}
                        value={form.notes}
                        onChange={(e) => update("notes", e.target.value)}
                      />
                    </div>
                  </div>

                  {status === "error" && serverError && (
                    <div className="form-success form-failure" role="alert">
                      {serverError}
                    </div>
                  )}

                  <div className="tr-submit">
                    <button
                      type="submit"
                      className="btn btn-oxblood"
                      disabled={status === "sending"}
                    >
                      {status === "sending" ? "Submitting…" : "Submit request"}
                    </button>
                    {!uploaded && (
                      <p className="tr-submit-note">
                        You can submit now and upload your proof of payment
                        later, but the request will not be processed until it is
                        received.
                      </p>
                    )}
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div role="tabpanel" aria-label="Track a request">
              <form className="tr-track" onSubmit={handleTrack} noValidate>
                <p className="eyebrow">Check the progress</p>
                <h2 className="tr-step-title">Track your request</h2>
                <p className="tr-block-note">
                  Enter the reference number from your submission alongside the
                  matriculation number you applied with.
                </p>

                <div className="form-row">
                  <label htmlFor="tr-track-ref">Reference number</label>
                  <input
                    id="tr-track-ref"
                    type="text"
                    maxLength={40}
                    placeholder="ACU-TR-2026-XXXXXX"
                    value={track.reference}
                    onChange={(e) =>
                      setTrack((prev) => ({
                        ...prev,
                        reference: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="form-row">
                  <label htmlFor="tr-track-matric">
                    Matriculation number
                  </label>
                  <input
                    id="tr-track-matric"
                    type="text"
                    maxLength={40}
                    value={track.matricNumber}
                    onChange={(e) =>
                      setTrack((prev) => ({
                        ...prev,
                        matricNumber: e.target.value,
                      }))
                    }
                  />
                </div>

                {track.state === "error" && track.error && (
                  <div className="form-success form-failure" role="alert">
                    {track.error}
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-navy"
                  disabled={track.state === "loading"}
                >
                  {track.state === "loading"
                    ? "Looking up…"
                    : "Check status"}
                </button>
              </form>

              {track.result && <TrackResult result={track.result} />}
            </div>
          )}
        </div>
      </section>

      {info?.sections && info.sections.length > 0 && (
        <Reveal as="section" variant="up" className="section section-cream">
          <div className="container tr-info">
            <p className="eyebrow">How it works</p>
            <h2>What happens to your request</h2>
            <div className="tr-info-grid">
              {info.sections.map((section) => (
                <article key={section.heading}>
                  <h3>{section.heading}</h3>
                  {(section.paragraphs || []).map((paragraph, index) => (
                    <p key={index}>{paragraph}</p>
                  ))}
                  {section.list && section.list.length > 0 && (
                    <ul className="value-list">
                      {section.list.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
            <p className="tr-info-contact">
              Questions about an application? Email{" "}
              <a href={`mailto:${RECORDS_EMAIL}`}>{RECORDS_EMAIL}</a>. Applicants
              sending to WES can{" "}
              <a href={WES_URL} target="_blank" rel="noopener noreferrer">
                request delivery through the WES portal
              </a>
              .
            </p>
          </div>
        </Reveal>
      )}
    </>
  );
}

function UploadSlot({ id, label, help, slot, onChange, onClear }) {
  const busy = slot.state === "uploading";
  return (
    <div className="tr-upload">
      <label htmlFor={id}>{label}</label>
      {slot.state === "done" ? (
        <div className="tr-upload-done">
          <span>{slot.name}</span>
          <button type="button" onClick={onClear}>
            Remove
          </button>
        </div>
      ) : (
        <input
          id={id}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          onChange={onChange}
          disabled={busy}
        />
      )}
      {busy && <span className="tr-upload-hint">Uploading…</span>}
      {slot.state === "error" && (
        <span className="form-error">{slot.error}</span>
      )}
      {slot.state !== "error" && <span className="tr-upload-hint">{help}</span>}
    </div>
  );
}

function TrackResult({ result }) {
  const history = Array.isArray(result.history) ? result.history : [];
  const currentIndex = STATUS_FLOW.findIndex(
    (stage) => stage.key === result.status,
  );

  return (
    <div className="tr-result">
      <div className="tr-result-head">
        <div>
          <p className="eyebrow">{result.reference}</p>
          <h3 className="tr-result-title">{result.serviceLabel}</h3>
          <p className="tr-result-meta">
            Submitted {formatDate(result.createdAt)} ·{" "}
            {money(result.fee)}
          </p>
        </div>
        <span className="tr-badge">{statusLabel(result.status)}</span>
      </div>

      <ol className="tr-flow">
        {STATUS_FLOW.map((stage, index) => {
          const reached = currentIndex >= 0 && index <= currentIndex;
          const isCurrent = index === currentIndex;
          return (
            <li
              key={stage.key}
              className={`tr-flow-step${reached ? " is-reached" : ""}${
                isCurrent ? " is-current" : ""
              }`}
            >
              <span className="tr-flow-dot" aria-hidden="true" />
              <div>
                <strong>{stage.label}</strong>
                <p>{stage.description}</p>
              </div>
            </li>
          );
        })}
      </ol>

      {history.length > 0 && (
        <div className="tr-history">
          <h4>History</h4>
          <ul>
            {history.map((entry, index) => (
              <li key={`${entry.status}-${index}`}>
                <span>{statusLabel(entry.status)}</span>
                <time dateTime={entry.at}>{formatDate(entry.at)}</time>
                {entry.note && <em>{entry.note}</em>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
