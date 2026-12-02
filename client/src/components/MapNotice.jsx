import { CloudOff, List, MapPinOff } from 'lucide-react';

import { buttonClass } from './ui/Button.jsx';

// Shared notice when the base map cannot be shown (offline, tile server
// failing, or the map itself failed to load). Kept out of CenterMap.jsx so
// pages can use it without pulling Leaflet into their bundle.
export function MapUnavailableNotice({ reason, onShowList }) {
  const Icon = reason === 'offline' ? CloudOff : MapPinOff;
  return (
    <div className="map-tiles-notice" role="status">
      <Icon aria-hidden="true" />
      <p>
        {reason === 'offline'
          ? 'أنت غير متصل، لذا لا تظهر خريطة الأساس. المراكز معروضة، وقائمة المراكز تعمل دون اتصال.'
          : 'تعذر تحميل خريطة الأساس حاليًا. المراكز ما زالت معروضة، ويمكنك استخدام القائمة.'}
      </p>
      {onShowList && (
        <button
          type="button"
          className={buttonClass({ size: 'sm' })}
          onClick={onShowList}
        >
          <List className="btn-glyph" aria-hidden="true" />
          عرض قائمة المراكز
        </button>
      )}
    </div>
  );
}
