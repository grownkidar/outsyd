import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots.js';

export default {
  htmlLimitedBots: new RegExp(HTML_LIMITED_BOT_UA_RE.source + '|TelegramBot', HTML_LIMITED_BOT_UA_RE.flags),
};
