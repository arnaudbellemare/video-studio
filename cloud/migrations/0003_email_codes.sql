-- Sign-in by emailed code: an account exists only once someone proves they read its address, so nobody can
-- claim another person's email (and the credit granted to it). Codes are stored hashed, expire, and allow a
-- few guesses. Every code request is counted, per address and per email, whether or not the email is known.

CREATE TABLE login_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE code_requests (
  ip TEXT NOT NULL,
  email TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX code_requests_by_ip ON code_requests (ip, at);
CREATE INDEX code_requests_by_email ON code_requests (email, at);
