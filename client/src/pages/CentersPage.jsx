import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../api/client.js';
import { CenterCard } from '../components/CenterCard.jsx';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';

export function CentersPage() {
  const [filters, setFilters] = useState({
    page: 1,
    pageSize: 12,
    search: '',
    governorate: '',
    city: '',
    type: '',
    status: '',
  });
  const centers = useQuery({
    queryKey: ['centers', filters],
    queryFn: () => api.listCenters(filters),
    placeholderData: keepPreviousData,
  });
  const update = (key, value) =>
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  return (
    <>
      <PageHeader
        eyebrow="دليل المراكز"
        title="الخدمات المتاحة حولك"
        description="ابحث في مراكز المساعدة والمستشفيات والعيادات ونقاط المياه."
      />
      <section className="section">
        <div className="container">
          <div className="filters-card">
            <label className="search-field">
              <span>بحث</span>
              <input
                value={filters.search}
                onChange={(event) => update('search', event.target.value)}
                placeholder="اسم المركز أو المدينة"
              />
            </label>
            <label>
              <span>المحافظة</span>
              <select
                value={filters.governorate}
                onChange={(event) => update('governorate', event.target.value)}
              >
                <option value="">الكل</option>
                <option value="القاهرة">القاهرة</option>
                <option value="الجيزة">الجيزة</option>
              </select>
            </label>
            <label>
              <span>المدينة</span>
              <input
                value={filters.city}
                onChange={(event) => update('city', event.target.value)}
                placeholder="كل المدن"
              />
            </label>
            <label>
              <span>نوع المكان</span>
              <select
                value={filters.type}
                onChange={(event) => update('type', event.target.value)}
              >
                <option value="">كل الأنواع</option>
                <option value="aid_center">مركز مساعدة</option>
                <option value="hospital">مستشفى</option>
                <option value="clinic">عيادة</option>
                <option value="water_point">نقطة مياه</option>
              </select>
            </label>
            <label>
              <span>الحالة</span>
              <select
                value={filters.status}
                onChange={(event) => update('status', event.target.value)}
              >
                <option value="">كل الحالات</option>
                <option value="active">يعمل الآن</option>
                <option value="temporarily_closed">مغلق مؤقتًا</option>
                <option value="damaged">متضرر</option>
                <option value="permanently_unavailable">غير متاح</option>
              </select>
            </label>
          </div>
          {centers.isLoading ? (
            <LoadingState label="جارٍ تحميل المراكز..." />
          ) : centers.isError ? (
            <ErrorState error={centers.error} />
          ) : centers.data.data.length === 0 ? (
            <EmptyState
              title="لا توجد نتائج"
              description="جرّب تعديل كلمات البحث أو الفلاتر."
            />
          ) : (
            <>
              <div className="results-heading">
                <strong>{centers.data.meta.total} مكانًا</strong>
                <span>
                  صفحة {centers.data.meta.page} من{' '}
                  {centers.data.meta.totalPages}
                </span>
              </div>
              <div className="centers-grid">
                {centers.data.data.map((center) => (
                  <CenterCard key={center.id} center={center} />
                ))}
              </div>
              <div className="pagination">
                <button
                  className="button secondary"
                  disabled={filters.page <= 1}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page - 1,
                    }))
                  }
                >
                  السابق
                </button>
                <span>{filters.page}</span>
                <button
                  className="button secondary"
                  disabled={filters.page >= centers.data.meta.totalPages}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page + 1,
                    }))
                  }
                >
                  التالي
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}
