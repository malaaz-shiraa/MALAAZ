import { LayoutDashboard, ShieldX } from 'lucide-react';
import { Link } from 'react-router';

import { EmptyState } from '../components/Feedback.jsx';
import { buttonClass } from '../components/ui/Button.jsx';

export function AccessDeniedPage() {
  return (
    <div className="access-denied">
      <EmptyState
        icon={ShieldX}
        headingLevel={1}
        title="غير مصرح لك"
        description="لا تملك الصلاحية اللازمة لعرض هذه الصفحة. إذا كنت تحتاج إليها فتواصل مع مدير المنصة."
        action={
          <Link className={buttonClass({ variant: 'primary' })} to="/staff">
            <LayoutDashboard className="btn-glyph" aria-hidden="true" />
            العودة إلى النظرة العامة
          </Link>
        }
      />
    </div>
  );
}
