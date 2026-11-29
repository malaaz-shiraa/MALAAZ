import { Compass, House } from 'lucide-react';
import { Link } from 'react-router';

import { EmptyState } from '../components/Feedback.jsx';
import { buttonClass } from '../components/ui/Button.jsx';

export function NotFoundPage() {
  return (
    <section className="section">
      <div className="container narrow">
        <EmptyState
          icon={Compass}
          headingLevel={1}
          title="الصفحة غير موجودة"
          description="ربما تغير الرابط أو لم يعد متاحًا. يمكنك العودة إلى الرئيسية أو البحث عن مركز مساعدة."
          action={
            <>
              <Link className={buttonClass({ variant: 'primary' })} to="/">
                <House className="btn-glyph" aria-hidden="true" />
                العودة إلى الرئيسية
              </Link>
              <Link className={buttonClass()} to="/centers">
                مراكز المساعدة
              </Link>
            </>
          }
        />
      </div>
    </section>
  );
}
