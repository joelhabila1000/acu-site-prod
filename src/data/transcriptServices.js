// Official transcript and academic-document services, with the university's
// fees for the 2026/2027 session. The server keeps the same fee table in
// server/src/controllers/transcriptApplications.js — keep the two in step, and
// treat the server copy as authoritative.

export const FEE_SESSION = "2026/2027";

export const TRANSCRIPT_SERVICES = [
  {
    id: "official-transcript-nigeria",
    title: "Official Transcript Within Nigeria",
    fee: 20000,
    icon: "file",
    description:
      "Sealed transcript sent directly to a Nigerian institution or employer.",
    needsInstitution: true,
  },
  {
    id: "official-transcript-international",
    title: "Official Transcript Outside Nigeria",
    fee: 50000,
    icon: "globe",
    description:
      "Sealed transcript posted to an institution or agency abroad, including WES.",
    needsInstitution: true,
  },
  {
    id: "student-transcript",
    title: "Student Transcript",
    fee: 20000,
    icon: "student",
    description:
      "Current record of results for students who are still studying.",
  },
  {
    id: "recommendation-letter",
    title: "Recommendation Letter",
    fee: 25000,
    icon: "letter",
    description:
      "Letter of recommendation addressed to a named institution or employer.",
    needsInstitution: true,
  },
  {
    id: "recommendation-letter-generic",
    title: "Recommendation Letter (To Whom It May Concern)",
    fee: 25000,
    icon: "letter",
    description:
      "General recommendation letter not addressed to a specific recipient.",
  },
  {
    id: "proficiency-english",
    title: "Proficiency in English",
    fee: 25000,
    icon: "check",
    description:
      "Certificate confirming that your degree was taught and examined in English.",
  },
  {
    id: "proficiency-english-generic",
    title: "Proficiency in English (To Whom It May Concern)",
    fee: 25000,
    icon: "check",
    description:
      "General English proficiency certificate for any recipient.",
  },
  {
    id: "verification-nigeria",
    title: "Verification Within Nigeria",
    fee: 15000,
    icon: "building",
    description:
      "Verification of your academic record for a Nigerian organisation.",
    needsInstitution: true,
  },
  {
    id: "verification-international",
    title: "Verification Outside Nigeria",
    fee: 20000,
    icon: "globe",
    description:
      "Verification of your academic record for an organisation abroad.",
    needsInstitution: true,
  },
  {
    id: "verification-current-student",
    title: "Verification Current Student",
    fee: 20000,
    icon: "student",
    description:
      "Confirmation of enrolment for a student still on the programme.",
  },
];

export function serviceById(id) {
  return TRANSCRIPT_SERVICES.find((service) => service.id === id) || null;
}

export const PAYMENT = {
  accountName: "ACU GRANT",
  bankName: "STANBIC IBTC",
  accountNumber: "9202409902",
};

export const WES_URL = "https://exchange.etx.ng/wesorg/ddb/wescanadaddr";
export const RECORDS_EMAIL = "academic.records@acu.edu.ng";

export const LATE_COLLECTION_FEE = 30000;

// Tracking stages, in order. The API returns `status` as one of these keys.
export const STATUS_FLOW = [
  {
    key: "submitted",
    label: "Application Submitted",
    description: "Your request has been received and is in the queue.",
  },
  {
    key: "payment_verification",
    label: "Payment Verification",
    description: "The Bursary is confirming your payment.",
  },
  {
    key: "under_review",
    label: "Under Review",
    description: "Academic Records is checking your details and documents.",
  },
  {
    key: "processing",
    label: "Processing by Examinations & Records",
    description: "Your document is being prepared and signed.",
  },
  {
    key: "ready",
    label: "Ready / Dispatched",
    description: "Your document is ready for collection or has been sent.",
  },
  {
    key: "completed",
    label: "Completed",
    description: "The request has been closed.",
  },
];

export function statusLabel(key) {
  const stage = STATUS_FLOW.find((entry) => entry.key === key);
  return stage ? stage.label : key;
}
