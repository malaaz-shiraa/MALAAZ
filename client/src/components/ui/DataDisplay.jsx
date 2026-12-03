import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';

import { formatNumber } from '../../lib/format.js';
import { Button } from './Button.jsx';

export function Avatar({ name = '', size = 'md', tone = 'brand' }) {
  const initial = name.trim().slice(0, 1) || '؟';
  return (
    <span className={`avatar avatar-${size} avatar-${tone}`} aria-hidden="true">
      {initial}
    </span>
  );
}

export function Card({
  title,
  description,
  actions,
  className = '',
  children,
  as: Tag = 'section',
}) {
  return (
    <Tag className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-header">
          <div>
            {title && <h2 className="card-title">{title}</h2>}
            {description && <p className="card-description">{description}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </Tag>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
  icon: Icon,
  share,
  className = '',
  format = formatNumber,
}) {
  return (
    <article className={`stat-card stat-${tone} ${className}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && (
          <span className="stat-icon" aria-hidden="true">
            <Icon />
          </span>
        )}
      </div>
      <strong className="stat-value tabular">{format(value)}</strong>
      {share !== undefined && (
        <span className="stat-meter" aria-hidden="true">
          <span style={{ inlineSize: `${share}%` }} />
        </span>
      )}
      {hint && <span className="stat-hint">{hint}</span>}
    </article>
  );
}

export function DescriptionList({ items, columns = 2 }) {
  return (
    <dl className={`description-list cols-${columns}`}>
      {items.filter(Boolean).map(({ term, value, icon: Icon, ltr, full }) => (
        <div key={term} className={full ? 'span-full' : undefined}>
          <dt>
            {Icon && <Icon aria-hidden="true" />}
            {term}
          </dt>
          <dd dir={ltr ? 'ltr' : undefined}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Timeline({ items, empty = 'لا توجد أحداث مسجلة بعد.' }) {
  if (!items.length) return <p className="timeline-empty">{empty}</p>;
  return (
    <ol className="timeline">
      {items.map((item) => (
        <li
          key={item.id}
          className={`timeline-item tone-${item.tone ?? 'neutral'}`}
        >
          <span className="timeline-marker" aria-hidden="true" />
          <div className="timeline-content">
            <div className="timeline-title">{item.title}</div>
            {item.body && <div className="timeline-body">{item.body}</div>}
            <div className="timeline-meta">{item.meta}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Pagination({
  page,
  totalPages,
  onChange,
  total,
  label = 'نتيجة',
  className = '',
}) {
  const pages = Math.max(1, totalPages || 1);
  return (
    <nav className={`pagination ${className}`} aria-label="التنقل بين الصفحات">
      <span className="pagination-summary">
        {total !== undefined && (
          <>
            <span className="tabular">{formatNumber(total)}</span> {label}{' '}
            ·{' '}
          </>
        )}
        صفحة <span className="tabular">{page}</span> من{' '}
        <span className="tabular">{pages}</span>
      </span>
      <div className="pagination-controls">
        {/* In RTL "previous" points right and "next" points left. */}
        <Button
          size="sm"
          icon={ChevronRight}
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          السابق
        </Button>
        <Button
          size="sm"
          iconEnd={ChevronLeft}
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
        >
          التالي
        </Button>
      </div>
    </nav>
  );
}

export function Breadcrumbs({ items }) {
  return (
    <nav className="breadcrumbs" aria-label="مسار التنقل">
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {item.to && !last ? (
                <Link to={item.to}>{item.label}</Link>
              ) : (
                <span aria-current={last ? 'page' : undefined}>
                  {item.label}
                </span>
              )}
              {!last && (
                <ChevronLeft className="breadcrumbs-sep" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function Tabs({ tabs, label }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const baseId = useId();
  const refs = useRef({});
  const index = tabs.findIndex((tab) => tab.id === active);
  const focusTab = (nextIndex) => {
    const tab = tabs[(nextIndex + tabs.length) % tabs.length];
    setActive(tab.id);
    refs.current[tab.id]?.focus();
  };
  const current = tabs[index] ?? tabs[0];
  return (
    <div className="tabs">
      <div
        className="tabs-list"
        role="tablist"
        aria-label={label}
        onKeyDown={(event) => {
          // RTL: ArrowLeft moves forward, ArrowRight moves back.
          if (event.key === 'ArrowLeft') focusTab(index + 1);
          else if (event.key === 'ArrowRight') focusTab(index - 1);
          else if (event.key === 'Home') focusTab(0);
          else if (event.key === 'End') focusTab(tabs.length - 1);
          else return;
          event.preventDefault();
        }}
      >
        {tabs.map((tab) => {
          const selected = tab.id === current.id;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                refs.current[tab.id] = node;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className="tab"
              onClick={() => setActive(tab.id)}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span className="tab-count tabular">{tab.count}</span>
              )}
            </button>
          );
        })}
      </div>
      <div
        className="tabs-panel"
        role="tabpanel"
        id={`${baseId}-panel-${current.id}`}
        aria-labelledby={`${baseId}-tab-${current.id}`}
        tabIndex={0}
      >
        {current.content}
      </div>
    </div>
  );
}

export function BarList({ items, total, format = formatNumber }) {
  return (
    <ul className="bar-list">
      {items.map((item) => {
        const share = total ? Math.round((item.value / total) * 100) : 0;
        return (
          <li key={item.key}>
            <div className="bar-list-row">
              <span>{item.label}</span>
              <span className="bar-list-value">
                <strong className="tabular">{format(item.value)}</strong>
                <small className="tabular">{share}%</small>
              </span>
            </div>
            <span
              className={`bar-track tone-${item.tone ?? 'brand'}`}
              aria-hidden="true"
            >
              <span style={{ inlineSize: `${share}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// Column chart for counts over time. The visual is decorative for assistive
// technology; the same numbers are exposed as a real table. Values are shown
// as given; nothing is interpolated or estimated.
export function ColumnChart({ items, caption, valueLabel = 'العدد' }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <figure className="column-chart">
      <div className="column-chart-plot" aria-hidden="true">
        <span className="column-chart-max tabular">{formatNumber(max)}</span>
        <div className="column-chart-bars">
          {items.map((item) => (
            <div
              key={item.key}
              className="column-chart-col"
              title={`${item.label}: ${formatNumber(item.value)}`}
            >
              <span className="column-chart-value tabular">
                {item.value > 0 ? formatNumber(item.value) : ''}
              </span>
              <span
                className={`column-chart-bar ${item.value === 0 ? 'is-zero' : ''}`}
                style={{ blockSize: `${(item.value / max) * 100}%` }}
              />
              <span className="column-chart-label">{item.shortLabel}</span>
            </div>
          ))}
        </div>
      </div>
      <table className="visually-hidden">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">اليوم</th>
            <th scope="col">{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.key}>
              <th scope="row">{item.label}</th>
              <td>{formatNumber(item.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
