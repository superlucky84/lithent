import { CodeBlock } from '@/components/CodeBlock';
import { navigateTo } from '@/store';

export const ScopedCss = () => (
  <div class="prose prose-lg dark:prose-invert max-w-none">
    <h1 class="text-3xl md:text-4xl font-semibold text-gray-900 dark:text-white mb-6">
      3-Layer Scoped CSS (Pillar D)
    </h1>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
      Lithent 2.0 pairs standard CSS files with zero-runtime Lightning CSS
      scoping in <code>@lithent/lithent-vite</code>. Light DOM production builds
      ship <strong>0 B</strong> of JS styling runtime, while Shadow DOM widgets
      and <code>lithent/live</code> reuse the exact same authoring model.
    </p>

    <hr class="border-t border-gray-200 dark:border-gray-700 my-10" />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      The 3-Layer Architecture
    </h2>

    <ol class="list-decimal pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <strong>Layer 1 — Design Tokens</strong> (<code>src/tokens.css</code>,{' '}
        <code>src/reset.css</code>): semantic CSS custom properties inside{' '}
        <code>
          @layer tokens {'{ :root, :host { --color-*, --space-*, ... } }'}
        </code>
        . Variables inherit cleanly into Light DOM, Shadow DOM, and{' '}
        <code>lithent/live</code>.
      </li>
      <li>
        <strong>Layer 2 — Copy-Owned Typed Primitives</strong> (
        <code>src/ui/</code>): <code>&lt;Stack&gt;</code>,{' '}
        <code>&lt;Row&gt;</code>, and <code>&lt;Grid&gt;</code> backed by{' '}
        <code>Layout.scoped.css</code> with strict TypeScript union props.
      </li>
      <li>
        <strong>Layer 3 — Component Scoped CSS</strong> (
        <code>*.scoped.css</code>): imported as a side effect (
        <code>import &apos;./Card.scoped.css&apos;</code>). Selectors are
        rewritten with zero-specificity{' '}
        <code>:where([data-l-&lt;hash&gt;])</code>, and intrinsic HTML elements
        in the importing file receive <code>data-l-&lt;hash&gt;</code> at build
        time.
      </li>
    </ol>

    <CodeBlock
      language="tsx"
      code={`import { Stack } from '@/ui';
import './Card.scoped.css';

// Apply scoped classes to intrinsic HTML elements in the importing file.
export const Card = (props: { title: string }) => (
  <article class="card">
    <Stack gap="3">
      <h3 class="heading">{props.title}</h3>
      <div class="prose" innerHTML="<p>Rich content styled via .prose :global(p)</p>" />
    </Stack>
  </article>
);`}
    />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Shadow DOM &amp; lithent/live Portability
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      For Custom Elements, pass{' '}
      <code>lithentVitePlugin({'{ scopedCss: { shadow: "only" } }'})</code> (or{' '}
      <code>shadow: true</code> for mixed Light + Shadow apps).{' '}
      <code>lithent/element/scoped</code> adopts scoped{' '}
      <code>CSSStyleSheet</code> instances lazily into{' '}
      <code>ShadowRoot.adoptedStyleSheets</code>, working under strict CSP with
      zero <code>&apos;unsafe-inline&apos;</code>. In <code>lithent/live</code>,
      passing <code>{'{ code, styles }'}</code> keeps styles isolated and
      promotes straight into <code>&lt;name&gt;.scoped.css</code>.
    </p>

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Design System Manifest, Guardrails &amp; layoutAudit
    </h2>

    <ul class="list-disc pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <strong>Manifest &amp; Reverse Lookup</strong>: Run{' '}
        <code>npx lithent-router routes --json</code> or Dev MCP{' '}
        <code>lithent_get_design_system</code> to inspect all{' '}
        <code>tokens.css</code> variables and <code>src/ui/</code> component
        prop variants in one compact JSON payload. Run{' '}
        <code>npx lithent-router routes src/ui/Layout.tsx</code> to list every
        affected route.
      </li>
      <li>
        <strong>Static CSS Guardrails</strong>: Detects plain CSS global leaks,
        unanchored bare <code>:global(...)</code>, hardcoded colors bypassing{' '}
        <code>tokens.css</code> (default <code>&apos;warn&apos;</code>, opt-in{' '}
        <code>&apos;error&apos;</code>, local escape hatch{' '}
        <code>/* lithent-css-ignore */</code>), and static class mismatches
        without false positives on dynamic expressions.
      </li>
      <li>
        <strong>Dev-Only Reverse Mapping</strong>:{' '}
        <code>resolveScopedCssSource</code> and <code>enrichLayoutAudit</code>{' '}
        from <code>@lithent/router/axtape</code> map{' '}
        <code>data-l-&lt;hash&gt;</code> attributes back to{' '}
        <code>.scoped.css</code> source paths during development and are
        dead-code-eliminated to 0 B in production bundles.
      </li>
    </ul>

    <div class="mt-10 flex flex-wrap gap-4">
      <a
        href="/guide/pipeline"
        onClick={(e: Event) => {
          e.preventDefault();
          navigateTo('/guide/pipeline');
        }}
        class="text-sm font-medium text-[#42b883] hover:underline"
      >
        ← Back: Pipeline Authoring (@lithent/fp)
      </a>
    </div>
  </div>
);
