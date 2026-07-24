// Wrangler generates bindings and vars in worker-configuration.d.ts.
// Secrets are intentionally absent from wrangler.jsonc, so only secret names are augmented here.
declare global {
  interface Env {
    DISCORD_APPLICATION_ID: string;
    DISCORD_PUBLIC_KEY: string;
    DISCORD_BOT_TOKEN: string;
    DISCORD_CHANNEL_ID: string;
    PORTALAI_API_KEY: string;
  }
}

export {};
