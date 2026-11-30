import { type ReactNode, useState } from 'react';

/** A bar chart drawn in SVG with the app's theme colours; click a bar to pick it. */
export default function Chart({ data, title, children }: { data: number[]; title?: string; children?: ReactNode; }) {
  const [picked, setPicked] = useState<number | null>(null);
  const max = Math.max(...data, 1);
  return (
    <figure style={{ margin: 0, padding: 12, border: '1px solid var(--color-border)', borderRadius: 8 }}>
      {title && <figcaption style={{ fontWeight: 600, marginBottom: 8 }}>{title}{picked !== null && ` · ${data[picked]}`}</figcaption>}
      <svg width="100%" height="160" viewBox={`0 0 ${data.length * 40} 100`} preserveAspectRatio="none" role="img" aria-label={title}>
        {data.map((value, index) => (
          <rect key={index} x={index * 40 + 5} y={100 - (value / max) * 100} width={30} height={(value / max) * 100} fill={index === picked ? 'var(--color-text)' : 'var(--color-primary)'} onClick={() => setPicked(index)} style={{ cursor: 'pointer' }} />
        ))}
      </svg>
      {children}
    </figure>
  );
}
