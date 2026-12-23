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

// Project pages live in src/content/projects/*.md, one page each at /projects/<id>/.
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

// Case studies live in src/content/case-studies/*.md, one page each at /case-studies/<id>/ (#80, #81).
// Start from src/content/case-studies/_template.md. The body has four sections in this order:
// Problem, How it works (with a diagram), Approach, Result; `links` becomes the closing Links section.
// scripts/check-case-studies.mjs checks the structure. Public information only: no private repo links,
// hostnames, tokens, account data or employer details. Drafts are built only in dev and in the preview build
// (CASE_STUDY_PREVIEW=1, see src/data/case-studies.ts), never in the deployed site. Files starting with "_" (the
// template) are not even loaded outside the preview: a loaded entry's images are copied into dist/ even when no
// page shows them, and the deployed site should not carry the template's diagram.
const link = z.object({
  title: z.string().min(1),
  url: z.string().refine((u) => u.startsWith('/') || u.startsWith('https://'), 'a link must be a site path (/...) or an https:// URL'),
});
const caseStudies = defineCollection({
  loader: glob({
    base: './src/content/case-studies',
    pattern: process.env.CASE_STUDY_PREVIEW === '1' ? '**/*.md' : ['**/*.md', '!**/_*.md'],
  }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    project: z.string().optional(), // id of the project page in src/content/projects, if there is one
    role: z.string().optional(), // what I did, in a few words
    stack: z.array(z.string()).default([]),
    links: z.array(link).min(1),
    order: z.number().default(100),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog, projects, caseStudies };
