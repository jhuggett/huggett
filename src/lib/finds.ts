import { getCollection, type CollectionEntry } from 'astro:content';

export type Find = CollectionEntry<'finds'> & { accession: string };

/**
 * Finds in catalogue order (oldest find first), each with an accession number.
 * Entries without one get `HF.<year>.<n>` from their position in that year.
 * Drafts render in `astro dev` but are left out of builds.
 */
export async function getFinds(): Promise<Find[]> {
  const entries = await getCollection('finds', ({ data }) => import.meta.env.DEV || !data.draft);
  entries.sort((a, b) => a.data.foundOn.getTime() - b.data.foundOn.getTime() || a.id.localeCompare(b.id));
  const perYear = new Map<number, number>();
  return entries.map((entry) => {
    const year = entry.data.foundOn.getUTCFullYear();
    const n = (perYear.get(year) ?? 0) + 1;
    perYear.set(year, n);
    return { ...entry, accession: entry.data.accession ?? `HF.${year}.${String(n).padStart(3, '0')}` };
  });
}

export const formatDate = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
