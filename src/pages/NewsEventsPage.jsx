import { useState, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PageHeader from "../components/PageHeader.jsx";
import { useNewsEvents } from "../data/cms.js";
import { useEventLive } from "../lib/useEventLive.js";
import "./NewsEvensPage.css";

function formatDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// A small "LIVE" chip on an event card while its live window is open.
function CardLiveBadge({ event }) {
  const { live } = useEventLive(event);
  if (!live) return null;
  return (
    <span className="news-live-badge">
      <span className="news-live-dot" aria-hidden="true" />
      Live
    </span>
  );
}

export default function NewsEventsPage() {
  const items = useNewsEvents();
  const [searchParams] = useSearchParams();
  // "View all news / events" deep-links land on the matching tab.
  const requestedTab = searchParams.get("type");
  const [filter, setFilter] = useState(
    requestedTab === "news" || requestedTab === "event" ? requestedTab : "all",
  );
  const [searchTerm, setSearchTerm] = useState("");

  const filtered = useMemo(() => {
    return items
      .filter((item) => filter === "all" || item.type === filter)
      .filter(
        (item) =>
          item.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
          (item.excerpt || "").toLowerCase().includes(searchTerm.toLowerCase()),
      )
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [items, filter, searchTerm]);

  return (
    <>
      <PageHeader
        crumb="News & Events"
        title="News & Events"
        lede="Stay informed about the latest happenings, announcements, and upcoming activities at Ajayi Crowther University."
      />

      <section className="section">
        <div className="container" style={{ maxWidth: 1100 }}>
          <div className="news-controls">
            <div className="news-tabs" role="tablist">
              {[
                { key: "all", label: "All" },
                { key: "news", label: "News" },
                { key: "event", label: "Events" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={filter === tab.key}
                  className={`news-tab ${filter === tab.key ? "is-active" : ""}`}
                  onClick={() => setFilter(tab.key)}
                  type="button"
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="news-search">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
              <input
                type="text"
                placeholder="Search news and events..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Search news and events"
              />
            </div>
          </div>

          <p className="news-count">
            Showing <strong>{filtered.length}</strong> of {items.length} items
          </p>

          {filtered.length > 0 ? (
            <div className="news-grid">
              {filtered.map((item) => (
                <Link
                  className="news-card"
                  key={item.id}
                  to={`/news/${item.slug}`}
                  aria-label={`Read: ${item.title}`}
                >
                  {item.image && (
                    <div className="news-card-image">
                      <img
                        src={item.image}
                        alt=""
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    </div>
                  )}
                  <div className="news-card-body">
                    <div className="news-card-top">
                      <span className={`news-badge news-badge--${item.type}`}>
                        {item.type === "news" ? "News" : "Event"}
                      </span>
                      {item.type === "event" && <CardLiveBadge event={item} />}
                      <span className="news-date">{formatDate(item.date)}</span>
                    </div>
                    <h3 className="news-title">{item.title}</h3>
                    <p className="news-excerpt">{item.excerpt}</p>
                    <span className="news-read-more">Read more →</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="news-empty">
              <p>No items match your search.</p>
              <button
                type="button"
                className="news-cta"
                onClick={() => {
                  setSearchTerm("");
                  setFilter("all");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
