import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots.js';

const previewBuild = process.env.OUTSYD_PREVIEW_BUILD;

export default {
  ...(/^[a-z0-9-]{1,64}$/.test(previewBuild ?? '') && {distDir: '.outsyd-local/preview-builds/' + previewBuild}),
  htmlLimitedBots: new RegExp(HTML_LIMITED_BOT_UA_RE.source + '|TelegramBot', HTML_LIMITED_BOT_UA_RE.flags),
};
