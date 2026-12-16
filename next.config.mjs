import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots.js';

const previewBuild = process.env.OUTSYD_PREVIEW_BUILD;

export default {
  ...(/^[a-z0-9-]{1,64}$/.test(previewBuild ?? '') && {distDir: '.outsyd-local/preview-builds/' + previewBuild}),
  htmlLimitedBots: new RegExp(HTML_LIMITED_BOT_UA_RE.source + '|TelegramBot', HTML_LIMITED_BOT_UA_RE.flags),
  outputFileTracingExcludes: {
    '/*': ['./.outsyd-local/**/*', './.env*'],
  },
  async headers() {
    return [{source: '/:path*', headers: [
      {key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},
      {key: 'X-Frame-Options', value: 'DENY'},
      {key: 'X-Content-Type-Options', value: 'nosniff'},
      {key: 'Referrer-Policy', value: 'same-origin'},
      {key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()'},
    ]}];
  },
};
