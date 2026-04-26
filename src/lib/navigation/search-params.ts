export type RouteSearchParams = Record<string, string | string[] | undefined>;

export function getSingleSearchParam(
  searchParams: RouteSearchParams,
  key: string,
) {
  const value = searchParams[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}
