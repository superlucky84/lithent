import { pipe } from 'fp-pack';
import { component, render, withStore } from '@lithent/fp';
import { Link } from '@lithent/router';
import { favoriteStore } from '@/favorites';
import { Row } from '@/ui';
import './Header.scoped.css';

export const Header = component(init =>
  pipe(
    init,
    // Same store as the favorite button on the recipe page.
    withStore('favorites', favoriteStore),
    render(c => (
      <header class="header">
        <div class="inner">
          <Row justify="between" align="center">
            <span class="brand">
              <Link to="/">🍳 Lithent Recipes</Link>
            </span>
            <span class="badge" title="Favorites are saved in this browser">
              ★ {c.favorites.ids.length}{' '}
              {c.favorites.ids.length === 1 ? 'favorite' : 'favorites'}
            </span>
          </Row>
        </div>
      </header>
    ))
  )
);
