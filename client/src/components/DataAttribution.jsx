// Center data imported from OpenStreetMap is © OpenStreetMap contributors
// and available under the Open Database License (ODbL); the attribution must
// be visible wherever the data is shown (https://osmfoundation.org/wiki/Licence/Attribution_Guidelines).
export function OsmDataAttribution({ className = '' }) {
  return (
    <p className={`data-attribution ${className}`}>
      بيانات معظم المراكز مصدرها{' '}
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
        lang="en"
        dir="ltr"
      >
        © OpenStreetMap contributors
      </a>
      ، وهي متاحة بترخيص{' '}
      <a
        href="https://opendatacommons.org/licenses/odbl/"
        target="_blank"
        rel="noopener noreferrer"
        lang="en"
        dir="ltr"
      >
        ODbL
      </a>
      . قد تكون البيانات قديمة؛ تأكد من حالة المركز قبل التوجه إليه.
    </p>
  );
}
