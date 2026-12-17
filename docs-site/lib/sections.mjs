export const sections = [
  { name: 'Getting Started', description: 'Learn how Outsyd works.', icon: 'access' },
  { name: 'For Promoters', description: 'Create and manage events.', icon: 'community' },
  { name: 'Ticketing', description: 'Understand purchases, digital tickets, and transfers.', icon: 'ticket' },
  { name: 'Developers', description: 'Explore technical concepts and integrations.', icon: 'code' },
  { name: 'Trust & Legal', description: 'Learn about verification and safer event experiences.', icon: 'security' },
];

export function titleForSection(name) {
  return name === 'Developers' ? 'Developer Documentation' : name === 'Trust & Legal' ? 'Trust & Safety' : name;
}

export function articlePath(slug) {
  return '/'+slug;
}
