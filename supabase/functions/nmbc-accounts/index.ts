// Authorization is checked against Supabase Auth on every call, including after role changes.
import { handle } from './handler.js'
Deno.serve((request: Request) => handle(request, {
  url: Deno.env.get('SUPABASE_URL'),
  key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  anon: Deno.env.get('SUPABASE_ANON_KEY'),
  site: Deno.env.get('NMBC_SITE_URL') ?? 'https://mic1213.github.io/nmbc-global-lms/cloud/'
}))
