// Optional build/deploy-time Cloud Sync config for Exile Atlas.
// Copy to `public/cloud-config.js` (gitignored) or inject before `cloud-sync.js`.
//
// SECURITY: ONLY put your public Supabase Project URL and public `anon` key here.
// NEVER put a `service_role` key in any browser file! Row Level Security (`supabase/schema.sql`)
// protects every user's rows using `auth.uid() = user_id`.
window.EXILE_ATLAS_CLOUD_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "YOUR-PUBLIC-ANON-KEY",
  // Optional: enable OAuth sign-in buttons once configured in Supabase Auth -> Providers.
  // Supported values: "github", "discord"
  oauthProviders: [],
};
