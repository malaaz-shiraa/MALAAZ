import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, useState } from 'react';

import { api } from '../api/client.js';
import { CenterCard, typeLabels } from '../components/CenterCard.jsx';
import {
  CachedDataNotice,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import {
  distanceInKilometers,
  findNearestActiveAidCenter,
  formatDistance,
} from '../utils/geo.js';

const PAGE_SIZE = 24;
const CenterMap = lazy(() =>
  import('../components/CenterMap.jsx').then((module) => ({
    default: module.CenterMap,
  })),
);
const initialFilters = {
  search: '',
  governorate: '',
  city: '',
  type: '',
  status: '',
};
const normalize = (value) => value.trim().toLocaleLowerCase('ar');
const uniqueSorted = (items) =>
  [...new Set(items)].sort((first, second) =>
    first.localeCompare(second, 'ar'),
  );

function filterCenters(centers, filters) {
  const search = normalize(filters.search);
  return centers.filter((center) => {
    const matchesSearch =
      !search ||
      normalize(center.name).includes(search) ||
      normalize(center.location.city).includes(search);
    return (
      matchesSearch &&
      (!filters.governorate ||
        center.location.governorate === filters.governorate) &&
      (!filters.city || center.location.city === filters.city) &&
      (!filters.type || center.type === filters.type) &&
      (!filters.status || center.operationalStatus === filters.status)
    );
  });
}

export function CentersPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [view, setView] = useState('map');
  const [page, setPage] = useState(1);
  const [selectedCenterId, setSelectedCenterId] = useState('');
  const [userPosition, setUserPosition] = useState(null);
  const [locationState, setLocationState] = useState({ status: 'idle' });
  const centersQuery = useQuery({
    queryKey: ['centers', 'all'],
    queryFn: api.listAllCenters,
    staleTime: 5 * 60 * 1000,
  });

  const allCenters = centersQuery.data?.data ?? [];
  const governorates = useMemo(
    () => uniqueSorted(allCenters.map((center) => center.location.governorate)),
    [allCenters],
  );
  const cities = useMemo(
    () =>
      uniqueSorted(
        allCenters
          .filter(
            (center) =>
              !filters.governorate ||
              center.location.governorate === filters.governorate,
          )
          .map((center) => center.location.city),
      ),
    [allCenters, filters.governorate],
  );
  const filteredCenters = useMemo(
    () => filterCenters(allCenters, filters),
    [allCenters, filters],
  );
  const totalPages = Math.max(1, Math.ceil(filteredCenters.length / PAGE_SIZE));
  const visibleListCenters = filteredCenters.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );
  const selectedCenter = filteredCenters.find(
    (center) => center.id === selectedCenterId,
  );
  const selectedDistance =
    selectedCenter && userPosition
      ? distanceInKilometers(userPosition, selectedCenter.location)
      : null;

  const updateFilter = (key, value) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'governorate') next.city = '';
      return next;
    });
    setPage(1);
  };

  const locateNearestCenter = () => {
    if (!navigator.geolocation) {
      setLocationState({
        status: 'error',
        message: 'تحديد الموقع غير متاح. اختر مركزًا يدويًا من القائمة.',
      });
      return;
    }
    setLocationState({ status: 'loading' });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const position = {
          latitude: coords.latitude,
          longitude: coords.longitude,
        };
        const nearest = findNearestActiveAidCenter(allCenters, position);
        setUserPosition(position);
        if (!nearest) {
          setLocationState({
            status: 'error',
            message: 'لا يوجد مركز مساعدة نشط ضمن البيانات الحالية.',
          });
          return;
        }
        setSelectedCenterId(nearest.center.id);
        setFilters({
          ...initialFilters,
          type: 'aid_center',
          status: 'active',
        });
        setPage(1);
        setLocationState({
          status: 'success',
          message: `أقرب مركز مساعدة نشط يبعد ${formatDistance(nearest.distance)}.`,
        });
      },
      () =>
        setLocationState({
          status: 'error',
          message: 'تعذر الوصول إلى موقعك. يمكنك اختيار مركز يدويًا.',
        }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  return (
    <>
      <PageHeader
        eyebrow="خريطة الخدمات"
        title="اعثر على المساعدة حولك"
        description="استكشف مراكز المساعدة والمستشفيات والعيادات ونقاط المياه على الخريطة أو في القائمة."
      />
      <section className="section centers-discovery-section">
        <div className="container">
          <div className="filters-card map-filters" aria-label="فلاتر المراكز">
            <label className="search-field">
              <span>بحث</span>
              <input
                value={filters.search}
                onChange={(event) => updateFilter('search', event.target.value)}
                placeholder="اسم المركز أو المدينة"
              />
            </label>
            <label>
              <span>المحافظة</span>
              <select
                value={filters.governorate}
                onChange={(event) =>
                  updateFilter('governorate', event.target.value)
                }
              >
                <option value="">كل المحافظات</option>
                {governorates.map((governorate) => (
                  <option key={governorate} value={governorate}>
                    {governorate}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>المدينة</span>
              <select
                value={filters.city}
                onChange={(event) => updateFilter('city', event.target.value)}
              >
                <option value="">كل المدن</option>
                {cities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>نوع المكان</span>
              <select
                value={filters.type}
                onChange={(event) => updateFilter('type', event.target.value)}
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
                onChange={(event) => updateFilter('status', event.target.value)}
              >
                <option value="">كل الحالات</option>
                <option value="active">يعمل الآن</option>
                <option value="temporarily_closed">مغلق مؤقتًا</option>
                <option value="damaged">متضرر</option>
                <option value="permanently_unavailable">غير متاح</option>
              </select>
            </label>
          </div>

          {centersQuery.isLoading ? (
            <div className="map-loading-skeleton" aria-live="polite">
              <LoadingState label="جارٍ تحميل خريطة المراكز..." />
            </div>
          ) : centersQuery.isError ? (
            <ErrorState error={centersQuery.error} />
          ) : (
            <>
              {centersQuery.data.meta?.stale && <CachedDataNotice />}
              <div className="discovery-toolbar">
                <div className="view-switch" aria-label="طريقة العرض">
                  <button
                    className={view === 'map' ? 'active' : ''}
                    onClick={() => setView('map')}
                    aria-pressed={view === 'map'}
                  >
                    الخريطة
                  </button>
                  <button
                    className={view === 'list' ? 'active' : ''}
                    onClick={() => setView('list')}
                    aria-pressed={view === 'list'}
                  >
                    القائمة
                  </button>
                </div>
                <strong>{filteredCenters.length} مكانًا</strong>
                <button
                  type="button"
                  className="button secondary locate-action"
                  onClick={locateNearestCenter}
                  disabled={locationState.status === 'loading'}
                >
                  {locationState.status === 'loading'
                    ? 'جارٍ تحديد الموقع...'
                    : '⌖ أقرب مركز مساعدة'}
                </button>
              </div>
              {locationState.message && (
                <p
                  className={`location-feedback ${locationState.status}`}
                  role="status"
                >
                  {locationState.message} موقعك يبقى على جهازك فقط.
                </p>
              )}

              {filteredCenters.length === 0 ? (
                <EmptyState
                  title="لا توجد نتائج"
                  description="جرّب تعديل كلمات البحث أو الفلاتر."
                />
              ) : view === 'map' ? (
                <div className="map-discovery-layout">
                  <Suspense
                    fallback={
                      <div className="map-loading-skeleton">
                        <LoadingState label="جارٍ تجهيز الخريطة..." />
                      </div>
                    }
                  >
                    <CenterMap
                      centers={filteredCenters}
                      onSelect={setSelectedCenterId}
                      userPosition={userPosition}
                    />
                  </Suspense>
                  <aside className="map-detail-panel" aria-live="polite">
                    <label>
                      <span>اختيار يدوي</span>
                      <select
                        value={selectedCenter ? selectedCenterId : ''}
                        onChange={(event) =>
                          setSelectedCenterId(event.target.value)
                        }
                      >
                        <option value="">اختر مكانًا من النتائج</option>
                        {filteredCenters.map((center) => (
                          <option key={center.id} value={center.id}>
                            {center.name} - {center.location.city}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selectedCenter ? (
                      <CenterCard center={selectedCenter} />
                    ) : (
                      <div className="map-panel-placeholder">
                        <span>⌖</span>
                        <h2>اختر علامة على الخريطة</h2>
                        <p>ستظهر هنا بيانات المكان وحالته ورقم الهاتف.</p>
                      </div>
                    )}
                    {selectedDistance !== null && (
                      <p className="distance-badge">
                        المسافة التقريبية: {formatDistance(selectedDistance)}
                      </p>
                    )}
                    <div className="map-legend" aria-label="مفتاح الخريطة">
                      <strong>مفتاح الخريطة</strong>
                      {Object.entries(typeLabels).map(([type, label]) => (
                        <span key={type}>
                          <i className={`legend-symbol ${type}`} /> {label}
                        </span>
                      ))}
                      <small>العلامة الرمادية تعني أن المكان غير نشط.</small>
                    </div>
                  </aside>
                </div>
              ) : (
                <>
                  <div className="centers-grid">
                    {visibleListCenters.map((center) => (
                      <CenterCard key={center.id} center={center} />
                    ))}
                  </div>
                  <div className="pagination">
                    <button
                      className="button secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((current) => current - 1)}
                    >
                      السابق
                    </button>
                    <span>
                      صفحة {page} من {totalPages}
                    </span>
                    <button
                      className="button secondary"
                      disabled={page >= totalPages}
                      onClick={() => setPage((current) => current + 1)}
                    >
                      التالي
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
