// One-time helper: sign in with the Google account that has AdMob access and
// print a refresh token for ADMOB_REFRESH_TOKEN in backend/.env.
//
// Usage (from backend/):  npm run admob:auth
//
// Needs ADMOB_CLIENT_ID and ADMOB_CLIENT_SECRET in backend/.env. With a "Desktop app"
// OAuth client any localhost port works; with a "Web application" client register
// ADMOB_OAUTH_REDIRECT_URI (default below) as an authorized redirect URI.
//
// If the browser runs on another machine, the redirect page fails to load: copy the
// full URL from its address bar and paste it here.

const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const http = require('node:http');
const readline = require('node:readline');
const { OAuth2Client } = require('google-auth-library');

const SCOPE = 'https://www.googleapis.com/auth/admob.readonly';

function loadLocalEnv() {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separatorIndex = line.indexOf('=');
    if (separatorIndex === -1) continue;
    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

function extractCode(input) {
  const text = String(input).trim();
  if (!text) return null;
  try {
    return new URL(text).searchParams.get('code');
  } catch {
    return text;
  }
}

/** Resolve with the authorization code from the loopback redirect or a pasted URL/code. */
function waitForCode(redirectUri) {
  const redirect = new URL(redirectUri);
  const isLocal = ['127.0.0.1', 'localhost'].includes(redirect.hostname);
  let server = null;
  let rl = null;

  const promise = new Promise((resolveCode, rejectCode) => {
    if (isLocal) {
      server = http.createServer((request, response) => {
        const url = new URL(request.url ?? '/', redirectUri);
        if (url.pathname !== redirect.pathname) {
          response.writeHead(404).end();
          return;
        }
        const error = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(error
          ? `<p>Lỗi: ${error.replace(/[<>&"]/g, '')}</p>`
          : '<p>Đã nhận mã. Quay lại cửa sổ terminal.</p>');
        if (error) rejectCode(new Error(`Google trả về lỗi: ${error}`));
        else if (code) resolveCode(code);
      });
      server.on('error', (error) => {
        console.warn(`(Không mở được cổng ${redirect.port}: ${error.message}. Hãy dán URL thủ công.)`);
      });
      server.listen(Number(redirect.port || 80), redirect.hostname);
    }

    rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on('line', (line) => {
      const code = extractCode(line);
      if (code) resolveCode(code);
    });
  });

  return promise.finally(() => {
    rl?.close();
    server?.close();
  });
}

async function main() {
  loadLocalEnv();
  const clientId = process.env.ADMOB_CLIENT_ID?.trim();
  const clientSecret = process.env.ADMOB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('Thiếu ADMOB_CLIENT_ID hoặc ADMOB_CLIENT_SECRET trong backend/.env');
  }

  const redirectUri = process.env.ADMOB_OAUTH_REDIRECT_URI?.trim()
    || 'http://127.0.0.1:53682/oauth2callback';
  const client = new OAuth2Client({ clientId, clientSecret, redirectUri });
  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent', // always return a refresh token
    scope: [SCOPE],
  });

  console.log('\n1. Mở link sau và đăng nhập bằng tài khoản Google có quyền AdMob:\n');
  console.log(authUrl);
  console.log('\n2. Sau khi đồng ý, trang sẽ tự quay về đây.');
  console.log('   Nếu trình duyệt ở máy khác, dán nguyên URL trên thanh địa chỉ vào đây rồi Enter:\n');

  const code = await waitForCode(redirectUri);
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error(
      'Google không trả về refresh token. Vào https://myaccount.google.com/permissions gỡ quyền của app rồi chạy lại.',
    );
  }

  client.setCredentials(tokens);
  const response = await client.request({ url: 'https://admob.googleapis.com/v1/accounts' });
  const accounts = response.data?.account ?? [];

  console.log('\nTài khoản AdMob truy cập được:');
  if (!accounts.length) console.log('  (không có — tài khoản Google này chưa có quyền AdMob)');
  for (const account of accounts) {
    console.log(`  ${account.publisherId}  ${account.currencyCode ?? ''}  ${account.reportingTimeZone ?? ''}`);
  }
  console.log('\n3. Thêm dòng sau vào backend/.env rồi khởi động lại backend:\n');
  console.log(`ADMOB_REFRESH_TOKEN=${tokens.refresh_token}\n`);
}

module.exports = { extractCode };

if (require.main === module) {
  main().catch((error) => {
    console.error(`\nLỗi: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
