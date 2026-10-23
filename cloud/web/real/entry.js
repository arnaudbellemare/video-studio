// Existing Google and Stripe callbacks return to /. Keep their payload in the browser
// and let the studio's existing nonce validation and credit handling finish the flow.
(() => {
  if (!['/', '/index.html', '/real', '/real/', '/real/index.html'].includes(location.pathname)) return;
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (query.has('template') || query.has('credits') || fragment.has('signin') || fragment.has('signin_error')) {
    location.replace('/studio/' + location.search + location.hash);
  }
})();
