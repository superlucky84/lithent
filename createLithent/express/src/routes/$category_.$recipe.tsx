import { mount } from 'lithent';
import { Link, data } from '@lithent/router';
import type {
  LoaderFunctionArgs,
  MetaFunction,
  RouteProps,
} from '@lithent/router';
import { favoriteStore, isFavorite, toggleFavorite } from '@/favorites';
import { getCategory, getRecipe } from '@/data/recipes';
import type { Category, Recipe } from '@/data/recipes';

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
const RecipePage = mount<RouteProps<typeof loader>>(() => props => [
  <RecipeView key={props.loaderData.recipe.id} {...props.loaderData} />,
]);

const RecipeView = mount<{ category: Category; recipe: Recipe }>(
  (renew, props) => {
    const favorites = favoriteStore(renew);

    let servings = props.recipe.servings;

    const changeServings = (delta: number) => {
      servings = Math.min(12, Math.max(1, servings + delta));
      renew();
    };

    return ({ category, recipe }) => {
      const scale = servings / recipe.servings;
      const favorite = isFavorite(favorites.ids, recipe.id);

      return (
        <article>
          <Link
            to={`/${category.id}`}
            class="text-sm text-stone-500 hover:text-stone-900"
          >
            ← {category.name}
          </Link>

          <div class="mt-2 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 class="text-3xl font-bold">
                {recipe.emoji} {recipe.name}
              </h1>
              <p class="text-stone-600">{recipe.summary}</p>
              <p class="mt-1 text-sm text-stone-500">
                {recipe.minutes} min · {recipe.difficulty}
              </p>
            </div>
            <button
              type="button"
              aria-pressed={favorite ? 'true' : 'false'}
              onClick={() => toggleFavorite(recipe.id)}
              class={`rounded-lg px-4 py-2 text-sm font-semibold ${
                favorite
                  ? 'bg-amber-400 text-amber-950'
                  : 'border border-stone-300 bg-white'
              }`}
            >
              {favorite ? '★ Saved' : '☆ Save'}
            </button>
          </div>

          <div class="mt-8 grid gap-8 md:grid-cols-[2fr_3fr]">
            <section class="rounded-2xl border border-stone-200 bg-white p-5">
              <div class="flex items-center justify-between">
                <h2 class="text-lg font-semibold">Ingredients</h2>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Fewer servings"
                    onClick={() => changeServings(-1)}
                    class="h-8 w-8 rounded-full border border-stone-300"
                  >
                    −
                  </button>
                  <span class="w-20 text-center text-sm">
                    {servings} {servings === 1 ? 'serving' : 'servings'}
                  </span>
                  <button
                    type="button"
                    aria-label="More servings"
                    onClick={() => changeServings(1)}
                    class="h-8 w-8 rounded-full border border-stone-300"
                  >
                    +
                  </button>
                </div>
              </div>
              <ul class="mt-4 space-y-2">
                {recipe.ingredients.map(item => (
                  <li class="flex justify-between gap-4 text-sm">
                    <span>{item.name}</span>
                    <span class="text-stone-600">
                      {formatAmount(item.amount * scale)} {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h2 class="text-lg font-semibold">Steps</h2>
              <ol class="mt-4 list-decimal space-y-3 pl-5">
                {recipe.steps.map(step => (
                  <li>{step}</li>
                ))}
              </ol>
            </section>
          </div>
        </article>
      );
    };
  }
);

export default RecipePage;
