// Shared display helpers.

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// URL-safe slug. Used to give news and event items a stable, shareable path
// when the record has no stored slug (events) or the content is bundled fallback.
export function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Medicine and Pharmacy are colleges rather than faculties, as are entries whose
// name already starts with "College of". Keeps the cards and detail page from
// calling them "Faculty of …" even when the stored name is just "Medicine".
const COLLEGE_NAMES = /^(medicine|pharmacy)\b/i;

export function isCollege(name) {
  const value = String(name || "").trim();
  const lower = value.toLowerCase();
  if (lower.startsWith("college of")) return true;
  if (lower.startsWith("faculty of ")) {
    return COLLEGE_NAMES.test(value.slice("faculty of ".length).trim());
  }
  return COLLEGE_NAMES.test(value);
}

export function institutionLabel(name) {
  const value = String(name || "").trim();
  const lower = value.toLowerCase();
  if (isCollege(value)) {
    if (lower.startsWith("college of")) return value;
    const bare = value.replace(/^(faculty|college) of\s+/i, "");
    return `College of ${bare}`;
  }
  return lower.startsWith("faculty of") ? value : `Faculty of ${value}`;
}

export function institutionKind(name) {
  return isCollege(name) ? "College" : "Faculty";
}
