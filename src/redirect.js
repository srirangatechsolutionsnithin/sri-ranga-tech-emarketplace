// Post-login destinations. Pure functions so they can be tested without the server.
// The role always comes from the server-side session, never from the browser.
export const HOME = { customer: '/account/', staff: '/admin/' };
export const homeFor = role => (role === 'customer' ? HOME.customer : HOME.staff);

// Returns a same-origin path the user may be sent to after signing in.
// A requested "next" is honoured only if it stays inside the area that matches the user's role
// (customers: /account, staff: /admin). Anything else (other origins, protocol-relative URLs, backslashes,
// control characters, the other role's area) falls back to the role's home page, so it cannot be used as an open redirect.
export function safeNext(next, role) {
  const home = homeFor(role);
  if (typeof next !== 'string' || next.length === 0 || next.length > 300) return home;
  if (!next.startsWith('/') || next.startsWith('//') || /[\\\u0000-\u001f\u007f\s]/.test(next)) return home;
  let u; try { u = new URL(next, 'http://localhost'); } catch { return home; }
  if (u.origin !== 'http://localhost') return home;
  const area = home.replace(/\/$/, ''); // '/account' or '/admin'
  if (u.pathname !== area && !u.pathname.startsWith(area + '/')) return home;
  if (u.pathname.includes('..') || u.pathname.includes('%2e') || u.pathname.includes('%2E') || u.pathname.includes('%5c') || u.pathname.includes('%5C')) return home;
  return u.pathname + u.search + u.hash;
}
