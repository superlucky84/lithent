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
import { favoriteStore, isFavorite } from '@/favorites';
import { getCategory, getRecipes } from '@/data/recipes';
import type { Category, Recipe } from '@/data/recipes';
import { Row, Stack } from '@/ui';
import './$category.scoped.css';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const category = getCategory(params.category!);

  // Answered with HTTP 404 and drawn by the ErrorBoundary in src/root.tsx.
  if (!category) throw data(null, { status: 404 });

  return { category, recipes: getRecipes(category.id) };
};

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: `${data ? data.category.name : 'Not found'} · Lithent App` },
];

type SortKey = 'time' | 'name';

/**
 * The page instance stays while the address changes from one category to
 * another; the list below is keyed by category, so its search and sort start
 * over for each one.
 */
const CategoryPage = component<RouteProps<typeof loader>>(init =>
  pipe(
    init,
    render((_c, props) => [
      <RecipeList key={props.loaderData.category.id} {...props.loaderData} />,
    ])
  )
);

const RecipeList = component<{ category: Category; recipes: Recipe[] }>(init =>
  pipe(
    init,
    withStore('favorites', favoriteStore),
    withState('query', ''),
    withState('sort', 'time' as SortKey),
    withDerived('visible', c =>
      c
        .props()
        .recipes.filter(recipe =>
          recipe.name.toLowerCase().includes(c.query.v.trim().toLowerCase())
        )
        .sort((a, b) =>
          c.sort.v === 'time'
            ? a.minutes - b.minutes
            : a.name.localeCompare(b.name)
        )
    ),
    withActions(c => ({
      setQuery: (next: string) => {
        c.query.v = next;
      },
      setSort: (next: SortKey) => {
        c.sort.v = next;
      },
    })),
    render((c, { category, recipes }) => (
      <Stack gap="4">
        <span class="back-link">
          <Link to="/">← All categories</Link>
        </span>
        <Stack gap="1">
          <h1 class="title">
            {category.emoji} {category.name}
          </h1>
          <p class="blurb">{category.blurb}</p>
        </Stack>

        <Row gap="3" align="center" wrap>
          <input
            type="search"
            placeholder="Search recipes"
            aria-label="Search recipes"
            value={c.query.v}
            onInput={(event: Event) =>
              c.actions.setQuery((event.target as HTMLInputElement).value)
            }
            class="search-input"
          />
          <select
            aria-label="Sort recipes"
            onChange={(event: Event) =>
              c.actions.setSort(
                (event.target as HTMLSelectElement).value as SortKey
              )
            }
            class="sort-select"
          >
            <option value="time" selected={c.sort.v === 'time'}>
              Quickest first
            </option>
            <option value="name" selected={c.sort.v === 'name'}>
              A to Z
            </option>
          </select>
        </Row>

        <p class="meta">
          {c.visible.v.length} of {recipes.length} recipes
        </p>

        <ul class="recipe-list">
          {c.visible.v.map(recipe => (
            <li key={recipe.id}>
              <article class="recipe-card">
                <Link to={`/${category.id}/${recipe.id}`}>
                  <Row justify="between" align="start">
                    <span class="emoji">{recipe.emoji}</span>
                    {isFavorite(c.favorites.ids, recipe.id) && (
                      <span class="fav" title="Favorite">
                        ★
                      </span>
                    )}
                  </Row>
                  <h2 class="card-title">{recipe.name}</h2>
                  <p class="card-summary">{recipe.summary}</p>
                  <p class="card-meta">
                    {recipe.minutes} min · {recipe.difficulty}
                  </p>
                </Link>
              </article>
            </li>
          ))}
        </ul>
      </Stack>
    ))
  )
);

export default CategoryPage;
