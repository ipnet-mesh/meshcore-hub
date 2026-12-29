/** Decorative mesh network drawing behind the homepage hero. */

// x, y, radius, section color
const NODES: [number, number, number, string][] = [
  [60, 210, 5, "nodes"],
  [150, 90, 6, "messages"],
  [185, 290, 7, "adverts"],
  [290, 185, 10, "dashboard"],
  [345, 50, 5, "packets"],
  [375, 325, 5, "routes"],
  [450, 130, 7, "nodes"],
  [490, 255, 9, "messages"],
  [575, 60, 6, "channels"],
  [610, 335, 6, "packets"],
  [640, 180, 11, "adverts"],
  [735, 95, 6, "map"],
  [745, 275, 7, "dashboard"],
];

const LINKS: [number, number][] = [
  [0, 1], [0, 2], [1, 3], [1, 4], [2, 3], [2, 5], [3, 4], [3, 6], [3, 7],
  [4, 6], [5, 7], [6, 7], [6, 8], [6, 10], [7, 9], [7, 10], [8, 10],
  [8, 11], [9, 12], [10, 11], [10, 12],
];

// Hubs that get an outer ring which slowly pulses
const HUBS = new Set([3, 7, 10]);

export function MeshBackdrop() {
  return (
    <svg
      className="mesh-backdrop"
      viewBox="0 0 800 380"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      focusable="false"
      data-testid="mesh-backdrop"
    >
      <g stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.25">
        {LINKS.map(([a, b]) => (
          <line
            key={`${a}-${b}`}
            x1={NODES[a][0]}
            y1={NODES[a][1]}
            x2={NODES[b][0]}
            y2={NODES[b][1]}
          />
        ))}
      </g>
      {NODES.map(([x, y, r, color], i) => (
        <g key={i} style={{ color: `var(--color-${color})` }}>
          {HUBS.has(i) && (
            <circle
              className="mesh-pulse"
              cx={x}
              cy={y}
              r={r * 2.4}
              fill="currentColor"
              fillOpacity="0.18"
              style={{ animationDelay: `${i * 0.4}s` }}
            />
          )}
          <circle cx={x} cy={y} r={r} fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
