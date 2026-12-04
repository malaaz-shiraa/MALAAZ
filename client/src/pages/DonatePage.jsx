import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  ChartPie,
  CircleCheck,
  CloudOff,
  HandCoins,
  Package,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { api } from '../api/client.js';
import { Alert } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { Select } from '../components/ui/Dropdown.jsx';
import { Field } from '../components/ui/Field.jsx';
import { formatDateTime, formatEgp, shortId } from '../lib/format.js';
import {
  donationChannelLabels,
  donorTypeLabels,
  labelFor,
  NEED_TYPES,
  needTypeLabels,
} from '../lib/labels.js';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { generateIdempotencyKey } from '../utils/idempotency-key.js';

// Citizen donation journey (POST /donations). Prototype payments, as in
// plan-add.pdf: the donation is RECORDED; no payment provider exists, so no
// money is collected and the page never says otherwise.

export const AMOUNT_PRESETS = [100, 250, 500, 1000];
export const MAX_AMOUNT = 10_000_000;
const MONEY_CHANNELS = [
  'vodafone_cash',
  'etisalat_cash',
  'orange_cash',
  'instapay',
  'bank_transfer',
  'card',
];
const STEPS = [
  { id: 'type', label: 'نوع التبرع' },
  { id: 'amount', label: 'القيمة' },
  { id: 'destination', label: 'الوجهة' },
  { id: 'donor', label: 'بياناتك' },
  { id: 'review', label: 'المراجعة' },
];

const ARABIC_DIGITS = /[٠-٩]/g;
// Arabic-Indic digits and the Arabic decimal separator are accepted.
export function parseAmount(text) {
  const normalized = String(text ?? '')
    .trim()
    .replace(ARABIC_DIGITS, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace('٫', '.')
    .replace(/[,،\s]/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value > 0 && value <= MAX_AMOUNT ? value : null;
}

// The exact body sent to the API, or null while something is missing.
export function buildDonation(form) {
  const amount = parseAmount(form.amount);
  if (amount === null) return null;
  const inKind = form.kind === 'in_kind';
  return {
    amount,
    channel: inKind ? 'in_kind' : form.channel,
    donor_type: form.donorType,
    donor_name: form.anonymous ? null : form.donorName.trim() || null,
    country: form.country.trim() || 'مصر',
    earmark_need_type:
      form.destination === 'earmarked' ? form.needType || null : null,
    earmark_center_id:
      form.destination === 'earmarked' ? form.centerId || null : null,
    in_kind_description: inKind ? form.inKindDescription.trim() : null,
  };
}

export function stepErrors(step, form) {
  const errors = {};
  if (step === 'amount') {
    if (parseAmount(form.amount) === null)
      errors.amount = `اكتب مبلغًا أكبر من صفر، بحد أقصى منزلتين عشريتين و${formatEgp(MAX_AMOUNT)}.`;
    if (form.kind === 'in_kind' && !form.inKindDescription.trim())
      errors.inKindDescription = 'صف ما تتبرع به (النوع والكمية).';
  }
  if (step === 'destination' && form.destination === 'earmarked') {
    if (!form.needType && !form.centerId)
      errors.destination = 'اختر بند احتياج أو مركزًا، أو اجعل التبرع عامًا.';
  }
  if (step === 'donor') {
    if (!form.anonymous && !form.donorName.trim())
      errors.donorName =
        'اكتب الاسم الذي يظهر للإدارة، أو اختر التبرع دون اسم.';
    if (form.kind === 'money' && !form.channel)
      errors.channel = 'اختر قناة التبرع.';
  }
  return errors;
}

const initialForm = (need) => ({
  kind: 'money',
  amount: '',
  inKindDescription: '',
  destination: NEED_TYPES.includes(need) ? 'earmarked' : 'general',
  needType: NEED_TYPES.includes(need) ? need : '',
  centerId: '',
  anonymous: true,
  donorName: '',
  donorType: 'individual',
  country: 'مصر',
  channel: '',
});

function ChoiceCard({ name, value, checked, onChange, title, description }) {
  return (
    <label className={`choice-card ${checked ? 'is-checked' : ''}`}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
      />
      <span className="choice-card-copy">
        <strong>{title}</strong>
        {description && <small>{description}</small>}
      </span>
    </label>
  );
}

function StepProgress({ index }) {
  return (
    <ol className="step-progress" aria-label="خطوات التبرع">
      {STEPS.map((step, position) => (
        <li
          key={step.id}
          className={
            position < index
              ? 'is-done'
              : position === index
                ? 'is-current'
                : ''
          }
          aria-current={position === index ? 'step' : undefined}
        >
          <span className="step-progress-index tabular" aria-hidden="true">
            {position + 1}
          </span>
          <span className="step-progress-label">{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

function ShortageHint({ onChoose }) {
  const shortages = useQuery({
    queryKey: ['funding-shortages'],
    queryFn: () => api.fundingShortages().then((result) => result.data),
    staleTime: 30_000,
  });
  const underfunded = shortages.data?.underfunded ?? [];
  if (!underfunded.length) return null;
  return (
    <Alert tone="warning" icon={TriangleAlert} title="بنود تحتاج دعمًا الآن">
      <span className="shortage-hint-actions">
        {underfunded.map((type) => (
          <button
            key={type}
            type="button"
            className="example-chip"
            onClick={() => onChoose(type)}
          >
            خصص تبرعك لبند {labelFor(needTypeLabels, type)}
          </button>
        ))}
      </span>
    </Alert>
  );
}

function DonationReceipt({ receipt, onAgain }) {
  return (
    <section className="section">
      <div className="container narrow">
        <div className="result-card" role="status">
          <span className="result-icon" aria-hidden="true">
            <CircleCheck />
          </span>
          <span className="eyebrow">تم تسجيل التبرع</span>
          <h1>شكرًا لك، سُجّل تبرعك في سجل ملاذ</h1>
          <Alert tone="warning" title="لم يتم تحصيل أي مبلغ">
            ملاذ غير متصل بأي بوابة دفع. سُجّل التبرع لمعالجته يدويًا لدى فريق
            المنصة وفي أرقام الشفافية، ولم يُخصم أو يُحصَّل أي مبلغ. لا ترسل أموالًا
            إلى أي رقم أو حساب يدّعي أنه تابع لملاذ بناءً على هذه الصفحة.
          </Alert>
          <dl className="review-list">
            <div>
              <dt>رقم المرجع</dt>
              <dd dir="ltr" className="tabular">
                {shortId(receipt.id)}
              </dd>
            </div>
            <div>
              <dt>القيمة</dt>
              <dd className="tabular">{formatEgp(receipt.amount)}</dd>
            </div>
            <div>
              <dt>القناة</dt>
              <dd>{labelFor(donationChannelLabels, receipt.channel)}</dd>
            </div>
            <div>
              <dt>الوجهة</dt>
              <dd>
                {receipt.earmarkNeedType || receipt.earmarkCenter
                  ? [
                      receipt.earmarkNeedType &&
                        `بند ${labelFor(needTypeLabels, receipt.earmarkNeedType)}`,
                      receipt.earmarkCenter?.name,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'تبرع عام لكل الاحتياجات'}
              </dd>
            </div>
            <div>
              <dt>وقت التسجيل</dt>
              <dd>{formatDateTime(receipt.createdAt)}</dd>
            </div>
          </dl>
          <div className="result-actions">
            <Link
              className={buttonClass({ variant: 'primary', size: 'lg' })}
              to="/transparency"
            >
              <ChartPie className="btn-glyph" aria-hidden="true" />
              صفحة الشفافية
            </Link>
            <Button size="lg" onClick={onAgain}>
              تبرع جديد
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function DonatePage() {
  const [searchParams] = useSearchParams();
  const { online } = useOffline();
  const [form, setForm] = useState(() => initialForm(searchParams.get('need')));
  const [stepIndex, setStepIndex] = useState(0);
  const [errors, setErrors] = useState({});
  const headingRef = useRef(null);
  const keyRef = useRef(null);
  const keyBodyRef = useRef(null);
  // Set synchronously: `isPending` only changes on the next render, so a
  // double click (or Enter + click) in one tick would otherwise send twice.
  const inFlightRef = useRef(false);
  const step = STEPS[stepIndex].id;

  const centers = useQuery({
    queryKey: ['active-aid-centers'],
    queryFn: () => api.listActiveAidCenters(),
    enabled: form.destination === 'earmarked',
    staleTime: 60_000,
  });

  const body = useMemo(() => buildDonation(form), [form]);
  const submission = useMutation({
    mutationFn: ({ donation, key }) => api.submitDonation(donation, key),
  });

  // Move focus to the step heading so screen readers announce the step.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [stepIndex]);

  const update = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
    setErrors({});
    // A changed donation is a new submission: never reuse the old key.
    if (submission.isError) submission.reset();
  };

  const next = () => {
    const found = stepErrors(step, form);
    setErrors(found);
    if (Object.keys(found).length === 0)
      setStepIndex((index) => Math.min(index + 1, STEPS.length - 1));
  };
  const back = () => {
    setErrors({});
    setStepIndex((index) => Math.max(index - 1, 0));
  };

  const confirm = () => {
    if (inFlightRef.current || submission.isPending || !body || !online) return;
    inFlightRef.current = true;
    // One key per donation: the same body always retries with the same key.
    const serialized = JSON.stringify(body);
    if (!keyRef.current || keyBodyRef.current !== serialized) {
      keyRef.current = generateIdempotencyKey();
      keyBodyRef.current = serialized;
    }
    submission.mutate(
      { donation: body, key: keyRef.current },
      {
        onSettled: () => {
          inFlightRef.current = false;
        },
      },
    );
  };

  const again = () => {
    keyRef.current = null;
    keyBodyRef.current = null;
    submission.reset();
    setForm(initialForm(null));
    setStepIndex(0);
  };

  if (submission.isSuccess)
    return <DonationReceipt receipt={submission.data.data} onAgain={again} />;

  const centerOptions = [
    { value: '', label: 'دون مركز محدد' },
    ...(centers.data?.data ?? []).map((center) => ({
      value: center.id,
      label: `${center.name} · ${center.location?.city ?? ''}`.trim(),
    })),
  ];
  const selectedCenter = centerOptions.find(
    (option) => option.value === form.centerId,
  );

  return (
    <>
      <PageHeader
        eyebrow="التبرع"
        title="ادعم الاستجابة الإنسانية"
        description="سجّل تبرعك ونوعه ووجهته ليعالجه فريق المنصة يدويًا. لا توجد بوابة دفع ولا يُحصَّل أي مبلغ عبر الموقع."
        icon={HandCoins}
      />
      <section className="section">
        <div className="container donate-layout">
          <div className="form-card donate-card">
            <Alert tone="warning" title="تسجيل فقط، دون دفع">
              يُسجَّل التبرع لمعالجته يدويًا لدى فريق المنصة، ولا يُحصَّل أي مبلغ عبر
              الموقع. لا تُطلب منك بيانات بطاقة أو حساب، ولا ترسل أموالًا إلى أي
              رقم أو حساب يدّعي أنه تابع لملاذ بناءً على هذه الصفحة.
            </Alert>
            <StepProgress index={stepIndex} />
            {!online && (
              <Alert tone="warning" icon={CloudOff} title="أنت غير متصل الآن">
                يحتاج تسجيل التبرع إلى اتصال بالإنترنت. لن يُحفظ التبرع على هذا
                الجهاز.
              </Alert>
            )}
            <h2 className="donate-step-title" ref={headingRef} tabIndex={-1}>
              {STEPS[stepIndex].label}
            </h2>

            {step === 'type' && (
              <fieldset className="choice-group">
                <legend className="visually-hidden">نوع التبرع</legend>
                <ChoiceCard
                  name="kind"
                  value="money"
                  checked={form.kind === 'money'}
                  onChange={(kind) => update({ kind })}
                  title="تبرع مالي"
                  description="مبلغ بالجنيه المصري عبر إحدى القنوات المعروضة."
                />
                <ChoiceCard
                  name="kind"
                  value="in_kind"
                  checked={form.kind === 'in_kind'}
                  onChange={(kind) => update({ kind, channel: '' })}
                  title="تبرع عيني"
                  description="مواد مثل بطاطين أو أغذية أو أدوية، بقيمة تقديرية."
                />
              </fieldset>
            )}

            {step === 'amount' && (
              <div className="stack">
                {form.kind === 'in_kind' && (
                  <Field
                    label="وصف التبرع العيني"
                    htmlFor="donation-description"
                    required
                    error={errors.inKindDescription}
                    hint="مثال: 50 بطانية و20 كرتونة مواد غذائية."
                  >
                    <textarea
                      id="donation-description"
                      rows="3"
                      maxLength={300}
                      value={form.inKindDescription}
                      onChange={(event) =>
                        update({ inKindDescription: event.target.value })
                      }
                      aria-invalid={errors.inKindDescription ? true : undefined}
                    />
                  </Field>
                )}
                {form.kind === 'money' && (
                  <div
                    className="amount-presets"
                    role="group"
                    aria-label="مبالغ مقترحة"
                  >
                    {AMOUNT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`amount-preset ${parseAmount(form.amount) === preset ? 'is-selected' : ''}`}
                        aria-pressed={parseAmount(form.amount) === preset}
                        onClick={() => update({ amount: String(preset) })}
                      >
                        <span className="tabular">{formatEgp(preset)}</span>
                      </button>
                    ))}
                  </div>
                )}
                <Field
                  label={
                    form.kind === 'in_kind'
                      ? 'القيمة التقديرية (جنيه)'
                      : 'مبلغ آخر (جنيه)'
                  }
                  htmlFor="donation-amount"
                  required
                  error={errors.amount}
                  hint="حتى منزلتين عشريتين، مثل 150 أو 75.50."
                >
                  <input
                    id="donation-amount"
                    className="input"
                    inputMode="decimal"
                    autoComplete="off"
                    dir="ltr"
                    value={form.amount}
                    onChange={(event) => update({ amount: event.target.value })}
                    aria-invalid={errors.amount ? true : undefined}
                  />
                </Field>
              </div>
            )}

            {step === 'destination' && (
              <div className="stack">
                <fieldset className="choice-group">
                  <legend className="visually-hidden">وجهة التبرع</legend>
                  <ChoiceCard
                    name="destination"
                    value="general"
                    checked={form.destination === 'general'}
                    onChange={(destination) =>
                      update({ destination, needType: '', centerId: '' })
                    }
                    title="تبرع عام"
                    description="يُوجَّه إلى أي احتياج حسب الأولوية."
                  />
                  <ChoiceCard
                    name="destination"
                    value="earmarked"
                    checked={form.destination === 'earmarked'}
                    onChange={(destination) => update({ destination })}
                    title="تبرع مخصص"
                    description="لبند احتياج محدد و/أو لمركز مساعدة بعينه."
                  />
                </fieldset>
                {form.destination === 'earmarked' && (
                  <>
                    <fieldset className="choice-group compact">
                      <legend className="field-label">بند الاحتياج</legend>
                      <ChoiceCard
                        name="need"
                        value=""
                        checked={form.needType === ''}
                        onChange={() => update({ needType: '' })}
                        title="أي بند"
                      />
                      {NEED_TYPES.map((type) => (
                        <ChoiceCard
                          key={type}
                          name="need"
                          value={type}
                          checked={form.needType === type}
                          onChange={(needType) => update({ needType })}
                          title={labelFor(needTypeLabels, type)}
                        />
                      ))}
                    </fieldset>
                    <Select
                      id="donation-center"
                      label="مركز المساعدة (اختياري)"
                      value={form.centerId}
                      options={centerOptions}
                      onChange={(centerId) => update({ centerId })}
                      placeholder={
                        centers.isLoading
                          ? 'جارٍ تحميل المراكز…'
                          : 'دون مركز محدد'
                      }
                      disabled={centers.isLoading}
                    />
                    {centers.isError && (
                      <p className="field-hint">
                        تعذر تحميل المراكز؛ يمكنك المتابعة دون مركز محدد.
                      </p>
                    )}
                  </>
                )}
                {errors.destination && (
                  <p className="field-error" role="alert">
                    {errors.destination}
                  </p>
                )}
              </div>
            )}

            {step === 'donor' && (
              <div className="stack">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={form.anonymous}
                    onChange={(event) =>
                      update({ anonymous: event.target.checked })
                    }
                  />
                  <span>
                    <strong>تبرع دون اسم</strong>
                    <small>
                      لا يُحفظ اسم. الاسم إن كتبته لا يظهر للعامة أبدًا.
                    </small>
                  </span>
                </label>
                {!form.anonymous && (
                  <Field
                    label="اسم المتبرع"
                    htmlFor="donor-name"
                    required
                    error={errors.donorName}
                    hint="يراه مديرو المنصة فقط."
                  >
                    <input
                      id="donor-name"
                      className="input"
                      maxLength={120}
                      autoComplete="name"
                      value={form.donorName}
                      onChange={(event) =>
                        update({ donorName: event.target.value })
                      }
                      aria-invalid={errors.donorName ? true : undefined}
                    />
                  </Field>
                )}
                <Select
                  id="donor-type"
                  label="صفة المتبرع"
                  value={form.donorType}
                  options={Object.entries(donorTypeLabels).map(
                    ([value, label]) => ({ value, label }),
                  )}
                  onChange={(donorType) => update({ donorType })}
                />
                <Field label="الدولة" htmlFor="donor-country">
                  <input
                    id="donor-country"
                    className="input"
                    maxLength={60}
                    value={form.country}
                    onChange={(event) =>
                      update({ country: event.target.value })
                    }
                  />
                </Field>
                {form.kind === 'money' ? (
                  <fieldset className="choice-group compact">
                    <legend className="field-label">قناة التبرع</legend>
                    {MONEY_CHANNELS.map((channel) => (
                      <ChoiceCard
                        key={channel}
                        name="channel"
                        value={channel}
                        checked={form.channel === channel}
                        onChange={(value) => update({ channel: value })}
                        title={labelFor(donationChannelLabels, channel)}
                      />
                    ))}
                    {errors.channel && (
                      <p className="field-error" role="alert">
                        {errors.channel}
                      </p>
                    )}
                  </fieldset>
                ) : (
                  <p className="field-hint">
                    القناة: {labelFor(donationChannelLabels, 'in_kind')}.
                  </p>
                )}
              </div>
            )}

            {step === 'review' && body && (
              <div className="stack">
                <dl className="review-list">
                  <div>
                    <dt>النوع</dt>
                    <dd>
                      {form.kind === 'in_kind' ? 'تبرع عيني' : 'تبرع مالي'}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      {form.kind === 'in_kind' ? 'القيمة التقديرية' : 'المبلغ'}
                    </dt>
                    <dd className="tabular">{formatEgp(body.amount)}</dd>
                  </div>
                  {body.in_kind_description && (
                    <div>
                      <dt>الوصف</dt>
                      <dd>{body.in_kind_description}</dd>
                    </div>
                  )}
                  <div>
                    <dt>الوجهة</dt>
                    <dd>
                      {body.earmark_need_type || body.earmark_center_id
                        ? [
                            body.earmark_need_type &&
                              `بند ${labelFor(needTypeLabels, body.earmark_need_type)}`,
                            body.earmark_center_id && selectedCenter?.label,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : 'تبرع عام لكل الاحتياجات'}
                    </dd>
                  </div>
                  <div>
                    <dt>القناة</dt>
                    <dd>{labelFor(donationChannelLabels, body.channel)}</dd>
                  </div>
                  <div>
                    <dt>المتبرع</dt>
                    <dd>
                      {body.donor_name ?? 'دون اسم'} ·{' '}
                      {labelFor(donorTypeLabels, body.donor_type)} ·{' '}
                      {body.country}
                    </dd>
                  </div>
                </dl>
                <Alert tone="info" icon={ShieldCheck} title="قبل التأكيد">
                  عند التأكيد يُسجَّل التبرع لمعالجته يدويًا فقط، ولا يُحصَّل أي مبلغ
                  لعدم وجود بوابة دفع. لا تُطلب منك بيانات بطاقة أو حساب.
                </Alert>
                {submission.isError && (
                  <Alert tone="danger" role="alert" title="لم يُسجَّل التبرع">
                    {submission.error?.status === 429
                      ? 'محاولات كثيرة خلال وقت قصير. انتظر دقيقة ثم أعد المحاولة.'
                      : submission.error?.code === 'EARMARK_CENTER_NOT_ELIGIBLE'
                        ? 'المركز المختار لم يعد متاحًا. ارجع واختر مركزًا آخر.'
                        : 'تعذر الاتصال. إعادة المحاولة آمنة: لن يُسجَّل التبرع مرتين.'}
                  </Alert>
                )}
              </div>
            )}

            <div className="donate-actions">
              {stepIndex > 0 && (
                <Button
                  icon={ArrowRight}
                  onClick={back}
                  disabled={submission.isPending}
                >
                  السابق
                </Button>
              )}
              {step !== 'review' ? (
                <Button variant="primary" iconEnd={ArrowLeft} onClick={next}>
                  التالي
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="lg"
                  icon={Package}
                  onClick={confirm}
                  loading={submission.isPending}
                  disabled={submission.isPending || !online || !body}
                >
                  {submission.isError ? 'إعادة المحاولة' : 'تأكيد تسجيل التبرع'}
                </Button>
              )}
            </div>
          </div>
          <aside className="donate-aside">
            <ShortageHint
              onChoose={(needType) => {
                update({ destination: 'earmarked', needType });
              }}
            />
            <div className="privacy-card">
              <ShieldCheck aria-hidden="true" />
              <div>
                <strong>الشفافية والخصوصية</strong>
                <p>
                  تظهر التبرعات للعامة كأرقام مجمعة فقط: لا أسماء ولا تبرعات
                  فردية.
                </p>
                <Link className="text-link" to="/transparency">
                  اطلع على أرقام الشفافية
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
