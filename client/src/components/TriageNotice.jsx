import { Hourglass } from 'lucide-react';

import { Alert } from './Feedback.jsx';

// Disclosed to the citizen whenever a request is received without a center:
// no verified aid center is available, so MALAZ staff review ("triage") the
// request and route it to a real one. It promises no response time.
export const TRIAGE_LABEL = 'قيد الفرز لدى فريق ملاذ';

export function TriageNotice({ variant = 'before', className = '' }) {
  return (
    <Alert
      tone="info"
      icon={Hourglass}
      className={className}
      title={
        variant === 'before'
          ? 'لا يوجد مركز مساعدة مُتحقق منه متاح الآن'
          : 'طلبك قيد الفرز'
      }
    >
      {variant === 'before'
        ? 'يمكنك إرسال طلبك الآن، وسيُستقبل «قيد الفرز» لدى فريق ملاذ ليُحال إلى مركز مساعدة حقيقي عند توفره. الاستلام لا يعني أن المساعدة مضمونة أو أن لها موعدًا محددًا.'
        : 'لم يُحدَّد مركز لطلبك بعد. سيراجعه فريق ملاذ ويحيله إلى مركز مساعدة حقيقي عند توفره. تابع حالته بكود المتابعة.'}{' '}
      في حالة الخطر المباشر اتصل بالإسعاف <b dir="ltr">123</b>.
    </Alert>
  );
}
