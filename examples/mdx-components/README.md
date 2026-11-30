# MDX components example

A workspace with one `.mdx` note that runs the owner's own React components: `notes/components/Chart.tsx` (plain React and SVG) and `notes/components/Trend.tsx` (recharts from esm.sh). Components run only in the local app and in self-hosted deployments that set `MYGITNOTES_MDX_COMPONENTS=on`; see [自訂元件](../../docs/CONTEXT.md#自訂元件).

Open it from a Core checkout:

~~~bash
cp -R examples/mdx-components /tmp/mdx-components && git -C /tmp/mdx-components init -q
pnpm link-workspace /tmp/mdx-components
pnpm dev
~~~

Then open **自訂元件示範** in the Notes view.
