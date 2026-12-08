function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Tafadhali ingia kwanza' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Huna ruhusa ya kufanya hili' });
    }
    return next();
  };
}

const admin = requireRole('admin');

module.exports = admin;
module.exports.requireRole = requireRole;
module.exports.staff = requireRole('admin', 'moderator');
