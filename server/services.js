/** Single source of truth for the services offered (used by the form, footer and validation). */
export const SERVICES = Object.freeze([
  { slug: 'digitization', name: 'Scanning & Digitization' },
  { slug: 'it-support', name: 'IT Solutions & Support' },
  { slug: 'cloud', name: 'Cloud Services' },
  { slug: 'software', name: 'Software Solutions' },
  { slug: 'consulting', name: 'Consulting Services' },
  { slug: 'quality', name: 'Quality & Process Support' },
]);

export const OTHER_SERVICE = 'Other / Multiple services';

export const SERVICE_NAMES = Object.freeze([...SERVICES.map((s) => s.name), OTHER_SERVICE]);
