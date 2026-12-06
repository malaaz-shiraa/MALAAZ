import { useQuery } from '@tanstack/react-query';
import {
  CircleCheck,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPinned,
  Navigation,
  RotateCcw,
  SlidersHorizontal,
  TriangleAlert,
  Lock,
} from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';

import { MapBoundary } from '../components/MapBoundary.jsx';

import { api } from '../api/client.js';
import { CenterCard, typeLabels } from '../components/CenterCard.jsx';
import {
  CachedDataNotice,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/Feedback.jsx';
import { OsmDataAttribution } from '../components/DataAttribution.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Pagination } from '../components/ui/DataDisplay.jsx';
import { Field, SearchInput } from '../components/ui/Field.jsx';
import {
  distanceInKilometers,
  findNearestActiveAidCenter,
  formatDistance,
} from '../utils/geo.js';
import { countLabel, nouns } from '../lib/format.js';
import { centerTypeLabels, needTypeLabels } from '../lib/labels.js';
import {
  centerMatchesNeedTypes,
  normalizeLocationSearch,
} from './assignment-locations.js';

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
  needType: '',
  status: '',
};
const TYPE_SEARCH_ALIASES = {
  aid_center: 'aid center assistance center help center markaz',
  hospital: 'hospital mustashfa',
  clinic: 'clinic eyada',
  water_point: 'water point water station drinking water sabil',
};
const NEED_SEARCH_ALIASES = {
  water: 'water drinking water mayah',
  medical: 'medical treatment dawa',
  food: 'food meals akl',
  shelter: 'shelter housing mawa',
  other: 'other assistance',
};
const uniqueSorted = (items) =>
  [...new Set(items)].sort((first, second) =>
    first.localeCompare(second, 'ar'),
  );

function filterCenters(centers, filters) {
  const search = normalizeLocationSearch(filters.search);
  return centers.filter((center) => {
    const supported = center.supportedNeedTypes ?? [];
    const matchesSearch =
      !search ||
      [
        center.name,
        center.location.city,
        center.location.governorate,
        center.type,
        centerTypeLabels[center.type],
        TYPE_SEARCH_ALIASES[center.type],
        ...supported.map((need) => needTypeLabels[need]),
        ...supported.map((need) => NEED_SEARCH_ALIASES[need]),
        center.organization?.name,
      ]
        .filter(Boolean)
        .some((value) => normalizeLocationSearch(value).includes(search));
    return (
      matchesSearch &&
      (!filters.governorate ||
        center.location.governorate === filters.governorate) &&
      (!filters.city || center.location.city === filters.city) &&
      (!filters.type || center.type === filters.type) &&
      (!filters.needType ||
        centerMatchesNeedTypes(center, [filters.needType])) &&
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
  const [filtersOpen, setFiltersOpen] = useState(false);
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
  const activeFilterCount = [
    'governorate',
    'city',
    'type',
    'needType',
    'status',
  ].filter((key) => filters[key]).length;
  const hasFilters = activeFilterCount > 0 || filters.search.trim() !== '';

  const updateFilter = (key, value) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'governorate') next.city = '';
      return next;
    });
    setPage(1);
  };

  const resetFilters = () => {
    setFilters(initialFilters);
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
            message: 'لا يوجد موقع نشط ضمن البيانات الحالية.',
          });
          return;
        }
        setSelectedCenterId(nearest.center.id);
        setFilters({
          ...initialFilters,
          type: nearest.center.type,
          status: 'active',
        });
        setPage(1);
        setLocationState({
          status: 'success',
          message: `أقرب موقع نشط يبعد ${formatDistance(nearest.distance)}.`,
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

  const changePage = (next) => {
    setPage(next);
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <PageHeader
        eyebrow="خريطة الخدمات"
        title="اعثر على المساعدة حولك"
        description="استكشف مراكز المساعدة والمستشفيات والعيادات ونقاط المياه على الخريطة أو في القائمة."
        icon={MapPinned}
      />
      <section className="section centers-discovery-section">
        <div className="container">
          <div
            className={`discovery-filters ${filtersOpen ? 'is-open' : ''}`}
            role="search"
            aria-label="فلاتر المراكز"
            id="center-filters"
          >
            <Field label="بحث" htmlFor="center-search" className="search-field">
              <SearchInput
                id="center-search"
                value={filters.search}
                onChange={(event) => updateFilter('search', event.target.value)}
                onClear={() => updateFilter('search', '')}
                placeholder="اسم المركز أو المدينة"
              />
            </Field>
            <Field
              label="المحافظة"
              htmlFor="filter-governorate"
              className="optional-filter"
            >
              <select
                id="filter-governorate"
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
            </Field>
            <Field
              label="المدينة"
              htmlFor="filter-city"
              className="optional-filter"
            >
              <select
                id="filter-city"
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
            </Field>
            <Field
              label="نوع المكان"
              htmlFor="filter-type"
              className="optional-filter"
            >
              <select
                id="filter-type"
                value={filters.type}
                onChange={(event) => updateFilter('type', event.target.value)}
              >
                <option value="">كل الأنواع</option>
                <option value="aid_center">مركز مساعدة</option>
                <option value="hospital">مستشفى</option>
                <option value="clinic">عيادة</option>
                <option value="water_point">نقطة مياه</option>
              </select>
            </Field>
            <Field
              label="الاحتياج المدعوم"
              htmlFor="filter-need"
              className="optional-filter"
            >
              <select
                id="filter-need"
                value={filters.needType}
                onChange={(event) =>
                  updateFilter('needType', event.target.value)
                }
              >
                <option value="">كل الاحتياجات</option>
                <option value="water">مياه</option>
                <option value="medical">رعاية طبية</option>
                <option value="food">غذاء</option>
                <option value="shelter">مأوى</option>
                <option value="other">احتياج آخر</option>
              </select>
            </Field>
            <Field
              label="الحالة"
              htmlFor="filter-status"
              className="optional-filter"
            >
              <select
                id="filter-status"
                value={filters.status}
                onChange={(event) => updateFilter('status', event.target.value)}
              >
                <option value="">كل الحالات</option>
                <option value="active">يعمل الآن</option>
                <option value="temporarily_closed">مغلق مؤقتًا</option>
                <option value="damaged">متضرر</option>
                <option value="permanently_unavailable">غير متاح</option>
              </select>
            </Field>
          </div>

          {centersQuery.isLoading ? (
            <div className="map-loading-skeleton" aria-live="polite">
              <LoadingState label="جارٍ تحميل خريطة المراكز..." />
            </div>
          ) : centersQuery.isError ? (
            <div className="gap-top">
              <ErrorState
                error={centersQuery.error}
                onRetry={() => centersQuery.refetch()}
              />
            </div>
          ) : (
            <>
              <div className="discovery-toolbar">
                <div
                  className="segmented"
                  role="group"
                  aria-label="طريقة العرض"
                >
                  <button
                    type="button"
                    className={view === 'map' ? 'active' : ''}
                    onClick={() => setView('map')}
                    aria-pressed={view === 'map'}
                  >
                    <MapIcon aria-hidden="true" />
                    الخريطة
                  </button>
                  <button
                    type="button"
                    className={view === 'list' ? 'active' : ''}
                    onClick={() => setView('list')}
                    aria-pressed={view === 'list'}
                  >
                    <List aria-hidden="true" />
                    القائمة
                  </button>
                </div>
                <strong className="result-count" aria-live="polite">
                  {countLabel(filteredCenters.length, nouns.places)}
                </strong>
                <div className="toolbar-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={SlidersHorizontal}
                    className="filters-toggle"
                    onClick={() => setFiltersOpen((current) => !current)}
                    aria-expanded={filtersOpen}
                    aria-controls="center-filters"
                  >
                    {activeFilterCount
                      ? `الفلاتر (${activeFilterCount})`
                      : 'الفلاتر'}
                  </Button>
                  {hasFilters && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={RotateCcw}
                      onClick={resetFilters}
                    >
                      مسح الفلاتر
                    </Button>
                  )}
                  <Button
                    size="sm"
                    icon={LocateFixed}
                    className="locate-action"
                    onClick={locateNearestCenter}
                    loading={locationState.status === 'loading'}
                  >
                    {locationState.status === 'loading'
                      ? 'جارٍ تحديد الموقع...'
                      : 'أقرب مركز مساعدة'}
                  </Button>
                </div>
              </div>
              {centersQuery.data.meta?.stale && <CachedDataNotice />}
              {locationState.message && (
                <p
                  className={`location-feedback ${locationState.status}`}
                  role="status"
                >
                  {locationState.status === 'success' ? (
                    <CircleCheck aria-hidden="true" />
                  ) : (
                    <TriangleAlert aria-hidden="true" />
                  )}
                  {locationState.message} موقعك يبقى على جهازك فقط.
                </p>
              )}

              {filteredCenters.length === 0 ? (
                <EmptyState
                  title="لا توجد نتائج"
                  description="جرّب تعديل كلمات البحث أو الفلاتر."
                  icon={MapPinned}
                  action={
                    hasFilters && (
                      <Button icon={RotateCcw} onClick={resetFilters}>
                        مسح الفلاتر
                      </Button>
                    )
                  }
                />
              ) : view === 'map' ? (
                <div className="map-discovery-layout">
                  <div className="map-column">
                    <div className="map-legend" aria-label="مفتاح الخريطة">
                      <strong>مفتاح الخريطة</strong>
                      {Object.entries(typeLabels).map(([type, label]) => (
                        <span key={type}>
                          <i className={`legend-symbol ${type}`} /> {label}
                        </span>
                      ))}
                      <span>
                        <i className="legend-symbol inactive" /> غير نشط
                      </span>
                      <small>العلامة الرمادية تعني أن المكان غير نشط.</small>
                    </div>
                    <MapBoundary onShowList={() => setView('list')}>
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
                          selectedId={selectedCenterId}
                          onShowList={() => setView('list')}
                        />
                      </Suspense>
                    </MapBoundary>
                  </div>
                  <aside className="map-detail-panel" aria-live="polite">
                    <Field label="اختيار يدوي" htmlFor="manual-center">
                      <select
                        id="manual-center"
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
                    </Field>
                    {selectedCenter ? (
                      <CenterCard
                        center={selectedCenter}
                        compact
                        distance={selectedDistance}
                      />
                    ) : (
                      <div className="map-panel-placeholder">
                        <MapPinned aria-hidden="true" />
                        <h2>اختر علامة على الخريطة</h2>
                        <p>ستظهر هنا بيانات المكان وحالته ورقم الهاتف.</p>
                      </div>
                    )}
                    {selectedDistance !== null && (
                      <p className="distance-badge">
                        <Navigation aria-hidden="true" />
                        المسافة التقريبية: {formatDistance(selectedDistance)}
                      </p>
                    )}
                    <p className="panel-privacy">
                      <Lock aria-hidden="true" />
                      يُحسب أقرب مركز على جهازك. لا نرسل موقعك إلى الخادم ولا
                      نحفظه.
                    </p>
                  </aside>
                </div>
              ) : (
                <>
                  <div className="centers-grid">
                    {visibleListCenters.map((center) => (
                      <CenterCard
                        key={center.id}
                        center={center}
                        distance={
                          userPosition
                            ? distanceInKilometers(
                                userPosition,
                                center.location,
                              )
                            : null
                        }
                      />
                    ))}
                  </div>
                  {totalPages > 1 && (
                    <Pagination
                      className="standalone"
                      page={page}
                      totalPages={totalPages}
                      onChange={changePage}
                      total={filteredCenters.length}
                      label="مكان"
                    />
                  )}
                </>
              )}
            </>
          )}
          <OsmDataAttribution />
        </div>
      </section>
    </>
  );
}
