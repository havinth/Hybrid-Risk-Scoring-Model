export function validateBody(schema) {
  return (req, res, next) => {
    try {
      req.validated = schema.parse(req.body);
      return next();
    } catch (e) {
      const issues = e?.issues?.map((i) => ({ path: i.path.join("."), message: i.message })) || [];
      return res.status(400).json({ error: "Validation failed", issues });
    }
  };
}
