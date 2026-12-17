const credentials = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk_(?:test|live)_|sb_secret_|privy_app_secret_|(?:ntn|secret)_|gh[pousr]_|xox[baprs]-)[\w-]{12,}|\bBearer\s+[A-Za-z0-9_.-]{24,}|\b(?:SUPABASE_SECRET_KEY|NOTION_DOCS_TOKEN|PRIVY_APP_SECRET|DEPLOYER_PRIVATE_KEY|NFT_MINTER_PRIVATE_KEY|CRON_SECRET|PAYSTACK_SECRET_KEY|PAYSTACK_WEBHOOK_SECRET)\b|\b(?:[a-f0-9]{64}|0x[a-f0-9]{40}|did:privy:[\w-]+)\b)/i;
const privateLinks = /(?:\b(?:localhost|127\.0\.0\.1)\b|\b(?:drive\.google\.com|docs\.google\.com|figma\.com|notion\.so|notion\.com|notion\.site|supabase\.co|amazonaws\.com|notion-static\.com)\b|[?&](?:x-amz-[\w-]+|token|sig(?:nature)?|key|secret|access_token)=|\/(?:admin|api|scan)\/|[a-z]:\\(?:Users|Windows)\\)/i;
const personalEmail = /\b[\w.+-]+@[a-z\d.-]+\.[a-z]{2,}\b/i;

export function hasPrivateContent(value) {
  return typeof value==='string' && (
    credentials.test(value) || privateLinks.test(value) ||
    personalEmail.test(value.replaceAll('go.outsyd@gmail.com',''))
  );
}
