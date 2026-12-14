// Builds /status.js (the live "Open now / Closed" badge) from hours.json.
import template from '../scripts/status.template.js?raw';
import { statusData } from '../data/business';

export function GET() {
  const { hours, special } = statusData();
  const js = template
    .replace('__HOURS__', JSON.stringify(hours))
    .replace('__SPECIAL__', JSON.stringify(special));
  return new Response(js, { headers: { 'Content-Type': 'text/javascript' } });
}
