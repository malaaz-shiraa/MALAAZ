import { Component } from 'react';

import { MapUnavailableNotice } from './MapNotice.jsx';

// Shared fallback when the map cannot render at all (e.g. its code chunk
// failed to load). Centers stay reachable through the list.
export class MapBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="map-frame map-frame-failed">
        <MapUnavailableNotice
          reason={globalThis.navigator?.onLine === false ? 'offline' : 'failed'}
          onShowList={this.props.onShowList}
        />
      </div>
    );
  }
}
