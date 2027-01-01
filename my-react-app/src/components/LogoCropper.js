import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

const FRAME = 300;
const MAX_ZOOM = 10; // times the size at which the picture fills the square

/** Keep the picture over the square; a side smaller than the square stays centred. */
const place = (pos, shown) => (shown <= FRAME ? (FRAME - shown) / 2 : Math.min(0, Math.max(FRAME - shown, pos)));

/**
 * Pick a square out of a picture: drag to move, wheel or + / - to zoom.
 * onDone gets the square in fractions of the picture: x and size of its width, y of its height.
 */
export default function LogoCropper({ image, busy, onCancel, onDone }) {
  const { width: W, height: H } = image;
  const fill = FRAME / Math.min(W, H);
  const min = FRAME / Math.max(W, H);
  const [view, setView] = useState({ scale: fill, x: place((FRAME - W * fill) / 2, W * fill), y: place((FRAME - H * fill) / 2, H * fill) });
  const drag = useRef(null);
  const frameRef = useRef(null);

  const zoom = (by) => setView((v) => {
    const scale = Math.min(fill * MAX_ZOOM, Math.max(min, v.scale * by));
    const k = scale / v.scale;
    const c = FRAME / 2;
    return { scale, x: place(c - (c - v.x) * k, W * scale), y: place(c - (c - v.y) * k, H * scale) };
  });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    const el = frameRef.current;
    const onWheel = (e) => { e.preventDefault(); zoomRef.current(e.deltaY < 0 ? 1.1 : 1 / 1.1); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 380 }} role="dialog" aria-label="Crop logo">
        <div className="modal-header"><h3>Crop Logo</h3></div>
        <div className="modal-body" style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>Move and zoom the photo so only the logo is inside the box.</p>
          <div
            ref={frameRef}
            data-testid="crop-frame"
            style={{ width: FRAME, height: FRAME, maxWidth: '100%', margin: '0 auto', position: 'relative', overflow: 'hidden', background: 'white', outline: '1px solid var(--gray-300)', cursor: 'grab', touchAction: 'none' }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y }; }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d) setView((v) => ({ ...v, x: place(d.x + e.clientX - d.px, W * v.scale), y: place(d.y + e.clientY - d.py, H * v.scale) }));
            }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
          >
            <img src={image.url} alt="" draggable={false} style={{ position: 'absolute', maxWidth: 'none', left: view.x, top: view.y, width: W * view.scale, height: H * view.scale }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 12 }}>
            <button type="button" className="btn btn-secondary btn-icon" aria-label="Zoom out" onClick={() => zoom(1 / 1.3)}><Minus size={18} /></button>
            Zoom
            <button type="button" className="btn btn-secondary btn-icon" aria-label="Zoom in" onClick={() => zoom(1.3)}><Plus size={18} /></button>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onDone({ x: -view.x / (W * view.scale), y: -view.y / (H * view.scale), size: FRAME / (W * view.scale) })}>
            {busy ? 'Uploading…' : 'Use This Logo'}
          </button>
        </div>
      </div>
    </div>
  );
}
