import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../api/client.js';
import {
  centerTypeLabels,
  centerVerificationLabels,
  needTypeLabels,
} from '../lib/labels.js';
import {
  allowedCategoriesForCenterType,
  defaultCategoriesForCenterType,
} from '../pages/assignment-locations.js';
import { FormDialog } from './ui/Dialog.jsx';
import { Field } from './ui/Field.jsx';
import { useToast } from './ui/Toast.jsx';

// Same lists and limits as the server (center-ownership.schemas.js); the
// server re-validates everything.
export const EGYPT_GOVERNORATES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'القليوبية',
  'الشرقية',
  'الدقهلية',
  'الغربية',
  'المنوفية',
  'البحيرة',
  'كفر الشيخ',
  'دمياط',
  'بورسعيد',
  'الإسماعيلية',
  'السويس',
  'شمال سيناء',
  'جنوب سيناء',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'الوادي الجديد',
  'مطروح',
];
const BOUNDS = { lat: [22, 31.7], lng: [24.7, 36.9] };

const errorMessages = {
  CONCURRENT_CENTER_CHANGE:
    'عدّل شخص آخر هذا المركز للتو. أغلق النافذة وأعد تحميل الصفحة ثم حاول مجددًا.',
  CENTER_UNCHANGED: 'لم تغيّر أي بيانات.',
  CENTER_TYPE_LOCKED:
    'لا يمكن تغيير نوع مركز له طلبات أو تبرعات مسجلة. أنشئ مركزًا جديدًا بالنوع الصحيح.',
  DEMONSTRATION_CENTER_READ_ONLY:
    'هذا سجل تجريبي ولا يمكن تعديله. أنشئ مركزًا حقيقيًا بدلًا منه.',
};

function readNumber(form, name) {
  const value = String(form.get(name) ?? '')
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace('٫', '.');
  return value === '' ? Number.NaN : Number(value);
}

// center: the admin center view (edit), or undefined (create).
export function CenterEditorDialog({ open, onClose, center, onSaved }) {
  const editing = Boolean(center);
  const [localError, setLocalError] = useState('');
  const [selectedType, setSelectedType] = useState(
    center?.type ?? 'aid_center',
  );
  const [selectedCategories, setSelectedCategories] = useState(
    () =>
      center?.supportedNeedTypes ??
      defaultCategoriesForCenterType(center?.type ?? 'aid_center'),
  );
  const queryClient = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body) =>
      editing ? api.updateCenter(center.id, body) : api.createCenter(body),
    onSuccess(result) {
      toast.success(editing ? 'تم حفظ بيانات المركز' : 'تمت إضافة المركز');
      queryClient.invalidateQueries({ queryKey: ['admin-centers'] });
      queryClient.invalidateQueries({ queryKey: ['center-ownership'] });
      queryClient.invalidateQueries({ queryKey: ['active-aid-centers'] });
      queryClient.invalidateQueries({
        queryKey: ['active-assignment-locations'],
      });
      onSaved?.(result.data);
      onClose();
    },
  });
  const serverError = save.isError
    ? (errorMessages[save.error?.code] ??
      (save.error?.code === 'CENTER_CATEGORIES_NOT_ALLOWED'
        ? 'بعض فئات المساعدة غير متوافقة مع نوع المركز.'
        : save.error?.code === 'VALIDATION_ERROR'
          ? 'راجع الحقول: الإحداثيات داخل مصر، والمحافظة من القائمة، والهاتف أرقام فقط.'
          : 'تعذر حفظ المركز. حاول مرة أخرى.'))
    : undefined;

  function submit(form) {
    const latitude = readNumber(form, 'latitude');
    const longitude = readNumber(form, 'longitude');
    if (
      !(latitude >= BOUNDS.lat[0] && latitude <= BOUNDS.lat[1]) ||
      !(longitude >= BOUNDS.lng[0] && longitude <= BOUNDS.lng[1])
    ) {
      setLocalError(
        'الإحداثيات خارج مصر. خط العرض بين 22 و31.7، وخط الطول بين 24.7 و36.9 (مثال: 30.0444، 31.2357).',
      );
      return;
    }
    setLocalError('');
    const fields = {
      name: String(form.get('name') ?? '').trim(),
      type: form.get('type'),
      governorate: form.get('governorate'),
      city: String(form.get('city') ?? '').trim(),
      latitude,
      longitude,
      phone: String(form.get('phone') ?? '').trim() || null,
      phonePublic: form.get('phonePublic') === 'on',
      managedBy: String(form.get('managedBy') ?? '').trim() || null,
    };
    if (!editing) {
      fields.verificationStatus =
        form.get('verificationStatus') ?? 'awaiting_verification';
      fields.supportedNeedTypes = selectedCategories;
      save.mutate(fields);
      return;
    }
    // Only what changed is sent, with the version the administrator saw.
    const before = {
      name: center.name,
      type: center.type,
      governorate: center.governorate,
      city: center.city,
      latitude: center.latitude,
      longitude: center.longitude,
      phone: center.phone ?? null,
      phonePublic: center.phonePublic,
      managedBy: center.managedBy ?? null,
    };
    const changed = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => value !== before[key]),
    );
    if (Object.keys(changed).length === 0) {
      setLocalError('لم تغيّر أي بيانات.');
      return;
    }
    save.mutate({
      ...changed,
      expectedUpdatedAt: center.updatedAt,
      reason: String(form.get('reason') ?? '').trim(),
    });
  }

  return (
    <FormDialog
      open={open}
      onClose={() => {
        if (save.isPending) return;
        setLocalError('');
        save.reset();
        onClose();
      }}
      title={editing ? 'تعديل بيانات المركز' : 'إضافة مركز'}
      description={
        editing
          ? 'يُسجَّل كل تعديل باسمك وسببه في سجل التدقيق. لتشغيل المركز أو إيقافه استخدم «حالة التشغيل».'
          : 'أضف مركزًا جديدًا مع تحديد حالة التحقق وفئات المساعدة المدعومة بشكل مستقل.'
      }
      submitLabel={editing ? 'حفظ التعديلات' : 'إضافة المركز'}
      loading={save.isPending}
      error={localError || serverError}
      size="lg"
      onSubmit={submit}
    >
      <Field label="اسم المركز" htmlFor="center-name" required>
        <input
          id="center-name"
          name="name"
          required
          maxLength="200"
          defaultValue={center?.name ?? ''}
          autoFocus
        />
      </Field>
      <div className="form-row">
        <Field label="النوع" htmlFor="center-type" required>
          <select
            id="center-type"
            name="type"
            required
            value={selectedType}
            onChange={(event) => {
              const nextType = event.target.value;
              setSelectedType(nextType);
              if (!editing)
                setSelectedCategories(defaultCategoriesForCenterType(nextType));
            }}
          >
            {Object.entries(centerTypeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="المحافظة" htmlFor="center-governorate" required>
          <select
            id="center-governorate"
            name="governorate"
            required
            defaultValue={center?.governorate ?? ''}
          >
            <option value="" disabled>
              اختر المحافظة
            </option>
            {EGYPT_GOVERNORATES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="المدينة أو الحي" htmlFor="center-city" required>
        <input
          id="center-city"
          name="city"
          required
          maxLength="120"
          defaultValue={center?.city ?? ''}
        />
      </Field>
      <div className="form-row">
        <Field
          label="خط العرض"
          htmlFor="center-latitude"
          required
          hint="بين 22 و31.7 (مثال: 30.0444)"
        >
          <input
            id="center-latitude"
            name="latitude"
            required
            inputMode="decimal"
            dir="ltr"
            defaultValue={center?.latitude ?? ''}
            aria-describedby="center-latitude-hint"
          />
        </Field>
        <Field
          label="خط الطول"
          htmlFor="center-longitude"
          required
          hint="بين 24.7 و36.9 (مثال: 31.2357)"
        >
          <input
            id="center-longitude"
            name="longitude"
            required
            inputMode="decimal"
            dir="ltr"
            defaultValue={center?.longitude ?? ''}
            aria-describedby="center-longitude-hint"
          />
        </Field>
      </div>
      <Field
        label="هاتف المركز"
        htmlFor="center-phone"
        hint="أرقام فقط، ويمكن الفصل بين أكثر من رقم بـ ; . اتركه فارغًا إن لم يكن معروفًا."
      >
        <input
          id="center-phone"
          name="phone"
          inputMode="tel"
          dir="ltr"
          maxLength="100"
          defaultValue={center?.phone ?? ''}
          aria-describedby="center-phone-hint"
        />
      </Field>
      <label className="check-row">
        <input
          type="checkbox"
          name="phonePublic"
          defaultChecked={center?.phonePublic ?? true}
        />
        <span>
          <strong>عرض الهاتف للعامة</strong>
          <small>
            فعّله فقط لرقم رسمي تحققت منه، لا لرقم محمول شخصي. الرقم غير المعروض
            يبقى محفوظًا ويراه مديرو المنصة.
          </small>
        </span>
      </label>
      <Field label="الجهة المشغّلة (اختياري)" htmlFor="center-managed-by">
        <input
          id="center-managed-by"
          name="managedBy"
          maxLength="200"
          defaultValue={center?.managedBy ?? ''}
        />
      </Field>
      {!editing && (
        <>
          <Field label="حالة التحقق" htmlFor="center-verification-status">
            <select
              id="center-verification-status"
              name="verificationStatus"
              defaultValue="awaiting_verification"
            >
              {Object.entries(centerVerificationLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </Field>
          <fieldset className="form-stack">
            <legend>فئات المساعدة المدعومة</legend>
            <div className="badge-row">
              {allowedCategoriesForCenterType(selectedType).map((need) => (
                <label key={need} className="check-row">
                  <input
                    type="checkbox"
                    checked={selectedCategories.includes(need)}
                    onChange={(event) =>
                      setSelectedCategories((current) =>
                        event.target.checked
                          ? [...current, need]
                          : current.filter((item) => item !== need),
                      )
                    }
                  />
                  <span>{needTypeLabels[need]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      {editing && (
        <Field label="سبب التعديل" htmlFor="center-edit-reason" required>
          <textarea
            id="center-edit-reason"
            name="reason"
            required
            maxLength="1000"
            rows="2"
          />
        </Field>
      )}
    </FormDialog>
  );
}
