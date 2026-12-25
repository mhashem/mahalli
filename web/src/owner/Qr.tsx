import { useMemo } from 'react';
import { encode } from 'uqr';

/** A code for the camera of another device, drawn here: the token in it goes to nobody else. */
export function Qr({ label, text }: { label: string; text: string }) {
  const { size, path } = useMemo(() => {
    const { data, size: n } = encode(text, { ecc: 'M', border: 4 });
    const dots = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])));
    return { size: n, path: dots.join('') };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      className="own-qr"
      width={264}
      height={264}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  );
}
