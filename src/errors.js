// Errors the shop owner can read. Anything else becomes a plain "Server error".
class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// SQLite messages are not written for people; turn the common ones into plain English.
function friendlyError(e) {
  if (e instanceof AppError) return e;
  const m = String(e?.message || '');
  if (/UNIQUE constraint failed: users\.email/i.test(m)) return new AppError('A user with that email already exists');
  if (/UNIQUE constraint failed/i.test(m)) return new AppError('That record already exists');
  if (/FOREIGN KEY constraint failed/i.test(m)) return new AppError('This refers to a record that does not exist');
  if (/NOT NULL constraint failed|CHECK constraint failed|datatype mismatch/i.test(m)) return new AppError('Some required information is missing or invalid');
  return null;
}

module.exports = { AppError, friendlyError };
