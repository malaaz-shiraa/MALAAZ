import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  centerStatusLabels,
  centerTypeLabels,
  labelFor,
} from '../lib/labels.js';
import { filterAssignmentLocations } from '../pages/assignment-locations.js';
import { distanceInKilometers, formatDistance } from '../utils/geo.js';
import { ErrorState, LoadingState } from './Feedback.jsx';

function distanceLabel(userPosition, location) {
  const lat = Number(location?.location?.latitude);
  const lng = Number(location?.location?.longitude);
  if (!userPosition || !Number.isFinite(lat) || !Number.isFinite(lng))
    return null;
  return formatDistance(
    distanceInKilometers(userPosition, { latitude: lat, longitude: lng }),
  );
}

export function LocationCombobox({
  id,
  label = 'الوجهة',
  locations = [],
  value = '',
  onChange,
  userPosition = null,
  loading = false,
  error,
  onRetry,
  required = false,
  placeholder = 'ابحث عن مستشفى أو مركز أو محافظة…',
}) {
  const generated = useId();
  const baseId = id ?? `location-${generated.replace(/:/g, '')}`;
  const listId = `${baseId}-listbox`;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const selected = locations.find((location) => location.id === value);
  const results = useMemo(
    () => filterAssignmentLocations(locations, { search }),
    [locations, search],
  );

  useEffect(() => setActiveIndex(0), [search]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function choose(location) {
    onChange(location.id, location);
    setSearch('');
    setOpen(false);
    inputRef.current?.focus();
  }

  function onKeyDown(event) {
    if (!open && ['ArrowDown', 'Enter'].includes(event.key)) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(results.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      choose(results[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className="location-combobox" ref={rootRef} dir="rtl">
      <label className="dropdown-label" htmlFor={baseId}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {loading ? (
        <LoadingState label="جارٍ تحميل المواقع المتاحة…" />
      ) : error ? (
        <ErrorState
          error={error}
          message="تعذر تحميل المواقع. أعد المحاولة."
          onRetry={onRetry}
        />
      ) : (
        <>
          <div className={`location-combobox-input ${open ? 'is-open' : ''}`}>
            <Search aria-hidden="true" />
            <input
              id={baseId}
              ref={inputRef}
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                open && results[activeIndex]
                  ? `${listId}-${results[activeIndex].id}`
                  : undefined
              }
              value={open ? search : (selected?.name ?? '')}
              placeholder={placeholder}
              required={required && !value}
              onFocus={() => {
                setOpen(true);
                if (selected) setSearch('');
              }}
              onChange={(event) => {
                const direct = locations.find(
                  (location) => location.id === event.target.value,
                );
                if (direct) {
                  choose(direct);
                  return;
                }
                setSearch(event.target.value);
                setOpen(true);
              }}
              onKeyDown={onKeyDown}
              autoComplete="off"
            />
            <button
              type="button"
              aria-label={open ? `إغلاق قائمة ${label}` : `فتح قائمة ${label}`}
              onClick={() => {
                setOpen((current) => !current);
                inputRef.current?.focus();
              }}
              onKeyDown={onKeyDown}
            >
              <ChevronDown aria-hidden="true" />
            </button>
          </div>
          {selected && !open && (
            <small className="location-combobox-selection">
              {labelFor(centerTypeLabels, selected.type)} —{' '}
              {selected.location?.governorate} —{' '}
              {labelFor(centerStatusLabels, selected.operationalStatus)}
              {distanceLabel(userPosition, selected)
                ? ` · يبعد ${distanceLabel(userPosition, selected)}`
                : ''}
            </small>
          )}
          {open && (
            <ul
              id={listId}
              className="location-combobox-results"
              role="listbox"
              onKeyDown={onKeyDown}
            >
              {results.length === 0 ? (
                <li className="location-combobox-empty">
                  لا توجد مواقع مطابقة للبحث
                </li>
              ) : (
                results.map((location, index) => (
                  <li
                    key={location.id}
                    id={`${listId}-${location.id}`}
                    role="option"
                    aria-selected={location.id === value}
                    className={[
                      index === activeIndex && 'is-active',
                      location.id === value && 'is-selected',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onPointerEnter={() => setActiveIndex(index)}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(location)}
                  >
                    <span className="location-combobox-result-text">
                      <strong>{location.name}</strong>
                      <small>
                        {labelFor(centerTypeLabels, location.type)} —{' '}
                        {location.location?.governorate}
                        {location.location?.city
                          ? ` / ${location.location.city}`
                          : ''}{' '}
                        —{' '}
                        {labelFor(
                          centerStatusLabels,
                          location.operationalStatus,
                        )}
                        {location.organization?.name
                          ? ` · ${location.organization.name}`
                          : ''}
                        {distanceLabel(userPosition, location)
                          ? ` · ${distanceLabel(userPosition, location)}`
                          : ''}
                      </small>
                    </span>
                    {location.id === value && <Check aria-hidden="true" />}
                  </li>
                ))
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
