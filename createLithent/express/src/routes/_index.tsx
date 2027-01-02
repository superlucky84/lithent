import { pipe } from 'fp-pack';
import { component, render } from '@lithent/fp';
import { Link } from '@lithent/router';
import type { MetaFunction, RouteProps } from '@lithent/router';
import { ManualCounter, PipelineCounter } from '@/components/Counters';
import { categories, getRecipes } from '@/data/recipes';
import { Grid, Stack } from '@/ui';
import './_index.scoped.css';

/**
 * Runs on the server for the first request and in the browser on client-side
 * navigation. Replace the local data with your own API or database call.
 */
export const loader = async () => ({
  categories: categories.map(category => ({
    ...category,
    count: getRecipes(category.id).length,
  })),
});

/** Rendered by `<Meta />` in src/root.tsx on both SSR and client transitions. */
export const meta: MetaFunction = () => [{ title: 'Recipes · Lithent App' }];

const Index = component<RouteProps<typeof loader>>(init =>
  pipe(
    init,
    render((_c, props) => {
      const data = props.loaderData;

      return (
        <Stack gap="8">
          <section>
            <Stack gap="4">
              <h1 class="hero-title">Welcome to your Lithent app</h1>
              <p class="lead">
                Edit <code>src/routes/_index.tsx</code> and save to see it
                update. Built with the Lithent 2.0 Pipeline and 3-Layer scoped
                CSS:
              </p>
              <Grid cols="2" gap="4">
                <PipelineCounter />
                <ManualCounter />
              </Grid>
            </Stack>
          </section>

          <section>
            <Stack gap="4">
              <h2 class="section-title">Recipes</h2>
              <ul class="category-list">
                {data.categories.map(category => (
                  <li key={category.id}>
                    <div class="category-card" data-tone={category.tone}>
                      <Link to={`/${category.id}`}>
                        <span class="emoji">{category.emoji}</span>
                        <h3 class="card-title">{category.name}</h3>
                        <p class="card-blurb">{category.blurb}</p>
                        <p class="card-count">{category.count} recipes</p>
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            </Stack>
          </section>
        </Stack>
      );
    })
  )
);

export default Index;
