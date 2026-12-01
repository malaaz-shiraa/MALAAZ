// Single source of truth for user-facing Arabic labels of backend enum values.
// Keys mirror the API/Prisma enums exactly; never send these labels to the API.

export const centerTypeLabels = {
  aid_center: 'مركز مساعدة',
  hospital: 'مستشفى',
  clinic: 'عيادة',
  water_point: 'نقطة مياه',
};

export const centerStatusLabels = {
  active: 'يعمل الآن',
  temporarily_closed: 'مغلق مؤقتًا',
  damaged: 'متضرر',
  permanently_unavailable: 'غير متاح',
};

export const centerStatusTones = {
  active: 'success',
  temporarily_closed: 'warning',
  damaged: 'danger',
  permanently_unavailable: 'neutral',
};

export const requestStatusLabels = {
  new: 'جديد',
  in_review: 'قيد المراجعة',
  delivered: 'تم التسليم',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
};

export const requestStatusTones = {
  new: 'info',
  in_review: 'warning',
  delivered: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

export const needTypeLabels = {
  food: 'غذاء',
  medical: 'رعاية طبية',
  water: 'مياه',
  shelter: 'مأوى',
  other: 'احتياج آخر',
  unknown: 'غير مصنّف',
};

export const membershipRoleLabels = {
  ngo_admin: 'مدير المنظمة',
  ngo_operator: 'مشغّل عمليات',
  ngo_viewer: 'مُطّلع',
};

export const membershipRoleDescriptions = {
  ngo_admin: 'إدارة كاملة لطلبات مراكز المنظمة.',
  ngo_operator: 'مراجعة الطلبات وتحديث حالتها.',
  ngo_viewer: 'عرض الطلبات دون تعديل.',
};

export const staffRoleLabels = {
  platform_admin: 'مدير المنصة',
  ...membershipRoleLabels,
};

export const actorTypeLabels = {
  system: 'النظام',
  staff: 'فريق العمل',
  import: 'استيراد بيانات',
};

export const prioritySourceLabels = {
  ai_recommendation: 'توصية آلية',
  staff_override: 'تعديل يدوي من الفريق',
};

export const auditActionLabels = {
  organization_created: 'إنشاء المنظمة',
  organization_updated: 'تعديل بيانات المنظمة',
  organization_activation_changed: 'تغيير حالة تفعيل المنظمة',
  staff_created: 'إنشاء حساب',
  staff_activation_changed: 'تغيير حالة تفعيل الحساب',
  membership_created: 'إضافة عضوية',
  membership_updated: 'تعديل عضوية',
  membership_deactivated: 'تعطيل عضوية',
  sessions_revoked: 'إلغاء الجلسات',
  center_ownership_changed: 'تغيير ملكية مركز',
  staff_password_reset: 'إعادة تعيين كلمة المرور',
};

export function labelFor(map, value, fallback = 'غير محدد') {
  if (value === null || value === undefined || value === '') return fallback;
  return map[value] ?? value;
}

// Display-only banding of the numeric priority score returned by the API.
// The raw score is always shown next to the band.
export function priorityBand(score) {
  if (score === null || score === undefined) return null;
  if (score >= 70) return { key: 'high', label: 'عالية', tone: 'danger' };
  if (score >= 50) return { key: 'medium', label: 'متوسطة', tone: 'warning' };
  return { key: 'low', label: 'منخفضة', tone: 'neutral' };
}

export const aiAssessmentKindLabels = {
  classification: 'تصنيف الاحتياج',
  priority: 'اقتراح الأولوية',
};

export const aiProviderModeLabels = {
  mock: 'نموذج محاكاة ثابت',
  production: 'نموذج إنتاج',
  legacy_unknown: 'منقول من البيانات الأصلية',
};
