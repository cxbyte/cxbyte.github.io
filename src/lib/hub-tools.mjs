// The public tool list of mcp-hub (src/data/mcp-hub-tools.json, a file of a hub release, never edited by hand):
// {version, services: [{title, tools: [{name, text, read_only, arguments: [{name, type, required}]}]}]}.
// Shared by the page and its Markdown version, so both say the same.

export const TOOLS_PATH = '/projects/mcp-hub/tools/';
export const TOOLS_MD_PATH = '/projects/mcp-hub/tools.md';

export const anchor = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const access = (tool) => (tool.read_only ? 'read-only' : 'can write');

export const countTools = (doc) => doc.services.reduce((n, s) => n + s.tools.length, 0);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const summary = (doc) => `${plural(countTools(doc), 'tool')} in ${plural(doc.services.length, 'service')} shown here, from release ${doc.version}.`;

export const argumentText = (arg) => `${arg.type}${arg.required ? '' : ', optional'}`;

export function toolsMarkdown(doc, pageUrl) {
  const lines = ['# Tools of mcp-hub', '', `Release: ${doc.version}  `, `HTML: ${pageUrl}  `, '', summary(doc), ''];
  for (const service of doc.services) {
    lines.push(`## ${service.title}`, '');
    for (const tool of service.tools) {
      lines.push(`- \`${tool.name}\` (${access(tool)}): ${tool.text}`);
      for (const arg of tool.arguments) lines.push(`  - \`${arg.name}\`: ${argumentText(arg)}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
