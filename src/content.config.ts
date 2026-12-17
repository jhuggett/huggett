import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * Go Git CMS writes media as repository paths (`src/assets/posts/…`); Astro's
 * `image()` helper resolves relative to the post file. Posts are flat under
 * src/content/posts, so the mapping is fixed.
 */
const fromRepoPath = (value: unknown) =>
  typeof value === 'string' ? value.replace(/^\/?src\//, '../../') : value;

// Posts are edited through Go Git CMS (see go-git-cms.yml). Existing posts are
// MDX; new ones written in the CMS are plain Markdown. Both live here.
const posts = defineCollection({
  loader: glob({ pattern: '*.{md,mdx}', base: './src/content/posts' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      coverImage: z.preprocess(fromRepoPath, image()),
      coverImageAlt: z.string(),
      // The CMS writes dates back as quoted strings, so coerce rather than require a Date.
      writtenOn: z.coerce.date(),
      // ...and writes an unset date as "", which means no date.
      lastUpdatedOn: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
      description: z.string(),
      tags: z.array(z.enum(['blacksmithing', 'coding', 'woodworking'])),
      draft: z.boolean().default(false),
      // Legacy manual ordering; posts now sort by writtenOn, with this as a tie-break.
      order: z.number().optional(),
    }),
});

/**
 * Finds for /collection: scanned objects shown in a 3D viewer. Models live in
 * public/models and are served as-is, so the CMS's `public/` prefix is stripped.
 */
const toPublicUrl = (value: unknown) =>
  typeof value === 'string' ? value.replace(/^\/?public\//, '/') : value;
const blank = (v: unknown) => (v === '' ? undefined : v);
const optionalString = () => z.preprocess(blank, z.string().optional());

const finds = defineCollection({
  loader: glob({ pattern: '*.{md,mdx}', base: './src/content/finds' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string(),
      // The .glb scan, e.g. public/models/brachiopod-fossil.glb (prepare it with `make scan`).
      model: z.preprocess(toPublicUrl, z.string().regex(/\.(glb|gltf)$/i, 'model must be a .glb or .gltf')),
      // Optional still image used as the poster while the model loads and on cards.
      photo: z.preprocess((v) => fromRepoPath(blank(v)), image().optional()),
      photoAlt: optionalString(),
      accession: optionalString(),
      foundOn: z.coerce.date(),
      location: optionalString(),
      material: optionalString(),
      period: optionalString(),
      dimensions: optionalString(),
      tags: z.array(z.string()).default([]),
      // model-viewer camera-orbit, e.g. "30deg 70deg 105%". Leave blank for the default.
      cameraOrbit: optionalString(),
      // Turn off for one-sided scans: no turntable, and the camera can't swing round to the open back.
      autoRotate: z.boolean().default(true),
      draft: z.boolean().default(false),
    }),
});

export const collections = { posts, finds };
