// A package from a URL: esm.sh builds it against the frame's own React when asked to leave react and react-dom out.
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'https://esm.sh/recharts@2?external=react,react-dom';

export function Trend({ points }: { points: { month: string; value: number; }[]; }) {
  return (
    <div style={{ height: 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
          <XAxis dataKey="month" stroke="var(--color-muted)" />
          <YAxis stroke="var(--color-muted)" />
          <Tooltip contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }} />
          <Line type="monotone" dataKey="value" stroke="var(--color-primary)" strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
