import { Breadcrumbs } from './ui/DataDisplay.jsx';

export function PageHeader({
  eyebrow,
  title,
  description,
  icon: Icon,
  children,
}) {
  return (
    <section className="page-header">
      <div className="container">
        <div className="page-header-inner">
          {Icon && (
            <span className="page-header-icon" aria-hidden="true">
              <Icon />
            </span>
          )}
          <div className="page-header-copy">
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            <h1>{title}</h1>
            {description && <p>{description}</p>}
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}

export function StaffPageHeader({
  breadcrumbs,
  title,
  description,
  meta,
  actions,
}) {
  return (
    <header className="staff-page-header">
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}
      <div className="staff-page-header-row">
        <div className="staff-page-header-copy">
          <h1>{title}</h1>
          {description && <p>{description}</p>}
          {meta && <div className="staff-page-header-meta">{meta}</div>}
        </div>
        {actions && <div className="staff-page-header-actions">{actions}</div>}
      </div>
    </header>
  );
}
