import { FlaskConical } from 'lucide-react';

// Shown only in the team preview build (vite.preview.config.js defines
// VITE_PREVIEW_NOTICE); production builds compile it away.
export function PreviewNotice() {
  return (
    <div className="preview-notice" role="note">
      <FlaskConical aria-hidden="true" />
      <span>
        نسخة معاينة داخلية للفريق، وليست الخدمة الرسمية. لا تُدخل بيانات حقيقية
        لأشخاص.
      </span>
    </div>
  );
}
