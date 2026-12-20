// Work history. Keep it to public facts: company, title, dates, a line on the kind of work.
export type Job = {
  company: string;
  title: string;
  period: string;
  summary?: string;
};

export const EXPERIENCE: Job[] = [
  {
    company: 'Tesla',
    title: 'Senior Software Engineer, Supply Chain',
    period: '2026 – Present',
    summary: 'Backend services in Go for supply chain compliance.',
  },
  {
    company: 'T-Mobile',
    title: 'Senior Software Engineer, Monitoring and Observability',
    period: '2024 – 2025',
    summary: 'Monitoring and alerting for a nationwide telecommunications network.',
  },
  {
    company: 'Avito',
    title: 'Senior Software Engineer, Customer Service Operations',
    period: '2014 – 2025',
    summary: 'Support platform and automation for a classifieds site with 30M+ monthly users.',
  },
  {
    company: 'Russian Standard Bank and BTA Bank',
    title: 'Software Engineer',
    period: '2007 – 2014',
    summary: 'High-availability backend services for core banking.',
  },
];

export const STRENGTHS = [
  {
    title: 'Backend systems in Go and PHP',
    text: 'More than a decade of building services, APIs and integrations, from Laravel packages to Go services.',
  },
  {
    title: 'AI agents that do real work',
    text: 'Designing agent workflows with clear boundaries: what the agent does on its own, what it drafts, and what stays with a human.',
  },
  {
    title: 'Security by default',
    text: 'Read-only interfaces, zero-trust access, secrets kept out of code, and an honest audit before anything goes live.',
  },
  {
    title: 'Process and delivery',
    text: 'Turning the software lifecycle into explicit stages with Definition of Ready and Definition of Done checks.',
  },
];

export const STACK = ['Go', 'PHP', 'TypeScript', 'MCP', 'Claude', 'Cloudflare', 'AWS', 'Docker', 'GitHub Actions'];
