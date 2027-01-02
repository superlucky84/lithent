import { pipe } from 'fp-pack';
import {
  component,
  render,
  withActions,
  withDerived,
  withState,
  withStore,
} from '@lithent/fp';
import { Link, data } from '@lithent/router';
import type {
  LoaderFunctionArgs,
  MetaFunction,
  RouteProps,
} from '@lithent/router';
import { favoriteStore, isFavorite, toggleFavorite } from '@/favorites';
import { getCategory, getRecipe } from '@/data/recipes';
import type { Category, Recipe } from '@/data/recipes';
import { Row, Stack } from '@/ui';
import './$category_.$recipe.scoped.css';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const category = getCategory(params.category!);
  const recipe = getRecipe(params.category!, params.recipe!);

  // Answered with HTTP 404 and drawn by the ErrorBoundary in src/root.tsx.
  if (!category || !recipe) throw data(null, { status: 404 });

  return { category, recipe };
};

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: `${data ? data.recipe.name : 'Not found'} · Lithent App` },
];

const formatAmount = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

/**
 * Keyed by recipe: the servings start over on each recipe page, while the
 * page instance itself stays (React Router keeps it for new params too).
 */
const RecipePage = component<RouteProps<typeof loader>>(init =>
  pipe(
    init,
    render((_c, props) => [
      <RecipeView key={props.loaderData.recipe.id} {...props.loaderData} />,
    ])
  )
);

const RecipeView = component<{ category: Category; recipe: Recipe }>(init =>
  pipe(
    init,
    withStore('favorites', favoriteStore),
    withState('servings', init.props().recipe.servings),
    withDerived('scale', c => c.servings.v / c.props().recipe.servings),
    withDerived('favorite', c =>
      isFavorite(c.favorites.ids, c.props().recipe.id)
    ),
    withActions(c => ({
      changeServings: (delta: number) => {
        c.servings.v = Math.min(12, Math.max(1, c.servings.v + delta));
      },
      toggleFav: () => {
        toggleFavorite(c.props().recipe.id);
      },
    })),
    render((c, { category, recipe }) => (
      <article>
        <Stack gap="6">
          <span class="back-link">
            <Link to={`/${category.id}`}>← {category.name}</Link>
          </span>

          <Row justify="between" align="start" gap="4" wrap>
            <Stack gap="1">
              <h1 class="title">
                {recipe.emoji} {recipe.name}
              </h1>
              <p class="summary">{recipe.summary}</p>
              <p class="meta">
                {recipe.minutes} min · {recipe.difficulty}
              </p>
            </Stack>
            <button
              type="button"
              aria-pressed={c.favorite.v ? 'true' : 'false'}
              onClick={c.actions.toggleFav}
              class="save-button"
            >
              {c.favorite.v ? '★ Saved' : '☆ Save'}
            </button>
          </Row>

          <div class="detail-grid">
            <section class="ingredients-card">
              <Row justify="between" align="center" gap="2">
                <h2 class="section-heading">Ingredients</h2>
                <Row align="center" gap="2">
                  <button
                    type="button"
                    aria-label="Fewer servings"
                    onClick={() => c.actions.changeServings(-1)}
                    class="stepper"
                  >
                    −
                  </button>
                  <span class="servings-label">
                    {c.servings.v} {c.servings.v === 1 ? 'serving' : 'servings'}
                  </span>
                  <button
                    type="button"
                    aria-label="More servings"
                    onClick={() => c.actions.changeServings(1)}
                    class="stepper"
                  >
                    +
                  </button>
                </Row>
              </Row>
              <ul class="ingredient-list">
                {recipe.ingredients.map(item => (
                  <li key={item.name} class="ingredient-row">
                    <span>{item.name}</span>
                    <span class="ingredient-amount">
                      {formatAmount(item.amount * c.scale.v)} {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h2 class="section-heading">Steps</h2>
              <ol class="steps-list">
                {recipe.steps.map(step => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </section>
          </div>
        </Stack>
      </article>
    ))
  )
);

export default RecipePage;
