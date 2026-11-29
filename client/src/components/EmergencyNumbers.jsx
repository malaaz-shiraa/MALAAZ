import { Ambulance, Phone, ShieldAlert, Siren } from 'lucide-react';

// Shown first in the guide and on the home page: in a crisis, calling for
// help is the most urgent action. 23202 is the plan's demo number and must
// always be labelled as such.
export const emergencyNumbers = [
  { label: 'الإسعاف', number: '123', icon: Ambulance },
  { label: 'الشرطة', number: '122', icon: Siren },
  { label: 'ملاذ', number: '23202', icon: Phone, note: 'رقم تجريبي' },
];

export function EmergencyNumbers({ id = 'emergency-title', className = '' }) {
  return (
    <div className={`emergency-strip ${className}`} aria-labelledby={id}>
      <strong className="emergency-strip-title" id={id}>
        <ShieldAlert aria-hidden="true" />
        أرقام الطوارئ
      </strong>
      {emergencyNumbers.map(({ label, number, icon: Icon, note }) => (
        <a
          key={number}
          className="emergency-number"
          href={`tel:${number}`}
          aria-label={`اتصل بـ${label} ${number}${note ? ` (${note})` : ''}`}
        >
          <span className="emergency-number-icon" aria-hidden="true">
            <Icon />
          </span>
          <span>
            <span>{label}</span>
            <b dir="ltr">{number}</b>
            {note && <small>{note}</small>}
          </span>
        </a>
      ))}
    </div>
  );
}
