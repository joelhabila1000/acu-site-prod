import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useNewsEvents } from "../data/cms.js";
import LiveEventPanel from "../components/LiveEventPanel.jsx";
import { useEventLive } from "../lib/useEventLive.js";
import "./NewsArticle.css";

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

// Turns any URL in the story text (Zoom/Meet links, group chats, external
// sites) into a real link. Trailing punctuation is kept outside the link so a
// sentence such as "Join at https://zoom.us/j/123." does not swallow the dot.
const URL_PATTERN = /https?:\/\/[^\s<>()]+|www\.[^\s<>()]+/gi;

function linkify(text, keyPrefix) {
  const nodes = [];
  const pattern = new RegExp(URL_PATTERN);
  let last = 0;
  let match = pattern.exec(text);

  while (match) {
    let url = match[0];
    let trailing = "";
    while (/[.,;:!?'"”’)\]]$/.test(url) && url.length) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }

    if (url) {
      if (match.index > last) nodes.push(text.slice(last, match.index));
      const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      nodes.push(
        <a
          key={`${keyPrefix}-${match.index}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {url}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    }

    last = match.index + match[0].length;
    match = pattern.exec(text);
  }

  if (last < text.length) nodes.push(text.slice(last));
  return nodes.length ? nodes : text;
}

export default function NewsArticle() {
  const { slug } = useParams();
  const items = useNewsEvents();
  const [photoIndex, setPhotoIndex] = useState(0);

  const item = useMemo(
    () => items.find((entry) => entry.slug === slug),
    [items, slug],
  );

  const live = useEventLive(item && item.type === "event" ? item : null);
  const livePill = live.live ? (
    <span className="article-live-badge">
      <span className="article-live-dot" aria-hidden="true" />
      Live now
    </span>
  ) : null;

  // Each article gets its own page title so links shared or indexed show the
  // story rather than the site-wide default.
  useEffect(() => {
    if (!item) return undefined;
    const previous = document.title;
    document.title = `${item.title} | Ajayi Crowther University`;

    // SEO keywords from the story's hashtags. Removed on unmount so the next
    // page is not stuck with this article's keywords.
    const keywords = (item.keywords || []).join(", ");
    let tag = document.head.querySelector('meta[name="keywords"]');
    const created = !tag;
    if (keywords) {
      if (!tag) {
        tag = document.createElement("meta");
        tag.setAttribute("name", "keywords");
        document.head.appendChild(tag);
      }
      tag.setAttribute("content", keywords);
    }

    return () => {
      document.title = previous;
      if (keywords && tag && created) tag.remove();
    };
  }, [item]);

  if (!item) {
    return (
      <section className="section">
        <div className="container article-missing">
          <h1>Story not found</h1>
          <p>
            We couldn't find that story. It may have been removed, or the link
            may be incorrect.
          </p>
          <Link to="/news" className="btn btn-navy">
            Back to News &amp; Events
          </Link>
        </div>
      </section>
    );
  }

  const photos =
    item.images && item.images.length
      ? item.images
      : item.image
        ? [{ url: item.image, caption: "" }]
        : [];
  const hero = photos[photoIndex] || photos[0] || null;

  const paragraphs = String(item.body || "")
    .split(/\n\n+/)
    .filter((paragraph) => paragraph.trim().length > 0);

  const related = items
    .filter((entry) => entry.slug !== item.slug)
    .slice(0, 3);

  return (
    <article className="article">
      <div className="container article-inner">
        <nav className="article-crumb" aria-label="Breadcrumb">
          <Link to="/news">News &amp; Events</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{item.title}</span>
        </nav>

        <header className="article-header">
          <div className="article-badges">
            <span className={`news-badge news-badge--${item.type}`}>
              {item.type === "news" ? "News" : "Event"}
            </span>
            {livePill}
          </div>
          <h1>{item.title}</h1>
          <div className="article-meta">
            <time>{formatDate(item.date)}</time>
            {item.type === "event" && item.startTime && (
              <span>
                {item.endTime
                  ? `${item.startTime} – ${item.endTime}`
                  : item.startTime}
              </span>
            )}
            {(item.venue || item.category) && (
              <span>{item.venue || item.category}</span>
            )}
          </div>
        </header>

        {hero && (
          <figure className="article-hero">
            <img src={hero.url} alt={hero.caption || item.title} />
            {hero.caption && <figcaption>{hero.caption}</figcaption>}
          </figure>
        )}

        {photos.length > 1 && (
          <div className="article-thumbs">
            {photos.map((photo, index) => (
              <button
                key={`${photo.url}-${index}`}
                type="button"
                className={`article-thumb ${index === photoIndex ? "is-active" : ""}`}
                onClick={() => setPhotoIndex(index)}
                aria-label={`Show photo ${index + 1} of ${photos.length}`}
                aria-current={index === photoIndex}
              >
                <img src={photo.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}

        {item.type === "event" && (
          <LiveEventPanel event={item} />
        )}

        <div className="article-body">
          {paragraphs.map((paragraph, index) => (
            <p key={index}>{linkify(paragraph, `p${index}`)}</p>
          ))}
        </div>

        {item.keywords && item.keywords.length > 0 && (
          <ul className="article-tags" aria-label="Tags">
            {item.keywords.map((tag) => (
              <li key={tag} className="article-tag">
                #{tag}
              </li>
            ))}
          </ul>
        )}

        <div className="article-actions">
          <Link to="/news" className="btn btn-navy">
            ← All news &amp; events
          </Link>
          <a
            className="btn btn-outline"
            href={typeof window !== "undefined" ? window.location.href : "#"}
            onClick={(event) => {
              if (navigator.clipboard) {
                event.preventDefault();
                navigator.clipboard.writeText(window.location.href);
                event.currentTarget.textContent = "Link copied";
              }
            }}
          >
            Copy link
          </a>
        </div>

        {related.length > 0 && (
          <section className="article-related">
            <h2>More from ACU</h2>
            <div className="article-related-grid">
              {related.map((entry) => (
                <Link
                  key={entry.id}
                  to={`/news/${entry.slug}`}
                  className="article-related-card"
                >
                  {entry.image && (
                    <img src={entry.image} alt="" loading="lazy" />
                  )}
                  <span className={`news-badge news-badge--${entry.type}`}>
                    {entry.type === "news" ? "News" : "Event"}
                  </span>
                  <h3>{entry.title}</h3>
                  <time>{formatDate(entry.date)}</time>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </article>
  );
}
