export const SITE = {
  name: 'Andrey Petrov',
  title: 'Andrey Petrov — Senior Software Engineer',
  description:
    'Senior Software Engineer at Tesla. Backend systems in Go, and practical AI agents that automate real work.',
  url: 'https://cxbyte.com',
};

export const LINKS = {
  linkedin: 'https://www.linkedin.com/in/cxbyte',
  github: 'https://github.com/cxbyte',
  email: 'petrov.andrey.ca@gmail.com',
  // PDF resume in public/ (public version, no phone). Generated from src/data/cv.ts.
  cv: '/cv.pdf',
};

export const NAV = [
  { href: '/', label: 'Home' },
  { href: '/about/', label: 'About' },
  { href: '/projects/', label: 'Projects' },
  { href: '/case-studies/', label: 'Case studies' }, // #80: the list exists once a case study is published
  { href: '/blog/', label: 'Blog' },
];
