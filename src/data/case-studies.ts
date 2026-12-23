import { getCollection } from 'astro:content';

// Drafts are shown in `astro dev` and in the preview build that CI runs to check the
// template (CASE_STUDY_PREVIEW=1 npm run build:preview, into dist-preview/). The deployed build never has them.
// The template (_template.md) is loaded only with CASE_STUDY_PREVIEW=1, in dev too: CASE_STUDY_PREVIEW=1 npm run dev.
export const showDrafts = () => import.meta.env.DEV || process.env.CASE_STUDY_PREVIEW === '1';

export async function getCaseStudies() {
  const drafts = showDrafts();
  const all = await getCollection('caseStudies', ({ data }) => drafts || !data.draft);
  return all.sort((a, b) => a.data.order - b.data.order || b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

// The published case study of a project page, by the project's id.
export async function caseStudyOf(projectId: string) {
  return (await getCaseStudies()).find((c) => c.data.project === projectId);
}

export const caseStudyPath = (id: string) => `/case-studies/${id}/`;
