import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

import { Button } from './ui/Button.jsx';

export function TrackingCodeBox({ code, label = 'كود المتابعة' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="tracking-code-box">
      <span className="tracking-code-label">{label}</span>
      <div className="tracking-code" dir="ltr">
        {code}
      </div>
      <Button
        variant={copied ? 'soft' : 'primary'}
        icon={copied ? Check : Copy}
        onClick={copy}
        aria-live="polite"
      >
        {copied ? 'تم نسخ الكود' : 'نسخ الكود'}
      </Button>
    </div>
  );
}
