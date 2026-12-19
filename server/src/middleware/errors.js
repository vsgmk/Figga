export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.path}` });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = error.status || 500;
  let message = error.message || 'Something went wrong.';
  if (error.name === 'ValidationError') { status = 400; message = Object.values(error.errors).map((item) => item.message).join(', '); }
  if (error.code === 11000) { status = 409; message = 'An account with this email already exists.'; }
  if (error.name === 'CastError') { status = 400; message = 'Invalid resource ID.'; }
  if (status >= 500) console.error(error);
  res.status(status).json({ message });
}
