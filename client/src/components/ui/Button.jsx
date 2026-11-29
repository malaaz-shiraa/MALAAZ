export function buttonClass({
  variant = 'secondary',
  size = 'md',
  block = false,
  iconOnly = false,
  className = '',
} = {}) {
  return [
    'btn',
    `btn-${variant}`,
    size !== 'md' && `btn-${size}`,
    block && 'btn-block',
    iconOnly && 'btn-icon',
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

export function Spinner({ className = '' }) {
  return <span className={`spinner ${className}`} aria-hidden="true" />;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  block = false,
  icon: Icon,
  iconEnd: IconEnd,
  loading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...props
}) {
  const iconOnly = !children && Boolean(Icon);
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, block, iconOnly, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <Spinner />
      ) : (
        Icon && <Icon className="btn-glyph" aria-hidden="true" />
      )}
      {children}
      {IconEnd && <IconEnd className="btn-glyph" aria-hidden="true" />}
    </button>
  );
}
