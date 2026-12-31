export type Project = {
  name: string;
  tagline: string;
  description: string;
  tags: string[];
  status: 'Active' | 'Exploring' | 'Archived';
  repo?: string; // public repositories only
  post?: string; // link to a blog post about the project
  page?: string; // project page on this site
  caseStudy?: string; // id of a case study in src/content/case-studies, for a card with no project page (#84)
};

export const FEATURED: Project[] = [
  {
    name: 'mcp-hub',
    page: '/projects/mcp-hub/',
    tagline: 'A personal MCP hub in Go',
    description:
      'One connector that gives AI assistants read-only access to personal data sources such as messengers and notes. It runs behind Cloudflare Tunnel and Cloudflare Access with OAuth, and keeps secrets in the system keychain. The few tools that send a draft or a post to another service show a preview first and wait for a confirmation.',
    tags: ['Go', 'MCP', 'Cloudflare Access', 'OAuth'],
    status: 'Active',
    post: '/blog/private-mcp-hub/',
  },
  {
    name: 'Avatar',
    page: '/projects/avatar/',
    tagline: 'A personal AI chief of staff',
    description:
      'A personal agent built on Claude that sorts mail, keeps the calendar, runs routines and works on coding tasks. Every area of life has an explicit mode: keep it, draft it, or do it, and the rules, routines and zones live as code in a Git repository.',
    tags: ['Claude', 'AI agents', 'Automation'],
    status: 'Active',
    post: '/blog/claude-code-sessions-and-flows/',
  },
  {
    name: 'business_wizard',
    page: '/projects/business-wizard/',
    tagline: 'Automating a business with AI',
    description:
      'A hands-on project on automating business processes with AI agents, including a chain of Claude Code commands that walks a feature from requirements to production.',
    tags: ['AI agents', 'Claude Code', 'Automation'],
    status: 'Active',
  },
  {
    name: 'SDLC flow gates',
    caseStudy: 'flow-gates',
    tagline: 'Quality gates for agent-driven development',
    description:
      'An idea for tooling that splits the software lifecycle into stages with Definition of Ready and Definition of Done checks, so that AI agents and people hand work to each other with less guesswork. Planned as open source.',
    tags: ['SDLC', 'AI agents', 'Open source'],
    status: 'Exploring',
  },
];

export const OPEN_SOURCE: Project[] = [
  {
    name: 'laravel-zmq-driver',
    tagline: 'ZeroMQ broadcasting driver for Laravel',
    description: 'Broadcast Laravel events over ZeroMQ.',
    tags: ['PHP', 'Laravel', 'ZeroMQ'],
    status: 'Archived',
    repo: 'https://github.com/cxbyte/laravel-zmq-driver',
  },
  {
    name: 'Laravel-BlitzView',
    tagline: 'Blitz template engine for Laravel',
    description: 'A drop-in replacement for the Laravel view layer based on the Blitz C extension.',
    tags: ['PHP', 'Laravel'],
    status: 'Archived',
    repo: 'https://github.com/cxbyte/Laravel-BlitzView',
  },
  {
    name: 'golang-hopfield',
    tagline: 'Hopfield neural network in Go',
    description: 'A small Hopfield network that restores noisy images to the patterns it learned.',
    tags: ['Go', 'Neural networks'],
    status: 'Archived',
    repo: 'https://github.com/cxbyte/golang-hopfield',
  },
  {
    name: 'golang-template-state',
    tagline: 'State pattern in Go',
    description: 'An example of the State design pattern in Go, with tests.',
    tags: ['Go', 'Design patterns'],
    status: 'Archived',
    repo: 'https://github.com/cxbyte/golang-template-state',
  },
];
