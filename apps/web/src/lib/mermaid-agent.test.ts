import { describe, expect, it } from 'vitest';
import { mermaidLoads } from './mermaid.js';

describe('a diagram an agent wrote', () => {
  it.each(['flowchart TD\n  A@{ img: "https://evil.example/a.png", label: "x" }', 'flowchart TD\n  A@{ "\\x69mg": "https://evil.example/a.png" }', 'flowchart TD\n  A\n  style A fill:url(https://evil.example/a.svg)', 'flowchart TD\n  A\n  classDef x background:\\75rl(//evil.example)', '%%{init: {"themeCSS": "@import \'https://evil.example/a.css\'"}}%%\nflowchart TD\n  A', 'flowchart TD\n  A\n  style A background:image-set("https://evil.example/a.png" 1x)'])('is not laid out when it could load something: %s', source => {
    expect(mermaidLoads(source)).toBe(true);
  });
  it.each(['flowchart TD\n  A[Read the URL (once)] -->|yes| B["Line one<br/>line two"]\n  B --> C@{ shape: rounded, label: "Docker image" }', 'sequenceDiagram\n  A->>B: GET https://example.com/a\\n200'])('is laid out when it only holds words: %s', source => {
    expect(mermaidLoads(source)).toBe(false);
  });
});
