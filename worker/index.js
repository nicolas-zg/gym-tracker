const ORIGIN = 'https://nicolas-zg.github.io/gym-tracker';

function unauthorized() {
  return new Response('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Gym Tracker", charset="UTF-8"' },
  });
}

function base64ToUtf8(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function isAuthorized(request, env) {
  const header = request.headers.get('Authorization');
  if (!header || !header.startsWith('Basic ')) return false;
  const decoded = base64ToUtf8(header.slice(6));
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex === -1) return false;
  const user = decoded.slice(0, separatorIndex);
  const pass = decoded.slice(separatorIndex + 1);
  return user === env.BASIC_AUTH_USER && pass === env.BASIC_AUTH_PASS;
}

export default {
  async fetch(request, env) {
    if (!isAuthorized(request, env)) return unauthorized();

    const url = new URL(request.url);
    const originUrl = ORIGIN + url.pathname + url.search;
    const originResponse = await fetch(originUrl, {
      method: request.method,
      headers: request.headers,
    });

    const response = new Response(originResponse.body, originResponse);
    response.headers.delete('WWW-Authenticate');
    return response;
  },
};
