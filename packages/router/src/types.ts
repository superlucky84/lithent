/**
 * Parameters taken from the URL by `:name`, `:name?` and `*` segments.
 * Every match of one location shares the same object (React Router does too),
 * so a parent route also sees its children's params.
 */
export type Params = Readonly<Record<string, string | undefined>>;

/** The parts of a URL the router works with. */
export type Path = {
  pathname: string;
  search: string;
  hash: string;
};

/** A navigation target: a string or a partial path. */
export type To = string | Partial<Path>;

/**
 * The fields the matcher reads. Route objects carry more (component, loader,
 * …); the matcher keeps them untouched and hands the same object back.
 */
export type MatchableRoute = {
  path?: string;
  index?: boolean;
  caseSensitive?: boolean;
  children?: MatchableRoute[];
};

/** A pattern for {@link matchPath}. */
export type PathPattern = {
  path: string;
  caseSensitive?: boolean;
  /** Match the whole pathname (default) or only its start. */
  end?: boolean;
};

/** The result of {@link matchPath}. */
export type PathMatch = {
  params: Params;
  /** The part of the pathname that matched. */
  pathname: string;
  /** `pathname` without what a trailing `*` took. */
  pathnameBase: string;
  pattern: PathPattern;
};

/** One matched route of a location, from the root to the leaf. */
export type RouteMatch<R extends MatchableRoute = MatchableRoute> = {
  params: Params;
  pathname: string;
  pathnameBase: string;
  route: R;
};
