import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Blog posts live in src/content/blog/*.md.
// Set `draft: true` to keep a post out of the site and the RSS feed.
const blog = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

// Project case studies live in src/content/projects/*.md, one page each at /projects/<id>/.
// Public information only: no private repo links, hostnames, tokens or employer details.
const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    tagline: z.string(),
    status: z.enum(['Active', 'Exploring', 'Archived']),
    stack: z.array(z.string()).default([]),
    posts: z.array(z.object({ title: z.string(), url: z.string() })).default([]),
    order: z.number().default(100),
  }),
});

export const collections = { blog, projects };
