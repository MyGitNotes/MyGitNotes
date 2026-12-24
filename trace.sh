set -e
pnpm --filter "./packages/*" run build > /dev/null 2>&1
D=apps/web/src/components/compilations
{ echo "import * as React18 from 'react';"; cat $D/CompilationColumn.test.tsx "$1"; } > $D/CompilationColumn.trace.test.tsx
pnpm exec vitest run $D/CompilationColumn.trace.test.tsx -t "$2" --testTimeout=20000 2>&1 | cut -c1-260 || true
